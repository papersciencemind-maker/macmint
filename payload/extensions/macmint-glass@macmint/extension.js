// Liquid Glass for the windows of apps. An app cannot see what is behind its window; Cinnamon can. The app leaves its
// background empty and says on the session bus where its panel is; the glass is put into the window's own actor, under
// what the app draws, so it moves, fades and is stacked with it.
//   org.macmint.Glass  /org/macmint/Glass
//   Show(xid, json)  json: {x, y, w, h, corner, squircle, unit, dark, alpha, mist: {...}, hump, enter, leave}, in screen pixels from the
//                    window's top left corner; called again whenever something of it changes. It is drawn together
//                    with the picture the app paints next, so the two never part while they move.
//                    enter: [x, y] the window swells out of this point of it (0 to 1) when it comes; leave: sinks back
//                    gleam, tiles, tile_corner, clip: see glass.js; label: {x, y, w, h, alpha}: a small pane of its own
//                    whole: with enter and leave, the window is faded as one with its glass
//                    scene: {x, y, w, h, panes: [{x, y, w, h, corner, power}...]}: a small copy of the wallpaper with
//                    glass on it, for MacMint Settings; clip then says which part of the window it may show in
//   Hide(xid)
//   Version          2: knows gleam, tiles and label; 3: whole and scene
//   Resting          why there is no Liquid Glass now ("battery", "contrast"...), or "": the app then draws Solid
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Main = imports.ui.main;
const Meta = imports.gi.Meta;
const {getCurrentExtension} = imports.ui.extension;
const Glass = getCurrentExtension ? getCurrentExtension().imports.glass : require("./glass");       // Cinnamon 6.8, 6.6

const NAME = "org.macmint.Glass", PATH = "/org/macmint/Glass";
const FACE = `<node><interface name="${NAME}">
<method name="Show"><arg type="u" direction="in"/><arg type="s" direction="in"/></method>
<method name="Hide"><arg type="u" direction="in"/></method>
<property name="Resting" type="s" access="read"/>
<property name="Version" type="u" access="read"/>
</interface></node>`;

// Frames of glass round the windows: which ("off", "active", "all") and how wide, chosen on the Windows page of Settings
const CHOICE = GLib.get_user_config_dir() + "/macmint/window-glass.json";
const FRAMED = [Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG, Meta.WindowType.UTILITY];
const FULL = Meta.MaximizeFlags.HORIZONTAL | Meta.MaximizeFlags.VERTICAL;

let service = null, frames = null;
let painted = 0;            // when the screen was last drawn

// the glass of one window
class Window {
    constructor(xid, sender) {
        this.xid = xid;
        this.sender = sender;
        this.signals = [];
        this.around = [];
        this.idle = this.late = 0;
        this.actor = this.pane = this.tag = this.next = this.stand = null;
        this.bits = [];
        this.moved = Glass.calm(() => this.place());
        this.watch = Gio.bus_watch_name_on_connection(Gio.DBus.session, sender, Gio.BusNameWatcherFlags.NONE, null,
                                                      () => service && service.forget(this.xid));      // the app has gone
    }

    // the actor may come later than the app's first call: a window is announced before it is mapped
    find() {
        if (this.actor)
            return true;
        this.actor = global.get_window_actors().find(a => a.meta_window && a.meta_window.get_xwindow() === this.xid) || null;
        if (!this.actor)
            return false;
        this.pane = new Glass.Pane("mist");
        this.actor.insert_child_at_index(this.pane.actor, 0);
        this.listen(this.signals, this.actor, "destroy", () => {
            this.actor = this.pane = this.tag = this.stand = null;      // the glass went with it
            this.bits = [];
            this.signals = [];
            this.drop(this.around);
        });
        this.listen(this.signals, this.actor, "damaged", () => {
            if (this.next)
                this.apply();
            else
                this.ahead = GLib.get_monotonic_time();         // the picture was quicker than the word of it
        });
        this.listen(this.signals, this.actor, "notify::position", this.moved);
        this.listen(this.signals, this.actor, "notify::visible", () => this.soon());
        this.fill();
        if (this.o && this.o.enter && this.actor.ease) {
            this.entered = false;
            this.pane.actor.opacity = this.o.whole ? 255 : 0;
            if (this.o.whole)
                this.actor.opacity = 0;
            if (this.actor.mapped)
                this.enter();
            else            // what is not on the screen yet would jump to the end at once
                this.listen(this.signals, this.actor, "notify::mapped", () => this.pane && !this.entered && this.enter());
        }
        return true;
    }

    enter() {
        if (!this.o || !this.o.enter || !this.actor.mapped)
            return;
        this.entered = true;
        this.actor.set_pivot_point(...this.o.enter);
        if (this.o.whole) {         // it comes out of its corner in one piece, a touch past its size, and settles
            this.actor.set_scale(0.84, 0.84);
            this.actor.opacity = 0;
            this.actor.ease({opacity: 255, delay: 30, duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this.actor.ease({scale_x: 1, scale_y: 1, delay: 30, duration: 360, mode: Clutter.AnimationMode.EASE_OUT_BACK});
            return;
        }
        this.actor.set_scale(0.9, 0.9);
        this.actor.ease({scale_x: 1, scale_y: 1, duration: 300, mode: Clutter.AnimationMode.EASE_OUT_BACK});
        // the app fades its own picture, which the glass is not part of
        this.pane.actor.ease({opacity: 255, duration: 170, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
    }

    listen(list, object, signal, callback) {
        list.push([object, object.connect(signal, callback)]);
    }

    drop(list) {
        for (let [object, id] of list.splice(0))
            object.disconnect(id);
    }

    // The app says where its glass is just before it paints. That picture comes here a moment later: the glass waits for it.
    show(o) {
        let first = !this.actor || !this.o || !this.pane.actor.visible;
        this.next = o;
        // its picture is here already, and has not been on the screen yet
        let here = this.ahead && (this.ahead > painted || GLib.get_monotonic_time() - this.ahead < 8000);
        if (first && !this.actor || here) {
            this.ahead = 0;
            this.apply();
            return;
        }
        if (!this.late)
            this.late = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, () => {      // it had nothing to paint
                this.late = 0;
                if (this.next)
                    this.apply();
                return GLib.SOURCE_REMOVE;
            });
    }

    // no glass for now; the pane is kept, a dock comes and goes all day
    rest() {
        this.o = this.next = null;
        this.drop(this.around);
        for (let actor of [this.pane && this.pane.actor, this.tag && this.tag.actor, this.stand])
            if (actor)
                actor.visible = false;
    }

    apply() {
        let o = this.next || this.o, fresh = !this.o;
        this.next = null;
        if (!o)
            return;
        this.o = o;
        let known = !!this.actor;
        if (!this.find())
            return;
        if (known && fresh)
            this.fill();
        if (o.whole && !!o.leave !== !!this.leaving && this.actor.ease) {
            let out = !!o.leave;
            this.actor.ease({scale_x: out ? 0.9 : 1, scale_y: out ? 0.9 : 1, opacity: out ? 0 : 255, duration: 160,
                             mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        } else if (o.leave && !this.leaving && this.actor.ease) {
            this.actor.ease({scale_x: 0.94, scale_y: 0.94, duration: 130, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this.pane.actor.ease({opacity: 0, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        } else if (this.leaving && !o.leave && this.actor.ease) {        // opened again on its way out
            this.actor.ease({scale_x: 1, scale_y: 1, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            this.pane.actor.ease({opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        this.leaving = !!o.leave;
        this.place();
        if (!o.enter)               // else it fades by itself
            this.pane.actor.opacity = Math.round(255 * Math.max(0, Math.min(1, Number.isFinite(o.alpha) ? o.alpha : 1)));
        this.pane.actor.visible = o.w > 1 && o.h > 1;
        if (this.pane.actor.visible)
            this.pane.shape(o);
        this.name(o);
        this.scenery();
    }

    // where what the app paints begins in the window's actor: a title bar comes before it
    offset() {
        let w = this.actor.meta_window, frame = w.get_frame_rect();
        try {
            let client = w.frame_rect_to_client_rect(frame), buffer = w.get_buffer_rect();
            return [client.x - buffer.x, client.y - buffer.y];
        } catch (e) {
            return [0, 0];
        }
    }

    // a stand with a piece of the wallpaper, made small, and panes of glass over it
    scenery() {
        let s = this.o && this.o.scene;
        if (this.stand)
            this.stand.visible = !!s;
        if (!s || !this.actor)
            return;
        if (!this.stand) {
            this.stand = new Clutter.Actor();
            this.wall = new Clutter.Actor({clip_to_allocation: true});
            this.stand.add_child(this.wall);
            this.actor.insert_child_at_index(this.stand, 0);
            this.papers = null;
        }
        this.stand.set_position(...this.offset());
        this.stand.set_clip(...(this.o.clip || [0, 0, this.actor.width, this.actor.height]));
        this.wall.set_position(s.x, s.y);
        this.wall.set_size(s.w, s.h);
        // the wallpaper: Cinnamon's, and that of a program that puts a video there; not the icons on it
        let papers = (global.get_background_actors ? global.get_background_actors() : [global.background_actor]).filter(a => a)
            .concat(global.get_window_actors().filter(a => a.visible && a.meta_window && !/nemo/i.test(a.meta_window.get_wm_class() || "") &&
                                                           a.meta_window.get_window_type() === Meta.WindowType.DESKTOP));
        if (!this.papers || papers.length !== this.papers.length || papers.some((a, i) => a !== this.papers[i])) {
            this.papers = papers;
            this.wall.destroy_all_children();
            for (let paper of papers) {
                let copy = new Clutter.Clone({source: paper}), id = paper.connect("destroy", () => {
                    copy.from = null;
                    copy.destroy();
                    this.papers = null;
                });
                copy.from = paper;
                copy.connect("destroy", () => copy.from && copy.from.disconnect(id));
                this.wall.add_child(copy);
            }
        }
        let m = Main.layoutManager.primaryMonitor, k = Math.max(s.w / m.width, s.h / m.height);
        for (let copy of this.wall.get_children()) {
            copy.set_scale(k, k);
            copy.set_position((copy.from.x - m.x) * k - (m.width * k - s.w) / 2, (copy.from.y - m.y) * k - (m.height * k - s.h) / 2);
        }
        while (this.bits.length < s.panes.length) {
            let pane = new Glass.Pane("mist");
            this.stand.add_child(pane.actor);
            pane.fill([this.wall]);
            this.bits.push(pane);
        }
        this.bits.forEach((pane, i) => {
            let p = s.panes[i];
            pane.actor.visible = !!p;
            if (!p)
                return;
            pane.actor.set_position(p.x, p.y);
            pane.place(p.x, p.y);
            pane.shape({w: p.w, h: p.h, corner: p.corner, power: p.power, unit: this.o.unit, dark: this.o.dark, mist: this.o.mist, gleam: 1});
        });
    }

    // the name over a dock's icon, on a drop of the same glass
    name(o) {
        let l = o.label;
        if (l && !this.tag) {
            this.tag = new Glass.Pane("mist");
            this.actor.insert_child_above(this.tag.actor, this.pane.actor);
            this.fill();
        }
        if (!this.tag)
            return;
        this.tag.actor.visible = !!l && l.w > 1 && l.alpha > 0.01;
        if (!this.tag.actor.visible)
            return;
        this.tag.actor.opacity = Math.round(255 * Math.min(1, l.alpha));
        this.tag.shape({w: l.w, h: l.h, corner: l.h / 2, power: 2, unit: o.unit, dark: o.dark, mist: o.mist, gleam: o.gleam});
    }

    place() {
        if (!this.actor || !this.o)
            return;
        this.pane.actor.set_position(this.o.x, this.o.y);
        this.pane.place(this.actor.x + this.o.x, this.actor.y + this.o.y);
        let l = this.o.label;
        if (this.tag && l) {
            this.tag.actor.set_position(l.x, l.y);
            this.tag.place(this.actor.x + l.x, this.actor.y + l.y);
        }
    }

    // the wallpaper and the windows below this one, bottom first
    fill() {
        this.drop(this.around);
        if (!this.actor || !this.o)
            return;
        let all = global.get_window_actors(), at = all.indexOf(this.actor);
        let below = this.actor.visible ? all.slice(0, Math.max(0, at)).filter(a => a.visible && a.width > 1) : [];
        for (let a of all) {
            if (a === this.actor)
                continue;
            this.listen(this.around, a, "notify::visible", () => this.soon());
            this.listen(this.around, a, "destroy", () => {
                this.around = this.around.filter(([object]) => object !== a);
                this.soon();
            });
        }
        for (let a of below)
            this.listen(this.around, a, "notify::position", this.moved);
        let desktops = global.get_background_actors ? global.get_background_actors() : [global.background_actor];
        for (let pane of [this.pane, this.tag])
            if (pane)
                pane.fill(desktops.filter(a => a).concat(below));
        this.place();
        this.scenery();
    }

    soon() {
        if (!this.idle)
            this.idle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this.idle = 0;
                if (this.actor)
                    this.fill();
                else if (this.o)
                    this.apply();
                return GLib.SOURCE_REMOVE;
            });
    }

    end() {
        Gio.bus_unwatch_name(this.watch);
        if (this.idle)
            GLib.source_remove(this.idle);
        if (this.late)
            GLib.source_remove(this.late);
        this.idle = this.late = 0;
        this.moved.end();
        this.drop(this.signals);
        this.drop(this.around);
        for (let pane of [this.pane, this.tag])
            if (pane)
                pane.destroy();
        if (this.stand)
            this.stand.destroy();
        this.bits = [];
        this.actor = this.pane = this.tag = this.stand = null;
    }
}

function surfaceOf(actor) {
    return actor.get_children().find(a => Meta.SurfaceActor && a instanceof Meta.SurfaceActor || a.constructor.name.includes("SurfaceActor")) || null;
}

// The frames. Each lies in its window's own actor, under the window's picture, so it moves, fades and is stacked with it.
// Behind the glass are the wallpaper and the pictures of the windows below, without their frames.
class Frames {
    constructor() {
        this.all = new Map();           // window's actor -> {pane, signals, behind, edges}
        this.watched = new Map();       // window's actor -> what is listened to
        this.idle = 0;
        this.moved = Glass.calm(() => this.follow());
        this.signals = [];
        this.rest = new Glass.Rest(() => this.soon(true));
        this.file = Gio.File.new_for_path(CHOICE).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.file.connect("changed", () => this.read());
        for (let [object, signal, fresh] of [[global.display, "restacked"], [global.display, "notify::focus-window"], [global.window_manager, "map"],
                                             [global.window_manager, "switch-workspace"], [global.display, "showing-desktop-changed"],
                                             [Main.layoutManager, "monitors-changed", true]]) {
            try {
                this.signals.push([object, object.connect(signal, () => this.soon(fresh))]);
            } catch (e) {               // not in this version
            }
        }
        this.wallpaper = new Gio.Settings({schema_id: "org.cinnamon.desktop.background"});
        this.signals.push([this.wallpaper, this.wallpaper.connect("changed", () => this.soon(true))]);
        // Rounded Corners says there which windows it rounds, and how much
        this.rounds = global.roundedCornersNotifier;
        if (this.rounds && this.rounds.connect)
            this.listenRounds();
        this.read();
    }

    read() {
        let o = {};
        try {
            o = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(CHOICE)[1])) || {};
        } catch (e) {                   // never chosen
        }
        this.which = ["active", "all"].includes(o.windows) ? o.windows : "off";
        this.ring = Number.isFinite(o.width) ? Math.max(4, Math.min(24, o.width)) : 10;
        this.soon(true);
    }

    // fresh: how they look may have changed, not only which there are
    soon(fresh) {
        this.fresh = this.fresh || !!fresh;
        if (!this.idle)
            this.idle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this.idle = 0;
                this.sync();
                return GLib.SOURCE_REMOVE;
            });
    }

    wants(actor) {
        let w = actor.meta_window;
        if (!w || !FRAMED.includes(w.get_window_type()) || w.is_fullscreen() || w.get_maximized() === FULL || !actor.visible)
            return false;
        if (this.which === "active" && !w.has_focus())
            return false;
        // an app that is glass itself; not one with a piece of it in its window, as Settings has
        let own = service && service.windows.get(w.get_xwindow()), pane = own && own.pane && own.pane.actor, frame = w.get_frame_rect();
        if (pane && pane.visible && pane.width * pane.height > 0.7 * frame.width * frame.height)
            return false;
        // what Rounded Corners leaves out has a shape of its own: a pet on the desktop, a dock. It may be on and round none at all
        return this.rounding ? w._roundedCornersRadius !== undefined : !w.skip_taskbar;
    }

    sync() {
        let fresh = this.fresh, actors = global.get_window_actors(), wanted = new Set(), covered = new Set();
        this.fresh = false;
        if (!this.rounds && global.roundedCornersNotifier)              // it came later than this
            this.listenRounds();
        let rounds = global.roundedCornersNotifier;
        this.rounding = !!rounds && rounds.enabled && actors.some(a => a.meta_window && a.meta_window._roundedCornersRadius !== undefined);
        if (this.which !== "off" && !this.rest.due)
            for (let actor of actors.slice().reverse()) {               // from the top: under a window that fills the screen none is seen
                let w = actor.meta_window;
                if (!w || !actor.visible)
                    continue;
                if (!covered.has(w.get_monitor()) && this.wants(actor))
                    wanted.add(actor);
                if ((w.is_fullscreen() || w.get_maximized() === FULL) && w.get_window_type() !== Meta.WindowType.DESKTOP)
                    covered.add(w.get_monitor());
            }
        for (let actor of [...this.all.keys()])
            if (!wanted.has(actor))
                this.take(actor);
        // a window may move under the glass of any above it, and one without a frame may come to need it
        if (this.which !== "off")
            for (let actor of actors)
                if (actor.meta_window && !this.watched.has(actor))
                    this.watch(actor);
        if (!wanted.size) {
            this.fresh = fresh;         // for the first frame there is
            return;
        }
        if (fresh || this.dark === undefined) {
            let m = Main.layoutManager.primaryMonitor, light = Glass.brightness(m.x, m.y, m.width, m.height);
            this.dark = light === null || light < 0.45;
        }
        let desktops = (global.get_background_actors ? global.get_background_actors() : [global.background_actor]).filter(a => a);
        let below = [];
        for (let actor of actors) {
            if (wanted.has(actor)) {
                let f = this.all.get(actor) || this.give(actor);
                if (f) {
                    let behind = desktops.concat(below);
                    if (!f.behind || behind.length !== f.behind.length || behind.some((a, i) => (a[0] || a) !== (f.behind[i][0] || f.behind[i]))) {
                        f.behind = behind;
                        f.pane.fill(behind);
                    }
                    this.fit(actor, fresh);
                }
            }
            let surface = actor.visible && actor.width > 1 && surfaceOf(actor);
            if (surface)
                below.push([surface, actor]);
        }
    }

    listenRounds() {
        this.rounds = global.roundedCornersNotifier;
        if (this.rounds.connect)
            this.told = ["radius-changed", "enabled", "disabled"].map(name => this.rounds.connect(name, () => this.soon(true)));
    }

    watch(actor) {
        let w = actor.meta_window, list = [];
        let listen = (object, signal, callback) => list.push([object, object.connect(signal, callback)]);
        listen(actor, "notify::position", this.moved);
        listen(actor, "notify::visible", () => this.soon());
        for (let side of ["maximized-horizontally", "maximized-vertically", "fullscreen"])
            listen(w, "notify::" + side, () => this.soon());
        listen(actor, "destroy", () => {
            if (this.all.has(actor))
                this.all.get(actor).sized.end();
            for (let [object, id] of list.concat(this.all.has(actor) ? this.all.get(actor).signals : []))
                if (object === w)
                    w.disconnect(id);
            this.watched.delete(actor);
            this.all.delete(actor);             // its frame went with it
            this.soon();
        });
        this.watched.set(actor, list);
    }

    follow() {
        for (let [actor, f] of this.all)
            f.pane.place(actor.x + f.x, actor.y + f.y);
    }

    give(actor) {
        let surface = surfaceOf(actor);
        if (!surface)
            return null;
        let pane;
        try {
            pane = new Glass.Pane("frame");
        } catch (e) {                   // this Cinnamon cannot draw it
            this.which = "off";
            return null;
        }
        actor.insert_child_below(pane.actor, surface);
        let w = actor.meta_window, f = {pane: pane, x: 0, y: 0, signals: [], sized: Glass.calm(() => this.fit(actor))};
        for (let [object, signal] of [[actor, "notify::size"], [surface, "notify::size"], [w, "size-changed"], [w, "position-changed"]])
            f.signals.push([object, object.connect(signal, f.sized)]);
        this.all.set(actor, f);
        return f;
    }

    // as large as what is on the screen: the window's picture follows its new size a moment later
    fit(actor, fresh) {
        let f = this.all.get(actor), w = actor.meta_window, surface = surfaceOf(actor);
        if (!f || !surface)
            return;
        let frame = w.get_frame_rect(), buffer = w.get_buffer_rect(), wide = Math.round(surface.width), high = Math.round(surface.height);
        if (!f.edges || wide === buffer.width && high === buffer.height)
            f.edges = [frame.x - buffer.x, frame.y - buffer.y, buffer.width - frame.width, buffer.height - frame.height];
        let unit = global.ui_scale || 1, ring = Math.round(this.ring * unit), [left, top, more, taller] = f.edges;
        let round = w._roundedCornersRadius ? w._roundedCornersRadius.find(r => r !== null) : undefined, known = Number.isFinite(round);
        let look = [left - ring + surface.x, top - ring + surface.y, wide - more + 2 * ring, high - taller + 2 * ring, round, ring, this.dark].join();
        if (look === f.look && !fresh)
            return;
        f.look = look;
        f.x = left - ring + surface.x;
        f.y = top - ring + surface.y;
        f.pane.actor.set_position(f.x, f.y);
        f.pane.place(actor.x + f.x, actor.y + f.y);
        // a squircle of the window's corner reaches 1.5 times its radius; where the corner is the app's own, more is drawn under it
        f.pane.shape({w: wide - more + 2 * ring, h: high - taller + 2 * ring, corner: ((known ? round : 9) * unit) * 1.5 + ring, power: 3, unit: unit,
                      dark: this.dark, gleam: 1, ring: ring + (known ? 2 : 6) * unit});
    }

    take(actor) {
        let f = this.all.get(actor);
        this.all.delete(actor);
        for (let [object, id] of f.signals)
            object.disconnect(id);
        f.sized.end();
        f.pane.destroy();
    }

    end() {
        if (this.idle)
            GLib.source_remove(this.idle);
        this.moved.end();
        for (let actor of [...this.all.keys()])
            this.take(actor);
        for (let list of this.watched.values())
            for (let [object, id] of list)
                object.disconnect(id);
        for (let [object, id] of this.signals)
            object.disconnect(id);
        if (this.told)
            this.told.forEach(id => this.rounds.disconnect(id));
        this.file.cancel();
        this.rest.end();
    }
}

class Service {
    constructor() {
        this.windows = new Map();
        this.rest = new Glass.Rest(() => this.told());
        this.object = Gio.DBusExportedObject.wrapJSObject(FACE, this);
        this.object.export(Gio.DBus.session, PATH);
        this.name = Gio.bus_own_name_on_connection(Gio.DBus.session, NAME, Gio.BusNameOwnerFlags.REPLACE, null, null);
        this.signals = [[global.display, "window-created"], [global.display, "restacked"], [global.window_manager, "map"],
                        [global.window_manager, "switch-workspace"],
                        [global.stage, "after-paint", () => painted = GLib.get_monotonic_time()]].map(([object, signal, act]) => {
            let id = 0;
            try {
                id = object.connect(signal, act || (() => this.changed()));
            } catch (e) {           // not in this version
            }
            return [object, id];
        }).filter(([, id]) => id);
    }

    changed() {
        for (let w of this.windows.values())
            w.soon();
    }

    ShowAsync([xid, json], invocation) {
        try {
            let w = this.windows.get(xid);
            if (!w)
                this.windows.set(xid, w = new Window(xid, invocation.get_sender()));
            let o = JSON.parse(json);
            // the app has already chosen between MacMint's look and its own (liquid.py): not to be asked again here
            o.mist = Object.assign({}, o.mist, {follow: false, seen: Number.MAX_SAFE_INTEGER});
            w.show(o);
            if (frames && frames.which !== "off")
                frames.soon();          // it may be glass itself now, or no longer
            invocation.return_value(null);
        } catch (e) {
            global.logError(e);
            invocation.return_dbus_error(NAME + ".Failed", String(e));
        }
    }

    HideAsync([xid], invocation) {
        let w = this.windows.get(xid);
        if (w)
            w.rest();
        if (w && frames && frames.which !== "off")
            frames.soon();
        invocation.return_value(null);
    }

    get Resting() {
        return this.rest.due;
    }

    get Version() {
        return 3;
    }

    told() {
        this.object.emit_property_changed("Resting", new GLib.Variant("s", this.rest.due));
    }

    forget(xid) {
        let w = this.windows.get(xid);
        if (w)
            w.end();
        this.windows.delete(xid);
    }

    end() {
        for (let xid of [...this.windows.keys()])
            this.forget(xid);
        for (let [object, id] of this.signals)
            object.disconnect(id);
        Gio.bus_unown_name(this.name);
        this.object.unexport();
        this.rest.end();
    }
}

function init() {}

function enable() {
    service = new Service();
    try {
        frames = new Frames();
    } catch (e) {
        global.logError(e);
    }
}

function disable() {
    if (frames)
        frames.end();
    frames = null;
    if (service)
        service.end();
    service = null;
}
