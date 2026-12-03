// macW1Y Lite — Mission Control look for the GNOME window overview:
//  * no search field (Spotlight is ⌘Space; it comes back for Launchpad and
//    when the user starts typing);
//  * only the current desktop is shown, neighbours do not peek in from the
//    sides (they still slide in while switching);
//  * window captions name the app ("Системные настройки"), not the window
//    title; no close button and no app icon on the previews.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as WindowPreview from 'resource:///org/gnome/shell/ui/windowPreview.js';
import * as WorkspacesView from 'resource:///org/gnome/shell/ui/workspacesView.js';
import Shell from 'gi://Shell';

export class MissionControl {
    enable() {
        this._r = [];
        const patch = (proto, name, make) => {
            if (!proto?.[name])
                return;
            const orig = proto[name];
            proto[name] = make(orig);
            this._r.push(() => (proto[name] = orig));
        };

        patch(WorkspacesView.WorkspacesView?.prototype, '_updateWorkspacesState', orig => function (...args) {
            orig.apply(this, args);
            const adj = this._scrollAdjustment;
            this._workspaces?.forEach((w, i) => {
                const d = Math.min(1, Math.abs(adj.value - i));
                w.opacity = Math.round(255 * (1 - d));
            });
        });

        const proto = WindowPreview.WindowPreview?.prototype;
        patch(proto, '_getCaption', orig => function () {
            const app = Shell.WindowTracker.get_default().get_window_app(this.metaWindow);
            return app?.get_name() ?? orig.call(this);
        });
        patch(proto, '_windowCanClose', () => () => false);
        // no app icon badge over the previews
        patch(proto, '_init', orig => function (...args) {
            orig.apply(this, args);
            this._icon?.hide();
        });

        const controls = Main.overview._overview?._controls;
        const entry = controls?._searchEntryBin ?? controls?._searchEntry;
        const adj = controls?._stateAdjustment;
        if (entry && adj) {
            const search = Main.overview.searchController ?? controls._searchController;
            const sync = () => {
                const v = adj.value;
                const active = search?.searchActive;
                entry.opacity = active ? 255 : Math.round(255 * Math.min(1, Math.max(0, v - 1)));
            };
            const ids = [adj.connect('notify::value', sync)];
            if (search)
                ids.push(search.connect('notify::search-active', sync));
            sync();
            this._r.push(() => {
                adj.disconnect(ids[0]);
                if (ids[1])
                    search.disconnect(ids[1]);
                entry.opacity = 255;
            });
        }
    }

    disable() {
        this._r?.reverse().forEach(f => f());
        this._r = null;
    }
}
