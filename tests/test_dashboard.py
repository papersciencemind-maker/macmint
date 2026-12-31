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
for hint, words, key in (("Your words", "tea", "text"), ("What for", "Tet", "title"), ("2027-01-01", "2027-02-06", "date")):
    if hint in entries:
        entries[hint].set_text(words); whole("type " + key)
        check("  written down", any(c.get(key) == words for c in saved()["pages"][win.board_at]["cards"]))
press("Add a tab"); whole("add a tab"); check("  written down", names()[-1] == "Tab 5" and win.board_at == 4, names())
next(w for w in inside(win.board_list, Gtk.Entry) if w.get_text() == "Tab 5").set_text("Mine"); whole("name it"); check("  written down", names()[-1] == "Mine", names())
press("Move earlier"); whole("the tab earlier"); check("  written down", names()[3] == "Mine", names())
press("Remove this tab"); whole("take the tab away"); check("  written down", "Mine" not in names(), names())
press("Back to the usual three"); whole("the usual three"); check("  written down", names() == ["Dashboard", "Media", "Performance"], names())
page = win.stack.get_visible_child()
switches = inside(page, Gtk.Switch)
switches[1].set_active(False); settle(); check("Liquid Glass off is written down", saved()["island_glass"] is False)
whole("  the tabs stay")
switches[0].set_active(False); settle(); check("island off: the tabs go", not win.board_list.get_visible() and not mmglass_ui.island())
switches[0].set_active(True); whole("island on: they are back"); tab("Media"); whole("  and a tab opens")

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
