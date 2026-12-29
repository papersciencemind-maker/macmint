"""The box where a shared album's link is pasted, used by the desklet page and the dashboard's cards."""
import importlib.machinery, importlib.util, os, shutil, subprocess, threading

from gi.repository import Gtk, GLib

_tool = None


def tool():
    """The macmint-album program, loaded as a module: it says what a link is and where its pictures go."""
    global _tool
    if _tool is None:
        here = os.path.dirname(os.path.abspath(__file__))
        local = os.path.join(here, "..", "..", "bin", "macmint-album")
        path = local if os.path.exists(local) else shutil.which("macmint-album")
        loader = importlib.machinery.SourceFileLoader("macmint_album", path)
        _tool = importlib.util.module_from_spec(importlib.util.spec_from_loader("macmint_album", loader))
        loader.exec_module(_tool)
    return _tool


def entry(link, keep):
    """A link field, a button that fetches, and a word on how it went. keep(link) saves a good link."""
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4, valign=Gtk.Align.CENTER)
    line = Gtk.Box(spacing=6)
    field = Gtk.Entry(width_chars=34, placeholder_text="https://photos.app.goo.gl/…")
    field.set_text(link if link.startswith("https://") else "")
    button = Gtk.Button(label="Fetch")
    said = Gtk.Label(xalign=1)
    said.get_style_context().add_class("mm-sub")
    line.pack_start(field, True, True, 0); line.pack_start(button, False, False, 0)
    box.pack_start(line, False, False, 0); box.pack_start(said, False, False, 0)

    def tell():
        found = tool().status(field.get_text().strip())
        if found.get("error"):
            said.set_text("No pictures found: is the album shared by link?")
        elif found.get("count"):
            said.set_text("Pictures in the album: %d" % (found.get("of") or found["count"]))
        else:
            said.set_text("")

    def fetch(*_):
        wanted = field.get_text().strip()
        if not tool().LINK.fullmatch(wanted):
            said.set_text("That is not a Google Photos share link")
            return
        keep(wanted)
        button.set_sensitive(False)
        said.set_text("Fetching…")

        busy = [True]

        def work():
            program = shutil.which("macmint-album") or tool().__file__
            subprocess.run([program, wanted, "--now"], capture_output=True)
            busy[0] = False
            GLib.idle_add(lambda: (button.set_sensitive(True), tell()) and False)

        def progress():
            if not busy[0]:
                return False
            found = tool().status(wanted)
            if found.get("busy") and found.get("holding"):
                said.set_text("Fetching… %d / %d" % (found.get("count", 0), found["holding"]))
            return True
        threading.Thread(target=work, daemon=True).start()
        GLib.timeout_add(400, progress)
    button.connect("clicked", fetch)
    field.connect("activate", fetch)
    tell()
    return box
