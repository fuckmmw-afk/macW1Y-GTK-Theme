#!/usr/bin/env bash
# macW1Y — AirPods support: BlueZ fast (re)connect, PipeWire AAC/mSBC/LC3,
# headset auto-switch, AVRCP media controls. Optional: ./install-librepods.sh
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$HOME/.config/wireplumber/wireplumber.conf.d"
cp "$HERE/51-macw1y-airpods.conf" "$HOME/.config/wireplumber/wireplumber.conf.d/"
sudo cp -n /etc/bluetooth/main.conf /etc/bluetooth/main.conf.macw1y-orig
sudo install -m644 "$HERE/main.conf.fc45" /etc/bluetooth/main.conf
sudo systemctl restart bluetooth
systemctl --user restart wireplumber
echo "AirPods: Bluetooth and audio configured."

# Hand-off daemon (iPhone <-> laptop switching)
install -Dm755 "$HERE/macw1y-airpods-handoff" "$HOME/.local/bin/macw1y-airpods-handoff"
install -Dm644 "$HERE/macw1y-airpods-handoff.service" "$HOME/.config/systemd/user/macw1y-airpods-handoff.service"
mkdir -p "$HOME/.config/macw1y"
[ -f "$HOME/.config/macw1y/airpods-handoff.conf" ] || printf 'enabled=true\nidle=90\nmin_play=1.5\ndevice=\n' > "$HOME/.config/macw1y/airpods-handoff.conf"
systemctl --user daemon-reload
systemctl --user enable --now macw1y-airpods-handoff.service
