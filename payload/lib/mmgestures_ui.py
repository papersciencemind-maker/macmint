"""The Touchpad & Gestures page. It is a front for Cinnamon's own gestures (run by Touchégg) and touchpad settings:
everything is written straight to the desktop settings, the same ones System Settings uses."""
import filecmp, os, shutil
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk, Gdk, Gio, GLib
import mmedges_ui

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
           ("MEDIA_PLAY_PAUSE", "Play / pause"), ("MEDIA_NEXT", "Next track"), ("MEDIA_PREVIOUS", "Previous track"),
           ("SWITCH_WINDOWS", "Switch windows")]        # (the last one: Cinnamon 6.8)
# actions that look at what is on screen (bin/macmint-gesture)
SMART = [("windows", "Window view · highlight down"), ("workspaces", "Workspace view · highlight up"),
         ("left", "Left: highlight or workspace"), ("right", "Right: highlight or workspace")]
EXTENSION = "macmint-swipe@macmint"     # moves the highlight while the fingers move
SWIPE_PERCENT = 10          # how far to swipe, when the user has not said
PINCH_PERCENT = 27          # and to pinch (Mint: 40)
# actions of the family: (program it needs, command, label)
FAMILY = [("glimmer", "glimmer --toggle", "Search (Glimmer)"), ("glassdeck", "glassdeck --toggle", "Control Center (GlassDeck)"),
          ("media-deck", "media-deck --toggle", "Now playing (Media Deck)"),
          ("macmint-shelf", "macmint-shelf", "Open the Shelf")]

DIRECTIONS = [("swipe-up", "Swipe up"), ("swipe-down", "Swipe down"), ("swipe-left", "Swipe left"), ("swipe-right", "Swipe right"),
              ("pinch-in", "Pinch in"), ("pinch-out", "Spread out")]
# (no "tap" rows: Cinnamon only gets taps from touchscreens)


def _run(cmd):
    return f"EXEC::{cmd}::end"


def _smart(name):
    return f"EXEC::macmint-gesture {name}::start"       # at once, not when the fingers lift


def action_name(value):
    """The name of a built-in action whenever it fires: at the end, or (6.8) following the fingers."""
    parts = value.split("::")
    return dict(ACTIONS).get(parts[0]) if len(parts) == 2 and parts[0] else None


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

        # three parts, one at a time
        tabs, _which, buttons_of = self.segmented([("basic", "Pointer"), ("gestures", "Gestures"),
                                                   ("edges", "Edges and corners")], "basic")
        tabs.set_halign(Gtk.Align.CENTER)
        box.pack_start(tabs, False, False, 0)
        stack = Gtk.Stack(vhomogeneous=False, interpolate_size=False)
        parts = {}
        for name in ("basic", "gestures", "edges"):
            parts[name] = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=box.get_spacing())
            stack.add_named(parts[name], name)
        for name, button in buttons_of.items():
            button.connect("toggled", lambda b, n=name: b.get_active() and stack.set_visible_child_name(n))
        box.pack_start(stack, False, False, 0)
        page, box = box, parts["gestures"]

        top = []
        if not has_touchpad():
            top.append(self.row("No touchpad found", None, "These settings take effect on a laptop or with a touchpad plugged in."))
        if not shutil.which("touchegg"):
            top.append(self.row("Gesture service is missing", None, "Install it with: sudo apt install touchegg"))
        sw = Gtk.Switch(valign=Gtk.Align.CENTER)
        self.ge.bind("enabled", sw, "active", Gio.SettingsBindFlags.DEFAULT)
        top.append(self.row("Touchpad gestures", sw, "Gestures with several fingers: see windows and workspaces, move between them."))
        self.card(box, top)

        # the explanation: what each gesture does right now
        self.ge_guide = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        chev = self.chevron()
        guide = self.expandable(self.row("How gestures work", chev, "A short guide to what each gesture does."), chev, self.ge_guide)
        self.card(box, [guide])
        self.ge_fill_guide()
        if not self.ge.get_boolean("enabled"):
            chev.clicked()

        # ready-made sets: only there while gestures are on, like everything else about them
        presets_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=box.get_spacing())
        box.pack_start(presets_box, False, False, 0)
        buttons = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
        for key, label in (("mac", "Like macOS"), ("windows", "Like Windows"), ("mint", "Mint default")):
            b = Gtk.Button(label=label); b.get_style_context().add_class("mm-soft")
            b.connect("clicked", lambda _b, k=key: self.ge_preset(k))
            buttons.pack_start(b, False, False, 0)
        self.card(presets_box, [self.row("Ready-made sets", buttons,
                                         "Fill in all the gestures below at once. You can change any of them afterwards.")])

        # two fingers: scrolling is the touchpad's own and works with gestures off (on by default, as in Mint)
        self.section(parts["basic"], "Scrolling")
        self.card(parts["basic"], [self.ge_switch("two-finger-scrolling-enabled", "Scroll with two fingers", "Move two fingers to scroll."),
                        self.ge_switch("natural-scroll", "Natural scrolling", "Content follows your fingers, as on a phone.")])

        gbox = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=box.get_spacing())
        box.pack_start(gbox, False, False, 0)
        self.section(gbox, "Two fingers")
        self.card(gbox, [self.row("Two finger pinch in", self.ge_combo("pinch-in-2"),
                                  "Many apps already zoom with this; give it an action only if you want that instead."),
                         self.row("Two finger spread", self.ge_combo("pinch-out-2"))])
        for n, title in ((3, "Three fingers"), (4, "Four fingers")):
            self.section(gbox, title)
            self.card(gbox, [self.row(label, self.ge_combo(f"{way}-{n}")) for way, label in DIRECTIONS])
        far = self.ge_scale(5, 80, 1, self.ge.get_uint("swipe-percent-threshold"))
        far.connect("value-changed", lambda w: self.ge.set_uint("swipe-percent-threshold", int(w.get_value())))
        self.ge.connect("changed::swipe-percent-threshold",
                        lambda s, k: int(far.get_value()) != s.get_uint(k) and far.set_value(s.get_uint(k)))
        self.card(gbox, [self.row("How far to swipe", far, "Left: a short swipe is enough. Right: swipe further.")])

        mmedges_ui.build_keys(self, box)
        mmedges_ui.build(self, parts["edges"], Combo)

        box = parts["basic"]
        self.section(box, "Clicking and pointer")
        rows = [self.ge_switch("tap-to-click", "Tap to click", "A tap counts as a click; two fingers as a right click."),
                self.ge_switch("tap-and-drag", "Tap and drag", "Tap, then put the finger down again and move, to drag."),
                self.ge_switch("disable-while-typing", "Ignore while typing", "Stops the palm from moving the pointer.")]
        click = Combo(valign=Gtk.Align.CENTER)
        for value, label in (("default", "Automatic"), ("fingers", "Two fingers"), ("areas", "Bottom right corner"), ("none", "Off")):
            click.append(value, label)
        self.tp.bind("click-method", click, "active-id", Gio.SettingsBindFlags.DEFAULT)
        rows.append(self.row("Right click when pressing", click, "How pressing the touchpad down gives a right click."))
        speed = self.ge_scale(-1.0, 1.0, 0.05, self.tp.get_double("speed"))
        speed.connect("value-changed", lambda w: self.tp.set_double("speed", round(w.get_value(), 2)))
        rows.append(self.row("Pointer speed", speed))
        self.card(box, rows)

        for hidden in (presets_box, gbox):
            hidden.show_all()
            hidden.set_no_show_all(True)
            hidden.set_visible(self.ge.get_boolean("enabled"))

        def switched(*_):
            on = self.ge.get_boolean("enabled")
            if on:
                self.ge_default_distance()
            presets_box.set_visible(on); gbox.set_visible(on)
        if self.ge.get_boolean("enabled"):
            self.ge_default_distance()
        self.ge.connect("changed::enabled", switched)
        self.ge.connect("changed", self.ge_changed)
        for key in ("two-finger-scrolling-enabled", "tap-to-click"):
            self.tp.connect(f"changed::{key}", lambda *_: self.ge_fill_guide())
        self.ge_extension()
        return page

    def ge_has_follow(self):
        return any("::follow" in self.ge.get_default_value(k).get_string() for k in ("swipe-up-3", "swipe-left-3"))

    def ge_switch(self, key, title, sub):
        s = Gtk.Switch(valign=Gtk.Align.CENTER)
        self.tp.bind(key, s, "active", Gio.SettingsBindFlags.DEFAULT)
        return self.row(title, s, sub)

    def ge_says(self, value):
        """A gesture's setting, in words for the guide."""
        short = {"windows": "Show all windows", "workspaces": "Show all workspaces",
                 "left": "Change workspace", "right": "Change workspace"}
        if value.startswith("EXEC::macmint-gesture "):
            return short.get(value.split("::")[1].split()[-1], "Custom (set in System Settings)")
        names = {_run(cmd): label for _program, cmd, label in FAMILY}
        return names.get(value) or action_name(value) or "Custom (set in System Settings)"

    def ge_guide_rows(self):
        """(fingers, gesture, what it does)"""
        rows = []
        if self.tp.get_boolean("two-finger-scrolling-enabled"):
            rows.append(("2", "Move", "Scroll"))
        if self.tp.get_boolean("tap-to-click"):
            rows.append(("2", "Tap", "Right click"))
        on = self.ge.get_boolean("enabled")
        example = None if on else presets()["mac"]      # off: show what the macOS set would give
        value = lambda key: self.ge.get_string(key) if on else example.get(key, "")
        for way, label in (("pinch-in", "Pinch in"), ("pinch-out", "Spread out")):
            if on and self.ge.get_string(f"{way}-2"):
                rows.append(("2", label, self.ge_says(self.ge.get_string(f"{way}-2"))))
        smart = False
        for way, label in DIRECTIONS:
            three, four = value(f"{way}-3"), value(f"{way}-4")
            smart = smart or any(v.startswith("EXEC::macmint-gesture ") for v in (three, four))
            for fingers, v in ((("3 or 4", three),) if three == four else (("3", three), ("4", four))):
                if v:
                    rows.append((fingers, label, self.ge_says(v)))
        if smart:
            rows.append(("3 or 4", "Any direction, in those two views", "Move the highlight"))
            rows.append(("3", "Tap, in those two views", "Open the highlighted one"))
        return rows

    def ge_fill_guide(self):
        for child in self.ge_guide.get_children():
            child.destroy()
        grid = Gtk.Grid(column_spacing=22, row_spacing=6, margin=12)
        lines = [("Fingers", "Gesture", "What it does")] + self.ge_guide_rows()
        for y, line in enumerate(lines):
            for x, text in enumerate(line):
                label = Gtk.Label(label=text, xalign=0, wrap=True, max_width_chars=34)
                if not y:
                    label.get_style_context().add_class("mm-section")
                grid.attach(label, x, y, 1, 1)
        self.ge_guide.pack_start(grid, False, False, 0)
        if not self.ge.get_boolean("enabled"):
            note = Gtk.Label(label="Gestures are off. This is what the macOS set would do once you turn them on.",
                             xalign=0, wrap=True, max_width_chars=60, margin_start=12, margin_bottom=10)
            note.get_style_context().add_class("mm-sub")
            self.ge_guide.pack_start(note, False, False, 0)
        self.ge_guide.show_all()

    def ge_changed(self, _settings, key):
        self.ge_show(key)
        self.ge_fill_guide()
        self.ge_extension()

    def ge_keys(self):
        return [f"{way}-{n}" for way, _label in DIRECTIONS for n in (3, 4)]

    def ge_sensitivity(self):
        """1.86.0 made gestures half as far again as sensitive: moved there once, then the slider is the user's."""
        marker = os.path.join(GLib.get_user_config_dir(), "macmint", "gestures-1.86")
        if os.path.exists(marker):
            return
        if self.ge.get_user_value("swipe-percent-threshold") is not None:
            self.ge.set_uint("swipe-percent-threshold", SWIPE_PERCENT)
            self.ge.set_uint("pinch-percent-threshold", PINCH_PERCENT)
        try:
            os.makedirs(os.path.dirname(marker), exist_ok=True)
            open(marker, "w").close()
        except OSError:
            pass

    def ge_upgrade(self):
        """1.81.0 wrote these gestures to fire when the fingers lift."""
        self.ge_sensitivity()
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
        for key, percent in (("swipe-percent-threshold", SWIPE_PERCENT), ("pinch-percent-threshold", PINCH_PERCENT)):
            if self.ge.get_user_value(key) is None:
                self.ge.set_uint(key, percent)

    def ge_scale(self, low, high, step, value):
        s = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, low, high, step)
        s.set_draw_value(False); s.set_size_request(200, -1); s.set_valign(Gtk.Align.CENTER)
        s.set_value(value)
        s.connect("scroll-event", lambda *_: True)      # the wheel must not change it by accident
        return s

    def ge_combo(self, key):
        c = Combo(valign=Gtk.Align.CENTER)
        for action, label in ACTIONS:
            if action != "SWITCH_WINDOWS" or self.ge_has_follow():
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
            c.append(value, action_name(value) or "Custom (set in System Settings)")
            c.set_active_id(value)
        self.ge_loading = False

    def ge_picked(self, combo, key):
        value = combo.get_active_id()
        if not self.ge_loading and value is not None and value != self.ge.get_string(key):
            self.ge.set_string(key, value)

    def ge_preset(self, name):
        if name == "mint":
            for way, _label in DIRECTIONS:
                for n in (2, 3, 4):
                    if f"{way}-{n}" in self.ge.list_keys():
                        self.ge.reset(f"{way}-{n}")
        else:
            for key, value in presets()[name].items():
                self.ge.set_string(key, value)
        self.ge.set_uint("swipe-percent-threshold", SWIPE_PERCENT)
        self.ge.set_uint("pinch-percent-threshold", PINCH_PERCENT)
        self.ge.set_boolean("enabled", True)
