#!/usr/bin/python3
"""Return points of macmint-apply: what is kept, and how it is put back. Also brings copies in the home folder up to date.

  mmsnap.py save DIR         keep the files MacMint touches (the settings themselves are dumped by macmint-apply)
  mmsnap.py unload DIR       switch off the extensions the return point does not have, while their files are still there
  mmsnap.py files DIR        put the files back; prints "gone APP" for a program MacMint had set to start at login
  mmsnap.py settings DIR     put the settings back in one go
  mmsnap.py tidy DIR         drop settings files of applets and extensions the return point does not have
  mmsnap.py blur [on|off]    MacMint blurs by itself: Blur Cinnamon, which did it before, gives its part over
  mmsnap.py refresh          after an update: copy newer themes, applets and extensions over the installed ones
  mmsnap.py uninstall        remove MacMint's copies that nothing uses any more
"""
import json, os, re, shutil, subprocess, sys, tarfile, time

HOME = os.path.expanduser("~")
STATE = os.path.join(os.environ.get("XDG_STATE_HOME") or HOME + "/.local/state", "macmint")
PAYLOAD = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SPICES = ".config/cinnamon/spices"
AUTOSTART = ".config/autostart/%s.desktop"
APPS = ("wavedock", "glassdeck", "glimmer")
SHELF = AUTOSTART % "macmint-shelf"
OWN = [".config/macmint/" + f for f in (
    "config.json", "panelbg.json", "panel-buttons", "menubar.json", "tilegap.json", "popups.json", "launcher.json",
    "window-buttons.json", "window-buttons.css", "desklets.json", "edges.json", "lockscreen.json", "livewall.json",
    "shelf.json", "rc-extra.json", "blur.json", "glass.json", "window-glass.json")] + [".config/framedeck/dashboard.json", SHELF]
KEPT = OWN + [".config/wavedock", ".config/glassdeck/config.json", SPICES, ".config/media-deck/config.json", ".config/glimmer/config.json",
              ".config/gtk-3.0/gtk.css", ".config/gtk-3.0/settings.ini", ".config/gtk-4.0/settings.ini"] + \
    [AUTOSTART % a for a in APPS]
# files that are the user's own unless they carry MacMint's mark; only a marked one is ever kept or taken away
MARK = "macmint-black"
MARKED = {"gtk4.css": ".config/gtk-4.0/gtk.css", "kdeglobals": ".config/kdeglobals"}
QT = re.compile(r"# >>> macmint-qt.*?# <<< macmint-qt\n?", re.S)
BUTTONS = re.compile(r"/\* >>> macmint window buttons >>> \*/.*?/\* <<< macmint window buttons <<< \*/\n?", re.S)
ADDED = ["macmint-glass@macmint"]
REPLACED = {"cinnamon-maximus@fmete": "macmint-titlebar@macmint"}     # extensions MacMint came with, and what does their work now
OUTDATED = os.path.join(STATE, "replaced")
BLUR = "BlurCinnamon@klangman"                  # came with MacMint up to 1.144; what it did for MacMint is done by transparent-panels now
BLUR_FLAG = ".config/macmint/blur.json"
BLUR_PARTS = ["enable-%s-effects" % part for part in ("popup", "overview", "expo", "appswitcher")]
DUMPS = (("cinnamon.ini", "/org/cinnamon/"), ("gnome-interface.ini", "/org/gnome/desktop/interface/"),
         ("nemo-desktop.ini", "/org/nemo/desktop/"), ("gnome-wm.ini", "/org/gnome/desktop/wm/preferences/"),
         ("portal.ini", "/org/x/apps/portal/"))


def home(path):
    return os.path.join(HOME, path)


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return ""


def write(path, data, mode=None):
    """Swapped in whole: programs watch or map these files."""
    path = os.path.realpath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".mm-tmp"
    with open(tmp, "wb") as f:
        f.write(data.encode() if isinstance(data, str) else data)
    if mode is not None:
        os.chmod(tmp, mode & 0o777)
    os.replace(tmp, path)


# ---------------------------------------------------------------- the return point itself
def save(d):
    with tarfile.open(os.path.join(d, "files.tar.gz"), "w:gz") as tar:
        for f in KEPT:
            if os.path.exists(home(f)):
                tar.add(home(f), f)
    write(os.path.join(d, "knows"), "".join(e + "\n" for e in ADDED))
    absent = [f for f in KEPT if not os.path.exists(home(f))]
    write(os.path.join(d, "absent"), "".join(f + "\n" for f in absent))
    for name, path in MARKED.items():
        text = read(home(path))
        if MARK in text:
            write(os.path.join(d, "marked", name), text)
    block = QT.search(read(home(".xsessionrc")))
    if block:
        write(os.path.join(d, "marked", "qt"), block.group(0))


def stored(d):
    """{path: (bytes, mode)} of the files in a return point."""
    out = {}
    try:
        with tarfile.open(os.path.join(d, "files.tar.gz")) as tar:
            for m in tar:
                name = os.path.normpath(m.name)
                if m.isfile() and any(name == k or name.startswith(k + "/") for k in KEPT):
                    out[name] = (tar.extractfile(m).read(), m.mode)
    except (OSError, tarfile.TarError):
        pass
    return out


def missing(d, have):
    """What was not there when the return point was made; None when an older version did not write it down."""
    if os.path.exists(os.path.join(d, "absent")):
        return read(os.path.join(d, "absent")).split("\n")
    if OWN[0] not in have:          # no choices saved yet: from before MacMint, or right after its first run
        return [k for k in KEPT if not any(f == k or f.startswith(k + "/") for f in have)]
    return None


# ---------------------------------------------------------------- files
def strip_marked():
    for path in MARKED.values():
        path = home(path)
        if MARK in read(path):
            os.remove(path)
            if os.path.exists(path + ".macmint-bak"):
                os.replace(path + ".macmint-bak", path)
    rc = home(".xsessionrc")
    old = read(rc)
    new = QT.sub("", old)
    if new != old:
        if new.strip():
            write(rc, new)
        else:
            os.remove(os.path.realpath(rc))
    try:
        os.remove(home(".config/environment.d/50-macmint-qt.conf"))
    except OSError:
        pass


def put_marked(d):
    for name, path in MARKED.items():
        text = read(os.path.join(d, "marked", name))
        if text:
            path = home(path)
            if os.path.exists(path) and not os.path.exists(path + ".macmint-bak"):
                os.replace(path, path + ".macmint-bak")
            write(path, text)
    block = read(os.path.join(d, "marked", "qt"))
    if block:
        old = read(home(".xsessionrc"))
        write(home(".xsessionrc"), old + ("\n" if old and not old.endswith("\n") else "") + block)


def coloured(have):
    """Whether the choices in an older return point color GTK4 and Qt apps."""
    try:
        c = json.loads(have[OWN[0]][0])
        return bool(c.get("dark_style") in ("matte", "black") or c.get("accent") or c.get("preset") == "frame"
                    or (c.get("features") or {}).get("pureblack"))
    except (KeyError, ValueError, AttributeError):
        return False


def made_by_macmint(app):
    """An entry macmint-apply made, not one the program or the user wrote."""
    text = read(home(AUTOSTART % app))
    if "X-MacMint-Added=true" in text:
        return True
    text = re.sub(r"(?m)^X-MacMint-Off=.*\n?", "", text)
    for base in (home(".local/share/applications"), "/usr/share/applications"):
        entry = read(os.path.join(base, app + ".desktop"))
        if entry:
            entry = re.sub(r"(?m)^(Exec=.*?) --(?:settings|toggle)", r"\1", entry)
            return text in [entry + f"X-GNOME-Autostart-enabled={v}\n" for v in ("true", "false")]
    return False


def files(d):
    have = stored(d)
    gone = missing(d, have)
    if gone is not None or not coloured(have):
        strip_marked()
    put_marked(d)
    css = home(".config/gtk-3.0/gtk.css")
    old = read(css)
    new = BUTTONS.sub("", old)
    if new != old:
        if new.strip():
            write(css, new)
        else:
            os.remove(css)
    for name, (data, mode) in have.items():
        try:
            with open(home(name), "rb") as f:
                if f.read() == data:
                    continue
        except OSError:
            pass
        write(home(name), data, mode)
    if BLUR_FLAG not in have and os.path.exists(home(BLUR_FLAG)):
        os.remove(home(BLUR_FLAG))      # a look from before MacMint blurred by itself: the refresh after it sees how it was
    for name in gone or []:
        path = home(name)
        if not os.path.exists(path):
            continue
        if name in OWN:             # choices made since: out of the way, not lost
            to = os.path.join(STATE, "set-aside", name)
            os.makedirs(os.path.dirname(to), exist_ok=True)
            shutil.move(path, to)
        for app in APPS:
            if name == AUTOSTART % app and made_by_macmint(app):
                os.remove(path)
                print("gone", app)


# ---------------------------------------------------------------- settings
def parse(text):
    out, section = {}, ""
    for line in text.split("\n"):
        if line.startswith("[") and line.endswith("]"):
            section = line[1:-1].strip("/")
        elif "=" in line:
            key, value = line.split("=", 1)
            out[(section, key)] = value
    return out


def default_of(schemas, path, key):
    s = schemas.get(path)
    if s and key in s.list_keys():
        return s.get_key(key).get_default_value().print_(True)
    return None


def extensions_of(d, value):
    """The extensions a return point switches on. One MacMint has gained since then is not in its list: that does not
    mean it was switched off, so it stays as it is now, and comes along where MacMint itself comes back."""
    from gi.repository import Gio, GLib
    cinnamon = Gio.Settings.new("org.cinnamon")
    want = GLib.Variant.parse(GLib.VariantType.new("as"), value, None, None).unpack() if value else \
        cinnamon.get_default_value("enabled-extensions").unpack()
    if "macmint-tilegap@macmint" in want:
        now, knows = cinnamon.get_strv("enabled-extensions"), read(os.path.join(d, "knows")).split()
        for new in ADDED:
            if new not in want and new not in knows and (new in now or "macmint-tilegap@macmint" not in now) \
                    and os.path.isdir(home(f".local/share/cinnamon/extensions/{new}")):
                want.append(new)
    return want


def settings(d):
    from gi.repository import Gio
    source = Gio.SettingsSchemaSource.get_default()
    schemas = {}
    for name in source.list_schemas(True)[0]:
        s = source.lookup(name, True)
        if s:
            schemas[s.get_path()] = s
    for name, root in DUMPS:
        try:
            with open(os.path.join(d, name), encoding="utf-8") as f:
                want = parse(f.read())
        except OSError:
            continue
        if name == "cinnamon.ini" and ("", "enabled-extensions") in want:
            want[("", "enabled-extensions")] = repr(extensions_of(d, want[("", "enabled-extensions")]) or "@as []").strip('"')
        now = parse(subprocess.run(["dconf", "dump", root], capture_output=True, text=True, check=True).stdout)
        load = {k: v for k, v in want.items() if now.get(k) != v}
        extra = [k for k in now if k not in want]
        # a key that was never set is first given its default together with everything else: Cinnamon then sees one
        # change from this panel to that one, not a mix of both. Unsetting it afterwards changes nothing any more.
        for section, key in extra:
            value = default_of(schemas, root + (section + "/" if section else ""), key)
            if value is not None:
                load[(section, key)] = value
        by = {}
        for (section, key), value in load.items():
            by.setdefault(section, []).append(f"{key}={value}\n")
        if by:
            text = "\n".join(f"[{s or '/'}]\n" + "".join(lines) for s, lines in by.items())
            subprocess.run(["dconf", "load", root], input=text, text=True, check=True)
        for section, key in extra:
            subprocess.run(["dconf", "reset", root + (section + "/" if section else "") + key], check=True)


def unload(d):
    """An extension reads its settings file while it is switched off: one whose file went first stays half active."""
    from gi.repository import Gio
    cinnamon = Gio.Settings.new("org.cinnamon")
    want = extensions_of(d, parse(read(os.path.join(d, "cinnamon.ini"))).get(("", "enabled-extensions")))
    now = cinnamon.get_strv("enabled-extensions")
    keep = [e for e in now if e in want]
    if keep != now:
        cinnamon.set_strv("enabled-extensions", keep)
        Gio.Settings.sync()
        time.sleep(1.5)


def tidy(d):
    have = stored(d)
    for folder, _, names in os.walk(home(SPICES), topdown=False):
        for n in names:
            path = os.path.join(folder, n)
            if os.path.relpath(path, HOME) not in have:
                os.remove(path)
        if folder != home(SPICES) and not os.listdir(folder):
            os.rmdir(folder)


# ---------------------------------------------------------------- copies in the home folder
def copies():
    """(kind, name, MacMint's own, the copy in the home folder) of everything that is installed there."""
    for kind in ("themes", "applets", "extensions", "desklets"):
        folder = os.path.join(PAYLOAD, kind)
        for name in sorted(os.listdir(folder)):
            if kind == "desklets" and "@" not in name:
                continue
            to = home(".themes/" + name if kind == "themes" else f".local/share/cinnamon/{kind}/{name}")
            if os.path.isdir(to):
                yield kind, name, os.path.join(folder, name), to


def reload_xlet(name, kind):
    from gi.repository import Gio, GLib
    try:
        Gio.bus_get_sync(Gio.BusType.SESSION).call_sync(
            "org.Cinnamon", "/org/Cinnamon", "org.Cinnamon", "ReloadXlet",
            GLib.Variant("(ss)", (name, kind)), None, Gio.DBusCallFlags.NO_AUTO_START, 5000, None)
    except GLib.Error as e:
        print("not reloaded:", name, e.message, file=sys.stderr)


def blur(on=None):
    """blur.json says whether MacMint blurs. The first time it is as Blur Cinnamon was, and that one goes; whoever has it
    blur more than MacMint asked of it (windows, desklets...) keeps it for that."""
    from gi.repository import Gio
    cinnamon = Gio.Settings.new("org.cinnamon")
    enabled = cinnamon.get_strv("enabled-extensions")
    if on is None and "transparent-panels@germanfr" not in enabled:
        return                          # switched off before 1.143.1: it cannot blur until the next Apply brings it back
    path = home(BLUR_FLAG)
    try:
        with open(path, encoding="utf-8") as x:
            ours = dict(json.load(x))
    except (OSError, ValueError, TypeError):
        ours = {}
    if not ours.get("moved"):
        if on is None:
            on = ours["on"] is not False if "on" in ours else BLUR in enabled
        if BLUR in enabled:
            f = home(f"{SPICES}/{BLUR}/{BLUR}.json")
            try:
                with open(f, encoding="utf-8") as x:
                    theirs = dict(json.load(x))
            except (OSError, ValueError, TypeError):
                theirs = {}
            is_on = lambda key: isinstance(theirs.get(key), dict) and theirs[key].get("value") is True
            if any(is_on(key) for key in theirs if re.fullmatch("enable-.*-effects", key) and key not in BLUR_PARTS):
                for key in BLUR_PARTS:
                    if is_on(key):
                        theirs[key]["value"] = False
                write(f, json.dumps(theirs, indent=4))
                reload_xlet(BLUR, "EXTENSION")
                print("kept for the rest", BLUR)
            else:
                cinnamon.set_strv("enabled-extensions", [e for e in enabled if e != BLUR])
                Gio.Settings.sync()
                if BLUR not in (read(OUTDATED) or "").split():
                    os.makedirs(STATE, exist_ok=True)
                    with open(OUTDATED, "a") as x:
                        x.write(BLUR + "\n")
                print("replaced", BLUR)
    if on is not None:
        write(path, json.dumps({"on": on, "moved": True}))
        try:
            os.remove(home(".config/macmint/popups-unblurred"))      # a note to itself of the versions before
        except OSError:
            pass


def replace_extensions():
    """An extension MacMint has replaced by one of its own: the new one takes its place, where MacMint is in use."""
    from gi.repository import Gio
    cinnamon = Gio.Settings.new("org.cinnamon")
    enabled = cinnamon.get_strv("enabled-extensions")
    if "macmint-tilegap@macmint" not in enabled:        # not MacMint's desktop (any more)
        return
    blur()                                              # first: a change right after one that adds would load that one twice
    enabled = cinnamon.get_strv("enabled-extensions")
    for new in ADDED:                                   # came with an update: there from now on, unless it is switched off
        to = home(f".local/share/cinnamon/extensions/{new}")
        if new not in enabled and not os.path.isdir(to):
            shutil.copytree(os.path.join(PAYLOAD, "extensions", new), to)
            enabled = enabled + [new]
            cinnamon.set_strv("enabled-extensions", enabled)
            Gio.Settings.sync()
            print("added", new)
    for old, new in REPLACED.items():
        if old in enabled:
            shutil.copytree(os.path.join(PAYLOAD, "extensions", new), home(f".local/share/cinnamon/extensions/{new}"),
                            dirs_exist_ok=True)
            enabled = [e for e in enabled if e not in (old, new)] + [new]
            cinnamon.set_strv("enabled-extensions", enabled)
            Gio.Settings.sync()
            with open(OUTDATED, "a") as f:      # the old one is MacMint's copy: it may go when MacMint does
                f.write(old + "\n")
            print("replaced", old)


def refresh():
    from gi.repository import Gio
    replace_extensions()
    reload = []
    for kind, name, source, to in copies():
        changed = False
        for folder, dirs, names in os.walk(source):
            dirs[:] = [x for x in dirs if x != "__pycache__"]
            for n in names:
                a = os.path.join(folder, n)
                b = os.path.join(to, os.path.relpath(a, source))
                with open(a, "rb") as f:
                    new = f.read()
                try:
                    with open(b, "rb") as f:
                        if f.read() == new:
                            continue
                except OSError:
                    pass
                write(b, new, os.stat(a).st_mode)
                changed = True
        if changed:
            print("updated", name)
            reload.append((kind, name))
    cinnamon = Gio.Settings.new("org.cinnamon")
    extensions = cinnamon.get_strv("enabled-extensions")
    applets = [a.split(":")[3] for a in cinnamon.get_strv("enabled-applets") if a.count(":") >= 3]
    # (not desklets: Cinnamon would take every desklet off the desktop; they are new at the next login)
    for kind, name in reload:
        if (kind == "extensions" and name in extensions) or (kind == "applets" and name in applets):
            reload_xlet(name, kind[:-1].upper())


def uninstall():
    from gi.repository import Gio
    cinnamon = Gio.Settings.new("org.cinnamon")
    used = " ".join(cinnamon.get_strv("enabled-extensions") + cinnamon.get_strv("enabled-applets") + cinnamon.get_strv("enabled-desklets"))
    themes = {Gio.Settings.new(s).get_string(k) for s, k in (
        ("org.cinnamon.desktop.interface", "gtk-theme"), ("org.cinnamon.desktop.wm.preferences", "theme"), ("org.cinnamon.theme", "name"))}
    for kind, name, _source, to in list(copies()):
        if name not in (themes if kind == "themes" else used):
            shutil.rmtree(to)
    for old in set((read(OUTDATED) or "").split()) & {*REPLACED, BLUR}:
        to = home(f".local/share/cinnamon/extensions/{old}")
        if old not in used and os.path.isdir(to):
            shutil.rmtree(to)
    try:
        made = [n for n in os.listdir(home(".themes")) if re.match(r"MacMint-|WhiteSur-(Dark|Light)-solid-btn", n)]
    except OSError:
        made = []
    for name in made:
        if name not in themes:
            shutil.rmtree(home(".themes/" + name))


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command in ("save", "unload", "files", "settings", "tidy") and len(sys.argv) == 3:
        globals()[command](sys.argv[2])
    elif command == "blur" and sys.argv[2:] in (["on"], ["off"]):
        blur(sys.argv[2] == "on")
    elif command in ("refresh", "uninstall"):
        globals()[command]()
    else:
        sys.exit(__doc__)
