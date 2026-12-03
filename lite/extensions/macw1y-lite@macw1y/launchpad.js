// macW1Y Lite — Launchpad, macOS 14/15 style:
//  * only apps over the blurred wallpaper (workspace previews fade out and the
//    space GNOME reserves for them goes to the grid);
//  * 7 × 5 icons per page spread over the screen;
//  * folders are icon-sized rounded squares with a 3 × 3 preview.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ControlsState} from 'resource:///org/gnome/shell/ui/overviewControls.js';

const ROWS = 5;
const COLUMNS = 7;
const FOLDER_SLOTS = 9;

export class Launchpad {
    enable() {
        const controls = Main.overview._overview?._controls;
        if (!controls?._stateAdjustment)
            return;
        this._controls = controls;
        this._targets = [controls._workspacesDisplay, controls._thumbnailsBox].filter(Boolean);
        controls._stateAdjustment.connectObject('notify::value', () => this._sync(), this);
        this._sync();

        this._patchLayout(controls.layout_manager);
        this._patchGrid(controls._appDisplay);
        this._patchFolders();
    }

    _sync() {
        // ControlsState: HIDDEN=0, WINDOW_PICKER=1, APP_GRID=2
        const v = this._controls._stateAdjustment.value;
        const fade = Math.min(1, Math.max(0, 2 - v));
        const opacity = Math.round(255 * (v <= 1 ? 1 : fade));
        for (const a of this._targets)
            a.opacity = opacity;
    }

    // In APP_GRID state GNOME keeps a strip of small workspaces above the
    // grid; macOS has none, so give that height to the app grid.
    _patchLayout(layout) {
        if (!layout?._getAppDisplayBoxForState)
            return;
        this._layout = layout;
        const orig = layout._getAppDisplayBoxForState;
        layout._getAppDisplayBoxForState = function (state, box, searchHeight, dashHeight, workspacesBox, spacing) {
            const r = orig.call(this, state, box, searchHeight, dashHeight, workspacesBox, spacing);
            if (state === ControlsState.APP_GRID) {
                const lift = workspacesBox.get_height() + spacing;
                r.set_origin(r.x1, r.y1 - lift);
                r.set_size(r.get_width(), r.get_height() + lift);
            }
            return r;
        };
        this._restoreLayout = () => {
            delete layout._getAppDisplayBoxForState;
            layout.layout_changed();
        };
        layout.layout_changed();
    }

    _patchGrid(appDisplay) {
        const grid = appDisplay?._grid;
        const lm = grid?.layout_manager;
        if (!lm)
            return;
        const saved = {rows: lm.max_row_spacing, cols: lm.max_column_spacing};
        grid.setGridModes([{rows: ROWS, columns: COLUMNS}]);
        lm.max_row_spacing = 140;
        lm.max_column_spacing = 160;
        grid.queue_relayout();
        this._restoreGrid = () => {
            grid.setGridModes(null);
            lm.max_row_spacing = saved.rows;
            lm.max_column_spacing = saved.cols;
            grid.queue_relayout();
        };
    }

    _patchFolders() {
        const proto = AppDisplay.FolderView?.prototype;
        if (!proto?.createFolderIcon)
            return;
        const orig = proto.createFolderIcon;
        proto.createFolderIcon = function (size) {
            // app icon artwork fills ~80 % of its canvas; match that square
            const box = Math.round(size * 0.8);
            const pad = Math.round(box * 0.1);
            const layout = new Clutter.GridLayout({row_homogeneous: true, column_homogeneous: true});
            const icon = new St.Widget({
                layout_manager: layout,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                style_class: 'macw1y-folder-icon',
                style: `width: ${box - 2 * pad}px; height: ${box - 2 * pad}px; padding: ${pad}px; ` +
                    `margin: ${Math.round((size - box) / 2)}px; border-radius: ${Math.round(box * 0.225)}px;`,
            });
            const sub = Math.floor((box - 2 * pad) / 3.3);
            const items = this._orderedItems ?? [];
            for (let i = 0; i < FOLDER_SLOTS; i++) {
                const bin = new St.Bin({style: `width: ${sub}px; height: ${sub}px;`});
                if (i < items.length)
                    bin.child = items[i].app.create_icon_texture(sub);
                layout.attach(bin, i % 3, Math.floor(i / 3), 1, 1);
            }
            return icon;
        };
        this._restoreFolders = () => {
            proto.createFolderIcon = orig;
        };
        this._refreshFolders();
    }

    _refreshFolders() {
        const ad = this._controls?._appDisplay;
        for (const item of ad?._orderedItems ?? []) {
            if (item instanceof AppDisplay.FolderIcon)
                item.icon?.update?.();
        }
    }

    disable() {
        this._controls?._stateAdjustment?.disconnectObject(this);
        for (const a of this._targets ?? [])
            a.opacity = 255;
        this._restoreLayout?.();
        this._restoreGrid?.();
        this._restoreFolders?.();
        this._refreshFolders();
        this._restoreLayout = this._restoreGrid = this._restoreFolders = null;
        this._controls = this._targets = this._layout = null;
    }
}
