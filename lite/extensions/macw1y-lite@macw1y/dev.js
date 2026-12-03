// macW1Y Lite — developer hooks for visual QA (only when ~/.config/macw1y/dev-mode exists).
//
//   gdbus call --session --dest org.macw1y.LiteDev --object-path /org/macw1y/LiteDev \
//     --method org.macw1y.LiteDev.Screenshot /tmp/shot.png
//   ... --method org.macw1y.LiteDev.Show quick-settings|date|logo|app|apps|overview|close
//   ... --method org.macw1y.LiteDev.ReloadTheme
//
// Lets the theme be checked against macOS reference screenshots without the
// user having to take photos. Nothing is exported when the flag file is absent.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const IFACE = `
<node>
  <interface name="org.macw1y.LiteDev">
    <method name="Screenshot">
      <arg type="s" direction="in" name="path"/>
      <arg type="b" direction="out" name="ok"/>
    </method>
    <method name="Show">
      <arg type="s" direction="in" name="what"/>
    </method>
    <method name="ReloadTheme"/>
    <method name="ReloadPart">
      <arg type="s" direction="in" name="name"/>
      <arg type="b" direction="out" name="ok"/>
    </method>
    <method name="Eval">
      <arg type="s" direction="in" name="code"/>
      <arg type="s" direction="out" name="result"/>
    </method>
  </interface>
</node>`;

export class DevApi {
    constructor(ext) {
        this._ext = ext;
    }

    enable() {
        const flag = GLib.build_filenamev([GLib.get_home_dir(), '.config', 'macw1y', 'dev-mode']);
        if (!GLib.file_test(flag, GLib.FileTest.EXISTS))
            return;
        this._impl = Gio.DBusExportedObject.wrapJSObject(IFACE, this);
        this._impl.export(Gio.DBus.session, '/org/macw1y/LiteDev');
        this._nameId = Gio.bus_own_name_on_connection(Gio.DBus.session,
            'org.macw1y.LiteDev', Gio.BusNameOwnerFlags.NONE, null, null);
    }

    disable() {
        if (this._nameId)
            Gio.bus_unown_name(this._nameId);
        this._impl?.unexport();
        this._impl = null;
        this._nameId = 0;
    }

    async ScreenshotAsync([path], invocation) {
        try {
            const file = Gio.File.new_for_path(path);
            const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
            const shot = new Shell.Screenshot();
            await shot.screenshot(false, stream);
            stream.close(null);
            invocation.return_value(new GLib.Variant('(b)', [true]));
        } catch (e) {
            invocation.return_dbus_error('org.macw1y.LiteDev.Error', String(e));
        }
    }

    Show(what) {
        const panel = Main.panel;
        const menus = {
            'quick-settings': panel.statusArea.quickSettings?.menu,
            'date': panel.statusArea.dateMenu?.menu,
            'logo': panel.statusArea['macw1y-logo']?.menu,
            'app': panel.statusArea['macw1y-app']?.menu,
        };
        panel.menuManager.activeMenu?.close(false);
        if (what === 'close') {
            Main.overview.hide();
        } else if (what === 'apps') {
            Main.overview.showApps();
        } else if (what === 'overview') {
            Main.overview.show();
        } else if (menus[what]) {
            Main.overview.hide();
            menus[what].open(false);
        }
    }

    ReloadTheme() {
        Main.loadTheme();
    }

    async ReloadPartAsync([name], invocation) {
        try {
            const ok = await this._ext.reloadPart(name);
            invocation.return_value(new GLib.Variant('(b)', [ok]));
        } catch (e) {
            invocation.return_dbus_error('org.macw1y.LiteDev.Error', `${e}\n${e.stack}`);
        }
    }

    // Inspect shell state while tuning the theme (session bus, dev mode only).
    async EvalAsync([code], invocation) {
        try {
            // eslint-disable-next-line no-new-func
            const fn = new Function('Main', 'global', `return (async () => { ${code} })();`);
            const r = await fn(Main, global);
            invocation.return_value(new GLib.Variant('(s)', [String(typeof r === 'object' ? JSON.stringify(r) : r)]));
        } catch (e) {
            invocation.return_dbus_error('org.macw1y.LiteDev.Error', `${e}\n${e.stack}`);
        }
    }
}
