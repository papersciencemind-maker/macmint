"""The settings of Liquid Glass, as rows for a card. The desklets, the app menu and the apps' windows each keep their own."""
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk

# where they start: MIST in glass.js (tests/test_glass.py compares the two)
MIST = {"strength": 60, "blur": 45, "refraction": 60, "edge": 24, "softness": 48, "dispersion": 30, "rim": 60, "shadow": 30, "grain": 50}
FIRST = [("strength", "Layer strength", "How much of its own color the glass has · past 60 it turns into plain frosted glass"),
         ("blur", "Blur", "0 is clear glass"),
         ("refraction", "Refraction", "How far the edge bends what is behind")]
MORE = [("edge", "Edge width", None),
        ("softness", "Edge softness", "How gently the edge passes into the middle"),
        ("dispersion", "Dispersion", "Rainbow fringes along the edge"),
        ("rim", "Rim light", None),
        ("shadow", "Shadow", None),
        ("grain", "Grain", "A fine texture, as in real frosted glass")]


def clean(own):
    own = own if isinstance(own, dict) else {}
    return {k: int(max(0, min(100, own[k]))) if isinstance(own.get(k), (int, float)) else v for k, v in MIST.items()}


def mist_rows(page, own, changed, extra=None):
    """-> (rows, advanced rows). changed(values) is called at every step of a slider; extra: a second button beside Reset."""
    now, scales = clean(own), {}

    def moved(key):
        now[key] = int(scales[key].get_value())
        changed(dict(now))

    def row(key, title, sub):
        w = scales[key] = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1)
        w.set_value(now[key]); w.set_size_request(180, -1); w.set_value_pos(Gtk.PositionType.RIGHT)
        w.add_mark(MIST[key], Gtk.PositionType.BOTTOM, None)
        w.connect("format-value", lambda sc, v: f"{int(v)} %")
        w.connect("value-changed", lambda sc: moved(key))
        return page.row(title, w, sub)

    def reset(*_):
        for key, value in MIST.items():
            scales[key].set_value(value)
    buttons = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
    back = Gtk.Button(label="Reset"); back.get_style_context().add_class("mm-soft"); back.connect("clicked", reset)
    if extra:
        other = Gtk.Button(label=extra[0]); other.get_style_context().add_class("mm-soft")
        other.connect("clicked", lambda *_: extra[1](dict(now)))
        buttons.pack_start(other, False, False, 0)
    buttons.pack_start(back, False, False, 0)
    first, more = [row(*r) for r in FIRST], [row(*r) for r in MORE]
    return first, more + [page.row("Liquid Glass settings", buttons, "Reset brings back the look of Mist")]
