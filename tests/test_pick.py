"""Choosing files from MacMint's own windows: what is asked of the file chooser with pictures, what becomes of its answers,
and the choice of the glass round the windows. Runs on a bus and in a home of its own."""
import json, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
if "MM_PICK_TEST" not in os.environ:
    with tempfile.TemporaryDirectory() as home:
        env = {**os.environ, "HOME": home, "XDG_CONFIG_HOME": home + "/.config", "GSETTINGS_BACKEND": "memory", "MM_PICK_TEST": home}
        with open(home + "/bus.conf", "w") as f:         # a bus that starts no programs: an installed MacMint would answer
            f.write("""<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
"http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd"><busconfig><type>session</type><listen>unix:tmpdir=/tmp</listen>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>""")
        sys.exit(subprocess.run(["dbus-run-session", "--config-file=" + home + "/bus.conf", "--", sys.executable, os.path.abspath(__file__)], env=env).returncode)
assert os.environ["HOME"] == os.environ["MM_PICK_TEST"]
sys.path.insert(0, os.path.join(HERE, "..", "payload", "lib"))
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gio, GLib, Gtk
import mmglass_ui, mmpick

asked, answers = [], []
XML = """<node><interface name="org.freedesktop.impl.portal.FileChooser"><method name="OpenFile">
<arg type="o" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/>
<arg type="a{sv}" direction="in"/><arg type="u" direction="out"/><arg type="a{sv}" direction="out"/></method></interface></node>"""


def called(_bus, _who, _path, _face, _method, given, invocation):
    asked.append(given.unpack())
    code, uris = answers.pop(0)
    invocation.return_value(GLib.Variant("(ua{sv})", (code, {"uris": GLib.Variant("as", uris)})))


bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
bus.register_object(mmpick.PATH, Gio.DBusNodeInfo.new_for_xml(XML).interfaces[0], called, None, None)
plain = []
mmpick.plain = lambda *a: plain.append(a) or ["/plain"]
home = os.environ["HOME"]

assert not mmpick.wanted()
assert mmpick.choose(None, "A", "Open") == ["/plain"] and not asked, "switched off, GTK's is used"
os.makedirs(os.path.dirname(mmpick.CHOICE))
with open(mmpick.CHOICE, "w") as f:
    f.write("[preferred]\norg.freedesktop.impl.portal.FileChooser=macmint-filechooser;macmint\n")
assert mmpick.wanted()
assert mmpick.choose(None, "A", "Open") == ["/plain"] and len(plain) == 2, "nobody answers under that name: GTK's again"
Gio.bus_own_name_on_connection(bus, mmpick.NAME, Gio.BusNameOwnerFlags.NONE, None, None)

answers.append((0, ["file:///a%20b/%E1%BA%A3nh.png", "file:///c.jpg"]))
assert mmpick.choose(None, "Pictures of mine", "Choose", many=True, only=mmpick.PICTURES, start=home) == ["/a b/ảnh.png", "/c.jpg"]
handle, _app, parent, title, options = asked[-1]
assert title == "Pictures of mine" and options["accept_label"] == "Choose" and options["multiple"] and not options["directory"]
assert options["filters"] == [("Pictures", [(1, "image/*")])] and bytes(options["current_folder"]) == home.encode() + b"\0"
answers.append((1, []))
assert mmpick.choose(None, "A", folder=True, only=("Archives", ["*.zip", "*.tar.gz"]), start="/not/there") == [], "cancelled is not asked again"
assert asked[-1][4]["directory"] and "current_folder" not in asked[-1][4] and asked[-1][0] != handle
assert asked[-1][4]["filters"] == [("Archives", [(0, "*.zip"), (0, "*.tar.gz")])]
answers.append((2, []))
assert mmpick.choose(None, "A") == ["/plain"], "it failed: GTK's"

assert mmglass_ui.window_glass() == {"windows": "off", "width": 10}
mmglass_ui.set_window_glass("off", 14)
assert mmglass_ui.window_glass() == {"windows": "off", "width": 14}
for wrong in ('{"windows": "some", "width": "x"}', "[]", "{", '{"width": 900}'):
    with open(mmglass_ui.FRAMES, "w") as f:
        f.write(wrong)
    now = mmglass_ui.window_glass()
    assert now["windows"] == "off" and now["width"] in (10, 24), (wrong, now)
print("ok")
