"""A quick look at a file, folder, link or piece of text, without opening any program.

build(note, path=…, uri=…, text=…) -> (title, widget, big)
The widget fills whatever room it is given. note(text) writes the line of details under it (also later, when something
that takes a while is ready). big says whether it deserves a large window.
"""
import io, math, os, shutil, subprocess, tarfile, tempfile, threading, time, zipfile
import cairo
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import Gtk, Gdk, GdkPixbuf, Gio, GLib, Pango

TEXT_LIMIT = 300_000
LIST_LIMIT = 3000
PAGE_LIMIT = 20
BIG_IMAGE = 120_000_000
IMAGE_EDGE = 2600

OFFICE = {".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".odg", ".rtf", ".pps", ".ppsx"}
FONTS = {".ttf", ".otf", ".ttc"}
SEVEN = {".7z", ".iso", ".cab", ".arj", ".lzh", ".wim", ".dmg", ".rpm", ".msi", ".apk", ".jar"}


def size_text(n):
    for unit in ("B", "kB", "MB", "GB"):
        if n < 1000 or unit == "GB":
            return f"{n:.0f} {unit}" if unit in ("B", "kB") else f"{n:.1f} {unit}"
        n /= 1000


def plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


# ---------------------------------------------------------------- widgets

class Player(Gtk.Box):
    """Video or sound, with a play button and a position bar. Nothing plays until asked."""

    def __init__(self, path, video):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        gi.require_version("Gst", "1.0")
        from gi.repository import Gst
        self.Gst = Gst
        Gst.init(None)
        self.play = Gst.ElementFactory.make("playbin")
        self.play.set_property("uri", Gio.File.new_for_path(path).get_uri())
        if video:
            sink = Gst.ElementFactory.make("gtksink")
            self.play.set_property("video-sink", sink)
            screen = sink.props.widget
            screen.set_size_request(160, 90)
        else:
            self.play.set_property("video-sink", Gst.ElementFactory.make("fakesink"))
            screen = icon("audio/mpeg")
        self.pack_start(screen, True, True, 0)
        bar = Gtk.Box(spacing=8)
        self.button = Gtk.Button.new_from_icon_name("media-playback-start-symbolic", Gtk.IconSize.BUTTON)
        self.button.connect("clicked", lambda _b: self.toggle())
        self.scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 1000, 1)
        self.scale.set_draw_value(False)
        self.scale.connect("change-value", self.seek)
        self.clock = Gtk.Label(label="0:00")
        bar.pack_start(self.button, False, False, 0); bar.pack_start(self.scale, True, True, 0); bar.pack_start(self.clock, False, False, 0)
        self.pack_start(bar, False, False, 0)
        hint = Gtk.Label(label="Press P to play/pause")
        hint.get_style_context().add_class("dim-label")
        self.pack_start(hint, False, False, 0)
        self.button.set_can_focus(False)         # Space keeps closing the window
        self.window = self.handler = None
        self.connect("map", self.listen)
        self.playing = False
        self.timer = GLib.timeout_add(250, self.tick)
        self.connect("destroy", self.stop)
        # only once it is in a window: started before that, the video sink opens a window of its own
        self.connect("map", lambda *_: self.playing or self.play.set_state(Gst.State.PAUSED))   # shows the first frame

    def listen(self, *_):
        if not self.window:
            self.window = self.get_toplevel()
            self.handler = self.window.connect("key-press-event", self.key)

    def key(self, _w, ev):
        if ev.keyval not in (Gdk.KEY_p, Gdk.KEY_P) or ev.state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.MOD1_MASK):
            return False
        self.toggle()
        return True

    def toggle(self):
        self.playing = not self.playing
        self.play.set_state(self.Gst.State.PLAYING if self.playing else self.Gst.State.PAUSED)
        name = "media-playback-pause-symbolic" if self.playing else "media-playback-start-symbolic"
        self.button.set_image(Gtk.Image.new_from_icon_name(name, Gtk.IconSize.BUTTON))

    def seek(self, _s, _t, value):
        ok, length = self.play.query_duration(self.Gst.Format.TIME)
        if ok:
            self.play.seek_simple(self.Gst.Format.TIME, self.Gst.SeekFlags.FLUSH | self.Gst.SeekFlags.KEY_UNIT,
                                  int(length * min(max(value, 0), 1000) / 1000))
        return False

    def tick(self):
        ok, pos = self.play.query_position(self.Gst.Format.TIME)
        ok2, length = self.play.query_duration(self.Gst.Format.TIME)
        if ok and ok2 and length > 0:
            self.scale.set_value(pos * 1000 / length)
            s, t = pos // self.Gst.SECOND, length // self.Gst.SECOND
            self.clock.set_text(f"{s // 60}:{s % 60:02d} / {t // 60}:{t % 60:02d}")
            if self.playing and pos >= length:
                self.toggle()
                self.play.seek_simple(self.Gst.Format.TIME, self.Gst.SeekFlags.FLUSH, 0)
        return True

    def stop(self, *_):
        if self.window and self.handler:
            self.window.disconnect(self.handler)
        self.window = self.handler = None
        if self.timer:
            GLib.source_remove(self.timer); self.timer = 0
        self.play.set_state(self.Gst.State.NULL)


def scrolled(child):
    s = Gtk.ScrolledWindow()
    s.set_min_content_width(120); s.set_min_content_height(90)
    s.add(child)
    return s


# ---------------------------------------------------------------- zoom

LEVELS = (0.5, 0.67, 0.8, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0)


class Zoom(Gtk.Box):
    """- 100% + : the buttons, Ctrl + wheel over what is shown, and Ctrl with + - 0."""

    def __init__(self, apply, canvas=None):
        super().__init__()
        self.canvas = canvas
        self.get_style_context().add_class("linked")
        self.apply, self.at, self.turned = apply, LEVELS.index(1.0), 0.0
        self.label = Gtk.Label(label="100%", width_chars=5)
        for child, tip, step in ((Gtk.Image.new_from_icon_name("zoom-out-symbolic", Gtk.IconSize.MENU), "Zoom out", -1),
                                 (self.label, "Actual size", 0),
                                 (Gtk.Image.new_from_icon_name("zoom-in-symbolic", Gtk.IconSize.MENU), "Zoom in", 1)):
            b = Gtk.Button(); b.add(child); b.set_can_focus(False); b.set_tooltip_text(tip)   # Space still closes
            b.connect("clicked", lambda _b, step=step: self.step(step))
            self.pack_start(b, False, False, 0)
        self.window = self.handler = None
        self.connect("map", self.listen)
        self.connect("destroy", self.forget)
        if canvas:
            canvas.on_level = lambda z: self.label.set_text(f"{round(z * 100)}%")

    @property
    def level(self):
        return LEVELS[self.at]

    def step(self, by):
        if self.canvas:
            return self.canvas.step(by)
        at = LEVELS.index(1.0) if by == 0 else min(max(self.at + by, 0), len(LEVELS) - 1)
        if at != self.at:
            self.at = at
            self.label.set_text(f"{round(self.level * 100)}%")
            self.apply(self.level)

    def watch(self, widget):
        widget.add_events(Gdk.EventMask.SCROLL_MASK | Gdk.EventMask.SMOOTH_SCROLL_MASK)
        widget.connect("scroll-event", self.wheel)

    def wheel(self, _w, ev):
        if not ev.state & Gdk.ModifierType.CONTROL_MASK:
            return False
        if ev.direction == Gdk.ScrollDirection.SMOOTH:
            self.turned += ev.get_scroll_deltas()[2]
            if abs(self.turned) >= 1:
                self.step(-1 if self.turned > 0 else 1); self.turned = 0.0
        elif ev.direction in (Gdk.ScrollDirection.UP, Gdk.ScrollDirection.DOWN):
            self.step(1 if ev.direction == Gdk.ScrollDirection.UP else -1)
        return True

    def key(self, _w, ev):
        if not ev.state & Gdk.ModifierType.CONTROL_MASK:
            return False
        by = {Gdk.KEY_plus: 1, Gdk.KEY_equal: 1, Gdk.KEY_KP_Add: 1, Gdk.KEY_minus: -1, Gdk.KEY_KP_Subtract: -1,
              Gdk.KEY_0: 0, Gdk.KEY_KP_0: 0}.get(ev.keyval)
        if by is None:
            return False
        self.step(by)
        return True

    def listen(self, *_):
        if not self.window:
            self.window = self.get_toplevel()
            self.handler = self.window.connect("key-press-event", self.key)

    def forget(self, *_):
        if self.window and self.handler:
            self.window.disconnect(self.handler)
        self.window = self.handler = None


def zoomed(widget):
    """A content widget with its zoom buttons above it. widget.mm_zoom(level) resizes and widget.mm_watch gets the wheel;
    a canvas (widget.mm_canvas) does both itself."""
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
    canvas = getattr(widget, "mm_canvas", None)
    zoom = Zoom(None if canvas else widget.mm_zoom, canvas)
    zoom.set_halign(Gtk.Align.END)
    if not canvas:
        zoom.watch(widget.mm_watch)
    box.pack_start(zoom, False, False, 0)
    box.pack_start(widget, True, True, 0)
    return box


class Canvas(Gtk.DrawingArea):
    """A picture, or the pages of a document one under the other. At 100% a picture fits the window (small ones grow at
    most four times) and pages are as wide as it. Zooming glides and keeps the spot under the pointer where it is.

    Everything is laid out once at 100% (self.boxes) and drawn scaled by self.z; the adjustments hold how far it is moved.
    Only what can be seen is drawn, from a copy of each picture made once, near the size it is shown at."""
    GAP = 10

    def __init__(self, pixbufs, paged):
        super().__init__()
        self.pages, self.paged = pixbufs, paged
        self.z = self.target = 1.0
        self.view = (1, 1)
        self.boxes, self.size = [], (1, 1)
        self.copies = {}                    # page -> (how many times halved, surface)
        self.ticking = 0
        self.anchor = (0, 0)
        self.turning = None                 # where a drag started
        self.on_level = lambda z: None
        self.hadj, self.vadj = Gtk.Adjustment(), Gtk.Adjustment()
        for adj in (self.hadj, self.vadj):
            adj.connect("value-changed", lambda *_: self.queue_draw())
        self.set_size_request(120, 90)
        self.add_events(Gdk.EventMask.SCROLL_MASK | Gdk.EventMask.SMOOTH_SCROLL_MASK | Gdk.EventMask.BUTTON_PRESS_MASK
                        | Gdk.EventMask.BUTTON_RELEASE_MASK | Gdk.EventMask.BUTTON1_MOTION_MASK)
        self.connect("size-allocate", self.resized)
        self.connect("draw", self.paint)
        self.connect("scroll-event", self.wheel)
        self.connect("button-press-event", self.press)
        self.connect("motion-notify-event", self.drag)
        self.connect("button-release-event", lambda *_: setattr(self, "turning", None))

    # ---- where things are
    def layout(self):
        width, height = self.view
        if self.paged:
            y, self.boxes = 0.0, []
            for p in self.pages:
                h = p.get_height() * width / p.get_width()
                self.boxes.append((0.0, y, width, h)); y += h + self.GAP
            self.size = (width, max(y - self.GAP, 1))
        else:
            p = self.pages[0]
            k = min(width / p.get_width(), height / p.get_height(), 4.0)
            self.size = (p.get_width() * k, p.get_height() * k)
            self.boxes = [(0.0, 0.0, *self.size)]

    def pad(self, z):
        """Room left around the content when it is smaller than the window."""
        return (max((self.view[0] - self.size[0] * z) / 2, 0.0),
                0.0 if self.paged else max((self.view[1] - self.size[1] * z) / 2, 0.0))

    def spot(self, x, y):
        """The point of the content (at 100%) that is at x, y of the window."""
        px, py = self.pad(self.z)
        return (x - px + self.hadj.get_value()) / self.z, (y - py + self.vadj.get_value()) / self.z

    def put(self, spot, x, y):
        """Move so that this point of the content is at x, y of the window, as far as the edges allow."""
        for adj, at, where, size, room, pad in zip((self.hadj, self.vadj), spot, (x, y), self.size, self.view, self.pad(self.z)):
            upper = max(size * self.z, room)
            value = min(max(at * self.z + pad - where, 0.0), upper - room)
            adj.configure(value, 0.0, upper, 40.0, room * 0.9, room)
        self.queue_draw()

    def resized(self, _w, a):
        view = (max(a.width, 1), max(a.height, 1))
        if view == self.view and self.boxes:
            return
        middle = self.spot(self.view[0] / 2, self.view[1] / 2 if self.boxes else 0)
        old = self.size
        self.view = view
        self.layout()
        if old == (1, 1):
            self.put((0, 0), 0, 0)
        else:
            self.put((middle[0] * self.size[0] / old[0], middle[1] * self.size[1] / old[1]), view[0] / 2, view[1] / 2)

    # ---- zoom
    def set_zoom(self, z):
        x, y = self.anchor
        spot = self.spot(x, y)
        self.z = z
        self.put(spot, x, y)

    def zoom_to(self, z, x=None, y=None):
        z = min(max(z, LEVELS[0]), LEVELS[-1])
        self.anchor = (self.view[0] / 2 if x is None else x, self.view[1] / 2 if y is None else y)
        self.target = z
        self.on_level(z)
        if not self.get_realized():
            self.set_zoom(z)
        elif not self.ticking:
            self.ticking, self.then = self.add_tick_callback(self.glide), None

    def glide(self, _w, clock):
        now = clock.get_frame_time()
        passed = 0.016 if self.then is None else min((now - self.then) / 1e6, 0.05)
        self.then = now
        left = math.log(self.target / self.z) * math.exp(-passed / 0.045)
        if abs(left) < 0.004:
            self.ticking = 0
            self.set_zoom(self.target)
            return False
        self.set_zoom(self.target / math.exp(left))
        return True

    def step(self, by):
        """The next of the usual sizes, for the buttons and keys."""
        if by > 0:
            self.zoom_to(next((l for l in LEVELS if l > self.target * 1.01), LEVELS[-1]))
        elif by < 0:
            self.zoom_to(next((l for l in reversed(LEVELS) if l < self.target * 0.99), LEVELS[0]))
        else:
            self.zoom_to(1.0)

    # ---- mouse
    def wheel(self, _w, ev):
        smooth = ev.direction == Gdk.ScrollDirection.SMOOTH
        if smooth:
            _ok, dx, dy = ev.get_scroll_deltas()
        else:
            dx = {Gdk.ScrollDirection.LEFT: -1, Gdk.ScrollDirection.RIGHT: 1}.get(ev.direction, 0)
            dy = {Gdk.ScrollDirection.UP: -1, Gdk.ScrollDirection.DOWN: 1}.get(ev.direction, 0)
        if ev.state & Gdk.ModifierType.CONTROL_MASK:
            if dy:
                z = self.target * 1.2 ** -dy
                if (self.target - 1) * (z - 1) < 0 or abs(z - 1) < 0.02:
                    z = 1.0                 # stops at actual size on the way through
                self.zoom_to(z, ev.x, ev.y)
        else:
            if ev.state & Gdk.ModifierType.SHIFT_MASK and not dx:
                dx, dy = dy, 0
            self.hadj.set_value(self.hadj.get_value() + dx * 60)
            self.vadj.set_value(self.vadj.get_value() + dy * 60)
        return True

    def press(self, _w, ev):
        if ev.button == 1:
            self.turning = (ev.x, ev.y, self.hadj.get_value(), self.vadj.get_value())
        return False

    def drag(self, _w, ev):
        if self.turning:
            x, y, h, v = self.turning
            self.hadj.set_value(h - (ev.x - x))
            self.vadj.set_value(v - (ev.y - y))
        return False

    # ---- drawing
    def copy(self, i, width):
        """The picture as a surface, halved while that still leaves more pixels than will be shown."""
        pix, halved = self.pages[i], 0
        while halved < 4 and pix.get_width() >> (halved + 1) >= width:
            halved += 1
        if i not in self.copies or self.copies[i][0] != halved:
            small = pix if not halved else pix.scale_simple(max(pix.get_width() >> halved, 1),
                                                            max(pix.get_height() >> halved, 1), GdkPixbuf.InterpType.BILINEAR)
            surface = Gdk.cairo_surface_create_from_pixbuf(small, 1, None)
            self.copies[i] = (halved, surface)
        return self.copies[i][1]

    def paint(self, _w, cr):
        if not self.boxes:
            return False
        width, height = self.view
        px, py = self.pad(self.z)
        left, top = px - self.hadj.get_value(), py - self.vadj.get_value()
        seen = []
        for i, (x, y, w, h) in enumerate(self.boxes):
            x, y, w, h = left + x * self.z, top + y * self.z, w * self.z, h * self.z
            if y + h < 0 or y > height or x + w < 0 or x > width:
                continue
            seen.append(i)
            surface = self.copy(i, w * self.get_scale_factor())
            cr.save()
            cr.translate(x, y)
            cr.scale(w / surface.get_width(), h / surface.get_height())
            cr.set_source_surface(surface, 0, 0)
            cr.get_source().set_filter(cairo.FILTER_BILINEAR)
            cr.paint()
            cr.restore()
        for i in list(self.copies):         # a long document is not all kept in memory
            if seen and not seen[0] - 2 <= i <= seen[-1] + 2:
                del self.copies[i]
        return False


def canvas_view(pixbufs, paged):
    area = Canvas(pixbufs, paged)
    over = Gtk.Overlay()
    over.add(area)
    for adj, way, h, v in ((area.vadj, Gtk.Orientation.VERTICAL, Gtk.Align.END, Gtk.Align.FILL),
                           (area.hadj, Gtk.Orientation.HORIZONTAL, Gtk.Align.FILL, Gtk.Align.END)):
        bar = Gtk.Scrollbar(orientation=way, adjustment=adj, halign=h, valign=v, no_show_all=True, can_focus=False)
        bar.get_style_context().add_class("overlay-indicator")
        adj.connect("changed", lambda a, bar=bar: bar.set_visible(a.get_upper() > a.get_page_size() + 0.5))
        over.add_overlay(bar)
    over.mm_canvas = area
    return over


def picture_view(pixbuf):
    return canvas_view([pixbuf], False)


def pages_view(pixbufs):
    return canvas_view(pixbufs, True)


def letters(widget):
    """A function that sizes the letters of this one widget."""
    css = Gtk.CssProvider()
    widget.get_style_context().add_provider(css, Gtk.STYLE_PROVIDER_PRIORITY_USER)
    base = []

    def size(level):
        if not base:
            desc = widget.get_pango_context().get_font_description()
            px = desc.get_size() / Pango.SCALE
            base.append(px if desc.get_size_is_absolute() else px * 4 / 3)
        css.load_from_data(f"* {{ font-size: {base[0] * level:.1f}px; }}".encode())
    return size


def icon(ctype):
    img = Gtk.Image.new_from_gicon(Gio.content_type_get_icon(ctype), Gtk.IconSize.DIALOG)
    img.set_pixel_size(128)
    return img


def table(rows):
    """Names and sizes, as in a list view."""
    store = Gtk.ListStore(str, str)
    for name, size in rows[:LIST_LIMIT]:
        store.append([name, "" if size is None else size_text(size)])
    if len(rows) > LIST_LIMIT:
        store.append(["…", ""])
    view = Gtk.TreeView(model=store, headers_visible=False, enable_search=False)
    name = Gtk.CellRendererText(ellipsize=Pango.EllipsizeMode.MIDDLE, ypad=3)
    col = Gtk.TreeViewColumn("", name, text=0); col.set_expand(True)
    view.append_column(col)
    view.append_column(Gtk.TreeViewColumn("", Gtk.CellRendererText(xalign=1, xpad=8), text=1))
    view.get_selection().set_mode(Gtk.SelectionMode.NONE)
    s = scrolled(view)
    size = letters(view)

    def zoom(level):
        size(level)
        view.columns_autosize()
    s.mm_zoom, s.mm_watch = zoom, view
    return s


# ---------------------------------------------------------------- what is inside: a list, or pictures

THUMB = 112
THUMB_FILE = 25_000_000       # larger pictures keep their plain icon
THUMB_ZIP, THUMB_TOOL = 300, 60     # how many get a picture; 7z and unrar start once per file
PICTURES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".tif", ".tiff", ".avif", ".heic", ".ico")
VIEW_FILE = os.path.join(os.environ.get("XDG_CONFIG_HOME", os.path.expanduser("~/.config")), "macmint", "preview-view")


def saved_view():
    try:
        with open(VIEW_FILE) as f:
            return "icons" if f.read().strip() == "icons" else "list"
    except OSError:
        return "list"


def save_view(view):
    try:
        os.makedirs(os.path.dirname(VIEW_FILE), exist_ok=True)
        with open(VIEW_FILE, "w") as f:
            f.write(view)
    except OSError:
        pass


def small(data):
    """A thumbnail from the bytes of a picture, or None."""
    try:
        loader = GdkPixbuf.PixbufLoader()

        def fit(l, w, h):
            k = min(THUMB * 2 / w, THUMB * 2 / h, 1.0)
            l.set_size(max(int(w * k), 1), max(int(h * k), 1))
        loader.connect("size-prepared", fit)
        loader.write(data); loader.close()
        pix = loader.get_pixbuf()
        return pix.apply_embedded_orientation() if pix else None
    except GLib.Error:
        return None


def folder_thumbs(folder, wanted):
    """(row, picture) for the pictures, videos and PDFs of a folder."""
    for i, (name, size, _isdir) in wanted[:THUMB_ZIP]:
        path = os.path.join(folder, name)
        ctype = Gio.content_type_guess(path, None)[0]
        data = None
        try:
            if not os.path.isfile(path):
                continue
            if name.lower().endswith(PICTURES) and size is not None and size < THUMB_FILE:
                with open(path, "rb") as f:
                    data = f.read()
            elif ctype.startswith("video/") and shutil.which("ffmpegthumbnailer"):
                data = run_tool(["ffmpegthumbnailer", "-i", path, "-o", "-", "-c", "png", "-s", str(THUMB * 2)], 15).stdout
            elif ctype == "application/pdf" and shutil.which("pdftoppm"):
                data = run_tool(["pdftoppm", "-png", "-singlefile", "-scale-to", str(THUMB * 2), path], 15).stdout
        except (OSError, subprocess.SubprocessError):
            continue
        yield i, data


def archive_thumbs(path, reader, wanted):
    """(row, picture bytes) for the pictures inside an archive; nothing is unpacked to disk."""
    wanted = [(i, e) for i, e in wanted if e[0].lower().endswith(PICTURES) and e[1] is not None and e[1] < THUMB_FILE]
    try:
        if reader is zip_rows:
            with zipfile.ZipFile(path) as z:
                for i, (name, _s, _d) in wanted[:THUMB_ZIP]:
                    try:
                        yield i, z.read(name)
                    except (RuntimeError, zipfile.BadZipFile, KeyError, NotImplementedError):
                        pass      # this one is encrypted or damaged
        elif reader is tar_rows:
            names = {e[0]: i for i, e in wanted[:THUMB_ZIP]}
            with tarfile.open(path) as t:       # one pass: a compressed tar cannot jump about
                for m in t:
                    if m.name in names and m.isfile():
                        yield names.pop(m.name), t.extractfile(m).read()
                    if not names:
                        break
        else:
            for i, (name, _s, _d) in wanted[:THUMB_TOOL]:
                if reader is rar_rows:
                    args = ["unrar", "p", "-inul", "-p-", "--", path, name]
                else:
                    args = ["7z", "x", "-so", "-p", "--", path, name]
                yield i, run_tool(args, 20).stdout
    except (OSError, tarfile.TarError, zipfile.BadZipFile, subprocess.SubprocessError) as e:
        print("preview:", e)


def pictures(entries, thumbs):
    """A grid of icons; the pictures replace the icons one by one as they are read."""
    store = Gtk.ListStore(GdkPixbuf.Pixbuf, str, str)
    theme, cache = Gtk.IconTheme.get_default(), {}

    def type_icon(name, isdir):
        ctype = "inode/directory" if isdir else Gio.content_type_guess(name, None)[0]
        if ctype not in cache:
            found = theme.lookup_by_gicon(Gio.content_type_get_icon(ctype), 128, Gtk.IconLookupFlags.FORCE_SIZE)
            try:
                cache[ctype] = found.load_icon() if found else None
            except GLib.Error:
                cache[ctype] = None
        return cache[ctype]

    level = [1.0]
    full = {}                       # row -> the picture as read

    def sized(pix, most):
        """To fit a square of this side at 100%; a tiny picture is not blown up further than the zoom asks."""
        side = most * level[0]
        k = min(side / pix.get_width(), side / pix.get_height(), max(level[0], 1.0))
        return pix.scale_simple(max(int(pix.get_width() * k), 1), max(int(pix.get_height() * k), 1), GdkPixbuf.InterpType.BILINEAR)

    icons = {}                      # row -> its type icon
    shown = entries[:LIST_LIMIT]
    files = [(i, e) for i, e in enumerate(shown) if not e[2]]
    rows = {}
    for i, (name, _size, isdir) in sorted(enumerate(shown), key=lambda x: (not x[1][2], x[1][0].lower())):
        if isdir and "/" in name.rstrip("/") and files:
            continue             # inside an archive the folders only get in the way of the pictures
        icons[i] = type_icon(name, isdir)
        rows[i] = store.append([icons[i] and sized(icons[i], 64), os.path.basename(name.rstrip("/")), GLib.markup_escape_text(name)])
    view = Gtk.IconView(model=store, pixbuf_column=0, text_column=1, tooltip_column=2)
    view.set_item_width(THUMB + 12); view.set_selection_mode(Gtk.SelectionMode.NONE)
    gone = []
    view.connect("destroy", lambda *_: gone.append(True))

    def put(i, pix):
        if not gone and i in rows:
            full[i] = pix
            store.set_value(rows[i], 0, sized(pix, THUMB))
        return False

    def run():
        for i, data in thumbs(files):
            if gone:
                return
            pix = small(data) if data else None
            if pix:
                GLib.idle_add(put, i, pix)

    threading.Thread(target=run, daemon=True).start()
    s = scrolled(view)

    def zoom(new):
        level[0] = new
        view.set_item_width(int(THUMB * new) + 12)
        for i, row in rows.items():
            if i in full:
                store.set_value(row, 0, sized(full[i], THUMB))
            elif icons[i]:
                store.set_value(row, 0, sized(icons[i], 64))
    s.mm_zoom, s.mm_watch = zoom, view
    return s


def contents(entries, thumbs, marks=False):
    """What a folder or an archive holds, as a list (names and sizes) or as pictures; the choice is remembered.
    entries: [(name, size or None, is it a folder)]; thumbs(rows) yields (row number, picture bytes)."""
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
    stack = Gtk.Stack()
    rows = [((("📁 " if d else "📄 ") if marks else "") + n, s) for n, s, d in entries]
    listing = table(rows or [("—", None)])
    stack.add_named(listing, "list")
    views = [listing]
    zoom = Zoom(lambda level: [v.mm_zoom(level) for v in views])
    zoom.watch(listing.mm_watch)
    top = Gtk.Box(spacing=8, halign=Gtk.Align.END)
    bar = Gtk.Box(); bar.get_style_context().add_class("linked")
    first = None
    for key, icon_name, tip in (("list", "view-list-symbolic", "Details"), ("icons", "view-grid-symbolic", "Thumbnails")):
        b = Gtk.RadioButton.new_from_widget(first); first = first or b
        b.set_mode(False); b.set_can_focus(False); b.set_tooltip_text(tip)
        b.add(Gtk.Image.new_from_icon_name(icon_name, Gtk.IconSize.MENU))
        bar.pack_start(b, False, False, 0)

        def chosen(button, key=key, save=True):
            if not button.get_active():
                return
            if key == "icons" and not stack.get_child_by_name("icons"):
                grid = pictures(entries, thumbs); grid.show_all()
                stack.add_named(grid, "icons")
                views.append(grid); zoom.watch(grid.mm_watch)
                grid.mm_zoom(zoom.level)
            stack.set_visible_child_name(key)
            if save:
                save_view(key)
        b.connect("toggled", chosen)
        if key == saved_view() and key == "icons":
            GLib.idle_add(lambda b=b: b.set_active(True) and False)
    top.pack_start(zoom, False, False, 0); top.pack_start(bar, False, False, 0)
    box.pack_start(top, False, False, 0)
    box.pack_start(stack, True, True, 0)
    return box


def text_view(text, path=None):
    try:
        gi.require_version("GtkSource", "4")
        from gi.repository import GtkSource
        buf = GtkSource.Buffer()
        if path:
            buf.set_language(GtkSource.LanguageManager.get_default().guess_language(path, None))
        theme = (Gtk.Settings.get_default().get_property("gtk-theme-name") or "").lower()
        dark = any(w in theme for w in ("dark", "black", "matte"))
        buf.set_style_scheme(GtkSource.StyleSchemeManager.get_default().get_scheme("oblivion" if dark else "classic"))
        view = GtkSource.View(buffer=buf, show_line_numbers=bool(buf.get_language()))
    except (ImportError, ValueError):
        view = Gtk.TextView()
    view.set_editable(False); view.set_cursor_visible(False); view.set_monospace(True)
    view.set_wrap_mode(Gtk.WrapMode.WORD_CHAR)
    view.set_left_margin(10); view.set_right_margin(10)
    view.get_buffer().set_text(text)
    s = scrolled(view)
    size = letters(view)

    held = {}                   # the line being kept in place while the wheel is still turning

    def zoom(level):
        """Bigger or smaller letters, with the line under the pointer (else the middle one) staying where it is."""
        window = view.get_window(Gtk.TextWindowType.TEXT)
        height = view.get_allocated_height()
        x, y, at = view.get_allocated_width() / 2, height / 2, None
        if window:
            _w, px, py, _m = window.get_device_position(window.get_display().get_default_seat().get_pointer())
            if 0 <= px < window.get_width() and 0 <= py < window.get_height():
                x, y, at = px, py, (px, py)
        now = GLib.get_monotonic_time()
        # the text is laid out again a moment later: a quick second step must not measure the half-moved view
        if not held or now - held["when"] > 600_000 or held["at"] != at:
            _ok, spot = view.get_iter_at_location(*view.window_to_buffer_coords(Gtk.TextWindowType.TEXT, int(x), int(y)))
            if held:
                view.get_buffer().delete_mark(held["mark"])
            held.update(mark=view.get_buffer().create_mark(None, spot, True), at=at, share=min(max(y / max(height, 1), 0.0), 1.0))
        held["when"] = now
        size(level)
        # once the new letter size has been applied; scrolling at once would measure the old lines
        GLib.timeout_add(40, lambda: view.scroll_to_mark(held["mark"], 0.0, True, 0.0, held["share"]) and False)
    s.mm_zoom, s.mm_watch = zoom, view
    return s


def later(note, work, show, fallback, details):
    """Do the slow part in the background; a spinner until then."""
    stack = Gtk.Stack()
    wait = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, valign=Gtk.Align.CENTER, halign=Gtk.Align.CENTER)
    spin = Gtk.Spinner(); spin.set_size_request(32, 32); spin.start()
    wait.pack_start(spin, False, False, 0); wait.pack_start(Gtk.Label(label="Preparing…"), False, False, 0)
    stack.add(wait)
    gone = []
    stack.connect("destroy", lambda *_: gone.append(True))

    def done(result, error):
        if gone:
            return False
        extra = None
        try:
            if error:
                raise error
            widget, extra = show(result)
        except Exception as e:
            print("preview:", e)
            widget = fallback()
        widget.show_all()
        stack.add(widget); stack.set_visible_child(widget)
        note(f"{extra} · {details}" if extra else details)
        return False

    def run():
        try:
            GLib.idle_add(done, work(), None)
        except Exception as e:
            GLib.idle_add(done, None, e)

    threading.Thread(target=run, daemon=True).start()
    return stack


# ---------------------------------------------------------------- what is in the file (no GTK widgets here: runs in a thread)

def run_tool(args, timeout=40):
    return subprocess.run(args, capture_output=True, timeout=timeout, stdin=subprocess.DEVNULL)


def pdf_pages(path):
    """(pictures of the first pages, how many pages there are) drawn by pdftoppm (poppler-utils)."""
    total = 0
    if shutil.which("pdfinfo"):
        for line in run_tool(["pdfinfo", path]).stdout.decode("utf-8", "replace").splitlines():
            if line.startswith("Pages:"):
                total = int(line.split()[1])
    with tempfile.TemporaryDirectory(prefix="mm-preview-") as d:
        r = run_tool(["pdftoppm", "-png", "-f", "1", "-l", str(PAGE_LIMIT), "-scale-to-x", "1500", "-scale-to-y", "-1",
                      path, os.path.join(d, "p")], 60)
        files = sorted(f for f in os.listdir(d) if f.endswith(".png"))
        if not files:
            raise RuntimeError(r.stderr.decode("utf-8", "replace")[:200] or "no pages")
        return [GdkPixbuf.Pixbuf.new_from_file(os.path.join(d, f)) for f in files], total or len(files)


def office_pages(path):
    exe = shutil.which("soffice") or shutil.which("libreoffice")
    profile = os.path.join(os.environ.get("XDG_CACHE_HOME", os.path.expanduser("~/.cache")), "macmint", "office-preview")
    with tempfile.TemporaryDirectory(prefix="mm-preview-") as d:
        # its own profile: a LibreOffice already open is neither used nor disturbed
        run_tool([exe, "--headless", "-env:UserInstallation=" + Gio.File.new_for_path(profile).get_uri(),
                  "--convert-to", "pdf", "--outdir", d, path], 90)
        out = [f for f in os.listdir(d) if f.endswith(".pdf")]
        if not out:
            raise RuntimeError("LibreOffice could not convert the file")
        return pdf_pages(os.path.join(d, out[0]))


def zip_rows(path):
    with zipfile.ZipFile(path) as z:
        return [(i.filename, None if i.is_dir() else i.file_size) for i in z.infolist()]


def tar_rows(path):
    rows = []
    with tarfile.open(path) as t:
        for m in t:
            rows.append((m.name + ("/" if m.isdir() else ""), None if m.isdir() else m.size))
            if len(rows) > LIST_LIMIT:
                break
    return rows


def rar_rows(path):
    r = run_tool(["unrar", "lt", "-p-", "-c-", path])
    rows, entry = [], {}
    for line in r.stdout.decode("utf-8", "replace").splitlines() + [""]:
        key, sep, val = line.strip().partition(": ")
        if sep:
            entry[key] = val
        elif not line.strip() and entry:
            if "Name" in entry and entry.get("Type") in ("File", "Directory"):
                folder = entry["Type"] == "Directory"
                rows.append((entry["Name"] + ("/" if folder else ""), None if folder else int(entry.get("Size", 0))))
            entry = {}
    if not rows and (r.returncode != 0 or b"Details:" not in r.stdout):
        raise RuntimeError("password protected or damaged")
    return rows


def seven_rows(path):
    r = run_tool(["7z", "l", "-slt", "-p", path])
    rows, entry, inside = [], {}, False
    for line in r.stdout.decode("utf-8", "replace").splitlines() + [""]:
        if line.startswith("----------"):
            inside = True
        elif inside:
            key, sep, val = line.partition(" = ")
            if sep:
                entry[key] = val
            elif entry:
                if "Path" in entry:
                    folder = entry.get("Folder") == "+" or entry.get("Attributes", "").startswith("D")
                    rows.append((entry["Path"] + ("/" if folder else ""),
                                 None if folder or not entry.get("Size") else int(entry["Size"])))
                entry = {}
    if not rows and r.returncode != 0:
        raise RuntimeError("password protected or damaged")
    return rows


def deb_rows(path):
    """(files, "package version")"""
    info = run_tool(["dpkg-deb", "-f", path, "Package", "Version"]).stdout.decode("utf-8", "replace")
    rows = []
    for line in run_tool(["dpkg-deb", "-c", path]).stdout.decode("utf-8", "replace").splitlines():
        part = line.split(None, 5)
        if len(part) == 6 and not part[0].startswith("d"):
            rows.append((part[5].lstrip("."), int(part[2])))
    return rows, " ".join(l.split(": ", 1)[-1] for l in info.splitlines() if l)


def archive_reader(name):
    """The function that lists this archive, or None when it is not one (or the tool is not installed)."""
    low = name.lower()
    ext = os.path.splitext(low)[1]
    seven = seven_rows if shutil.which("7z") else None
    if ext in (".zip", ".cbz"):
        return zip_rows
    if ".tar." in low or ext in (".tar", ".tgz", ".txz", ".tbz", ".tbz2"):
        return seven if ext == ".zst" else tar_rows
    if ext in (".rar", ".cbr"):
        return rar_rows if shutil.which("unrar") else seven
    if ext in SEVEN:
        return seven
    return None


def font_picture(path):
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("RGB", (1200, 560), "white")
    draw = ImageDraw.Draw(img)
    y = 30
    for size, line in ((88, "Aa Bb Cc 123"), (48, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"), (48, "abcdefghijklmnopqrstuvwxyz"),
                       (48, "0123456789 .,:;!?&@#%()"), (48, "Tiếng Việt: Ắ ề ỗ ợ ữ đ"), (36, "The quick brown fox jumps over the lazy dog.")):
        draw.text((30, y), line, font=ImageFont.truetype(path, size), fill="black")
        y += int(size * 1.55)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def from_bytes(data):
    loader = GdkPixbuf.PixbufLoader()
    loader.write(data); loader.close()
    return loader.get_pixbuf()


# ---------------------------------------------------------------- choosing

def locked(ctype):
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, valign=Gtk.Align.CENTER)
    box.pack_start(icon(ctype), False, False, 0)
    box.pack_start(Gtk.Label(label="Password protected or damaged"), False, False, 0)
    return box


def build(note, path=None, uri=None, text=None):
    if text is not None:
        note(f"{len(text)} characters")
        return "Text", zoomed(text_view(text[:TEXT_LIMIT])), True
    if not path:
        lab = Gtk.Label(margin=16, max_width_chars=50)
        Gtk.Label.set_text(lab, uri)
        lab.set_line_wrap(True); lab.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        note("")
        return "Link", lab, False

    name = os.path.basename(path.rstrip("/")) or path
    try:
        st = os.stat(path)
    except OSError:
        note("Moved or deleted")
        return name, icon("application/octet-stream"), False
    when = time.strftime("%d/%m/%Y %H:%M", time.localtime(st.st_mtime))
    if os.path.isdir(path):
        try:
            entries = sorted(os.scandir(path), key=lambda e: (not e.is_dir(), e.name.lower()))
            rows = [(e.name, None if e.is_dir() else e.stat().st_size, e.is_dir())
                    for e in entries if not e.name.startswith(".")]
        except OSError:
            note(when)
            return name, icon("inode/directory"), False
        note(f"{plural(len(rows), 'item')} · {when}")
        return name, contents(rows, lambda wanted: folder_thumbs(path, wanted), marks=True), True

    ctype = Gio.content_type_guess(path, None)[0]
    ext = os.path.splitext(name.lower())[1]
    details = f"{size_text(st.st_size)} · {when}"
    plain = lambda: icon(ctype)
    note(details)
    try:
        if not os.path.isfile(path):
            pass
        elif ctype.startswith("image/") and st.st_size < BIG_IMAGE:
            info, w, h = GdkPixbuf.Pixbuf.get_file_info(path)
            if info is not None:
                note(f"{w} × {h} · {details}")
                if ctype == "image/gif" and w <= 1600 and h <= 1200:
                    anim = GdkPixbuf.PixbufAnimation.new_from_file(path)
                    if not anim.is_static_image():
                        return name, scrolled(Gtk.Image.new_from_animation(anim)), True
                if max(w, h) > IMAGE_EDGE or ctype == "image/svg+xml":
                    pix = GdkPixbuf.Pixbuf.new_from_file_at_size(path, IMAGE_EDGE, IMAGE_EDGE)
                else:
                    pix = GdkPixbuf.Pixbuf.new_from_file(path)
                return name, zoomed(picture_view(pix.apply_embedded_orientation())), True
        elif ctype == "application/pdf" or (ext in OFFICE and (shutil.which("soffice") or shutil.which("libreoffice"))):
            reader = pdf_pages if ctype == "application/pdf" else office_pages
            return name, later(note, lambda: reader(path),
                               lambda got: (zoomed(pages_view(got[0])), plural(got[1], "page")), plain, details), True
        elif ctype.startswith(("video/", "audio/")):
            return name, Player(path, ctype.startswith("video/")), True
        elif ext in FONTS:
            return name, later(note, lambda: font_picture(path), lambda data: (zoomed(picture_view(from_bytes(data))), None), plain, details), True
        elif ext == ".deb":
            return name, later(note, lambda: deb_rows(path), lambda got: (zoomed(table(got[0])), got[1]), plain, details), True
        elif archive_reader(name):
            reader = archive_reader(name)
            def listed(found):
                entries = [(n, s, n.endswith("/")) for n, s in found]
                return contents(entries, lambda wanted: archive_thumbs(path, reader, wanted)), plural(len(found), "item")
            return name, later(note, lambda: reader(path), listed,
                               lambda: locked(ctype), details), True
        else:
            with open(path, "rb") as f:
                head = f.read(TEXT_LIMIT)
            if b"\0" not in head:
                try:   # a multi-byte letter may be cut in half at the end of a long file
                    body = head.decode("utf-8", "ignore" if len(head) == TEXT_LIMIT else "strict")
                    return name, zoomed(text_view(body, path)), True
                except UnicodeDecodeError:
                    pass
    except Exception as e:     # a damaged file still gets its name and icon
        print("preview:", e)
    note(f"{Gio.content_type_get_description(ctype)} · {details}")
    return name, icon(ctype), False
