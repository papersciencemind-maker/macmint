"""What is new in this version: a card on the Updates page and a line above the pages. Closed with its button, it stays away; else it goes by
itself a week after it was first seen. Only a version with an entry here has one; a small fix keeps the card of the version before it."""
import json, os, re, time
from gi.repository import Gtk

STATE = os.path.join(os.path.expanduser("~"), ".local/state/macmint/whatsnew.json")
WEEK = 7 * 86400
PAGE = "https://github.com/papersciencemind-maker/macmint/releases"

# newest first: version, [(title, what it is, page of Settings it is on)], [(package, name, version, what is new in it)]
NEWS = [("1.144.0", [
    ("Ready-made looks", "Prism, Dusk and Daylight set one look everywhere with a click. Your look of now is saved first.", "restore"),
    ("Liquid Glass", "Glass that bends what is behind it, for the menu bar, menus, desklets, apps and the window in use.", "glass"),
    ("Halo", "A second theme: one frame around the screen, in the colors of your wallpaper.", "theme"),
    ("Dashboard", "Rest the pointer on the middle of the menu bar: calendar, music, files on their way, clips and more.", "dashboard"),
    ("Desklets", "Clock, calendar, weather, music, notes and photos on the desktop.", "desktop"),
    ("Touchpad edges", "Slide along the edges of the touchpad for volume and brightness, or tap its corners.", "touchpad"),
    ("Lighter on the computer", "Glass is drawn again only when something behind it changes.", None),
], [
    ("wavedock", "WaveDock", "1.11.0", "Liquid Glass that swells around the icons, and a new color panel."),
    ("glassdeck", "GlassDeck", "1.37.0", "Liquid Glass, fonts and sizes for text on screenshots, and a new color panel."),
    ("media-deck", "Media Deck", "2.7.1", "Liquid Glass and Frosted."),
    ("lumi", "Lumi", "0.9.23", "Colors are chosen right where you need them, with an eyedropper."),
])]


def number(version):
    return tuple(int(x) for x in re.findall(r"\d+", version or "")[:3]) or (0,)


def installed():
    """The version of this package; a folder with the sources has none, it is the newest."""
    try:
        with open(os.path.join(os.path.dirname(os.path.realpath(__file__)), "../../VERSION"), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return NEWS[0][0]


def read():
    try:
        with open(STATE, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def write(d):
    try:
        os.makedirs(os.path.dirname(STATE), exist_ok=True)
        with open(STATE + ".new", "w", encoding="utf-8") as f:
            json.dump(d, f)
        os.replace(STATE + ".new", STATE)
    except OSError:                     # shown once more, no harm
        pass


def current(version, now=None):
    """The entry to show to someone who has this version, or None: none for it, closed, or a week old."""
    now = time.time() if now is None else now
    entry = next((e for e in NEWS if number(e[0]) <= number(version)), None)
    if not entry:
        return None
    d = read()
    if d.get("version") != entry[0]:
        return entry
    since = d.get("since")
    return None if d.get("closed") or isinstance(since, (int, float)) and now - since > WEEK else entry


def seen(entry, now=None):
    """It is on the screen: the week begins. True the first time."""
    if read().get("version") == entry[0]:
        return False
    write({"version": entry[0], "since": time.time() if now is None else now})
    return True


def unread(entry):
    return read().get("version") != entry[0]


def close(entry):
    write({**read(), "version": entry[0], "closed": True})


def card(win, box, entry):
    """Put it at the end of the page's box."""
    whole = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=box.get_spacing())
    version, items, apps = entry

    def away(*_):
        close(entry)
        whole.destroy()
        win.news_told()
    head = Gtk.Box(spacing=8)
    title = Gtk.Label(label="WHAT'S NEW", xalign=0); title.get_style_context().add_class("mm-section")
    which = Gtk.Label(label=f"MacMint {version}", valign=Gtk.Align.END); which.get_style_context().add_class("mm-sub")
    x = Gtk.Button(relief=Gtk.ReliefStyle.NONE, valign=Gtk.Align.CENTER, tooltip_text="Close")
    x.set_image(Gtk.Image.new_from_icon_name("window-close-symbolic", Gtk.IconSize.BUTTON))
    x.get_style_context().add_class("mm-chevron"); x.connect("clicked", away)
    x.get_accessible().set_name("Close")
    head.pack_start(title, False, False, 0); head.pack_start(which, False, False, 0); head.pack_end(x, False, False, 0)
    whole.pack_start(head, False, False, 0)
    rows = []
    for name, what, page in items:
        show = None
        if page:
            show = Gtk.Button(label="Show"); show.get_style_context().add_class("mm-soft")
            show.connect("clicked", lambda _b, page=page: win.go(page))
        rows.append(win.row(name, show, what))
    for package, name, least, what in apps:
        have = win.app_version(package)
        if have and number(have) >= number(least):
            rows.append(win.row(f"{name} {have}", None, what))
    win.card(whole, rows)
    foot = Gtk.Box(spacing=8)
    note = Gtk.Label(label="This card goes away by itself after a week.", xalign=0, wrap=True); note.get_style_context().add_class("mm-sub")
    foot.pack_start(note, True, True, 0)
    foot.pack_end(Gtk.LinkButton.new_with_label(PAGE, "All changes"), False, False, 0)
    whole.pack_start(foot, False, False, 0)
    box.pack_start(whole, False, False, 0)
    whole.close = x
    return whole
