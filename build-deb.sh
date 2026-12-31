#!/usr/bin/env bash
# Builds dist/macmint_<ver>_all.deb — install it and the theme applies itself at the user's next login.
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"; VER="${1:-1.0.0}"
B="$(mktemp -d)"; trap 'rm -rf "$B"' EXIT; P="$B/macmint_${VER}_all"
mkdir -p "$P/DEBIAN" "$P/usr/bin" "$P/usr/share/macmint" "$P/etc/xdg/autostart" "$P/usr/share/applications"
cp -r "$HERE/payload" "$P/usr/share/macmint/"
install -m755 "$HERE/bin/macmint-apply" "$P/usr/bin/macmint-apply"
install -m755 "$HERE/bin/macmint-appcss" "$P/usr/bin/macmint-appcss"
install -m755 "$HERE/bin/macmint-settings" "$P/usr/bin/macmint-settings"
install -m755 "$HERE/bin/macmint-blackify" "$P/usr/bin/macmint-blackify"
install -m755 "$HERE/bin/macmint-rc" "$P/usr/bin/macmint-rc"
install -m755 "$HERE/bin/macmint-buttons" "$P/usr/bin/macmint-buttons"
install -m755 "$HERE/bin/macmint-panelbg" "$P/usr/bin/macmint-panelbg"
install -m755 "$HERE/bin/macmint-launcher" "$P/usr/bin/macmint-launcher"
install -m755 "$HERE/bin/macmint-livewall" "$P/usr/bin/macmint-livewall"
install -m755 "$HERE/bin/macmint-lockscreen" "$P/usr/bin/macmint-lockscreen"
install -Dm644 "$HERE/payload/extras/macmint-pin.nemo_action" "$P/usr/share/nemo/actions/macmint-pin.nemo_action"
install -m755 "$HERE/bin/macmint-update" "$P/usr/bin/macmint-update"
install -m755 "$HERE/bin/macmint-shelf" "$P/usr/bin/macmint-shelf"
install -m755 "$HERE/bin/macmint-board" "$P/usr/bin/macmint-board"
install -m755 "$HERE/bin/macmint-preview" "$P/usr/bin/macmint-preview"
install -m755 "$HERE/bin/macmint-gesture" "$P/usr/bin/macmint-gesture"
install -m755 "$HERE/bin/macmint-edges" "$P/usr/bin/macmint-edges"
install -m755 "$HERE/bin/macmint-album" "$P/usr/bin/macmint-album"
# the file chooser with pictures: there for the desktop to use, once it is switched on in Settings
install -m755 "$HERE/bin/macmint-filechooser" "$P/usr/bin/macmint-filechooser"
mkdir -p "$P/usr/share/xdg-desktop-portal/portals" "$P/usr/share/dbus-1/services"
cat > "$P/usr/share/xdg-desktop-portal/portals/macmint.portal" <<D
[portal]
DBusName=org.freedesktop.impl.portal.desktop.macmint
Interfaces=org.freedesktop.impl.portal.FileChooser;
D
cat > "$P/usr/share/dbus-1/services/org.freedesktop.impl.portal.desktop.macmint.service" <<D
[D-BUS Service]
Name=org.freedesktop.impl.portal.desktop.macmint
Exec=/usr/bin/macmint-filechooser --service
D
# the logged-in user may read the touchpad (only the touchpad), for the edge slides
mkdir -p "$P/usr/lib/udev/rules.d"
echo 'ACTION!="remove", KERNEL=="event*", ENV{ID_INPUT_TOUCHPAD}=="1", TAG+="uaccess"' > "$P/usr/lib/udev/rules.d/70-macmint-touchpad.rules"
cat > "$P/DEBIAN/postinst" <<'D'
#!/bin/sh
set -e
if [ "$1" = configure ] && command -v udevadm >/dev/null; then
  udevadm control --reload || true
  udevadm trigger --subsystem-match=input --action=change || true
fi
D
cat > "$P/DEBIAN/prerm" <<'D'
#!/bin/sh
set -e
if [ "$1" = remove ]; then
  echo "MacMint: this removes the program only. Your desktop keeps the look, because it is stored in your home folder."
  echo "MacMint: to get the desktop from before MacMint back, use MacMint Settings > My Looks > Remove MacMint"
  echo "MacMint: (or run macmint-apply --uninstall as yourself before removing the package; install it again if it is gone)."
fi
D
chmod 755 "$P/DEBIAN/postinst" "$P/DEBIAN/prerm"
cat > "$P/etc/xdg/autostart/macmint-edges.desktop" <<D
[Desktop Entry]
Type=Application
Name=MacMint touchpad edges
Exec=macmint-edges
OnlyShowIn=X-Cinnamon;
NoDisplay=true
D
echo "$VER" > "$P/usr/share/macmint/VERSION"
cat > "$P/etc/xdg/autostart/macmint-firstrun.desktop" <<D
[Desktop Entry]
Type=Application
Name=MacMint first-run
Exec=sh -c 'm="\$HOME/.local/state/macmint/.applied"; if [ -e "\$m" ]; then macmint-apply --quiet --refresh; else macmint-apply --quiet && mkdir -p "\$(dirname "\$m")" && touch "\$m"; fi'
OnlyShowIn=X-Cinnamon;
X-GNOME-Autostart-Delay=5
NoDisplay=true
D
cat > "$P/etc/xdg/autostart/macmint-update.desktop" <<D
[Desktop Entry]
Type=Application
Name=MacMint update check
Exec=macmint-update notify
OnlyShowIn=X-Cinnamon;
X-GNOME-Autostart-Delay=60
NoDisplay=true
D
cat > "$P/usr/share/applications/macmint.desktop" <<D
[Desktop Entry]
Type=Application
Name=MacMint Settings
Comment=Fonts, icons, buttons and macOS-style features
Exec=macmint-settings
Icon=macmint
Categories=Settings;
D
# the Halo theme's shell, FrameDeck
FRAMEDECK="$HERE/framedeck"
mkdir -p "$P/usr/share/cinnamon/extensions" "$P/usr/bin"
cp -r "$FRAMEDECK/extension/"*@macmint "$P/usr/share/cinnamon/extensions/"
# the island is the same Dashboard without the frame: it brings FrameDeck's code and the glass along
cp "$FRAMEDECK/extension/framedeck@macmint/extension.js" "$P/usr/share/cinnamon/extensions/macmint-island@macmint/shell.js"
cp "$HERE/payload/desklets/macmint-desklet@macmint/glass.js" "$P/usr/share/cinnamon/extensions/macmint-island@macmint/glass.js"
install -m755 "$FRAMEDECK/bin/framedeck" "$P/usr/bin/framedeck"
cat > "$P/DEBIAN/control" <<D
Package: macmint
Version: $VER
Architecture: all
Maintainer: MacMint <noreply@example.invalid>
Depends: python3, python3-gi, python3-gi-cairo, gir1.2-gtk-3.0, dconf-cli, cinnamon, libglib2.0-bin, fontconfig, gir1.2-gdkpixbuf-2.0
Conflicts: framedeck
Replaces: framedeck
Provides: framedeck
Recommends: gir1.2-gtk-4.0, gir1.2-gnomedesktop-3.0, pulseaudio-utils, wget, mpv, fonts-inter, papirus-icon-theme, python3-pil, libnotify-bin, policykit-1, poppler-utils, unrar, p7zip-full, gir1.2-gtksource-4, gstreamer1.0-gtk3, gstreamer1.0-plugins-good, gstreamer1.0-libav, gir1.2-gstreamer-1.0, ffmpeg, x11-xserver-utils
Suggests: wavedock, glassdeck, glimmer
Section: x11
Priority: optional
Description: One-click macOS look for Linux Mint Cinnamon
 WhiteSur GTK/window theme, macOS-style menu bar with traffic lights,
 blur/transparent panel, and ready-made settings for WaveDock and GlassDeck.
 Applies automatically at first login; undo with "macmint-apply --revert".
D
mkdir -p "$HERE/dist"
for z in 16 32 48 64 128 256 512; do
  install -Dm644 "$HERE/assets/macmint-$z.png" "$P/usr/share/icons/hicolor/${z}x${z}/apps/macmint.png"
done
install -Dm644 "$HERE/assets/macmint.svg" "$P/usr/share/icons/hicolor/scalable/apps/macmint.svg"
install -Dm644 "$HERE/NOTICE.md" "$P/usr/share/doc/macmint/NOTICE.md"
cat > "$P/usr/share/doc/macmint/copyright" <<D
MacMint is free software: GNU General Public License, version 3 (/usr/share/common-licenses/GPL-3).
The work of others it carries, and the license of each: NOTICE.md in this folder.
D
find "$P" -name __pycache__ -prune -exec rm -r {} +
fakeroot dpkg-deb --build "$P" "$HERE/dist/macmint_${VER}_all.deb" >/dev/null
echo "built $HERE/dist/macmint_${VER}_all.deb"
