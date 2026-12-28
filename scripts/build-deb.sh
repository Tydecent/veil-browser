#!/usr/bin/env bash
# Builds dist/veil-browser_<version>_amd64.deb from this source tree and an Electron 45 Linux x64 distribution.
# Usage: VEIL_ELECTRON=/path/to/electron/dist ./scripts/build-deb.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./package.json').version")"
ARCH="amd64"
PKG="veil-browser"
ELECTRON_DIST="${VEIL_ELECTRON:-$ROOT/node_modules/electron/dist}"
if [ ! -x "$ELECTRON_DIST/electron" ]; then
  echo "error: Electron distribution not found at $ELECTRON_DIST" >&2
  echo "       set VEIL_ELECTRON to an Electron Linux x64 dist directory (containing the 'electron' binary)." >&2
  exit 1
fi

STAGE="${VEIL_STAGE_DIR:-/tmp/veil-deb-stage}"
rm -rf "$STAGE"
mkdir -p "$STAGE/DEBIAN" "$STAGE/opt/$PKG/resources" "$STAGE/usr/bin" \
         "$STAGE/usr/share/applications" "$STAGE/usr/share/doc/$PKG"

# ---- Electron runtime ----
cp -a "$ELECTRON_DIST/." "$STAGE/opt/$PKG/"
rm -f "$STAGE/opt/$PKG/resources/default_app.asar"
rm -f "$STAGE/opt/$PKG/resources/app.asar"
rm -rf "$STAGE/opt/$PKG/resources/app"

# ---- Application payload ----
APP_STAGE="$(mktemp -d)"
cp "$ROOT/package.json" "$APP_STAGE/package.json"
cp -a "$ROOT/src" "$APP_STAGE/src"
mkdir -p "$APP_STAGE/node_modules/@leichtgewicht"
cp -a "$ROOT/node_modules/dns-packet" "$APP_STAGE/node_modules/dns-packet"
cp -a "$ROOT/node_modules/@leichtgewicht/ip-codec" "$APP_STAGE/node_modules/@leichtgewicht/ip-codec"

ASAR_MODULE="${VEIL_ASAR_MODULE:-}"
if [ -z "$ASAR_MODULE" ]; then
  for candidate in "$ROOT/node_modules/@electron/asar" "$ELECTRON_DIST/../@electron/asar"; do
    if [ -d "$candidate" ]; then ASAR_MODULE="$candidate"; break; fi
  done
fi
if [ -n "$ASAR_MODULE" ]; then
  node -e "const asar=require(process.argv[1]); asar.createPackage(process.argv[2], process.argv[3]).then(()=>console.log('asar packed'))" \
    "$ASAR_MODULE" "$APP_STAGE" "$STAGE/opt/$PKG/resources/app.asar"
else
  echo "note: @electron/asar not found, installing app as an unpacked directory (resources/app)"
  cp -a "$APP_STAGE" "$STAGE/opt/$PKG/resources/app"
fi
rm -rf "$APP_STAGE"

# ---- Launcher ----
cat > "$STAGE/usr/bin/$PKG" <<'LAUNCH'
#!/bin/sh
# Chromium refuses to run as root with its sandbox enabled; fall back for root sessions only.
if [ "$(id -u)" = "0" ]; then
  exec /opt/veil-browser/electron --no-sandbox "$@"
fi
exec /opt/veil-browser/electron "$@"
LAUNCH
chmod 0755 "$STAGE/usr/bin/$PKG"

# ---- Desktop entry ----
cat > "$STAGE/usr/share/applications/$PKG.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Veil 隐迹浏览器
Name[en]=Veil Browser
GenericName=Privacy Browser
Comment=反追踪浏览器：WebRTC / DNS / 时区 / 语言 / 字体 / Intl 伪装
Exec=/usr/bin/veil-browser %U
Icon=veil-browser
Terminal=false
Categories=Network;WebBrowser;Security;
MimeType=text/html;text/htm;x-scheme-handler/http;x-scheme-handler/https;
StartupNotify=true
StartupWMClass=veil-browser
DESKTOP

# ---- Icons ----
for size in 16 24 32 48 64 128 256 512; do
  dir="$STAGE/usr/share/icons/hicolor/${size}x${size}/apps"
  mkdir -p "$dir"
  cp "$ROOT/src/assets/icons/veil-${size}.png" "$dir/veil-browser.png"
done

# ---- Docs ----
cp "$ROOT/README.md" "$STAGE/usr/share/doc/$PKG/README.md"
mkdir -p "$STAGE/usr/share/doc/$PKG/docs"
cp "$ROOT/docs/DEVELOPMENT.md" "$ROOT/docs/PRIVACY.md" "$STAGE/usr/share/doc/$PKG/docs/"
cat > "$STAGE/usr/share/doc/$PKG/copyright" <<'COPY'
Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/
Upstream-Name: veil-browser
Files: *
Copyright: Veil Browser contributors
License: MIT
 The application source is distributed under the MIT License.
 Bundled Electron runtime components are covered by their respective licenses;
 see /opt/veil-browser/LICENSE and /opt/veil-browser/LICENSES.chromium.html.
COPY

# ---- Maintainer scripts ----
cat > "$STAGE/DEBIAN/postinst" <<'POSTINST'
#!/bin/sh
set -e
if [ -f /opt/veil-browser/chrome-sandbox ]; then
  chown root:root /opt/veil-browser/chrome-sandbox 2>/dev/null || true
  chmod 4755 /opt/veil-browser/chrome-sandbox 2>/dev/null || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
exit 0
POSTINST
chmod 0755 "$STAGE/DEBIAN/postinst"

cat > "$STAGE/DEBIAN/postrm" <<'POSTRM'
#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
exit 0
POSTRM
chmod 0755 "$STAGE/DEBIAN/postrm"

# ---- control ----
INSTALLED_SIZE="$(du -sk "$STAGE/opt" "$STAGE/usr" | awk '{s+=$1} END {print s}')"
cat > "$STAGE/DEBIAN/control" <<CONTROL
Package: $PKG
Version: $VERSION
Section: web
Priority: optional
Architecture: $ARCH
Installed-Size: $INSTALLED_SIZE
Depends: libgtk-3-0t64 | libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0t64 | libatspi2.0-0, libsecret-1-0, libgbm1, libasound2t64 | libasound2, libdrm2, libxkbcommon0, libxcomposite1, libxdamage1, libxfixes3, libxrandr2
Maintainer: Veil Browser <veil@localhost>
Homepage: https://ippure.com/claude
Description: Veil 隐迹浏览器 — 反追踪桌面浏览器
 面向 Ubuntu / Linux 的反追踪浏览器：在页面脚本运行前统一改写
 WebRTC、DNS 解析路径、时区、首选语言、已安装字体、Intl 区域与
 getTimezoneOffset()，并提供加密历史记录与 Cookie 管理。
CONTROL

mkdir -p "$ROOT/dist"
OUT="$ROOT/dist/${PKG}_${VERSION}_${ARCH}.deb"
dpkg-deb --build --root-owner-group "$STAGE" "$OUT"
echo "built: $OUT"
