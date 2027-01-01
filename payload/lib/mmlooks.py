#!/usr/bin/python3
"""The looks that come with MacMint: one material for everything that has one. Nothing is locked: they only set what the
pages of Settings, WaveDock, GlassDeck, Media Deck and Glimmer set too.

  mmlooks.py apply NAME      prism, dusk or daylight. The look of now is saved first, among My Looks (its name is printed)
  mmlooks.py current         which of them is in use, if any
"""
import json, os, shutil, subprocess, sys, time
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gio
HERE = os.path.dirname(os.path.realpath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import mmglass_ui

CONF = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
STATE = os.path.join(os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state"), "macmint", "snapshots")
KEY, KEY_COMMAND = "<Super>b", "macmint-board --dashboard"

# what each sets; everything else (wallpaper, fonts, icons, pinned apps, places and sizes, the Dashboard's tabs) stays.
# "mode" None: light or dark as it is
LOOKS = {
    "prism": {
        "title": "Prism", "words": "Liquid Glass everywhere: it bends what is behind it, and its letters turn light or dark by themselves",
        "mode": None,
        "panel": {"shape": "islands", "islands_glass": True, "islands_frost": False, "island_border": False},
        "popups": {"style": "mist"},
        "launcher": {"style": "mist", "theme": "auto"},
        "board": {"island_look": "bar", "island_hidden": False},
        "windows": "active",
        "desklets": {"look": "mist"},
        "wavedock": {"theme": "liquid", "color_scheme": "auto"},
        "glassdeck": {"mode": "liquid", "appearance": "auto"},
        "media-deck": {"style": "liquid", "appearance": "auto"},
        "glimmer": {"background": "system"}},
    "dusk": {
        "title": "Dusk", "words": "Dark frosted glass: a light blur under an even shade, with white letters on all of it",
        "mode": "dark",
        "panel": {"shape": "islands", "islands_glass": True, "islands_frost": True, "island_border": False},
        "popups": {"style": "frosted", "glass_dark": False, "tint": 66},
        "launcher": {"style": "frost", "theme": "auto", "tint": -1},
        "board": {"island_look": "bar", "island_hidden": False},
        "windows": "off",
        "desklets": {"look": "glass", "tint": 66},
        "wavedock": {"theme": "translucent", "color_scheme": "auto", "translucent_opacity": 0.66, "blur": True},
        "glassdeck": {"mode": "glass", "appearance": "auto", "glass_in_dark": True},
        "media-deck": {"style": "frosted", "appearance": "auto"},
        "glimmer": {"background": "dark"}},
    "daylight": {
        "title": "Daylight", "words": "White and clean, with one plain black menu bar and no island. The Dashboard opens at the middle of the top edge",
        "mode": "light",
        "panel": {"shape": "standard", "islands_glass": False, "islands_frost": False, "island_border": False, "style": "tinted", "strength": 100, "text_shadow": 0},
        "popups": {"style": "matte"},
        "launcher": {"style": "matte", "theme": "auto"},
        "board": {"island_look": "white", "island_hidden": True},
        "windows": "off",
        "desklets": {"look": "card"},
        "wavedock": {"theme": "matte", "color_scheme": "auto"},
        "glassdeck": {"mode": "matte", "appearance": "auto"},
        "media-deck": {"style": "matte", "appearance": "auto"},
        "glimmer": {"background": "white"}}}
# where each part is kept; (file, the key in config.json that macmint-apply puts there again)
FILES = {"panel": ("macmint/panelbg.json", "panel"), "popups": ("macmint/popups.json", "popups"), "launcher": ("macmint/launcher.json", "launcher"),
         "board": ("framedeck/dashboard.json", None), "wavedock": ("wavedock/config.json", None), "glassdeck": ("glassdeck/config.json", None),
         "media-deck": ("media-deck/config.json", None), "glimmer": ("glimmer/config.json", None)}
APPS = ("wavedock", "glassdeck", "media-deck", "glimmer")
RUNNING = {"wavedock": r"[w]avedock\.py", "glassdeck": r"/usr/bin/[g]lassdeck", "media-deck": r"[m]edia-deck"}


def read(path):
    try:
        with open(os.path.join(CONF, path), encoding="utf-8") as f:
            found = json.load(f)
    except (OSError, ValueError):
        found = {}
    return found if isinstance(found, dict) else {}


def write(path, data):
    path = os.path.realpath(os.path.join(CONF, path))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".mm-tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(path + ".mm-tmp", path)


def here(app):
    return shutil.which(app) is not None or os.path.exists(os.path.expanduser(f"~/.local/bin/{app}"))


def parts(name):
    """What to set where the program is installed -> {part: {key: value}}"""
    return {part: values for part, values in LOOKS[name].items() if part in FILES and (part not in APPS or here(part))}


def desklets():
    """Those on the desktop that have a material; a picture is its own. -> [(number, what is chosen for it)]"""
    items = read("macmint/desklets.json").get("items")
    there = [e.split(":")[1] for e in Gio.Settings.new("org.cinnamon").get_strv("enabled-desklets") if e.startswith("macmint-desklet@macmint:")]
    return [(i, o) for i, o in (items.items() if isinstance(items, dict) else ()) if i in there and isinstance(o, dict) and o.get("type") != "photo"]


def has(saved, values):
    # a Media Deck from before it knew Frosted is given Liquid Glass
    return all(saved.get(k) == v or (k, v, saved.get(k)) == ("style", "frosted", "liquid") for k, v in values.items())


def current():
    """The look everything has now, or None once one thing of it was changed."""
    config = read("macmint/config.json")
    if config.get("preset") == "frame" or not mmglass_ui.island():
        return None
    for name, look in LOOKS.items():
        if look["mode"] in (None, config.get("mode")) and mmglass_ui.window_glass()["windows"] == look["windows"] and \
                all(has(read(FILES[part][0]), values) for part, values in parts(name).items()) and \
                all(has({"look": "card", **o}, look["desklets"]) for _i, o in desklets()):
            return name
    return None


def picture(name, wallpaper, dark_now):
    """A small drawing of the desktop in this look, on the wallpaper of now: bar, window, menu and dock.
    wallpaper() gives its address; dark_now() whether the desktop is dark."""
    gi.require_version("Gdk", "3.0"); gi.require_version("GdkPixbuf", "2.0")
    from gi.repository import Gdk, GdkPixbuf, Gtk
    look, wide, high = LOOKS[name], 196, 122
    area = Gtk.DrawingArea(halign=Gtk.Align.CENTER); area.set_size_request(wide, high)
    kept = {}

    def load():
        """The wallpaper sharp, and softened by way of a tiny copy."""
        uri = wallpaper()
        if kept.get("uri") != uri:
            kept.update(uri=uri, sharp=None, soft=None)
            try:
                whole = GdkPixbuf.Pixbuf.new_from_file_at_scale(Gio.File.new_for_uri(uri).get_path(), -1, high * 2, True)
                w = min(whole.get_width(), round(whole.get_height() * wide / high)); h = min(whole.get_height(), round(w * high / wide))
                cut = whole.new_subpixbuf((whole.get_width() - w) // 2, (whole.get_height() - h) // 2, w, h)
                smooth = GdkPixbuf.InterpType.BILINEAR
                kept["sharp"] = cut.scale_simple(wide, high, smooth)
                kept["soft"] = cut.scale_simple(24, 15, GdkPixbuf.InterpType.HYPER).scale_simple(wide, high, smooth)
            except Exception:                   # a video, or no picture at all
                pass

    def shape(cr, x, y, w, h, r):
        r = min(r, w / 2, h / 2); cr.new_sub_path()
        for cx, cy, turn in ((x + w - r, y + r, -0.5), (x + w - r, y + h - r, 0), (x + r, y + h - r, 0.5), (x + r, y + r, 1)):
            cr.arc(cx, cy, r, turn * 3.14159265, (turn + 0.5) * 3.14159265)
        cr.close_path()

    def back(cr, which):
        if kept.get(which):
            Gdk.cairo_set_source_pixbuf(cr, kept[which], 0, 0)
        else:
            cr.set_source_rgb(0.33, 0.45, 0.62)
        cr.paint()

    def pane(cr, x, y, w, h, r):
        cr.save(); shape(cr, x, y, w, h, r); cr.clip()
        if name == "prism":                     # larger inside than out, as through a lens; a bright rim
            cr.save(); cr.translate(x + w / 2, y + h / 2); cr.scale(1.35, 1.35); cr.translate(-x - w / 2, -y - h / 2); back(cr, "sharp"); cr.restore()
            cr.set_source_rgba(*((0.08, 0.08, 0.1, 0.18) if dark_now() else (1, 1, 1, 0.22))); cr.paint()
        elif name == "dusk":
            back(cr, "soft"); cr.set_source_rgba(0.08, 0.08, 0.1, 0.58); cr.paint()
        else:
            cr.set_source_rgb(1, 1, 1); cr.paint()
        cr.restore()
        shape(cr, x + 0.5, y + 0.5, w - 1, h - 1, r); cr.set_line_width(1)
        cr.set_source_rgba(*{"prism": (1, 1, 1, 0.75), "dusk": (1, 1, 1, 0.16), "daylight": (0, 0, 0, 0.12)}[name]); cr.stroke()

    def draw(_w, cr):
        load()
        dark = dark_now() if look["mode"] is None else look["mode"] == "dark"
        ink = (1, 1, 1) if name == "dusk" or name == "prism" else (0.15, 0.15, 0.17)

        def bar(x, y, w, h=3, a=0.9, c=None):
            shape(cr, x, y, w, h, h / 2); cr.set_source_rgba(*(c or ink), a); cr.fill()
        shape(cr, 0, 0, wide, high, 9); cr.clip(); back(cr, "sharp")
        # a window, as the theme has it
        if name == "prism":
            pane(cr, 20, 26, 108, 68, 10)
        shape(cr, 24, 30, 100, 60, 7); cr.set_source_rgb(*((0.09, 0.09, 0.1) if dark else (0.98, 0.98, 0.99))); cr.fill()
        for i, c in enumerate(((1, 0.37, 0.34), (1, 0.74, 0.18), (0.16, 0.79, 0.25))):
            cr.arc(31 + i * 6, 37, 1.9, 0, 6.3); cr.set_source_rgb(*c); cr.fill()
        for i, w in enumerate((62, 78, 48)):
            bar(32, 50 + i * 10, w, 3, 0.28, (1, 1, 1) if dark else (0, 0, 0))
        # the menu bar: three islands, or one black bar
        if look["panel"]["shape"] == "islands":
            for x, w in ((5, 34), (wide / 2 - 30, 60), (wide - 49, 44)):
                pane(cr, x, 4, w, 13, 7)
        else:
            cr.rectangle(0, 0, wide, 13); cr.set_source_rgb(0, 0, 0); cr.fill()
        y, white = 9 if look["panel"]["shape"] == "islands" else 5, (1, 1, 1)
        bar(12, y, 18, 3, 0.9, white); bar(wide / 2 - 16, y, 32, 3, 0.9, white); bar(wide - 40, y, 27, 3, 0.9, white)
        # an open menu, and the dock
        pane(cr, 134, 24, 54, 60, 8)
        for i, w in enumerate((34, 26, 38, 22)):
            bar(142, 34 + i * 12, w)
        pane(cr, 48, 99, 100, 18, 8)
        for i, c in enumerate(((0.04, 0.52, 1), (0.2, 0.78, 0.35), (1, 0.58, 0), (0.69, 0.32, 0.87), (1, 0.22, 0.37))):
            shape(cr, 55 + i * 18, 102, 12, 12, 3.5); cr.set_source_rgb(*c); cr.fill()
    area.connect("draw", draw)
    return area


def running(app):
    return subprocess.run(["pgrep", "-u", str(os.getuid()), "-f", RUNNING[app]], capture_output=True).returncode == 0


def apply_command():
    beside = os.path.join(HERE, "..", "..", "bin", "macmint-apply")
    return os.path.realpath(beside) if os.path.exists(beside) else shutil.which("macmint-apply") or "macmint-apply"


def free_name(title):
    name, n = f"Before {title}", 2
    while os.path.exists(os.path.join(STATE, name)):
        name, n = f"Before {title} {n}", n + 1
    return name


def give_key():
    """A key for the Dashboard, unless it has one or this one is taken."""
    import mmshortcuts
    entries = mmshortcuts.load()
    mine = [e for e in entries if (e.command or "").strip() == KEY_COMMAND]
    if mine and not any(e.accels for e in mine) and not mmshortcuts.conflicts(KEY, entries):
        mmshortcuts.set_accels(mine[0], [KEY])


def keep(config):
    """macmint-apply puts what the file says: first write there what is on the desktop, which may have been chosen elsewhere."""
    face = Gio.Settings.new("org.cinnamon.desktop.interface")
    for key, now in (("font", face.get_string("font-name")), ("icon_theme", face.get_string("icon-theme")), ("cursor_theme", face.get_string("cursor-theme"))):
        if now and not (key == "icon_theme" and now.startswith("Papirus") and not config.get(key)):      # MacMint's own, for light or dark
            config[key] = now
    config["wallpaper"] = ""
    if isinstance(config.get("slideshow"), dict):
        config["slideshow"]["enabled"] = Gio.Settings.new("org.cinnamon.desktop.background.slideshow").get_boolean("slideshow-enabled")


def apply(name):
    """-> the name the look from before was saved under, or "" when it was one of these, untouched."""
    look, saved = LOOKS[name], ""
    unnamed = current() is None
    subprocess.run([apply_command(), "--quiet", "--snapshot", "previous"], check=True, capture_output=True)     # for "Undo last apply"
    if unnamed:
        saved = free_name(look["title"])
        shutil.copytree(os.path.join(STATE, "previous"), os.path.join(STATE, saved))
    want = parts(name)
    # WaveDock and GlassDeck write their settings on the way out: they go first, and come back afterwards
    back = [app for app in ("wavedock", "glassdeck") if app in want and running(app) and not has(read(FILES[app][0]), want[app])]
    for app in back:
        subprocess.run([app, "--quit"], capture_output=True, timeout=20)
    for _ in range(40):
        if not any(running(app) for app in back):
            break
        time.sleep(0.15)
    config = read("macmint/config.json")
    config["preset"] = "custom"
    keep(config)
    if look["mode"]:
        config["mode"] = look["mode"]
    config["features"] = {**(config.get("features") or {}), "transparent": True}
    for part, values in want.items():
        path, also = FILES[part]
        now = read(path)
        if part == "media-deck" and values["style"] == "frosted" and subprocess.run(["media-deck", "--style", "frosted", "--version"], capture_output=True).returncode:
            values = {**values, "style": "liquid"}          # one from before it knew Frosted
        write(path, {**now, **values})
        if also:
            config[also] = {**(config.get(also) or now), **values}
    write("macmint/config.json", config)
    mmglass_ui.set_window_glass(look["windows"], mmglass_ui.window_glass()["width"])
    if desklets():
        store = read("macmint/desklets.json")
        for ident, _o in desklets():
            store["items"][ident].update(look["desklets"])
        write("macmint/desklets.json", store)
    if not mmglass_ui.island():
        mmglass_ui.set_island(True)
    if look["board"]["island_hidden"]:
        give_key()
    # the themes, the menu bar and whatever else hangs on light or dark
    done = subprocess.run([apply_command(), "--quiet"], capture_output=True, text=True, env=dict(os.environ, MACMINT_SKIP_PREVIOUS="1"))
    for app in back:            # macmint-apply starts them too, unless they are off in Features
        if not running(app):
            subprocess.Popen([app], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    if "media-deck" in want and running("media-deck"):
        subprocess.run(["media-deck", "--style", read(FILES["media-deck"][0])["style"]], capture_output=True, timeout=20)
    if done.returncode:
        raise RuntimeError((done.stdout + done.stderr).strip()[-600:])
    return saved


if __name__ == "__main__":
    if sys.argv[1:2] == ["current"]:
        print(current() or "")
    elif len(sys.argv) == 3 and sys.argv[1] == "apply" and sys.argv[2] in LOOKS:
        try:
            print(apply(sys.argv[2]))
        except (RuntimeError, subprocess.SubprocessError, OSError) as e:
            sys.exit(f"{e}\n{getattr(e, 'stderr', '') or ''}".strip())
    else:
        sys.exit(__doc__)
