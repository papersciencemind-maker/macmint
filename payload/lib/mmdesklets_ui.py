"""The Desktop page: put MacMint's desklets on the desktop, by dragging them out or with a button.
Each instance's kind and options are kept in ~/.config/macmint/desklets.json, which the desklet reads and watches."""
import filecmp, hashlib, json, os, shutil, socket, threading, urllib.parse, urllib.request
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk, Gdk, GdkPixbuf, Gio, GLib

import mmalbum, mmglass_ui, mmpick

_addresses = socket.getaddrinfo


def _ipv4_first(*args, **kwargs):
    """Where IPv6 is announced but leads nowhere, each of its addresses waits out the whole time limit first."""
    return sorted(_addresses(*args, **kwargs), key=lambda a: a[0] != socket.AF_INET)


socket.getaddrinfo = _ipv4_first

UUID = "macmint-desklet@macmint"
HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, "..", "desklets", UUID)
PREVIEWS = os.path.join(HERE, "..", "desklets", "previews")
KINDS = [("clock", "Digital clock"), ("analog", "Clock with hands"), ("calendar", "Calendar"), ("system", "System load"),
         ("weather", "Weather"), ("media", "Now playing"), ("photo", "Picture frame"), ("note", "Note")]


def store_path():
    return os.path.join(GLib.get_user_config_dir(), "macmint", "desklets.json")


def read_store():
    try:
        with open(store_path()) as f:
            data = json.load(f)
    except (OSError, ValueError):
        data = {}
    items = data.get("items") if isinstance(data, dict) else None
    return items if isinstance(items, dict) else {}


def write_store(items):
    os.makedirs(os.path.dirname(store_path()), exist_ok=True)
    with open(store_path() + ".new", "w") as f:
        json.dump({"items": items}, f, ensure_ascii=False)
    os.replace(store_path() + ".new", store_path())


def install_desklet():
    """Copy the desklet where Cinnamon looks (a package upgrade cannot do that for each user).
    Cinnamon takes a newer one up at its next start (see outdated). It is not asked to reload: Cinnamon 6.6
    takes the desklets off and fails to put them back ("getModuleByIndex(...) is undefined")."""
    target = os.path.join(GLib.get_user_data_dir(), "cinnamon", "desklets", UUID)
    try:
        os.makedirs(target, exist_ok=True)
        for name in os.listdir(SOURCE):
            old = os.path.join(target, name)
            if not os.path.exists(old) or not filecmp.cmp(os.path.join(SOURCE, name), old, shallow=False):
                shutil.copyfile(os.path.join(SOURCE, name), old)
    except OSError:
        pass


def running_note():
    """Where the desklet writes which code Cinnamon has loaded."""
    return os.path.join(GLib.get_user_runtime_dir(), "macmint-desklet-running")


def outdated():
    """Do the desklets on the desktop still run an older version than the one installed?"""
    if not placed():
        return False
    try:
        newest = hashlib.md5()
        for name in ("desklet.js", "glass.js"):
            with open(os.path.join(SOURCE, name), "rb") as f:
                newest.update(f.read())
        with open(running_note()) as f:
            return f.read().strip() != newest.hexdigest()
    except OSError:
        return True                 # before 1.129.1 the desklet wrote nothing


def restart_cinnamon():
    Gio.bus_get_sync(Gio.BusType.SESSION).call("org.Cinnamon", "/org/Cinnamon", "org.Cinnamon", "RestartCinnamon",
                                               GLib.Variant("(b)", (True,)), None, Gio.DBusCallFlags.NO_AUTO_START, 5000, None)


def cinnamon():
    return Gio.Settings.new("org.cinnamon")


def placed():
    """The instances on the desktop now: ids in the order they were added."""
    return [entry.split(":")[1] for entry in cinnamon().get_strv("enabled-desklets") if entry.startswith(UUID + ":")]


def add_desklet(kind, x=None, y=None):
    install_desklet()
    settings = cinnamon()
    enabled = settings.get_strv("enabled-desklets")
    taken = [int(e.split(":")[1]) for e in enabled if e.count(":") == 3 and e.split(":")[1].isdigit()]
    ident = max([settings.get_int("next-desklet-id")] + [i + 1 for i in taken])
    monitor = Gdk.Display.get_default().get_primary_monitor() or Gdk.Display.get_default().get_monitor(0)
    area, scale = monitor.get_geometry(), monitor.get_scale_factor()
    if x is None:           # a little further down and across each time, so none hides another
        step = len(placed()) % 8
        x, y = (area.x + 90 + 60 * step) * scale, (area.y + 90 + 50 * step) * scale
    x = int(max((area.x + 12) * scale, min(x, (area.x + area.width - 200) * scale)))
    y = int(max((area.y + 50) * scale, min(y, (area.y + area.height - 150) * scale)))
    items = {k: v for k, v in read_store().items() if k in placed()}
    items[str(ident)] = {"type": kind}
    write_store(items)                       # before Cinnamon builds it
    settings.set_int("next-desklet-id", ident + 1)
    settings.set_strv("enabled-desklets", enabled + [f"{UUID}:{ident}:{x}:{y}"])
    Gio.Settings.sync()
    return str(ident)


def remove_desklet(ident):
    settings = cinnamon()
    settings.set_strv("enabled-desklets", [e for e in settings.get_strv("enabled-desklets")
                                          if not e.startswith(f"{UUID}:{ident}:")])
    Gio.Settings.sync()
    write_store({k: v for k, v in read_store().items() if k != ident})


class DeskletsPage:
    def page_desklets(self):
        page = self.page("Desktop")
        parts, buttons, bar = self.tabs(page, [("desklets", "Desklets"), ("bars", "Music bars")])
        self.desktop_tabs = buttons
        self.bars_section(parts["bars"])
        bar.show_all(); bar.set_no_show_all(True)

        def with_dashboard():                # what has the Dashboard draws the bars: Halo, or the island
            on = self.framed() or mmglass_ui.island()
            bar.set_visible(on)
            if not on:
                buttons["desklets"].set_active(True)
        self.resyncs.append(with_dashboard)
        box = parts["desklets"]
        install_desklet()
        restart = Gtk.Button(label="Restart Cinnamon"); restart.get_style_context().add_class("suggested-action")
        restart.connect("clicked", lambda *_: restart_cinnamon())
        due = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self.card(due, [self.row("The desklets were updated", restart,
                                 "They still run the old version · takes a few seconds, your windows stay open")])
        due.show_all(); due.set_no_show_all(True)
        due.set_visible(outdated())
        self.desklet_running = Gio.File.new_for_path(running_note()).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, None)
        self.desklet_running.connect("changed", lambda *_: due.set_visible(outdated()))
        box.pack_start(due, False, False, 0)
        self.section(box, "Drag one onto the desktop, or press Add")
        flow = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, column_spacing=10, row_spacing=10,
                           homogeneous=True, min_children_per_line=2, max_children_per_line=4)
        for kind, title in KINDS:
            flow.add(self.desklet_tile(title, self.desklet_picture(kind), lambda x=None, y=None, k=kind: self.desklet_add(k, x, y)))
        box.pack_start(flow, False, False, 0)
        apps = Gtk.Button(label="Open Apps"); apps.get_style_context().add_class("mm-soft")
        apps.connect("clicked", lambda *_: self.go("apps"))
        self.card(box, [self.row("Media Deck", apps, "What is playing, as a widget on the desktop · an app of its own, switched on under Apps")])

        self.section(box, "On the desktop")
        self.desklet_list = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=box.get_spacing())
        box.pack_start(self.desklet_list, False, False, 0)

        self.section(box, "Moving them")
        settings = self.desklet_settings = cinnamon()

        def switch(key):
            w = Gtk.Switch(active=settings.get_boolean(key))
            w.connect("notify::active", lambda *_: (settings.set_boolean(key, w.get_active()), Gio.Settings.sync()))
            return w
        self.card(box, [self.row("Locked in place", switch("lock-desklets"), "Switch off to drag them about the desktop"),
                        self.row("Line them up", switch("desklet-snap"), "A moved desklet settles on a grid")])
        settings.connect("changed::enabled-desklets", lambda *_: GLib.idle_add(lambda: self.desklet_fill() and False))
        self.desklet_fill()
        return page

    def desklet_picture(self, kind):
        try:
            return GdkPixbuf.Pixbuf.new_from_file_at_scale(os.path.join(PREVIEWS, kind + ".png"), 150, 96, True)
        except GLib.Error:
            return None

    def desklet_tile(self, title, picture, add):
        tile = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin=4)
        grab = Gtk.EventBox(tooltip_text="Drag onto the desktop")
        image = Gtk.Image.new_from_pixbuf(picture) if picture else Gtk.Image.new_from_icon_name("image-missing", Gtk.IconSize.DIALOG)
        image.set_size_request(150, 100)
        grab.add(image)
        grab.drag_source_set(Gdk.ModifierType.BUTTON1_MASK,
                             [Gtk.TargetEntry.new("application/x-macmint-desklet", 0, 0)], Gdk.DragAction.COPY)
        if picture:
            grab.drag_source_set_icon_pixbuf(picture)
        cancelled = []

        def failed(widget, context, result):
            if result == Gtk.DragResult.USER_CANCELLED:
                cancelled.append(True)
            return True             # nothing on the desktop takes the drop: no flying back

        def ended(widget, context):
            if cancelled:
                cancelled.clear()
                return
            _screen, x, y = widget.get_display().get_default_seat().get_pointer().get_position()
            win = self.get_window()
            frame = win.get_frame_extents() if win else None
            if frame and frame.x <= x <= frame.x + frame.width and frame.y <= y <= frame.y + frame.height:
                return              # let go over this window: not meant
            scale = self.get_scale_factor()
            add((x - 60) * scale, (y - 30) * scale)
        grab.connect("drag-failed", failed)
        grab.connect("drag-end", ended)
        grab.connect("realize", lambda w: w.get_window().set_cursor(Gdk.Cursor.new_from_name(w.get_display(), "grab")))
        tile.pack_start(grab, False, False, 0)
        tile.pack_start(Gtk.Label(label=title), False, False, 0)
        button = Gtk.Button(label="Add", halign=Gtk.Align.CENTER)
        button.get_style_context().add_class("mm-soft")
        button.connect("clicked", lambda *_: add())
        tile.pack_start(button, False, False, 0)
        return tile

    def desklet_add(self, kind, x=None, y=None):
        add_desklet(kind, x, y)
        self.desklet_fill()

    def desklet_set(self, ident, rebuild=False, **change):
        items = read_store()
        items[ident] = {**items.get(ident, {"type": "clock"}), **change}
        write_store(items)
        if rebuild:
            GLib.idle_add(lambda: self.desklet_fill() and False)

    def desklet_share(self, mist):
        """One desklet's Liquid Glass for all of them that have it."""
        items = read_store()
        for item in items.values():
            if item.get("look") == "mist":
                item["mist"] = dict(mist)
        write_store(items)
        GLib.idle_add(lambda: self.desklet_fill() and False)

    def desklet_fill(self):
        holder = self.desklet_list
        for child in holder.get_children():
            holder.remove(child)
        items, names = read_store(), dict(KINDS)
        idents = placed()
        if not idents:
            empty = Gtk.Label(label="None yet.", xalign=0)
            empty.get_style_context().add_class("dim-label")
            holder.pack_start(empty, False, False, 0)
        for ident in idents:
            item = items.get(ident, {"type": "clock"})
            kind = item.get("type") if item.get("type") in names else "clock"
            self.desklet_card(holder, ident, kind, names[kind], item)
        holder.show_all()

    def desklet_choice(self, ident, key, options, now):
        combo = Gtk.ComboBoxText()
        for value, label in options:
            combo.append(value, label)
        combo.set_active_id(now)
        combo.connect("changed", lambda c: self.desklet_set(ident, **{key: c.get_active_id()}))
        return combo

    def desklet_card(self, holder, ident, kind, title, item):
        remove = Gtk.Button.new_from_icon_name("user-trash-symbolic", Gtk.IconSize.BUTTON)
        remove.get_style_context().add_class("mm-soft")
        remove.set_tooltip_text("Remove from the desktop")
        remove.connect("clicked", lambda *_: (remove_desklet(ident), self.desklet_fill()))
        controls = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
        if kind != "photo":
            look = self.desklet_choice(ident, "look", [("card", "Solid"), ("glass", "Frosted"), ("liquid", "Glass"), ("mist", "Liquid Glass"), ("clear", "Clear")],
                                       item.get("look", "card"))
            look.connect("changed", lambda *_: GLib.idle_add(lambda: self.desklet_fill() and False))
            controls.pack_start(look, False, False, 0)
        controls.pack_start(remove, False, False, 0)

        def slider(key, low, high, now, keep):
            w = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, low, high, 1)
            w.set_value(now); w.set_size_request(180, -1); w.set_value_pos(Gtk.PositionType.RIGHT)
            w.connect("format-value", lambda sc, v: f"{int(v)} %")
            w.connect("value-changed", lambda sc: self.desklet_set(ident, **{key: keep(int(sc.get_value()))}))
            return w
        scale = item.get("scale") or {"s": 0.8, "l": 1.35}.get(item.get("size"), 1)
        rows = [self.row(title, controls),
                self.row("Size", slider("scale", 50, 250, round(scale * 100), lambda v: v / 100),
                         "Or drag its right or bottom edge on the desktop")]
        if kind != "photo" and item.get("look") in ("glass", "liquid"):
            usual = 58 if item["look"] == "glass" else 0             # TINTS in desklet.js
            rows.append(self.row("Tint", slider("tint", 0, 100, item.get("tint", usual), lambda v: v),
                                 "How solid the background is"))
        more = []
        if kind != "photo" and item.get("look") == "mist":
            first, more = mmglass_ui.mist_rows(self, item.get("mist"), lambda v: self.desklet_set(ident, mist=v),
                                               ("Use on every desklet", lambda v: self.desklet_share(v)))
            rows += first
        if kind == "clock":
            rows.append(self.row("Hours", self.desklet_choice(ident, "hours", [("24", "24-hour"), ("12", "12-hour")],
                                                             item.get("hours", "24"))))
        elif kind == "analog":
            seconds = Gtk.Switch(active=item.get("seconds") is True)
            seconds.connect("notify::active", lambda w, _p: self.desklet_set(ident, seconds=w.get_active()))
            rows.append(self.row("Second hand", seconds, "Redraws every second"))
        elif kind == "weather":
            place = item.get("place") or {}
            rows.append(self.row("Place", self.place_search(ident, place.get("name", "")),
                                 "Start typing: what you type is sent to open-meteo.com to find the place"))
        elif kind == "photo":
            source = item.get("source") or ""
            online = item.get("from") == "album" or source.startswith("https://")
            single = not online and (item.get("from") == "file" or os.path.isfile(source))
            where = Gtk.ComboBoxText()
            where.append("folder", "A folder on this computer"); where.append("file", "One picture or video"); where.append("album", "A shared online album")
            where.set_active_id("album" if online else "file" if single else "folder")

            def ask(key, start):
                found = mmpick.choose(self, "Choose a picture or a video", "Choose", only=("Pictures and videos", ["image/*", "video/*"]),
                                      start=start, words=self.said)
                if found:
                    self.desklet_set(ident, True, **{"pick": "", key: found[0]})

            def moved(combo):
                kind = combo.get_active_id()
                # what is on the desktop stays there until one is chosen
                keep = "" if online or kind == "album" else os.path.dirname(source) if kind == "folder" else source
                self.desklet_set(ident, True, **{"from": kind, "source": keep, "pick": ""})
            where.connect("changed", moved)
            rows.append(self.row("Pictures from", where))
            if online:
                rows.append(self.row("Link to the album", mmalbum.entry(source, lambda link: self.desklet_set(ident, source=link, pick="")),
                                     "Google Photos: Share, then copy the link"))
            elif single:
                name = os.path.basename(source) if os.path.isfile(source) else ""
                one = Gtk.Button(label=name if len(name) <= 34 else name[:20] + "…" + name[-13:], valign=Gtk.Align.CENTER)
                if not name:
                    one.set_label("Choose…")
                one.connect("clicked", lambda *_: ask("source", os.path.dirname(source) if name else source))
                rows.append(self.row("The picture or video", one, "A video plays over and over, without sound · it rests while windows cover it"))
            else:
                folder = source or GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) or ""
                choose = mmpick.FolderButton("Folder of pictures", folder, lambda path: self.desklet_set(ident, source=path, pick=""), self.said)
                rows.append(self.row("Folder of pictures", choose))
                videos = Gtk.Switch(active=item.get("videos") is not False, valign=Gtk.Align.CENTER)
                videos.connect("notify::active", lambda w, _p: self.desklet_set(ident, videos=w.get_active()))
                rows.append(self.row("Videos too", videos, "Without sound · a video rests while windows cover it"))
            if not single:
                auto = Gtk.Switch(active=item.get("auto") is not False, valign=Gtk.Align.CENTER)
                # which one stays is for the desklet to say: the one it shows then
                auto.connect("notify::active", lambda w, _p: self.desklet_set(ident, True, auto=w.get_active(), pick=""))
                rows.append(self.row("Change by itself", auto, "Off: one picture stays, and a video plays over and over"))
                if item.get("auto") is not False:
                    rows.append(self.row("Another picture every", self.desklet_choice(
                        ident, "minutes", [("1", "1 minute"), ("10", "10 minutes"), ("60", "1 hour")], str(item.get("minutes", 10))),
                        "A video is shown to its end · a click shows another one at once"))
                elif not online:
                    one = Gtk.Button(label="Choose…", valign=Gtk.Align.CENTER)
                    one.connect("clicked", lambda *_: ask("pick", os.path.dirname(read_store().get(ident, {}).get("pick") or "") or folder))
                    rows.append(self.row("The one that stays", one, "Or click the picture on the desktop until the right one shows"))
            framed = item.get("framed", item.get("border", 0) > 0)
            frame = Gtk.Switch(active=bool(framed), valign=Gtk.Align.CENTER)
            frame.connect("notify::active", lambda w, _p: (
                self.desklet_set(ident, framed=w.get_active(), border=item.get("border") or 12),
                GLib.idle_add(lambda: self.desklet_fill() and False)))
            rows.append(self.row("Frame round the picture", frame))
            if framed:
                border = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 2, 40, 1)
                border.set_value(item.get("border") or 12); border.set_size_request(180, -1); border.set_value_pos(Gtk.PositionType.RIGHT)
                border.connect("format-value", lambda sc, v: f"{int(v)} px")
                border.connect("value-changed", lambda sc: self.desklet_set(ident, border=int(sc.get_value())))
                rows.append(self.row("Width of the frame", border))
                own = item.get("border_color") or ""
                inks = Gtk.ComboBoxText()
                inks.append("auto", "Auto"); inks.append("own", "My own"); inks.append("glass", "Liquid Glass")
                inks.set_active_id("glass" if item.get("border_glass") else "own" if own else "auto")
                start = Gdk.RGBA(); start.parse(own or "#ffffff")
                picker = Gtk.ColorButton(rgba=start, sensitive=inks.get_active_id() == "own")

                def painted(*_):
                    mine = inks.get_active_id() == "own"
                    picker.set_sensitive(mine)
                    c = picker.get_rgba()
                    self.desklet_set(ident, border_glass=inks.get_active_id() == "glass", border_color="#%02x%02x%02x" % tuple(round(v * 255) for v in (c.red, c.green, c.blue)) if mine else "")
                inks.connect("changed", painted)
                picker.connect("color-set", painted)
                colour = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
                colour.pack_start(inks, False, False, 0); colour.pack_start(picker, False, False, 0)
                rows.append(self.row("Frame color", colour, "Auto is light or dark, as the theme is · Liquid Glass has the look of the Liquid Glass page"))
            rounded = Gtk.Switch(active=item.get("round") is not False)
            rounded.connect("notify::active", lambda w, _p: (
                self.desklet_set(ident, round=w.get_active()), GLib.idle_add(lambda: self.desklet_fill() and False)))
            rows.append(self.row("Rounded corners", rounded))
            if item.get("round") is not False:
                try:
                    with open(os.path.expanduser("~/.config/macmint/config.json")) as f:
                        usual = max(0, min(40, int(json.load(f).get("corner_radius", 20))))
                except (OSError, ValueError, TypeError, AttributeError):
                    usual = 20
                level = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 40, 1)
                level.set_value(usual if item.get("corner") is None else item["corner"])
                level.set_size_request(180, -1); level.set_value_pos(Gtk.PositionType.RIGHT)
                level.connect("format-value", lambda sc, v: f"{int(v)} px")
                # at MacMint's own value nothing is stored, so the frame goes on following MacMint
                level.connect("value-changed", lambda sc: self.desklet_set(
                    ident, corner=None if int(sc.get_value()) == usual else int(sc.get_value())))
                rows.append(self.row("Corner size", level, "The same as MacMint until you change it"))
        elif kind == "note":
            rows.append(self.row("Text", self.note_text(ident, item.get("text", "")),
                                 "Or click the note on the desktop and write there"))
        self.card(holder, rows, advanced=more)

    def note_text(self, ident, now):
        """The words of a note, on several lines; what is written on the desktop meanwhile comes in here too."""
        view = Gtk.TextView(wrap_mode=Gtk.WrapMode.WORD_CHAR, left_margin=8, right_margin=8, top_margin=6, bottom_margin=6, accepts_tab=False)
        words = view.get_buffer()
        words.set_text(now)
        read = lambda: words.get_text(words.get_start_iter(), words.get_end_iter(), True)
        coming = []

        def changed(_words):
            if not coming:
                self.desklet_set(ident, text=read())

        def outside(_m, _f, _g, event):
            if event not in (Gio.FileMonitorEvent.CHANGES_DONE_HINT, Gio.FileMonitorEvent.RENAMED, Gio.FileMonitorEvent.MOVED_IN):
                return
            text = read_store().get(ident, {}).get("text", "")
            if text != read() and not (view.has_focus() and self.is_active()):
                coming.append(True); words.set_text(text); coming.clear()
        words.connect("changed", changed)
        watch = Gio.File.new_for_path(store_path()).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, None)
        watch.connect("changed", outside)
        view.connect("destroy", lambda *_: watch.cancel())
        frame = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, shadow_type=Gtk.ShadowType.IN, width_request=300, height_request=76)
        frame.add(view)
        return frame

    # ---- where the weather is for
    def place_search(self, ident, now):
        """An entry that lists matching places under itself while the name is typed."""
        entry = Gtk.SearchEntry(placeholder_text="Name of a town or city", width_chars=28)
        entry.set_text(now)
        pop = Gtk.Popover.new(entry)
        pop.set_modal(False)                # or the list would take the keyboard from the entry
        pop.set_position(Gtk.PositionType.BOTTOM)
        column = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, margin=8)
        pop.add(column)
        state = {"wait": 0, "asked": 0, "places": []}
        language = (GLib.get_language_names()[0] or "en")[:2]

        def choose(place):
            pop.popdown()
            self.desklet_set(ident, rebuild=True, place={"name": place["name"], "lat": place["latitude"], "lon": place["longitude"]})

        def show(number, found):
            if number != state["asked"] or not entry.get_mapped():
                return False                # an answer to letters since typed over
            state["places"] = found or []
            for child in column.get_children():
                column.remove(child)
            if not found:
                column.add(Gtk.Label(label="Could not reach the weather service." if found is None else "No such place."))
            for place in found or []:
                words = ", ".join(dict.fromkeys(p for p in (place.get("name"), place.get("admin1"), place.get("country")) if p))
                b = Gtk.Button(relief=Gtk.ReliefStyle.NONE)
                b.add(Gtk.Label(label=words, xalign=0))
                b.connect("clicked", lambda _b, p=place: choose(p))
                column.add(b)
            column.show_all()
            pop.popup()
            return False

        def ask():
            state["wait"] = 0
            name = entry.get_text().strip()
            state["asked"] += 1
            number = state["asked"]
            if len(name) < 2:
                pop.popdown()
                return False

            def work():
                url = "https://geocoding-api.open-meteo.com/v1/search?" + urllib.parse.urlencode(
                    {"name": name, "count": 8, "language": language, "format": "json"})
                try:
                    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "MacMint"}), timeout=10) as r:
                        found = json.load(r).get("results") or []
                except (OSError, ValueError):
                    found = None
                GLib.idle_add(show, number, found)
            threading.Thread(target=work, daemon=True).start()
            return False

        def typed(*_):
            if state["wait"]:
                GLib.source_remove(state["wait"])
            state["wait"] = GLib.timeout_add(300, ask)      # once the fingers pause, not at every letter

        def key(_w, event):
            if event.keyval == Gdk.KEY_Escape:
                pop.popdown()
                return True
            return False
        entry.connect("changed", typed)
        entry.connect("activate", lambda *_: state["places"] and choose(state["places"][0]))     # Enter takes the first
        entry.connect("key-press-event", key)
        # a click elsewhere puts the list away; not at once, or a click on the list itself would miss
        def away():
            top = entry.get_toplevel()      # the window: the popover's own "toplevel" may be the popover
            focus = top.get_focus() if isinstance(top, Gtk.Window) else None
            if focus is None or (focus is not entry and not focus.is_ancestor(pop)):
                pop.popdown()
            return False
        entry.connect("focus-out-event", lambda *_: GLib.timeout_add(250, away) and False)
        return entry
