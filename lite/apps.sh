#!/usr/bin/env bash
# macW1Y Lite — macOS 14/15 (Russian) names for the stock apps, as seen in
# the menu bar, the dock tooltips, ⌘Tab, Launchpad and Spotlight.
#
# Writes ~/.local/share/applications/<id>.desktop overrides: the system file
# (or an existing local override, which keeps its Exec wrapper) with every
# Name/Name[xx] of the main [Desktop Entry] replaced by one Name. Actions keep
# their own names. Undo: delete the overrides listed in RENAMED.
set -euo pipefail

declare -A NAMES=(
    [org.gnome.Nautilus]='Finder'
    [org.gnome.Settings]='Системные настройки'
    [org.gnome.Software]='App Store'
    [org.mozilla.firefox]='Safari'
    [org.gnome.SystemMonitor]='Мониторинг системы'
    [org.gnome.TextEditor]='TextEdit'
    [org.gnome.Snapshot]='Photo Booth'
    [org.gnome.Loupe]='Просмотр'
    [org.gnome.Showtime]='QuickTime Player'
    [org.gnome.Decibels]='Музыка'
    [org.gnome.DiskUtility]='Дисковая утилита'
    [org.gnome.Logs]='Консоль'
    [org.gnome.Tour]='Советы'
    [org.gnome.Yelp]='Справка Mac'
    [org.gnome.SimpleScan]='Захват изображений'
    [org.gnome.Characters]='Просмотр символов'
)

LOCAL="$HOME/.local/share/applications"
mkdir -p "$LOCAL"
for id in "${!NAMES[@]}"; do
    src="$LOCAL/$id.desktop"
    [ -f "$src" ] || src="/usr/share/applications/$id.desktop"
    [ -f "$src" ] || continue
    python3 - "$src" "$LOCAL/$id.desktop" "${NAMES[$id]}" <<'EOF'
import re, sys
src, dst, name = sys.argv[1:]
out, section, done = [], None, False
for line in open(src, encoding='utf-8').read().splitlines():
    m = re.match(r'^\[(.+)\]\s*$', line)
    if m:
        section = m.group(1)
    elif section == 'Desktop Entry' and re.match(r'^Name(\[[^]]+\])?=', line):
        if not done:
            out.append(f'Name={name}')
            done = True
        continue
    out.append(line)
open(dst, 'w', encoding='utf-8').write('\n'.join(out) + '\n')
EOF
    echo "  $id → ${NAMES[$id]}"
done
update-desktop-database "$LOCAL" 2>/dev/null || true
