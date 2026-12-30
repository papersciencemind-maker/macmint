// Liquid Glass for the windows of apps. An app cannot see what is behind its window; Cinnamon can. The app leaves its
// background empty and says on the session bus where its panel is; the glass is put into the window's own actor, under
// what the app draws, so it moves, fades and is stacked with it.
//   org.macmint.Glass  /org/macmint/Glass
//   Show(xid, json)  json: {x, y, w, h, corner, squircle, unit, dark, alpha, mist: {...}, hump, enter, leave}, in screen pixels from the
//                    window's top left corner; called again whenever something of it changes. It is drawn together
//                    with the picture the app paints next, so the two never part while they move.
//                    enter: [x, y] the window swells out of this point of it (0 to 1) when it comes; leave: sinks back
//                    gleam, tiles, tile_corner, clip: see glass.js; label: {x, y, w, h, alpha}: a small pane of its own
//   Hide(xid)
//   Version          2: knows gleam, tiles and label
//   Resting          why there is no Liquid Glass now ("battery", "contrast"...), or "": the app then draws Solid
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const {getCurrentExtension} = imports.ui.extension;
const Glass = getCurrentExtension ? getCurrentExtension().imports.glass : require("./glass");       // Cinnamon 6.8, 6.6

const NAME = "org.macmint.Glass", PATH = "/org/macmint/Glass";
const FACE = `<node><interface name="${NAME}">
<method name="Show"><arg type="u" direction="in"/><arg type="s" direction="in"/></method>
<method name="Hide"><arg type="u" direction="in"/></method>
<property name="Resting" type="s" access="read"/>
<property name="Version" type="u" access="read"/>
</interface></node>`;

let service = null;
let painted = 0;            // when the screen was last drawn

// the glass of one window
class Window {
    constructor(xid, sender) {
        this.xid = xid;
        this.sender = sender;
        this.signals = [];
        this.around = [];
        this.idle = this.late = 0;
        this.actor = this.pane = this.tag = this.next = null;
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
            this.actor = this.pane = this.tag = null;   // the glass went with it
            this.signals = [];
            this.drop(this.around);
        });
        this.listen(this.signals, this.actor, "damaged", () => {
            if (this.next)
                this.apply();
            else
                this.ahead = GLib.get_monotonic_time();         // the picture was quicker than the word of it
        });
        this.listen(this.signals, this.actor, "notify::position", () => this.place());
        this.listen(this.signals, this.actor, "notify::visible", () => this.soon());
        this.fill();
        if (this.o && this.o.enter && this.actor.ease) {
            this.pane.actor.opacity = 0;
            if (this.actor.mapped)
                this.enter();
            else            // what is not on the screen yet would jump to the end at once
                this.listen(this.signals, this.actor, "notify::mapped", () => this.pane && this.pane.actor.opacity === 0 && this.enter());
        }
        return true;
    }

    enter() {
        if (!this.o || !this.o.enter || !this.actor.mapped)
            return;
        this.actor.set_pivot_point(...this.o.enter);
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
        for (let pane of [this.pane, this.tag])
            if (pane)
                pane.actor.visible = false;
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
        if (o.leave && !this.leaving && this.actor.ease) {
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
            this.listen(this.around, a, "notify::position", () => this.place());
        let desktops = global.get_background_actors ? global.get_background_actors() : [global.background_actor];
        for (let pane of [this.pane, this.tag])
            if (pane)
                pane.fill(desktops.filter(a => a).concat(below));
        this.place();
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
        this.drop(this.signals);
        this.drop(this.around);
        for (let pane of [this.pane, this.tag])
            if (pane)
                pane.destroy();
        this.actor = this.pane = this.tag = null;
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
            w.show(JSON.parse(json));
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
        invocation.return_value(null);
    }

    get Resting() {
        return this.rest.due;
    }

    get Version() {
        return 2;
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
}

function disable() {
    if (service)
        service.end();
    service = null;
}
