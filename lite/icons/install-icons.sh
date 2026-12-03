#!/usr/bin/env bash
# Install the icon auto-rounder, build the rounded theme and switch to it.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
install -Dm755 "$HERE/macw1y-round-icons" "$HOME/.local/bin/macw1y-round-icons"
install -Dm644 "$HERE/macw1y-round-icons.service" "$HOME/.config/systemd/user/macw1y-round-icons.service"
install -Dm644 "$HERE/macw1y-round-icons.path" "$HOME/.config/systemd/user/macw1y-round-icons.path"
install -Dm755 "$HERE/macw1y-settings-icons" "$HOME/.local/bin/macw1y-settings-icons"
"$HOME/.local/bin/macw1y-round-icons"
"$HOME/.local/bin/macw1y-settings-icons"
gsettings set org.gnome.desktop.interface icon-theme 'macW1Y-Rounded'
systemctl --user daemon-reload
systemctl --user enable --now macw1y-round-icons.path
