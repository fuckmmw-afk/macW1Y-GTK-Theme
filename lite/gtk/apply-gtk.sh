#!/usr/bin/env bash
# Layer the macOS 14/15 GTK4 overrides on top of the modpack's user gtk.css.
# The untouched modpack file is kept as gtk.modpack.css; re-running is safe.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
G4="$HOME/.config/gtk-4.0"
[ -f "$G4/gtk.modpack.css" ] || cp -a "$G4/gtk.css" "$G4/gtk.modpack.css"
{ cat "$G4/gtk.modpack.css"; echo; cat "$HERE/sonoma-gtk4.css"; } > "$G4/gtk.css"
# keep the accent in step for apps that read the system setting
gsettings set org.gnome.desktop.interface accent-color 'blue'
echo "GTK4 macOS 14/15 layer applied (restart apps to see it)."

G3="$HOME/.config/gtk-3.0"
if [ -f "$G3/gtk.css" ]; then
    [ -f "$G3/gtk.modpack.css" ] || cp -a "$G3/gtk.css" "$G3/gtk.modpack.css"
    { cat "$G3/gtk.modpack.css"; echo; cat "$HERE/sonoma-gtk3.css"; } > "$G3/gtk.css"
    echo "GTK3 macOS 14/15 layer applied."
fi
gsettings set org.gnome.desktop.interface color-scheme 'default'
