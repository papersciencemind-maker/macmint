"""A quick look at a file, folder, link or piece of text, without opening any program.

build(note, path=…, uri=…, text=…) -> (title, widget, big)
The widget fills whatever room it is given. note(text) writes the line of details under it (also later, when something
that takes a while is ready). big says whether it deserves a large window.
"""
import io, os, shutil, subprocess, tarfile, tempfile, threading, time, zipfile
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

class Fit(Gtk.DrawingArea):
    """A picture that follows the size of the window (small ones grow at most four times)."""

    def __init__(self, pixbuf):
        super().__init__()
        self.pixbuf = pixbuf
        self.set_size_request(120, 90)
        self.connect("draw", self.paint)

    def paint(self, _w, cr):
        a = self.get_allocation()
        w, h = self.pixbuf.get_width(), self.pixbuf.get_height()
        k = min(a.width / w, a.height / h, 4.0)
        cr.translate((a.width - w * k) / 2, (a.height - h * k) / 2)
        cr.scale(k, k)
        Gdk.cairo_set_source_pixbuf(cr, self.pixbuf, 0, 0)
        cr.paint()
        return False


class Pages(Gtk.DrawingArea):
    """Pages one under the other, as wide as the window."""
    GAP = 10

    def __init__(self, pixbufs):
        super().__init__()
        self.pages = pixbufs
        self.height = 0
        self.connect("draw", self.paint)
        self.connect("size-allocate", self.fit)

    def fit(self, _w, a):
        total = sum(int(p.get_height() * a.width / p.get_width()) + self.GAP for p in self.pages)
        if abs(total - self.height) > 2:
            self.height = total
            GLib.idle_add(lambda: self.set_size_request(-1, total) and False)

    def paint(self, _w, cr):
        width, y = self.get_allocated_width(), 0
        for p in self.pages:
            k = width / p.get_width()
            cr.save(); cr.translate(0, y); cr.scale(k, k)
            Gdk.cairo_set_source_pixbuf(cr, p, 0, 0); cr.paint(); cr.restore()
            y += int(p.get_height() * k) + self.GAP
        return False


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
        self.playing = False
        self.timer = GLib.timeout_add(250, self.tick)
        self.connect("destroy", self.stop)
        # only once it is in a window: started before that, the video sink opens a window of its own
        self.connect("map", lambda *_: self.playing or self.play.set_state(Gst.State.PAUSED))   # shows the first frame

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
        if self.timer:
            GLib.source_remove(self.timer); self.timer = 0
        self.play.set_state(self.Gst.State.NULL)


def scrolled(child):
    s = Gtk.ScrolledWindow()
    s.set_min_content_width(120); s.set_min_content_height(90)
    s.add(child)
    return s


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
    return scrolled(view)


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
    return scrolled(view)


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
        r = run_tool(["pdftoppm", "-png", "-f", "1", "-l", str(PAGE_LIMIT), "-scale-to-x", "1100", "-scale-to-y", "-1",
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
        return "Text", text_view(text[:TEXT_LIMIT]), True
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
            rows = [(("📁 " if e.is_dir() else "📄 ") + e.name, None if e.is_dir() else e.stat().st_size)
                    for e in entries if not e.name.startswith(".")]
        except OSError:
            note(when)
            return name, icon("inode/directory"), False
        note(f"{plural(len(rows), 'item')} · {when}")
        return name, table(rows or [("—", None)]), True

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
                return name, Fit(pix.apply_embedded_orientation()), True
        elif ctype == "application/pdf" or (ext in OFFICE and (shutil.which("soffice") or shutil.which("libreoffice"))):
            reader = pdf_pages if ctype == "application/pdf" else office_pages
            return name, later(note, lambda: reader(path),
                               lambda got: (scrolled(Pages(got[0])), plural(got[1], "page")), plain, details), True
        elif ctype.startswith(("video/", "audio/")):
            return name, Player(path, ctype.startswith("video/")), True
        elif ext in FONTS:
            return name, later(note, lambda: font_picture(path), lambda data: (Fit(from_bytes(data)), None), plain, details), True
        elif ext == ".deb":
            return name, later(note, lambda: deb_rows(path), lambda got: (table(got[0]), got[1]), plain, details), True
        elif archive_reader(name):
            reader = archive_reader(name)
            return name, later(note, lambda: reader(path), lambda rows: (table(rows), plural(len(rows), "item")),
                               lambda: locked(ctype), details), True
        else:
            with open(path, "rb") as f:
                head = f.read(TEXT_LIMIT)
            if b"\0" not in head:
                try:   # a multi-byte letter may be cut in half at the end of a long file
                    body = head.decode("utf-8", "ignore" if len(head) == TEXT_LIMIT else "strict")
                    return name, text_view(body, path), True
                except UnicodeDecodeError:
                    pass
    except Exception as e:     # a damaged file still gets its name and icon
        print("preview:", e)
    note(f"{Gio.content_type_get_description(ctype)} · {details}")
    return name, icon(ctype), False
