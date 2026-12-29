"""An upgrade of the package does not reach the copies of the extensions in the home folder: bring one up to date."""
import filecmp, os, shutil

from gi.repository import Gio, GLib

HERE = os.path.dirname(os.path.abspath(__file__))


def refresh(uuid):
    """Only an extension that is already installed, and only when a file differs; then Cinnamon loads it anew."""
    source = os.path.join(HERE, "..", "extensions", uuid)
    target = os.path.join(GLib.get_user_data_dir(), "cinnamon", "extensions", uuid)
    changed = False
    try:
        if not os.path.isdir(target):
            return
        for name in os.listdir(source):
            old = os.path.join(target, name)
            if not os.path.exists(old) or not filecmp.cmp(os.path.join(source, name), old, shallow=False):
                shutil.copyfile(os.path.join(source, name), old)
                changed = True
    except OSError:
        return
    if changed:
        Gio.bus_get_sync(Gio.BusType.SESSION).call(
            "org.Cinnamon", "/org/Cinnamon", "org.Cinnamon", "ReloadXlet", GLib.Variant("(ss)", (uuid, "EXTENSION")),
            None, Gio.DBusCallFlags.NONE, 3000, None, None)
