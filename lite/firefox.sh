#!/usr/bin/env bash
# macW1Y Lite — Safari look for Firefox: installs firefox/userChrome.css into
# every Firefox profile and enables userChrome loading. Takes effect on the
# next Firefox start. Undo: delete <profile>/chrome/userChrome.css and the
# macW1Y lines of <profile>/user.js.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
for root in "$HOME/.config/mozilla/firefox" "$HOME/.mozilla/firefox"; do
    [ -f "$root/profiles.ini" ] || continue
    for prof in "$root"/*/; do
        [ -f "$prof/prefs.js" ] || continue
        mkdir -p "$prof/chrome"
        install -m 644 "$HERE/firefox/userChrome.css" "$prof/chrome/userChrome.css"
        touch "$prof/user.js"
        sed -i '/macW1Y/d;/legacyUserProfileCustomizations\.stylesheets/d;/browser\.tabs\.inTitlebar/d' "$prof/user.js"
        cat >> "$prof/user.js" <<'PREFS'
// macW1Y: Safari look (lite/firefox.sh)
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true); // macW1Y
user_pref("browser.tabs.inTitlebar", 1); // macW1Y
PREFS
        echo "  firefox: $(basename "$prof")"
    done
done
