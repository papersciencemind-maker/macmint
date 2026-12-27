#!/bin/sh
# Give Spotify a copy of the desktop wallpaper, for the theme's portal mode. Run again after the wallpaper changes
# and after "spicetify apply".
dir=${1:-/usr/share/spotify/Apps/xpui}
uri=$(gsettings get org.cinnamon.desktop.background picture-uri | sed "s/^'//; s/'$//")
file=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.unquote(sys.argv[1].replace("file://", "", 1)))' "$uri")
[ -f "$file" ] && convert "$file" -auto-orient -quality 92 "$dir/mm-wall.jpg"
