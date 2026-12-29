# FrameDeck

A frame around the screen, with the Cinnamon panel as its top side and a dashboard that comes down from the
middle of it (where the window title is), for
Cinnamon (X11) 6.4 to 6.8. Colours are taken from the wallpaper (light, dark or automatic).
It is the shell of MacMint's **Halo** theme (`frame` in the settings file) and is part of the MacMint package.

The layout is inspired by desktop shells of the Hyprland world (caelestia among them); the code is
written from scratch for Cinnamon and no artwork is copied.

```
framedeck on --mode auto
framedeck off
```

| Part | Where |
|---|---|
| Shell (frame, panel colours, dashboard) | `extension/framedeck@macmint/extension.js` |
| Colours, on/off | `bin/framedeck` → `~/.config/framedeck/palette.json` |
| Package | `../build-deb.sh <version>`, with the rest of MacMint |
| Words on screen, five languages | `SAY` and `DATES` in `extension.js` |

While it is on, the Cinnamon panels are hidden and give their space back; switching it off (or
Cinnamon disabling the extension) brings them back. Panel settings are not changed.

## Not there yet (beta)

- Launcher with a wallpaper carousel at the bottom edge.
- Notifications joined to the top right corner; hover cards on the bar.
- System tray icons: they live in the hidden panel.
- Only the main monitor gets the frame.
- Automatic window tiling is not part of this: Cinnamon does not tile by itself.
