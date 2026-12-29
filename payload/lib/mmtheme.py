"""Theme presets and the automatic light / dark choice (shared by MacMint Settings and macmint-auto)."""
import os, shutil, urllib.parse

# id (kept for saved settings; only the title is shown), title, one line, program it needs
PRESETS = [("custom", "Horizon", "The menu bar runs across the top and the dock floats below", None),
           ("frame", "Halo", "One frame all round the screen, with the menu bar in it and a drop-down Dashboard", "framedeck")]
# the Settings pages that mean nothing under a preset
HIDDEN_PAGES = {"frame": ()}      # the panel and the dock stay, so their pages do


def available(preset):
    need = next((p[3] for p in PRESETS if p[0] == preset), None)
    return need is None or shutil.which(need) is not None


def wallpaper():
    from gi.repository import Gio
    for schema in ("org.cinnamon.desktop.background", "org.gnome.desktop.background"):
        if Gio.SettingsSchemaSource.get_default().lookup(schema, True):
            settings = Gio.Settings.new(schema)
            uri = ""
            if "picture-uri-list" in settings.list_keys():     # Cinnamon 6.8 keeps it here; picture-uri is only a request
                listed = settings.get_value("picture-uri-list").unpack()
                uri = str(listed[0].get("picture-uri", "") or listed[0].get("uri", "")) if listed else ""
            uri = uri or settings.get_string("picture-uri")
            return urllib.parse.unquote(uri[7:]) if uri.startswith("file://") else uri
    return ""


def mode_for(path):
    """'light' for a bright picture, else 'dark' (also when there is no readable picture)."""
    try:
        import gi
        gi.require_version("GdkPixbuf", "2.0")
        from gi.repository import GdkPixbuf
        p = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, 64, 64, False)
    except Exception:
        return "dark"
    data, stride, n = p.get_pixels(), p.get_rowstride(), p.get_n_channels()
    total = 0.0
    for y in range(p.get_height()):
        for x in range(p.get_width()):
            r, g, b = data[y * stride + x * n:y * stride + x * n + 3]
            total += 0.2126 * r + 0.7152 * g + 0.0722 * b
    return "light" if total / (255 * p.get_width() * p.get_height()) > 0.55 else "dark"
