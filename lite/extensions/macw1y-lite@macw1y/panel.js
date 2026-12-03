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

function spawn(argv) {
    try {
        Util.spawn(argv);
    } catch (e) {
        console.warn(`[macw1y-lite] spawn ${argv[0]} failed: ${e}`);
    }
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
        const add = (label, cb) => {
            const item = new PopupMenu.PopupMenuItem(label);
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
        add('Завершить принудительно…', () => spawn(['gnome-system-monitor']));
        sep();
        add('Режим сна', () => sys.activateSuspend());
        add('Перезагрузить…', () => sys.activateRestart());
        add('Выключить…', () => sys.activatePowerOff());
        sep();
        add('Заблокировать экран', () => sys.activateLockScreen());
        add(`Завершить сеанс «${GLib.get_real_name() || GLib.get_user_name()}»…`, () => sys.activateLogout());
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

        this._newWindow = new PopupMenu.PopupMenuItem('Новое окно');
        this._newWindow.connect('activate', () => this._app?.open_new_window(-1));
        this.menu.addMenuItem(this._newWindow);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._hide = new PopupMenu.PopupMenuItem('Скрыть');
        this._hide.connect('activate', () => {
            for (const w of this._app?.get_windows() ?? [])
                w.minimize();
        });
        this.menu.addMenuItem(this._hide);
        this._quit = new PopupMenu.PopupMenuItem('Завершить');
        this._quit.connect('activate', () => this._app?.request_quit());
        this.menu.addMenuItem(this._quit);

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
        this._newWindow.visible = hasApp;
        this._hide.visible = hasApp;
        this._quit.visible = hasApp;
        if (hasApp)
            this._quit.label.text = `Завершить ${this._app.get_name()}`;
    }

    destroy() {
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
