#!/usr/bin/env bash
# macW1Y Lite — switch from the heavy macW1Y 0.8 modpack runtime to a lean,
# macOS 14/15-styled GNOME:
#   user-theme + dash-to-dock + blur-my-shell + appindicator (Fedora packages)
#   + macw1y-lite (menu bar layout, genie) + macW1Y-Sonoma shell theme.
#
# Nothing is deleted: modpack extensions are moved to
# ~/.local/share/gnome-shell/extensions-modpack-disabled and services are only
# disabled. lite/revert.sh undoes everything.
#
# Run as the desktop user (not root). Re-login afterwards.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXT_DIR="$HOME/.local/share/gnome-shell/extensions"
PARK_DIR="$HOME/.local/share/gnome-shell/extensions-modpack-disabled"
STATE_DIR="$HOME/.config/macw1y"
mkdir -p "$EXT_DIR" "$PARK_DIR" "$STATE_DIR" "$HOME/.config/autostart"

say() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }

# ---------------------------------------------------------------- packages
need=()
for p in gnome-shell-extension-dash-to-dock gnome-shell-extension-blur-my-shell \
         gnome-shell-extension-appindicator gnome-shell-extension-user-theme rsms-inter-fonts; do
    rpm -q "$p" >/dev/null 2>&1 || need+=("$p")
done
if [ ${#need[@]} -gt 0 ]; then
    say "Installing: ${need[*]}"
    sudo dnf install -y "${need[@]}"
fi

# ------------------------------------------------------- modpack runtime off
say "Disabling modpack background services"
for u in mac-app-manager.service mac-monitor-persist.service mac-screenshot-daemon.service \
         mac-theme-sync.service mac-integrity-check.timer mac-integrity-check.service; do
    systemctl --user disable --now "$u" >/dev/null 2>&1 || true
done
# Autostart watchdog that force-enables the modpack extensions at every login.
if [ -f /etc/xdg/autostart/mac-ensure-extensions.desktop ]; then
    # Drop the original Hidden/enabled keys: a duplicate key leaves it running.
    { grep -vE '^(Hidden|X-GNOME-Autostart-enabled)=' /etc/xdg/autostart/mac-ensure-extensions.desktop
      echo "Hidden=true"; echo "X-GNOME-Autostart-enabled=false"; } \
        > "$HOME/.config/autostart/mac-ensure-extensions.desktop"
fi

say "Parking modpack extensions in $PARK_DIR"
for d in "$EXT_DIR"/*/; do
    uuid="$(basename "$d")"
    case "$uuid" in macw1y-lite@macw1y|macw1y-lock@macw1y) continue ;; esac
    rm -rf "${PARK_DIR:?}/$uuid"
    mv "$d" "$PARK_DIR/$uuid"
done

# --------------------------------------------------------------- lite parts
say "Installing macw1y-lite extension and macW1Y-Sonoma theme"
for e in macw1y-lite@macw1y macw1y-lock@macw1y; do
    rm -rf "${EXT_DIR:?}/$e"
    cp -a "$HERE/extensions/$e" "$EXT_DIR/"
done
T="$HERE/theme/macW1Y-Sonoma/gnome-shell"
# Light (default, macOS 14/15 light appearance) and dark variants; macw1y-lite
# switches between them when the system colour scheme changes.
mkdir -p "$HOME/.themes/macW1Y-Sonoma/gnome-shell" "$HOME/.themes/macW1Y-Sonoma-Dark/gnome-shell"
cat "$T/base-light.css" "$T/sonoma-light.css" > "$HOME/.themes/macW1Y-Sonoma/gnome-shell/gnome-shell.css"
cat "$T/base-dark.css" "$T/sonoma.css" > "$HOME/.themes/macW1Y-Sonoma-Dark/gnome-shell/gnome-shell.css"
for v in macW1Y-Sonoma macW1Y-Sonoma-Dark; do cp -a "$T/assets" "$HOME/.themes/$v/gnome-shell/"; done

# ----------------------------------------------------------------- settings
say "Applying settings"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['user-theme@gnome-shell-extensions.gcampax.github.com', 'dash-to-dock@micxgx.gmail.com', 'blur-my-shell@aunetx', 'appindicatorsupport@rgcjonas.gmail.com', 'macw1y-lite@macw1y', 'macw1y-lock@macw1y']"
gsettings set org.gnome.shell disabled-extensions "[]"
gsettings set org.gnome.shell.extensions.user-theme name 'macW1Y-Sonoma'
# Notification Center: widgets float on the wallpaper, no shared blurred panel
gsettings set org.gnome.shell.extensions.blur-my-shell.popup blur-calendar false 2>/dev/null || true
# no "Support GNOME" donation banners
gsettings set org.gnome.settings-daemon.plugins.housekeeping donation-reminder-enabled false 2>/dev/null || true
# macOS app names (Finder, Системные настройки, App Store, …)
bash "$HERE/apps.sh"
bash "$HERE/firefox.sh"
# macOS lock screen shows the wallpaper sharp
gsettings set org.gnome.shell.extensions.blur-my-shell.lockscreen blur false 2>/dev/null || true
# macOS keys: ⌘Space = Spotlight (macw1y-lite), ⌃Space = next input source
K=org.gnome.desktop.wm.keybindings
gsettings set $K switch-input-source "['<Control>space']"
gsettings set $K switch-input-source-backward "['<Shift><Control>space']"
# tray icons: monochrome, like macOS menu bar extras
A=org.gnome.shell.extensions.appindicator
gsettings set $A icon-saturation 1.0
gsettings set $A icon-opacity 255

I=org.gnome.desktop.interface
gsettings set $I font-name 'Inter 10.5'
gsettings set $I document-font-name 'Inter 11'
gsettings set $I color-scheme 'default'
gsettings set $I accent-color 'blue'
gsettings set $I enable-hot-corners false
gsettings set $I clock-show-weekday true
gsettings set $I enable-animations true
gsettings set org.gnome.desktop.wm.preferences button-layout 'close,minimize,maximize:'
gsettings set org.gnome.mutter center-new-windows true

# Keyboard: Mac layouts, Ctrl+Space switches language (like macOS).
gsettings set org.gnome.desktop.input-sources sources "[('xkb', 'us+mac'), ('xkb', 'ru+mac')]"
gsettings set org.gnome.desktop.wm.keybindings switch-input-source "['<Control>space']"
gsettings set org.gnome.desktop.wm.keybindings switch-input-source-backward "['<Shift><Control>space']"

# Dock, macOS style: bottom, fixed, centred, dots for running apps.
D=org.gnome.shell.extensions.dash-to-dock
gsettings set $D dock-position 'BOTTOM'
gsettings set $D extend-height false
gsettings set $D dock-fixed true
gsettings set $D intellihide false
gsettings set $D autohide false
gsettings set $D dash-max-icon-size 46
gsettings set $D height-fraction 0.9
gsettings set $D show-trash true
gsettings set $D show-mounts false
gsettings set $D show-apps-at-top true
gsettings set $D show-show-apps-button true
gsettings set $D running-indicator-style 'DOT'
gsettings set $D click-action 'focus-or-previews'
gsettings set $D scroll-action 'do-nothing'
gsettings set $D apply-custom-theme false
gsettings set $D custom-theme-shrink true
gsettings set $D transparency-mode 'DEFAULT'
gsettings set $D disable-overview-on-startup true
gsettings set $D isolate-workspaces false

# Blur my Shell: static (wallpaper) blur only — practically free on the GPU.
dconf reset -f /org/gnome/shell/extensions/blur-my-shell/
B=org.gnome.shell.extensions.blur-my-shell
gsettings set $B.panel blur true
gsettings set $B.panel static-blur true
gsettings set $B.panel override-background false
gsettings set $B.panel pipeline-auto-mode true
gsettings set $B.panel unblur-in-overview true
gsettings set $B.dash-to-dock blur true
gsettings set $B.dash-to-dock static-blur true
gsettings set $B.dash-to-dock override-background false
gsettings set $B.dash-to-dock pipeline-auto-mode true
gsettings set $B.overview blur true
gsettings set $B.appfolder blur false
gsettings set $B.applications blur false
gsettings set $B.lockscreen blur true
gsettings set $B.screenshot blur false
# popups: keep the blur, but let the theme draw them (BMS style 3 is dark glass)
gsettings set $B.popup override-background false
gsettings set $B.window-list blur false
gsettings set $B.coverflow-alt-tab blur false

"$HERE/gtk/apply-gtk.sh"
"$HERE/icons/install-icons.sh"
"$HERE/airpods/setup.sh"
touch "$STATE_DIR/lite-enabled"
say "Done. Log out and back in to start the lean desktop."

# Telegram (Flatpak) draws Linux-style window buttons on Wayland; under XWayland
# with "Use system window frame" it gets the theme's traffic lights.
if flatpak info org.telegram.desktop >/dev/null 2>&1; then
    flatpak override --user --env=QT_QPA_PLATFORM=xcb --socket=x11 org.telegram.desktop
fi
# No boot menu, like a Mac (Fedora's auto-hide: shown again after a failed boot,
# or hold Shift/Esc at power-on).
sudo grub2-editenv - set menu_auto_hide=1 || true
# System Settings opens as a window of fixed size like on a Mac, not maximized.
gsettings set org.gnome.Settings window-state "(900, 680, false)" 2>/dev/null || true
# Tray icons get the theme's menu-bar spacing (compact mode forces 10px padding).
gsettings set org.gnome.shell.extensions.appindicator compact-mode-enabled false 2>/dev/null || true
# Qt apps (Happ, Media Writer, ...) under XWayland: the system frame with the
# theme's traffic lights replaces Qt's own "× – □" buttons. Effective at login.
mkdir -p "$HOME/.config/environment.d"
cat > "$HOME/.config/environment.d/90-macw1y-frames.conf" <<'CONF'
# macW1Y Lite: Qt apps run under XWayland so they get the macOS traffic lights.
QT_QPA_PLATFORM=xcb;wayland
# LibreOffice through its GTK3 backend: light macOS look with traffic lights.
SAL_USE_VCLPLUGIN=gtk3
CONF
