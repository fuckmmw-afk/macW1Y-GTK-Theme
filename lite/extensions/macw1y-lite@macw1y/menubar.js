// macW1Y Lite — macOS 14/15 menu bar, right side + app menus + Control Center
//
//    Finder  Файл  Правка  Вид  Окно  Справка  ......  🇷🇺  46 % ▭  ᯤ  ⌕  ⊜  Чт 3 дек. 11:17
//
// * Generic app menus (Файл/Правка/Вид/Окно/Справка) that act on the focused
//   window: shortcuts are sent through a virtual keyboard, window actions use Meta.
// * Battery and Wi-Fi get their own menu-bar items (reparented out of the
//   GNOME status pill), plus Spotlight and a Control Center glyph.
// * The clock uses macOS formatting.
// * Control Center: the GNOME-only rows (power/lock/screenshot row, power
//   profiles, dark style, airplane mode) are hidden, sliders get headings.
//
// Every change is undone in disable().

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import NM from 'gi://NM';
import Polkit from 'gi://Polkit';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';

const K = Clutter;
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MON = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const FLAGS = {us: '🇺🇸', en: '🇺🇸', gb: '🇬🇧', ru: '🇷🇺', ua: '🇺🇦', uk: '🇺🇦', de: '🇩🇪', fr: '🇫🇷', by: '🇧🇾', kz: '🇰🇿'};

function spawn(argv) {
    try {
        Util.spawn(argv);
    } catch (e) {
        console.warn(`[macw1y-lite] spawn ${argv[0]}: ${e}`);
    }
}

// ------------------------------------------------------------------ keyboard
class Keys {
    constructor() {
        const seat = global.stage.context.get_backend().get_default_seat();
        this._dev = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    }

    // Send e.g. [K.KEY_Control_L, K.KEY_z] after the menu has closed and the
    // window has its focus back.
    send(keys) {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => {
            const t = GLib.get_monotonic_time();
            for (const k of keys)
                this._dev?.notify_keyval(t, k, Clutter.KeyState.PRESSED);
            for (const k of [...keys].reverse())
                this._dev?.notify_keyval(t, k, Clutter.KeyState.RELEASED);
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        this._dev = null;
    }
}

function focusWindow() {
    const w = global.display.focus_window;
    return w && w.get_window_type() !== Meta.WindowType.DESKTOP ? w : null;
}

function addItem(menu, label, accel, cb) {
    const item = new PopupMenu.PopupMenuItem(label);
    if (accel) {
        const a = new St.Label({text: accel, style_class: 'macw1y-accel', x_expand: true,
            x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.CENTER});
        item.add_child(a);
    }
    item.connect('activate', cb);
    menu.addMenuItem(item);
    return item;
}

const sep = menu => menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

const AppSubMenu = GObject.registerClass(
class MacW1YAppSubMenu extends PanelMenu.Button {
    _init(title, build) {
        super._init(0.0, title, false);
        this.add_style_class_name('macw1y-menu-title');
        this.add_child(new St.Label({text: title, y_align: Clutter.ActorAlign.CENTER}));
        this._build = build;
        this.menu.connect('open-state-changed', (m, open) => {
            if (open)
                this._rebuild();
        });
        this._rebuild();
    }

    _rebuild() {
        this.menu.removeAll();
        this._build(this.menu);
    }
});

// ------------------------------------------------------------------ battery
const BatteryButton = GObject.registerClass(
class MacW1YBatteryButton extends PanelMenu.Button {
    _init(indicator) {
        super._init(0.0, 'Аккумулятор', false);
        this.add_style_class_name('macw1y-battery');
        this._ind = indicator;
        this._header = new PopupMenu.PopupMenuItem('Аккумулятор', {reactive: false});
        this._header.label.add_style_class_name('macw1y-menu-header');
        this.menu.addMenuItem(this._header);
        this._state = new PopupMenu.PopupMenuItem('', {reactive: false});
        this.menu.addMenuItem(this._state);
        sep(this.menu);
        addItem(this.menu, 'Настройки аккумулятора…', '', () => spawn(['gnome-control-center', 'power']));
        this.menu.connect('open-state-changed', (m, open) => {
            if (open) {
                const pct = this._ind._percentageLabel?.text ?? '';
                const icon = this._ind._indicator?._macw1yName ?? this._ind._indicator?.icon_name ?? '';
                const charging = /charging|charged/.test(icon);
                this._header.label.text = `Аккумулятор ${pct}`;
                this._state.label.text = `Источник питания: ${charging ? 'адаптер питания' : 'аккумулятор'}`;
            }
        });
    }
});

// ------------------------------------------------------------------ Wi-Fi menu
// macOS 14/15 Wi-Fi menu: "Wi-Fi" with a switch, the known network(s) in
// range, "Другие сети" folded, "Настройки Wi-Fi…". Talks to NetworkManager
// through the shell's own NM.Client.
const AP_PRIVACY = NM['80211ApFlags'].PRIVACY;
const KEY_8021X = NM['80211ApSecurityFlags'].KEY_MGMT_802_1X;

function ssidOf(ap) {
    const b = ap.get_ssid();
    return b ? NM.utils_ssid_to_utf8(b.get_data()) : null;
}

const WifiButton = GObject.registerClass(
class MacW1YWifiButton extends PanelMenu.Button {
    _init(client, gicon) {
        super._init(0.0, 'Wi-Fi', false);
        this.add_style_class_name('macw1y-icon-button');
        this._client = client;
        this._gicon = gicon;
        this.menu.actor.add_style_class_name('macw1y-wifi-menu');

        this._switch = new PopupMenu.PopupSwitchMenuItem('Wi‑Fi', client.wireless_enabled);
        this._switch.label.add_style_class_name('macw1y-menu-header');
        this._switch.connect('toggled', (item, on) => {
            client.dbus_set_property(NM.DBUS_PATH, NM.DBUS_INTERFACE, 'WirelessEnabled',
                new GLib.Variant('b', on), 2000, null, null);
        });
        this.menu.addMenuItem(this._switch);

        this._knownSep = new PopupMenu.PopupSeparatorMenuItem();
        this.menu.addMenuItem(this._knownSep);
        this._knownTitle = new PopupMenu.PopupMenuItem('Известная сеть', {reactive: false});
        this._knownTitle.add_style_class_name('macw1y-menu-section');
        this.menu.addMenuItem(this._knownTitle);
        this._known = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._known);

        this._otherSep = new PopupMenu.PopupSeparatorMenuItem();
        this.menu.addMenuItem(this._otherSep);
        this._other = new PopupMenu.PopupSubMenuMenuItem('Другие сети');
        this.menu.addMenuItem(this._other);

        sep(this.menu);
        addItem(this.menu, 'Настройки Wi‑Fi…', '', () => spawn(['gnome-control-center', 'wifi']));

        client.connectObject('notify::wireless-enabled', () => this._sync(), this);
        this.menu.connect('open-state-changed', (m, open) => {
            if (open) {
                this._sync();
                this._scan();
            }
        });
        this._sync();
    }

    _device() {
        return this._client.get_devices().find(d => d instanceof NM.DeviceWifi) ?? null;
    }

    _scan() {
        const dev = this._device();
        if (!dev || !this._client.wireless_enabled)
            return;
        try {
            dev.request_scan_async(null, () => {});
        } catch (e) {}
        if (this._dev !== dev) {
            this._dev?.disconnectObject(this);
            this._dev = dev;
            dev.connectObject('access-point-added', () => this._queueSync(),
                'access-point-removed', () => this._queueSync(),
                'notify::active-access-point', () => this._queueSync(), this);
        }
    }

    _queueSync() {
        if (this._syncId || !this.menu.isOpen)
            return;
        this._syncId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
            this._syncId = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _sync() {
        const on = this._client.wireless_enabled;
        this._switch.setToggleState(on);
        this._known.removeAll();
        this._other.menu.removeAll();
        const dev = this._device();
        const show = on && !!dev;
        for (const a of [this._knownSep, this._knownTitle, this._otherSep, this._other])
            a.visible = show;
        if (!show)
            return;

        // NM's filter_connections() over-releases the connections under GJS
        // and corrupts the shell's own network state: test each one instead.
        const conns = this._client.get_connections().filter(c => dev.connection_valid(c));
        const active = dev.get_active_access_point();
        const activeSsid = active ? ssidOf(active) : null;
        const nets = new Map();
        for (const ap of dev.get_access_points()) {
            const ssid = ssidOf(ap);
            if (!ssid)
                continue;
            const n = nets.get(ssid) ?? {ssid, aps: [], strength: 0, secure: false, enterprise: false};
            n.aps.push(ap);
            n.strength = Math.max(n.strength, ap.get_strength());
            n.secure ||= !!(ap.get_flags() & AP_PRIVACY) || ap.get_wpa_flags() !== 0 || ap.get_rsn_flags() !== 0;
            n.enterprise ||= !!((ap.get_wpa_flags() | ap.get_rsn_flags()) & KEY_8021X);
            nets.set(ssid, n);
        }
        const list = [...nets.values()].map(n => ({
            ...n,
            conns: conns.filter(c => n.aps.some(ap => ap.connection_valid(c))),
            connected: n.ssid === activeSsid,
        })).sort((a, b) => (b.connected - a.connected) || (b.strength - a.strength));

        const known = list.filter(n => n.connected || n.conns.length);
        const other = list.filter(n => !n.connected && !n.conns.length);
        this._knownTitle.label.text = known.length > 1 ? 'Известные сети' : 'Известная сеть';
        this._knownTitle.visible = this._knownSep.visible = known.length > 0;
        for (const n of known)
            this._known.addMenuItem(this._row(n, dev));
        this._other.visible = other.length > 0;
        for (const n of other)
            this._other.menu.addMenuItem(this._row(n, dev));
    }

    _row(n, dev) {
        const item = new PopupMenu.PopupBaseMenuItem({style_class: 'macw1y-wifi-item'});
        const circle = new St.Bin({style_class: 'macw1y-wifi-circle', y_align: Clutter.ActorAlign.CENTER});
        if (n.connected)
            circle.add_style_class_name('active');
        const lvl = n.strength >= 55 ? 3 : n.strength >= 30 ? 2 : 1;
        circle.set_child(new St.Icon({gicon: this._gicon(`wifi-${lvl}-symbolic.svg`),
            style_class: 'macw1y-wifi-glyph'}));
        item.add_child(circle);
        item.add_child(new St.Label({text: n.ssid, x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
        if (n.secure) {
            item.add_child(new St.Icon({icon_name: 'system-lock-screen-symbolic',
                style_class: 'macw1y-wifi-lock', y_align: Clutter.ActorAlign.CENTER}));
        }
        item.connect('activate', () => this._connect(n, dev));
        return item;
    }

    _connect(n, dev) {
        if (n.connected)
            return;
        const [ap] = n.aps;
        if (n.conns.length) {
            this._client.activate_connection_async(n.conns[0], dev, null, null, null);
        } else if (n.enterprise) {
            spawn(['gnome-control-center', 'wifi', 'connect-8021x-wifi',
                NM.Object.prototype.get_path.call(dev), ap.get_path()]);
        } else {
            // Same as GNOME: the shell's network agent then asks for the password.
            const conn = new NM.SimpleConnection();
            let shared = false;
            try {
                shared = Polkit.Permission.new_sync(
                    'org.freedesktop.NetworkManager.settings.modify.system', null, null).get_allowed();
            } catch (e) {}
            if (!shared) {
                const setting = new NM.SettingConnection();
                setting.add_permission('user', GLib.get_user_name(), null);
                conn.add_setting(setting);
            }
            this._client.add_and_activate_connection_async(conn, dev, ap.get_path(), null, null);
        }
    }

    _onDestroy() {
        if (this._syncId)
            GLib.source_remove(this._syncId);
        this._client.disconnectObject(this);
        this._dev?.disconnectObject(this);
        super._onDestroy();
    }
});

// ------------------------------------------------------------------ simple icon button
const IconButton = GObject.registerClass(
class MacW1YIconButton extends PanelMenu.Button {
    _init(name, gicon, onClick) {
        super._init(0.0, name, true);
        this.add_style_class_name('macw1y-icon-button');
        this.add_child(new St.Icon({gicon, style_class: 'system-status-icon'}));
        this._onClick = onClick;
    }

    vfunc_event(event) {
        const t = event.type();
        if (t === Clutter.EventType.BUTTON_PRESS || t === Clutter.EventType.TOUCH_BEGIN) {
            this._onClick();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
});

// ------------------------------------------------------------------ helpers
class Restorer {
    constructor() {
        this._undo = [];
    }

    push(fn) {
        this._undo.push(fn);
    }

    // keep an actor hidden even when its owner re-shows it
    forceHide(actor) {
        if (!actor)
            return;
        let want = actor.visible;          // what the owner wants it to be
        let busy = false;
        actor.hide();
        const id = actor.connect('notify::visible', () => {
            if (busy || !actor.visible)
                return;
            want = true;
            busy = true;
            actor.hide();
            busy = false;
        });
        this.push(() => {
            actor.disconnect(id);
            actor.visible = want;
        });
    }

    reparent(actor, newParent, index = -1) {
        const parent = actor.get_parent();
        const pos = parent ? parent.get_children().indexOf(actor) : -1;
        parent?.remove_child(actor);
        if (index < 0)
            newParent.add_child(actor);
        else
            newParent.insert_child_at_index(actor, index);
        this.push(() => {
            actor.get_parent()?.remove_child(actor);
            if (parent)
                parent.insert_child_at_index(actor, Math.max(0, pos));
        });
    }

    run() {
        for (const fn of this._undo.reverse()) {
            try {
                fn();
            } catch (e) {
                console.warn(`[macw1y-lite] restore: ${e}`);
            }
        }
        this._undo = [];
    }
}

export class MacMenuBar {
    constructor(dir) {
        this._dir = dir;
    }

    _gicon(name) {
        return Gio.icon_new_for_string(this._dir.get_child('icons').get_child(name).get_path());
    }

    enable() {
        this._r = new Restorer();
        this._buttons = [];
        const step = (name, fn) => {
            try {
                fn();
            } catch (e) {
                console.error(`[macw1y-lite] menubar ${name}: ${e}\n${e.stack}`);
            }
        };
        this._step = step;
        step('keys', () => {
            this._keys = new Keys();
        });
        step('app menus', () => this._buildAppMenus());
        step('clock', () => this._setupClock());
        step('flags', () => this._setupFlags());
        step('notification center', () => this._setupNotificationCenter());
        // Quick settings indicators are created asynchronously at startup.
        this._tries = 0;
        this._waitId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
            const qs = Main.panel.statusArea.quickSettings;
            if (qs?._system && qs?._volumeOutput && qs?._brightness) {
                this._step('status', () => this._setupStatus(qs));
                this._step('control center', () => this._setupControlCenter(qs));
                this._waitId = 0;
                return GLib.SOURCE_REMOVE;
            }
            if (++this._tries > 50) {
                this._waitId = 0;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        if (this._waitId)
            GLib.source_remove(this._waitId);
        this._waitId = 0;
        if (this._clockId)
            GLib.source_remove(this._clockId);
        this._clockId = 0;
        this._r?.run();
        for (const b of this._buttons ?? [])
            b.destroy();
        this._buttons = [];
        this._keys?.destroy();
        this._keys = this._r = null;
    }

    // ------------------------------------------------ Файл Правка Вид Окно Справка
    _buildAppMenus() {
        const C = K.KEY_Control_L, S = K.KEY_Shift_L;
        const send = keys => this._keys?.send(keys);
        const app = () => Shell.WindowTracker.get_default().focus_app;
        const defs = [
            ['Файл', m => {
                addItem(m, 'Новое окно', '⌘N', () => send([C, K.KEY_n]));
                addItem(m, 'Новая вкладка', '⌘T', () => send([C, K.KEY_t]));
                addItem(m, 'Открыть…', '⌘O', () => send([C, K.KEY_o]));
                sep(m);
                addItem(m, 'Закрыть окно', '⌘W', () => focusWindow()?.delete(global.get_current_time()));
                addItem(m, 'Сохранить', '⌘S', () => send([C, K.KEY_s]));
                sep(m);
                addItem(m, 'Напечатать…', '⌘P', () => send([C, K.KEY_p]));
            }],
            ['Правка', m => {
                addItem(m, 'Отменить', '⌘Z', () => send([C, K.KEY_z]));
                addItem(m, 'Повторить', '⇧⌘Z', () => send([C, S, K.KEY_z]));
                sep(m);
                addItem(m, 'Вырезать', '⌘X', () => send([C, K.KEY_x]));
                addItem(m, 'Скопировать', '⌘C', () => send([C, K.KEY_c]));
                addItem(m, 'Вставить', '⌘V', () => send([C, K.KEY_v]));
                addItem(m, 'Выбрать все', '⌘A', () => send([C, K.KEY_a]));
                sep(m);
                addItem(m, 'Найти…', '⌘F', () => send([C, K.KEY_f]));
                sep(m);
                addItem(m, 'Эмодзи и символы', '⌃⌘Пробел', () => send([C, K.KEY_period]));
            }],
            ['Вид', m => {
                const w = focusWindow();
                addItem(m, w?.is_fullscreen() ? 'Выйти из полноэкранного режима' : 'Войти в полноэкранный режим',
                    '⌃⌘F', () => {
                        const fw = focusWindow();
                        if (!fw)
                            return;
                        if (fw.is_fullscreen())
                            fw.unmake_fullscreen();
                        else
                            fw.make_fullscreen();
                    });
                sep(m);
                addItem(m, 'Увеличить', '⌘+', () => send([C, K.KEY_plus]));
                addItem(m, 'Уменьшить', '⌘−', () => send([C, K.KEY_minus]));
                addItem(m, 'Фактический размер', '⌘0', () => send([C, K.KEY_0]));
            }],
            ['Окно', m => {
                addItem(m, 'Свернуть', '⌘M', () => focusWindow()?.minimize());
                addItem(m, 'Изменить масштаб', '', () => {
                    const w = focusWindow();
                    if (!w)
                        return;
                    if (w.is_maximized())
                        w.unmaximize();
                    else
                        w.maximize();
                });
                sep(m);
                addItem(m, 'Переместить все окна на передний план', '', () => {
                    for (const w of app()?.get_windows() ?? [])
                        w.activate(global.get_current_time());
                });
                const wins = app()?.get_windows() ?? [];
                if (wins.length)
                    sep(m);
                for (const w of wins) {
                    const it = addItem(m, w.get_title() || app().get_name(), '',
                        () => Main.activateWindow(w));
                    if (w === global.display.focus_window)
                        it.setOrnament(PopupMenu.Ornament.CHECK);
                }
            }],
            ['Справка', m => {
                const name = app()?.get_name() ?? 'Finder';
                addItem(m, `Справка «${name}»`, '', () => send([K.KEY_F1]));
            }],
        ];
        const left = Main.panel._leftBox;
        const after = Main.panel.statusArea['macw1y-app']?.container;
        let idx = after ? left.get_children().indexOf(after) + 1 : left.get_n_children();
        for (const [title, build] of defs) {
            const b = new AppSubMenu(title, build);
            Main.panel.addToStatusArea(`macw1y-menu-${title}`, b, idx++, 'left');
            this._buttons.push(b);
        }
    }

    // ------------------------------------------------ clock "Чт 3 дек. 11:17"
    _setupClock() {
        const dm = Main.panel.statusArea.dateMenu;
        const orig = dm?._clockDisplay;
        if (!orig)
            return;
        const label = new St.Label({style_class: 'clock macw1y-clock', y_align: Clutter.ActorAlign.CENTER});
        const box = orig.get_parent();
        box.insert_child_above(label, orig);
        this._r.forceHide(orig);
        this._r.push(() => label.destroy());
        const ru = (GLib.get_language_names()[0] ?? '').startsWith('ru');
        const update = () => {
            const d = GLib.DateTime.new_now_local();
            label.text = ru
                ? `${WD[d.get_day_of_week() % 7]} ${d.get_day_of_month()} ${MON[d.get_month() - 1]} ${d.format('%H:%M')}`
                : d.format('%a %-d %b %H:%M');
        };
        update();
        // align updates to the minute boundary
        const tick = () => {
            update();
            const s = 60 - GLib.DateTime.new_now_local().get_second();
            this._clockId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, s, tick);
            return GLib.SOURCE_REMOVE;
        };
        tick();
        // Accessible name stays the original one
        dm.label_actor = label;
        this._r.push(() => {
            dm.label_actor = orig;
        });
    }

    // ------------------------------------------------ Notification Center
    // macOS: one column of notifications above the widgets, no date header,
    // nothing shown for "no notifications".
    _setupNotificationCenter() {
        const dm = Main.panel.statusArea.dateMenu;
        const list = dm?._messageList;
        const column = dm?._calendar?.get_parent();
        if (!list || !column)
            return;
        this._r.forceHide(dm._date);
        // "Добавить мировые часы…" is a GNOME-ism: show the widget only when clocks exist
        const wc = new Gio.Settings({schema_id: 'org.gnome.shell.world-clocks'});
        if (!wc.get_value('locations').n_children())
            this._r.forceHide(dm._clocksItem);
        this._r.reparent(list, column, 0);
        list.add_style_class_name('macw1y-nc-list');
        const view = list._messageView;
        const sync = () => {
            list.visible = !view.empty;
        };
        view.connectObject('notify::empty', sync, this);
        sync();
        this._r.push(() => {
            view.disconnectObject(this);
            list.remove_style_class_name('macw1y-nc-list');
            list.visible = true;
        });
        this._step('calendar widget', () => this._calendarWidget(dm._calendar));
    }

    // macOS calendar widget header: "ДЕКАБРЬ" in red, top-left.
    _calendarWidget(cal) {
        const label = cal?.get_first_child()?.get_children()
            .find(c => c.has_style_class_name?.('calendar-month-label'));
        if (!label)
            return;
        const saved = [label.x_expand, label.x_align, label.style];
        label.x_expand = true;
        label.x_align = Clutter.ActorAlign.START;
        label.style = 'color: #ff3b30; font-weight: 700;';
        const upper = () => {
            const up = label.text.toLocaleUpperCase();
            if (label.text !== up)
                label.text = up;
        };
        label.connectObject('notify::text', upper, this);
        upper();
        this._r.push(() => {
            label.disconnectObject(this);
            [label.x_expand, label.x_align, label.style] = saved;
            label.text = label.text.charAt(0) + label.text.slice(1).toLocaleLowerCase();
        });
    }

    // ------------------------------------------------ input source as a flag
    // Labels are (re)created by the keyboard indicator at any time, so hook
    // the container and each label's text instead of a one-off pass.
    _setupFlags() {
        const kb = Main.panel.statusArea.keyboard;
        const box = kb?._container;
        if (!box)
            return;
        const hooked = new Map();
        const flagify = l => {
            const code = (l.text ?? '').toLowerCase().replace(/[^a-z]/g, '');
            if (FLAGS[code]) {
                l._macw1yOrig = l.text;
                l.text = FLAGS[code];
            }
        };
        const hook = l => {
            if (!(l instanceof St.Label) || hooked.has(l))
                return;
            hooked.set(l, l.connect('notify::text', () => flagify(l)));
            l.connect('destroy', () => hooked.delete(l));
            flagify(l);
        };
        box.get_children().forEach(hook);
        const addId = box.connect('child-added', (b, c) => hook(c));
        kb.add_style_class_name('macw1y-input-flag');
        this._r.push(() => {
            box.disconnect(addId);
            kb.remove_style_class_name('macw1y-input-flag');
            for (const [l, id] of hooked) {
                l.disconnect(id);
                if (l._macw1yOrig !== undefined) {
                    l.text = l._macw1yOrig;
                    delete l._macw1yOrig;
                }
            }
        });
    }

    // ------------------------------------------------ battery, Wi-Fi, Spotlight, CC glyph
    _setupStatus(qs) {
        const right = Main.panel._rightBox;
        const place = btn => {
            right.set_child_below_sibling(btn.container, qs.container);
        };

        // Battery: "46 %" then the icon, like macOS
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const oldPct = iface.get_boolean('show-battery-percentage');
        iface.set_boolean('show-battery-percentage', true);
        this._r.push(() => iface.set_boolean('show-battery-percentage', oldPct));

        const battery = new BatteryButton(qs._system);
        Main.panel.addToStatusArea('macw1y-battery', battery, 0, 'right');
        this._buttons.push(battery);
        const sysBox = new St.BoxLayout({style_class: 'panel-status-indicators-box'});
        battery.add_child(sysBox);
        this._r.reparent(qs._system, sysBox);
        if (qs._system._percentageLabel && qs._system._indicator) {
            qs._system.set_child_below_sibling(qs._system._percentageLabel, qs._system._indicator);
            this._r.push(() => qs._system.set_child_above_sibling(qs._system._percentageLabel, qs._system._indicator));
        }
        place(battery);
        this._step('battery glyph', () => this._macBatteryGlyph(qs._system));

        // Wi-Fi / network
        if (qs._network) {
            const net = qs._network._client
                ? new WifiButton(qs._network._client, n => this._gicon(n))
                : new IconButton('Wi-Fi', null, () => this._openNetwork(qs));
            net.remove_all_children();
            const netBox = new St.BoxLayout({style_class: 'panel-status-indicators-box'});
            net.add_child(netBox);
            Main.panel.addToStatusArea('macw1y-network', net, 0, 'right');
            this._buttons.push(net);
            this._r.reparent(qs._network, netBox);
            place(net);
            this._step('wifi glyph', () => this._macWifiGlyph(qs._network));
        }

        // Spotlight
        const spot = new IconButton('Spotlight', this._gicon('search-symbolic.svg'), () => {
            if (Main.panel._macw1ySpotlight) {
                Main.panel._macw1ySpotlight.toggle();
            } else if (Main.overview.visible) {
                Main.overview.hide();
            } else {
                Main.overview.show();
                Main.overview.focusSearch?.();
            }
        });
        Main.panel.addToStatusArea('macw1y-spotlight', spot, 0, 'right');
        this._buttons.push(spot);
        place(spot);

        // Input source flag sits left of the system icons in macOS
        const kb = Main.panel.statusArea.keyboard?.container;
        if (kb?.get_parent() === right) {
            right.set_child_below_sibling(kb, battery.container);
            this._r.push(() => {
                if (kb.get_parent() === right)
                    right.set_child_below_sibling(kb, qs.container);
            });
        }

        // Control Center: hide every GNOME status icon in the pill (also ones
        // added later), show only the CC glyph. PanelMenu.Button lays out a
        // single child, so the glyph goes inside the indicators box.
        const box = qs._indicators;
        for (const c of box.get_children())
            this._r.forceHide(c);
        const addedId = box.connect('child-added', (b, c) => {
            if (c !== this._ccIcon)
                this._r.forceHide(c);
        });
        this._ccIcon = new St.Icon({gicon: this._gicon('control-center-symbolic.svg'),
            style_class: 'system-status-icon macw1y-cc-icon'});
        box.add_child(this._ccIcon);
        qs.add_style_class_name('macw1y-cc-button');
        this._r.push(() => {
            box.disconnect(addedId);
            this._ccIcon?.destroy();
            this._ccIcon = null;
            qs.remove_style_class_name('macw1y-cc-button');
        });
    }

    // GNOME's Wi-Fi status icons are thin outlines that read as "disabled" in
    // the menu bar; swap them for filled macOS-style fan glyphs.
    _macWifiGlyph(indicator) {
        const map = {
            excellent: 'wifi-3', good: 'wifi-3', ok: 'wifi-2', weak: 'wifi-1', none: 'wifi-0',
        };
        const fix = icon => {
            const name = icon.gicon?.to_string?.() ?? '';
            if (name.includes('macw1y-lite'))
                return;
            const m = name.match(/network-wireless-signal-(\w+)-symbolic/);
            let glyph = m ? map[m[1]] : null;
            if (!glyph && /network-wireless-(offline|disabled|hardware-disabled)/.test(name))
                glyph = 'wifi-off';
            if (!glyph && /network-wireless-(acquiring|connected|no-route)/.test(name))
                glyph = 'wifi-0';
            if (glyph)
                icon.gicon = this._gicon(`${glyph}-symbolic.svg`);
        };
        const icons = indicator.get_children().filter(c => c instanceof St.Icon);
        for (const icon of icons) {
            icon.connectObject('notify::gicon', () => fix(icon), this);
            fix(icon);
        }
        this._r.push(() => {
            for (const icon of icons)
                icon.disconnectObject(this);
            indicator._sync?.();
        });
    }

    // macOS battery: wide pill with the charge level and a bolt while charging,
    // drawn from bundled glyphs (icons/battery/battery-NNN[-charging]).
    _macBatteryGlyph(sys) {
        const icon = sys._indicator;
        const label = sys._percentageLabel;
        if (!icon)
            return;
        icon.add_style_class_name('macw1y-battery-icon');
        const fix = () => {
            const name = icon.gicon?.to_string?.() ?? icon.icon_name ?? '';
            if (name.startsWith('battery')) {
                icon._macw1yName = name;
                icon._macw1yFile = null;
            }
            const orig = icon._macw1yName ?? '';
            if (!orig)
                return;
            let pct = parseInt((label?.text ?? '').replace(/\D/g, ''), 10);
            if (isNaN(pct)) {
                const m = orig.match(/level-(\d+)/);
                pct = m ? +m[1] : (orig.includes('full') ? 100 : 50);
            }
            const lvl = Math.max(0, Math.min(100, Math.round(pct / 5) * 5));
            const chg = /charging|charged/.test(orig) ? '-charging' : '';
            const file = `battery/battery-${String(lvl).padStart(3, '0')}${chg}-symbolic.svg`;
            if (icon._macw1yFile !== file) {
                icon._macw1yFile = file;
                icon.gicon = this._gicon(file);
            }
        };
        icon.connectObject('notify::gicon', fix, 'notify::icon-name', fix, this);
        label?.connectObject('notify::text', fix, this);
        fix();
        this._r.push(() => {
            icon.disconnectObject(this);
            label?.disconnectObject(this);
            icon.remove_style_class_name('macw1y-battery-icon');
            const orig = icon._macw1yName;
            delete icon._macw1yName;
            delete icon._macw1yFile;
            if (orig)
                icon.icon_name = orig;
        });
    }

    // macOS draws the sun / speaker inside the left end of the slider track.
    _iconInTrack(item) {
        const slider = item?.slider;
        const bin = slider?.get_parent();
        if (!slider || !bin || !item._iconButton)
            return;
        const overlay = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        const icon = new St.Icon({style_class: 'macw1y-slider-icon', reactive: false, x_expand: true,
            x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.CENTER});
        const flags = GObject.BindingFlags.SYNC_CREATE;
        const b1 = item.bind_property('gicon', icon, 'gicon', flags);
        bin.set_child(null);
        overlay.add_child(slider);
        overlay.add_child(icon);
        bin.set_child(overlay);
        this._r.forceHide(item._iconButton);
        this._r.push(() => {
            b1.unbind();
            bin.set_child(null);
            overlay.remove_child(slider);
            bin.set_child(slider);
            overlay.destroy();
        });
    }

    _openNetwork(qs) {
        const toggles = qs._network?.quickSettingsItems ?? [];
        const wifi = toggles.find(t => t.constructor?.name === 'NMWirelessToggle' && t.visible) ??
            toggles.find(t => t.visible && t.menu);
        if (qs.menu.isOpen) {
            qs.menu.close(true);
            return;
        }
        qs.menu.open(false);
        if (!wifi?.menu)
            return;
        // The grid only accepts a submenu once its own open transition has
        // settled; asking earlier is silently ignored.
        let tries = 0;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            if (!qs.menu.isOpen)
                return GLib.SOURCE_REMOVE;
            wifi.menu.open(true);
            return wifi.menu.isOpen || ++tries > 8 ? GLib.SOURCE_REMOVE : GLib.SOURCE_CONTINUE;
        });
    }

    // ------------------------------------------------ Control Center contents
    _setupControlCenter(qs) {
        // GNOME-only rows / tiles
        this._r.forceHide(qs._system?._systemItem);
        for (const ind of [qs._powerProfiles, qs._rfkill]) {
            for (const item of ind?.quickSettingsItems ?? [])
                this._r.forceHide(item);
        }
        // macOS names
        const rename = (items, title) => {
            for (const item of items ?? []) {
                const old = item.title;
                item.title = title;
                this._r.push(() => {
                    item.title = old;
                });
            }
        };
        rename(qs._nightLight?.quickSettingsItems, 'Night Shift');
        rename(qs._doNotDisturb?.quickSettingsItems, 'Фокусирование');
        rename(qs._darkMode?.quickSettingsItems, 'Тёмный режим');
        // Focus uses the macOS moon instead of GNOME's crossed-out bell
        for (const t of qs._doNotDisturb?.quickSettingsItems ?? []) {
            const old = t.gicon;
            t.gicon = this._gicon('focus-symbolic.svg');
            this._r.push(() => {
                t.gicon = old;
            });
        }
        // Slider modules with headings: "Дисплей", "Звук"
        const heading = (slider, text) => {
            if (!slider)
                return;
            const inner = slider.get_child();
            if (!inner)
                return;
            const v = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
                style_class: 'macw1y-module'});
            const l = new St.Label({text, style_class: 'macw1y-module-title'});
            slider.set_child(null);
            v.add_child(l);
            v.add_child(inner);
            slider.set_child(v);
            this._r.push(() => {
                v.remove_child(inner);
                slider.set_child(inner);
                v.destroy();
            });
        };
        heading(qs._brightness?.quickSettingsItems?.[0], 'Дисплей');
        heading(qs._volumeOutput?.quickSettingsItems?.[0], 'Звук');
        this._step('slider icons', () => {
            this._iconInTrack(qs._brightness?.quickSettingsItems?.[0]);
            this._iconInTrack(qs._volumeOutput?.quickSettingsItems?.[0]);
        });

        // macOS order: connectivity/Focus tiles on top, then Display, Sound.
        const grid = qs.menu._grid;
        const modules = [qs._brightness, qs._volumeOutput, qs._volumeInput]
            .flatMap(i => i?.quickSettingsItems ?? []).filter(a => a.get_parent() === grid);
        const firstToggle = grid.get_children().find(c => !modules.includes(c) &&
            c !== qs._system?._systemItem);
        const bgApps = qs._backgroundApps?.quickSettingsItems?.[0];
        const anchor = bgApps?.get_parent() === grid ? bgApps : null;
        for (const m of modules) {
            if (anchor)
                grid.set_child_below_sibling(m, anchor);
            else
                grid.set_child_above_sibling(m, null);
        }
        // spacer actor the grid keeps before background apps
        const spacer = grid.get_children().find(c => c.constructor.name === 'Clutter_Actor');
        if (spacer)
            for (const m of modules)
                grid.set_child_below_sibling(m, spacer);
        this._r.push(() => {
            for (const m of [...modules].reverse()) {
                if (firstToggle?.get_parent() === grid)
                    grid.set_child_below_sibling(m, firstToggle);
            }
        });
        this._step('cc cards', () => this._buildCards(qs));
    }

    // macOS 14/15 top half of Control Center:
    //   ┌ Wi-Fi ─────────┐ ┌ Focus ─────────┐
    //   │ Bluetooth      │ ├ Night ┐┌ Dark ─┤
    //   └────────────────┘ └───────┘└───────┘
    // The toggles are moved (not copied) into cards; their menus live in the
    // Quick Settings overlay, so they keep working.
    _buildCards(qs) {
        const grid = qs.menu._grid;
        const pick = (ind, cls) => (ind?.quickSettingsItems ?? [])
            .find(t => !cls || t.constructor.name === cls);
        const wifi = pick(qs._network, 'NMWirelessToggle');
        const bt = pick(qs._bluetooth);
        const focus = pick(qs._doNotDisturb);
        const smalls = [pick(qs._nightLight), pick(qs._darkMode)].filter(Boolean);
        if (!wifi || !focus)
            return;

        const V = Clutter.Orientation.VERTICAL;
        const top = new St.BoxLayout({style_class: 'macw1y-cc-top', x_expand: true});
        const conn = new St.BoxLayout({orientation: V, x_expand: true,
            style_class: 'macw1y-cc-card macw1y-cc-conn'});
        const col = new St.BoxLayout({orientation: V, x_expand: true, style_class: 'macw1y-cc-col'});
        const focusCard = new St.BoxLayout({x_expand: true, y_expand: true,
            style_class: 'macw1y-cc-card macw1y-cc-focus'});
        const row = new St.BoxLayout({x_expand: true, style_class: 'macw1y-cc-smallrow'});
        top.add_child(conn);
        top.add_child(col);
        col.add_child(focusCard);
        col.add_child(row);

        const order = grid.get_children();
        const moved = [];
        const move = (actor, parent, cls) => {
            grid.remove_child(actor);
            parent.add_child(actor);
            actor.add_style_class_name(cls);
            actor.x_expand = true;
            moved.push([actor, cls]);
        };
        move(wifi, conn, 'macw1y-cc-row');
        if (bt)
            move(bt, conn, 'macw1y-cc-row');
        move(focus, focusCard, 'macw1y-cc-row');
        const flipped = [];
        for (const t of smalls) {
            const card = new St.BoxLayout({x_expand: true, style_class: 'macw1y-cc-card macw1y-cc-small'});
            row.add_child(card);
            move(t, card, 'macw1y-cc-tile');
            // icon above the label, like Stage Manager / Screen Mirroring
            const inner = t.get_child?.();
            if (inner instanceof St.BoxLayout) {
                flipped.push([inner, inner.orientation]);
                inner.orientation = V;
                for (const c of inner.get_children()) {
                    flipped.push([c, null, c.x_align, c.x_expand]);
                    c.x_align = Clutter.ActorAlign.CENTER;
                    c.x_expand = false;
                }
            }
        }
        grid.insert_child_at_index(top, 0);
        grid.layout_manager.child_set_property(grid, top, 'column-span', 2);

        this._r.push(() => {
            for (const [a, o, xa, xe] of flipped.reverse()) {
                if (o === null) {
                    a.x_align = xa;
                    a.x_expand = xe;
                } else {
                    a.orientation = o;
                }
            }
            for (const [actor, cls] of moved) {
                actor.remove_style_class_name(cls);
                actor.get_parent()?.remove_child(actor);
                grid.add_child(actor);
                grid.layout_manager.child_set_property(grid, actor, 'column-span', 1);
            }
            // put everything back in its original order
            let prev = null;
            for (const c of order) {
                if (c.get_parent() !== grid)
                    continue;
                if (prev)
                    grid.set_child_above_sibling(c, prev);
                else
                    grid.set_child_below_sibling(c, null);
                prev = c;
            }
            top.destroy();
        });
    }
}
