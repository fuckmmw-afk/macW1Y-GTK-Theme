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
