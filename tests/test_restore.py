#!/usr/bin/env python3
"""Going back to a look saved before MacMint had an extension must not switch that extension off."""
import ast, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
if os.environ.get("MM_TEST_BUS") != "1":            # a bus, a home and a settings store of its own
    d = tempfile.mkdtemp(prefix="mm-restore-")
    os.makedirs(d + "/run", 0o700)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("XDG_", "DBUS_", "GSETTINGS_", "DCONF_"))}
    env.update(HOME=d, XDG_RUNTIME_DIR=d + "/run", XDG_DATA_DIRS="/usr/local/share:/usr/share", MM_TEST_BUS="1", MM_TEST_HOME=d,
               GSETTINGS_BACKEND="dconf", PYTHONDONTWRITEBYTECODE="1")
    sys.exit(subprocess.run(["dbus-run-session", "--", sys.executable, os.path.abspath(__file__)], env=env, timeout=50).returncode)
assert os.environ["HOME"] == os.environ["MM_TEST_HOME"] and "mm-restore-" in os.environ["HOME"]
assert "/run/user" not in os.environ["DBUS_SESSION_BUS_ADDRESS"], "not on the real bus"
H = os.environ["HOME"]
SNAP = os.path.join(HERE, "..", "payload", "lib", "mmsnap.py")
GLASS, GAP, OTHER = "macmint-glass@macmint", "macmint-tilegap@macmint", "blur@glassdeck"
KEY = ("org.cinnamon", "enabled-extensions")
os.makedirs(H + "/.local/share/cinnamon/extensions/" + GLASS)


def put(v):
    subprocess.run(["gsettings", "set", *KEY, repr(v) if v else "@as []"], check=True)


def got():
    return ast.literal_eval(subprocess.check_output(["gsettings", "get", *KEY], text=True).replace("@as ", ""))


def go(now, saved, knows=False):
    put(now)
    d = tempfile.mkdtemp(dir=H)
    open(d + "/cinnamon.ini", "w").write(f"[/]\nenabled-extensions={saved or '@as []'}\n")
    if knows:
        open(d + "/knows", "w").write(GLASS + "\n")
    for step in ("unload", "settings"):
        subprocess.run([sys.executable, SNAP, step, d], check=True)
    return set(got())


bad = 0
for name, args, want in (
        ("older look, glass on now", ([GAP, OTHER, GLASS], [GAP]), {GAP, GLASS}),
        ("older look, glass switched off by the user", ([GAP, OTHER], [GAP, OTHER]), {GAP, OTHER}),
        ("older look, from a desktop without MacMint", ([OTHER], [GAP, OTHER]), {GAP, OTHER, GLASS}),
        ("newer look saved with the glass off", ([GAP, GLASS], [GAP], True), {GAP}),
        ("newer look saved with the glass on", ([GAP], [GAP, GLASS], True), {GAP, GLASS}),
        ("the desktop from before MacMint", ([GAP, GLASS], [OTHER]), {OTHER}),
        ("nothing switched on before MacMint", ([GAP, GLASS], []), set())):
    have = go(*args)
    ok = have == want
    bad += not ok
    print("PASS" if ok else "FAIL", name, "" if ok else (have, want))
sys.exit(bool(bad))
