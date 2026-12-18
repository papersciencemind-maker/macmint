#!/usr/bin/env bash
# MacMint installer — one command turns Linux Mint Cinnamon into a macOS look-alike.
#   ./install.sh               install deps + apply (dark)
#   ./install.sh --light       light variant
#   ./install.sh --icons       fetch WhiteSur icons + cursors from GitHub and use them (default icons: Papirus)
#   ./install.sh --mac-keys    also add mac-style shortcuts
# Any other option is passed through to macmint-apply (see bin/macmint-apply --help).
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
ICONS=0; PASS=()
for a in "$@"; do case "$a" in --icons) ICONS=1; PASS+=("--whitesur-icons");; *) PASS+=("$a");; esac; done

echo "• installing small dependencies (fonts-inter, dconf-cli, papirus fallback icons) — sudo may ask for your password"
sudo apt-get install -y fonts-inter dconf-cli papirus-icon-theme >/dev/null || echo "  (apt step skipped/failed — continuing)"

if [ "$ICONS" = 1 ]; then
  T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
  echo "• fetching WhiteSur icons and cursors"
  git clone --depth 1 https://github.com/vinceliuice/WhiteSur-icon-theme "$T/icons"
  git clone --depth 1 https://github.com/vinceliuice/WhiteSur-cursors   "$T/cursors"
  (cd "$T/icons"   && ./install.sh -d "$HOME/.icons" >/dev/null)
  (cd "$T/cursors" && ./install.sh >/dev/null) || true
fi

for app in wavedock glassdeck; do
  command -v $app >/dev/null && continue
  ans=n; [ -t 0 ] && read -r -p "• $app (part of the MacMint family) is not installed. Download it from GitHub and install it now? [Y/n] " ans; ans=${ans:-y}
  case "$ans" in [Yy]*)
    T="$(mktemp -d)"
    curl -fsSL -o "$T/rel.json" "https://api.github.com/repos/papersciencemind-maker/$app/releases/latest" 2>/dev/null || true
    url=$(python3 - "$T/rel.json" "$app" <<'PY' 2>/dev/null || true
import json, sys
d = json.load(open(sys.argv[1])); app = sys.argv[2]
print(next((a["browser_download_url"] for a in d["assets"] if a["name"].startswith(app + "_") and a["name"].endswith("_all.deb")), ""))
PY
)
    case "$url" in https://github.com/papersciencemind-maker/$app/*)
      curl -fsSL -o "$T/$app.deb" "$url" && sudo apt-get install -y "$T/$app.deb" >/dev/null || echo "  ($app could not be installed — continuing)";;
      *) echo "  (could not find the $app package — get it from https://github.com/papersciencemind-maker/$app/releases/latest)";; esac
    rm -rf "$T";;
  *) echo "  skipped $app (you can add it later from MacMint Settings > Get apps)";; esac
done

exec "$HERE/bin/macmint-apply" ${PASS[@]+"${PASS[@]}"}
