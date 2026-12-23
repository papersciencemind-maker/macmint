"""Cinnamon keyboard shortcuts for MacMint: read them all, change them, spot duplicates, add custom ones,
and the quick-guide window. Changes go straight to the desktop settings (like Mint's own Keyboard settings)."""
import re

import gi
from gi.repository import Gio, GLib

import mmshortcuts_apps as APPS

BASE = "org.cinnamon.desktop.keybindings"
CUSTOM = BASE + ".custom-keybinding"
CUSTOM_PATH = "/org/cinnamon/desktop/keybindings/custom-keybindings/"
GUIDE_ID = "macmint-guide"
GUIDE_COMMAND = "macmint-settings --guide"
SUGGESTED_GUIDE_KEY = "<Super>slash"

# (schema, source tag) in the order they are listed
SOURCES = [(BASE + ".wm", "wm"), ("org.cinnamon.muffin.keybindings", "muffin"),
           (BASE + ".media-keys", "media"), (BASE, "cinnamon")]
GROUPS = ["Windows", "Switching windows", "Tiling and placing", "Workspaces", "Sound and media", "Screenshots and recording",
          "Launchers", "System", "Cinnamon", "Custom shortcuts", APPS.GROUP]


class Entry:
    def __init__(self, kind, group, name, accels, default=None, schema="", path="", key="", command=""):
        self.kind = kind            # "system" or "custom"
        self.group = group
        self.name = name
        self.accels = list(accels)
        self.default = list(default) if default is not None else []
        self.schema, self.path, self.key, self.command = schema, path, key, command

    @property
    def id(self):
        return f"{self.schema}:{self.path}:{self.key}"

    def settings(self):
        return Gio.Settings.new_with_path(self.schema, self.path) if self.path else Gio.Settings.new(self.schema)

    @property
    def changed(self):
        return self.kind == "system" and sorted(self.accels) != sorted(self.default)

    app = ""        # which MacMint app this belongs to, if any
    tip = ("", "")  # (English, Vietnamese) explanation for apps' own entries


def classify(tag, key):
    if tag == "cinnamon":
        return "Cinnamon"
    if tag == "muffin":
        return "Windows"
    if tag == "wm":
        if "workspace" in key:
            return "Workspaces"
        if key.startswith(("switch-", "cycle-")):
            return "Switching windows"
        if key.startswith(("move-to-", "push-tile", "push-snap", "toggle-tiled", "tile-", "toggle-snapped")):
            return "Tiling and placing"
        return "Windows"
    if "screenshot" in key or "screencast" in key:
        return "Screenshots and recording"
    if key.startswith(("volume", "mute", "play", "pause", "stop", "next", "previous", "audio", "eject", "mic", "media",
                       "rewind", "forward", "repeat", "random")):
        return "Sound and media"
    if key in ("terminal", "www", "email", "home", "search", "help", "calculator", "control-center", "settings", "launch-calculator"):
        return "Launchers"
    return "System"


def pretty_key(key):
    return key.replace("-", " ").capitalize()


def custom_ids():
    return list(Gio.Settings.new(BASE).get_strv("custom-list"))


def load():
    """Every shortcut Cinnamon knows, plus the user's custom ones."""
    out = []
    src = Gio.SettingsSchemaSource.get_default()
    for schema, tag in SOURCES:
        sch = src.lookup(schema, True)
        if not sch:
            continue
        st = Gio.Settings.new(schema)
        for k in sch.list_keys():
            key = sch.get_key(k)
            if key.get_value_type().dup_string() != "as" or k == "custom-list":
                continue
            summary = key.get_summary() or pretty_key(k)
            if summary.lower().startswith(("obsolete", "don't use")) or k in ("tab-popup-select", "tab-popup-cancel", "set-spew-mark"):
                continue      # not something to set
            out.append(Entry("system", classify(tag, k), summary, [a for a in st.get_strv(k) if a],
                             [a for a in key.get_default_value().unpack() if a], schema=schema, key=k))
    for cid in custom_ids():
        try:
            c = Gio.Settings.new_with_path(CUSTOM, f"{CUSTOM_PATH}{cid}/")
            out.append(Entry("custom", "Custom shortcuts", c.get_string("name") or cid, [a for a in c.get_strv("binding") if a],
                             schema=CUSTOM, path=f"{CUSTOM_PATH}{cid}/", key=cid, command=c.get_string("command")))
        except Exception:
            pass
    # the family's own shortcuts go together, at the top
    have = set()
    for e in out:
        if e.kind == "custom":
            app = APPS.app_of(e.command)
            if app:
                e.group = APPS.GROUP; e.app = app; have.add(e.command.strip())
                if e.name == app:
                    e.name = f"{app}: " + ("Open search" if app == "Glimmer" else "Open")
                elif not e.name.lower().startswith(app.lower()) and not e.name.startswith("MacMint"):
                    e.name = f"{app}: {e.name}"
            if e.command.strip() == APPS.GUIDE_CMD:
                e.name, e.app = "MacMint: Quick guide", "MacMint"
    for app, title, cmd, en, vi in APPS.ACTIONS:     # actions that can be given a key (made a custom shortcut when you do)
        if cmd not in have and APPS.installed(app):
            t = Entry("template", APPS.GROUP, f"{app}: {title}", [], command=cmd)
            t.app, t.tip = app, (en, vi)
            out.append(t)
    for app, title, accels, en, vi in APPS.IN_APP:   # fixed keys inside the apps
        if APPS.installed(app):
            a = Entry("app", APPS.GROUP, f"{app}: {title}", accels)
            a.app, a.tip = app, (en, vi)
            out.append(a)
    return out


_MODN = {"primary": "Ctrl", "control": "Ctrl", "ctrl": "Ctrl", "mod1": "Alt", "alt": "Alt", "mod4": "Super", "super": "Super",
         "mod3": "Hyper", "hyper": "Hyper", "meta": "Meta", "shift": "Shift"}
_KEYN = {"escape": "Esc", "page_up": "Page Up", "page_down": "Page Down", "delete": "Delete", "return": "Enter", "prior": "Page Up", "next": "Page Down", "above_tab": "` (above Tab)", "slash": "/",
         "minus": "-", "plus": "+", "equal": "=", "comma": ",", "period": ".", "grave": "`", "backslash": "\\", "space": "Space",
         "print": "Print Screen", "super_l": "Super", "super_r": "Super", "alt_l": "Alt", "alt_r": "Alt",
         "control_l": "Ctrl", "control_r": "Ctrl", "shift_l": "Shift", "shift_r": "Shift", "bracketleft": "[", "bracketright": "]",
         "semicolon": ";", "apostrophe": "'", "backspace": "Backspace", "iso_left_tab": "Tab"}


def label(accel):
    """'<Primary><Shift>Escape' -> 'Ctrl+Shift+Esc'."""
    mods = [_MODN.get(m.lower(), m) for m in re.findall(r"<(\w+)>", accel)]
    key = re.sub(r"<\w+>", "", accel)
    k = _KEYN.get(key.lower())
    if k is None:
        if key.startswith("XF86"):
            k = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", key[4:].replace("Audio", "")).replace("_", " ").strip() or key
        else:
            k = key.upper() if len(key) == 1 else key
    order = {"Ctrl": 0, "Alt": 1, "Shift": 2, "Super": 3}
    mods = sorted(dict.fromkeys(mods), key=lambda m: order.get(m, 9))
    return "+".join(mods + ([k] if k else []))


def duplicates(entries):
    """{accel: [entries]} for combinations bound to more than one action."""
    seen = {}
    for e in entries:
        if e.kind == "app":
            continue
        for a in set(e.accels):
            seen.setdefault(a, []).append(e)
    return {a: es for a, es in seen.items() if len(es) > 1}


def conflicts(accel, entries, ignore=None):
    return [e for e in entries if e is not ignore and e.kind != "app" and accel in e.accels]


def _refresh_custom_list():
    """Cinnamon re-reads custom shortcuts only when the list changes: take every id out and put it back."""
    cl = Gio.Settings.new(BASE)
    ids = list(cl.get_strv("custom-list"))
    cl.set_strv("custom-list", [])
    Gio.Settings.sync()
    cl.set_strv("custom-list", ids)
    Gio.Settings.sync()


def set_accels(e, accels):
    accels = list(dict.fromkeys(accels))
    if e.kind == "template":
        if accels:
            n = add_custom(e.name, e.command, accels)
            e.kind, e.schema, e.path, e.key, e.accels = "custom", n.schema, n.path, n.key, accels
        return
    if e.kind == "custom":
        e.settings().set_strv("binding", accels)
        Gio.Settings.sync()
        _refresh_custom_list()
    else:
        e.settings().set_strv(e.key, accels)
        Gio.Settings.sync()
    e.accels = accels


def reset(e):
    if e.kind == "system":
        e.settings().reset(e.key)
        Gio.Settings.sync()
        e.accels = list(e.settings().get_strv(e.key))


def new_custom_id(taken=None):
    ids = set(custom_ids()) | set(taken or [])
    n = 0
    while f"custom{n}" in ids:
        n += 1
    return f"custom{n}"


def add_custom(name, command, accels, cid=None):
    cid = cid or new_custom_id()
    c = Gio.Settings.new_with_path(CUSTOM, f"{CUSTOM_PATH}{cid}/")
    c.set_string("name", name); c.set_string("command", command); c.set_strv("binding", list(accels))
    cl = Gio.Settings.new(BASE)
    ids = [x for x in cl.get_strv("custom-list") if x != cid]
    cl.set_strv("custom-list", ids); Gio.Settings.sync()
    cl.set_strv("custom-list", ids + [cid]); Gio.Settings.sync()
    return Entry("custom", "Custom shortcuts", name, accels, schema=CUSTOM, path=f"{CUSTOM_PATH}{cid}/", key=cid, command=command)


def update_custom(e, name, command, accels):
    c = e.settings()
    c.set_string("name", name); c.set_string("command", command); c.set_strv("binding", list(accels))
    Gio.Settings.sync()
    _refresh_custom_list()
    e.name, e.command, e.accels = name, command, list(accels)


def delete_custom(e):
    cl = Gio.Settings.new(BASE)
    cl.set_strv("custom-list", [x for x in cl.get_strv("custom-list") if x != e.key])
    Gio.Settings.sync()
    try:
        e.settings().reset("binding")
    except Exception:
        pass
    Gio.Settings.sync()


def guide_entry():
    for e in load():
        if e.kind == "custom" and e.key == GUIDE_ID:
            return e
    return None


def by_group(entries, only_bound=True):
    out = []
    for g in GROUPS:
        items = [e for e in entries if e.group == g and (e.accels or not only_bound)]
        items.sort(key=lambda e: not e.accels)        # the ones that have a key first, then the free ones
        if g == APPS.GROUP:
            items.sort(key=lambda e: APPS.ORDER.index(e.app) if e.app in APPS.ORDER else 99)
        if items:
            out.append((g, items))
    return out
