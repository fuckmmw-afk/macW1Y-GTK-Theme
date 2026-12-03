// macW1Y Lite — macOS 14/15 volume/brightness HUD:
//
//          ┌──────────────┐
//          │              │
//          │     🔊       │   big glyph
//          │              │
//          │ ▪▪▪▪▪▪▪▪▫▫▫▫ │   16 segments
//          └──────────────┘
//
// GNOME's OSD is a horizontal pill (icon, label, bar). Each OsdWindow is
// switched to a vertical square the first time it is shown; the bar is
// replaced by segments that follow its value.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as OsdWindow from 'resource:///org/gnome/shell/ui/osdWindow.js';

const SEGMENTS = 16;

function macify(win) {
    if (win._macw1y)
        return;
    const box = win._hbox;
    const level = win._level;
    if (!box || !level)
        return;
    const segs = new St.BoxLayout({style_class: 'macw1y-osd-segs', x_align: Clutter.ActorAlign.CENTER});
    for (let i = 0; i < SEGMENTS; i++)
        segs.add_child(new St.Widget({style_class: 'macw1y-osd-seg'}));
    const sync = () => {
        segs.visible = level.visible;
        // value is 0..1 (up to 1.5 with over-amplification): fill at most 16
        const n = Math.round(Math.min(1, Math.max(0, level.value)) * SEGMENTS);
        segs.get_children().forEach((s, i) => {
            if (i < n)
                s.add_style_pseudo_class('checked');
            else
                s.remove_style_pseudo_class('checked');
        });
    };
    const ids = [level.connect('notify::value', sync), level.connect('notify::visible', sync)];
    win._vbox.add_child(segs);
    level.opacity = 0;
    level.height = 0;

    const saved = {orientation: box.orientation, iconAlign: win._icon.x_align};
    box.orientation = Clutter.Orientation.VERTICAL;
    box.add_style_class_name('macw1y-osd');
    win._icon.x_align = Clutter.ActorAlign.CENTER;
    win._icon.y_expand = true;
    sync();

    win._macw1y = () => {
        ids.forEach(id => level.disconnect(id));
        segs.destroy();
        level.opacity = 255;
        level.height = -1;
        box.orientation = saved.orientation;
        box.remove_style_class_name('macw1y-osd');
        win._icon.x_align = saved.iconAlign;
        win._icon.y_expand = false;
        delete win._macw1y;
    };
}

export class MacOsd {
    enable() {
        const proto = OsdWindow.OsdWindow?.prototype;
        if (!proto?.show)
            return;
        const orig = proto.show;
        this._proto = proto;
        this._orig = orig;
        proto.show = function (...args) {
            try {
                macify(this);
            } catch (e) {
                console.warn(`[macw1y-lite] osd: ${e}`);
            }
            return orig.apply(this, args);
        };
    }

    disable() {
        if (this._proto)
            this._proto.show = this._orig;
        this._proto = this._orig = null;
        const mgr = Main.osdWindowManager;
        for (const w of mgr?._osdWindows ?? [])
            w._macw1y?.();
    }
}
