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
            let st = { wide: null, pending: false }
            st.ids = [win.connect("size-changed", () => this.check(win)), win.connect("unmanaged", () => this.wins.delete(win))]
            this.wins.set(win, st)
            this.check(win)
        })
    }

    later(ms, fn) {
        let id = Mainloop.timeout_add(ms, () => { this.timers.delete(id); try { fn() } catch (e) { global.logError(e) } return false })
        this.timers.add(id)
    }

    check(win) {
        let st = this.wins.get(win)
        if (!st || st.pending) return
        st.pending = true
        this.later(150, () => {
            st.pending = false
            if (!this.wins.has(win)) return
            let w = win.get_frame_rect().width / (global.ui_scale || 1)
            let wide = w >= 900 ? true : w <= 820 ? false : st.wide
            if (wide === null || wide === st.wide) return
            st.wide = wide
            let bus = win.get_gtk_unique_bus_name(), path = win.get_gtk_window_object_path()
            if (!bus || !path) return
            let actions = Gio.DBusActionGroup.get(Gio.DBus.session, bus, path)
            actions.list_actions()   // starts fetching; the state is there a moment later
            this.later(200, () => {
                let state = actions.get_action_state("mode")
                let mode = state ? state.unpack() : null   // financial, programming and keyboard are left alone
                if (mode === (wide ? "basic" : "advanced")) actions.activate_action("mode", new GLib.Variant("s", wide ? "advanced" : "basic"))
            })
        })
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
        this.mon.connect("changed", () => { this.read(); this.relayout() })
        this.log = []
        this.sig0 = global.window_manager.connect("size-change", (wm, actor, change) => this.onChange(actor.meta_window, change))
        this.sig = global.window_manager.connect("size-changed", (wm, actor) => this.onSize(actor.meta_window))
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
            win.unmaximize(3)    // leaves the tile (a tiled window ignores move_resize_frame)
            win.move_resize_frame(true, Math.round(l), Math.round(t), Math.round(r - l), Math.round(b - t))
            win._mm_box = box; win._mm_rect = [Math.round(l), Math.round(t), Math.round(r - l), Math.round(b - t)]
            let id = Mainloop.timeout_add(250, () => { this.timers.delete(id); this.busy.delete(win); return false })
            this.timers.add(id)
        } catch (e) { this.busy.delete(win); global.logError(e) }
    }

    destroy() {
        global.window_manager.disconnect(this.sig); global.window_manager.disconnect(this.sig0)
        if (this.mon) this.mon.cancel()
        if (this.relayTimer) Mainloop.source_remove(this.relayTimer)
        this.timers.forEach(i => Mainloop.source_remove(i))
    }
}

function init() {}
function enable() { ext = new TileGap(); calc = new CalcMode() }
function disable() {
    if (ext) { ext.destroy(); ext = null }
    if (calc) { calc.destroy(); calc = null }
}
