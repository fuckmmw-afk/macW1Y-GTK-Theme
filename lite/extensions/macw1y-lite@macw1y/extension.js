// macW1Y Lite — one small extension instead of the modpack's patch stack.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {DevApi} from './dev.js';
import {Genie} from './genie.js';
import {Launchpad} from './launchpad.js';
import {Appearance} from './theme.js';
import {AirPodsPopup} from './airpods.js';
import {MacPanel} from './panel.js';
import {MacMenuBar} from './menubar.js';
import {Spotlight} from './spotlight.js';
import {MacOsd} from './osd.js';
import {DockMenu} from './dockmenu.js';
import {MissionControl} from './mission.js';

// name -> [file, exported class, needs extension dir]
const PARTS = [
    ['appearance', 'theme.js', 'Appearance', false],
    ['panel', 'panel.js', 'MacPanel', true],
    ['menubar', 'menubar.js', 'MacMenuBar', true],
    ['genie', 'genie.js', 'Genie', false],
    ['launchpad', 'launchpad.js', 'Launchpad', false],
    ['airpods', 'airpods.js', 'AirPodsPopup', false],
    ['spotlight', 'spotlight.js', 'Spotlight', false],
    ['osd', 'osd.js', 'MacOsd', false],
    ['dockmenu', 'dockmenu.js', 'DockMenu', false],
    ['mission', 'mission.js', 'MissionControl', false],
];
const STATIC = {Appearance, MacPanel, MacMenuBar, Genie, Launchpad, AirPodsPopup, Spotlight, MacOsd, DockMenu, MissionControl};

export default class MacW1YLite extends Extension {
    enable() {
        this._parts = new Map();
        for (const [name, , cls, needsDir] of PARTS)
            this._start(name, STATIC[cls], needsDir);
        this._dev = new DevApi(this);
        this._dev.enable();
    }

    _start(name, Cls, needsDir) {
        try {
            const part = needsDir ? new Cls(this.dir) : new Cls();
            part.enable();
            this._parts.set(name, part);
        } catch (e) {
            console.error(`[macw1y-lite] enable ${name} failed: ${e}\n${e.stack}`);
        }
    }

    _stop(name) {
        try {
            this._parts.get(name)?.disable();
        } catch (e) {
            console.error(`[macw1y-lite] disable ${name} failed: ${e}`);
        }
        this._parts.delete(name);
    }

    // Dev mode only: re-import one part from disk without a re-login. The file
    // is copied under a unique name because ES modules are cached by URL.
    async reloadPart(name) {
        const def = PARTS.find(p => p[0] === name);
        if (!def)
            throw new Error(`unknown part ${name}`);
        const [, file, cls, needsDir] = def;
        const hot = this.dir.get_child('.hot');
        try {
            hot.make_directory(null);
        } catch {}
        const copy = hot.get_child(`${file.replace('.js', '')}-${Date.now()}.js`);
        // relative imports ('./flyout.js') must still resolve to the extension dir
        const [, bytes] = this.dir.get_child(file).load_contents(null);
        const src = new TextDecoder().decode(bytes).replaceAll("from './", `from '${this.dir.get_uri()}/`);
        copy.replace_contents(new TextEncoder().encode(src), null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        const mod = await import(copy.get_uri());
        this._stop(name);
        this._start(name, mod[cls], needsDir);
        GLib.idle_add(GLib.PRIORITY_LOW, () => {
            try {
                copy.delete(null);
            } catch {}
            return GLib.SOURCE_REMOVE;
        });
        return this._parts.has(name);
    }

    disable() {
        this._dev?.disable();
        this._dev = null;
        for (const [name] of [...PARTS].reverse())
            this._stop(name);
        this._parts = null;
    }
}
