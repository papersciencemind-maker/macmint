// The Dashboard without the frame: a small island of Liquid Glass in the middle of the menu bar, where Halo has the
// window's title. It shows that title; the music as bars while something plays; and on an empty desktop a pair of eyes
// that blink (eyes.json has them all). Resting the pointer on it lets the glass grow into the Dashboard. The music bars on the desktop are there too.
// Without Liquid Glass it is painted like the menu bar: one more of its black shapes, or a pill in the bar's colour.
// The pages, the bars and the sound are FrameDeck's: shell.js is its extension.js, put here by build-deb.sh with glass.js.
const AppletManager = imports.ui.appletManager;
const Cairo = imports.cairo;
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Main = imports.ui.main;
const Meta = imports.gi.Meta;
const Pango = imports.gi.Pango;
const St = imports.gi.St;
const {getCurrentExtension} = imports.ui.extension;
const Glass = getCurrentExtension ? getCurrentExtension().imports.glass : require("./glass");       // Cinnamon 6.8, 6.6
const {Shell, rgb, readText} = (getCurrentExtension ? getCurrentExtension().imports.shell : require("./shell")).parts;

const CONF = GLib.get_user_config_dir() + "/macmint/";
const TITLE_APPLET = "macmint-menubar@macmint", PLAYER = "org.mpris.MediaPlayer2";
const BARS = 13, FEW = 4;           // bars of music alone, and beside a title
const TABS = 46, CARD = 18, ROUND = 30, SHADE = 26;     // the Dashboard: its row of tabs, corners, the room for the shadow

let island = null, watching = 0, EYES = {styles: [], acts: {}};

function hex(colour) {
    return "#" + colour.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}

function readJson(path) {
    try {
        return JSON.parse(readText(path)) || {};
    } catch (e) {
        return {};
    }
}

function any(list) {
    return list[Math.floor(Math.random() * list.length)];
}

// a shape of eyes.json as cairo's path (payload/lib/mmeyes.py draws the same ones in Settings)
function traceEye(cr, shape) {
    let words = shape.split(" "), take = n => words.splice(0, n).map(Number);
    cr.newPath();
    while (words.length) {
        let what = words.shift();
        if (what === "M") {
            cr.moveTo(...take(2));
        } else if (what === "L") {
            cr.lineTo(...take(2));
        } else if (what === "C") {
            cr.curveTo(...take(6));
        } else if (what === "O" || what === "E") {
            let [x, y, rx, ry] = take(what === "E" ? 4 : 3);
            cr.newSubPath();
            cr.save();
            cr.translate(x, y);
            cr.scale(rx, ry === undefined ? rx : ry);
            cr.arc(0, 0, 1, 0, 2 * Math.PI);
            cr.restore();
            cr.closePath();
        } else if (what === "R") {
            let [x, y, w, h, r] = take(5), turn = Math.PI / 2;
            cr.newSubPath();
            [[x + w - r, y + r], [x + w - r, y + h - r], [x + r, y + h - r], [x + r, y + r]].forEach(([cx, cy], i) =>
                cr.arc(cx, cy, r, (i - 1) * turn, i * turn));
            cr.closePath();
        } else {
            cr.closePath();
        }
    }
}

function paintEye(cr, parts, ink) {
    let colour = text => {
        if (text === "ink")
            return [...ink, 1];
        let v = text.slice(1).match(/../g).map(two => parseInt(two, 16) / 255);
        return v.length === 3 ? [...v, 1] : v;
    };
    for (let [kind, shape, ...v] of parts) {
        cr.save();
        traceEye(cr, shape);
        if (kind === "glow") {
            let [x, y, r, inner, outer] = v, light = new Cairo.RadialGradient(x, y, 0, x, y, r);
            light.addColorStopRGBA(0, ...colour(inner));
            light.addColorStopRGBA(1, ...colour(outer));
            cr.setSource(light);
            cr.fill();
        } else if (kind === "fill") {
            cr.setSourceRGBA(...colour(v[0]));
            cr.fill();
        } else {
            if (kind === "rim")         // inside the shape's edge
                cr.clipPreserve();
            cr.setLineWidth(v[0] * (kind === "rim" ? 2 : 1));
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.setLineJoin(Cairo.LineJoin.ROUND);
            cr.setSourceRGBA(...colour(v[1]));
            cr.stroke();
        }
        cr.restore();
    }
}

// follows its target, runs a little past it and settles, as a drop of water does
class Spring {
    constructor(v) {
        this.v = this.goal = v;
        this.speed = 0;
    }

    step(dt, pull, damp) {
        for (; dt > 0; dt -= 0.004) {
            let h = Math.min(dt, 0.004);
            this.speed += (pull * pull * (this.goal - this.v) - 2 * damp * pull * this.speed) * h;
            this.v += this.speed * h;
        }
        if (Math.abs(this.goal - this.v) < 0.3 && Math.abs(this.speed) < 6) {
            this.v = this.goal;
            this.speed = 0;
            return false;
        }
        return true;
    }

    jump(v) {
        this.v = this.goal = v;
        this.speed = 0;
    }
}

class Island extends Shell {
    enable() {
        this.looks = [];
        this.dressed = new Map();
        this.tabs = {};
        this.chrome = [];
        this.viz = [];
        this.scale = global.ui_scale || 1;
        this.run = GLib.build_filenamev([GLib.get_user_runtime_dir(), "framedeck"]);
        this.area = this.home();
        this.corners = this.readCorners();
        this.board = this.readBoard();
        this.playing = this.music = false;
        this.dark = true;
        this.wide = new Spring(80);
        this.high = new Spring(30);
        this.monitors = [];
        this.around = [];
        this.pieces = [];
        this.readColors();
        this.rest = new Glass.Rest(another => {
            if (another && this.pane) {     // another look of the glass, a slider maybe: only that
                this.shape_();
                return;
            }
            this.close(true);
            this.makePane();
            this.behind();
            this.mood(true);
        });
        this.hideTitle();           // first: while the title stands in the bar the island goes below it
        this.make();

        let soon = (name, ms, action) => () => this.later(name, ms, action);
        let mood = soon("mood", 40, () => this.mood());
        this.watch(global.display, "notify::focus-window", mood);
        this.watch(global.window_manager, "switch-workspace", soon("mood", 60, () => this.mood()));
        this.watch(global.workspace_manager, "showing-desktop-changed", mood);       // windows are hidden then, not minimized
        for (let signal of ["minimize", "unminimize", "size-change", "destroy", "map"])
            this.watch(global.window_manager, signal, soon("mood", 60, () => this.mood()));
        this.watch(global.display, "restacked", () => {
            this.later("viz-place", 20, () => this.placeVisualizer());
            this.later("fill", 30, () => this.fill());
        });
        this.watch(global.display, "in-fullscreen-changed", () => {
            this.close(true);
            this.fill();
            this.later("mood", 40, () => this.mood());
        });
        this.watch(St.ThemeContext.get_for_stage(global.stage), "changed", soon("theme", 100, () => {
            this.letters_ = null;
            this.mood();
        }));
        this.watch(Main.layoutManager, "monitors-changed", soon("monitors", 300, () => this.rebuild()));
        // the bar has gone to another screen
        this.watch(global.settings, "changed::panels-enabled", soon("moved", 600, () => this.home() !== this.area && this.rebuild()));
        for (let view of [Main.overview, Main.expo])
            for (let signal of ["showing", "hidden"])
                this.watch(view, signal, mood);
        this.watch(global.settings, "changed::panel-edit-mode", soon("edit", 50, () => this.hideTitle()));

        this.file(this.dir + "/dashboard.json", "board", 150, () => this.boardChanged());
        this.file(CONF + "config.json", "config", 300, () => {
            this.corners = this.readCorners();
            this.readColors();
            this.dressFace();
        });
        this.file(CONF + "menubar.json", "menubar", 200, () => this.mood());
        this.file(CONF + "panelbg.style", "letters", 200, () => this.mood());       // the size and weight of the title
        this.file(CONF + "livewall-frame.jpg", "wall", 500, () => this.behind());
        let back = new Gio.Settings({schema_id: "org.cinnamon.desktop.background"});
        this.looks.push(back);
        for (let key of ["picture-uri", "picture-uri-list", "picture-options"])
            if (back.list_keys().includes(key)) {
                this.watch(back, "changed::" + key, soon("wall", 500, () => {
                    this.behind();
                    this.fill();
                }));
                back.get_value(key);        // changes are only told for keys that have been read
            }

        let bus = Gio.DBus.session, look = soon("players", 120, () => this.askPlayers());
        this.told = [bus.signal_subscribe(null, "org.freedesktop.DBus.Properties", "PropertiesChanged", "/org/mpris/MediaPlayer2",
                                          null, Gio.DBusSignalFlags.NONE, look),
                     bus.signal_subscribe("org.freedesktop.DBus", "org.freedesktop.DBus", "NameOwnerChanged", "/org/freedesktop/DBus",
                                          PLAYER, Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE, look)];
        this.askPlayers();

        this.every("viz", 700, () => this.watchVisualizer());
        this.every("panels", 1000, () => {      // the bar was moved, resized or hidden; the title's applet loaded again
            this.hideTitle();
            this.mood();
        });
        this.dwell = 0;
        this.hands();
        this.zoneLoop();
        this.watch(global.stage, "captured-event", (stage, event) => this.onPress(event));      // at the edge above the island
        this.blinkSoon();
    }

    disable() {
        for (let [object, id] of this.signals.splice(0))
            object.disconnect(id);
        for (let name in this.timers)
            GLib.source_remove(this.timers[name]);
        this.timers = {};
        for (let monitor of this.monitors)
            monitor.cancel();
        for (let id of this.told)
            Gio.DBus.session.signal_unsubscribe(id);
        this.handsOff();
        this.gone = true;
        this.stopSound();
        this.dropVisualizer();
        this.unmake();
        this.rest.end();
        this.hideTitle(true);
    }

    file(path, name, ms, action) {
        let monitor = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        monitor.connect("changed", () => this.later(name, ms, action));
        this.monitors.push(monitor);
    }

    // -- what FrameDeck asks, answered for a desktop without the frame

    edge() {
        return 0;
    }

    thickness() {
        return [true, false].map(top => {
            let panel = this.panelAt(top);
            return panel ? Math.round(panel.actor.get_height()) : 0;
        });
    }

    readColors() {
        let own = readJson(CONF + "config.json"), dark = this.dark !== false;
        let paint = this.pane ? null : rgb(this.paint_()), mix = part => hex(paint.map(v => v + ((dark ? 1 : 0) - v) * part));
        if (paint)
            dark = this.dark = 0.2126 * paint[0] + 0.7152 * paint[1] + 0.0722 * paint[2] < 0.5;
        this.colors = Object.assign(paint ?
            {surface: hex(paint), raised: mix(0.11), soft: mix(0.23), text: dark ? "#f5f5f7" : "#1c1c1e", dim: mix(0.68)} : dark ?
            {surface: "#1c1c1e", raised: "#2c2c2e", soft: "rgba(255,255,255,0.17)", text: "#f5f5f7", dim: "rgba(245,245,247,0.74)"} :
            {surface: "#f5f5f7", raised: "#ffffff", soft: "rgba(0,0,0,0.12)", text: "#1c1c1e", dim: "rgba(28,28,30,0.72)"},
            {accent: /^#[0-9a-f]{6}$/i.test(own.accent) ? own.accent : "#0a84ff", mode: dark ? "dark" : "light"});
        if (paint) {
            let light = color => rgb(color).map(v => v <= 0.04 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
                .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0.05);
            let [a, b] = [light(this.colors.accent), light(this.colors.raised)];
            if (Math.max(a, b) / Math.min(a, b) < 2)            // it would hardly show on that colour
                this.colors.accent = this.colors.text;
        }
        let [r, g, b] = rgb(this.colors.accent);
        this.colors.on_accent = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#1c1c1e" : "#ffffff";
    }

    showTitle() {
    }

    // what the solid island is painted with: a colour of its own, or the menu bar's
    paint_() {
        let own = this.board.island_look, accent = readJson(CONF + "config.json").accent;
        return {black: "#000000", white: "#f5f5f7", accent: /^#[0-9a-f]{6}$/i.test(accent) ? accent : "#0a84ff",
                own: this.board.island_color}[own] || this.barPaint();
    }

    // the menu bar's own colour, as a solid one. A see-through bar has none: dark under white letters, light under black ones
    barPaint() {
        let panel = this.panelAt(true);
        if (this.shapes(panel))
            return "#000000";
        if (panel && panel.actor.get_stage()) {
            let c = panel.actor.get_theme_node().get_background_color();
            if (c.alpha > 100)
                return hex([c.red, c.green, c.blue].map(v => v / 255));
        }
        let [r, g, b] = rgb(this.panelInk());
        return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? "#1c1c1e" : "#f5f5f7";
    }

    // MacMint's menu bar as separate black shapes hanging from the edge of the screen
    shapes(panel) {
        return !!panel && panel.actor.has_style_class_name("mm-islands");
    }

    // cards are pieces of glass set into the pane: shape_() says where they are
    onCard(box) {
        if (!this.pane)
            return super.onCard(box);
        let holder = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: box.x_expand, y_expand: box.y_expand});
        holder.add_child(box);
        holder.connect("destroy", () => this.pieces = this.pieces.filter(p => p !== holder));
        this.pieces.push(holder);
        return holder;
    }

    rebuild() {
        this.unmake();
        this.area = this.home();
        this.scale = global.ui_scale || 1;
        this.make();
    }

    // -- the island

    make() {
        let s = this.scale;
        this.root = new St.Widget({reactive: true, track_hover: true, visible: false});
        this.shade = new St.DrawingArea({reactive: false});
        this.fading = undefined;
        this.shade.connect("repaint", () => this.paintShade());
        this.root.add_child(this.shade);
        this.face = new St.Widget({reactive: false, layout_manager: new Clutter.BinLayout()});
        this.root.add_child(this.face);
        this.eyes = null;                   // those of an island that is gone went with it
        this.makeEyes();
        this.bars_ = this.makeBars(BARS);
        this.line = new St.BoxLayout({style: "spacing: 9px;", x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
                                      x_expand: true, y_expand: true});
        this.few = this.makeBars(FEW);
        this.more = this.makeBars(FEW, true);
        this.words = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        this.words.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.line.add_child(this.few);
        this.line.add_child(this.words);
        this.line.add_child(this.more);
        this.plain = new St.Widget();       // nothing to show: what is left is a place to point at
        for (let part of [this.eyes, this.bars_, this.line, this.plain]) {
            part.opacity = 0;
            this.face.add_child(part);
        }
        this.shown_ = null;
        this.root.connect("button-press-event", () => {
            if (this.panel)
                return Clutter.EVENT_PROPAGATE;
            this.open();
            return Clutter.EVENT_STOP;
        });
        this.root.connect("scroll-event", (actor, event) => this.panel ? this.onSwipe(event) : Clutter.EVENT_PROPAGATE);
        Main.layoutManager.addChrome(this.root, {affectsStruts: false, visibleInFullscreen: false});
        this.clock = Clutter.Timeline.new_for_actor ? Clutter.Timeline.new_for_actor(this.root, 60000) : new Clutter.Timeline({duration: 60000});     // 6.8, 6.6
        this.clock.set_repeat_count(-1);
        this.clock.connect("new-frame", () => this.frame());
        this.makePane();
        this.behind();
        this.mood(true);
        this.buildVisualizer();
    }

    unmake() {
        this.close(true);
        this.drop(this.around);
        this.clock.stop();
        if (this.pane)
            this.pane.destroy();
        this.pane = null;
        Main.layoutManager.removeChrome(this.root);
        this.root.destroy();
        this.root = null;
    }

    // the bar's shapes are Liquid Glass, and float
    barGlass(panel) {
        return this.shapes(panel) && panel.actor.has_style_class_name("mm-ig");
    }

    // its own choice, or that of the menu bar's shapes it stands between
    glassy() {
        let panel = this.panelAt(true);
        if (["glass", "frosted"].includes(this.board.island_look))
            return this.board.island_look;
        return this.board.island_look === "bar" && this.barGlass(panel) && (panel.actor.has_style_class_name("mm-if") ? "frosted" : "glass");
    }

    makePane() {
        if (this.pane)
            this.pane.destroy();
        this.pane = null;
        this.glassed = this.glassy();
        if (this.rest.due || !this.root || !this.glassed)
            return;
        try {
            this.pane = new Glass.Pane("mist");
            this.pane.actor.opacity = this.fading === 0 ? 0 : 255;
            this.root.insert_child_above(this.pane.actor, this.shade);
            this.fill();
        } catch (e) {               // before Cinnamon 6.2: a plain island
            this.pane = null;
        }
    }

    drop(list) {
        for (let [object, id] of list.splice(0))
            object.disconnect(id);
    }

    // what is behind: the wallpaper, and the windows below it while it is open
    fill() {
        this.drop(this.around);
        if (!this.pane)
            return;
        if (this.covered()) {           // a copy of a full-screen window would keep Cinnamon busy drawing it
            this.pane.fill([]);
            return;
        }
        let still = global.get_background_actors ? global.get_background_actors() : [global.background_actor];
        let desk = a => a.meta_window && a.meta_window.get_window_type() === Meta.WindowType.DESKTOP;
        // menus, and the windows of the shelf and the clips, lie on the glass, not behind it
        let windows = global.get_window_actors().filter(a => a.visible && a.width > 1 && (this.panel || desk(a) || this.over(a)) &&
            a.get_parent() !== global.top_window_group);
        this.pane.fill(still.filter(a => a).concat(windows));
        for (let a of windows) {
            this.around.push([a, a.connect("notify::position", () => this.pane && this.pane.place(this.pane.x, this.pane.y))]);
            this.around.push([a, a.connect("destroy", () => {
                this.around = this.around.filter(([object]) => object !== a);
                this.later("fill", 10, () => this.fill());
            })]);
        }
    }

    covered() {
        return global.display.get_monitor_in_fullscreen(this.homeIndex());
    }

    over(a) {
        let r = this.place_ || {x: 0, y: 0, w: 0, h: 0};
        return a.x < r.x + r.w && a.x + a.width > r.x && a.y < r.y + r.h && a.y + a.height > r.y;
    }

    // light letters or dark ones: what the wallpaper is like there; and for the Dashboard, what is on the screen
    behind(wide) {
        if (this.pane && this.glassed === "frosted") {      // that one is dark
            this.beheld = false;
            this.dark = true;
            this.readColors();
            this.dressFace();
            return;
        }
        let m = this.area, s = this.scale, light = wide && this.pane ? Glass.screenLight(m.x + (m.width - wide) / 2, m.y + 12 * s, wide, 300 * s) : null;
        this.beheld = light !== null;
        if (light === null)
            light = Glass.brightness(m.x + m.width / 2 - 200, m.y, 400, 120 * s);
        this.dark = light === null ? readJson(CONF + "config.json").mode !== "light" : light < 0.45;
        this.readColors();
        this.dressFace();
    }

    dressFace() {
        if (!this.root)
            return;
        // on the bar itself (a maximized window made it one): the bar's own ink
        let ink = this.bare ? this.panelInk() : this.colors.text;
        this.words.set_style(`color: ${ink}; ${this.letters()}`);
        this.words.ensure_style();      // it is measured next, before it has been on the screen
        for (let set of [this.bars_, this.few, this.more])
            for (let one of set.each)
                one.set_style(`background-color: ${ink}; border-radius: 2px;`);
        for (let eye of this.lids)          // some are drawn in the letters' colour
            for (let area of [eye.pupil, ...eye.get_children()])
                if (area instanceof St.DrawingArea)
                    area.queue_repaint();
        this.shape_();
    }

    // the bar's own title: the hidden applet has the size, weight and font chosen in Settings
    letters() {
        let panel = this.panelAt(true), now = panel ? panel.actor.get_style_class_name() : "";      // Settings puts them there
        if (!this.letters_ || this.letters_.of !== now || this.letters_.applet !== this.applet)
            this.letters_ = {of: now, applet: this.applet, style: this.readLetters()};
        return this.letters_.style;
    }

    readLetters() {
        let find = a => a instanceof St.Label ? a : a.get_children().map(find).find(l => l);
        try {
            let label = this.applet && this.applet.actor.get_stage() && find(this.applet.actor);
            if (label) {
                let way = [];           // hidden, they keep the style they had: have it worked out again, from the applet down
                for (let a = label; a && a !== this.applet.actor.get_parent(); a = a.get_parent())
                    way.unshift(a);
                way.forEach(a => a instanceof St.Widget && a.style_changed());
                let font = label.get_theme_node().get_font(), size = font.get_size() / Pango.SCALE;
                size = font.get_size_is_absolute() ? `${size / this.scale}px` : `${size}pt`;
                return `font-family: "${font.get_family()}"; font-size: ${size}; font-weight: ${Number(font.get_weight())};`;
            }
        } catch (e) {
            global.logError(e);
        }
        let own = readJson(CONF + "panelbg.json");
        return `font-size: ${Number(own.title_size) || 10}pt; font-weight: ${{regular: 400, medium: 500}[own.weight] || 600};`;
    }

    // the ink of the bar's own title
    panelInk() {
        let panel = this.panelAt(true), of = this.applet ? this.applet.actor : panel && panel._centerBox;
        if (!of || !of.get_stage())
            return this.colors ? this.colors.text : "#f5f5f7";
        let c = of.get_theme_node().get_foreground_color();
        return hex([c.red, c.green, c.blue].map(v => v / 255));
    }

    // -- what it shows

    window_() {
        let w = global.display.focus_window, here = this.homeIndex();
        let real = m => m && !m.minimized && m.showing_on_its_workspace() && m.get_monitor() === here && m.get_window_type() !== Meta.WindowType.DESKTOP &&
            m.get_window_type() !== Meta.WindowType.DOCK && m.get_window_type() <= 10;
        if (w && w.get_monitor() !== here)
            w = global.get_window_actors().map(a => a.meta_window).reverse().find(real);
        return real(w) ? w : null;
    }

    titleOf(w) {
        let applet = this.applet, words = w.get_title() || "";
        let opt = readJson(CONF + "menubar.json"), long = parseInt(opt.title_len) || 60;
        if (applet && applet.regex && opt.strip_urls !== false)
            words = words.replace(applet.regex, "");
        words = words.trim();
        return words.length > long ? words.slice(0, long).trimEnd() + "…" : words;
    }

    mood(at_once) {
        if (!this.root)
            return;
        if (this.glassed !== undefined && this.glassed !== this.glassy()) {
            this.reglass();
            return;
        }
        let m = this.area, s = this.scale, panel = this.panelAt(true), w = this.window_();
        if (w !== this.titled) {
            if (this.titled)
                this.drop(this.titles);
            this.titled = w;
            this.titles = w ? [[w, w.connect("notify::title", () => this.later("mood", 40, () => this.mood()))]] : [];
        }
        let hidden = !!panel && (panel._hidden || !panel.actor.visible);
        let reach = m.y + (panel && !hidden ? panel.actor.get_height() : 0);
        let home = this.homeIndex(), windows = global.workspace_manager.get_active_workspace().list_windows().filter(
            one => !one.minimized && one.showing_on_its_workspace() && one.get_monitor() === home && [0, 3, 4].includes(one.get_window_type()));
        let touched = windows.some(one => one.get_frame_rect().y <= reach + 1);
        // with the bar there it is part of it; without one it goes out of the way of a window, and comes when the pointer asks
        let bare = !!panel && !hidden && touched, tucked = (!panel || hidden) && windows.some(one => {
            let r = one.get_frame_rect();
            return r.y < m.y + 44 * s && r.x < m.x + m.width / 2 + 120 * s && r.x + r.width > m.x + m.width / 2 - 120 * s;
        });
        let high = Math.round(panel && !hidden ? Math.max(24 * s, Math.min(34 * s, panel.actor.get_height() - 8 * s)) : 32 * s);
        this.pillY = Math.round(panel && !hidden ? panel.actor.y + (panel.actor.get_height() - high) / 2 : m.y + 6 * s);
        this.pillH = high;
        let crowded = this.crowded(panel, hidden);
        if (crowded)                                // something else stands in the middle of the bar
            this.pillY = m.y + Math.round(panel.actor.get_height()) + 6 * s;
        this.hang = !this.pane && !crowded && this.shapes(panel) && !(this.barGlass(panel) && !this.rest.due);     // one of the bar's own shapes
        if (this.hang) {
            this.pillY = m.y;
            this.pillH = high = Math.round(panel.actor.get_height());
        }
        this.hangFrom = this.hang && bare ? high : 0;

        let look = [bare, this.hang, this.pane ? "" : this.paint_(), bare ? this.panelInk() : "", this.letters()].join();
        if (look !== this.look_) {
            this.look_ = look;
            this.bare = bare;
            this.readColors();
            this.dressFace();
        }

        let words = w && this.board.island_title ? this.titleOf(w) : "", music = this.music && this.board.island_music;
        let kind = this.posing && !this.panel ? "eyes" : words ? "line" : music ? "bars_" : this.board.island_eyes ? "eyes" : "plain";
        if (kind === "eyes" && (this.styled !== this.board.eyes || this.styled === "shuffle" && this.shown_ !== "eyes" && !this.posing))
            this.makeEyes();
        this.few.visible = this.more.visible = music;           // on both sides of the title
        if (words && this.words.get_text() !== words)
            this.words.set_text(words);
        let wide = {eyes: (this.eyes.wide + 32) * s, bars_: this.bars_.wide + 34 * s, line: 0, plain: 0}[kind];
        if (kind === "line") {
            this.words.set_width(-1);
            let own = this.words.get_preferred_width(-1)[1], extra = 32 * s + (music ? 2 * (this.few.wide + 9 * s) : 0);
            let most = Math.max(80 * s, this.roomFor(panel) - extra);
            if (own > most)
                this.words.set_width(own = most);
            wide = own + extra;
        }
        this.pillW = Math.round(Math.max(wide, high * 1.6));
        this.tucked = tucked && !this.peek;
        let busy = Main.overview.visible || Main.expo.visible;
        this.root.visible = !busy && !this.covered() && (!this.board.island_hidden || !!this.panel || !!this.leaving_);
        if (kind !== this.shown_) {
            let was = this.shown_ && this[this.shown_];
            this.shown_ = kind;
            if (was)
                was.ease({opacity: 0, duration: at_once ? 0 : 90, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this[kind].ease({opacity: 255, delay: at_once ? 0 : 110, duration: at_once ? 0 : 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        if (!this.panel)
            this.aim(this.pillW, this.pillH, at_once);
        this.syncSound();
    }

    // how much there is between what stands left and right in the bar
    roomFor(panel) {
        let m = this.area, middle = m.x + m.width / 2, half = m.width * 0.22;
        if (panel)
            for (let [box, side] of [[panel._leftBox, 1], [panel._rightBox, -1]])
                for (let child of box.get_children())
                    if (child.visible && child.width > 0) {
                        let x = child.get_transformed_position()[0];
                        half = Math.min(half, side > 0 ? middle - x - child.width : x - middle);
                    }
        return Math.max(0, 2 * half - 40 * this.scale);
    }

    crowded(panel, hidden) {
        this.hideTitle();           // it may have been loaded again a moment ago
        return !!panel && !hidden && panel._centerBox.get_children().some(
            child => child.visible && child.width > 1 && !(this.applet && child === this.applet.actor));
    }

    // the applet that shows the title makes way; everything else of the bar stays
    hideTitle(back) {
        let found = null;
        try {
            found = AppletManager.getRunningInstancesForUuid(TITLE_APPLET).find(a => a && a.role === "title") || null;
        } catch (e) {
        }
        this.applet = found;
        if (found)
            found.actor.visible = !!back || this.board.island_hidden || global.settings.get_boolean("panel-edit-mode");
    }

    askPlayers() {
        let bus = Gio.DBus.session, turn = this.turn = (this.turn || 0) + 1;
        bus.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames", null, null, Gio.DBusCallFlags.NONE, 2000, null,
            (source, result) => {
                let names = [];
                try {
                    names = bus.call_finish(result).deepUnpack()[0].filter(n => n.startsWith(PLAYER + "."));
                } catch (e) {
                }
                let left = names.length, playing = false;
                let done = () => {
                    if (this.gone || turn !== this.turn || playing === this.music)
                        return;
                    this.music = playing;
                    this.mood();
                };
                if (!left)
                    done();
                for (let name of names)
                    bus.call(name, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties", "Get",
                        new GLib.Variant("(ss)", [PLAYER + ".Player", "PlaybackStatus"]), null, Gio.DBusCallFlags.NO_AUTO_START, 1500, null,
                        (o, answer) => {
                            try {
                                playing = bus.call_finish(answer).deepUnpack()[0].deepUnpack() === "Playing" || playing;
                            } catch (e) {
                            }
                            if (!--left)
                                done();
                        });
            });
    }

    // -- the eyes

    // the style chosen in Settings; "shuffle" is another one each time they come
    makeEyes() {
        let styles = EYES.styles, asked = this.board.eyes;
        let style = asked === "shuffle" ? any(styles.filter(one => one !== this.style_)) : styles.find(one => one.id === asked) || styles[0];
        let s = this.scale, old = this.eyes, sides = style.one ? [0] : [0, 1];
        if (this.timers.act) {
            GLib.source_remove(this.timers.act);
            delete this.timers.act;
        }
        this.style_ = style;
        this.styled = asked;
        this.looks_ = null;
        this.staring = false;
        this.eyes = new St.Widget({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, x_expand: true, y_expand: true});
        this.eyes.wide = style.one ? style.w : 2 * style.w + style.gap;
        this.eyes.set_size(this.eyes.wide * s, style.h * s);
        let room = 5, w = (style.w + 2 * room) * s, h = (style.h + 2 * room) * s;       // a glow, or a glint, may leave the eye
        this.lids = sides.map(side => {
            let size = style.size ? style.size[side] : 1, mirror = style.flip && side === 0 ? -1 : 1;
            let layer = (parts, turned) => {
                let area = new St.DrawingArea({width: w, height: h});
                area.set_pivot_point(0.5, 0.5);
                area.connect("repaint", () => {
                    let cr = area.get_context(), [bw, bh] = area.get_surface_size();
                    cr.translate(bw / 2, bh / 2);
                    cr.scale(bw / w * s * size * turned, bh / h * s * size);
                    paintEye(cr, parts, rgb(this.bare ? this.panelInk() : this.colors.text));
                    cr.$dispose();
                });
                return area;
            };
            let eye = new St.Widget({width: w, height: h});
            eye.set_position((side * (style.w + style.gap) - room) * s, -room * s);
            eye.set_pivot_point(0.5, 0.55);
            eye.add_child(layer(style.ball, mirror));
            let look = new St.Widget({width: w, height: h}), rest = style.rest ? style.rest[side] : [0, 0];     // goes where the pointer is
            look.set_position(Math.round(rest[0] * size * s), Math.round(rest[1] * size * s));
            eye.add_child(look);
            eye.look = look;
            eye.pupil = layer(style.pupil, 1);                  // moves in there by itself
            look.add_child(eye.pupil);
            if (style.lid)
                eye.add_child(layer(style.lid, mirror));
            eye.big = size;
            this.eyes.add_child(eye);
            return eye;
        });
        if (old) {
            this.eyes.opacity = old.opacity;
            this.face.add_child(this.eyes);
            old.destroy();
        }
    }

    // others were picked: they show themselves for a moment, whatever else there is to show
    newEyes() {
        this.makeEyes();
        if (this.panel || !this.board.island_eyes)
            return;
        this.posing = true;
        this.later("pose", 3200, () => {
            this.posing = false;
            this.mood();
        });
        this.later("act", 450, () => this.act());
    }

    blinkSoon() {
        this.later("blink", 2200 + Math.random() * 4200, () => {
            if (this.shown_ === "eyes" && !this.panel && this.root.visible && !this.timers.act)
                this.act();
            this.blinkSoon();
        });
    }

    // one of the things this pair does, step after step: [part, milliseconds, what it becomes, the wait after it]
    act() {
        let act = EYES.acts[any(this.style_.acts)], s = this.scale, who = act.one ? [any(this.lids)] : this.lids;
        let names = {x: "translation_x", y: "translation_y", sx: "scale_x", sy: "scale_y", turn: "rotation_angle_z"};
        if (act.steps.some(([part]) => part === "pupil"))       // they look straight ahead meanwhile, or would leave the eye
            this.glance(null);
        let step = i => {
            let [part, ms, to, wait] = act.steps[i];
            for (let eye of who) {
                let goal = {};
                for (let key in to) {
                    let v = Array.isArray(to[key]) ? to[key][this.lids.indexOf(eye)] : to[key];
                    goal[names[key]] = key === "x" || key === "y" ? v * s * eye.big : v;
                }
                let actor = part === "eye" ? eye : eye.pupil;
                if (ms)
                    actor.ease(Object.assign(goal, {duration: ms, mode: Clutter.AnimationMode.EASE_OUT_QUAD}));
                else {
                    actor.remove_all_transitions();
                    Object.assign(actor, goal);
                }
            }
            this.later("act", ms + wait + 10, () => {
                if (i + 1 < act.steps.length)
                    step(i + 1);
                else
                    this.staring = false;
            });
        };
        step(0);
    }

    // the pupils go to where the pointer is; null: straight ahead, until what they do is over
    glance(x, y) {
        if (this.shown_ !== "eyes" || this.panel || this.staring)
            return;
        this.staring = x === null;
        let s = this.scale, m = this.area, dx = x - (m.x + m.width / 2), dy = y - (this.pillY + this.pillH / 2);
        let far = Math.max(1, Math.hypot(dx, dy)), pull = Math.min(1, far / (260 * s)), [wide, high] = this.style_.reach;
        let to = this.staring ? [0, 0] : [Math.round(dx / far * pull * wide * s), Math.round(dy / far * pull * high * s)];      // whole pixels stay sharp
        if (this.looks_ && to[0] === this.looks_[0] && to[1] === this.looks_[1])
            return;
        this.looks_ = to;
        for (let eye of this.lids)
            eye.look.ease({translation_x: Math.round(to[0] * eye.big), translation_y: Math.round(to[1] * eye.big), duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    // -- the music in it

    // mirrored: from high to low, so that two sets with the title between them move alike
    makeBars(n, mirrored) {
        let s = this.scale, thick = Math.round(3 * s), gap = Math.round(3 * s), high = Math.round(18 * s);
        let row = new St.Widget({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER, x_expand: n > FEW, y_expand: true});
        row.wide = n * thick + (n - 1) * gap;
        row.set_size(row.wide, high);
        row.each = [];
        for (let i = 0; i < n; i++) {
            let bar = new St.Widget();
            bar.set_position(i * (thick + gap), Math.round(high / 2 - thick / 2));
            bar.set_size(thick, thick);
            row.add_child(bar);
            row.each.push(bar);
        }
        row.dance = () => {
            row.each.forEach((bar, i) => {
                let level = this.levels ? this.loudness(this.levels, ((mirrored ? n - 1 - i : i) + 0.5) / n) : 0;
                let tall = Math.max(thick, Math.round(level * high / 2) * 2);
                if (tall === bar.tall)
                    return;
                bar.tall = tall;
                bar.set_position(bar.x, Math.round((high - tall) / 2));
                bar.set_size(thick, tall);
            });
        };
        return row;
    }

    // the bars that can be seen now
    dancing() {
        return !this.music || this.board.island_hidden || !this.board.island_music || this.panel || !this.root || !this.root.visible || this.tucked ? null :
            this.shown_ === "bars_" ? [this.bars_] : this.shown_ === "line" ? [this.few, this.more] : null;
    }

    syncSound() {
        if (this.gone)
            return;
        if (this.dancing())
            this.startSound(true);
        else
            super.syncSound();
    }

    hear(samples) {
        super.hear(samples);
        for (let row of this.dancing() || [])
            row.dance();
    }

    stopSound() {
        super.stopSound();
        for (let row of [this.bars_, this.few, this.more])
            if (row && this.root)
                row.dance();
    }

    // -- the glass, from the small island to the Dashboard and back

    aim(w, h, at_once) {
        this.wide.goal = w;
        this.high.goal = h;
        if (at_once) {
            this.wide.jump(w);
            this.high.jump(h);
        }
        this.lastFrame = 0;
        if (!this.clock.is_playing())
            this.clock.start();
        this.shape_();
    }

    frame() {
        let now = GLib.get_monotonic_time() / 1e6, dt = this.lastFrame ? Math.min(0.05, now - this.lastFrame) : 1 / 60;
        this.lastFrame = now;
        let [pull, damp] = this.panel ? [20, 0.74] : this.leaving_ ? [24, 0.92] : [21, 0.8];
        let moving = this.wide.step(dt, pull, damp);
        moving = this.high.step(dt, pull, damp) || moving;
        this.shape_();
        if (moving || this.panel && GLib.get_monotonic_time() < this.steadyAt)      // a page slides in: its cards are glass
            return;
        this.clock.stop();
        if (this.leaving_)
            this.dropSheet();
    }

    shape_() {
        if (!this.root)
            return;
        let m = this.area, s = this.scale, w = Math.max(20, this.wide.v), h = Math.max(16, this.high.v);
        let sheet = this.panel || this.leaving_;
        let x = Math.round(m.x + (m.width - w) / 2), y = this.pillY - (this.tucked && !sheet ? this.pillH + this.pillY - m.y + 8 * s : 0);
        w = Math.round(w);
        h = Math.round(h);
        this.place_ = {x: x, y: y, w: w, h: h};
        this.root.set_position(x, y);
        this.root.set_size(w, h);
        this.face.set_size(w, Math.min(h, this.pillH));
        let corner = Math.min(h / 2, ROUND * 1.5 * s), round = h / 2 <= ROUND * 1.5 * s;
        // on a bar of its own (a maximized window) the title stands on the bar, without glass
        let glass = this.bare && !sheet ? 0 : 255;
        if (this.shade.opacity !== glass && this.fading !== glass) {
            this.fading = glass;
            for (let actor of [this.shade, this.pane && this.pane.actor])
                if (actor)
                    actor.ease({opacity: glass, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        let open = 0;
        if (sheet) {                // it is as large as the glass, and comes out of it
            let kx = w / this.full.w, ky = h / this.full.h;
            open = Math.max(0, Math.min(1, (Math.min(kx, ky) - 0.55) / 0.4));
            sheet.set_scale(kx, ky);
            sheet.opacity = Math.round(255 * open);
            this.face.opacity = Math.round(255 * Math.max(0, 1 - Math.min(1, (h - this.pillH) / (60 * s))));
        } else {
            this.face.opacity = 255;
        }
        let hidden = this.board.island_hidden;      // no island: the Dashboard comes out of the bar, and goes back into it
        if (hidden)
            this.face.opacity = 0;
        this.root.opacity = hidden ? Math.round(255 * Math.max(0, Math.min(1, (h - this.pillH) / (50 * s)))) : 255;
        let room = SHADE * s;
        this.shade.set_position(-room, -room);
        this.shade.set_size(w + 2 * room, h + 2 * room);
        this.outline_ = {w: w, h: h, corner: corner, power: round ? 2 : 3, hang: this.hang, top: sheet ? this.hangFrom : 0};
        this.shade.queue_repaint();
        if (!this.pane)
            return;
        this.pane.place(x, y);
        // the Dashboard is read: its glass is frosted, however clear it is elsewhere
        this.pane.shape({w: w, h: h, mist: this.glassed === "frosted" ? {frost: true} : open > 0 ? Glass.frosted(null, open) : null, corner: corner, power: round ? 2.2 : 3, unit: s, dark: this.dark, gleam: 1, small: sheet ? 1 - open : 1,
                         wide: sheet && !this.leaving_ ? 1.15 : 1, tiles: open > 0 ? this.tiles_(sheet, w / this.full.w, h / this.full.h) : [], tile_corner: CARD * 1.5 * s,
                         clip: [0, 0, w, h]});
    }

    // where the cards are in the sheet, at the size it has now: on the screen they are a frame behind
    tiles_(sheet, kx, ky) {
        return this.pieces.map(p => {
            let x = 0, y = 0;
            for (let a = p; a && a !== sheet; a = a.get_parent()) {
                x += a.x + a.translation_x;
                y += a.y + a.translation_y;
            }
            return [x * kx, y * ky, p.width * kx, p.height * ky];
        }).filter(t => t.every(v => Number.isFinite(v)) && t[2] > 1);
    }

    // the shadow round the glass; and the island itself where there is no glass
    paintShade() {
        let o = this.outline_, cr = this.shade.get_context(), [aw, ah] = this.shade.get_surface_size();
        if (o) {
            let room = SHADE * this.scale, strong = Glass.mistOf(null).shadow / 30 * (o.h > 60 * this.scale ? 1.5 : 1);
            let path = down => {
                if (o.hang)
                    return this.hangPath(cr, room, room + down, o, down > 0 ? "sides" : "");
                let r = Math.min(o.corner, o.w / 2, o.h / 2), e = 2 / o.power;
                cr.newSubPath();
                for (let [cx, cy, sx, sy, back] of [[o.w - r, r, 1, -1, true], [o.w - r, o.h - r, 1, 1, false], [r, o.h - r, -1, 1, true], [r, r, -1, -1, false]])
                    for (let i = 0; i <= 12; i++) {
                        let t = Math.PI / 2 * (back ? 1 - i / 12 : i / 12);
                        cr.lineTo(room + cx + sx * r * Math.pow(Math.max(0, Math.cos(t)), e), room + down + cy + sy * r * Math.pow(Math.max(0, Math.sin(t)), e));
                    }
                cr.closePath();
            };
            cr.setFillRule(1);
            cr.rectangle(0, 0, aw, ah);
            path(0);
            cr.save();
            cr.clip();
            if (o.hang && o.h < 60 * this.scale)        // the bar's other shapes cast none
                strong = 0;
            let reach = Math.round((o.h > 60 * this.scale ? 20 : 9) * this.scale);
            for (let i = reach; i > 0; i -= 2) {
                path(reach * 0.2);
                cr.setLineWidth(2 * i);
                cr.setSourceRGBA(0, 0, 0, 0.030 * (1 - i / (reach + 1)) * strong);
                cr.stroke();
            }
            cr.restore();
            if (!this.pane) {
                path(0);
                cr.setSourceRGBA(...rgb(this.colors.surface), 1);
                cr.fill();
                if (o.hang && o.top) {                  // out of the bar, which is one black strip now
                    cr.rectangle(room, room, o.w, Math.min(o.h, o.top + 1));
                    cr.fill();
                }
                let line = o.hang && this.barLine();
                if (line) {
                    this.hangPath(cr, room, room, o, "line");
                    cr.setLineWidth(line[0]);
                    cr.setSourceRGBA(...rgb(this.colors.accent), line[1]);
                    cr.stroke();
                }
            }
        }
        cr.$dispose();
    }

    // the outline the bar's shapes were given: [width, strength]
    barLine() {
        let names = this.panelAt(true).actor.get_style_class_name() || "";
        let number = (what, unset) => Number((names.match(new RegExp("mm-" + what + "([0-9]+)")) || [0, unset])[1]);
        return /(^| )mm-ib( |$)/.test(names) ? [number("ibw", 2), number("ibo", 100) / 100] : null;
    }

    // a shape hanging from the screen's edge or from the bar, with the curves transparent-panels gives the others.
    // "line": without its upper edge; "sides": what throws the shadow, straight up into the bar
    hangPath(cr, x, y, o, kind) {
        let h = Math.max(2, o.h - o.top), f = Math.min(11, h / 2), r = Math.max(1, Math.min(h - f, ROUND * 1.5 * this.scale, o.w / 2));
        let bend = (cx, cy, radius, from, to) => {
            for (let i = 0; i <= 16; i++) {
                let t = (from + (to - from) * i / 16) * Math.PI / 2, c = Math.cos(t), n = Math.sin(t);
                cr.lineTo(cx + radius * Math.sign(c) * Math.pow(Math.abs(c), 2 / 3), cy + radius * Math.sign(n) * Math.pow(Math.abs(n), 2 / 3));
            }
        };
        y += o.top;
        cr.newSubPath();
        if (kind === "sides")
            cr.lineTo(x + o.w, y - 40 * this.scale);
        else
            bend(x + o.w + f, y + f, f, 3, 2);
        bend(x + o.w - r, y + h - r, r, 0, 1);
        bend(x + r, y + h - r, r, 1, 2);
        if (kind === "sides")
            cr.lineTo(x, y - 40 * this.scale);
        else
            bend(x - f, y + f, f, 4, 3);
        if (!kind)
            cr.closePath();
    }

    // Liquid Glass was switched on or off in Settings
    boardChanged() {
        let look = [this.board.island_look, this.board.island_color].join(), eyes = this.board.eyes, hidden = this.board.island_hidden;
        super.boardChanged();
        if (hidden !== this.board.island_hidden) {
            this.close(true);
            this.hideTitle();
        }
        if (eyes !== this.board.eyes)
            this.newEyes();
        this.mood();
        if (this.panel && look !== [this.board.island_look, this.board.island_color].join())
            this.close(true);           // painted in the old colours: it opens again in the new ones
    }

    // from solid to glass, or back
    reglass() {
        this.close(true);
        this.makePane();
        this.look_ = null;
        this.behind();
        this.mood(true);
    }

    // -- the pointer

    // out of a window's way, and to be clicked: it comes when the pointer asks, and goes when that has left
    peekAt(x, y) {
        let p = this.place_;
        let peek = this.board.click && !this.panel && !!p &&
            (this.peek ? y < p.y + p.h + 12 * this.scale && x > p.x - 12 * this.scale && x < p.x + p.w + 12 * this.scale : this.tucked && this.inZone(x, y));
        if (peek !== !!this.peek) {
            this.peek = peek;
            this.mood();
        }
    }

    zone() {
        let p = this.place_ || {x: 0, y: 0, w: 0, h: 0}, m = this.area;
        return {x: p.x, width: p.w, y: m.y, height: this.tucked ? 2 : p.y + p.h - m.y};
    }

    // from the edge of the screen down, for a pointer thrown there stops above the island; and at the edge it may miss it a little
    inZone(x, y) {
        let p = this.place_, m = this.area, s = this.scale;
        if (this.board.island_hidden)           // only the very edge: below it is the bar, with what stands there to be clicked
            return y <= m.y + 1 && y >= m.y && Math.abs(x - m.x - m.width / 2) <= 120 * s;
        if (p && y <= m.y + 1 && y >= m.y) {
            let more = Math.max(24 * s, (240 * s - p.w) / 2);
            return x >= p.x - more && x <= p.x + p.w + more;
        }
        return super.inZone(x, y);
    }

    watchZone() {
        let [x, y] = global.get_pointer();
        this.glance(x, y);
        // a bar that hides is not told that the pointer left it over the island: it would stay
        let bar = this.panelAt(true);
        if (bar && bar._mouseEntered && !this.panel && !global.menuStackLength && y > bar.actor.y + bar.actor.get_height() + 1)
            bar._leavePanel();
        if (this.root && (this.root.visible || this.board.island_hidden) && !this.covered()) {
            super.watchZone();
            this.peekAt(x, y);
        }
    }

    // -- the Dashboard

    open() {
        if (this.panel || !this.root)
            return;
        this.dropSheet();
        this.sheets = this.pages();
        this.root.show();
        let s = this.scale, bar = TABS * s, sheet = new St.Widget({reactive: false});
        this.swipe = {sum: 0, at: 0, done: false};
        this.opens++;
        this.pictures = 0;
        this.pieces = [];
        // the pointer may be beside the island, at the edge of the screen: that counts until the Dashboard has grown under it
        let p = this.place_, more = Math.max(24 * this.scale, (240 * this.scale - p.w) / 2);
        this.held = {x: p.x - more, y: this.area.y, w: p.w + 2 * more, h: p.y + p.h - this.area.y};
        this.width = this.panelWidth();
        this.behind(this.width);            // before anything on it gets its colours
        sheet.set_pivot_point(0, 0);
        sheet.opacity = 0;
        let row = new St.Widget({layout_manager: new Clutter.BinLayout()});
        let tabs = this.tabRow(34 * s);
        row.add_child(tabs);
        sheet.add_child(row);
        this.body = new St.Bin({x_fill: true, y_fill: true});
        this.body.set_position(18 * s, bar + 2 * s);
        sheet.add_child(this.body);
        this.root.add_child(sheet);
        this.panel = sheet;
        this.parts = {bar: row, tabs: tabs, barH: bar, width: 0, height: 0, narrowest: tabs.get_preferred_width(-1)[1] + 40 * s};
        this.showTab(this.tab);
        this.fill();
        this.away = 0;
        this.every("watch", 50, () => {
            let [x, y] = global.get_pointer(), r = this.place_, near = 6 * s;
            let within = r => r && x >= r.x - near && x <= r.x + r.w + near && y >= this.area.y && y <= r.y + r.h + near;
            if (within(r))
                this.held = null;
            this.away = this.stays(within(r) || within(this.held)) ? 0 : this.away + 1;
            if (this.busyHands(x, y))
                return;
            if (this.away > 2 || global.menuStackLength > 0)
                this.close(false);
        });
        this.every("live", 1000, () => {        // only what has changed is drawn again
            if (this.stamp() !== this.shown)
                this.showTab(this.tab);
            else
                for (let tick of this.ticks)
                    tick();
        });
    }

    showTab(key, way) {
        this.steadyAt = GLib.get_monotonic_time() + 260000;
        super.showTab(key, way);
        if (this.clock && !this.clock.is_playing())
            this.clock.start();
    }

    resize(width, height) {
        let parts = this.parts, s = this.scale;
        width = Math.round(width);
        height = Math.round(height);
        if (!parts || parts.width === width && parts.height === height)
            return;
        if (parts.width)            // a smaller page: the pointer may be where the larger one was
            this.held = Object.assign({}, this.place_);
        parts.width = width;
        parts.height = height;
        this.full = {w: width, h: height + parts.barH};
        this.panel.set_size(this.full.w, this.full.h);
        parts.bar.set_size(width, parts.barH);
        this.body.set_size(width - 36 * s, height - 20 * s);
        this.aim(this.full.w, this.full.h);
    }

    steady() {
        return super.steady() && !this.clock.is_playing();
    }

    pressed_() {
        return this.root;
    }

    close(at_once) {
        for (let name of ["watch", "live", "tab"])
            this.stop(name);
        this.leaveCards(true);
        this.bars = null;
        this.ticks = [];
        if (!this.panel) {
            if (at_once)
                this.dropSheet();
            return;
        }
        this.leaving_ = this.panel;
        this.panel = this.body = this.parts = this.held = null;
        this.dwell = 0;
        if (at_once)
            this.dropSheet();
        if (this.gone || !this.root)
            return;
        this.syncSound();
        this.aim(this.pillW, this.pillH, at_once);
    }

    dropSheet() {
        let sheet = this.leaving_;
        this.leaving_ = null;
        if (!sheet)
            return;
        sheet.destroy();
        this.pieces = [];
        if (this.gone || !this.root)
            return;
        if (this.beheld)
            this.behind();
        this.fill();
        this.mood();
    }
}

function init(metadata) {
    EYES = readJson(metadata.path + "/eyes.json");
}

// Halo has the Dashboard in its frame: the island waits until that is gone
function look() {
    let framed = global.settings.get_strv("enabled-extensions").includes("framedeck@macmint");
    if (framed && island) {
        island.disable();
        island = null;
    } else if (!framed && !island) {
        island = new Island();
        island.enable();
    }
}

function enable() {
    watching = global.settings.connect("changed::enabled-extensions", look);
    look();
}

function disable() {
    global.settings.disconnect(watching);
    if (island)
        island.disable();
    island = null;
}
