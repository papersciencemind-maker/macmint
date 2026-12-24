"""The Touchpad & Gestures page. It is a front for Cinnamon's own gestures (run by Touchégg) and touchpad settings:
everything is written straight to the desktop settings, the same ones System Settings uses."""
import filecmp, os, shutil
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk, Gdk, Gio, GLib

GESTURES = "org.cinnamon.gestures"
TOUCHPAD = "org.cinnamon.desktop.peripherals.touchpad"

ACTIONS = [("", "Nothing"), ("TOGGLE_OVERVIEW", "Show all windows"), ("TOGGLE_EXPO", "Show all workspaces"),
           ("TOGGLE_DESKTOP", "Show the desktop"), ("WORKSPACE_NEXT", "Next workspace"), ("WORKSPACE_PREVIOUS", "Previous workspace"),
           ("WINDOW_WORKSPACE_NEXT", "Move window to the next workspace"),
           ("WINDOW_WORKSPACE_PREVIOUS", "Move window to the previous workspace"),
           ("MAXIMIZE", "Maximize window"), ("MINIMIZE", "Minimize window"), ("CLOSE", "Close window"),
           ("FULLSCREEN", "Window full screen"), ("UNFULLSCREEN", "Leave full screen"),
           ("PUSH_TILE_UP", "Tile window up"), ("PUSH_TILE_DOWN", "Tile window down"),
           ("PUSH_TILE_LEFT", "Tile window left"), ("PUSH_TILE_RIGHT", "Tile window right"),
           ("VOLUME_UP", "Volume up"), ("VOLUME_DOWN", "Volume down"), ("TOGGLE_MUTE", "Mute"),
           ("MEDIA_PLAY_PAUSE", "Play / pause"), ("MEDIA_NEXT", "Next track"), ("MEDIA_PREVIOUS", "Previous track")]
# actions that look at what is on screen (bin/macmint-gesture)
SMART = [("windows", "Window view · highlight down"), ("workspaces", "Workspace view · highlight up"),
         ("left", "Left: highlight or workspace"), ("right", "Right: highlight or workspace")]
EXTENSION = "macmint-swipe@macmint"     # moves the highlight while the fingers move
SWIPE_PERCENT = 15          # how far to swipe, when the user has not said
# actions of the family: (program it needs, command, label)
FAMILY = [("glimmer", "glimmer --toggle", "Search (Glimmer)"), ("glassdeck", "glassdeck --toggle", "Control Center (GlassDeck)"),
          ("macmint-shelf", "macmint-shelf", "Open the Shelf")]

DIRECTIONS = [("swipe-up", "Swipe up"), ("swipe-down", "Swipe down"), ("swipe-left", "Swipe left"), ("swipe-right", "Swipe right"),
              ("pinch-in", "Pinch in"), ("pinch-out", "Spread out")]
# (no "tap" rows: Cinnamon only gets taps from touchscreens)


def _run(cmd):
    return f"EXEC::{cmd}::end"


def _smart(name):
    return f"EXEC::macmint-gesture {name}::start"       # at once, not when the fingers lift


def presets():
    """name -> {key: value} for three and four fingers."""
    smart = {name: _smart(name) for name, _label in SMART}
    search = _run("glimmer --toggle") if shutil.which("glimmer") else ""
    mac, win = {}, {}
    for n in (3, 4):
        mac.update({f"swipe-up-{n}": smart["workspaces"], f"swipe-down-{n}": smart["windows"],
                    f"swipe-left-{n}": smart["left"], f"swipe-right-{n}": smart["right"],
                    f"pinch-in-{n}": search, f"pinch-out-{n}": "TOGGLE_DESKTOP::end", f"tap-{n}": ""})
        win.update({f"swipe-up-{n}": "TOGGLE_OVERVIEW::end", f"swipe-down-{n}": "TOGGLE_DESKTOP::end",
                    f"swipe-left-{n}": "WORKSPACE_NEXT::end", f"swipe-right-{n}": "WORKSPACE_PREVIOUS::end",
                    f"pinch-in-{n}": search, f"pinch-out-{n}": "", f"tap-{n}": ""})
    return {"mac": mac, "windows": win}


def has_touchpad():
    try:
        return "touchpad" in open("/proc/bus/input/devices", encoding="utf-8", errors="replace").read().lower()
    except OSError:
        return True


class Combo(Gtk.ComboBoxText):
    """The wheel scrolls the page, not the choice under the pointer."""

    def do_scroll_event(self, event):
        return False


class GesturesPage:
    def page_touchpad(self):
        box = self.page("Touchpad & Gestures")
        source = Gio.SettingsSchemaSource.get_default()
        if not (source.lookup(GESTURES, True) and source.lookup(TOUCHPAD, True)):
            self.card(box, [self.row("Gestures", None, "This version of Cinnamon has no gesture settings (6.4 or newer is needed).")])
            return box
        self.ge = Gio.Settings.new(GESTURES)
        self.tp = Gio.Settings.new(TOUCHPAD)
        self.ge_combos = {}
        self.ge_loading = False
        self.ge_upgrade()

        top = []
        if not has_touchpad():
            top.append(self.row("No touchpad found", None, "These settings take effect on a laptop or with a touchpad plugged in."))
        if not shutil.which("touchegg"):
            top.append(self.row("Gesture service is missing", None, "Install it with: sudo apt install touchegg"))
        sw = Gtk.Switch(valign=Gtk.Align.CENTER)
        self.ge.bind("enabled", sw, "active", Gio.SettingsBindFlags.DEFAULT)
        top.append(self.row("Touchpad gestures", sw, "In the window and workspace views the highlight follows your fingers; tap with three fingers or click to open."))
        buttons = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
        for key, label in (("mac", "Like macOS"), ("windows", "Like Windows"), ("mint", "Mint default")):
            b = Gtk.Button(label=label); b.get_style_context().add_class("mm-soft")
            b.connect("clicked", lambda _b, k=key: self.ge_preset(k))
            buttons.pack_start(b, False, False, 0)
        top.append(self.row("Ready-made sets", buttons, "Fill in all the gestures below at once. You can change any of them afterwards."))
        self.card(box, top)

        for n, title in ((3, "Three fingers"), (4, "Four fingers")):
            self.section(box, title)
            self.card(box, [self.row(label, self.ge_combo(f"{way}-{n}")) for way, label in DIRECTIONS])

        self.section(box, "Touchpad")
        rows = []
        for key, label, sub in (("tap-to-click", "Tap to click", "A tap counts as a click; two fingers as a right click."),
                                ("tap-and-drag", "Tap and drag", "Tap, then put the finger down again and move, to drag."),
                                ("natural-scroll", "Natural scrolling", "Content follows your fingers, as on a phone."),
                                ("disable-while-typing", "Ignore while typing", "Stops the palm from moving the pointer.")):
            s = Gtk.Switch(valign=Gtk.Align.CENTER)
            self.tp.bind(key, s, "active", Gio.SettingsBindFlags.DEFAULT)
            rows.append(self.row(label, s, sub))
        click = Combo(valign=Gtk.Align.CENTER)
        for value, label in (("default", "Automatic"), ("fingers", "Two fingers"), ("areas", "Bottom right corner"), ("none", "Off")):
            click.append(value, label)
        self.tp.bind("click-method", click, "active-id", Gio.SettingsBindFlags.DEFAULT)
        rows.append(self.row("Right click when pressing", click, "How pressing the touchpad down gives a right click."))
        speed = self.ge_scale(-1.0, 1.0, 0.05, self.tp.get_double("speed"))
        speed.connect("value-changed", lambda w: self.tp.set_double("speed", round(w.get_value(), 2)))
        rows.append(self.row("Pointer speed", speed))
        if self.ge.get_boolean("enabled"):
            self.ge_default_distance()
        self.ge.connect("changed::enabled", lambda *_: self.ge.get_boolean("enabled") and self.ge_default_distance())
        far = self.ge_scale(5, 80, 5, self.ge.get_uint("swipe-percent-threshold"))
        far.connect("value-changed", lambda w: self.ge.set_uint("swipe-percent-threshold", int(w.get_value())))
        self.ge.connect("changed::swipe-percent-threshold",
                        lambda s, k: far.get_value() != s.get_uint(k) and far.set_value(s.get_uint(k)))
        rows.append(self.row("How far to swipe", far, "Left: a short swipe is enough. Right: swipe further."))
        self.card(box, rows)
        self.ge.connect("changed", self.ge_changed)
        self.ge_extension()
        return box

    def ge_changed(self, _settings, key):
        self.ge_show(key)
        self.ge_extension()

    def ge_keys(self):
        return [f"{way}-{n}" for way, _label in DIRECTIONS for n in (3, 4)]

    def ge_upgrade(self):
        """1.81.0 wrote these gestures to fire when the fingers lift."""
        for key in self.ge_keys():
            value = self.ge.get_string(key)
            if value == "EXEC::macmint-gesture choose::end":
                self.ge.set_string(key, "")
            elif value.startswith("EXEC::macmint-gesture ") and value.endswith("::end"):
                self.ge.set_string(key, value[:-len("end")] + "start")
        for n in (3, 4):
            if self.ge.get_string(f"tap-{n}") == "EXEC::macmint-gesture choose::end":
                self.ge.set_string(f"tap-{n}", "")

    def ge_extension(self):
        """Install, refresh and switch on the extension once a gesture uses it."""
        if not self.ge.get_boolean("enabled") or not any(
                self.ge.get_string(k).startswith("EXEC::macmint-gesture ") for k in self.ge_keys()):
            return
        source = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "extensions", EXTENSION)
        target = os.path.join(GLib.get_user_data_dir(), "cinnamon", "extensions", EXTENSION)
        changed = False
        try:
            os.makedirs(target, exist_ok=True)
            for name in os.listdir(source):
                old = os.path.join(target, name)
                if not os.path.exists(old) or not filecmp.cmp(os.path.join(source, name), old, shallow=False):
                    shutil.copyfile(os.path.join(source, name), old)
                    changed = True
        except OSError:
            return
        desktop = Gio.Settings.new("org.cinnamon")
        enabled = desktop.get_strv("enabled-extensions")
        if EXTENSION not in enabled:
            desktop.set_strv("enabled-extensions", enabled + [EXTENSION])
        elif changed:
            Gio.bus_get_sync(Gio.BusType.SESSION).call(
                "org.Cinnamon", "/org/Cinnamon", "org.Cinnamon", "ReloadXlet", GLib.Variant("(ss)", (EXTENSION, "EXTENSION")),
                None, Gio.DBusCallFlags.NONE, 3000, None, None)

    def ge_default_distance(self):
        if self.ge.get_user_value("swipe-percent-threshold") is None:
            self.ge.set_uint("swipe-percent-threshold", SWIPE_PERCENT)

    def ge_scale(self, low, high, step, value):
        s = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, low, high, step)
        s.set_draw_value(False); s.set_size_request(200, -1); s.set_valign(Gtk.Align.CENTER)
        s.set_value(value)
        s.connect("scroll-event", lambda *_: True)      # the wheel must not change it by accident
        return s

    def ge_combo(self, key):
        c = Combo(valign=Gtk.Align.CENTER)
        for action, label in ACTIONS:
            c.append(f"{action}::end" if action else "", label)
        for name, label in SMART:
            c.append(_smart(name), label)
        for program, cmd, label in FAMILY:
            if shutil.which(program):
                c.append(_run(cmd), label)
        self.ge_combos[key] = c
        self.ge_show(key)
        c.connect("changed", self.ge_picked, key)
        return c

    def ge_show(self, key):
        c = self.ge_combos.get(key)
        if c is None:
            return
        value = self.ge.get_string(key)
        self.ge_loading = True
        if not c.set_active_id(value):
            # set elsewhere (a command, zoom, "at the start"): keep it, and say so
            c.append(value, "Custom (set in System Settings)")
            c.set_active_id(value)
        self.ge_loading = False

    def ge_picked(self, combo, key):
        value = combo.get_active_id()
        if not self.ge_loading and value is not None and value != self.ge.get_string(key):
            self.ge.set_string(key, value)

    def ge_preset(self, name):
        if name == "mint":
            for way, _label in DIRECTIONS:
                for n in (3, 4):
                    self.ge.reset(f"{way}-{n}")
        else:
            for key, value in presets()[name].items():
                self.ge.set_string(key, value)
        self.ge.set_uint("swipe-percent-threshold", SWIPE_PERCENT)
        self.ge.set_boolean("enabled", True)
