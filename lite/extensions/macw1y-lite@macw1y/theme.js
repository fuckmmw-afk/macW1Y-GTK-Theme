// macW1Y Lite — Appearance: shell theme follows the system light/dark setting,
// like macOS. Light → macW1Y-Sonoma, dark → macW1Y-Sonoma-Dark (via user-theme).
// Legacy GTK3 apps (Disks, LibreOffice, Boxes...) follow too: Adwaita/Adwaita-dark
// under the macOS layer in ~/.config/gtk-3.0/gtk.css.
import Gio from 'gi://Gio';

const IFACE = 'org.gnome.desktop.interface';
const USER_THEME = 'org.gnome.shell.extensions.user-theme';

export class Appearance {
    enable() {
        const src = Gio.SettingsSchemaSource.get_default();
        if (!src.lookup(USER_THEME, true))
            return;
        this._iface = new Gio.Settings({schema_id: IFACE});
        this._theme = new Gio.Settings({schema_id: USER_THEME});
        this._iface.connectObject('changed::color-scheme', () => this._sync(), this);
        this._sync();
    }

    _sync() {
        const dark = this._iface.get_string('color-scheme') === 'prefer-dark';
        const want = dark ? 'macW1Y-Sonoma-Dark' : 'macW1Y-Sonoma';
        const cur = this._theme.get_string('name');
        if (cur.startsWith('macW1Y-Sonoma') && cur !== want)
            this._theme.set_string('name', want);

        const gtk = this._iface.get_string('gtk-theme');
        const wantGtk = dark ? 'Adwaita-dark' : 'Adwaita';
        if ((gtk.startsWith('macW1Y') || gtk.startsWith('Adwaita')) && gtk !== wantGtk)
            this._iface.set_string('gtk-theme', wantGtk);
    }

    disable() {
        this._iface?.disconnectObject(this);
        this._iface = this._theme = null;
    }
}
