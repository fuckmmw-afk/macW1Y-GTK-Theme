// macW1Y Lite — macOS 14/15 lock screen.
//
//              четверг, 3 декабря
//                    23:23            ← stays at the top, also while typing
//
//
//                     (◉)
//                   Fuckmmw
//              [ Введите пароль ]     ← lower third
//
// GNOME centers the clock, swaps it for the password prompt and blurs the
// wallpaper heavily. This extension runs in the unlock-dialog session mode
// too (the main macw1y-lite extension does not), patches UnlockDialog
// instances as they are created and undoes everything in disable().
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as UnlockDialog from 'resource:///org/gnome/shell/ui/unlockDialog.js';

const CLOCK_TOP = 0.085;    // fraction of the monitor height
const PROMPT_TOP = 0.56;
const BRIGHTNESS = 0.92;

function macify(dialog) {
    if (dialog._macw1yLock)
        return;
    const clock = dialog._clock;
    const prompt = dialog._promptBox;
    const stack = dialog._stack;
    if (!clock || !prompt || !stack)
        return;

    // date above the time
    if (clock._date && clock._time)
        clock.set_child_below_sibling(clock._date, clock._time);

    const origProgress = dialog._setTransitionProgress;
    // Clock and prompt share the stack's box and sit centred inside it, so
    // measure the first visible child rather than the stack.
    const contentTop = actor => {
        const first = actor.get_first_child();
        return stack.get_allocation_box().y1 + actor.get_allocation_box().y1 +
            (first ? first.get_allocation_box().y1 : 0);
    };
    const place = () => {
        try {
            const mon = Main.layoutManager.primaryMonitor;
            // has_allocation() is false whenever a relayout is queued, which
            // is most of the time here; the last box is what is on screen
            if (!mon || stack.get_allocation_box().get_height() <= 0)
                return;
            clock.set({visible: true, opacity: 255, scale_x: 1, scale_y: 1});
            clock.translation_y = Math.round(mon.y + mon.height * CLOCK_TOP - contentTop(clock));
            // keep GNOME's small rise animation for the prompt (it only sets
            // translation_y when motion is not reduced), offset to the bottom
            const base = St.Settings.get().reducedMotion === St.ReducedMotion.REDUCE ? 0 : prompt.translation_y;
            prompt.translation_y = base + Math.round(mon.y + mon.height * PROMPT_TOP - contentTop(prompt));
        } catch (e) {
            console.warn(`[macw1y-lock] place: ${e}`);
        }
    };
    dialog._setTransitionProgress = function (progress) {
        origProgress.call(this, progress);
        place();
    };
    const allocId = stack.connect('notify::allocation', () => dialog._setTransitionProgress(dialog._adjustment?.value ?? 0));

    const origEffects = dialog._updateBackgroundEffects;
    dialog._updateBackgroundEffects = function () {
        for (const widget of this._backgroundGroup) {
            const effect = widget.get_effect('blur');
            effect?.set({brightness: BRIGHTNESS, radius: 0});
        }
    };
    dialog._updateBackgroundEffects();
    dialog.add_style_class_name('macw1y-lock');

    dialog._macw1yLock = () => {
        stack.disconnect(allocId);
        dialog._setTransitionProgress = origProgress;
        dialog._updateBackgroundEffects = origEffects;
        if (clock._date && clock._time)
            clock.set_child_above_sibling(clock._date, clock._time);
        clock.translation_y = 0;
        dialog.remove_style_class_name('macw1y-lock');
        dialog._updateBackgroundEffects();
        dialog._setTransitionProgress(dialog._adjustment?.value ?? 0);
        delete dialog._macw1yLock;
    };
    dialog._setTransitionProgress(dialog._adjustment?.value ?? 0);
}

export default class MacW1YLock extends Extension {
    enable() {
        const proto = UnlockDialog.UnlockDialog?.prototype;
        if (!proto?._init)
            return;
        this._proto = proto;
        this._origInit = proto._init;
        const origInit = this._origInit;
        proto._init = function (...args) {
            origInit.apply(this, args);
            try {
                macify(this);
            } catch (e) {
                console.warn(`[macw1y-lock] ${e}`);
            }
        };
        const current = Main.screenShield?._dialog;
        if (current)
            macify(current);
    }

    disable() {
        if (this._proto)
            this._proto._init = this._origInit;
        this._proto = this._origInit = null;
        Main.screenShield?._dialog?._macw1yLock?.();
    }
}
