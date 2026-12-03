// macW1Y Lite — AirPods / Bluetooth headphones: macOS-style popup with the
// battery level when they connect (and when the level first becomes known).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DEVICE = 'org.bluez.Device1';
const BATTERY = 'org.bluez.Battery1';
const AUDIO_ICONS = ['audio-headphones', 'audio-headset', 'audio-card'];

export class AirPodsPopup {
    enable() {
        this._cancel = new Gio.Cancellable();
        this._pending = new Map();
        Gio.DBusObjectManagerClient.new_for_bus(Gio.BusType.SYSTEM,
            Gio.DBusObjectManagerClientFlags.NONE, 'org.bluez', '/',
            null, this._cancel, (o, res) => {
                try {
                    this._mgr = Gio.DBusObjectManagerClient.new_for_bus_finish(res);
                } catch (e) {
                    if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.warn(`[macw1y-lite] bluez: ${e.message}`);
                    return;
                }
                this._mgr.connectObject('interface-proxy-properties-changed',
                    (m, obj, iface, changed) => this._onChanged(obj, iface, changed), this);
            });
    }

    _isAudio(dev) {
        const icon = dev.get_cached_property('Icon')?.unpack() ?? '';
        const name = dev.get_cached_property('Alias')?.unpack() ?? '';
        return AUDIO_ICONS.includes(icon) || /airpods|beats/i.test(name);
    }

    _onChanged(obj, iface, changed) {
        const props = changed.deep_unpack();
        const name = iface.get_interface_name();
        const path = obj.get_object_path();
        if (name === DEVICE && 'Connected' in props) {
            if (!props.Connected.unpack() || !this._isAudio(iface))
                return;
            this._show(obj);
            // battery usually arrives a few seconds after the connection
            this._pending.set(path, GLib.get_monotonic_time());
        } else if (name === BATTERY && 'Percentage' in props) {
            const t = this._pending.get(path);
            if (t && GLib.get_monotonic_time() - t < 20 * GLib.USEC_PER_SEC) {
                this._pending.delete(path);
                this._show(obj);
            }
        }
    }

    _show(obj) {
        const dev = obj.get_interface(DEVICE);
        if (!dev)
            return;
        const alias = dev.get_cached_property('Alias')?.unpack() ?? 'Headphones';
        const pct = obj.get_interface(BATTERY)?.get_cached_property('Percentage')?.unpack();
        const icon = Gio.ThemedIcon.new_with_default_fallbacks(
            /airpods/i.test(alias) ? 'audio-headphones-symbolic' : 'audio-headset-symbolic');
        const label = pct === undefined ? `${alias} — подключено` : `${alias} — ${pct}%`;
        Main.osdWindowManager.showAll(icon, label, pct === undefined ? null : pct / 100, 1);
    }

    disable() {
        this._cancel?.cancel();
        this._mgr?.disconnectObject(this);
        this._mgr = this._cancel = null;
        this._pending?.clear();
    }
}
