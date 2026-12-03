// macW1Y Lite — macOS-style submenu: hovering the row opens a second menu to
// the RIGHT of it (GNOME's PopupSubMenuMenuItem expands inline instead).
//
//   ┌──────────────────────┐
//   │ Недавние объекты   › │┌───────────────────┐
//   │                      ││ Документы         │
//   └──────────────────────┘│ report.pdf        │
//                           └───────────────────┘
//
// The parent menu holds a modal grab, so the flyout pushes its own while it is
// open; leaving it back over the parent (or pressing ←/Esc) pops it again.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export const FlyoutItem = GObject.registerClass(
class MacW1YFlyoutItem extends PopupMenu.PopupBaseMenuItem {
    // fill(menu) is called each time the flyout opens
    _init(label, fill) {
        super._init({style_class: 'macw1y-flyout-item'});
        this._fill = fill;
        this.label = new St.Label({text: label, y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        this.add_child(this.label);
        this.add_child(new St.Label({text: '›', style_class: 'macw1y-flyout-chevron',
            y_align: Clutter.ActorAlign.CENTER}));
        this.connect('notify::hover', () => {
            if (this.hover)
                this._scheduleOpen();
        });
        this.connect('destroy', () => this._closeFlyout());
    }

    activate() {
        // click/Enter opens instead of closing the parent
        this._openFlyout();
    }

    vfunc_key_press_event(event) {
        if (event.get_key_symbol() === Clutter.KEY_Right) {
            this._openFlyout(true);
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_press_event(event);
    }

    _scheduleOpen() {
        if (this._openId)
            return;
        this._openId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this._openId = 0;
            if (this.hover)
                this._openFlyout();
            return GLib.SOURCE_REMOVE;
        });
    }

    _openFlyout(focusFirst = false) {
        const parent = this._parent;
        if (this._flyout || !parent?.isOpen || !this.mapped)
            return;
        const menu = new PopupMenu.PopupMenu(this, 0.0, St.Side.LEFT);
        menu.actor.add_style_class_name('macw1y-flyout');
        Main.uiGroup.add_child(menu.actor);
        menu.actor.hide();
        this._fill(menu);
        menu.connect('activate', () => {
            this._closeFlyout();
            parent?.close(BoxPointer.PopupAnimation.FULL);
        });
        this._flyout = menu;
        this.add_style_pseudo_class('active');
        menu.open(BoxPointer.PopupAnimation.NONE);
        this._grab = Main.pushModal(menu.actor);

        this._parentCloseId = parent?.connect('open-state-changed', (m, open) => {
            if (!open)
                this._closeFlyout();
        });
        menu.actor.connect('captured-event', (actor, ev) => this._captured(ev));
        if (focusFirst)
            menu.firstMenuItem?.grab_key_focus();
    }

    _inside(actor, x, y) {
        const [ax, ay] = actor.get_transformed_position();
        const [aw, ah] = actor.get_transformed_size();
        return x >= ax && x < ax + aw && y >= ay && y < ay + ah;
    }

    _captured(ev) {
        const type = ev.type();
        if (type === Clutter.EventType.KEY_PRESS) {
            const sym = ev.get_key_symbol();
            if (sym === Clutter.KEY_Left || sym === Clutter.KEY_Escape) {
                this._closeFlyout();
                this.grab_key_focus();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }
        if (type !== Clutter.EventType.MOTION && type !== Clutter.EventType.BUTTON_PRESS)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = ev.get_coords();
        if (this._inside(this._flyout.box, x, y))
            return Clutter.EVENT_PROPAGATE;
        if (this._inside(this, x, y))
            return Clutter.EVENT_STOP;
        // pointer went elsewhere: back to the parent menu, or a click outside
        const parentBox = this._parent?.box;
        const overParent = parentBox && this._inside(parentBox, x, y);
        this._closeFlyout();
        if (type === Clutter.EventType.BUTTON_PRESS && !overParent)
            this._parent?.close(BoxPointer.PopupAnimation.FULL);
        return overParent ? Clutter.EVENT_PROPAGATE : Clutter.EVENT_STOP;
    }

    _closeFlyout() {
        if (this._openId) {
            GLib.source_remove(this._openId);
            this._openId = 0;
        }
        if (!this._flyout)
            return;
        if (this._parentCloseId)
            this._parent?.disconnect(this._parentCloseId);
        this._parentCloseId = 0;
        if (this._grab)
            Main.popModal(this._grab);
        this._grab = null;
        const menu = this._flyout;
        this._flyout = null;
        this.remove_style_pseudo_class('active');
        menu.close(BoxPointer.PopupAnimation.NONE);
        menu.destroy();
    }
});
