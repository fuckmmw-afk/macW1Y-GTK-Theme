// macW1Y Lite — macOS Dock menu (right click on a Dock icon):
//
//   ✓ Домашняя папка          ← the app's windows, front one checked
//     Документы
//   ─────────────
//     Новое окно              ← plus the app's own actions
//   ─────────────
//     Параметры            ›  ← Оставить в Dock ✓ / Подробнее о приложении
//   ─────────────
//     Показать все окна
//     Скрыть
//     Завершить               (Открыть when the app is not running)
//
// dash-to-dock builds a GNOME-style menu (app name header, a separator
// between every entry, Pin/Unpin, App Details). Its menu class is not
// exported, so the prototype is taken from the first menu created and its
// _rebuildMenu/update are wrapped: the original items are hidden (it keeps
// references to some of them) and the macOS ones are appended.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {FlyoutItem} from './flyout.js';

const DOCK_UUID = 'dash-to-dock@micxgx.gmail.com';

function appWindows(app) {
    return app.get_windows().filter(w => !w.skip_taskbar);
}

function showDetails(app) {
    const args = GLib.Variant.new('(ss)', [app.get_id(), '']);
    Gio.DBus.session.call('org.gnome.Software', '/org/gnome/Software',
        'org.gtk.Actions', 'Activate',
        GLib.Variant.new('(sava{sv})', ['details', [args], null]),
        null, Gio.DBusCallFlags.NONE, -1, null, null);
}

// macOS keeps a checkmark column in front of every entry: always use the
// CHECK ornament and hide the glyph where there is no check
function indent(item, checked) {
    item.setOrnament?.(PopupMenu.Ornament.CHECK);
    if (item._ornamentIcon)
        item._ornamentIcon.opacity = checked ? 255 : 0;
}

function macMenu(menu) {
    const icon = menu.sourceActor;
    const app = icon?.app;
    if (!app)
        return;
    for (const item of menu._getMenuItems())
        item.actor?.hide?.() ?? item.hide?.();

    const add = (label, cb, checked = false) => {
        const item = new PopupMenu.PopupMenuItem(label);
        indent(item, checked);
        item.connect('activate', cb);
        menu.addMenuItem(item);
        return item;
    };
    const sep = () => menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

    const running = app.state === Shell.AppState.RUNNING;
    const windows = running ? (icon.getInterestingWindows?.() ?? appWindows(app)) : [];
    const focused = global.display.focus_window;
    for (const w of windows) {
        add(w.title || app.get_name(), () => Main.activateWindow(w), w === focused);
    }
    if (windows.length)
        sep();

    if (!app.is_window_backed()) {
        const info = app.get_app_info();
        const actions = info?.list_actions() ?? [];
        let any = false;
        if (app.can_open_new_window() && !actions.includes('new-window')) {
            add('Новое окно', () => app.open_new_window(-1));
            any = true;
        }
        for (const action of actions) {
            add(info.get_action_name(action), () => app.launch_action(action, global.get_current_time(), -1));
            any = true;
        }
        if (any)
            sep();

        const favs = AppFavorites.getAppFavorites();
        const params = new FlyoutItem('Параметры', sub => {
            const keep = new PopupMenu.PopupMenuItem('Оставить в Dock');
            const isFav = favs.isFavorite(app.get_id());
            indent(keep, isFav);
            keep.connect('activate', () => {
                if (isFav)
                    favs.removeFavorite(app.get_id());
                else
                    favs.addFavorite(app.get_id());
            });
            sub.addMenuItem(keep);
            if (Shell.AppSystem.get_default().lookup_app('org.gnome.Software.desktop')) {
                const details = new PopupMenu.PopupMenuItem('Подробнее о приложении');
                indent(details, false);
                details.connect('activate', () => showDetails(app));
                sub.addMenuItem(details);
            }
        });
        indent(params, false);
        menu.addMenuItem(params);
        sep();
    }

    if (running) {
        add('Показать все окна', () => Main.overview.show());
        add('Скрыть', () => appWindows(app).forEach(w => w.minimize()));
        add('Завершить', () => app.request_quit());
    } else {
        add('Открыть', () => app.activate());
    }
}

export class DockMenu {
    enable() {
        const dock = Main.extensionManager.lookup(DOCK_UUID);
        if (!dock?.dir)
            return;
        this._wait(dock).catch(e => console.warn(`[macw1y-lite] dockmenu: ${e}`));
    }

    async _wait(dock) {
        const mod = await import(`${dock.dir.get_uri()}/appIcons.js`);
        const iconProto = mod.DockAbstractAppIcon?.prototype;
        if (!iconProto?.popupMenu || this._disabled)
            return;
        // the menu class is private: patch its prototype through the first menu
        const origPopup = iconProto.popupMenu;
        const self = this;
        iconProto.popupMenu = function (...args) {
            if (!self._menuProto && this._menu)
                self._patchMenu(Object.getPrototypeOf(this._menu));
            const r = origPopup.apply(this, args);
            if (!self._menuProto && this._menu) {
                self._patchMenu(Object.getPrototypeOf(this._menu));
                this._menu._rebuildMenu();
            }
            return r;
        };
        this._iconProto = iconProto;
        this._origPopup = origPopup;
    }

    _patchMenu(proto) {
        if (!proto?._rebuildMenu || !proto.update)
            return;
        this._menuProto = proto;
        this._origRebuild = proto._rebuildMenu;
        this._origUpdate = proto.update;
        const origRebuild = this._origRebuild, origUpdate = this._origUpdate;
        proto._rebuildMenu = function (...args) {
            origRebuild.apply(this, args);
            try {
                macMenu(this);
            } catch (e) {
                console.warn(`[macw1y-lite] dockmenu: ${e}`);
            }
        };
        proto.update = function (...args) {
            origUpdate.apply(this, args);
            this._quitMenuItem?.actor?.hide();
            this._allWindowsMenuItem?.hide?.();
        };
    }

    disable() {
        this._disabled = true;
        if (this._iconProto)
            this._iconProto.popupMenu = this._origPopup;
        if (this._menuProto) {
            this._menuProto._rebuildMenu = this._origRebuild;
            this._menuProto.update = this._origUpdate;
        }
        this._iconProto = this._menuProto = null;
    }
}
