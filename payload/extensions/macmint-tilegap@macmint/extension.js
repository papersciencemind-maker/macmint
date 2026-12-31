// MacMint Tile Gaps: when a window is tiled (drag to an edge, or Super+Arrow), place it with a gap instead of flush.
// Settings live in ~/.config/macmint/tilegap.json: {"enabled":true,"gap":12,"edges":true}
// A frame of glass round the windows (macmint-glass, window-glass.json) counts as part of them: tiles leave room for it.
const Meta = imports.gi.Meta;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Mainloop = imports.mainloop;

let ext = null;
let darkTitle = null;

// Calculator has no responsive layout: show the Advanced keys when its window is made wide, Basic when narrow again.
// Only the crossing of a width counts, so a mode picked by hand stays until the window crosses it.
class CalcMode {
    constructor() {
        this.timers = new Set()
        this.wins = new Map()
        this.sig = global.display.connect("window-created", (d, w) => this.watch(w))
        global.display.list_windows(0).forEach(w => this.watch(w))
    }

    watch(win) {
        // the class is not known yet when a window is created
        this.later(600, () => {
            if (this.wins.has(win) || !/^gnome-calculator$/i.test(win.get_wm_class() || "")) return
            let bus = win.get_gtk_unique_bus_name(), path = win.get_gtk_window_object_path()
            if (!bus || !path) return
            let st = { wide: null, actions: Gio.DBusActionGroup.get(Gio.DBus.session, bus, path) }
            st.actions.list_actions()   // starts fetching; the state is there a moment later, and then stays current
            st.ids = [win.connect("size-changed", () => this.check(win)), win.connect("unmanaged", () => this.wins.delete(win))]
            this.wins.set(win, st)
            this.later(200, () => this.check(win))
        })
    }

    later(ms, fn) {
        let id = Mainloop.timeout_add(ms, () => { this.timers.delete(id); try { fn() } catch (e) { global.logError(e) } return false })
        this.timers.add(id)
    }

    // Follows the size at once, so the new keys are drawn with the new window size (no second jump afterwards).
    check(win) {
        let st = this.wins.get(win)
        if (!st || !st.actions) return
        let w = win.get_frame_rect().width / (global.ui_scale || 1)
        let wide = w >= 900 ? true : w <= 820 ? false : st.wide
        if (wide === null || wide === st.wide) return
        let state = st.actions.get_action_state("mode")
        if (!state) return
        st.wide = wide
        let mode = state.unpack()   // financial, programming and keyboard are left alone
        if (mode === (wide ? "basic" : "advanced")) st.actions.activate_action("mode", new GLib.Variant("s", wide ? "advanced" : "basic"))
    }

    destroy() {
        global.display.disconnect(this.sig)
        this.wins.forEach((st, win) => st.ids.forEach(i => win.disconnect(i)))
        this.wins.clear()
        this.timers.forEach(i => Mainloop.source_remove(i))
    }
}

let calc = null;

// Split screen: dragging the edge two windows share resizes both, as on macOS and Windows. Cinnamon has no such link, so
// while one window is being resized, the windows on the other side of that edge (and the ones stacked in line with it) follow.
// Only windows that sit in a split count: ones holding at least two sides of the work area (a half, a quarter, a third).
class LinkedResize {
    constructor() {
        this.drag = null
        this.sigs = [global.display.connect("grab-op-begin", (...a) => this.begin(a[a.length - 2], a[a.length - 1])),
                     global.display.connect("grab-op-end", () => this.end())]
    }

    rect(win) {
        let r = win.get_frame_rect()
        return [r.x, r.y, r.x + r.width, r.y + r.height]   // left, top, right, bottom
    }

    inSplit(win) {
        if (!win || win.minimized || win.get_window_type() !== Meta.WindowType.NORMAL || !win.allows_resize()) return false
        if (win.get_maximized() === Meta.MaximizeFlags.BOTH) return false
        let wa = win.get_work_area_current_monitor(), r = this.rect(win), near = 48 + (ext ? ext.between : 0)
        let held = [r[0] - wa.x, r[1] - wa.y, wa.x + wa.width - r[2], wa.y + wa.height - r[3]].filter(d => Math.abs(d) <= near)
        return held.length >= 2
    }

    // which edges this grab drags: 0 left, 1 top, 2 right, 3 bottom
    edges(op) {
        let name = Object.keys(Meta.GrabOp).find(k => /RESIZING_[NSEW]+$/.test(k) && Meta.GrabOp[k] === (op & ~1024))
        if (!name) return []
        let at = { W: 0, N: 1, E: 2, S: 3 }
        return name.split("_").pop().split("").map(c => at[c])
    }

    begin(win, op) {
        this.end()
        try {
            let edges = this.edges(op)
            if (!edges.length || !this.inSplit(win)) return
            let others = global.display.list_windows(0).filter(w => w !== win && w.get_workspace() === win.get_workspace()
                && w.get_monitor() === win.get_monitor() && this.inSplit(w))
            let start = this.rect(win), follow = new Map(), near = 24 + (ext ? ext.between : 0)
            for (let e of edges) {
                let far = (e + 2) % 4, out = e >= 2 ? 1 : -1
                let along = e % 2 ? [0, 2] : [1, 3]
                let touches = (a, b) => Math.min(a[along[1]], b[along[1]]) - Math.max(a[along[0]], b[along[0]]) > 40
                // across the edge: their facing side starts where ours ends (with the gap between them)
                let across = others.filter(w => {
                    let r = this.rect(w), d = (r[far] - start[e]) * out
                    return d >= -near && d <= near && touches(r, start)
                })
                if (!across.length) continue
                // our side of it: windows ending on the same line, next to one of those
                let beside = others.filter(w => !across.includes(w) && Math.abs(this.rect(w)[e] - start[e]) <= near
                    && across.some(a => touches(this.rect(a), this.rect(w))))
                for (let [list, side] of [[across, far], [beside, e]]) for (let w of list) {
                    if (!follow.has(w)) follow.set(w, { start: this.rect(w), sides: [] })
                    let f = follow.get(w)
                    f.sides.push([side, e, f.start[side] - start[e]])
                }
            }
            if (!follow.size) return
            this.drag = { win: win, start: start, follow: follow, later: 0 }
            this.drag.ids = [win.connect("size-changed", () => this.soon()), win.connect("position-changed", () => this.soon())]
        } catch (e) { global.logError(e) }
    }

    soon() {
        let d = this.drag
        if (!d || d.later) return
        d.later = Meta.later_add(Meta.LaterType.BEFORE_REDRAW, () => { d.later = 0; if (this.drag === d) this.apply(); return false })
    }

    apply() {
        try {
            let now = this.rect(this.drag.win)
            this.drag.follow.forEach((f, w) => {
                let r = f.start.slice()
                for (let [side, edge, off] of f.sides) if (now[edge] !== this.drag.start[edge]) r[side] = now[edge] + off
                let cur = this.rect(w)
                if (r.every((v, i) => v === cur[i])) return
                if (w.tile_mode !== undefined && w.tile_mode !== Meta.TileMode.NONE) w.unmaximize(3)   // a tiled window ignores move_resize_frame
                w.move_resize_frame(true, r[0], r[1], Math.max(1, r[2] - r[0]), Math.max(1, r[3] - r[1]))
            })
        } catch (e) { global.logError(e) }
    }

    end() {
        let d = this.drag
        if (!d) return
        this.apply()
        this.drag = null
        if (d.later) Meta.later_remove(d.later)
        d.ids.forEach(i => d.win.disconnect(i))
        // remember the new places, so Super+Arrow still knows which part of the screen each window is in
        let all = [d.win, ...d.follow.keys()]
        Mainloop.timeout_add(250, () => {
            for (let w of all) try {
                if (!w._mm_rect) continue
                let r = w.get_frame_rect()
                w._mm_rect = [r.x, r.y, r.width, r.height]
            } catch (e) {}
            return false
        })
    }

    destroy() {
        this.end()
        this.sigs.forEach(i => global.display.disconnect(i))
    }
}

let linked = null;

// Title bar buttons: macmint-buttons writes their CSS; loaded here, into the program that draws the window frames, so a
// change shows at once. The frames are only redrawn when a title bar setting changes, so the title font is changed for a
// moment and put straight back.
// Apps that are dark whatever the desktop is: their title bar is asked to be dark too, so it is one with them.
const ALWAYS_DARK = /^spotify$/i

class DarkTitle {
    constructor() {
        this.timers = new Set()
        this.sig = global.display.connect("window-created", (d, w) => this.later(w))
        global.display.list_windows(0).forEach(w => this.later(w))
    }

    later(win) {
        // the class is not known yet when a window is created
        let id = Mainloop.timeout_add(600, () => {
            this.timers.delete(id)
            try { this.darken(win) } catch (e) { global.logError(e) }
            return false
        })
        this.timers.add(id)
    }

    darken(win) {
        if (!ALWAYS_DARK.test(win.get_wm_class() || "") || !win.get_xwindow || !win.get_xwindow()) return
        GLib.spawn_command_line_async("xprop -id " + win.get_xwindow() +
            " -f _GTK_THEME_VARIANT 8u -set _GTK_THEME_VARIANT dark")
    }

    destroy() {
        global.display.disconnect(this.sig)
        this.timers.forEach(id => Mainloop.source_remove(id))
        this.timers.clear()
    }
}

class ButtonCss {
    constructor() {
        const Gtk = imports.gi.Gtk, Gdk = imports.gi.Gdk
        this.screen = Gdk.Screen.get_default()
        this.provider = new Gtk.CssProvider()
        Gtk.StyleContext.add_provider_for_screen(this.screen, this.provider, Gtk.STYLE_PROVIDER_PRIORITY_USER + 1)
        this.Gtk = Gtk
        this.wm = new Gio.Settings({ schema_id: "org.cinnamon.desktop.wm.preferences" })
        this.file = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/window-buttons.css")
        this.css = ""; this.timer = 0; this.back = null; this.backTimer = 0
        this.mon = this.file.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null)
        this.mon.connect("changed", () => {
            if (this.timer) Mainloop.source_remove(this.timer)
            this.timer = Mainloop.timeout_add(60, () => { this.timer = 0; this.load(); return false })
        })
        this.load()
    }

    load() {
        let css = ""
        try {
            let [ok, bytes] = this.file.load_contents(null)
            css = imports.byteArray.toString(bytes)
        } catch (e) {}
        if (css === this.css) return
        this.css = css
        try { this.provider.load_from_data(css || "/* theme */") } catch (e) { global.logError(e) }   // "" would be refused
        this.redraw()
    }

    redraw() {
        if (this.back) return       // already on the way: putting the setting back redraws with the newest CSS
        let wm = this.wm
        if (wm.get_boolean("titlebar-uses-system-font")) {
            wm.set_boolean("titlebar-uses-system-font", false)
            this.back = () => wm.set_boolean("titlebar-uses-system-font", true)
        } else {
            let font = wm.get_string("titlebar-font")
            let other = font.replace(/ ([0-9]+)(\.[0-9]+)?$/, (m, n) => " " + n + ".01")
            if (other === font) return
            wm.set_string("titlebar-font", other)
            this.back = () => wm.set_string("titlebar-font", font)
        }
        this.backTimer = Mainloop.timeout_add(80, () => { this.backTimer = 0; this.restore(); return false })
    }

    restore() {
        let back = this.back
        this.back = null
        if (back) back()
    }

    destroy() {
        this.mon.cancel()
        if (this.timer) Mainloop.source_remove(this.timer)
        if (this.backTimer) Mainloop.source_remove(this.backTimer)
        this.restore()
        this.Gtk.StyleContext.remove_provider_for_screen(this.screen, this.provider)
        if (this.css) { this.redraw(); if (this.backTimer) Mainloop.source_remove(this.backTimer); this.restore() }
    }
}

let buttonCss = null;

class TileGap {
    constructor() {
        this.cfg = { enabled: false, gap: 12, edges: true }
        this.busy = new Set()
        this.timers = new Set()
        this.file = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/tilegap.json")
        this.frameFile = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/window-glass.json")
        this.read()
        this.mons = [this.file, this.frameFile].map(f => {
            let mon = f.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null)
            mon.connect("changed", () => { this.read(); this.keys(); this.relayout() })
            return mon
        })
        this.extSig = global.settings.connect("changed::enabled-extensions", () => { this.read(); this.keys(); this.relayout() })
        this.log = []
        this.sig0 = global.window_manager.connect("size-change", (wm, actor, change) => this.onChange(actor.meta_window, change))
        this.sig = global.window_manager.connect("size-changed", (wm, actor) => this.onSize(actor.meta_window))
        this.keys()
        // after a restart of Cinnamon nothing is known of the tiles that are there; the bars have to be in place first
        let id = Mainloop.timeout_add(1500, () => { this.timers.delete(id); this.adopt(); return false })
        this.timers.add(id)
    }

    // Super+Arrow. A window with a gap is no longer "tiled" as far as the window manager knows, so its own
    // Left/Right/Up/Down logic would start from scratch and jump about. While gaps are on we walk the same
    // grid ourselves (Left/Right/Up/Down step a window between the halves, corners and its free position),
    // placing each step with a gap in a single move. With gaps off the built-in handlers are put back.
    keys() {
        let on = this.on
        if (on === this.keysOn) return
        this.keysOn = on
        const dirs = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
        for (let n in dirs) {
            try {
                Meta.keybindings_set_custom_handler("push-tile-" + n, on ? (d, win) => this.push(win, dirs[n]) : null)
            } catch (e) { global.logError(e) }
        }
    }

    // where a window is on the grid: [column, row], each -1, 0 or 1; [0, 0] is "not tiled"
    cell(win) {
        let T = Meta.TileMode
        let m = {}
        m[T.LEFT] = [-1, 0]; m[T.RIGHT] = [1, 0]; m[T.TOP] = [0, -1]; m[T.BOTTOM] = [0, 1]
        m[T.ULC] = [-1, -1]; m[T.LLC] = [-1, 1]; m[T.URC] = [1, -1]; m[T.LRC] = [1, 1]
        if (m[win.tile_mode] && win.tile_mode !== T.NONE) return m[win.tile_mode]
        if (win._mm_cell && this.still(win)) return win._mm_cell
        return [0, 0]
    }

    push(win, d) {
        try {
            if (!win || win.get_window_type() !== Meta.WindowType.NORMAL || !win.allows_move() || !win.allows_resize()) return
            let [c, r] = this.cell(win)
            let nc = Math.max(-1, Math.min(1, c + d[0])), nr = Math.max(-1, Math.min(1, r + d[1]))
            if (nc === c && nr === r) return
            if (c === 0 && r === 0) { let f = win.get_frame_rect(); win._mm_free = [f.x, f.y, f.width, f.height] }
            if (nc === 0 && nr === 0) {
                let f = win._mm_free, wa = win.get_work_area_current_monitor()
                if (!f) f = [wa.x + wa.width * .15, wa.y + wa.height * .12, wa.width * .7, wa.height * .76].map(Math.round)   // tiled before Cinnamon started: not known
                this.busy.add(win)
                if (win.get_maximized()) win.unmaximize(3)
                if (f) win.move_resize_frame(true, f[0], f[1], f[2], f[3])
                win._mm_cell = null; win._mm_box = null; win._mm_rect = null
                let id = Mainloop.timeout_add(250, () => { this.timers.delete(id); this.busy.delete(win); return false })
                this.timers.add(id)
                return
            }
            let x = [[0, .5], [0, 1], [.5, 1]], y = [[0, .5], [0, 1], [.5, 1]]
            this.place(win, [x[nc + 1][0], y[nr + 1][0], x[nc + 1][1], y[nr + 1][1]], true)
        } catch (e) { global.logError(e) }
    }

    read() {
        try {
            let [ok, bytes] = this.file.load_contents(null)
            let d = JSON.parse(imports.byteArray.toString(bytes))
            this.cfg = { enabled: !!d.enabled, gap: Math.max(0, parseInt(d.gap) || 0), edges: d.edges !== false }
        } catch (e) { this.cfg = { enabled: false, gap: 12, edges: true } }
        this.frame = 0
        try {
            let d = JSON.parse(imports.byteArray.toString(this.frameFile.load_contents(null)[1]))
            if ((d.windows === "active" || d.windows === "all") && global.settings.get_strv("enabled-extensions").some(x => x.replace(/^!/, "") === "macmint-glass@macmint"))
                this.frame = Math.round((Number.isFinite(d.width) ? Math.max(4, Math.min(24, d.width)) : 10) * (global.ui_scale || 1))   // as macmint-glass reads it
        } catch (e) {}   // never chosen
    }

    // tiles are placed here, and not left to the window manager
    get on() { return this.cfg.enabled || this.frame > 0 }

    // between two tiles, in all
    get between() { return (this.cfg.enabled ? this.cfg.gap : 0) + 2 * this.frame }

    // how far a tile stays from the sides of its part of the screen: outer sides use the edge gap, sides shared with another tile half the gap
    insets(box, frame) {
        let g = this.cfg.enabled ? this.cfg.gap : 0, e = this.cfg.edges ? g : 0
        return [box[0] == 0 ? e : g / 2, box[1] == 0 ? e : g / 2, box[2] == 1 ? e : g / 2, box[3] == 1 ? e : g / 2].map(v => v + frame)
    }

    // -> left, top, width, height
    spot(win, box, frame) {
        let wa = win.get_work_area_current_monitor(), i = this.insets(box, frame)
        let l = wa.x + box[0] * wa.width + i[0], t = wa.y + box[1] * wa.height + i[1]
        let r = wa.x + box[2] * wa.width - i[2], b = wa.y + box[3] * wa.height - i[3]
        return [Math.round(l), Math.round(t), Math.round(r - l), Math.round(b - t)]
    }

    note(win, box, spot, insets) {
        win._mm_cell = [box[0] == 0 && box[2] < 1 ? -1 : box[0] > 0 && box[2] == 1 ? 1 : 0, box[1] == 0 && box[3] < 1 ? -1 : box[1] > 0 && box[3] == 1 ? 1 : 0]
        win._mm_box = box; win._mm_rect = spot; win._mm_in = insets
    }

    still(win) {
        let r = win.get_frame_rect(), o = win._mm_rect
        return !!o && Math.abs(r.x - o[0]) < 4 && Math.abs(r.y - o[1]) < 4 && Math.abs(r.width - o[2]) < 4 && Math.abs(r.height - o[3]) < 4
    }

    // windows that stand exactly where a tile would, with room for the frame or without
    adopt() {
        let T = Meta.TileMode
        let boxes = [T.LEFT, T.RIGHT, T.ULC, T.LLC, T.URC, T.LRC, T.TOP, T.BOTTOM].map(m => this.box(m)).filter(b => b)
        for (let w of global.display.list_windows(0)) try {
            if (w._mm_box && !w._mm_in) w._mm_box = null     // placed by an older version, before an upgrade
            if (w._mm_box || w.get_window_type() !== Meta.WindowType.NORMAL || w.get_maximized()) continue
            for (let box of boxes) for (let frame of [this.frame, 0]) {
                if (w._mm_box) break
                w._mm_rect = this.spot(w, box, frame)
                if (this.still(w)) this.note(w, box, w._mm_rect, this.insets(box, frame))
            }
            if (!w._mm_box) w._mm_rect = null
        } catch (e) { global.logError(e) }
        if (this.on) this.relayout()
    }

    // fractions of the work area for each tile mode: [left, top, right, bottom], 0..1
    box(mode) {
        let T = Meta.TileMode
        switch (mode) {
            case T.LEFT: return [0, 0, .5, 1]
            case T.RIGHT: return [.5, 0, 1, 1]
            case T.ULC: return [0, 0, .5, .5]
            case T.LLC: return [0, .5, .5, 1]
            case T.URC: return [.5, 0, 1, .5]
            case T.LRC: return [.5, .5, 1, 1]
            case T.TOP: return [0, 0, 1, .5]
            case T.BOTTOM: return [0, .5, 1, 1]
        }
        return null
    }

    // First moment we hear of a tile: replace it before anything is drawn, so there is one smooth move, not two.
    onChange(win, change) {
        if (!this.on || !win || this.busy.has(win) || change !== Meta.SizeChange.TILE) return
        if (win.get_window_type() !== Meta.WindowType.NORMAL) return
        Meta.later_add(Meta.LaterType.BEFORE_REDRAW, () => {
            let box = this.box(win.tile_mode)
            this.log.push("change mode=" + win.tile_mode)
            if (box) this.place(win, box)
            return false
        })
    }

    onSize(win) {
        if (!this.on || !win || this.busy.has(win)) return
        let box = this.box(win.tile_mode)
        if (!box || win.get_window_type() !== Meta.WindowType.NORMAL) return
        if (win._mm_placed && GLib.get_monotonic_time() - win._mm_placed < 600000) return   // already handled at the start
        // let the tiling animation settle, then replace the flush tile by a gapped one
        let id = Mainloop.timeout_add(60, () => {
            this.timers.delete(id)
            this.place(win, box)
            return false
        })
        this.timers.add(id)
    }

    // Settings changed (live preview): move the windows we placed, and the ones still tiled, to the new gap.
    relayout() {
        if (this.relayTimer) Mainloop.source_remove(this.relayTimer)
        this.relayTimer = Mainloop.timeout_add(120, () => {
            this.relayTimer = 0
            global.display.list_windows(0).forEach(w => {
                try {
                    if (w.minimized && !w._mm_box || w.get_window_type() !== Meta.WindowType.NORMAL) return
                    let tiled = this.box(w.tile_mode)
                    if (tiled && this.on) return this.place(w, tiled)
                    if (!w._mm_box || !w._mm_in || !this.still(w)) return
                    // each side moves by what its gap changed: a split dragged off the middle stays where it was dragged
                    let now = this.insets(w._mm_box, this.frame), d = now.map((v, i) => v - w._mm_in[i]), o = w._mm_rect
                    if (d.every(v => v === 0)) return
                    let spot = [o[0] + d[0], o[1] + d[1], o[2] - d[0] - d[2], o[3] - d[1] - d[3]].map(Math.round)
                    this.note(w, w._mm_box, spot, now)
                    w.move_resize_frame(true, ...spot)
                } catch (e) { global.logError(e) }
            })
            return false
        })
    }

    place(win, box, force) {
        try {
            if (!force && (!this.on || win.tile_mode !== undefined && !this.box(win.tile_mode))) return
            let spot = this.spot(win, box, this.frame)
            this.busy.add(win); win._mm_placed = GLib.get_monotonic_time()
            if (win.get_maximized() || (win.tile_mode !== undefined && this.box(win.tile_mode))) win.unmaximize(3)   // leaves the tile (a tiled window ignores move_resize_frame)
            win.move_resize_frame(true, ...spot)
            this.note(win, box, spot, this.insets(box, this.frame))
            let id = Mainloop.timeout_add(250, () => { this.timers.delete(id); this.busy.delete(win); return false })
            this.timers.add(id)
        } catch (e) { this.busy.delete(win); global.logError(e) }
    }

    destroy() {
        global.window_manager.disconnect(this.sig); global.window_manager.disconnect(this.sig0)
        global.settings.disconnect(this.extSig)
        this.cfg.enabled = false; this.frame = 0; this.keys()      // give the built-in Super+Arrow handlers back
        this.mons.forEach(m => m.cancel())
        if (this.relayTimer) Mainloop.source_remove(this.relayTimer)
        this.timers.forEach(i => Mainloop.source_remove(i))
    }
}

// Q in the Alt+Tab (Super+Tab) list closes the highlighted window, as on macOS; the list stays open for the next one.
// One press closes one window: holding Q down does not run through the whole list.
let unhookQ = null
function hookQ() {
    const Clutter = imports.gi.Clutter
    const proto = imports.ui.appSwitcher.appSwitcher.AppSwitcher.prototype
    const press = proto._keyPressEvent, release = proto._keyReleaseEvent
    const isQ = e => e && (e.get_key_symbol() === Clutter.KEY_q || e.get_key_symbol() === Clutter.KEY_Q)
    proto._keyPressEvent = function (actor, event) {
        if (!isQ(event)) return press.call(this, actor, event)
        let win = this._windows && this._windows[this._currentIndex]
        if (win && !this._mmQ && win.can_close()) win.delete(global.get_current_time())
        this._mmQ = true
        return true
    }
    proto._keyReleaseEvent = function (actor, event) {
        if (isQ(event)) this._mmQ = false
        return release.call(this, actor, event)
    }
    return () => { proto._keyPressEvent = press; proto._keyReleaseEvent = release }
}

function init() {}
function enable() {
    ext = new TileGap(); calc = new CalcMode()
    try { linked = new LinkedResize() } catch (e) { global.logError(e) }
    try { buttonCss = new ButtonCss() } catch (e) { global.logError(e) }
    try { unhookQ = hookQ() } catch (e) { global.logError(e) }
    try { darkTitle = new DarkTitle() } catch (e) { global.logError(e) }
}
function disable() {
    if (unhookQ) { unhookQ(); unhookQ = null }
    if (ext) { ext.destroy(); ext = null }
    if (calc) { calc.destroy(); calc = null }
    if (linked) { linked.destroy(); linked = null }
    if (buttonCss) { buttonCss.destroy(); buttonCss = null }
    if (darkTitle) { darkTitle.destroy(); darkTitle = null }
}
