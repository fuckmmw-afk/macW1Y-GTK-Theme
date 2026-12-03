// macW1Y Lite — one small extension instead of the modpack's patch stack.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Genie} from './genie.js';
import {MacPanel} from './panel.js';

export default class MacW1YLite extends Extension {
    enable() {
        this._panel = new MacPanel(this.dir);
        this._genie = new Genie();
        for (const part of [this._panel, this._genie]) {
            try {
                part.enable();
            } catch (e) {
                console.error(`[macw1y-lite] enable failed: ${e}\n${e.stack}`);
            }
        }
    }

    disable() {
        for (const part of [this._genie, this._panel]) {
            try {
                part?.disable();
            } catch (e) {
                console.error(`[macw1y-lite] disable failed: ${e}`);
            }
        }
        this._genie = this._panel = null;
    }
}
