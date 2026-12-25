"""What Peeky's information panel shows about a file: (label, value) pairs. Slow parts, so call it off the main loop."""
import grp, json, os, pwd, shutil, stat, subprocess, time, zipfile
from xml.etree import ElementTree
from gi.repository import GdkPixbuf, Gio, GLib

import mmpreview

PICTURE_LIMIT = 200_000_000
WALK_SECONDS = 1.5


def when(t):
    return time.strftime("%d/%m/%Y %H:%M:%S", time.localtime(t))


def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=15,
                          env={**os.environ, "LC_ALL": "C.UTF-8"}).stdout


def clock(seconds):
    s = int(round(float(seconds)))
    return f"{s // 3600}:{s // 60 % 60:02}:{s % 60:02}" if s >= 3600 else f"{s // 60}:{s % 60:02}"


def size(n):
    return mmpreview.size_text(n) + (f" ({n:,} bytes)".replace(",", " ") if n >= 1000 else "")


def inside(files, folders):
    return f"{mmpreview.plural(files, 'file')}, {mmpreview.plural(folders, 'folder')}"


def folder(path):
    end = time.monotonic() + WALK_SECONDS
    total = files = folders = 0
    for root, dirs, names in os.walk(path):
        folders += len(dirs)
        for n in names:
            try:
                total += os.lstat(os.path.join(root, n)).st_size; files += 1
            except OSError:
                pass
        if time.monotonic() > end:
            return [("Size", "> " + mmpreview.size_text(total)), ("Contains", "> " + inside(files, folders))]
    return [("Size", size(total)), ("Contains", inside(files, folders))]


def picture(path):
    info, w, h = GdkPixbuf.Pixbuf.get_file_info(path)
    rows = [("Dimensions", f"{w} × {h}")] if info is not None else []
    try:
        from PIL import Image
        with Image.open(path) as im:
            exif = im.getexif()
            more, gps = exif.get_ifd(0x8769), exif.get_ifd(0x8825)
    except Exception:
        return rows
    camera = " ".join(str(exif.get(k, "")).strip("\0 ") for k in (271, 272)).strip()
    shot = []
    if more.get(33434):
        t = float(more[33434])
        shot.append(f"1/{round(1 / t)} s" if 0 < t < 1 else f"{t:g} s")
    if more.get(33437):
        shot.append(f"f/{float(more[33437]):g}")
    if more.get(34855):
        shot.append(f"ISO {more[34855]}")
    if more.get(37386):
        shot.append(f"{float(more[37386]):g} mm")
    for label, value in (("Camera", camera), ("Lens", more.get(42036)), ("Taken", more.get(36867) or exif.get(306)),
                         ("Exposure", " · ".join(shot))):
        if value:
            value = str(value).strip("\0 ")
            if label == "Taken":
                try:
                    value = when(time.mktime(time.strptime(value, "%Y:%m:%d %H:%M:%S")))
                except (ValueError, OverflowError):
                    pass
            rows.append((label, value))
    try:
        degrees = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
        lat, lon = degrees(gps[2]) * (-1 if gps[1] == "S" else 1), degrees(gps[4]) * (-1 if gps[3] == "W" else 1)
        rows.append(("GPS position", f"{lat:.5f}, {lon:.5f}"))
    except (KeyError, TypeError, ValueError, ZeroDivisionError, IndexError):
        pass
    return rows


def media(path):
    if not shutil.which("ffprobe"):
        return []
    data = json.loads(run(["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", "file:" + path]))
    form = data.get("format", {})
    rows = []
    if form.get("duration"):
        rows.append(("Duration", clock(form["duration"])))
    for s in data.get("streams", []):
        if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic"):
            rows.append(("Dimensions", f"{s.get('width')} × {s.get('height')}"))
            num, _, den = s.get("avg_frame_rate", "0/0").partition("/")
            if den not in ("", "0") and num != "0":
                rows.append(("Frame rate", f"{round(int(num) / int(den), 2):g} fps"))
            rows.append(("Video", s.get("codec_name", "")))
        elif s.get("codec_type") == "audio":
            parts = [s.get("codec_name", "")]
            if s.get("sample_rate"):
                parts.append(f"{int(s['sample_rate']) / 1000:g} kHz")
            if s.get("channels"):
                parts.append({1: "mono", 2: "stereo"}.get(s["channels"], f"{s['channels']} ch"))
            rows.append(("Audio", " · ".join(parts)))
    if form.get("bit_rate"):
        rows.append(("Bit rate", f"{int(form['bit_rate']) // 1000} kb/s"))
    tags = {k.lower(): v for k, v in form.get("tags", {}).items()}
    rows += [(label, tags[k]) for label, k in (("Title", "title"), ("Artist", "artist"), ("Album", "album")) if tags.get(k)]
    return rows


def pdf(path):
    if not shutil.which("pdfinfo"):
        return []
    got = dict((k.strip(), v.strip()) for k, _, v in (l.partition(":") for l in run(["pdfinfo", path]).splitlines()))
    return [(label, got[k]) for label, k in (("Pages", "Pages"), ("Page size", "Page size"), ("Title", "Title"),
            ("Author", "Author"), ("Program", "Creator"), ("PDF version", "PDF version")) if got.get(k)]


def office(path):
    """The properties an Office or OpenDocument file carries inside it."""
    found = {}
    with zipfile.ZipFile(path) as z:
        for part in ("docProps/core.xml", "docProps/app.xml", "meta.xml"):
            try:
                if z.getinfo(part).file_size > 2_000_000:
                    continue
                tree = ElementTree.fromstring(z.read(part))
            except (KeyError, ElementTree.ParseError):
                continue
            for el in tree.iter():
                if el.text and el.text.strip():
                    found.setdefault(el.tag.rpartition("}")[2], el.text.strip())
    pick = (("Title", ("title",)), ("Author", ("creator", "initial-creator")), ("Last saved by", ("lastModifiedBy",)),
            ("Pages", ("Pages",)), ("Slides", ("Slides",)), ("Words", ("Words",)), ("Program", ("Application", "generator")))
    return [(label, next(found[k] for k in keys if k in found)) for label, keys in pick if any(k in found for k in keys)]


def details(path):
    path = path.rstrip("/") or "/"
    try:
        own = os.lstat(path)
        st = os.stat(path)
    except OSError:
        return [("Where", os.path.dirname(path))]
    isdir = stat.S_ISDIR(st.st_mode)
    ctype = "inode/directory" if isdir else Gio.content_type_guess(path, None)[0]
    rows = [("Name", os.path.basename(path) or path),
            ("Kind", f"{Gio.content_type_get_description(ctype)} ({Gio.content_type_get_mime_type(ctype) or ctype})")]
    ext = os.path.splitext(path)[1].lower()
    try:
        if isdir:
            rows += folder(path)
        else:
            rows.append(("Size", size(st.st_size)))
            if not stat.S_ISREG(st.st_mode):
                pass
            elif ctype.startswith("image/") and st.st_size < PICTURE_LIMIT:
                rows += picture(path)
            elif ctype.startswith(("video/", "audio/")):
                rows += media(path)
            elif ctype == "application/pdf":
                rows += pdf(path)
            elif ext in (".docx", ".xlsx", ".pptx", ".odt", ".ods", ".odp"):
                rows += office(path)
    except Exception as e:          # a damaged file still has its name, size and dates
        print("information:", e)
    rows.append(("Where", os.path.dirname(path)))
    if stat.S_ISLNK(own.st_mode):
        rows.append(("Link to", os.path.realpath(path)))
    try:
        born = Gio.File.new_for_path(path).query_info("time::created", 0, None).get_attribute_uint64("time::created")
    except GLib.Error:
        born = 0
    if born:
        rows.append(("Created", when(born)))
    rows += [("Modified", when(st.st_mtime)), ("Accessed", when(st.st_atime))]
    try:
        owner = f"{pwd.getpwuid(st.st_uid).pw_name}:{grp.getgrgid(st.st_gid).gr_name}"
    except KeyError:
        owner = f"{st.st_uid}:{st.st_gid}"
    rows += [("Permissions", f"{stat.filemode(st.st_mode)} ({stat.S_IMODE(st.st_mode):o})"), ("Owner", owner)]
    return rows
