#!/usr/bin/env python3
"""What is new: shown once per version, closed by its button or after a week; the notes of a release as plain text."""
import importlib.machinery, importlib.util, json, os, sys, tempfile
H = os.environ["HOME"] = tempfile.mkdtemp(prefix="mm-news-")
sys.dont_write_bytecode = True
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
for d in ("lib", "i18n"):
    sys.path.insert(0, os.path.join(ROOT, "payload", d))
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk
import mmnews, i18n
bad = 0


def check(what, ok, more=""):
    global bad
    print("ok  " if ok else "BAD ", what, "" if ok else more)
    bad += not ok


DAY, t = 86400, 1_000_000_000
new, old = ("9.2.0", [("A", "a", "theme")], [("app", "App", "1.5", "b"), ("none", "None", "1", "c"), ("older", "Older", "3", "d")]), ("9.0.0", [("B", "b", None)], [])
real, mmnews.NEWS = mmnews.NEWS, [new, old]
check("its own version", mmnews.current("9.2.0", t) is new and mmnews.current("9.2.3", t) is new)
check("an older version has the older card", mmnews.current("9.1.9", t) is old)
check("none for a version before all", mmnews.current("8.9", t) is None)
check("unread until it was on the screen", mmnews.unread(new) and mmnews.seen(new, t) and not mmnews.unread(new) and not mmnews.seen(new, t + 9))
check("there for a week", mmnews.current("9.2.0", t + 6.9 * DAY) is new and mmnews.current("9.2.0", t + 7.1 * DAY) is None)
mmnews.close(new)
check("closed stays closed, also after a small fix", mmnews.current("9.2.0", t) is None and mmnews.current("9.2.1", t) is None)
mmnews.NEWS = [("9.3.0", [], []), new]
check("the next version has its own", mmnews.current("9.3.0", t) is mmnews.NEWS[0])
for rubbish in ("[]", "{", '{"version": 3, "since": "x"}', '{"version": "9.2.0", "since": null}'):
    open(mmnews.STATE, "w").write(rubbish)
    check("a broken file does no harm: " + rubbish, mmnews.current("9.2.0", t) is new)


class Win:                              # what the card asks of the Settings window
    went, told = None, 0
    def row(self, title, widget=None, sub=None):
        b = Gtk.Box(); b.title = title; b.add(widget or Gtk.Label(label=sub)); return b
    def card(self, box, rows):
        self.rows = rows; [box.add(r) for r in rows]
    def app_version(self, package):
        return {"app": "1.10", "older": "2.9"}.get(package, "")
    def go(self, page):
        self.went = page
    def news_told(self):
        self.told += 1


os.remove(mmnews.STATE); win, box = Win(), Gtk.Box()
whole = mmnews.card(win, box, new)
check("only apps that are there and new enough", [r.title for r in win.rows] == ["A", "App 1.10"], [r.title for r in win.rows])
win.rows[0].get_children()[0].clicked()
check("Show opens the page", win.went == "theme")
whole.close.clicked()
check("closing takes it away at once", not box.get_children() and win.told == 1 and json.load(open(mmnews.STATE)).get("closed"))

mmnews.NEWS = real
pages = open(ROOT + "/bin/macmint-settings", encoding="utf-8").read()
check("every page it opens is there", all(p is None or f'("{p}", "' in pages for _v, items, _a in real for _t, _w, p in items))
words = {w for _v, items, apps in real for w in [x for i in items for x in i[:2]] + [a[3] for a in apps]} | {"What's new", "All changes", "Show", "Close", "This card goes away by itself after a week."}
known = [e for e in i18n.entries() if len(e) == 5]
check("every word is translated", words <= {e[0] for e in known}, words - {e[0] for e in known})
i18n.load("vi")
check("the line above the pages is translated", i18n.tr("MacMint 1.2.3 is installed. See what's new.") == "Đã cài MacMint 1.2.3. Xem có gì mới.")

loader = importlib.machinery.SourceFileLoader("up", ROOT + "/bin/macmint-update")
up = importlib.util.module_from_spec(importlib.util.spec_from_loader("up", loader)); loader.exec_module(up)
text = up.plain("## MacMint 9\n\n![pic](https://x/y.jpg)\n\n- **Bold** and `code`, [a link](https://x)\n  - inner\n\n<details><summary>vi</summary>\n\n- xin\n</details>\n")
check("release notes as plain text", text == "MacMint 9\n\n• Bold and code, a link\n  • inner", repr(text))
check("long notes end at a whole line", up.plain("one line\n" * 300).endswith("one line\n…") and len(up.plain("one line\n" * 300)) < 950)
print("all good" if not bad else f"{bad} bad")
sys.exit(bool(bad))
