// macW1Y Lite — macOS 14/15 menu bar layout for the GNOME top panel.
//
//   [logo] [App name]  ..............  [tray] [status] [Mon 3 Dec 14:05]
//
// Event-driven only (signals, no timers), and every change is undone in
// disable(), so a lock/unlock cycle can never stack patches.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';
import * as MessageList from 'resource:///org/gnome/shell/ui/messageList.js';

import {FlyoutItem} from './flyout.js';

function spawn(argv) {
    try {
        Util.spawn(argv);
    } catch (e) {
        console.warn(`[macw1y-lite] spawn ${argv[0]} failed: ${e}`);
    }
}

function findClass(actor, cls) {
    if (actor.has_style_class_name?.(cls))
        return actor;
    for (const c of actor.get_children()) {
        const r = findClass(c, cls);
        if (r)
            return r;
    }
    return null;
}

// macOS banner:   [icon]  Title                     сейчас
//                         Body text…
// GNOME draws a header row (small icon, app name, time, buttons) above the
// title; fold it away: the app icon becomes the big left icon, the time sits
// at the end of the title row and the close button replaces it on hover.
function macBanner(banner) {
    if (!banner?.get_children)
        return;
    const header = findClass(banner, 'message-header');
    const srcIcon = findClass(banner, 'message-source-icon');
    const srcTitle = findClass(banner, 'message-source-title');
    const time = findClass(banner, 'event-time');
    const close = findClass(banner, 'message-close-button');
    const icon = findClass(banner, 'message-icon');
    const content = findClass(banner, 'message-content');
    const title = findClass(banner, 'message-title');
    if (!header || !content || !title || banner.has_style_class_name('macw1y-mac-banner'))
        return;
    banner.add_style_class_name('macw1y-mac-banner');

    if (icon && srcIcon && (!icon.gicon || !icon.visible)) {
        icon.gicon = srcIcon.gicon;
        icon.visible = true;
    }
    if (!title.text && srcTitle)
        title.text = srcTitle.text;

    const row = new St.BoxLayout({style_class: 'macw1y-banner-title-row', x_expand: true,
        x_align: Clutter.ActorAlign.FILL});
    content.insert_child_at_index(row, 0);
    title.get_parent().remove_child(title);
    title.x_expand = true;
    row.add_child(title);
    title.x_align = Clutter.ActorAlign.FILL;
    for (const a of [time, close].filter(Boolean)) {
        a.get_parent().remove_child(a);
        a.x_expand = false;
        a.y_align = Clutter.ActorAlign.START;
        row.add_child(a);
    }
    if (time) {
        const short = () => {
            if (time.text === 'Прямо сейчас')
                time.text = 'сейчас';
        };
        time.connect('notify::text', short);
        short();
    }
    header.hide();
    header.connect('notify::visible', () => header.visible && header.hide());

    const sync = () => {
        if (close)
            close.visible = banner.hover;
        if (time)
            time.visible = !banner.hover || !close;
    };
    banner.track_hover = true;
    banner.connect('notify::hover', sync);
    sync();
}

const LogoMenu = GObject.registerClass(
class MacW1YLogoMenu extends PanelMenu.Button {
    _init(iconPath) {
        super._init(0.0, 'macW1Y', false);
        this.add_style_class_name('macw1y-logo-button');
        const gicon = iconPath ? Gio.icon_new_for_string(iconPath)
            : new Gio.ThemedIcon({name: 'start-here-symbolic'});
        this.add_child(new St.Icon({gicon, style_class: 'macw1y-logo-icon'}));

        const sys = SystemActions.getDefault();
        const add = (label, cb, accel = '') => {
            const item = new PopupMenu.PopupMenuItem(label);
            if (accel) {
                item.add_child(new St.Label({text: accel, style_class: 'macw1y-accel', x_expand: true,
                    x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.CENTER}));
            }
            item.connect('activate', cb);
            this.menu.addMenuItem(item);
            return item;
        };
        const sep = () => this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        add('Об этом Mac', () => spawn(['gnome-control-center', 'system']));
        sep();
        add('Системные настройки…', () => spawn(['gnome-control-center']));
        add('App Store…', () => spawn(['gnome-software']));
        sep();
        this._recent = new FlyoutItem('Недавние объекты', menu => this._fillRecent(menu));
        this.menu.addMenuItem(this._recent);
        sep();
        add('Завершить принудительно…', () => spawn(['gnome-system-monitor']), '⌥⌘⎋');
        sep();
        add('Режим сна', () => sys.activateSuspend());
        add('Перезагрузить…', () => sys.activateRestart());
        add('Выключить…', () => sys.activatePowerOff());
        sep();
        add('Заблокировать экран', () => sys.activateLockScreen(), '⌃⌘Q');
        add(`Завершить сеанс «${GLib.get_real_name() || GLib.get_user_name()}»…`,
            () => sys.activateLogout(), '⇧⌘Q');
    }

    // "Недавние объекты": the last documents from GTK's recently-used list
    _fillRecent(menu) {
        let uris = [];
        try {
            const path = GLib.build_filenamev([GLib.get_user_data_dir(), 'recently-used.xbel']);
            const [, bytes] = GLib.file_get_contents(path);
            const xml = new TextDecoder().decode(bytes);
            const re = /<bookmark href="([^"]+)"[^>]*modified="([^"]+)"/g;
            const seen = new Map();
            for (let m; (m = re.exec(xml));)
                seen.set(m[1], m[2]);
            uris = [...seen.entries()].filter(([u]) => u.startsWith('file://'))
                .sort((a, b) => b[1].localeCompare(a[1])).slice(0, 10).map(([u]) => u);
        } catch {}
        if (!uris.length) {
            menu.addMenuItem(new PopupMenu.PopupMenuItem('Нет недавних объектов', {reactive: false}));
            return;
        }
        menu.addMenuItem(new PopupMenu.PopupMenuItem('Документы', {reactive: false}));
        for (const uri of uris) {
            const name = GLib.filename_display_basename(GLib.filename_from_uri(uri)[0]);
            const it = new PopupMenu.PopupMenuItem(name);
            it.connect('activate', () => {
                try {
                    Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
                } catch (e) {
                    console.warn(`[macw1y-lite] open ${uri}: ${e}`);
                }
            });
            menu.addMenuItem(it);
        }
    }
});

const AppMenu = GObject.registerClass(
class MacW1YAppMenu extends PanelMenu.Button {
    _init() {
        super._init(0.0, 'macW1Y App', false);
        this.add_style_class_name('macw1y-app-button');
        this._label = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'macw1y-app-name',
        });
        this.add_child(this._label);

        // macOS application menu:
        //   О программе «X» / Настройки… ⌘, / Скрыть X ⌘H / Скрыть остальные ⌥⌘H /
        //   Показать все / Завершить X ⌘Q
        const item = (label, accel, cb) => {
            const it = new PopupMenu.PopupMenuItem(label);
            if (accel) {
                it.add_child(new St.Label({text: accel, style_class: 'macw1y-accel', x_expand: true,
                    x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.CENTER}));
            }
            it.connect('activate', cb);
            this.menu.addMenuItem(it);
            return it;
        };
        const sep = () => this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const appWindows = app => app?.get_windows().filter(w => !w.skip_taskbar) ?? [];
        this._about = item('О программе', '', () => {
            const id = this._app?.get_id()?.replace(/\.desktop$/, '');
            if (id)
                spawn(['gnome-software', `--details=${id}`]);
        });
        sep();
        this._prefs = item('Настройки…', '⌘,', () => this._sendCtrl(Clutter.KEY_comma));
        sep();
        this._hide = item('Скрыть', '⌘H', () => {
            for (const w of appWindows(this._app))
                w.minimize();
        });
        this._hideOthers = item('Скрыть остальные', '⌥⌘H', () => {
            for (const a of Shell.AppSystem.get_default().get_running()) {
                if (a !== this._app)
                    appWindows(a).forEach(w => w.minimize());
            }
        });
        this._showAll = item('Показать все', '', () => {
            for (const a of Shell.AppSystem.get_default().get_running())
                appWindows(a).forEach(w => w.unminimize());
        });
        sep();
        this._quit = item('Завершить', '⌘Q', () => this._app?.request_quit());
        this._appItems = [this._about, this._prefs, this._hide, this._hideOthers, this._quit];

        this._tracker = Shell.WindowTracker.get_default();
        this._tracker.connectObject('notify::focus-app', () => this._sync(), this);
        Main.overview.connectObject(
            'showing', () => this._sync(),
            'hidden', () => this._sync(), this);
        this._sync();
    }

    _sync() {
        this._app = Main.overview.visible ? null : this._tracker.focus_app;
        this._label.text = this._app ? this._app.get_name() : 'Finder';
        const hasApp = !!this._app;
        for (const it of this._appItems)
            it.visible = hasApp;
        if (hasApp) {
            const name = this._app.get_name();
            this._about.label.text = `О программе «${name}»`;
            this._hide.label.text = `Скрыть ${name}`;
            this._quit.label.text = `Завершить ${name}`;
        }
    }

    // ⌘, → Ctrl+, in the focused app (GNOME apps' Preferences shortcut)
    _sendCtrl(key) {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => {
            const seat = global.stage.context.get_backend().get_default_seat();
            this._kbd ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
            const t = GLib.get_monotonic_time();
            this._kbd.notify_keyval(t, Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
            this._kbd.notify_keyval(t, key, Clutter.KeyState.PRESSED);
            this._kbd.notify_keyval(t, key, Clutter.KeyState.RELEASED);
            this._kbd.notify_keyval(t, Clutter.KEY_Control_L, Clutter.KeyState.RELEASED);
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        this._kbd = null;
        this._tracker?.disconnectObject(this);
        Main.overview.disconnectObject(this);
        super.destroy();
    }
});

export class MacPanel {
    constructor(dir) {
        this._iconPath = dir.get_child('icons').get_child('logo-symbolic.svg').get_path();
    }

    enable() {
        const panel = Main.panel;
        this._activities = panel.statusArea.activities;
        this._activities?.container.hide();

        // Notification banners slide in at the top-right corner, like macOS.
        this._bannerBin = Main.messageTray?._bannerBin;
        if (this._bannerBin) {
            this._bannerAlign = this._bannerBin.x_align;
            this._bannerBin.x_align = Clutter.ActorAlign.END;
            this._bannerBin.add_style_class_name('macw1y-banner-bin');
            // Panel._updatePanel re-centres banners on every session mode
            // change (lock/unlock): keep them in the corner
            this._alignId = this._bannerBin.connect('notify::x-align', bin => {
                if (bin.x_align !== Clutter.ActorAlign.END)
                    bin.x_align = Clutter.ActorAlign.END;
            });
            // Notification Center entries get the same layout as banners
            const proto = MessageList.NotificationMessage?.prototype;
            if (proto?._init) {
                const origInit = proto._init;
                proto._init = function (...args) {
                    origInit.apply(this, args);
                    // title/body widgets are filled in after construction
                    const id = this.connect('notify::mapped', () => {
                        if (!this.mapped)
                            return;
                        this.disconnect(id);
                        try {
                            macBanner(this);
                        } catch (e) {
                            console.warn(`[macw1y-lite] message: ${e}`);
                        }
                    });
                };
                this._restoreMessage = () => {
                    proto._init = origInit;
                };
            }
            const tray = Main.messageTray;
            const orig = tray._showNotification;
            if (orig) {
                tray._showNotification = function (...args) {
                    const r = orig.apply(this, args);
                    try {
                        macBanner(this._banner);
                    } catch (e) {
                        console.warn(`[macw1y-lite] banner: ${e}`);
                    }
                    return r;
                };
                this._restoreTray = () => delete tray._showNotification;
            }
        }

        this._logo = new LogoMenu(this._iconPath);
        this._app = new AppMenu();
        panel.addToStatusArea('macw1y-logo', this._logo, 0, 'left');
        panel.addToStatusArea('macw1y-app', this._app, 1, 'left');

        // Clock to the far right, like macOS.
        this._date = panel.statusArea.dateMenu?.container;
        if (this._date) {
            this._dateParent = this._date.get_parent();
            this._dateIndex = this._dateParent.get_children().indexOf(this._date);
            this._dateParent.remove_child(this._date);
            panel._rightBox.add_child(this._date);
        }

        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._oldWeekday = this._iface.get_boolean('clock-show-weekday');
        this._iface.set_boolean('clock-show-weekday', true);
    }

    disable() {
        if (this._bannerBin) {
            this._restoreTray?.();
            this._restoreMessage?.();
            this._restoreTray = this._restoreMessage = null;
            if (this._alignId)
                this._bannerBin.disconnect(this._alignId);
            this._alignId = 0;
            this._bannerBin.x_align = this._bannerAlign;
            this._bannerBin.remove_style_class_name('macw1y-banner-bin');
        }
        this._bannerBin = null;
        if (this._date && this._dateParent) {
            this._date.get_parent()?.remove_child(this._date);
            this._dateParent.insert_child_at_index(this._date, Math.max(0, this._dateIndex));
        }
        this._date = this._dateParent = null;
        this._logo?.destroy();
        this._app?.destroy();
        this._logo = this._app = null;
        this._activities?.container.show();
        this._activities = null;
        this._iface?.set_boolean('clock-show-weekday', this._oldWeekday);
        this._iface = null;
    }
}
