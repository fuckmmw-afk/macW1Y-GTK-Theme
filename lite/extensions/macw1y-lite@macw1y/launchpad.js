// macW1Y Lite — Launchpad: the app grid shows only apps over the blurred
// wallpaper (no workspace previews above it), like macOS.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class Launchpad {
    enable() {
        const controls = Main.overview._overview?._controls;
        if (!controls?._stateAdjustment)
            return;
        this._controls = controls;
        this._targets = [controls._workspacesDisplay, controls._thumbnailsBox].filter(Boolean);
        controls._stateAdjustment.connectObject('notify::value', () => this._sync(), this);
        this._sync();
    }

    _sync() {
        // ControlsState: HIDDEN=0, WINDOW_PICKER=1, APP_GRID=2
        const v = this._controls._stateAdjustment.value;
        const fade = Math.min(1, Math.max(0, 2 - v));
        const opacity = Math.round(255 * (v <= 1 ? 1 : fade));
        for (const a of this._targets)
            a.opacity = opacity;
    }

    disable() {
        this._controls?._stateAdjustment?.disconnectObject(this);
        for (const a of this._targets ?? [])
            a.opacity = 255;
        this._controls = this._targets = null;
    }
}
