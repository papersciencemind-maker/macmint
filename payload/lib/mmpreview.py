"""A quick look at a file, folder, link or piece of text, without opening any program.

build(max_w, max_h, path=…, uri=…, text=…) -> (title, details, widget)
"""
import hashlib, os, subprocess, tempfile, time, zipfile, tarfile
import gi
gi.require_version("Gtk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import Gtk, Gdk, GdkPixbuf, Gio, GLib, Pango

TEXT_LIMIT = 100_000
LIST_LIMIT = 200
BIG_IMAGE = 80_000_000


def size_text(n):
    for unit in ("B", "kB", "MB", "GB"):
        if n < 1000 or unit == "GB":
            return f"{n:.0f} {unit}" if unit in ("B", "kB") else f"{n:.1f} {unit}"
        n /= 1000


def scrolled(child, w, h):
    s = Gtk.ScrolledWindow()
    s.set_size_request(w, h)
    s.add(child)
    return s


def text_view(text, w, h):
    tv = Gtk.TextView(editable=False, cursor_visible=False, monospace=True, wrap_mode=Gtk.WrapMode.WORD_CHAR,
                      left_margin=10, right_margin=10, top_margin=8, bottom_margin=8)
    tv.get_buffer().set_text(text)
    return scrolled(tv, w, h)


def listing(names, more, w, h):
    lab = Gtk.Label(xalign=0, yalign=0, margin=10)
    Gtk.Label.set_text(lab, "\n".join(names) + ("\n…" if more else ""))   # set_text: file names are not translated
    lab.set_ellipsize(Pango.EllipsizeMode.MIDDLE)
    return scrolled(lab, w, min(h, 40 + 20 * max(len(names), 1)))


def icon_for(ctype):
    img = Gtk.Image.new_from_gicon(Gio.content_type_get_icon(ctype), Gtk.IconSize.DIALOG)
    img.set_pixel_size(128)
    img.set_margin_start(40); img.set_margin_end(40); img.set_margin_top(16); img.set_margin_bottom(16)
    return img


def picture(path, max_w, max_h):
    info, w, h = GdkPixbuf.Pixbuf.get_file_info(path)
    if info is None:
        return None
    if w > max_w or h > max_h:
        pix = GdkPixbuf.Pixbuf.new_from_file_at_size(path, max_w, max_h)
    else:
        pix = GdkPixbuf.Pixbuf.new_from_file(path)
    pix = pix.apply_embedded_orientation()
    return Gtk.Image.new_from_pixbuf(pix), f"{w} × {h}"


def pdf_page(path, max_w, max_h):
    """The first page, drawn by pdftoppm (poppler-utils). None when it is not there or the file will not open."""
    with tempfile.TemporaryDirectory(prefix="mm-preview-") as d:
        out = os.path.join(d, "page")
        r = subprocess.run(["pdftoppm", "-png", "-singlefile", "-f", "1", "-l", "1", "-scale-to", str(max(max_w, max_h)),
                            path, out], capture_output=True, timeout=10)
        if r.returncode != 0:
            return None
        return Gtk.Image.new_from_pixbuf(GdkPixbuf.Pixbuf.new_from_file_at_size(out + ".png", max_w, max_h))


def cached_thumbnail(path):
    key = hashlib.md5(Gio.File.new_for_path(path).get_uri().encode()).hexdigest() + ".png"
    cache = os.environ.get("XDG_CACHE_HOME", os.path.expanduser("~/.cache"))
    for size in ("xx-large", "x-large", "large", "normal"):
        t = os.path.join(cache, "thumbnails", size, key)
        if os.path.exists(t):
            return Gtk.Image.new_from_file(t)
    return None


def build(max_w, max_h, path=None, uri=None, text=None):
    if text is not None:
        return "Text", f"{len(text)} characters", text_view(text[:TEXT_LIMIT], min(520, max_w), min(360, max_h))
    if not path:
        lab = Gtk.Label(margin=16, max_width_chars=60, selectable=False)
        Gtk.Label.set_text(lab, uri)
        lab.set_line_wrap(True); lab.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        return "Link", "", lab

    name = os.path.basename(path.rstrip("/")) or path
    try:
        st = os.stat(path)
    except OSError:
        return name, "Moved or deleted", icon_for("application/octet-stream")
    when = time.strftime("%d/%m/%Y %H:%M", time.localtime(st.st_mtime))
    if os.path.isdir(path):
        try:
            entries = sorted(os.scandir(path), key=lambda e: (not e.is_dir(), e.name.lower()))
        except OSError:
            return name, when, icon_for("inode/directory")
        shown = [e for e in entries if not e.name.startswith(".")]
        names = [("📁 " if e.is_dir() else "📄 ") + e.name for e in shown[:LIST_LIMIT]]
        return name, f"{len(shown)} item{'' if len(shown) == 1 else 's'} · {when}", listing(names or ["—"], len(shown) > LIST_LIMIT, min(420, max_w), min(360, max_h))

    ctype = Gio.content_type_guess(path, None)[0]
    details = f"{size_text(st.st_size)} · {when}"
    try:
        if not os.path.isfile(path):
            pass
        elif ctype.startswith("image/") and st.st_size < BIG_IMAGE:
            got = picture(path, max_w, max_h)
            if got:
                return name, f"{got[1]} · {details}", got[0]
        elif ctype == "application/pdf":
            img = pdf_page(path, max_w, max_h)
            if img:
                return name, details, img
        elif zipfile.is_zipfile(path) and not ctype.startswith("application/vnd"):
            with zipfile.ZipFile(path) as z:
                names = z.namelist()
            return name, f"{len(names)} items · {details}", listing(names[:LIST_LIMIT], len(names) > LIST_LIMIT, min(460, max_w), min(360, max_h))
        elif ".tar" in name and tarfile.is_tarfile(path) and st.st_size < 200_000_000:
            with tarfile.open(path) as t:
                names = []
                for m in t:
                    names.append(m.name)
                    if len(names) > LIST_LIMIT:
                        break
            return name, details, listing(names[:LIST_LIMIT], len(names) > LIST_LIMIT, min(460, max_w), min(360, max_h))
        else:
            with open(path, "rb") as f:
                head = f.read(TEXT_LIMIT)
            if b"\0" not in head:
                try:   # a multi-byte letter may be cut in half at the end of a long file
                    body = head.decode("utf-8", "ignore" if len(head) == TEXT_LIMIT else "strict")
                    return name, details, text_view(body, min(560, max_w), min(440, max_h))
                except UnicodeDecodeError:
                    pass
    except Exception as e:     # a damaged file still gets its name and icon
        print("preview:", e)
    thumb = cached_thumbnail(path)
    return name, f"{Gio.content_type_get_description(ctype)} · {details}", thumb or icon_for(ctype)
