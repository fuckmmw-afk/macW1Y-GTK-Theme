// macW1Y Lite — genie minimize/unminimize, macOS style.
//
// The window actor itself is deformed with a single Clutter.DeformEffect:
// one offscreen copy of the window, one textured mesh per frame. No
// snapshots, no per-strip actors, no clipping. GNOME's own bookkeeping
// (Main.wm._minimizing / _unminimizing and completed_*()) is kept intact.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DURATION_MS = 420;
const TILES_X = 6;
const TILES_Y = 18;
const PULL = 0.38;   // first part: the bottom of the window narrows into the dock

function smoothstep(t) {
    t = Math.min(1, Math.max(0, t));
    return t * t * (3 - 2 * t);
}

const GenieEffect = GObject.registerClass(
class MacW1YGenieEffect extends Clutter.DeformEffect {
    _init(target) {
        super._init();
        this.set_n_tiles(TILES_X, TILES_Y);
        // target: icon rect in actor-local coordinates
        this._target = target;
        this._progress = 0;
    }

    setProgress(p) {
        this._progress = p;
        this.invalidate();
    }

    vfunc_deform_vertex(width, height, vertex) {
        const p = this._progress;
        if (p <= 0)
            return;
        const {x: tx, y: ty, width: tw, height: th} = this._target;
        const below = ty + th / 2 >= height / 2;

        const pull = Math.min(1, p / PULL);
        const slide = Math.max(0, (p - PULL) / (1 - PULL));

        // Vertical: the window flows into the icon edge facing it.
        const edge = below ? ty : ty + th;
        const y = vertex.y + (edge - vertex.y) * slide;

        // How close (0..1) this row is to the icon along the flow.
        const span = below ? edge : height - edge;
        const near = span !== 0
            ? smoothstep(below ? y / span : (height - y) / span)
            : 1;

        const squeeze = Math.max(pull * near, slide);
        const xTarget = tx + (vertex.x / width) * tw;
        vertex.x += (xTarget - vertex.x) * squeeze;
        vertex.y = y;
    }

    vfunc_modify_paint_volume(volume) {
        // Grow the paint volume to cover the path to the dock, otherwise the
        // compositor only repaints the window's own box and leaves trails.
        const actor = this.get_actor();
        if (!actor)
            return true;
        const w = actor.width, h = actor.height;
        const t = this._target;
        const x1 = Math.min(0, t.x), y1 = Math.min(0, t.y);
        const x2 = Math.max(w, t.x + t.width), y2 = Math.max(h, t.y + t.height);
        volume.set_origin(new Graphene.Point3D({x: x1, y: y1, z: 0}));
        volume.set_width(x2 - x1);
        volume.set_height(y2 - y1);
        return true;
    }
});

function iconRect(actor) {
    const win = actor.meta_window;
    let [ok, rect] = win.get_icon_geometry();
    if (!ok || rect.width <= 0) {
        // No icon geometry (app not in dock): aim at the bottom-centre.
        const area = Main.layoutManager.getWorkAreaForMonitor(win.get_monitor());
        rect = {x: area.x + area.width / 2 - 24, y: area.y + area.height, width: 48, height: 1};
    }
    return {x: rect.x - actor.x, y: rect.y - actor.y, width: rect.width, height: rect.height};
}

export class Genie {
    enable() {
        this._running = new Map();
        this._ids = [
            global.window_manager.connect_after('minimize', (wm, actor) => this._start(wm, actor, true)),
            global.window_manager.connect_after('unminimize', (wm, actor) => this._start(wm, actor, false)),
        ];
    }

    disable() {
        for (const id of this._ids ?? [])
            global.window_manager.disconnect(id);
        this._ids = null;
        for (const finish of [...(this._running?.values() ?? [])])
            finish(false);
        this._running = null;
    }

    _start(shellwm, actor, minimizing) {
        const set = minimizing ? Main.wm._minimizing : Main.wm._unminimizing;
        if (!set?.has(actor) || Main.overview.visible)
            return;
        const win = actor.meta_window;
        if (!win || win.is_monitor_sized?.())
            return;   // GNOME fades fullscreen windows; keep that

        this._running.get(actor)?.(false);

        // Cancel GNOME's scale/slide ease without completing the minimize:
        // take the actor out of the set so onStopped is a no-op, then put it back.
        set.delete(actor);
        actor.remove_all_transitions();
        set.add(actor);

        const rect = win.get_buffer_rect();
        actor.set_scale(1, 1);
        actor.set_pivot_point(0, 0);
        actor.set_position(rect.x, rect.y);
        actor.opacity = 255;
        if (!minimizing)
            actor.show();

        const effect = new GenieEffect(iconRect(actor));
        actor.add_effect_with_name('macw1y-genie', effect);

        const timeline = new Clutter.Timeline({actor, duration: DURATION_MS});
        const step = () => {
            const t = timeline.get_progress();
            const p = minimizing ? t : 1 - t;
            const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            effect.setProgress(eased);
            actor.opacity = Math.round(255 * (1 - smoothstep((eased - 0.82) / 0.18)));
        };
        step();

        let done = false;
        const finish = (destroyed = false) => {
            if (done)
                return;
            done = true;
            this._running?.delete(actor);
            timeline.disconnect(frameId);
            timeline.disconnect(doneId);
            timeline.stop();
            if (destroyed) {
                set.delete(actor);
                return;
            }
            actor.disconnect(destroyId);
            actor.remove_effect_by_name('macw1y-genie');
            if (minimizing)
                Main.wm._minimizeWindowDone(shellwm, actor);
            else
                Main.wm._unminimizeWindowDone(shellwm, actor);
        };
        const frameId = timeline.connect('new-frame', step);
        const doneId = timeline.connect('completed', () => finish(false));
        const destroyId = actor.connect('destroy', () => finish(true));
        this._running.set(actor, finish);
        timeline.start();
    }
}
