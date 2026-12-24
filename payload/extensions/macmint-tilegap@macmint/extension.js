// MacMint Tile Gaps: when a window is tiled (drag to an edge, or Super+Arrow), place it with a gap instead of flush.
// Settings live in ~/.config/macmint/tilegap.json: {"enabled":true,"gap":12,"edges":true}
const Meta = imports.gi.Meta;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Mainloop = imports.mainloop;

let ext = null;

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

class TileGap {
    constructor() {
        this.cfg = { enabled: false, gap: 12, edges: true }
        this.busy = new Set()
        this.timers = new Set()
        this.file = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/tilegap.json")
        this.read()
        this.mon = this.file.monitor_file(Gio.FileMonitorFlags.NONE, null)
        this.mon.connect("changed", () => { this.read(); this.keys(); this.relayout() })
        this.log = []
        this.sig0 = global.window_manager.connect("size-change", (wm, actor, change) => this.onChange(actor.meta_window, change))
        this.sig = global.window_manager.connect("size-changed", (wm, actor) => this.onSize(actor.meta_window))
        this.keys()
    }

    // Super+Arrow. A window with a gap is no longer "tiled" as far as the window manager knows, so its own
    // Left/Right/Up/Down logic would start from scratch and jump about. While gaps are on we walk the same
    // grid ourselves (Left/Right/Up/Down step a window between the halves, corners and its free position),
    // placing each step with a gap in a single move. With gaps off the built-in handlers are put back.
    keys() {
        let on = this.cfg.enabled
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
        if (win._mm_cell && win._mm_rect) {
            let r = win.get_frame_rect(), o = win._mm_rect
            if (Math.abs(r.x - o[0]) < 4 && Math.abs(r.y - o[1]) < 4 && Math.abs(r.width - o[2]) < 4 && Math.abs(r.height - o[3]) < 4) return win._mm_cell
        }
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
                let f = win._mm_free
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
        if (!this.cfg.enabled || !win || this.busy.has(win) || change !== Meta.SizeChange.TILE) return
        if (win.get_window_type() !== Meta.WindowType.NORMAL) return
        Meta.later_add(Meta.LaterType.BEFORE_REDRAW, () => {
            let box = this.box(win.tile_mode)
            this.log.push("change mode=" + win.tile_mode)
            if (box) this.place(win, box)
            return false
        })
    }

    onSize(win) {
        if (!this.cfg.enabled || !win || this.busy.has(win)) return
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
                    if (w.minimized || w.get_window_type() !== Meta.WindowType.NORMAL) return
                    let tiled = this.box(w.tile_mode)
                    if (tiled && this.cfg.enabled) return this.place(w, tiled)
                    if (w._mm_box && w._mm_rect) {
                        let r = w.get_frame_rect(), o = w._mm_rect
                        if (Math.abs(r.x - o[0]) < 3 && Math.abs(r.y - o[1]) < 3 && Math.abs(r.width - o[2]) < 3 && Math.abs(r.height - o[3]) < 3)
                            this.place(w, w._mm_box, true)
                    }
                } catch (e) { global.logError(e) }
            })
            return false
        })
    }

    place(win, box, force) {
        try {
            if (!force && (!this.cfg.enabled || win.tile_mode !== undefined && !this.box(win.tile_mode))) return
            let g = this.cfg.enabled ? this.cfg.gap : 0, e = this.cfg.enabled && this.cfg.edges ? g : 0
            let wa = win.get_work_area_current_monitor()
            let l = wa.x + box[0] * wa.width, t = wa.y + box[1] * wa.height
            let r = wa.x + box[2] * wa.width, b = wa.y + box[3] * wa.height
            // outer sides use the edge gap, sides shared with another tile use half the gap
            l += box[0] == 0 ? e : g / 2; t += box[1] == 0 ? e : g / 2
            r -= box[2] == 1 ? e : g / 2; b -= box[3] == 1 ? e : g / 2
            this.busy.add(win); win._mm_placed = GLib.get_monotonic_time()
            if (win.get_maximized() || (win.tile_mode !== undefined && this.box(win.tile_mode))) win.unmaximize(3)   // leaves the tile (a tiled window ignores move_resize_frame)
            win.move_resize_frame(true, Math.round(l), Math.round(t), Math.round(r - l), Math.round(b - t))
            win._mm_cell = [box[0] == 0 && box[2] < 1 ? -1 : box[0] > 0 && box[2] == 1 ? 1 : 0, box[1] == 0 && box[3] < 1 ? -1 : box[1] > 0 && box[3] == 1 ? 1 : 0]
            win._mm_box = box; win._mm_rect = [Math.round(l), Math.round(t), Math.round(r - l), Math.round(b - t)]
            let id = Mainloop.timeout_add(250, () => { this.timers.delete(id); this.busy.delete(win); return false })
            this.timers.add(id)
        } catch (e) { this.busy.delete(win); global.logError(e) }
    }

    destroy() {
        global.window_manager.disconnect(this.sig); global.window_manager.disconnect(this.sig0)
        this.cfg.enabled = false; this.keys()      // give the built-in Super+Arrow handlers back
        if (this.mon) this.mon.cancel()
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
    try { unhookQ = hookQ() } catch (e) { global.logError(e) }
}
function disable() {
    if (unhookQ) { unhookQ(); unhookQ = null }
    if (ext) { ext.destroy(); ext = null }
    if (calc) { calc.destroy(); calc = null }
}
