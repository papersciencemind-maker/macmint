"""The settings of Liquid Glass, as rows for a card, and the page Liquid Glass of MacMint Settings: the look that the
desklets, the app menu and the apps' windows follow, each unless it was given settings of its own."""
import json, math, os, time
import cairo
import gi
gi.require_version("Gtk", "3.0"); gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, Gio, GLib, Gtk, Pango, PangoCairo
import liquid

# where they start: MIST in glass.js (tests/test_glass.py compares the two)
MIST, clean = liquid.MIST, liquid.clean
FIRST = [("strength", "Layer strength", "How much of its own color the glass has · past 60 it turns into plain frosted glass"),
         ("blur", "Blur", "0 is clear glass"),
         ("refraction", "Refraction", "How far the edge bends what is behind")]
MORE = [("edge", "Edge width", None),
        ("softness", "Edge softness", "How gently the edge passes into the middle"),
        ("dispersion", "Dispersion", "Rainbow fringes along the edge"),
        ("rim", "Rim light", None),
        ("shadow", "Shadow", None),
        ("grain", "Grain", "A fine texture, as in real frosted glass")]



def scales_for(page, now, moved):
    """-> (rows, advanced rows, {key: slider}); moved(key, value) at every step."""
    scales = {}

    def row(key, title, sub):
        w = scales[key] = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1)
        w.set_value(now[key]); w.set_size_request(180, -1); w.set_value_pos(Gtk.PositionType.RIGHT)
        w.add_mark(MIST[key], Gtk.PositionType.BOTTOM, None)
        w.connect("format-value", lambda sc, v: f"{int(v)} %")
        w.connect("value-changed", lambda sc: moved(key, int(sc.get_value())))
        return page.row(title, w, sub)
    return [row(*r) for r in FIRST], [row(*r) for r in MORE], scales


def soft_button(label, action):
    b = Gtk.Button(label=label); b.get_style_context().add_class("mm-soft")
    b.connect("clicked", lambda *_: action())
    return b


def wanted(row):
    """Is this row of mist_rows() needed? The sliders are not while MacMint's look is followed."""
    return not getattr(row, "follow", None) or not row.follow.get_active()


def mist_rows(page, own, changed, extra=None):
    """-> (rows, advanced rows). changed(values) is called at every change, with "follow" and "seen" (see liquid.py) among
    them; extra: a second button beside Reset."""
    now = {**clean(own), **liquid.chosen(liquid.follows(own))}
    follow = Gtk.Switch(active=now["follow"])

    def moved(key, value):
        now[key] = value
        now.update(liquid.chosen(False))
        changed(dict(now))
    first, more, scales = scales_for(page, now, moved)
    buttons = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
    if extra:
        buttons.pack_start(soft_button(extra[0], lambda: extra[1](dict(now))), False, False, 0)
    buttons.pack_start(soft_button("Reset", lambda: [scales[k].set_value(v) for k, v in MIST.items()]), False, False, 0)
    more.append(page.row("Liquid Glass settings", buttons, "Reset brings back the look of Mist"))

    def followed(*_):
        now.update(liquid.chosen(follow.get_active()))
        for r in first + more:
            page.vis(r, wanted(r))
        changed(dict(now))
    for r in first + more:
        r.follow = follow
        page.vis(r, wanted(r))
    follow.connect("notify::active", followed)
    return [page.row("Follow MacMint", follow, "The look set on the Liquid Glass page · off: settings of its own")] + first, more


# ---- the page

def store(values, everywhere):
    """Keep it for whoever follows MacMint; everywhere: those with settings of their own follow again (see liquid.py)."""
    applied = max(int(time.time()), liquid.common()[1] + 1) if everywhere else liquid.common()[1]
    os.makedirs(os.path.dirname(liquid.COMMON), exist_ok=True)
    with open(liquid.COMMON + ".new", "w") as f:
        json.dump({**clean(values), "applied": applied}, f)
    os.replace(liquid.COMMON + ".new", liquid.COMMON)


FRAMES = os.path.join(GLib.get_user_config_dir(), "macmint", "window-glass.json")        # read by macmint-glass
GLASS = "macmint-glass@macmint"


def window_glass():
    """The frames of glass round the windows: {"windows": off, active or all, "width"}"""
    try:
        with open(FRAMES, encoding="utf-8") as f:
            saved = json.load(f)
    except (OSError, ValueError):
        saved = {}
    saved = saved if isinstance(saved, dict) else {}
    wide = saved.get("width")
    return {"windows": saved["windows"] if saved.get("windows") in ("active", "all") else "off",
            "width": int(max(4, min(24, wide))) if isinstance(wide, (int, float)) else 10}


def set_window_glass(windows, width):
    os.makedirs(os.path.dirname(FRAMES), exist_ok=True)
    with open(FRAMES + ".new", "w") as f:
        json.dump({"windows": windows, "width": width}, f)
    os.replace(FRAMES + ".new", FRAMES)
    desktop = Gio.Settings.new("org.cinnamon")
    on = desktop.get_strv("enabled-extensions")
    if windows != "off" and GLASS not in on:            # it draws them
        desktop.set_strv("enabled-extensions", on + [GLASS])
        Gio.Settings.sync()


ISLAND = "macmint-island@macmint"           # the Dashboard without Halo's frame


def island():
    return ISLAND in Gio.Settings.new("org.cinnamon").get_strv("enabled-extensions")


def set_island(on):
    desktop = Gio.Settings.new("org.cinnamon")
    others = [e for e in desktop.get_strv("enabled-extensions") if e != ISLAND]
    desktop.set_strv("enabled-extensions", others + [ISLAND] * on)
    Gio.Settings.sync()


def users():
    """Who shows Liquid Glass now -> [(name, follows MacMint?)]"""
    def read(*path):
        try:
            with open(os.path.join(GLib.get_user_config_dir(), *path), encoding="utf-8") as f:
                found = json.load(f)
        except (OSError, ValueError):
            found = {}
        return found if isinstance(found, dict) else {}
    out = []
    dock, deck, media, menu = (read("wavedock", "config.json"), read("glassdeck", "config.json"),
                               read("media-deck", "config.json"), read("macmint", "launcher.json"))
    if dock.get("theme") == "liquid":
        out.append(("WaveDock", liquid.follows({k[7:]: v for k, v in dock.items() if k.startswith("liquid_")})))
    if deck.get("mode") == "liquid":
        out.append(("GlassDeck", liquid.follows(deck.get("liquid"))))
    if media.get("style") == "liquid":
        out.append(("Media Deck", liquid.follows(media.get("liquid"))))
    if menu.get("style") == "mist" and menu.get("mode") != "mint":
        out.append(("App menu", liquid.follows(menu.get("mist"))))
    items = read("macmint", "desklets.json").get("items")
    placed = [e.split(":")[1] for e in Gio.Settings.new("org.cinnamon").get_strv("enabled-desklets") if e.startswith("macmint-desklet@macmint:")]
    for ident, item in items.items() if isinstance(items, dict) else ():
        if ident in placed and isinstance(item, dict) and item.get("look") == "mist":
            out.append(("Desklet", liquid.follows(item.get("mist"))))
    bar, board = read("macmint", "panelbg.json"), read("framedeck", "dashboard.json")
    shapes = bar.get("shape") == "islands" and bar.get("islands_glass") is True and bar.get("islands_frost") is not True and read("macmint", "config.json").get("preset") != "frame"
    look = board.get("island_look") or ("bar" if board.get("island_glass") is False else "glass")
    if island() and (look == "glass" or look == "bar" and shapes):
        out.append(("Island", True))
    if shapes:
        out.append(("Menu bar", True))
    if read("macmint", "popups.json").get("style") == "mist":
        out.append(("Menus", True))
    if window_glass()["windows"] != "off":
        out.append(("Windows", True))
    return out


def outline(cr, x, y, w, h, corner, power, grow=0):
    """A shape as glass.js cuts it: corners of that length along a curve of that power."""
    x, y, w, h, r = x - grow, y - grow, w + 2 * grow, h + 2 * grow, corner + grow
    r = min(r, w / 2, h / 2)
    q = [(math.cos(t) ** (2 / power), math.sin(t) ** (2 / power)) for t in (math.pi / 2 * min(i / 12, 0.99999) for i in range(13))]
    cr.new_sub_path()
    for c, s in reversed(q):
        cr.line_to(x + w - r + r * c, y + r - r * s)
    for c, s in q:
        cr.line_to(x + w - r + r * c, y + h - r + r * s)
    for c, s in reversed(q):
        cr.line_to(x + r - r * c, y + h - r + r * s)
    for c, s in q:
        cr.line_to(x + r - r * c, y + r - r * s)
    cr.close_path()


class Preview(Gtk.DrawingArea):
    """Real glass: a hole in this window, in which Cinnamon draws a piece of the wallpaper with three panes over it."""
    TALL = 230

    def __init__(self, page, values, dark):
        super().__init__()
        self.page, self.values, self.dark = page, values, dark
        self.set_size_request(-1, self.TALL)
        self.glass = liquid.LiquidGlass(self.queue_draw)
        # painted on the window itself: what scrolls comes from a store of its own, laid over the window's background
        page.connect_after("draw", self.paint)
        self.connect("unmap", lambda *_: self.glass.hide(page))
        page.connect_after("size-allocate", self.keep_open)
        page.connect_after("style-updated", self.keep_open)

    def keep_open(self, *_):
        """GTK says of a window with a plain background that nothing shows through: not so where the hole is."""
        gdk = self.page.get_window()
        if gdk is None:
            return
        whole = cairo.Region(cairo.RectangleInt(0, 0, gdk.get_width(), gdk.get_height()))
        if self.live():
            x, y = self.translate_coordinates(self.page, 0, 0) or (0, 0)
            whole.subtract(cairo.RectangleInt(int(x), int(y), self.get_allocated_width(), self.get_allocated_height()))
        gdk.set_opaque_region(whole)

    def live(self):
        visual = self.page.get_screen().get_rgba_visual()
        return self.get_mapped() and self.glass.ready and self.glass.version >= 3 and visual is not None and self.page.get_visual() == visual

    def shapes(self, w, h):
        k = min(1.0, (w - 48) / 560)
        side, bar, gap = 124 * k, 248 * k, 32 * k
        x, middle = (w - 2 * side - bar - 2 * gap) / 2, h / 2
        return k, [dict(x=x, y=middle - side / 2, w=side, h=side, corner=side / 2, power=2),
                   dict(x=x + side + gap, y=middle - side / 2, w=side, h=side, corner=30 * 1.5 * k, power=3),
                   dict(x=x + 2 * (side + gap), y=middle - 34 * k, w=bar, h=68 * k, corner=34 * k, power=2)]

    def paint(self, _w, cr):
        if not self.get_mapped():
            return False
        w, h = self.get_allocated_width(), self.get_allocated_height()
        x, y = self.translate_coordinates(self.page, 0, 0)
        roll = self.get_ancestor(Gtk.ScrolledWindow)           # only what is scrolled into view
        top = roll.translate_coordinates(self.page, 0, 0)[1] if roll else 0
        foot = top + roll.get_allocated_height() if roll else self.page.get_allocated_height()
        clip = (x, max(y, top), w, max(1, min(y + h, foot) - max(y, top)))
        k, shapes = self.shapes(w, h)
        live, look, dark = self.live(), self.values, self.dark()
        self.keep_open()
        cr.save()
        cr.rectangle(*clip)
        cr.clip()
        cr.translate(x, y)
        outline(cr, 0, 0, w, h, 18, 3)
        cr.clip()
        if live:
            cr.set_operator(cairo.OPERATOR_CLEAR)
            cr.paint()
            cr.set_operator(cairo.OPERATOR_OVER)
            self.glass.show(self.page, 0, 0, 0, 0, 1, dark=dark, mist={**look, "follow": False, "seen": 1 << 40}, clip=clip,
                            scene=dict(x=x, y=y, w=w, h=h, panes=[{**s, "x": s["x"] + x, "y": s["y"] + y} for s in shapes]))
        else:
            g = cairo.LinearGradient(0, 0, w, h)
            for at, c in ((0, (0.16, 0.35, 0.62)), (0.5, (0.55, 0.30, 0.60)), (1, (0.90, 0.52, 0.36))):
                g.add_color_stop_rgb(at, *c)
            cr.set_source(g); cr.paint()
        # the shadow, outside the glass
        cr.save()
        cr.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
        cr.rectangle(-50, -50, w + 100, h + 100)
        for s in shapes:
            outline(cr, **s)
        cr.clip()
        for s in shapes:
            for i in range(1, 15):
                outline(cr, **{**s, "y": s["y"] + 4}, grow=i)
                cr.set_source_rgba(0, 0, 0, 0.024 * (1 - i / 15) * look["shadow"] / 30)
                cr.fill()
        cr.restore()
        if not live:
            for s in shapes:
                outline(cr, **s)
                cr.set_source_rgba(*((0.1, 0.13, 0.12) if dark else (0.96, 0.97, 0.98)), 0.2 + 0.5 * look["strength"] / 100)
                cr.fill_preserve()
                cr.set_source_rgba(1, 1, 1, 0.6 * look["rim"] / 100); cr.set_line_width(1.2); cr.stroke()
        self.letters(cr, shapes, k, (1, 1, 1) if dark else (0.11, 0.11, 0.12))
        cr.restore()
        return False

    def letters(self, cr, shapes, k, ink):
        """What stands on it, to see how well it can be read: a clock, the weather, a line of text."""
        ball, square, bar = shapes
        cx, cy = ball["x"] + ball["w"] / 2, ball["y"] + ball["h"] / 2
        cr.set_source_rgb(*ink); cr.set_line_cap(cairo.LINE_CAP_ROUND)
        for i in range(12):
            a = math.pi / 6 * i
            cr.set_line_width((3 if i % 3 == 0 else 1.6) * k)
            cr.move_to(cx + 44 * k * math.cos(a), cy + 44 * k * math.sin(a)); cr.line_to(cx + 48 * k * math.cos(a), cy + 48 * k * math.sin(a))
            cr.stroke()
        for a, far, thick in ((-2.6, 24, 4.4), (-0.95, 36, 3.4)):
            cr.set_line_width(thick * k); cr.move_to(cx, cy); cr.line_to(cx + far * k * math.cos(a), cy + far * k * math.sin(a)); cr.stroke()

        def words(text, size, bold, x, y, alpha=1.0):
            t = self.create_pango_layout(text)
            font = self.get_style_context().get_font(Gtk.StateFlags.NORMAL).copy()
            font.set_absolute_size(size * k * Pango.SCALE); font.set_weight(700 if bold else 500); t.set_font_description(font)
            tw, th = t.get_pixel_size()
            cr.move_to(x - tw / 2, y - th / 2); cr.set_source_rgba(*ink, alpha); PangoCairo.show_layout(cr, t)
        sx, sy = square["x"] + square["w"] / 2, square["y"] + square["h"] / 2
        words("24°", 38, True, sx + 3 * k, sy - 9 * k); words("Sunny", 14, False, sx, sy + 26 * k, 0.8)
        words("Liquid Glass", 19, True, bar["x"] + bar["w"] / 2, bar["y"] + bar["h"] / 2)


class GlassPage:
    def page_glass(self):
        box = self.page("Liquid Glass")
        saved = dict(liquid.common()[0])
        now = dict(saved)
        what = Gtk.Label(label="One look for everything of Liquid Glass: the desklets, the app menu, WaveDock, GlassDeck and Media Deck", xalign=0, wrap=True)
        what.get_style_context().add_class("mm-sub"); box.pack_start(what, False, False, 0)
        self.section(box, "Preview")
        kind, get_kind, kinds = self.segmented([("dark", "Dark"), ("light", "Light")], "dark" if self.mode_choice() != "light" else "light")
        view = self.glass_view = Preview(self, now, lambda: get_kind() == "dark")
        for b in kinds.values():
            b.connect("toggled", lambda *_: view.queue_draw())
        box.pack_start(view, False, False, 0)
        line = Gtk.Box(spacing=8); line.pack_start(kind, False, False, 0); box.pack_start(line, False, False, 0)
        state = Gtk.Label(xalign=0, wrap=True, max_width_chars=70); state.get_style_context().add_class("mm-sub")

        def tell():
            back.set_sensitive(now != saved)
            names, own = {}, 0
            for name, follows in users():
                names.setdefault((name, follows), 0)
                names[name, follows] += 1
                own += not follows
            t = i18n_tr
            listed = " · ".join("%s%s (%s)" % (t(name), " ×%d" % n if n > 1 else "", t("follows") if follows else t("own settings"))
                                for (name, follows), n in names.items())
            state.set_text(listed or t("Nothing uses Liquid Glass now"))

        def moved(key, value):
            now[key] = value
            view.queue_draw()
            if not wait:            # everything that follows takes it up as the slider moves
                wait.append(GLib.timeout_add(40, put))
        wait = []

        def put(everywhere=False):
            for source in wait[:] if everywhere else []:
                GLib.source_remove(source)
            wait.clear()
            store(now, everywhere)
            tell()
            if everywhere:
                GLib.idle_add(lambda: self.desklet_fill() and False)       # their switches follow
            return False
        first, more, scales = scales_for(self, now, moved)
        back = soft_button("Undo", lambda: [scales[k].set_value(v) for k, v in dict(saved).items()])
        self.card(box, first, advanced=more + [self.row("Reset", soft_button("Reset", lambda: [scales[k].set_value(v) for k, v in MIST.items()]),
                                                        "Brings back the look of Mist")])
        everyone = Gtk.Button(label="Apply to all"); everyone.get_style_context().add_class("mm-primary")
        everyone.connect("clicked", lambda *_: put(True))
        back.set_tooltip_text("As it was when this window opened")
        everyone.set_tooltip_text("What has settings of its own follows MacMint again")
        for b in (everyone, back):
            line.pack_end(b, False, False, 0)
        box.pack_start(state, False, False, 0)
        box.reorder_child(state, box.get_children().index(line) + 1)
        box.connect("map", lambda *_: tell())
        tell()
        return box


def i18n_tr(words):
    try:
        import i18n
        return i18n.tr(words)
    except ImportError:
        return words
