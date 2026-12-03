// macW1Y Lite — Spotlight: a floating search bar in the upper third of the
// screen with results under it, instead of GNOME's full-screen overview.
//
//   ┌───────────────────────────────────────────────┐
//   │ ⌕  Поиск Spotlight                            │
//   ├───────────────────────────────────────────────┤
//   │ ПРОГРАММЫ                                     │
//   │ ▣ Терминал                                    │  ← selected row (accent)
//   │ ▣ Telegram                                    │
//   └───────────────────────────────────────────────┘
//
// Enter opens the selected app, ↑/↓ move, Esc or a click outside closes.
// Opened with ⌘Space (Super+Space) or the menu-bar magnifier
// (MacMenuBar calls Main.panel._macw1ySpotlight).
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MAX_RESULTS = 8;
const WIDTH = 680;

export class Spotlight {
    enable() {
        Main.panel._macw1ySpotlight = this;
        // ⌘Space, like macOS (input sources switch on ⌃Space)
        this._action = global.display.grab_accelerator('<Super>space', Meta.KeyBindingFlags.NONE);
        if (this._action !== Meta.KeyBindingAction.NONE) {
            Main.wm.allowKeybinding(Meta.external_binding_name_for_action(this._action),
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
            global.display.connectObject('accelerator-activated', (d, action) => {
                if (action === this._action)
                    this.toggle();
            }, this);
        }
    }

    disable() {
        global.display.disconnectObject(this);
        if (this._action && this._action !== Meta.KeyBindingAction.NONE) {
            global.display.ungrab_accelerator(this._action);
            Main.wm.allowKeybinding(Meta.external_binding_name_for_action(this._action), Shell.ActionMode.NONE);
        }
        this._action = 0;
        this.close();
        if (Main.panel._macw1ySpotlight === this)
            delete Main.panel._macw1ySpotlight;
    }

    toggle() {
        if (this._backdrop)
            this.close();
        else
            this.open();
    }

    open() {
        if (this._backdrop)
            return;
        Main.overview.hide();
        Main.panel.menuManager.activeMenu?.close(false);
        const mon = Main.layoutManager.primaryMonitor;

        // transparent full-screen catcher: a click outside the panel closes it
        this._backdrop = new St.Widget({reactive: true, x: mon.x, y: mon.y,
            width: mon.width, height: mon.height});
        this._backdrop.connect('button-press-event', (a, ev) => {
            const [x, y] = ev.get_coords();
            const [px, py] = this._panel.get_transformed_position();
            const [pw, ph] = this._panel.get_transformed_size();
            if (x < px || x > px + pw || y < py || y > py + ph)
                this.close();
            return Clutter.EVENT_PROPAGATE;
        });

        this._panel = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'macw1y-spotlight', width: WIDTH});
        const bar = new St.BoxLayout({style_class: 'macw1y-spotlight-bar'});
        bar.add_child(new St.Icon({icon_name: 'system-search-symbolic',
            style_class: 'macw1y-spotlight-glass', y_align: Clutter.ActorAlign.CENTER}));
        this._entry = new St.Entry({hint_text: 'Поиск Spotlight', x_expand: true,
            style_class: 'macw1y-spotlight-entry', can_focus: true});
        bar.add_child(this._entry);
        this._panel.add_child(bar);
        this._list = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'macw1y-spotlight-results', visible: false});
        this._panel.add_child(this._list);
        this._backdrop.add_child(this._panel);
        this._panel.set_position(Math.round((mon.width - WIDTH) / 2), Math.round(mon.height * 0.22));

        Main.layoutManager.addTopChrome(this._backdrop);
        this._grab = Main.pushModal(this._backdrop, {actionMode: Shell.ActionMode.POPUP});

        const text = this._entry.clutter_text;
        text.connect('text-changed', () => this._search(text.text));
        text.connect('key-press-event', (a, ev) => this._key(ev.get_key_symbol()));
        this._entry.grab_key_focus();
        this._rows = [];
        this._sel = 0;

        this._panel.opacity = 0;
        this._panel.scale_x = this._panel.scale_y = 0.97;
        this._panel.set_pivot_point(0.5, 0);
        this._panel.ease({opacity: 255, scale_x: 1, scale_y: 1, duration: 120,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    close() {
        if (!this._backdrop)
            return;
        if (this._grab)
            Main.popModal(this._grab);
        this._grab = null;
        Main.layoutManager.removeChrome(this._backdrop);
        this._backdrop.destroy();
        this._backdrop = this._panel = this._entry = this._list = null;
        this._rows = [];
    }

    _key(sym) {
        switch (sym) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this._select(this._sel + 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this._select(this._sel - 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
            this._activate(this._rows[this._sel]?.app);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _search(query) {
        this._list.destroy_all_children();
        this._rows = [];
        const q = query.trim();
        if (!q) {
            this._list.visible = false;
            return;
        }
        const sys = Shell.AppSystem.get_default();
        const ids = Shell.AppSystem.search(q).flat();
        const apps = [];
        for (const id of ids) {
            const app = sys.lookup_app(id);
            if (app && !apps.includes(app) && !apps.some(a => a.get_name() === app.get_name()))
                apps.push(app);
            if (apps.length >= MAX_RESULTS)
                break;
        }
        this._list.visible = apps.length > 0;
        if (!apps.length)
            return;
        this._list.add_child(new St.Label({text: 'ПРОГРАММЫ', style_class: 'macw1y-spotlight-section'}));
        for (const app of apps) {
            const row = new St.Button({style_class: 'macw1y-spotlight-row', x_expand: true,
                can_focus: false});
            const box = new St.BoxLayout({x_expand: true});
            box.add_child(app.create_icon_texture(28));
            box.add_child(new St.Label({text: app.get_name(), y_align: Clutter.ActorAlign.CENTER}));
            row.set_child(box);
            row.connect('clicked', () => this._activate(app));
            row.connect('enter-event', () => this._select(this._rows.findIndex(r => r.app === app)));
            this._list.add_child(row);
            this._rows.push({app, row});
        }
        this._select(0);
    }

    _select(i) {
        if (!this._rows.length)
            return;
        this._sel = Math.max(0, Math.min(this._rows.length - 1, i));
        this._rows.forEach((r, n) => {
            if (n === this._sel)
                r.row.add_style_pseudo_class('selected');
            else
                r.row.remove_style_pseudo_class('selected');
        });
    }

    _activate(app) {
        if (!app)
            return;
        this.close();
        app.activate();
    }
}
