#!/bin/bash
# Renders the panel-applet button themes (MacMint-<style>) from the same SVGs the title bar uses.
# Needs inkscape; run from the repo root. The result is committed under payload/.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$HERE/payload/applets/maximus-buttons@hanspr/themes"
BASE=WhiteSur-Dark-solid
for st in color glossy symbols grey outline; do
  if [ "$st" = color ]; then src="$HOME/.themes/$BASE/metacity-1/titlebuttons"
  else "$HERE/bin/macmint-buttons" --base "$BASE" --style "$st" >/dev/null; src="$HOME/.themes/$BASE-btn$st/metacity-1/titlebuttons"; fi
  d="$OUT/MacMint-$st"; rm -rf "$d"; mkdir -p "$d"
  cp "$OUT/Mac-OS-X/style.css" "$d/style.css"
  for k in close minimize maximize; do
    inkscape -w 20 -h 20 "$src/titlebutton-$k.svg" -o "$d/$k.png" >/dev/null 2>&1
    inkscape -w 20 -h 20 "$src/titlebutton-$k-hover.svg" -o "$d/${k}_focused.png" >/dev/null 2>&1
  done
  echo "MacMint-$st"
done
"$HERE/bin/macmint-buttons" --clean >/dev/null
