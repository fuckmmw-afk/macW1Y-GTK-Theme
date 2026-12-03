#!/usr/bin/env bash
# Dev mode: push lite/ changes into the running session without a re-login.
#   dev-sync.sh [part...]   — copies extension + themes, reloads the theme and
#                             the named extension parts (e.g. menubar panel).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT="$HOME/.local/share/gnome-shell/extensions/macw1y-lite@macw1y"
cp -a "$HERE/extensions/macw1y-lite@macw1y/." "$EXT/"
T="$HERE/theme/macW1Y-Sonoma/gnome-shell"
cat "$T/base-light.css" "$T/sonoma-light.css" > "$HOME/.themes/macW1Y-Sonoma/gnome-shell/gnome-shell.css"
cat "$T/base-dark.css" "$T/sonoma.css" > "$HOME/.themes/macW1Y-Sonoma-Dark/gnome-shell/gnome-shell.css"
for v in macW1Y-Sonoma macW1Y-Sonoma-Dark; do cp -a "$T/assets" "$HOME/.themes/$v/gnome-shell/"; done
D=(gdbus call --session --dest org.macw1y.LiteDev --object-path /org/macw1y/LiteDev --method)
"${D[@]}" org.macw1y.LiteDev.ReloadTheme >/dev/null
for p in "$@"; do "${D[@]}" org.macw1y.LiteDev.ReloadPart "$p"; done
