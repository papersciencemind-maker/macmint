#!/usr/bin/env python3
"""The newest release is found when GitHub's API refuses, and a failed answer is never kept. Nothing here uses the network."""
import importlib.machinery, importlib.util, io, json, os, sys, tempfile, time, urllib.error
H = os.environ["HOME"] = tempfile.mkdtemp(prefix="mm-release-")
os.environ["XDG_CACHE_HOME"], os.environ["XDG_CONFIG_HOME"] = H + "/cache", H + "/config"
sys.dont_write_bytecode = True
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
loader = importlib.machinery.SourceFileLoader("upd", os.path.join(ROOT, "bin/macmint-update"))
upd = importlib.util.module_from_spec(importlib.util.spec_from_loader("upd", loader)); loader.exec_module(upd)
import mmrelease
bad = 0


def check(what, ok, more=""):
    global bad
    print("ok  " if ok else "BAD ", what, "" if ok else more)
    bad += not ok


R = "papersciencemind-maker/macmint"
HUB = "https://github.com/" + R
DEB = HUB + "/releases/download/v2.0.0/macmint_2.0.0_all.deb"
NOTES = "## MacMint 2.0.0\n\n- **First:** one & two > three.\n- Second.\n\n## After\nOpen it."
API = {"id": 1, "tag_name": "v2.0.0", "html_url": HUB + "/releases/tag/v2.0.0", "body": NOTES,
       "assets": [{"name": "macmint_2.0.0_all.deb", "browser_download_url": DEB, "size": 7}]}
FEED = ('<feed><entry><link href="%s/releases/tag/v2.0.0"/><content type="html">&lt;h2&gt;MacMint 2.0.0&lt;/h2&gt;\n&lt;ul&gt;\n'
        '&lt;li&gt;&lt;strong&gt;First:&lt;/strong&gt; one &amp;amp; two &amp;gt; three.&lt;/li&gt;\n&lt;li&gt;Second.&lt;/li&gt;\n'
        '&lt;/ul&gt;\n&lt;h2&gt;After&lt;/h2&gt;\n&lt;p&gt;Open it.&lt;/p&gt;</content></entry></feed>' % HUB)


class Answer(io.BytesIO):
    def __init__(self, url, data=b"", **headers):
        super().__init__(data); self.url, self.headers = url, headers
    def geturl(self):
        return self.url


asked, api, pages, feed, amd = [], True, True, True, False


def urlopen(req, timeout=None):
    url = req.full_url; asked.append((req.get_method(), url))
    if url.startswith("https://api."):
        if api:
            return Answer(url, json.dumps(API).encode())
        raise urllib.error.HTTPError(url, 403, "rate limit exceeded", {}, None)
    if not pages:
        raise urllib.error.URLError("no network")
    if url == HUB + "/releases/latest":
        return Answer(HUB + ("/releases/tag/v2.0.0" if pages is True else pages))
    if url.endswith(".atom") and feed:
        return Answer(url, FEED.encode())
    if url == (DEB.replace("_all", "_amd64") if amd else DEB):
        return Answer("https://elsewhere.example/file", **{"Content-Length": "7"})
    raise urllib.error.HTTPError(url, 404, "Not Found", {}, None)


mmrelease.urllib.request.urlopen, mmrelease.sleep = urlopen, lambda s: None
upd.current = lambda: "1.0.0"
FILE = os.path.join(upd.CACHE, "update.json")
by_api = upd.check(True)
check("the API is asked first, and only the API", len(asked) == 1 and by_api["available"] and by_api["deb_url"] == DEB, asked)
api = False
by_pages = upd.check(True)
flat = lambda v: v.replace("\n\n", "\n") if isinstance(v, str) else v       # an empty line more or less does not matter
same = [k for k in by_api if k != "ts" and flat(by_api[k]) != flat(by_pages.get(k))]
check("refused, the pages give the same answer", not same and "error" not in by_pages, [(by_api[k], by_pages.get(k)) for k in same])
check("the size of the package is known", mmrelease.latest(R)["assets"][0]["size"] == 7)
amd = True
check("a package for one kind of computer", mmrelease.latest(R)["assets"][0]["name"] == "macmint_2.0.0_amd64.deb")
amd = False; asked.clear()
check("only the version: no more than two questions", mmrelease.latest(R, whole=False)["tag_name"] == "v2.0.0" and len(asked) == 2, asked)
feed = False
check("without the notes the update is still offered", upd.check(True)["available"] and upd.check(True)["notes"] == "")
feed = True
for page in ("/releases", "/releases/tag/v2.0.0/../../x", "/login"):
    pages = page
    try:
        mmrelease.latest(R); check("no release at " + page, False)
    except RuntimeError as e:
        check("no release at %s: both reasons are said" % page, "403" in str(e) and "no release" in str(e), e)
pages = True

whole_urlopen, cut = urlopen, [1]
def once_cut(req, timeout=None):
    if cut and "api." not in req.full_url:
        cut.clear(); raise urllib.error.URLError("Temporary failure in name resolution")
    return whole_urlopen(req, timeout)
mmrelease.urllib.request.urlopen = once_cut
check("a moment without the network is tried again", upd.check(True)["available"] and not cut)
mmrelease.urllib.request.urlopen = urlopen

upd.check(True); before = open(FILE).read(); pages = False
d = upd.check(True)
check("no answer at all is said", "403" in d["error"] and not d["available"])
check("and not kept", open(FILE).read() == before)
d = json.loads(before); d["ts"] = time.time() - 7 * 3600; json.dump(d, open(FILE, "w"))
check("an older answer is used then", upd.check()["available"] and "error" not in upd.check())
pages = True; asked.clear(); upd.check(); upd.check()
check("a good answer is kept for hours", sum("api." in u for _m, u in asked) == 1, asked)
json.dump({"ts": time.time(), "current": "1.0.0", "latest": "1.0.0", "available": False, "error": "HTTP Error 403"}, open(FILE, "w"))
check("a failed answer kept by an older version is asked again", upd.check()["available"])
for rubbish in ("[]", "{", "null", '{"current": "1.0.0", "ts": "x"}'):
    open(FILE, "w").write(rubbish)
    check("a broken file does no harm: " + rubbish, upd.check()["available"])

# at login the network comes up a little later
waits, told = [], []
def sleep(s):
    global pages
    waits.append(s); pages = len(waits) >= 2
upd.time.sleep, upd.subprocess.run, upd.translator = sleep, lambda a, **k: told.append(a), lambda: (lambda x: x)
os.remove(FILE); pages = False; sys.argv = ["macmint-update", "notify"]; upd.main()
check("at login it tries again, then tells", waits == [60, 300] and len(told) == 1 and "2.0.0" in told[0][-1], (waits, told))
waits.clear(); upd.main()
check("once per version", not waits and len(told) == 1)
os.remove(FILE); os.remove(os.path.join(upd.CACHE, "notified")); pages = False; upd.time.sleep = waits.append; upd.main()
check("without a network it gives up quietly", waits == [60, 300, 900] and len(told) == 1)
print("bad:", bad); sys.exit(bool(bad))
