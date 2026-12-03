#!/usr/bin/env bash
# Build and install LibrePods (AirPods: ANC/Transparency/Adaptive, battery,
# ear detection, conversational awareness) into ~/.local, autostart in tray.
set -euo pipefail
sudo dnf install -y qt6-qtbase-devel qt6-qtconnectivity-devel qt6-qtmultimedia-devel \
    qt6-qtdeclarative-devel openssl-devel pulseaudio-libs-devel cmake gcc-c++ git
SRC="$HOME/.local/src/librepods"
[ -d "$SRC" ] || git clone --depth 1 https://github.com/librepods-org/librepods.git "$SRC"
cmake -S "$SRC/linux" -B "$SRC/linux/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$HOME/.local"
cmake --build "$SRC/linux/build" -j"$(nproc)"
cmake --install "$SRC/linux/build"
mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/librepods.desktop" <<EOD
[Desktop Entry]
Type=Application
Name=LibrePods
Exec=$HOME/.local/bin/librepods --hide
Icon=librepods
X-GNOME-Autostart-enabled=true
EOD
nohup "$HOME/.local/bin/librepods" --hide >/dev/null 2>&1 &
echo "LibrePods installed. Its icon is in the top bar; control: librepods-ctl noise:anc|transparency|adaptive|off"
