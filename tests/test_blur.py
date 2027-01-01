#!/usr/bin/env python3
"""After the update MacMint blurs by itself: Blur Cinnamon goes, unless somebody has it do more than MacMint asked of it."""
import ast, json, os, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
if os.environ.get("MM_TEST_BUS") != "1":            # a bus, a home and a settings store of its own
    d = tempfile.mkdtemp(prefix="mm-blur-")
    os.makedirs(d + "/run", 0o700)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("XDG_", "DBUS_", "GSETTINGS_", "DCONF_"))}
    env.update(HOME=d, XDG_RUNTIME_DIR=d + "/run", XDG_DATA_DIRS="/usr/local/share:/usr/share", MM_TEST_BUS="1", MM_TEST_HOME=d,
               GSETTINGS_BACKEND="dconf", PYTHONDONTWRITEBYTECODE="1")
    code = subprocess.run(["dbus-run-session", "--", sys.executable, os.path.abspath(__file__)], env=env, timeout=70).returncode
    shutil.rmtree(d, ignore_errors=True)
    sys.exit(code)
assert os.environ["HOME"] == os.environ["MM_TEST_HOME"] and "mm-blur-" in os.environ["HOME"]
assert "/run/user" not in os.environ["DBUS_SESSION_BUS_ADDRESS"], "not on the real bus"
H = os.environ["HOME"]
SNAP = os.path.join(HERE, "..", "payload", "lib", "mmsnap.py")
BLUR, GAP, GLASS, OTHER = "BlurCinnamon@klangman", "macmint-tilegap@macmint", "macmint-glass@macmint", "blur@glassdeck"
PANEL = "transparent-panels@germanfr"
KEY = ("org.cinnamon", "enabled-extensions")
THEIRS, OURS = f"{H}/.config/cinnamon/spices/{BLUR}/{BLUR}.json", H + "/.config/macmint/blur.json"
COPY = f"{H}/.local/share/cinnamon/extensions/{BLUR}"
bad = 0


def check(what, ok, have=""):
    global bad
    bad += not ok
    print("ok  " if ok else "BAD ", what, "" if ok else have)


def enabled():
    have = ast.literal_eval(subprocess.check_output(["gsettings", "get", *KEY], text=True).replace("@as ", ""))
    return [e for e in have if e != PANEL]


def start(extensions, parts=("popup", "overview", "expo", "appswitcher"), flag=None, panel=True):
    shutil.rmtree(H + "/.config/macmint", ignore_errors=True)
    shutil.rmtree(H + "/.local/state", ignore_errors=True)
    os.makedirs(H + "/.config/macmint"); os.makedirs(os.path.dirname(THEIRS), exist_ok=True); os.makedirs(COPY, exist_ok=True)
    os.makedirs(f"{H}/.local/share/cinnamon/extensions/{GLASS}", exist_ok=True)
    names = ("popup", "overview", "expo", "appswitcher", "window", "panels", "desklet")
    json.dump({**{f"enable-{n}-effects": {"value": n in parts} for n in names}, "popup-applet-menu-effects": {"value": True},
               "enable-popup-override": {"value": True}, "head": "x"}, open(THEIRS, "w"))
    if flag is not None:
        json.dump({"on": flag, "moved": True}, open(OURS, "w"))
    subprocess.run(["gsettings", "set", *KEY, repr(extensions + [PANEL] * panel)], check=True)


def run(*command):
    return subprocess.run([sys.executable, SNAP, *command], check=True, capture_output=True, text=True).stdout


def ours():
    return json.load(open(OURS))["on"] if os.path.exists(OURS) else None


def theirs():
    return {k[7:-8] for k, v in json.load(open(THEIRS)).items() if k.endswith("-effects") and k.startswith("enable-") and v["value"]}


start([GAP, BLUR, OTHER]); said = run("refresh")
check("the usual desktop: Blur Cinnamon goes, MacMint blurs", set(enabled()) == {GAP, OTHER} and ours() is True and "replaced " + BLUR in said, (enabled(), ours(), said))
run("refresh"); check("  a second time: nothing changes", set(enabled()) == {GAP, OTHER} and ours() is True)
run("uninstall"); check("  its copy goes when MacMint goes", not os.path.exists(COPY))
start([GAP, OTHER]); run("refresh"); check("the blur was off: it stays off", ours() is False and set(enabled()) == {GAP, OTHER}, ours())
start([GAP, BLUR], ("popup", "overview", "window")); run("refresh")
check("windows blurred too: kept for them, not done twice", BLUR in enabled() and ours() is True and theirs() == {"window"}, (enabled(), theirs()))
json.dump({**json.load(open(THEIRS)), "enable-popup-effects": {"value": True}}, open(THEIRS, "w")); run("refresh")
check("  what is chosen there later is left alone", theirs() == {"window", "popup"}, theirs())
start([BLUR, OTHER]); run("refresh"); check("not MacMint's desktop: nothing is touched", enabled() == [BLUR, OTHER] and ours() is None and len(theirs()) == 4, (enabled(), ours()))
start([GAP, BLUR]); run("blur", "off"); check("Apply with the blur off", ours() is False and enabled() == [GAP], (ours(), enabled()))
run("blur", "on"); check("  and on", ours() is True and enabled() == [GAP])
start([GAP, BLUR], flag=True); run("blur", "on"); check("switched on again by hand: left alone", BLUR in enabled())
open(THEIRS, "w").write("{"); os.remove(OURS); run("refresh"); check("its settings cannot be read", BLUR not in enabled() and ours() is True, enabled())
for name, old, want in (("with the blur on", [GAP, BLUR], True), ("with the blur off", [GAP], False)):
    start([GAP, BLUR]); d = tempfile.mkdtemp(dir=H)
    subprocess.run(["gsettings", "set", *KEY, repr(old + [PANEL])], check=True)
    run("save", d); open(d + "/cinnamon.ini", "w").write(f"[/]\nenabled-extensions={old + [PANEL]}\n")
    start([GAP], flag=not want)
    for step in ("unload", "files", "settings"):
        run(step, d)
    run("refresh"); check("back to an older look " + name, enabled() == [GAP] and ours() is want, (enabled(), ours()))
start([GAP, BLUR], panel=False); run("refresh")
check("transparent panel off: Blur Cinnamon goes on for now", enabled() == [GAP, BLUR] and ours() is None, (enabled(), ours()))
json.dump({"on": False}, open(OURS, "w")); run("blur", "off")       # the switch of Settings, then Apply
check("  the switch off, and Apply: it goes", enabled() == [GAP] and ours() is False, (enabled(), ours()))
start([GAP]); json.dump({"on": False}, open(OURS, "w")); run("refresh"); check("from 1.145.0: stays as chosen", ours() is False and enabled() == [GAP], ours())
print("bad:", bad)
sys.exit(bool(bad))
