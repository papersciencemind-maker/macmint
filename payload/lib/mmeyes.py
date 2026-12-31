"""The eyes of the island: the pictures of eyes.json, moving, to choose from in Settings.
The island draws the same file (macmint-island@macmint/extension.js), so what is seen here is what comes."""
import functools
import json
import math
import os
import random
import time

import cairo
import gi
gi.require_version("Gtk", "3.0"); gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
PLACES = [os.path.join(HERE, "..", "..", "framedeck", "extension", "macmint-island@macmint", "eyes.json"),
          "/usr/share/cinnamon/extensions/macmint-island@macmint/eyes.json"]
SHUFFLE = "shuffle"         # other ones each time
STILL = {"x": 0.0, "y": 0.0, "sx": 1.0, "sy": 1.0, "turn": 0.0}


@functools.lru_cache(None)
def book():
    for path in PLACES:
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            continue
    return {"styles": [], "acts": {}}


def styles():
    return {s["id"]: s for s in book()["styles"]}


def colour(value, ink):
    if value == "ink":
        return (*ink, 1)
    v = [int(value[i:i + 2], 16) / 255 for i in range(1, len(value), 2)]
    return (*v, 1) if len(v) == 3 else tuple(v)


@functools.lru_cache(512)
def shape_steps(shape):
    words, steps = shape.split(), []
    while words:
        n = {"M": 2, "L": 2, "C": 6, "Z": 0, "O": 3, "E": 4, "R": 5}[words[0]]
        steps.append((words[0], [float(w) for w in words[1:n + 1]]))
        del words[:n + 1]
    return steps


def trace(cr, shape):
    """A shape of eyes.json as cairo's path."""
    cr.new_path()
    for what, v in shape_steps(shape):
        if what == "M":
            cr.move_to(*v)
        elif what == "L":
            cr.line_to(*v)
        elif what == "C":
            cr.curve_to(*v)
        elif what == "Z":
            cr.close_path()
        elif what in "OE":
            x, y, rx, ry = v if what == "E" else (*v, v[2])
            cr.new_sub_path(); cr.save(); cr.translate(x, y); cr.scale(rx, ry)
            cr.arc(0, 0, 1, 0, 2 * math.pi); cr.restore(); cr.close_path()
        else:
            x, y, w, h, r = v
            cr.new_sub_path()
            for cx, cy, start in ((x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)):
                cr.arc(cx, cy, r, math.radians(start), math.radians(start + 90))
            cr.close_path()


def paint(cr, parts, ink):
    for kind, shape, *v in parts:
        cr.save()
        trace(cr, shape)
        if kind == "glow":
            x, y, r, inner, outer = v
            g = cairo.RadialGradient(x, y, 0, x, y, r)
            g.add_color_stop_rgba(0, *colour(inner, ink)); g.add_color_stop_rgba(1, *colour(outer, ink))
            cr.set_source(g); cr.fill()
        elif kind == "fill":
            cr.set_source_rgba(*colour(v[0], ink)); cr.fill()
        else:
            if kind == "rim":               # inside the shape's edge
                cr.clip_preserve()
            cr.set_line_width(v[0] * (2 if kind == "rim" else 1))
            cr.set_line_cap(cairo.LINE_CAP_ROUND); cr.set_line_join(cairo.LINE_JOIN_ROUND)
            cr.set_source_rgba(*colour(v[1], ink)); cr.stroke()
        cr.restore()


def sides(style):
    return [0] if style.get("one") else [0, 1]


def width(style):
    return style["w"] if style.get("one") else 2 * style["w"] + style["gap"]


def draw(cr, style, ink=(1, 1, 1), look=(0, 0), moved=None):
    """The pair around 0,0. look: where the pupils are, -1 to 1; moved: {("eye"|"pupil", side): {x, y, sx, sy, turn}}."""
    for side in sides(style):
        cr.save()
        if not style.get("one"):
            cr.translate((side - 0.5) * (style["w"] + style["gap"]), 0)
        eye, pupil = ({**STILL, **(moved or {}).get((part, side), {})} for part in ("eye", "pupil"))
        size, mirror = (style.get("size") or [1, 1])[side], -1 if style.get("flip") and side == 0 else 1
        cr.translate(eye["x"], eye["y"] + 0.05 * style["h"]); cr.rotate(math.radians(eye["turn"]))
        cr.scale(eye["sx"] * size, max(0.01, eye["sy"]) * size); cr.translate(0, -0.05 * style["h"])
        cr.save(); cr.scale(mirror, 1); paint(cr, style["ball"], ink); cr.restore()
        rest = (style.get("rest") or [[0, 0], [0, 0]])[side]
        cr.save()
        cr.translate(rest[0] + pupil["x"] + look[0] * style["reach"][0], rest[1] + pupil["y"] + look[1] * style["reach"][1])
        cr.rotate(math.radians(pupil["turn"])); paint(cr, style["pupil"], ink); cr.restore()
        cr.scale(mirror, 1); paint(cr, style.get("lid") or [], ink)
        cr.restore()


class Act:
    """One of the things the eyes do, as it goes on."""
    def __init__(self, style, name=None):
        act = book()["acts"][name or random.choice(style["acts"])]
        self.steps, self.began = act["steps"], time.monotonic()
        self.stares = any(step[0] == "pupil" for step in self.steps)       # straight ahead meanwhile, or they would leave the eye
        self.who = [random.choice(sides(style))] if act.get("one") else sides(style)

    def now(self):
        """-> where everything is, or None once it is over"""
        t, at = (time.monotonic() - self.began) * 1000, {}
        for part, ms, to, wait in self.steps:
            k = 1 if t >= ms else t / ms
            k = 1 - (1 - k) ** 2
            for side in self.who:
                one = at.setdefault((part, side), dict(STILL))
                for key, value in to.items():
                    value = value[side] if isinstance(value, list) else value
                    one[key] += (value - one[key]) * k
            if t < ms + wait:
                return at
            t -= ms + wait
        return None


class Eyes(Gtk.DrawingArea):
    """A pair on a piece of the menu bar. It looks at the pointer, and blinks or does what else it can: Choice says when."""
    def __init__(self, key):
        super().__init__()
        self.key, self.act, self.look, self.seen = key, None, (0.0, 0.0), None
        self.style = styles().get(key) or random.choice(list(styles().values()))
        self.swap = time.monotonic() + 1.6
        self.set_size_request(92, 40)
        self.connect("draw", self.on_draw)

    def play(self):
        self.act = Act(self.style)

    def step(self, now, dx, dy):
        """dx, dy: from its middle to the pointer"""
        far = max(1, math.hypot(dx, dy)); pull = 0 if self.act and self.act.stares else min(1, far / 260)
        self.look = tuple(o + (g - o) * 0.4 for o, g in zip(self.look, (dx / far * pull, dy / far * pull)))
        if self.key == SHUFFLE and now > self.swap and not self.act:
            self.style = random.choice([s for s in styles().values() if s is not self.style]); self.swap = now + 1.6
        moved = self.act.now() if self.act else None
        if self.act and moved is None:
            self.act = None
        # drawn again only when it looks different: not through the waits of what it does
        reach = self.style["reach"]
        state = (self.style["id"], *(round(v * r * 2) for v, r in zip(self.look, reach)),
                 moved and [[round(v, 2) for v in one.values()] for one in moved.values()])
        if state != self.seen:
            self.seen, self.moved = state, moved
            self.queue_draw()

    moved = None

    def on_draw(self, _w, cr):
        w, h = self.get_allocated_width(), self.get_allocated_height()
        trace(cr, f"R 0 0 {w} {h} {h / 2}")
        cr.set_source_rgb(0.05, 0.05, 0.065); cr.fill()
        cr.translate(w / 2, h / 2); cr.scale(1.3, 1.3)
        draw(cr, self.style, (1, 1, 1), self.look, self.moved)


class Choice(Gtk.FlowBox):
    """All of them to pick from; picked(key) is told at once."""
    def __init__(self, key, picked):
        super().__init__(selection_mode=Gtk.SelectionMode.NONE, column_spacing=6, row_spacing=6, homogeneous=True,
                         max_children_per_line=7, min_children_per_line=3, margin_start=12, margin_end=12, margin_top=4, margin_bottom=12)
        self.buttons, self.busy = {}, True
        for one, name in [(k, s["name"]) for k, s in styles().items()] + [(SHUFFLE, "Surprise me")]:
            eyes, label = Eyes(one), Gtk.Label(label=name)
            label.get_style_context().add_class("mm-sub")
            box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
            eyes.set_halign(Gtk.Align.CENTER)
            box.pack_start(eyes, False, False, 0); box.pack_start(label, False, False, 0)
            b = self.buttons[one] = Gtk.ToggleButton(active=one == key)
            b.get_style_context().add_class("mm-eyes"); b.set_relief(Gtk.ReliefStyle.NONE)
            b.add(box); b.eyes = eyes
            if one == SHUFFLE:
                b.set_tooltip_text("Other eyes each time the desktop is empty")
            b.connect("toggled", self.on_toggled, one, picked)
            b.connect("enter-notify-event", lambda _b, _e, eyes=eyes: eyes.act or eyes.play())
            self.add(b)
        self.timer = 0
        self.connect("map", self.run); self.connect("unmap", self.rest); self.connect("destroy", self.rest)
        for child in self.get_children():
            child.set_can_focus(False)
        self.busy = False

    def run(self, *_):
        if not self.timer:
            self.timer = GLib.timeout_add(40, self.tick)

    def rest(self, *_):
        if self.timer:
            GLib.source_remove(self.timer)
        self.timer = 0

    def tick(self):
        """One clock for all, and only for those that can be seen."""
        top, now = self.get_toplevel(), time.monotonic()
        window = top.get_window()
        if not window or window.get_state() & Gdk.WindowState.ICONIFIED:
            return True
        _w, px, py, _m = window.get_device_position(self.get_display().get_default_seat().get_pointer())
        view, seen = self.get_ancestor(Gtk.ScrolledWindow), []
        for b in self.buttons.values():
            eyes = b.eyes
            w, h = eyes.get_allocated_width(), eyes.get_allocated_height()
            if view:
                y = eyes.translate_coordinates(view, 0, 0)[1]
                if y < -h or y > view.get_allocated_height():
                    continue
            x, y = eyes.translate_coordinates(top, w // 2, h // 2)
            eyes.step(now, px - x, py - y)
            seen.append(eyes)
        # one after another: two far apart would have the whole page between them drawn again with them
        if seen and now > self.next and not any(eyes.act for eyes in seen):
            random.choice(seen).play(); self.next = now + random.uniform(0.6, 1.8)
        return True

    next = 0

    def on_toggled(self, button, key, picked):
        if self.busy:
            return
        self.busy = True
        for one, b in self.buttons.items():
            b.set_active(one == key)
        self.busy = False
        button.eyes.play()
        picked(key)
