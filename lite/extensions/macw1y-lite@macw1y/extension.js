// macW1Y Lite — one small extension instead of the modpack's patch stack.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {DevApi} from './dev.js';
import {Genie} from './genie.js';
import {Launchpad} from './launchpad.js';
import {Appearance} from './theme.js';
import {AirPodsPopup} from './airpods.js';
import {MacPanel} from './panel.js';
import {MacMenuBar} from './menubar.js';

export default class MacW1YLite extends Extension {
    enable() {
        this._panel = new MacPanel(this.dir);
        this._menubar = new MacMenuBar(this.dir);
        this._genie = new Genie();
        this._launchpad = new Launchpad();
        this._dev = new DevApi();
        this._appearance = new Appearance();
        this._airpods = new AirPodsPopup();
        this._parts = [this._appearance, this._panel, this._menubar, this._genie, this._launchpad, this._airpods, this._dev];
        for (const part of this._parts) {
            try {
                part.enable();
            } catch (e) {
                console.error(`[macw1y-lite] enable failed: ${e}\n${e.stack}`);
            }
        }
    }

    disable() {
        for (const part of [...(this._parts ?? [])].reverse()) {
            try {
                part?.disable();
            } catch (e) {
                console.error(`[macw1y-lite] disable failed: ${e}`);
            }
        }
        this._parts = this._genie = this._panel = this._launchpad = this._dev = this._appearance = this._airpods = this._menubar = null;
    }
}
