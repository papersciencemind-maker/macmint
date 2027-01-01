"""glass.js is one file kept in several places, and Settings starts its sliders where glass.js does."""
import glob, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "payload", "lib"))
import mmglass_ui

copies = sorted(glob.glob(os.path.join(HERE, "..", "payload", "*", "*", "glass.js")))
assert copies, "no glass.js"
texts = {open(p, encoding="utf-8").read() for p in copies}
assert len(texts) == 1, "the copies of glass.js differ: " + ", ".join(copies)
line = re.search(r"var MIST = \{(.*?)\}", texts.pop()).group(1)
assert {k: int(v) for k, v in re.findall(r"(\w+): (\d+)", line)} == mmglass_ui.MIST
assert mmglass_ui.clean({"blur": 300, "rim": "x", "other": 1}) == {**mmglass_ui.MIST, "blur": 100}
# the extension draws what the app sent: asked again, "Apply to all" would put MacMint's saved look over it (1.133.0 did)
service = open(os.path.join(HERE, "..", "payload", "extensions", "macmint-glass@macmint", "extension.js"), encoding="utf-8").read()
assert re.search(r"o\.mist = Object\.assign\(\{\}, o\.mist, \{follow: false, seen: Number\.MAX_SAFE_INTEGER\}\)", service)
print("ok")

# a signal about a place or a size may come in the middle of Cinnamon's layout: glass is moved later, by calm(), never in it
import re
for top in ("payload", "framedeck"):
    for path in glob.glob(os.path.join(HERE, "..", top, "**", "*.js"), recursive=True):
        for n, line in enumerate(open(path), 1):
            if re.search(r'"notify::(x|y|position|size|allocation)"', line) and re.search(r"(place|placePane|cull|fit|moved|shape)\(", line.split("notify::", 1)[1]):
                assert "calm(" in line, "%s:%d moves glass right in a signal" % (path, n)
print("ok: no glass is moved in the middle of a layout")
