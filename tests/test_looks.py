#!/usr/bin/env python3
"""The ready-made looks: each sets its material in every place, keeps whatever else was chosen, and the look from before is saved."""
import json, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
if os.environ.get("MM_TEST_BUS") != "1":            # a bus, a home and a settings store of its own; the apps are only names here
    d = tempfile.mkdtemp(prefix="mm-looks-")
    os.makedirs(d + "/run", 0o700); os.makedirs(d + "/bin")
    for name, script in (("macmint-apply", 'echo "$@" >> $HOME/asked; for a; do :; done; [ "$2" != --snapshot ] || { mkdir -p $HOME/.local/state/macmint/snapshots/$3; date > $HOME/.local/state/macmint/snapshots/$3/created; }'),
                         ("media-deck", 'case "$*" in *frosted*) [ ! -e $HOME/old-deck ];; esac'), ("wavedock", "true"), ("glassdeck", "true"), ("glimmer", "true"),
                         ("pgrep", "exit 1")):
        with open(f"{d}/bin/{name}", "w") as f:
            f.write("#!/bin/bash\n" + script + "\n")
        os.chmod(f"{d}/bin/{name}", 0o755)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("XDG_", "DBUS_", "GSETTINGS_", "DCONF_"))}
    env.update(HOME=d, XDG_RUNTIME_DIR=d + "/run", XDG_DATA_DIRS="/usr/local/share:/usr/share", MM_TEST_BUS="1", MM_TEST_HOME=d,
               GSETTINGS_BACKEND="keyfile", PYTHONDONTWRITEBYTECODE="1", PATH=d + "/bin:" + os.environ["PATH"])
    sys.exit(subprocess.run(["dbus-run-session", "--", sys.executable, "-W", "ignore", os.path.abspath(__file__)], env=env, timeout=50).returncode)
H = os.environ["HOME"]
assert H == os.environ["MM_TEST_HOME"] and "mm-looks-" in H
assert "/run/user" not in os.environ["DBUS_SESSION_BUS_ADDRESS"], "not on the real bus"
sys.path.insert(0, os.path.join(HERE, "..", "payload", "lib"))
import mmglass_ui, mmlooks, mmshortcuts
from gi.repository import Gio
mmlooks.apply_command = lambda: H + "/bin/macmint-apply"
bad = 0


def check(what, ok, more=""):
    global bad
    print("ok  " if ok else "BAD ", what, "" if ok else more)
    bad += not ok


at = lambda p: json.load(open(f"{H}/.config/{p}"))
saved = lambda: sorted(os.listdir(H + "/.local/state/macmint/snapshots"))
desktop = Gio.Settings.new("org.cinnamon")
desktop.set_strv("enabled-desklets", ["macmint-desklet@macmint:1:0:0", "macmint-desklet@macmint:2:0:0"])
Gio.Settings.new("org.cinnamon.desktop.background").set_string("picture-uri", "file:///mine.jpg")
Gio.Settings.new("org.cinnamon.desktop.interface").set_string("font-name", "Mine 14")
mmlooks.write("macmint/config.json", {"mode": "light", "preset": "frame", "wallpaper": "/older.jpg", "font": "Inter 12", "accent": "#123456", "dark_style": "black",
                                      "launcher": {"style": "matte", "icon": 77}, "popups": {"style": "glass", "radius": 9}})
mmlooks.write("macmint/launcher.json", {"style": "matte", "icon": 77})
mmlooks.write("macmint/desklets.json", {"items": {"1": {"type": "clock", "scale": 1.3}, "2": {"type": "photo", "look": "card"}, "9": {"type": "note", "look": "card"}}})
mmlooks.write("wavedock/config.json", {"theme": "matte", "pinned": ["a", "b"], "icon_size": 41})
mmlooks.write("framedeck/dashboard.json", {"pages": [{"name": "Mine", "cards": [{"type": "clock"}]}], "island_look": "black"})
check("nothing is in use before", mmlooks.current() is None)

check("Prism: the look from before is saved", mmlooks.apply("prism") == "Before Prism" and {"Before Prism", "previous"} <= set(saved()), saved())
check("Prism: in use everywhere", mmlooks.current() == "prism")
check("Prism: light stays light", at("macmint/config.json")["mode"] == "light")
check("the wallpaper and the font on the desktop stay", at("macmint/config.json")["wallpaper"] == "" and at("macmint/config.json")["font"] == "Mine 14")
config = at("macmint/config.json")
check("what belongs to no look stays", config["accent"] == "#123456" and config["popups"]["radius"] == 9 and
      config["launcher"]["icon"] == 77 == at("macmint/launcher.json")["icon"], config)
check("pinned apps and tabs stay", at("wavedock/config.json")["pinned"] == ["a", "b"] and at("framedeck/dashboard.json")["pages"][0]["name"] == "Mine")
items = at("macmint/desklets.json")["items"]
check("only desklets on the desktop, and no picture", items["1"]["look"] == "mist" and items["1"]["scale"] == 1.3 and items["2"]["look"] == "card" and items["9"]["look"] == "card", items)
check("the island is on", mmglass_ui.island())

check("Dusk over Prism: nothing of the user's to save", mmlooks.apply("dusk") == "" and mmlooks.current() == "dusk")
check("Dusk is dark, with the dark style chosen", at("macmint/config.json")["mode"] == "dark" and at("macmint/config.json")["dark_style"] == "black")
mmlooks.write("wavedock/config.json", {**at("wavedock/config.json"), "theme": "matte"})
check("one thing changed: no longer that look", mmlooks.current() is None)
check("Daylight: saved under its own name", mmlooks.apply("daylight") == "Before Daylight" and mmlooks.current() == "daylight")
check("Daylight: a black bar, no island in sight", at("macmint/panelbg.json")["style"] == "tinted" and at("macmint/panelbg.json")["strength"] == 100 and at("framedeck/dashboard.json")["island_hidden"] is True)
mine = [e for e in mmshortcuts.load() if (e.command or "").strip() == mmlooks.KEY_COMMAND]
check("Daylight: a key for the Dashboard", len(mine) == 1 and mine[0].accels == [mmlooks.KEY], [(e.command, e.accels) for e in mine])

mmlooks.write("macmint/window-glass.json", {"windows": "all", "width": 20})
check("a second time: another name", mmlooks.apply("prism") == "Before Prism 2")
check("the frame keeps its width", mmglass_ui.window_glass() == {"windows": "active", "width": 20})
open(H + "/old-deck", "w").close()
mmlooks.apply("dusk")
check("an older Media Deck gets a style it knows", at("media-deck/config.json")["style"] == "liquid")
check("and Dusk still counts as in use", mmlooks.current() == "dusk")
print("all right" if not bad else f"{bad} wrong")
sys.exit(1 if bad else 0)
