#!/usr/bin/env python3
"""Press everything on Settings > Dashboard: after each press the tab picked must be on show, and written down.
Needs a display: xvfb-run -a python3 tests/test_dashboard.py"""
import importlib.util, json, os, subprocess, sys, tempfile, time
from importlib.machinery import SourceFileLoader
HERE = os.path.dirname(os.path.abspath(__file__))
if os.environ.get("MM_TEST_BUS") != "1":            # a bus, a home and a settings store of its own
    d = tempfile.mkdtemp(prefix="mm-board-")
    os.makedirs(d + "/run", 0o700)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("XDG_", "DBUS_", "GSETTINGS_", "DCONF_"))}
    env.update(HOME=d, XDG_RUNTIME_DIR=d + "/run", XDG_DATA_DIRS="/usr/local/share:/usr/share", MM_TEST_BUS="1", MM_TEST_HOME=d,
               GSETTINGS_BACKEND="keyfile", GTK_USE_PORTAL="0", NO_AT_BRIDGE="1", LC_ALL="C.UTF-8", PYTHONDONTWRITEBYTECODE="1")
    sys.exit(subprocess.run(["dbus-run-session", "--", sys.executable, os.path.abspath(__file__), *sys.argv[1:]], env=env, timeout=80).returncode)
assert os.environ["HOME"] == os.environ["MM_TEST_HOME"] and "mm-board-" in os.environ["HOME"]
assert "/run/user" not in os.environ["DBUS_SESSION_BUS_ADDRESS"], "not on the real bus"
MM = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(HERE, "..")
BOARD = os.path.join(os.environ["HOME"], ".config", "framedeck", "dashboard.json")
os.makedirs(os.path.dirname(BOARD))
json.dump({"pages": [{"name": "Dashboard", "cards": [{"type": "clock"}, {"type": "calendar"}]},
                     {"name": "Media", "cards": [{"type": "media"}]}, {"name": "Performance", "cards": [{"type": "system"}]},
                     {"name": "Photo", "cards": [{"type": "photo", "order": "random"}]}]}, open(BOARD, "w"))
sys.path[:0] = [os.path.join(MM, "payload", "lib"), os.path.join(MM, "bin")]
sys.argv = sys.argv[:1]
loader = SourceFileLoader("macmint_settings", os.path.join(MM, "bin", "macmint-settings"))
mod = importlib.util.module_from_spec(importlib.util.spec_from_loader("macmint_settings", loader)); loader.exec_module(mod)
from gi.repository import Gio, GLib, Gtk
import colorpick
import mmglass_ui

# a widget closed to show_all() stays hidden without a word: tell when a page falls for that
shut, show_all = [], Gtk.Widget.show_all
def told(w):
    if w.get_no_show_all() and not getattr(w, "_shown", True) is False:
        shut.append(w)
    show_all(w)


def settle(s=0.25):
    end = time.monotonic() + s
    while time.monotonic() < end:
        while Gtk.events_pending():
            Gtk.main_iteration()
        time.sleep(0.005)


def inside(w, kind):
    out = [w] if isinstance(w, kind) else []
    if isinstance(w, Gtk.Container):
        w.forall(lambda c: out.extend(inside(c, kind)))
    return out


saved = lambda: json.load(open(BOARD))
names = lambda: [p["name"] for p in saved()["pages"]]
cards = lambda: [c["type"] for c in saved()["pages"][win.board_at]["cards"]]
bad = []


def check(what, ok, more=""):
    print("ok  " if ok else "BAD ", what, "" if ok else more)
    if not ok:
        bad.append(what)


def whole(what, rows=True):
    """The tab picked is there: its tiles, its name, a line for each card."""
    settle()
    tiles = [w for w in inside(win.board_list, Gtk.EventBox) if w.get_tooltip_text() == "Drag to change the order" and w.get_mapped()]
    want = len(cards())
    check(what, len(tiles) == want and win.board_list.get_allocated_height() > 250, f"{len(tiles)} of {want} cards, {win.board_list.get_allocated_height()} px high")


def press(tip, n=0):
    b = [w for w in inside(win.board_list, Gtk.Button) if tip in (w.get_tooltip_text(), w.get_label())][n]
    assert b.get_sensitive(), tip + " cannot be pressed"
    b.clicked()


def tab(name):
    next(w for w in inside(win.board_list, Gtk.ToggleButton) if [l for l in inside(w, Gtk.Label) if l.get_text() == name]).clicked()


Gio.Settings.new("org.cinnamon").set_strv("enabled-extensions", [mmglass_ui.ISLAND]); Gio.Settings.sync()
win = mod.Win(); win.resize(1100, 1000); win.go("dashboard"); settle(1.5)
whole("the page opens")
check("the new tabs come to an older file", [p["name"] for p in win.board_read()["pages"]][-2:] == ["Clips", "Workspaces"])
for name in ("Media", "Performance", "Photo", "Dashboard"):
    tab(name); whole("tab " + name)
for kind, label in win.BOARD_CARDS:
    if len(cards()) == 8:
        press("Remove")
        settle()
    next(w for w in inside(win.board_list, Gtk.ComboBoxText) if w.get_active_text() == "Add a card…").set_active_id(kind)
    whole("add " + label); check("  it is written down", cards()[-1] == kind, cards())
was = cards(); press("Move later", 1); whole("a card later"); check("  written down", cards()[:2] == was[1::-1], cards())
press("Move earlier", 2); whole("a card earlier"); check("  written down", cards() == was, cards())
press("Remove"); whole("take a card away"); check("  written down", cards() == was[1:], cards())
press("Undo"); whole("undo"); check("  written down", cards() == was, cards())
entries = {w.get_placeholder_text(): w for w in inside(win.board_list, Gtk.Entry) if w.get_placeholder_text()}
for hint, words, key in (("Your words", "tea", "text"), ("What for", "Tet", "title")):
    if hint in entries:
        entries[hint].set_text(words); whole("type " + key)
        check("  written down", any(c.get(key) == words for c in saved()["pages"][win.board_at]["cards"]))
pick = next(w for w in inside(win.board_list, Gtk.MenuButton) if w is not win.board_plus)
label = lambda: next(w.get_text() for w in inside(pick, Gtk.Label))
check("a countdown without a day asks for one", label() == "Choose a date", label())
sheet = pick.get_popover().get_child(); sheet.select_month(1, 2027); sheet.select_day(6); whole("pick a day")
check("  written down", any(c.get("date") == "2027-02-06" for c in saved()["pages"][win.board_at]["cards"]) and "2027" in label(), label())
tab("Media"); settle(); tab("Dashboard"); settle(); pick = next(w for w in inside(win.board_list, Gtk.MenuButton) if w is not win.board_plus)
check("  and shown again", "6" in label() and pick.get_popover().get_child().get_date() == (2027, 1, 6), label())
offers = lambda: inside(win.board_plus.get_popover(), Gtk.Button)[::-1]          # a grid tells its last child first
kinds = [k[0] for k in win.BOARD_KINDS]
check("a new tab can be of each kind, unless it is there", [k for k, b in zip(kinds, offers()) if not b.get_sensitive()] == ["media", "system", "clips", "workspaces"], names())
offers()[kinds.index("today")].clicked(); whole("add a tab"); check("  written down", names()[-1] == "Today" and win.board_at == 6 and cards() == ["clock", "calendar", "countdown"], names())
win.board_kind.set_active_id("photo"); whole("  turned into pictures"); check("  written down, with its name", names()[-1] == "Photos" and cards() == ["photo"], names())
way = lambda name: next(w for w in inside(win.board_list, Gtk.ToggleButton) if w.get_label() == name)
tall = lambda: any(w.get_mapped() for w in inside(win.board_list, Gtk.Label) if w.get_text() == "Tallest a picture page opens")
check("  it grows with the picture", tall() and way("Fits the picture").get_active())
way("Same as other tabs").clicked(); settle(); check("  or stays as large as the others", saved()["photo_fit"] == "same" and not tall()); tab("Media"); settle(); check("  also after another tab", not tall()); tab("Photos"); settle()
way("Fits the picture").clicked(); settle(); check("  and back", saved()["photo_fit"] == "own" and tall())
upright = next(w for w in inside(win.board_list, Gtk.Switch)); upright.set_active(False); settle(); check("  upright ones alone", saved()["photo_beside"] is False); upright.set_active(True); settle()
next(w for w in inside(win.board_list, Gtk.Entry) if w.get_text() == "Photos").set_text("Mine"); settle()
win.board_kind.set_active_id("apps"); whole("  a name of one's own stays"); check("  written down", names()[-1] == "Mine" and cards() == ["apps"], names())
press("Undo"); whole("  undo"); check("  written down", cards() == ["photo"], cards())
next(w for w in inside(win.board_list, Gtk.Entry) if w.get_text() == "Mine").set_text("Mine"); whole("name it"); check("  written down", names()[-1] == "Mine", names())
press("Move earlier"); whole("the tab earlier"); check("  written down", names()[5] == "Mine", names())
press("Remove this tab"); whole("take the tab away"); check("  written down", "Mine" not in names(), names())
press("Back to the usual tabs"); whole("the usual tabs"); check("  written down", names() == ["Dashboard", "Media", "Performance", "Clips", "Workspaces"], names())
page = win.stack.get_visible_child()
switches = inside(page, Gtk.Switch)
adjust = next(w for w in inside(page, Gtk.Button) if w.get_label() == "Adjust…")
choice = lambda has: next(w for w in inside(page, Gtk.ComboBoxText) if has in [row[0] for row in w.get_model()])
look, own = choice("Same as the menu bar"), inside(page, colorpick.ColorButton)[0]
check("the menu bar's colour, when none was chosen", look.get_active_id() == "bar" and not adjust.get_mapped() and not own.get_mapped())
look.set_active_id("glass"); settle(); check("Liquid Glass on can be adjusted", adjust.get_mapped() and not own.get_mapped())
for n, key in enumerate(("island_title", "island_music", "island_eyes"), 2):
    for on in (False, True):
        switches[n].set_active(on); settle(); check(f"{key} {on} is written down", saved()[key] is on)
keys = lambda: [e.accels for e in __import__("mmshortcuts").load() if (e.command or "").strip() == mod.mmlooks.KEY_COMMAND]
switches[1].set_active(True); settle()
check("the island hidden: written down, what it shows is not asked", saved()["island_hidden"] is True and not switches[2].get_mapped() and look.get_mapped())
check("  the Dashboard has a key", keys() == [["<Super>b"]], keys())
switches[0].set_active(False); settle(); switches[0].set_active(True); settle()
check("the island turned on by hand is in sight", saved()["island_hidden"] is False and not switches[1].get_active() and switches[2].get_mapped())
switches[1].set_active(True); settle()
switches[1].set_active(False); settle(); check("  and back in sight", saved()["island_hidden"] is False and switches[2].get_mapped())
for key, _label in win.ISLAND_LOOKS:
    look.set_active_id(key); settle()
    check(f"island {key} is written down", saved()["island_look"] == key and own.get_mapped() == (key == "own") and adjust.get_mapped() == (key == "glass"), saved()["island_look"])
for n, key in ((5, "drop_shelf"), (6, "drop_spaces")):
    for on in (False, True):
        switches[n].set_active(on); settle(); check(f"{key} {on} is written down", saved()[key] is on)
keep = choice("For an hour")
keep.set_active_id("restart"); settle(); check("how long clips are kept is written down", saved()["clips_clear"] == "restart" and saved()["added"] == 1)
look.set_active_id("bar"); settle()
wait = next(w for w in inside(page, Gtk.Scale) if w.get_adjustment().get_upper() == 1)
wait.set_value(0.6); settle(); check("the wait is written down", saved()["dashboard_wait"] == 0.6, saved())
way = lambda name: next(w for w in inside(page, Gtk.ToggleButton) if w.get_label() == name)
way("Click").clicked(); settle(); check("a click opens it: written down, without a wait", saved()["dashboard_open"] == "click" and not wait.get_mapped())
way("Hover").clicked(); settle(); check("the pointer opens it: written down, with the wait", saved()["dashboard_open"] == "hover" and wait.get_mapped())
next(w for w in inside(page, Gtk.Button) if w.get_label() == "Open" and w.get_mapped()).clicked(); settle()
bars = [w for w in inside(win.stack.get_visible_child(), Gtk.Label) if w.get_text() == "Music bars on the desktop"]
check("Open leads to the music bars", win.stack.get_visible_child_name() == "desktop" and bars and bars[0].get_mapped())
win.go("dashboard"); settle(); look.set_active_id("glass"); settle(); adjust.clicked(); settle()
check("Adjust leads to Liquid Glass", win.stack.get_visible_child_name() == "glass", win.stack.get_visible_child_name())
win.go("menubar"); settle()
seen = lambda words: any(w.get_mapped() for w in inside(win.stack.get_visible_child(), Gtk.Label) if w.get_text().startswith(words))
win.pbshape_btns["standard"].clicked(); settle(); check("a standard bar has no glass to choose", not win.pb_glass.get_mapped())
back = lambda: win.panelbg_btns["auto"].get_mapped()
check("  and a background", back())
win.pbshape_btns["islands"].clicked(); settle(); check("islands do", win.pb_glass.get_mapped() and seen("Accent border") and not back())
win.pbshape_btns["standard"].clicked(); settle(); check("  and back", back() and not seen("Accent border")); win.pbshape_btns["islands"].clicked(); settle()
win.pbglass_btns["glass"].clicked(); settle(1.5)
bar = lambda: json.load(open(os.path.expanduser("~/.config/macmint/panelbg.json")))
style = lambda: open(os.path.expanduser("~/.config/macmint/panelbg.style")).read()
check("  no border with glass", not seen("Accent border"))
check("  the bar's value has it", win.panelbg_value()["islands_glass"] is True)
check("  Liquid Glass knows", not os.path.exists(os.path.expanduser("~/.config/macmint/panelbg.json")) or bar()["islands_glass"] is True and " mm-ig" in style() and ("Menu bar", True) in mmglass_ui.users())
win.go("dashboard"); settle(); look.set_active_id("bar"); settle(); check("  an island like the bar has it too", adjust.get_mapped() and ("Island", True) in mmglass_ui.users())
win.pbglass_btns["frosted"].clicked(); settle(1)
check("  Frosted: no Liquid Glass to adjust", win.panelbg_value()["islands_frost"] is True and not adjust.get_mapped() and ("Island", True) not in mmglass_ui.users())
win.pbglass_btns["black"].clicked(); settle(); check("  and is solid again", not adjust.get_mapped() and ("Island", True) not in mmglass_ui.users())
win.pbshape_btns["standard"].clicked(); win.panelbg_btns["solid"].clicked(); settle(1)
check("a Solid bar is a look of its own: the extension stays", win.panelbg_value()["style"] == "solid" and win.bar_sw.get_active() and "mm-solid" in style(), style())
win.panelbg_btns["tinted"].clicked(); settle(1); check("  and another look after it", win.panelbg_value()["style"] == "tinted" and "mm-solid" not in style(), style())
whole("  the tabs stay")
switches[0].set_active(False); settle(); check("island off: the tabs go", not win.board_list.get_visible() and not wait.get_mapped() and not switches[1].get_mapped() and not mmglass_ui.island())
switches[0].set_active(True); whole("island on: they are back"); tab("Media"); whole("  and a tab opens")

# scrolled to the end, the row of tabs keeps its place whichever is pressed
win.board_write(pages=json.loads(json.dumps(win.BOARD_PAGES))); win.go("dashboard"); win.board_fill(); settle()
roll = win.board_list.get_ancestor(Gtk.ScrolledWindow).get_vadjustment(); roll.set_value(roll.get_upper()); settle()
place = lambda: next(w for w in inside(win.board_list, Gtk.ToggleButton)).translate_coordinates(win, 0, 0)[1]
stood = [place()]
for name in ("Media", "Clips", "Workspaces", "Performance", "Dashboard"):
    tab(name); settle(); stood.append(place())
check("the tabs do not jump", len(set(stood)) == 1, stood)
# the wallpaper of the small workspaces: a picture, unless a video is asked for
kept = lambda: [c.get("wallpaper") for page in win.board_read()["pages"] for c in page["cards"] if c["type"] == "workspaces"]
tab("Workspaces"); settle(); shown = next(w for w in inside(win.board_list, Gtk.ComboBoxText) if w.get_active_id() == "still")
check("workspaces show a picture", kept() == [None], kept())
shown.set_active_id("video"); settle(); check("  or the video", kept() == ["video"], kept())
# the eyes: every pair can be drawn, moves, and is written down when it is picked
import cairo
import mmeyes
pairs = next(w for w in inside(win.stack.get_visible_child(), Gtk.FlowBox) if isinstance(w, mmeyes.Choice))
check("a cat's to begin with", [k for k, b in pairs.buttons.items() if b.get_active()] == ["cat"])
pairs.buttons["robot"].clicked(); settle()
check("  another pair is picked", win.board_read()["eyes"] == "robot" and [k for k, b in pairs.buttons.items() if b.get_active()] == ["robot"])
pairs.buttons["robot"].clicked(); settle(); check("  and stays when pressed again", pairs.buttons["robot"].get_active())
for style in mmeyes.styles().values():
    for name in style["acts"]:
        act = mmeyes.Act(style, name); act.began -= 0.2
        surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, 80, 40); cr = cairo.Context(surface); cr.translate(40, 20)
        mmeyes.draw(cr, style, look=(1, 1), moved=act.now()); surface.flush()
        assert any(surface.get_data()), style["id"]
        act.began -= 60; assert act.now() is None, name
switches[4].set_active(False); settle(); check("  gone without eyes", not pairs.get_mapped()); switches[4].set_active(True); settle(); check("  and back", pairs.get_mapped())
# Liquid Glass: what follows takes a slider up as it moves, and Undo brings back what was
import liquid
win.go("glass"); settle(); page = win.stack.get_visible_child(); was = liquid.common()[0]
slider = next(w for w in inside(page, Gtk.Scale)); slider.set_value(11); settle(0.3)
check("a slider of the glass works at once", liquid.common()[0]["strength"] == 11, liquid.common())
next(w for w in inside(page, Gtk.Button) if w.get_label() == "Undo").clicked(); settle(0.3)
check("  and Undo takes it back", liquid.common()[0] == was, liquid.common())

Gtk.Widget.show_all = told           # does any other page fill something that is closed to show_all()?
for row in win.side.get_children():
    if getattr(row, "key", None) and row.get_visible():
        win.go(row.key); settle(0.2)
        for sync in win.resyncs:
            sync()
hidden = [w for w in shut if not w.get_visible()]
check("no page fills a hidden part", not hidden, hidden)
print("FAILED: %d" % len(bad) if bad else "ok"); sys.stdout.flush()
os._exit(bool(bad))
