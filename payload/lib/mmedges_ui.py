"""The "Edges of the touchpad" part of the Touchpad & Gestures page, with a drawing of the pad, and the keys of the
window views. The work itself is done by macmint-edges and the macmint-keys extension; this writes their settings."""
import filecmp, json, math, os, shutil, subprocess
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("PangoCairo", "1.0")
from gi.repository import Gtk, Gdk, Gio, GLib, Pango, PangoCairo

HERE = os.path.dirname(os.path.abspath(__file__))
EXTENSION = "macmint-keys@macmint"
NAMES = {"left": "Left edge", "right": "Right edge", "top": "Top edge", "bottom": "Bottom edge"}
COLOURS = {"left": (1.0, 0.78, 0.2), "right": (0.2, 0.85, 0.82), "top": (1.0, 0.55, 0.25), "bottom": (0.35, 0.85, 0.45),
           "": (0.55, 0.55, 0.58)}


def tr(words):
    """In the language of the window: a drawing is not translated by itself, as labels are."""
    try:
        import i18n
    except ImportError:
        return words
    return i18n.tr(words)


def _program():
    for path in (os.path.join(HERE, "..", "..", "bin", "macmint-edges"), shutil.which("macmint-edges")):
        if path and os.path.exists(path):
            return os.path.abspath(path)
    return None


def _module():
    path = _program()
    if not path:
        return None
    loader = SourceFileLoader("macmint_edges", path)
    module = module_from_spec(spec_from_loader("macmint_edges", loader))
    loader.exec_module(module)
    return module


def keys_path():
    return os.path.join(GLib.get_user_config_dir(), "macmint", "keys.json")


def quick_keys():
    try:
        with open(keys_path(), encoding="utf-8") as f:
            return json.load(f).get("quick_keys", True) is not False
    except (OSError, ValueError, AttributeError):
        return True


def set_quick_keys(on):
    os.makedirs(os.path.dirname(keys_path()), exist_ok=True)
    with open(keys_path(), "w", encoding="utf-8") as f:
        json.dump({"quick_keys": bool(on)}, f)


def install_extension():
    """Copy the extension where Cinnamon looks, and switch it on (an upgrade does not run macmint-apply)."""
    source = os.path.join(HERE, "..", "extensions", EXTENSION)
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


def ask_command(parent):
    """A name and a command line -> one action, or None."""
    dialog = Gtk.Dialog(title="Add a command", transient_for=parent, modal=True)
    dialog.add_buttons("Cancel", Gtk.ResponseType.CANCEL, "Add", Gtk.ResponseType.OK)
    dialog.set_default_response(Gtk.ResponseType.OK)
    grid = Gtk.Grid(row_spacing=8, column_spacing=10, margin=16)
    name = Gtk.Entry(activates_default=True, width_chars=34)
    command = Gtk.Entry(activates_default=True, placeholder_text="nemo Downloads")
    for y, (label, entry) in enumerate((("Name", name), ("Command", command))):
        grid.attach(Gtk.Label(label=label, xalign=0), 0, y, 1, 1)
        grid.attach(entry, 1, y, 1, 1)
    dialog.get_content_area().add(grid)
    dialog.show_all()
    result = None
    if dialog.run() == Gtk.ResponseType.OK and command.get_text().strip():
        words = command.get_text().strip()
        result = {"label": name.get_text().strip() or words.split()[0], "command": words,
                  "icon": "system-run-symbolic"}
    dialog.destroy()
    return result


def ask_app(parent):
    """One of the installed applications -> one action, or None."""
    dialog = Gtk.Dialog(title="Add an application", transient_for=parent, modal=True)
    dialog.add_buttons("Cancel", Gtk.ResponseType.CANCEL, "Add", Gtk.ResponseType.OK)
    dialog.set_default_response(Gtk.ResponseType.OK)
    dialog.set_default_size(380, 480)
    apps = Gtk.ListBox()
    for info in sorted((a for a in Gio.AppInfo.get_all() if a.should_show() and a.get_id()),
                       key=lambda a: a.get_display_name().lower()):
        line = Gtk.Box(spacing=10, margin=6)
        gicon = info.get_icon()
        image = Gtk.Image.new_from_gicon(gicon, Gtk.IconSize.LARGE_TOOLBAR) if gicon else Gtk.Image()
        image.set_pixel_size(24)
        line.pack_start(image, False, False, 0)
        line.pack_start(Gtk.Label(label=info.get_display_name(), xalign=0), True, True, 0)
        row = Gtk.ListBoxRow()
        row.info = info
        row.add(line)
        apps.add(row)
    apps.connect("row-activated", lambda *_: dialog.response(Gtk.ResponseType.OK))
    scroll = Gtk.ScrolledWindow(vexpand=True)
    scroll.add(apps)
    dialog.get_content_area().add(scroll)
    dialog.show_all()
    result = None
    if dialog.run() == Gtk.ResponseType.OK and apps.get_selected_row():
        info = apps.get_selected_row().info
        gicon = info.get_icon()
        icon = ""
        if isinstance(gicon, Gio.ThemedIcon):
            icon = gicon.get_names()[0]
        elif isinstance(gicon, Gio.FileIcon):
            icon = gicon.get_file().get_path() or ""
        result = {"label": info.get_display_name(), "command": "gtk-launch " + GLib.shell_quote(info.get_id()),
                  "icon": icon}
    dialog.destroy()
    return result


def ask_key(parent):
    """A key combination, pressed in a little window -> one action, or None."""
    dialog = Gtk.Dialog(title="Add a keyboard shortcut", transient_for=parent, modal=True)
    dialog.add_buttons("Cancel", Gtk.ResponseType.CANCEL, "Add", Gtk.ResponseType.OK)
    dialog.set_response_sensitive(Gtk.ResponseType.OK, False)
    shown = Gtk.Label(label="Press the keys now…", margin=24, width_chars=28)
    dialog.get_content_area().add(shown)
    chosen = {}

    def pressed(_w, event):
        mods = event.state & Gtk.accelerator_get_default_mod_mask()
        key = Gdk.keyval_to_lower(event.keyval)
        if event.is_modifier or (key == Gdk.KEY_Escape and not mods):
            return False        # Escape on its own closes the window
        chosen["keys"] = Gtk.accelerator_name(key, mods)
        chosen["label"] = Gtk.accelerator_get_label(key, mods)
        shown.set_text(chosen["label"])
        dialog.set_response_sensitive(Gtk.ResponseType.OK, True)
        return True
    dialog.connect("key-press-event", pressed)
    dialog.show_all()
    result = None
    if dialog.run() == Gtk.ResponseType.OK and chosen:
        result = {"label": chosen["label"], "command": "@key:" + chosen["keys"],
                  "icon": "input-keyboard-symbolic"}
    dialog.destroy()
    return result


ADDERS = (("App…", ask_app), ("Command…", ask_command), ("Key…", ask_key))


def row_editor(win, edges, config, store, combo_class):
    """What is in the row of actions: move, remove, add."""
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)

    def change(items):
        if items is None:
            config.pop("actions", None)
        else:
            config["actions"] = items[:edges.MOST_ACTIONS]
        store()
        fill()

    def button(icon, tip, on_click, sensitive=True):
        b = Gtk.Button.new_from_icon_name(icon, Gtk.IconSize.MENU)
        b.get_style_context().add_class("mm-soft")
        b.set_tooltip_text(tip)
        b.set_sensitive(sensitive)
        b.connect("clicked", lambda _b: on_click())
        return b

    def swapped(items, a, b):
        items = list(items)
        items[a], items[b] = items[b], items[a]
        return items

    def fill():
        for child in box.get_children():
            child.destroy()
        items = edges.row_of(config)
        rows = []
        for i, item in enumerate(items):
            tools = Gtk.Box(spacing=4, valign=Gtk.Align.CENTER)
            tools.pack_start(button("go-up-symbolic", "Move left", lambda i=i: change(swapped(items, i, i - 1)), i > 0),
                             False, False, 0)
            tools.pack_start(button("go-down-symbolic", "Move right", lambda i=i: change(swapped(items, i, i + 1)),
                                    i < len(items) - 1), False, False, 0)
            tools.pack_start(button("list-remove-symbolic", "Remove", lambda i=i: change(items[:i] + items[i + 1:])),
                             False, False, 0)
            rows.append(win.row(item["label"], tools, item["command"]))

        room = len(items) < edges.MOST_ACTIONS
        adders = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
        built_in = combo_class(valign=Gtk.Align.CENTER)
        built_in.append("", "Add a ready-made action…")
        here = {item["command"] for item in items}
        missing = {a["command"]: a for a in edges.every_ready_made() if a["command"] not in here}
        for command, action in missing.items():
            built_in.append(command, action["label"])
        built_in.set_active_id("")
        built_in.set_sensitive(room and bool(missing))
        built_in.connect("changed", lambda c: c.get_active_id() in missing and GLib.idle_add(
            lambda a=missing[c.get_active_id()]: change(items + [a])))
        adders.pack_start(built_in, False, False, 0)

        def add(ask):
            action = ask(box.get_toplevel())
            if action:
                change(items + [action])
        for label, ask in ADDERS:
            b = Gtk.Button(label=label)
            b.get_style_context().add_class("mm-soft")
            b.set_sensitive(room)
            b.connect("clicked", lambda _b, ask=ask: add(ask))
            adders.pack_start(b, False, False, 0)
        rows.append(win.row("Add to the row", adders, "Up to eight."))
        if "actions" in config:
            back = Gtk.Button(label="Ready-made row", valign=Gtk.Align.CENTER)
            back.get_style_context().add_class("mm-soft")
            back.connect("clicked", lambda _b: change(None))
            rows.append(win.row("Start over", back))
        win.card(box, rows)
        box.show_all()

    fill()
    return box


def corner_editor(win, edges, config, store, combo_class, pad):
    """What a double tap does in each corner."""
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    names = {"tl": "Top left corner", "tr": "Top right corner", "bl": "Bottom left corner", "br": "Bottom right corner"}

    def put(corner, action):
        config["corners"][corner] = action
        store()
        pad.queue_draw()
        fill()

    def fill():
        for child in box.get_children():
            child.destroy()
        rows = []
        for corner in edges.CORNERS:
            now = config["corners"][corner]
            choices = {a["command"]: a for a in edges.every_ready_made()}
            if now:
                choices.setdefault(now["command"], now)
            tools = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
            c = combo_class(valign=Gtk.Align.CENTER)
            c.append("", "Nothing")
            for command, action in choices.items():
                c.append(command, action["label"])
            c.set_active_id(now["command"] if now else "")
            c.connect("changed", lambda w, corner=corner, choices=choices: GLib.idle_add(
                lambda picked=choices.get(w.get_active_id()): put(corner, picked)))
            tools.pack_start(c, False, False, 0)
            for label, ask in ADDERS:
                b = Gtk.Button(label=label)
                b.get_style_context().add_class("mm-soft")

                def add(_b, corner=corner, ask=ask):
                    action = ask(box.get_toplevel())
                    if action:
                        put(corner, action)
                b.connect("clicked", add)
                tools.pack_start(b, False, False, 0)
            rows.append(win.row(names[corner], tools))
        held = combo_class(valign=Gtk.Align.CENTER)
        for value, label in [("same", "Same as the edges"), ("", "No key")] + edges.KEYS:
            held.append(value, label)
        held.set_active_id(config["corner_key"])

        def need(widget):
            config["corner_key"] = widget.get_active_id()
            store()
        held.connect("changed", need)
        rows.append(win.row("Key to hold while tapping", held,
                            "With no key, the two taps also click what is under the pointer."))
        win.card(box, rows)
        box.show_all()

    fill()
    return box


class Pad(Gtk.DrawingArea):
    """A touchpad with its four edges. The one being looked at glows and a finger slides along it.
    Beside the pad stands what a double tap does in each corner."""
    WIDE, BESIDE = 430, 92          # of the pad, and the least room on each side of it

    def __init__(self, config, labels, key_name):
        super().__init__(margin_top=14, margin_bottom=14)
        self.config, self.labels, self.key_name = config, labels, key_name
        self.lit, self.phase, self.timer = None, 0.0, 0
        self.set_size_request(self.WIDE + 2 * self.BESIDE, 290)
        self.connect("draw", self.paint)
        self.connect("unmap", lambda *_: self.light(None))

    @staticmethod
    def corner_words(action):
        return action.get("label") or action.get("command") or ""

    def light(self, edge):
        self.lit = edge
        if edge and not self.timer:
            self.timer = GLib.timeout_add(33, self.step)
        elif not edge and self.timer:
            GLib.source_remove(self.timer)
            self.timer = 0
        self.queue_draw()

    def step(self):
        self.phase = (self.phase + 0.018) % 1.0
        self.queue_draw()
        return True

    @staticmethod
    def rounded(cr, x, y, w, h, r):
        r = min(r, w / 2, h / 2)
        cr.new_sub_path()
        cr.arc(x + w - r, y + r, r, -math.pi / 2, 0)
        cr.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
        cr.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
        cr.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
        cr.close_path()

    def text(self, cr, words, cx, cy, width, turn=0, size=10):
        layout = self.create_pango_layout(tr(words))
        font = self.get_style_context().get_font(Gtk.StateFlags.NORMAL).copy()
        font.set_size(size * Pango.SCALE)
        font.set_weight(Pango.Weight.BOLD)
        layout.set_font_description(font)
        layout.set_width(int(width * Pango.SCALE))
        layout.set_ellipsize(Pango.EllipsizeMode.END)
        layout.set_alignment(Pango.Alignment.CENTER)
        _w, h = layout.get_pixel_size()
        cr.save()
        cr.translate(cx, cy)
        cr.rotate(turn)
        cr.move_to(-width / 2, -h / 2)
        PangoCairo.show_layout(cr, layout)
        cr.restore()

    def beside(self, cr, words, edge, cy, left, room):
        """What a corner does, outside the pad: up to two lines that end, or begin, at edge."""
        layout = self.create_pango_layout(tr(words))
        font = self.get_style_context().get_font(Gtk.StateFlags.NORMAL).copy()
        font.set_size(10 * Pango.SCALE)
        font.set_weight(Pango.Weight.BOLD)
        layout.set_font_description(font)
        layout.set_width(int(room * Pango.SCALE))
        layout.set_wrap(Pango.WrapMode.WORD_CHAR)
        layout.set_height(-2)
        layout.set_ellipsize(Pango.EllipsizeMode.END)
        layout.set_alignment(Pango.Alignment.RIGHT if left else Pango.Alignment.LEFT)
        cr.move_to(edge - room if left else edge, cy - layout.get_pixel_size()[1] / 2)
        PangoCairo.show_layout(cr, layout)

    def paint(self, _widget, cr):
        width, height = self.get_allocated_width(), self.get_allocated_height()
        spare = (width - self.WIDE) / 2
        x, y, w, h = spare + 4, 4, self.WIDE - 8, height - 8
        self.rounded(cr, x, y, w, h, 20)
        cr.set_source_rgb(0.12, 0.12, 0.13)
        cr.fill_preserve()
        cr.set_source_rgba(1, 1, 1, 0.22)
        cr.set_line_width(1.5)
        cr.stroke()
        side = max(30, w * self.config["width"] / 100)
        band = max(32, h * self.config["width"] * 1.4 / 100)
        strips = {"left": (x + 7, y + band + 10, side, h - 2 * band - 20),
                  "right": (x + w - side - 7, y + band + 10, side, h - 2 * band - 20),
                  "top": (x + band + 14, y + 7, w - 2 * band - 28, band),
                  "bottom": (x + band + 14, y + h - band - 7, w - 2 * band - 28, band)}
        for edge, (sx, sy, sw, sh) in strips.items():
            what = self.config[edge]
            colour = COLOURS[edge if what else ""]
            lit = edge == self.lit
            self.rounded(cr, sx, sy, sw, sh, 12)
            cr.set_source_rgba(*colour, 0.55 if lit else 0.22)
            cr.fill_preserve()
            cr.set_source_rgba(*colour, 1.0 if lit else 0.65)
            cr.set_line_width(2 if lit else 1)
            cr.stroke()
            cr.set_source_rgba(1, 1, 1, 0.95 if what else 0.5)
            turn = -math.pi / 2 if edge == "left" else math.pi / 2 if edge == "right" else 0
            self.text(cr, self.labels[what], sx + sw / 2, sy + sh / 2, (sh if turn else sw) - 8, turn)
            if lit and what:
                t = 0.15 + 0.7 * (1 - abs(2 * self.phase - 1))
                fx, fy = (sx + sw * t, sy + sh / 2) if turn == 0 else (sx + sw / 2, sy + sh * (1 - t))
                cr.new_sub_path()
                cr.arc(fx, fy, 11, 0, 2 * math.pi)
                cr.set_source_rgba(1, 1, 1, 0.85)
                cr.fill()
        dot = max(14, h * self.config["width"] * 0.7 / 100)
        for corner, action in self.config["corners"].items():
            cx = x + 8 + dot if corner[1] == "l" else x + w - 8 - dot
            cy = y + 8 + dot if corner[0] == "t" else y + h - 8 - dot
            cr.new_sub_path()
            cr.arc(cx, cy, dot, 0, 2 * math.pi)
            cr.set_source_rgba(0.04, 0.52, 1.0, 0.95 if action else 0.0)
            cr.fill_preserve()
            cr.set_source_rgba(1, 1, 1, 0.7 if action else 0.3)
            cr.set_line_width(1)
            cr.stroke()
            if action:
                cr.set_source_rgba(1, 1, 1, 1)
                self.text(cr, "2×", cx, cy, 2 * dot, size=9)
                left = corner[1] == "l"
                near, far = (x - 2, x - 14) if left else (x + w + 2, x + w + 14)
                ink = self.get_style_context().get_color(Gtk.StateFlags.NORMAL)
                cr.set_source_rgba(ink.red, ink.green, ink.blue, 0.35)
                cr.move_to(near, cy)
                cr.line_to(far, cy)
                cr.stroke()
                cr.set_source_rgba(ink.red, ink.green, ink.blue, 0.9)
                self.beside(cr, self.corner_words(action), far - 6 if left else far + 6, cy, left, min(spare - 24, 150))
        cr.set_source_rgba(1, 1, 1, 0.75)
        self.text(cr, f"Hold {self.key_name()} and slide along an edge", x + w / 2, y + h / 2, w - 2 * side - 40, size=11)
        return False


def keys_row(win):
    """The keys of the window views, a row for the Shortcuts page. `win` gives row()."""
    install_extension()
    keys = Gtk.Switch(valign=Gtk.Align.CENTER, active=quick_keys())
    keys.connect("notify::active", lambda s, _p: set_quick_keys(s.get_active()))
    return win.row("A key on every window and workspace", keys,
                   "While all windows or all workspaces are showing, press Z X C V… (or F1–F12) to go there.")


def build(win, box, combo_class):
    """The edges, corners and magnifier; combo_class is the wheel-proof combo."""
    edges = _module()
    if edges is None:
        return
    config = edges.load()
    win.section(box, "Edges of the touchpad")

    def store():
        edges.save(config)
        if config["enabled"]:       # one instance only: a second one leaves at once
            try:
                subprocess.Popen([_program()], start_new_session=True)
            except OSError:
                pass

    rows = []
    switch = Gtk.Switch(valign=Gtk.Align.CENTER, active=config["enabled"])
    rows.append(win.row("Slide along the edges", switch, "Hold a key, then slide one finger along an edge of the touchpad."))
    state = subprocess.run([_program(), "--check"], capture_output=True, text=True).stdout.strip()
    if state == "no permission":
        rows.append(win.row("The touchpad cannot be read yet", None,
                            "Installing the MacMint package allows it. If it was just installed, log out and in once."))
    elif state == "no touchpad":
        rows.append(win.row("No touchpad found", None, "This works on a laptop or with a touchpad plugged in."))
    win.card(box, rows)

    def key_name():
        return dict(edges.KEYS)[config["key"]]

    pad = Pad(config, dict(edges.FUNCTIONS), key_name)
    rows = []
    holder = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    holder.pack_start(pad, False, False, 0)
    rows.append(holder)

    def combo(name, options):
        c = combo_class(valign=Gtk.Align.CENTER)
        for value, label in options:
            c.append(value, label)
        c.set_active_id(config[name])

        def picked(widget):
            config[name] = widget.get_active_id()
            store()
            pad.light(name if name in edges.EDGES else pad.lit)
        c.connect("changed", picked)
        if name in edges.EDGES:
            c.connect("enter-notify-event", lambda *_: pad.light(name))
            c.connect("focus-in-event", lambda *_: pad.light(name))
        return c

    rows.append(win.row("Key to hold", combo("key", edges.KEYS)))
    for edge in ("right", "left", "bottom", "top"):
        sub = {"bottom": "For the video: a tap on this edge plays or pauses.",
               "top": "The row of actions: slide to one and lift the finger."}.get(edge)
        options = [(v, l) for v, l in edges.FUNCTIONS
                   if v != "keyboard" or config[edge] == v or edges.find_light("leds")]
        row = win.row(NAMES[edge], combo(edge, options), sub)
        rows.append(row)
    wide = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 5, 25, 1)
    wide.set_draw_value(False)
    wide.set_size_request(200, -1)
    wide.set_value(config["width"])
    wide.connect("scroll-event", lambda *_: True)

    def widened(w):
        config["width"] = int(w.get_value())
        store()
        pad.queue_draw()
    wide.connect("value-changed", widened)
    rows.append(win.row("Width of the edges", wide, "Wider is easier to hit."))

    details = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    box.pack_start(details, False, False, 0)
    win.card(details, rows)
    corners = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=box.get_spacing())
    win.section(corners, "Double tap in a corner")
    corners.pack_start(corner_editor(win, edges, config, store, combo_class, pad), False, False, 0)
    win.section(corners, "Magnify the screen")
    win.card(corners, [win.row("Spread two fingers while holding",
                               combo("magnify", [("", "Off")] + edges.KEYS),
                               "Magnifies the whole screen, and it stays. Pinch with two fingers to go back "
                               "(no key needed).")])
    editor = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=box.get_spacing())
    win.section(editor, "Row of actions")
    editor.pack_start(row_editor(win, edges, config, store, combo_class), False, False, 0)
    details.set_spacing(box.get_spacing())
    details.pack_start(editor, False, False, 0)
    details.pack_start(corners, False, False, 0)
    details.show_all()
    details.set_no_show_all(True)
    details.set_visible(config["enabled"])

    def switched(widget, _param):
        config["enabled"] = widget.get_active()
        store()
        details.set_visible(config["enabled"])
    switch.connect("notify::active", switched)
    if config["enabled"]:
        store()
