"""The custom lock screen in MacMint Settings: a live picture of it that can be dragged about, the ready-made
arrangements and every setting — on the Lock screen page and, side by side, in a window of its own."""
import os

from gi.repository import Gdk, GLib, Gtk


class LockLook:
    def __init__(self, win, kit, film, tr):
        self.win, self.kit, self.film, self.tr = win, kit, film, tr
        self.now = kit.get()
        self.drawings, self.syncers, self.shots = [], [], {}
        self.quiet, self.pending, self.editor = False, 0, None

    # ---- the values, shared by every control in either window ------------------------------------------
    def set(self, **values):
        if self.quiet or all(self.now.get(k) == v for k, v in values.items()):
            return
        if values.get("look") == "custom" and self.now["look"] == "mint" and self.now["dim"] == 70:
            values["dim"] = 20                       # Mint's own darkness would drown a custom look
        self.now.update(values)
        self.sync()
        self.later()

    def sync(self):
        self.quiet = True
        for fn in [f for _w, f in self.syncers]:
            fn()
        self.quiet = False
        for area in self.drawings:
            area.queue_draw()

    def follow(self, widget, fn):
        """fn() brings the control up to date; forgotten when the control goes."""
        entry = (widget, fn)
        self.syncers.append(entry)
        widget.connect("destroy", lambda *_: entry in self.syncers and self.syncers.remove(entry))
        self.quiet = True
        fn()
        self.quiet = False

    def later(self):                                 # a slider moves through many values: written once it rests
        if self.pending:
            GLib.source_remove(self.pending)
        self.pending = GLib.timeout_add(400, self.write)

    def write(self):
        self.pending = 0
        d = self.kit.get()
        d.update(self.now)
        self.kit.put(d)
        self.kit.apply()
        return False

    # ---- controls ----------------------------------------------------------------------------------------
    def scale(self, key, suffix=""):
        low, high = self.kit.RANGE[key]
        w = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, low, high, 1)
        w.set_size_request(170, -1)
        w.set_value_pos(Gtk.PositionType.RIGHT)
        if suffix:
            w.connect("format-value", lambda _s, v: "%d%s" % (v, suffix))
        self.follow(w, lambda: w.set_value(self.now[key]))
        w.connect("value-changed", lambda s: self.set(**{key: int(s.get_value())}))
        return w

    def row(self, title, key, sub=None, suffix=""):
        return self.win.row(title, self.scale(key, suffix), sub)

    def choice(self, key, options):
        box, _get, buttons = self.win.segmented(options, self.now[key])
        self.follow(box, lambda: buttons[self.now[key]].set_active(True))
        for value, button in buttons.items():
            button.connect("toggled", lambda b, value=value: b.get_active() and self.set(**{key: value}))
        return box

    def font(self):
        w = Gtk.FontButton()
        w.set_level(Gtk.FontChooserLevel.FAMILY)
        w.set_show_style(False)
        w.set_show_size(False)
        w.set_size_request(180, -1)
        self.follow(w, lambda: w.set_font(self.now["font"]))
        w.connect("font-set", lambda *_: self.set(font=w.get_font_family().get_name()))
        return w

    def weight(self):
        w = Gtk.ComboBoxText()
        for name in self.kit.WEIGHTS:
            w.append(name, name)
        self.follow(w, lambda: w.set_active_id(self.now["weight"]))
        w.connect("changed", lambda c: self.set(weight=c.get_active_id()))
        return w

    def colour(self):
        w = Gtk.ColorButton()

        def show():
            rgba = Gdk.RGBA()
            rgba.parse(self.now["color"])
            w.set_rgba(rgba)
        self.follow(w, show)

        def picked(*_):
            c = w.get_rgba()
            self.set(color="#%02x%02x%02x" % (round(c.red * 255), round(c.green * 255), round(c.blue * 255)))
        w.connect("color-set", picked)
        return w

    def picture(self, parent):
        """The picture behind: its name, back to the desktop's, or another one."""
        name = Gtk.Label()
        name.get_style_context().add_class("mm-sub")
        name.set_ellipsize(3)
        name.set_max_width_chars(16)
        name.set_no_show_all(True)
        choose, same = Gtk.Button(label="Choose…"), Gtk.Button(label="Same as desktop")

        def show():
            name.set_text(os.path.basename(self.now["picture"]))
            name.set_visible(bool(self.now["picture"]))
            same.set_sensitive(bool(self.now["picture"]))

        def pick(*_):
            d = Gtk.FileChooserNative(title="Choose a picture", transient_for=parent, action=Gtk.FileChooserAction.OPEN)
            f = Gtk.FileFilter()
            f.set_name("Pictures")
            f.add_pixbuf_formats()
            d.add_filter(f)
            pictures = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES)
            if pictures:
                d.set_current_folder(pictures)
            if d.run() == Gtk.ResponseType.ACCEPT:
                self.set(picture=d.get_filename())
            d.destroy()
        choose.connect("clicked", pick)
        same.connect("clicked", lambda *_: self.set(picture=""))
        box = Gtk.Box(spacing=8)
        for w in (name, same, choose):
            box.add(w)
        self.follow(box, show)
        return box

    # ---- the picture of the screen -----------------------------------------------------------------------
    def monitor(self):
        return Gdk.Screen.get_default().get_display().get_monitor(0).get_geometry()

    def behind(self, width, height):
        path = self.now["picture"]
        if self.kit.video():
            path = self.film.FRAME
        if not path or not os.path.isfile(path):
            try:
                path = self.kit.desktop_picture()
            except Exception:
                path = ""
        if not path or not os.path.isfile(path):
            return None
        blur = 0 if self.kit.video() else round(self.now["blur"] * width / self.monitor().width)
        key = (path, os.path.getmtime(path), width, height, blur)
        if key not in self.shots:
            if len(self.shots) > 40:
                self.shots.clear()
            try:
                self.shots[key] = self.kit.cut_to(path, width, height, blur)
            except Exception:
                self.shots[key] = None
        return self.shots[key]

    def paint(self, cr, d, width, height):
        return self.kit.draw_preview(cr, width, height, d, self.behind(width, height),
                                     (self.tr("Song title"), self.tr("Artist"), self.tr("Music").upper()))

    def preview(self, width=None):
        """width: a fixed one; without, the picture fills the room it is given."""
        m = self.monitor()
        area = Gtk.DrawingArea()
        if width:
            area.set_size_request(width, round(width * m.height / m.width))
            area.set_halign(Gtk.Align.CENTER)
        else:
            area.set_size_request(480, round(480 * m.height / m.width))
            area.set_hexpand(True)
            area.set_vexpand(True)
        area.set_tooltip_text("Drag the clock, the music or the sign-in · roll the wheel over one to resize it")
        area.add_events(Gdk.EventMask.BUTTON_PRESS_MASK | Gdk.EventMask.BUTTON_RELEASE_MASK |
                        Gdk.EventMask.BUTTON1_MOTION_MASK | Gdk.EventMask.SCROLL_MASK)
        shown, held = {"boxes": {}, "at": (0, 0, 1, 1)}, {}

        def draw(w, cr):
            aw, ah = w.get_allocated_width(), w.get_allocated_height()
            pw = min(aw, round(ah * m.width / m.height))
            ph = round(pw * m.height / m.width)
            x, y = (aw - pw) // 2, (ah - ph) // 2
            cr.translate(x, y)
            cr.rectangle(0, 0, pw, ph)
            cr.clip()
            if self.now["look"] == "custom":
                shown["boxes"] = self.paint(cr, self.now, pw, ph)
            else:
                shown["boxes"] = {}
                bg = self.behind(pw, ph)
                if bg is not None:
                    Gdk.cairo_set_source_pixbuf(cr, bg, 0, 0)
                    cr.paint()
                cr.set_source_rgba(0, 0, 0, self.now["dim"] / 100)
                cr.paint()
            shown["at"] = (x, y, pw, ph)
            return False
        area.connect("draw", draw)

        def under(e):
            x, y = e.x - shown["at"][0], e.y - shown["at"][1]
            for part in ("login", "media", "clock"):
                box = shown["boxes"].get(part)
                if box and box[0] - 6 <= x <= box[2] + 6 and box[1] - 6 <= y <= box[3] + 6:
                    return part, box, x, y
            return None

        def press(_w, e):
            found = under(e)
            held.clear()
            if found:
                part, box, x, y = found
                held.update(part=part, dx=(box[0] + box[2]) / 2 - x, dy=box[1] - y)
            return True

        def move(_w, e):
            if not held:
                return True
            x0, y0, pw, ph = shown["at"]
            values = {}
            for axis, at, size in (("_x", e.x - x0 + held["dx"], pw), ("_y", e.y - y0 + held["dy"], ph)):
                key = held["part"] + axis
                low, high = self.kit.RANGE[key]
                values[key] = min(max(round(at / size * 100), low), high)
            self.set(**values)
            return True

        def roll(_w, e):
            found = under(e)
            if not found or e.direction not in (Gdk.ScrollDirection.UP, Gdk.ScrollDirection.DOWN):
                return False
            key = {"clock": "time_size", "media": "media_width", "login": "field"}[found[0]]
            low, high = self.kit.RANGE[key]
            self.set(**{key: min(max(self.now[key] + (1 if e.direction == Gdk.ScrollDirection.UP else -1), low), high)})
            return True
        area.connect("button-press-event", press)
        area.connect("motion-notify-event", move)
        area.connect("button-release-event", lambda *_: held.clear() or True)
        area.connect("scroll-event", roll)
        self.drawings.append(area)
        area.connect("destroy", lambda *_: area in self.drawings and self.drawings.remove(area))
        return area

    def presets(self, columns):
        m = self.monitor()
        flow = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, max_children_per_line=columns,
                           min_children_per_line=columns, homogeneous=True, column_spacing=6, row_spacing=6,
                           margin=10)
        for name, values in self.kit.PRESETS.items():
            small = Gtk.DrawingArea(halign=Gtk.Align.CENTER)
            small.set_size_request(128, round(128 * m.height / m.width))

            def draw(w, cr, values=values):
                self.paint(cr, dict(self.now, look="custom", **values), w.get_allocated_width(), w.get_allocated_height())
                return False
            small.connect("draw", draw)
            self.drawings.append(small)
            small.connect("destroy", lambda w: w in self.drawings and self.drawings.remove(w))
            inside = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
            inside.add(small)
            inside.add(Gtk.Label(label=name))
            button = Gtk.Button()
            button.get_style_context().add_class("mm-soft")
            button.add(inside)
            button.connect("clicked", lambda _b, values=values: self.set(**values))
            flow.add(button)
        return flow

    # ---- the cards ---------------------------------------------------------------------------------------
    def parts(self, box, columns):
        """Everything that shapes a custom look."""
        win, row = self.win, self.row
        win.section(box, "Ready-made")
        win.card(box, [self.presets(columns)])
        win.section(box, "Clock")
        win.card(box, [row("Clock size", "time_size"), row("Date size", "date_size"),
                       win.row("Font", self.font()), win.row("Weight", self.weight()), win.row("Text color", self.colour()),
                       row("Clock opacity", "opacity"),
                       row("Clock across", "clock_x", "Or drag it in the picture"), row("Clock height", "clock_y")])
        win.section(box, "Music")
        win.card(box, [win.row("Cover", self.choice("media", [("row", "Beside"), ("column", "Above"), ("none", "Mint's own")])),
                       row("Card size", "media_width"), row("Card darkness", "media_bg", suffix="%"),
                       row("Music across", "media_x", "Or drag it in the picture"), row("Music height", "media_y")])
        win.section(box, "Sign-in")
        win.card(box, [row("Picture size", "avatar", "Your account picture, when there is one"),
                       row("Password field width", "field"),
                       row("Sign-in across", "login_x", "Or drag it in the picture"), row("Sign-in height", "login_y")])

    def when_custom(self, widget):
        def show():
            widget.set_no_show_all(False)
            widget.show_all()
            widget.set_no_show_all(True)
            widget.set_visible(self.now["look"] == "custom")
        self.follow(widget, show)

    def style_row(self):
        return self.win.row("Style", self.choice("look", [("mint", "Mint's own"), ("custom", "MacMint's")]))

    def on_page(self, box):
        """The part of the Lock screen page."""
        self.win.section(box, "Look")
        open_it = Gtk.Button(label="Open the editor…")
        open_it.connect("clicked", lambda *_: self.open_editor())
        holder = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        picture = self.preview(560)
        picture.set_margin_top(12)
        picture.set_margin_bottom(12)
        holder.add(picture)
        self.win.card(box, [self.style_row(), holder,
                            self.win.row("Live preview window", open_it, "The picture large, the settings beside it")])
        more = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=14)
        self.parts(more, 3)
        box.pack_start(more, False, False, 0)
        self.when_custom(more)

    def open_editor(self):
        if self.editor:
            self.editor.present()
            return
        screen = Gdk.Screen.get_default()
        w = self.editor = Gtk.Window(title="Lock screen editor", transient_for=self.win, destroy_with_parent=True)
        w.set_icon_name("macmint")
        w.get_style_context().add_class("mm-win")
        w.set_default_size(min(1280, screen.get_width() - 80), min(780, screen.get_height() - 110))
        w.set_position(Gtk.WindowPosition.CENTER)

        left = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10, margin=18)
        left.pack_start(self.preview(), True, True, 0)
        hint = Gtk.Label(label="Drag the clock, the music or the sign-in · roll the wheel over one to resize it")
        hint.get_style_context().add_class("mm-sub")
        hint.set_line_wrap(True)
        left.pack_start(hint, False, False, 0)
        lock = Gtk.Button(label="Lock now", halign=Gtk.Align.CENTER)
        lock.get_style_context().add_class("mm-primary")

        def lock_now(*_):
            if self.pending:
                GLib.source_remove(self.pending)
                self.write()
            GLib.spawn_command_line_async("cinnamon-screensaver-command --lock")
        lock.connect("clicked", lock_now)
        left.pack_start(lock, False, False, 0)

        right = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=14, margin=16)
        folding, self.win._fold = getattr(self.win, "_fold", False), False    # nothing folded away in here
        self.win.card(right, [self.style_row()])
        more = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=14)
        self.parts(more, 2)
        right.pack_start(more, False, False, 0)
        self.win.section(right, "Background")
        self.win.card(right, [self.win.row("Picture", self.picture(w)), self.row("Darken", "dim", "Mint's own is 70%", "%"),
                              self.row("Soften", "blur", "Blurs a picture, not a video")])
        self.win._fold = folding
        scroll = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER)
        scroll.set_size_request(440, -1)
        scroll.add(right)

        both = Gtk.Box()
        both.pack_start(left, True, True, 0)
        both.pack_start(scroll, False, False, 0)
        w.add(both)
        w.connect("destroy", lambda *_: setattr(self, "editor", None))
        w.show_all()
        self.when_custom(more)
