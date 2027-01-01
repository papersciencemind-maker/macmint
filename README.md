<p align="center"><img src="assets/macmint-256.png" width="128" alt="MacMint"></p>

# MacMint — one-click macOS look for Linux Mint (Cinnamon)

<p align="center"><a href="https://youtu.be/HP68ZbWeutE"><img src="https://img.youtube.com/vi/HP68ZbWeutE/maxresdefault.jpg" width="640" alt="Watch the MacMint video on YouTube"></a><br>
<a href="https://youtu.be/HP68ZbWeutE">▶ Watch the video (2 min)</a></p>

☕ Support my work: https://ko-fi.com/jimmakearts

Bundles everything from your hand-made setup into one pack:

| Piece | What it does |
|---|---|
| WhiteSur Dark/Light (GTK + window borders) | macOS windows, traffic-light buttons on the left |
| CBlack + transparent-panels + BlurCinnamon | translucent blurred menu bar |
| macmint-menubar + macmint-titlebar (own) | traffic lights (when a window is maximized) and the window title in the menu bar |
| Clock `Thu Dec 17  08:44`, status icons on the right | macOS menu-bar layout |
| **WaveDock** config | bottom dock, wave magnification, transparent |
| **GlassDeck** config | Control Center from the top-right hot corner |
| Inter font, Papirus icons (WhiteSur optional with `--icons`) | closest free match to SF Pro / macOS icons |

## Two themes

**Settings → Theme** has two looks, each in light and dark. Switching between them is one click and **Apply**.

**Horizon** (default): the menu bar runs across the top and the dock floats below.

<p align="center"><img src="docs/images/horizon.jpg" width="720" alt="Horizon: menu bar on top, MacMint Settings open, the dock below"></p>

**Halo**: one frame all round the screen, with the menu bar in it. Its colors come from the wallpaper, or are your own (**My color**). Rest the pointer on the middle of the bar and the **Dashboard** comes down.

<p align="center"><img src="docs/images/halo-dashboard.jpg" width="720" alt="Halo with the Dashboard open: clock, calendar and a picture"></p>

- **Dashboard**: up to eight tabs, each with the cards you pick: clock, calendar, picture, music, system load, favorite apps, a note, a countdown, about you, a shelf for files on their way, clips of words and pictures, and your workspaces with their windows to drag about. Drag a file or a window to the middle of the bar and it opens for it. **Settings → Dashboard** arranges them.
- **Notifications** come out of the frame at the top right; the bell lists the ones you missed.
- **Music bars** can dance along the edges of the desktop or in a ring.
- It speaks the language chosen in MacMint Settings.

<p align="center"><img src="docs/images/halo-media.jpg" width="720" alt="Halo in dark with the music page of the Dashboard and glass desklets"></p>

## Ready-made looks

**Settings → My Looks** has three: **Prism**, **Dusk** and **Daylight**. One click sets the same material for the menu bar, menus, Dashboard, desklets and the companion apps; the look you had is saved first.

<p align="center"><img src="docs/images/looks.jpg" width="720" alt="The same desktop in Prism, Dusk and Daylight"></p>

## Desklets

Small cards for the desktop, for both themes: clock, analog clock, calendar, weather, music, system load, a note and a photo frame (its frame plain, in your color or of Liquid Glass). Add them in **Settings → Desktop**.

<p align="center"><img src="docs/images/desklets.jpg" width="640" alt="Desklets with the Frosted look over a colorful wallpaper"></p>

- Drag a card and it lines up with its neighbors; drag its edge to resize it.
- Four looks: Solid, Frosted (blurs the wallpaper behind it), Glass (clear, bends the wallpaper at its edge) and Clear. They take the corners and colors of the rest of the desktop.
- The photo frame shows a picture, a video, a folder of both, or a shared online album. It changes every so often (a video plays to its end first, without sound), or stays on the one you like; a video then plays over and over.
- The weather comes from Open-Meteo; only the place you chose is sent.

## Video wallpaper

In **Settings → Wallpaper** videos sit in the album beside pictures: click one (or choose **Mode → Video**; `macmint-livewall --set film.mp4` from a terminal) and it plays a video behind the desktop icons, without sound, over and over. It pauses while a window fills the screen or the screen is locked. The app menu's Portal style shows it moving.

The video keeps moving behind the app menu. **Frames a second** limits the work, and where the computer has two graphics cards, **Graphics card** chooses which one does it (the integrated one is the cooler choice); if the separate card cannot play, the player goes back to the integrated one.

**Change video** makes a playlist: the videos take turns every so often, or each starts at its own hour of the day (`--rotate` from a terminal). The player changes the video itself, so nothing else is added to keep the time.

The video is drawn by **mpv** when it is installed (about a third of the processor time), and by GStreamer otherwise, or if mpv fails.

On a computer that is plugged in and has a separate graphics card to spare, **Graphics card** hands the video to it; MacMint keeps an NVIDIA card from running at its top clocks for this (about 2 W less at 1080p).

**Lock screen → Look → MacMint's** arranges the lock screen your way: date and time, your account picture, name and password field, and a music card with the cover, title and buttons. Drag each part in the live preview, roll the wheel over it to resize it, or start from one of six ready-made arrangements. **Arrange it yourself** opens the editor: the preview large, with every detail beside it. Only the arrangement changes; checking the password stays Mint's.

It can also rest on battery. A video of 30 frames a second, no larger than the screen, plays best. If opening the app menu makes the video stutter, turn on **Menus → App menu → Advanced → Keep the menu ready**: the menu is built once and only shown after that. The opening animation can be switched off there too.

## Lock screen

**Lock screen** in MacMint Settings changes Mint's lock screen: a picture of its own, how dark and how soft it is, the video wallpaper behind it, when it locks, the clock, fonts, message and what is shown. No system file is changed and Mint's own lock screen still asks for and checks the password. On Cinnamon 6.8 (Mint 27), where the lock screen is part of Cinnamon, a small MacMint extension puts the picture or the video wallpaper behind it; the video is not decoded a second time there. A video on the lock screen uses noticeably more processor than a picture (it rests with the screen off, and on battery if you choose that). (The screen you log in on after starting the computer is a different one; the page opens Mint's settings for it.)

## App menu

**Settings → Menus → App menu** chooses what the logo button and the Super key open:

- **Mint**: the usual Mint menu.
- **Panel** (default): a large panel in the middle of the screen with search, pinned apps, newly installed apps and all apps. Its width, height, icon size, theme (auto / light / dark), style (Solid, Clear, or Portal, which shows the wallpaper through the windows), tint and search box size can be set. Its corners follow the windows' corner radius and squircle setting.
- **Full screen**: the same, over the whole screen.

**Layout** can be Default, or Detailed: categories and places on the left, pinned and often used apps in the middle, and on the right the processor / memory / disk load, a calendar and recently opened files (the broom empties that list; the files stay). Every style works with both.

Type to search, move with the arrow keys, Enter opens, Esc closes. Right-click an app for the same actions as in the Mint menu (add to panel, desktop or favorites, properties, uninstall...) and to pin or unpin it.

Folders can be pinned too: **Add folder** beside Pinned, or right-click a folder in Files → **Pin to the app menu**.

## Settings app
Run **MacMint Settings** from the menu (or `macmint-settings`): choose Dark/Light, font, icon pack (live preview), cursor, window-button side, menu-bar height, wallpaper albums with preview, picture fit and slideshow timer, and switch Blur, Rounded corners, Transparent bar, WaveDock, GlassDeck, Glimmer and Mac-style shortcuts on or off. *Apply* saves to `~/.config/macmint/config.json` and runs `macmint-apply`; *Undo last apply* and *Back to my original setup* are one click.

The settings app speaks English (default), Tiếng Việt, 日本語, 中文（简体） and 한국어: pick one at the bottom of the sidebar. Translations live in `payload/i18n/strings.txt`; fixes are welcome.

### Live preview and packs
Icon pack, cursor, font, wallpaper picture and picture fit show immediately; **Apply** keeps them, closing without Apply puts them back. **Install a pack** unpacks an icon or cursor theme (.tar.gz/.tar.xz/.zip) into `~/.local/share/icons` — it never overwrites an existing theme.

### Window corners, outline and shadow
Rounded corners are drawn by the Rounded Corners extension. MacMint changes its settings in place and reloads just that extension, so windows lose their corners for a single frame (older versions switched it off for several seconds). **Window shadow** can be switched off or tuned (size, offset, strength, black / accent / custom colour); the rows only appear when they apply (for example *Dark style* only shows in Dark mode).

Corner radius, outline and shadow are previewed live too (the extension is reloaded as you change them); closing the window without Apply puts them back.

**Squircle corners:** on by default (switch it off in Windows → Corners and shadow → Advanced for plain circular arcs). It is the smooth, continuous corner shape macOS uses, built into the bundled Rounded Corners extension; corners, outline and shadow all follow the shape.

**Window button style:** Plain (flat three colours, the default), Shaded (glossy), Symbols (symbols always showing), Grey (grey until hovered) or Outline. It applies to the title bar *and* to the buttons shown in the menu bar when a window is maximized, and the button layout and style both preview live. The pictures are drawn by `macmint-buttons` (title bar) and rendered with `tools/gen-panel-buttons.sh` (menu bar).

**Menu bar page:** height, and what the bar looks like when no window is maximized: *Auto* (default; like macOS it looks at the top of the wallpaper: a bright picture gets dark text and icons with no dark bar, a darker one gets white text with a soft fade; a maximized window always gives the solid dark bar with white text), *Shadow*, *Clear*, *Tinted*, *Solid* (the theme's own bar) or *Color* (the accent color or any custom color, with an opacity slider; the text turns dark or light to suit it), plus *Darkness*, *Text shadow*, *Text weight*, and **Text size** for the window title and for the clock and status text (8–24 pt, or the theme default). All preview live; the look is written by `macmint-panelbg`.

**My Looks page:** three ready-made looks: **Prism** (Liquid Glass everywhere), **Dusk** (dark frosted glass with white letters) and **Daylight** (white and clean, one black menu bar, no island). Each sets the same material for the menu bar, Dashboard, menus, app menu, desklets, WaveDock, GlassDeck, Media Deck and Glimmer, and leaves the wallpaper, fonts, icons, pinned apps and places alone. Your look of now is saved first, and nothing is locked afterwards. Or name and save the whole current look (theme, fonts, menu bar, dock, wallpaper choice, MacMint options), then apply or delete it later in one click.

**Icons and fonts page:** icon pack, cursor and its size, then default, desktop, window-title, document and monospace fonts, text scaling, hinting, antialiasing and subpixel order (all live), a *Make it look like macOS* button (Inter + slight hinting + grayscale), and a small **font manager**: add fonts or font archives (.ttf, .otf, .zip, .tar…), remove your own, search, preview, and use one as the default. Fonts go to `~/.local/share/fonts/MacMint` (no admin rights). GlassDeck now follows the system font.

**Touchpad & Gestures page:** three and four finger swipes, pinch, spread and tap (show all windows or workspaces, show the desktop, change workspace, tile, media, the family apps…), ready-made *Like macOS* / *Like Windows* sets (in *Like macOS*, three fingers down shows the windows and up the workspaces; swiping left or right in any direction moves the highlight while the fingers move, and a three finger tap or a click opens it; a small extension, *MacMint Swipe*, does this), and the everyday touchpad settings, two finger scrolling included. A short guide on the page lists what each gesture does; the gesture settings show only while gestures are on. It writes Cinnamon's own gesture settings (Cinnamon 6.4 or newer, run by Touchégg).

**Shelf** (Apps page): while dragging files, links or text, shake the pointer left and right and a small tray appears. The tray has two sides, **Copy** and **Move**: drop onto the one you mean, go wherever you need, then drag things out again (one by one, or a whole side at once), or drag an item across to the other side. From *Copy* the file is always copied and stays on the shelf, so you can drop it in several places. From *Move* the file is moved, to another disk too; a program that only takes copies (an upload box, say) refuses it, so use *Copy* there. *Super+Z* (if free) opens and hides the tray. A click on an item shows a large quick look without opening any program: pictures and GIFs, PDF and Office documents (page by page; Office needs LibreOffice), video and sound (play button), text and code with highlighting, fonts, folders, and what is inside zip, rar, 7z, tar, iso and deb files. Drag its edges to resize it (the size is remembered); click the item again, press Esc or the cross to close it. The shelf keeps references, not copies. Shake sensitivity is set under the row's arrow.

**Peeky** (Apps page, off until you turn it on): select a file or folder in Nemo and press **Space** to see inside it without opening any program: pictures, PDF and Office documents, video and sound (**P** plays or pauses), text and code, fonts, folders and archives, as a list or as thumbnails. Arrow keys move to the next file, the zoom buttons or Ctrl + wheel make it bigger, the right button offers *Open with*, *Auto / Light / Dark* in its title bar gives it a look of its own, and Space or Esc closes it. The **ⓘ** button in its title bar (or **I**) shows the file's details: size, dates, permissions, and what the file itself records (camera and place for photos, length and codecs for video and sound, pages and author for documents).

**Pictures when choosing files** (Apps page, a trial, off until you turn it on): when Chrome, or another program that asks the desktop for a file, opens its *Open* or *Save* window, you get a grid of thumbnails in place of a list. The slider at the bottom left (or Ctrl + wheel) makes them bigger or smaller, and the button at the top right opens a preview beside the files: pictures, the first page of a PDF, a frame of a video, or the start of a text. MacMint's own Settings uses it as well. Firefox and programs that draw a file chooser of their own stay as they are.

**Liquid Glass frame** (Windows page, off until you choose it): a ring of glass around the window in use, or around every window, 4 to 24 pixels wide. It bends what is behind it, windows included, and follows the look set on the Liquid Glass page.

**Shortcuts page**: every keyboard shortcut Cinnamon knows (windows, workspaces, media, screenshots, system) plus your own, in folded groups with a search box. Click a key to change it (Esc cancels, Backspace removes it), **+** adds a second key to an action, and the arrow resets it to the default. If a key is already taken you are told who has it and can move it or use it for both; duplicates are flagged in red with a warning at the top. *New shortcut…* makes a key start any program or command. *Show quick guide* opens a window with all the shortcuts at a glance (give it a key such as Super+/; press it again, press Esc, or click elsewhere to close it; drag its title to move it, its edges to resize it, and Ctrl+scroll or the − / + buttons to zoom). Hover any shortcut for a short explanation of what it does. The last group, *MacMint apps*, gathers the family's own keys: global ones you can set here (GlassDeck's panel, filters, Night Light, screenshot editor…, Glimmer, Media Deck show / hide, SysPulse, the quick guide) and the fixed keys inside Lumi, Glimmer, GlassDeck's screenshot editor and SysPulse. Changes go straight to the desktop settings, the same ones Mint's Keyboard settings use.

**Apps page:** every app of the family has its switch, and a button to install it when it is missing: WaveDock and GlassDeck (latest `.deb` from their GitHub releases), **Glimmer** (Spotlight-style search, Super+Space), **Lumi** (picture viewer; its switch makes it the default for pictures), **Media Deck** (now-playing widget; its switch starts or stops it at once and sets whether it starts at login; *Settings* opens its own window; the package is bundled, so it installs without a Media Deck release). **SysPulse** is a light task manager (vibe-coded and experimental; the package is bundled so it installs offline). *Install everything that is missing* does just that. WhiteSur icons and cursors (into your home folder), the Inter font and Papirus icons are under Icons and fonts → *More to install*. New versions of all the apps are on the Updates page. Nothing is downloaded until you press a button, and installing a package asks for your password. `install.sh` offers the same for WaveDock and GlassDeck.

**Window buttons** (Windows page): position, style (plain, shaded, symbols, grey, outline), size and spacing, with a preview. Title bars of open windows change at once; the first button stays where it is. Apps that draw their own title bar (GTK3) change the next time they start.

**Tiling gaps:** Windows → Tiling leaves a gap (in pixels) between tiled windows, optionally around the screen edges too; it applies the next time you tile a window. The menu bar turns solid whenever any window touches it, not only a maximized one. With windows side by side (halves or quarters), drag the edge between them and both resize together.

**Everything previews live:** colours, fonts, cursor size, menu bar, tile gaps (windows already tiled move to the new gap as you change it), and switching Blur, Transparent menu bar, WaveDock, GlassDeck or Glimmer on and off. Closing Settings without *Apply* puts everything back. Only Mac-style shortcuts and Black for Qt wait for *Apply*.

**App settings:** each app has a *Settings* button. Glimmer's and Shelf's open right there (Glimmer: shortcut, background, border colour and opacity, what it searches, file types to skip, search engine, size; changes save at once and apply the next time Glimmer opens); the others open the app's own window.

**Apps that draw their own frame:** Windows → Advanced lists the apps MacMint must not add a second rounded frame to (Glimmer, Ulauncher-style launchers, tablet drivers…). Add one by its window class or press *Pick a window…* and click the app; it takes effect at once.

**Menu bar applet:** `macmint-menubar` is MacMint's own applet (window buttons and window title, one role per instance) replacing the two Maximus applets; the style, text size and background of the menu bar all follow your Settings live.

### Companion apps
WaveDock and GlassDeck settings belong to you: MacMint only seeds them from its template when no config exists yet. A running dock is never restarted or reconfigured, and your "Start at login" choice is respected. To go back to the template on purpose use **My Looks → Reset WaveDock and GlassDeck** or `macmint-apply --reset-dock --reset-glassdeck` (pinned apps are kept).

### Experimental
- **Dark style** – *Standard*, *Deep black* (blacker than Standard but still grey) or *Pure black*. Deep black and Pure black also color libadwaita and Qt/KDE apps and get a light outline.
- **Accent on window borders** – with an accent colour chosen, use it for the window outline (the *Window outline* slider sets its strength).
- **Accent color** – seven presets or any custom colour; the WhiteSur blue is rotated to your colour for GTK3/GTK4 windows (a generated `MacMint-<Base>-<hex>` theme, cleaned up when unused), libadwaita apps and Qt/KDE apps. Dark, Light, Pure black and accent changes are previewed live on the desktop; **Apply** keeps them.
- **Black for Qt / KDE apps** – writes `~/.config/kdeglobals` and sets `QT_QPA_PLATFORMTHEME` through `~/.xsessionrc`; only files carrying a MacMint marker are touched and they are removed when you switch it off.

## Install (pick one)

```bash
./install.sh            # from this folder: deps + apply (dark)
./install.sh --icons    # also download real WhiteSur icons + cursors (internet)
./install.sh --light --mac-keys
sudo apt install ./dist/macmint_<version>_all.deb   # package; applies itself at next login
```

WaveDock and GlassDeck are separate packages; the installer tells you if they're missing.

## Undo
**Settings → My Looks → Remove MacMint** puts the desktop back as it was before MacMint and then removes the program. By hand:

```bash
macmint-apply --revert      # only go back; MacMint stays installed
macmint-apply --uninstall   # go back and remove MacMint's copies of themes, applets and extensions from your home folder
sudo apt remove macmint     # then the program
```

`apt remove` on its own leaves the look on your desktop, because it is stored in your home folder. Choices you made in MacMint are moved to `~/.local/state/macmint/set-aside`, and looks you saved are kept.

## Family conventions
- **One window:** MacMint Settings and SysPulse run as a single window; opening them again from another workspace brings that window to the current workspace (`stick()` then `unstick()` then `present()`) instead of switching you away. **Lumi is the exception:** every launch is its own window on the current workspace, and it does not use stick/unstick.
- **Language:** the family reads `~/.config/macmint/language` (en, vi, ja, zh, ko). Lumi has its own `lumi/strings.txt` in the same 5-line block format as `payload/i18n/strings.txt`; a language change reaches Lumi the next time it is opened.

## Notes
- Cinnamon-only, X11. Restart the shell with Alt+F2 → `r` if the panel looks odd.
- Your existing panel applets are replaced by the menu-bar layout; the revert restores them.
- SF Pro and Apple's icons are not redistributable, so Inter + WhiteSur are used.

## Credits and licenses
MacMint's own code, the Halo shell (FrameDeck) included, is original and released under the GPL-3.0 (see `LICENSE`). The pack carries work of others that keeps its own licenses: the WhiteSur GTK theme, Blur Cinnamon and Rounded Corners (klangman), Transparent panels (germanfr), Cinnamon Maximus (Fatih Mete) and CBlack (cloweling); the menu bar applet follows the Maximus applets by hanspr. [NOTICE.md](NOTICE.md) lists each part and its license.

## Menus and notifications

Settings → Menus → *Menus and notifications*: style (Solid, Frosted, Glass, Clear), *Glass in Dark mode*, compact or normal size, tint, corner radius and border. Changes show at once and are undone if you close without Apply. The blur behind menus needs Blur Cinnamon; MacMint sets its popup and notification values.

## Menu bar shape

Settings → Menu bar → Shape: **Standard** (one bar, the default) or **Islands** (three shapes around the menu, the window title and the status icons; they stretch with their contents, and are black, Liquid Glass or Frosted).

The island and the Dashboard take the colour of the menu bar unless you choose another one (Settings → Dashboard → Island color).

Settings → Dashboard → **Hide the island** keeps the title in the bar. The Dashboard then opens at the middle of the top edge of the screen, or with its key (Super+B, unless it is taken).

## What's new

After an update, **Settings → Updates** shows a card with what is new and where to find it. Close it with its button, or leave it: it goes away by itself after a week.

## Building

`./build-deb.sh <version>` writes the package to `dist/`; everything it needs is in this repository. The Halo theme is called `frame` in the settings file and its shell lives in `framedeck/`.
