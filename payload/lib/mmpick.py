"""Choosing files in MacMint's own windows: with macmint-filechooser, the one with pictures and a preview that other
programs get through the desktop's portal, while that is switched on in Settings; else with GTK's."""
import os

from gi.repository import Gdk, Gio, GLib, Gtk

NAME, PATH, FACE = "org.freedesktop.impl.portal.desktop.macmint", "/org/freedesktop/portal/desktop", "org.freedesktop.impl.portal.FileChooser"
CHOICE = os.path.join(GLib.get_user_config_dir(), "xdg-desktop-portal", "x-cinnamon-portals.conf")
PICTURES = ("Pictures", ["image/*"])
CHOSEN, CANCELLED = 0, 1
count = 0


def wanted():
    try:
        with open(CHOICE, encoding="utf-8") as f:
            return "macmint-filechooser" in f.read()
    except (OSError, UnicodeDecodeError):
        return False


def choose(parent, title, accept="Open", folder=False, many=False, only=None, start=None, words=lambda text: text):
    """-> the paths chosen, none when it was cancelled. only: (name, [patterns such as *.zip or types such as image/*]);
    start: the folder it opens in; words: turns what is written there into the language in use."""
    title, accept = words(title), words(accept)
    only = only and (words(only[0]), only[1])
    start = start if start and os.path.isdir(start) else None
    if wanted():
        found = ask(parent, title, accept, folder, many, only, start)
        if found is not None:
            return found
    return plain(parent, title, accept, folder, many, only, start, words)


def ask(parent, title, accept, folder, many, only, start):
    """-> paths, or None when that chooser cannot be had."""
    global count
    try:
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    except GLib.Error:
        return None
    count += 1
    handle = f"/org/freedesktop/portal/desktop/request/macmint/{os.getpid()}_{count}"
    options = {"modal": GLib.Variant("b", True), "multiple": GLib.Variant("b", many), "directory": GLib.Variant("b", folder),
               "accept_label": GLib.Variant("s", accept)}
    if only:
        rule = lambda p: (0, p) if "*." in p else (1, p)
        options["filters"] = GLib.Variant("a(sa(us))", [(only[0], [rule(p) for p in only[1]])])
    if start:
        options["current_folder"] = GLib.Variant("ay", os.fsencode(start) + b"\0")
    window = parent.get_window() if parent else None
    above = "x11:%x" % window.get_xid() if window and hasattr(window, "get_xid") else ""
    loop, answer = GLib.MainLoop(), []

    def answered(source, result):
        try:
            answer.append(source.call_finish(result).unpack())
        except GLib.Error:
            pass
        loop.quit()
    bus.call(NAME, PATH, FACE, "OpenFile", GLib.Variant("(osssa{sv})", (handle, "", above, title, options)),
             GLib.VariantType("(ua{sv})"), Gio.DBusCallFlags.NONE, GLib.MAXINT, None, answered)
    # it belongs to another program: until it is done, what is pressed in the window that asked goes nowhere
    shield = Gtk.Invisible()
    shield.show()
    shield.grab_add()
    gone = []

    def closed(*_):
        gone.append(True)
        bus.call(NAME, handle, "org.freedesktop.impl.portal.Request", "Close", None, None, Gio.DBusCallFlags.NONE, 1000, None, None)
        loop.quit()
    watch = parent.connect("destroy", closed) if parent else 0
    loop.run()
    shield.grab_remove()
    shield.destroy()
    if gone:
        return []
    if watch:
        parent.disconnect(watch)
    if not answer or answer[0][0] not in (CHOSEN, CANCELLED):
        return None
    paths = [Gio.File.new_for_uri(uri).get_path() for uri in answer[0][1].get("uris", [])] if answer[0][0] == CHOSEN else []
    return [p for p in paths if p]


def plain(parent, title, accept, folder, many, only, start, words):
    d = Gtk.FileChooserDialog(title=title, transient_for=parent,
                              action=Gtk.FileChooserAction.SELECT_FOLDER if folder else Gtk.FileChooserAction.OPEN)
    d.add_buttons(words("Cancel"), Gtk.ResponseType.CANCEL, accept, Gtk.ResponseType.OK)
    d.set_select_multiple(many)
    if only:
        f = Gtk.FileFilter()
        f.set_name(only[0])
        for p in only[1]:
            (f.add_pattern if "*." in p else f.add_mime_type)(p)
        d.add_filter(f)
    if start:
        d.set_current_folder(start)
    paths = d.get_filenames() if d.run() == Gtk.ResponseType.OK else []
    d.destroy()
    return paths


class FolderButton(Gtk.Button):
    """A button with the folder's name on it, that asks for another one."""
    def __init__(self, title, folder, picked, words=lambda text: text):
        super().__init__(valign=Gtk.Align.CENTER, always_show_image=True,
                         image=Gtk.Image.new_from_icon_name("folder-symbolic", Gtk.IconSize.BUTTON))
        self.folder = folder
        self.name_()
        self.connect("clicked", lambda *_: self.ask(title, picked, words))

    def name_(self):
        path = self.folder.replace(os.path.expanduser("~"), "~", 1) or "…"
        self.set_label(path if len(path) <= 34 else path[:12] + "…" + path[-21:])
        self.set_tooltip_text(self.folder)

    def ask(self, title, picked, words):
        found = choose(self.get_toplevel(), title, "Choose", folder=True, start=self.folder, words=words)
        if found:
            self.folder = found[0]
            self.name_()
            picked(found[0])
