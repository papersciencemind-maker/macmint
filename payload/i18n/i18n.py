"""Translations for MacMint Settings. English is what the code says; other languages are looked up in strings.txt
as text reaches a widget, so the pages need no changes of their own."""
import os, re
from gi.repository import Gtk

LANGUAGES = [("en", "English"), ("vi", "Tiếng Việt"), ("ja", "日本語"), ("zh", "中文（简体）"), ("ko", "한국어")]
PREF = os.path.expanduser("~/.config/macmint/language")
_exact, _upper, _patterns, _prefixes, _suffixes = {}, {}, [], [], []


def current():
    try:
        code = open(PREF).read().strip()
    except OSError:
        code = "en"
    return code if code in dict(LANGUAGES) else "en"


def save(code):
    os.makedirs(os.path.dirname(PREF), exist_ok=True)
    open(PREF, "w").write(code + "\n")


def entries():
    text = open(os.path.join(os.path.dirname(__file__), "strings.txt"), encoding="utf-8").read()
    lines = [l for l in text.split("\n") if not l.startswith("#")]
    block = []
    for l in lines + [""]:
        if l:
            block.append(l.replace("\\n", "\n"))
        elif block:
            yield block
            block = []


def load(code):
    for d in (_exact, _upper):
        d.clear()
    del _patterns[:], _prefixes[:], _suffixes[:]
    if code == "en":
        return
    col = [c for c, _ in LANGUAGES].index(code)
    for e in entries():
        en, tr = e[0], e[col]
        if en.startswith(" "):   # a tail added to another message
            _suffixes.append((en, tr))
        elif "{}" in en:
            _patterns.append((re.compile("^" + "(.*?)".join(map(re.escape, en.split("{}"))) + "$", re.S), tr))
        elif en.endswith((": ", ":\n")):
            _prefixes.append((en, tr))
        else:
            _exact[en] = tr
            _upper[en.upper()] = tr


def tr(s):
    if not _exact or not isinstance(s, str) or not s:
        return s
    if s in _exact:
        return _exact[s]
    if s == s.upper() and s in _upper:   # section headings are written in capitals
        return _upper[s].upper()
    for en, t in _suffixes:
        if s.endswith(en):
            return tr(s[:-len(en)]) + t
    for rx, t in _patterns:
        m = rx.match(s)
        if m:
            return t.format(*[tr(g) for g in m.groups()])
    for en, t in _prefixes:
        if s.startswith(en):
            return t + s[len(en):]
    return s


def _wrap(cls, name, positions=(), keywords=()):
    """Translate the text arguments (by position after self, or by keyword) of cls.name."""
    old = getattr(cls, name)

    def new(*a, **k):
        a = list(a)
        for i in positions:
            if i < len(a):
                a[i] = tr(a[i])
        for key in keywords:
            if key in k:
                k[key] = tr(k[key])
        return old(*a, **k)
    setattr(cls, name, new)


def install():
    """Call once, before any widget is made."""
    load(current())
    if not _exact:
        return
    _wrap(Gtk.Label, "__init__", (1,), ("label",))
    for m in ("set_text", "set_label"):
        _wrap(Gtk.Label, m, (1,))
    _wrap(Gtk.Button, "__init__", (1,), ("label", "tooltip_text"))
    _wrap(Gtk.Button, "set_label", (1,))
    _wrap(Gtk.Widget, "set_tooltip_text", (1,))
    _wrap(Gtk.Entry, "__init__", (), ("placeholder_text",))
    _wrap(Gtk.Entry, "set_placeholder_text", (1,))
    _wrap(Gtk.SearchEntry, "__init__", (), ("placeholder_text",))
    _wrap(Gtk.ComboBoxText, "append", (2,))
    _wrap(Gtk.ComboBoxText, "append_text", (1,))
    _wrap(Gtk.Dialog, "__init__", (), ("title",))
    _wrap(Gtk.Dialog, "add_button", (1,))
    _wrap(Gtk.MessageDialog, "__init__", (), ("text", "secondary_text", "title"))
    _wrap(Gtk.MessageDialog, "format_secondary_text", (1,))
    _wrap(Gtk.FileFilter, "set_name", (1,))
    old_add = Gtk.Dialog.add_buttons
    Gtk.Dialog.add_buttons = lambda self, *a: old_add(self, *[tr(x) if i % 2 == 0 else x for i, x in enumerate(a)])
    for factory in ("new_with_label_from_widget",):
        old = getattr(Gtk.RadioButton, factory)
        setattr(Gtk.RadioButton, factory, staticmethod(lambda group, label, old=old: old(group, tr(label))))
    old_link = Gtk.LinkButton.new_with_label
    Gtk.LinkButton.new_with_label = staticmethod(lambda uri, label: old_link(uri, tr(label)))
