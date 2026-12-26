// MacMint App Menu: a large launcher (a panel in the middle of the screen, or full screen) that takes the place of the
// Mint menu, for the logo button and the Super key alike. "mint" mode leaves the Mint menu exactly as it is.
// Settings: ~/.config/macmint/launcher.json (MacMint Settings > Menu bar). Pinned and new apps: launcher-state.json.
const Cinnamon = imports.gi.Cinnamon
const Clutter = imports.gi.Clutter
const CMenu = imports.gi.CMenu
const Gdk = imports.gi.Gdk
const GdkPixbuf = imports.gi.GdkPixbuf
const Gio = imports.gi.Gio
const GLib = imports.gi.GLib
const Pango = imports.gi.Pango
const St = imports.gi.St
const Main = imports.ui.main
const AppletManager = imports.ui.appletManager
const Util = imports.misc.util
const Mainloop = imports.mainloop

const DIR = GLib.get_user_config_dir() + "/macmint"
const DEFAULT = { mode: "mint", width: 60, height: 72, theme: "auto", glass: true, opacity: 72, icon: 64 }
const NEW_DAYS = 7
const TEXT = {
    en: ["Search apps", "Pinned", "New", "All apps", "No app found", "Open", "Pin", "Unpin", "Settings", "Lock", "Log out", "Power off"],
    vi: ["Tìm ứng dụng", "Đã ghim", "Mới cài", "Tất cả ứng dụng", "Không tìm thấy ứng dụng", "Mở", "Ghim", "Bỏ ghim", "Cài đặt", "Khoá", "Đăng xuất", "Tắt máy"],
    ja: ["アプリを検索", "ピン留め", "新着", "すべてのアプリ", "アプリが見つかりません", "開く", "ピン留め", "ピン留めを外す", "設定", "ロック", "ログアウト", "電源を切る"],
    zh: ["搜索应用", "已固定", "新安装", "所有应用", "未找到应用", "打开", "固定", "取消固定", "设置", "锁定", "注销", "关机"],
    ko: ["앱 검색", "고정됨", "새 앱", "모든 앱", "앱을 찾을 수 없습니다", "열기", "고정", "고정 해제", "설정", "잠금", "로그아웃", "전원 끄기"],
}

function readJson(path, fallback) {
    try {
        let [ok, bytes] = Gio.File.new_for_path(path).load_contents(null)
        return JSON.parse(imports.byteArray.toString(bytes))
    } catch (e) { return fallback }
}

function writeJson(path, data) {
    try {
        GLib.mkdir_with_parents(DIR, 0o755)
        GLib.file_set_contents(path, JSON.stringify(data))
    } catch (e) { global.logError(e) }
}

function words() {
    let code = "en"
    try { code = imports.byteArray.toString(GLib.file_get_contents(DIR + "/language")[1]).trim() } catch (e) {}
    return TEXT[code] || TEXT.en
}

// for searching: no capitals, no accents
function plain(s) {
    return (s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase()
}

function allApps() {
    let system = Cinnamon.AppSystem.get_default(), found = new Map()
    let walk = dir => {
        let iter = dir.iter(), type
        while ((type = iter.next()) != CMenu.TreeItemType.INVALID) {
            if (type == CMenu.TreeItemType.DIRECTORY) {
                let sub = iter.get_directory()
                if (!sub.get_is_nodisplay()) walk(sub)
            } else if (type == CMenu.TreeItemType.ENTRY) {
                let id = iter.get_entry().get_desktop_file_id(), app = system.lookup_app(id)
                if (app && !app.get_nodisplay()) found.set(id, app)
            }
        }
    }
    walk(system.get_tree().get_root_directory())
    return [...found.entries()].sort((a, b) => a[1].get_name().localeCompare(b[1].get_name(), undefined, { sensitivity: "base" }))
}

// ---- pinned and new apps
class State {
    constructor() {
        this.path = DIR + "/launcher-state.json"
        let d = readJson(this.path, {})
        this.pinned = Array.isArray(d.pinned) ? d.pinned : global.settings.get_strv("favorite-apps")
        this.known = d.known || null          // id -> when first seen (0: was there from the start)
    }

    save() { writeJson(this.path, { pinned: this.pinned, known: this.known }) }

    // apps not seen before are "new" for a week, or until opened from here
    note(ids) {
        let now = Math.floor(Date.now() / 1000), changed = false
        let first = !this.known
        if (first) { this.known = {}; changed = true }
        for (let id of ids) if (!(id in this.known)) { this.known[id] = first ? 0 : now; changed = true }
        if (changed) this.save()
    }

    isNew(id) { return this.known[id] > 0 && Date.now() / 1000 - this.known[id] < NEW_DAYS * 86400 }

    opened(id) { if (this.known && this.known[id]) { this.known[id] = 0; this.save() } }

    pin(id, on) {
        this.pinned = this.pinned.filter(x => x !== id)
        if (on) this.pinned.push(id)
        this.save()
    }
}

// ---- the menu itself
class Launcher {
    constructor() {
        this.overlay = null
        this.wall = null            // [key, blurred wallpaper]
        this.cfg = DEFAULT
    }

    toggle() {
        if (this.overlay) this.close()
        else this.open()
    }

    colours() {
        let theme = this.cfg.theme
        if (theme === "auto") {
            let name = new Gio.Settings({ schema_id: "org.cinnamon.desktop.interface" }).get_string("gtk-theme").toLowerCase()
            theme = /dark|black|matte/.test(name) ? "dark" : "light"
        }
        return theme === "dark"
            ? { base: [0.11, 0.11, 0.12], text: "#f2f2f4", dim: "rgba(242,242,244,0.55)", field: "rgba(255,255,255,0.10)", hover: "rgba(255,255,255,0.12)", solid: "#2a2a2d", line: [1, 1, 1, 0.14] }
            : { base: [0.96, 0.96, 0.97], text: "#1c1c1e", dim: "rgba(28,28,30,0.55)", field: "rgba(0,0,0,0.07)", hover: "rgba(0,0,0,0.08)", solid: "#ffffff", line: [0, 0, 0, 0.12] }
    }

    // the desktop picture, made very soft: what shows through "glass"
    blurred() {
        try {
            let bg = new Gio.Settings({ schema_id: "org.cinnamon.desktop.background" })
            let path = Gio.File.new_for_uri(bg.get_string("picture-uri")).get_path()
            if (this.wall && this.wall[0] === path) return this.wall[1]
            let soft = GdkPixbuf.Pixbuf.new_from_file_at_size(path, 96, 96)
            for (let w of [48, 192, 96, 384])
                soft = soft.scale_simple(w, Math.max(1, Math.round(w * soft.get_height() / soft.get_width())), GdkPixbuf.InterpType.BILINEAR)
            this.wall = [path, soft]
            return soft
        } catch (e) { return null }
    }

    paint(area, c, box, monitor, radius) {
        let cr = area.get_context(), [w, h] = area.get_surface_size()
        if (radius) {
            cr.newSubPath()
            cr.arc(w - radius, radius, radius, -Math.PI / 2, 0)
            cr.arc(w - radius, h - radius, radius, 0, Math.PI / 2)
            cr.arc(radius, h - radius, radius, Math.PI / 2, Math.PI)
            cr.arc(radius, radius, radius, Math.PI, 1.5 * Math.PI)
            cr.closePath()
        } else cr.rectangle(0, 0, w, h)
        cr.clipPreserve()
        let soft = this.cfg.glass ? this.blurred() : null
        if (soft) {
            cr.save()
            let k = Math.max(monitor.width / soft.get_width(), monitor.height / soft.get_height())
            cr.translate((monitor.width - soft.get_width() * k) / 2 - box.x, (monitor.height - soft.get_height() * k) / 2 - box.y)
            cr.scale(k, k)
            Gdk.cairo_set_source_pixbuf(cr, soft, 0, 0)
            cr.paintWithAlpha(1)
            cr.restore()
        }
        let alpha = Math.min(100, Math.max(20, this.cfg.opacity)) / 100
        cr.setSourceRGBA(c.base[0], c.base[1], c.base[2], alpha)
        cr.fillPreserve()
        if (radius) {
            cr.setSourceRGBA(c.line[0], c.line[1], c.line[2], c.line[3])
            cr.setLineWidth(2)
            cr.stroke()
        }
        cr.$dispose()
    }

    open() {
        let monitor = Main.layoutManager.monitors[global.display.get_current_monitor()] || Main.layoutManager.primaryMonitor
        let full = this.cfg.mode === "full", scale = global.ui_scale || 1
        let c = this.colours(), t = words()
        let pct = v => Math.min(96, Math.max(30, v)) / 100
        let box = full ? { x: 0, y: 0, width: monitor.width, height: monitor.height }
            : { width: Math.round(monitor.width * pct(this.cfg.width)), height: Math.round(monitor.height * pct(this.cfg.height)) }
        if (!full) { box.x = Math.round((monitor.width - box.width) / 2); box.y = Math.round((monitor.height - box.height) / 2) }
        this.c = c; this.t = t

        let overlay = new St.Widget({ reactive: true, style: full ? "" : "background-color: rgba(0,0,0,0.25);" })
        overlay.set_position(monitor.x, monitor.y)
        overlay.set_size(monitor.width, monitor.height)
        let panel = new St.Widget({ reactive: true, layout_manager: new Clutter.BinLayout() })
        panel.set_position(box.x, box.y)
        panel.set_size(box.width, box.height)
        let back = new St.DrawingArea()
        back.set_size(box.width, box.height)
        back.connect("repaint", area => { try { this.paint(area, c, box, monitor, full ? 0 : 22 * scale) } catch (e) { global.logError(e) } })
        panel.add_child(back)

        let column = new St.BoxLayout({ vertical: true, style: full ? "padding: 56px 0 24px 0;" : "padding: 22px 22px 14px 22px;" })
        column.set_size(box.width, box.height)
        panel.add_child(column)

        let entry = new St.Entry({ hint_text: t[0], can_focus: true,
            style: `width: 380px; padding: 9px 14px; border-radius: 12px; border: none; box-shadow: none; background-image: none; background-gradient-direction: none; font-size: 1.1em; color: ${c.text}; caret-color: ${c.text}; background-color: ${c.field};` })
        entry.set_primary_icon(new St.Icon({ icon_name: "xsi-edit-find-symbolic", icon_size: 16, style: `color: ${c.dim}; padding-right: 6px;` }))
        let top = new St.Bin({ x_align: St.Align.MIDDLE, child: entry, style: "padding-bottom: 14px;" })
        column.add(top, { x_fill: true })

        let inner = box.width - (full ? Math.round(monitor.width * 0.16) : 44 * scale)
        this.cellWidth = Math.round((this.cfg.icon + 52) * scale)
        this.columns = Math.max(3, Math.floor(inner / this.cellWidth))
        let list = new St.BoxLayout({ vertical: true })
        let holder = new St.BoxLayout({ x_align: Clutter.ActorAlign.CENTER })
        holder.add(list, { expand: true, x_fill: false, x_align: St.Align.MIDDLE })
        let scroll = new St.ScrollView({ hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC })
        scroll.add_actor(holder)
        column.add(scroll, { expand: true, x_fill: true, y_fill: true })
        column.add(this.bottom(), { x_fill: true })

        overlay.add_child(panel)
        Main.uiGroup.add_child(overlay)
        this.overlay = overlay; this.panelActor = panel; this.entry = entry; this.list = list; this.scroll = scroll
        this.popup = null; this.superDown = false

        this.apps = allApps()
        this.state = new State()
        this.state.note(this.apps.map(a => a[0]))
        this.fill("")

        if (!Main.pushModal(overlay)) { this.destroyActors(); return }
        this.modal = true
        this.wasFocus = global.stage.get_key_focus()
        entry.clutter_text.grab_key_focus()
        entry.clutter_text.connect("text-changed", () => this.fill(entry.get_text()))
        overlay.connect("captured-event", (a, e) => this.captured(e))

        overlay.opacity = 0
        panel.set_pivot_point(0.5, 0.5)
        panel.set_scale(0.97, 0.97)
        overlay.ease({ opacity: 255, duration: 130, mode: Clutter.AnimationMode.EASE_OUT_QUAD })
        panel.ease({ scale_x: 1, scale_y: 1, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD })
    }

    bottom() {
        let c = this.c, t = this.t
        let bar = new St.BoxLayout({ style: "padding: 10px 12px 0 12px; spacing: 8px;" })
        bar.add(new St.Label({ text: GLib.get_real_name() === "Unknown" ? GLib.get_user_name() : GLib.get_real_name(),
            style: `color: ${c.text}; font-weight: bold;`, y_align: Clutter.ActorAlign.CENTER }), { expand: true, y_fill: false })
        let button = (icon, tip, action) => {
            let b = new St.Button({ reactive: true, can_focus: true, accessible_name: tip })
            let base = `padding: 8px; border-radius: 99px; background-color: ${c.field};`
            b.set_style(base)
            b.set_child(new St.Icon({ icon_name: icon, icon_size: 18, style: `color: ${c.text};` }))
            b.connect("notify::hover", () => b.set_style(b.hover ? `padding: 8px; border-radius: 99px; background-color: ${c.hover};` : base))
            b.connect("clicked", () => { this.close(); action() })
            bar.add(b)
        }
        button("preferences-system-symbolic", t[8], () => Util.spawnCommandLine("cinnamon-settings"))
        button("system-lock-screen-symbolic", t[9], () => Util.spawnCommandLine("cinnamon-screensaver-command --lock"))
        button("system-log-out-symbolic", t[10], () => Util.spawnCommandLine("cinnamon-session-quit --logout"))
        button("system-shutdown-symbolic", t[11], () => Util.spawnCommandLine("cinnamon-session-quit --power-off"))
        return bar
    }

    // ---- what is listed
    fill(query) {
        if (this.popup) { this.popup.destroy(); this.popup = null }
        this.list.destroy_all_children()
        this.cells = []
        let q = plain(query.trim())
        if (q) {
            let rank = app => {
                let name = plain(app.get_name())
                if (name.startsWith(q)) return 0
                if (name.split(/\s+/).some(w => w.startsWith(q))) return 1
                if (name.includes(q)) return 2
                let info = app.get_app_info()
                let more = plain([app.get_description(), app.get_id(), ...((info && info.get_keywords && info.get_keywords()) || [])].join(" "))
                return more.includes(q) ? 3 : 9
            }
            let hits = this.apps.map(a => [rank(a[1]), a]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1])
            if (hits.length) this.section(null, hits)
            else this.list.add(new St.Label({ text: this.t[4], style: `color: ${this.c.dim}; padding: 30px;` }))
            this.select(0)
        } else {
            let byId = new Map(this.apps)
            let pinned = this.state.pinned.filter(id => byId.has(id)).map(id => [id, byId.get(id)])
            let fresh = this.apps.filter(a => this.state.isNew(a[0]))
            if (pinned.length) this.section(this.t[1], pinned)
            if (fresh.length) this.section(this.t[2], fresh)
            this.section(this.t[3], this.apps)
            this.selected = -1
        }
        this.scroll.get_vscroll_bar().get_adjustment().set_value(0)
    }

    section(title, apps) {
        if (title) this.list.add(new St.Label({ text: title,
            style: `color: ${this.c.dim}; font-weight: bold; padding: 8px 6px 6px 6px;` }))
        for (let i = 0; i < apps.length; i += this.columns) {
            let row = new St.BoxLayout()
            for (let [id, app] of apps.slice(i, i + this.columns)) row.add(this.cell(id, app))
            this.list.add(row, { x_fill: false, x_align: St.Align.START })
        }
    }

    cellStyle(on) {
        return `width: ${this.cfg.icon + 40}px; padding: 10px 6px; border-radius: 14px; background-color: ${on ? this.c.hover : "transparent"};`
    }

    cell(id, app) {
        let b = new St.Button({ reactive: true, style: this.cellStyle(false) })
        b.set_button_mask(St.ButtonMask.ONE | St.ButtonMask.THREE)
        let box = new St.BoxLayout({ vertical: true })
        let icon = new St.Bin({ x_align: St.Align.MIDDLE, child: app.create_icon_texture(this.cfg.icon) })
        box.add(icon)
        let label = new St.Label({ text: app.get_name(), style: `color: ${this.c.text}; font-size: 0.92em; padding-top: 6px; text-align: center;` })
        label.clutter_text.set_line_wrap(true)
        label.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END)
        label.clutter_text.set_line_alignment(Pango.Alignment.CENTER)
        label.set_width((this.cfg.icon + 40) * (global.ui_scale || 1))
        label.set_height(40 * (global.ui_scale || 1))
        box.add(label)
        b.set_child(box)
        let index = this.cells.length
        this.cells.push({ button: b, id: id, app: app })
        b.connect("notify::hover", () => { if (b.hover && !this.popup) this.select(index, true) })
        b.connect("clicked", (actor, button) => {
            if (button === 3) this.context(id, app)
            else this.launch(id, app)
        })
        return b
    }

    select(index, byPointer) {
        if (!this.cells.length) { this.selected = -1; return }
        index = Math.min(Math.max(index, 0), this.cells.length - 1)
        let old = this.cells[this.selected]
        if (old) old.button.set_style(this.cellStyle(false))
        this.selected = index
        let cell = this.cells[index]
        cell.button.set_style(this.cellStyle(true))
        if (!byPointer) {       // keep it in view
            let adj = this.scroll.get_vscroll_bar().get_adjustment()
            let row = cell.button.get_parent(), alloc = row.get_allocation_box(), height = alloc.y2 - alloc.y1
            if (height > 0) {
                if (alloc.y1 < adj.value) adj.set_value(alloc.y1 - 30)
                else if (alloc.y2 > adj.value + adj.page_size) adj.set_value(alloc.y2 - adj.page_size)
            }
        }
    }

    // up and down go to the cell below or above, whatever section it is in
    move(dy) {
        if (this.selected < 0) return this.select(0)
        let rows = []
        this.cells.forEach((cell, i) => {
            let row = cell.button.get_parent()
            if (!rows.length || rows[rows.length - 1].row !== row) rows.push({ row: row, items: [] })
            rows[rows.length - 1].items.push(i)
        })
        let r = rows.findIndex(x => x.items.includes(this.selected)), col = rows[r].items.indexOf(this.selected)
        let next = rows[Math.min(Math.max(r + dy, 0), rows.length - 1)]
        this.select(next.items[Math.min(col, next.items.length - 1)])
    }

    launch(id, app) {
        this.state.opened(id)
        this.close()
        app.open_new_window(-1)
    }

    context(id, app) {
        if (this.popup) this.popup.destroy()
        let c = this.c, t = this.t
        let menu = new St.BoxLayout({ vertical: true, reactive: true,
            style: `background-color: ${c.solid}; border-radius: 10px; padding: 5px; min-width: 150px; box-shadow: 0 4px 18px rgba(0,0,0,0.3);` })
        let item = (text, action) => {
            let b = new St.Button({ reactive: true, x_align: St.Align.START, style: "padding: 7px 14px; border-radius: 7px;" })
            b.set_child(new St.Label({ text: text, style: `color: ${c.text};` }))
            b.connect("notify::hover", () => b.set_style(`padding: 7px 14px; border-radius: 7px; background-color: ${b.hover ? c.hover : "transparent"};`))
            b.connect("clicked", action)
            menu.add(b, { x_fill: true })
        }
        item(t[5], () => this.launch(id, app))
        let pinned = this.state.pinned.includes(id)
        item(pinned ? t[7] : t[6], () => { this.state.pin(id, !pinned); this.fill(this.entry.get_text()) })
        let [x, y] = global.get_pointer()
        this.overlay.add_child(menu)
        let [, w] = menu.get_preferred_width(-1), [, h] = menu.get_preferred_height(-1)
        menu.set_position(Math.min(x - this.overlay.x, this.overlay.width - w - 8), Math.min(y - this.overlay.y, this.overlay.height - h - 8))
        this.popup = menu
    }

    // ---- keys and clicks
    captured(event) {
        let type = event.type()
        if (type === Clutter.EventType.BUTTON_PRESS) {
            let source = event.get_source()
            if (this.popup && !this.popup.contains(source)) { this.popup.destroy(); this.popup = null; return Clutter.EVENT_STOP }
            let outside = source === this.overlay
            if (this.cfg.mode === "full" && !outside) outside = false
            if (outside) { this.close(); return Clutter.EVENT_STOP }
            return Clutter.EVENT_PROPAGATE
        }
        if (type !== Clutter.EventType.KEY_PRESS && type !== Clutter.EventType.KEY_RELEASE) return Clutter.EVENT_PROPAGATE
        let key = event.get_key_symbol()
        if (key === Clutter.KEY_Super_L || key === Clutter.KEY_Super_R) {
            // a fresh press and release closes; the release of the press that opened it does not
            if (type === Clutter.EventType.KEY_PRESS) this.superDown = true
            else if (this.superDown) this.close()
            return Clutter.EVENT_STOP
        }
        if (type !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE
        let typed = this.entry.get_text().length > 0
        if (key === Clutter.KEY_Escape) {
            if (this.popup) { this.popup.destroy(); this.popup = null }
            else if (typed) this.entry.set_text("")
            else this.close()
        } else if (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) {
            let cell = this.cells[this.selected]
            if (cell) this.launch(cell.id, cell.app)
        } else if (key === Clutter.KEY_Down) this.move(1)
        else if (key === Clutter.KEY_Up) this.move(-1)
        else if (key === Clutter.KEY_Tab) this.select(this.selected + 1)
        else if (!typed && key === Clutter.KEY_Right) this.select(this.selected + 1)
        else if (!typed && key === Clutter.KEY_Left) this.select(this.selected - 1)
        else return Clutter.EVENT_PROPAGATE
        return Clutter.EVENT_STOP
    }

    close() {
        if (!this.overlay) return
        if (this.modal) { Main.popModal(this.overlay); this.modal = false }
        this.destroyActors()
    }

    destroyActors() {
        let overlay = this.overlay
        this.overlay = null; this.popup = null; this.cells = []
        if (overlay) overlay.destroy()
    }
}

// ---- taking the place of the Mint menu
class Controller {
    constructor() {
        this.launcher = new Launcher()
        this.hooked = []
        this.file = Gio.File.new_for_path(DIR + "/launcher.json")
        this.showFile = Gio.File.new_for_path(DIR + "/launcher-show")
        GLib.mkdir_with_parents(DIR, 0o755)
        this.read()
        this.mon = this.file.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null)
        this.mon.connect("changed", () => this.later())
        // MacMint Settings' "Try it" writes this file
        this.showMon = this.showFile.monitor_file(Gio.FileMonitorFlags.NONE, null)
        this.showMon.connect("changed", (m, f, o, event) => {
            if (event === Gio.FileMonitorEvent.CHANGES_DONE_HINT) { this.read(); this.launcher.close(); this.launcher.open() }
        })
        this.tick = Mainloop.timeout_add_seconds(2, () => { this.hook(); return true })   // the menu applet may load later, or again
        this.hook()
    }

    later() {
        if (this.timer) Mainloop.source_remove(this.timer)
        this.timer = Mainloop.timeout_add(80, () => { this.timer = 0; this.read(); this.hook(); return false })
    }

    read() {
        this.launcher.cfg = Object.assign({}, DEFAULT, readJson(DIR + "/launcher.json", {}))
    }

    hook() {
        if (this.launcher.cfg.mode === "mint") return this.unhook()
        for (let applet of AppletManager.getRunningInstancesForUuid("menu@cinnamon.org")) {
            let menu = applet.menu
            if (!menu || menu._mmHooked) continue
            let own = {}
            for (let name of ["toggle", "toggle_with_options", "open"]) {
                own[name] = Object.prototype.hasOwnProperty.call(menu, name) ? menu[name] : undefined
                menu[name] = () => this.launcher.toggle()
            }
            menu._mmHooked = true
            this.hooked.push([menu, own])
        }
    }

    unhook() {
        for (let [menu, own] of this.hooked) {
            try {
                for (let name in own) {
                    if (own[name] === undefined) delete menu[name]
                    else menu[name] = own[name]
                }
                menu._mmHooked = false
            } catch (e) {}
        }
        this.hooked = []
    }

    destroy() {
        this.launcher.close()
        this.unhook()
        this.mon.cancel(); this.showMon.cancel()
        if (this.timer) Mainloop.source_remove(this.timer)
        Mainloop.source_remove(this.tick)
    }
}

let controller = null

function init() {}
function enable() { controller = new Controller() }
function disable() { if (controller) { controller.destroy(); controller = null } }
