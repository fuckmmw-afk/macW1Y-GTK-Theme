#!/usr/bin/env bash
# Undo lite/apply.sh: bring back the modpack extensions, services and the
# full dconf snapshot taken before the switch.
set -euo pipefail
EXT_DIR="$HOME/.local/share/gnome-shell/extensions"
PARK_DIR="$HOME/.local/share/gnome-shell/extensions-modpack-disabled"
BACKUP="$(cat "$HOME/.cache/macw1y-backup-path" 2>/dev/null || true)"

if [ -d "$PARK_DIR" ]; then
    for d in "$PARK_DIR"/*/; do
        [ -d "$d" ] || continue
        uuid="$(basename "$d")"
        rm -rf "${EXT_DIR:?}/$uuid"
        mv "$d" "$EXT_DIR/$uuid"
    done
fi
rm -rf "$EXT_DIR/macw1y-lite@macw1y"
rm -f "$HOME/.config/autostart/mac-ensure-extensions.desktop" "$HOME/.config/macw1y/lite-enabled"
for u in mac-app-manager.service mac-monitor-persist.service mac-screenshot-daemon.service \
         mac-theme-sync.service mac-integrity-check.timer; do
    systemctl --user enable "$u" >/dev/null 2>&1 || true
done
if [ -n "$BACKUP" ] && [ -f "$BACKUP/dconf-full.ini" ]; then
    dconf load / < "$BACKUP/dconf-full.ini"
fi
systemctl --user disable --now macw1y-round-icons.path >/dev/null 2>&1 || true
systemctl --user disable --now macw1y-airpods-handoff.service >/dev/null 2>&1 || true
gsettings set org.gnome.desktop.interface icon-theme "macW1Y"
echo "Reverted to the modpack. Log out and back in."
rm -f "$HOME/.config/environment.d/90-macw1y-frames.conf"
