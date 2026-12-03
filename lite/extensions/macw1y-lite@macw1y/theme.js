// macW1Y Lite — Appearance: shell theme follows the system light/dark setting,
// like macOS. Light → macW1Y-Sonoma, dark → macW1Y-Sonoma-Dark (via user-theme).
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
    }

    disable() {
        this._iface?.disconnectObject(this);
        this._iface = this._theme = null;
    }
}
