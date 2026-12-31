// MacMint Menu Bar: window buttons and window title in one applet (two instances, one role each).
// Window handling follows the Maximus applets by hanspr (GPL-3.0); styling, live style switching and sizing are MacMint's.
const Main = imports.ui.main
const Applet = imports.ui.applet
const Settings = imports.ui.settings
const SignalManager = imports.misc.signalManager
const Cinnamon = imports.gi.Cinnamon
const St = imports.gi.St
const Gio = imports.gi.Gio
const GLib = imports.gi.GLib

const tracker = Cinnamon.WindowTracker.get_default()
const STYLES = /^(color|glossy|symbols|grey|outline)$/

class MenuBar extends Applet.TextIconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId)
        try {
            this.metadata = metadata
            this.instanceId = instanceId
            this.appletPath = metadata.path
            this.mmStyle = "color"
            this.button = {}
            this.regex = null
            this.settings = new Settings.AppletSettings(this, metadata.uuid, instanceId)
            this.settings.bind("role", "role", this.rebuild)
            this.settings.bind("buttons-order", "order", this.rebuild)
            this.settings.bind("only-maximized", "onlyMax", this.refresh)
            this.settings.bind("title-len", "titleLen", this.refresh)
            this.settings.bind("title-regex", "titleRegex", () => { this.makeRegex(); this.refresh() })
            this.signals = new SignalManager.SignalManager(null)
            this.makeRegex()
            this.watchStyle()
            this.watchSize()
            this.watchOptions()
            this.rebuild()
            this.signals.connect(global.display, "notify::focus-window", this.onFocus, this)
            this.signals.connect(global.window_manager, "size-change", this.refresh, this)
            this.signals.connect(global.display, "window-entered-monitor", this.refresh, this)      // a maximized window sent to another screen
            this.signals.connect(global.screen, "monitors-changed", this.refresh, this)
            this.signals.connect(global.settings, "changed::panel-edit-mode", this.onEditMode, this)
        } catch (e) { global.logError(e) }
    }

    // ---- look
    sheet() { return this.appletPath + "/themes/MacMint/style.css" }

    loadSheet() {
        let theme = St.ThemeContext.get_for_stage(global.stage).get_theme()
        try { theme.unload_stylesheet(this.sheet()) } catch (e) {}
        theme.load_stylesheet(this.sheet())
    }

    // MacMint Settings writes the style to ~/.config/macmint/panel-buttons; watching it makes the preview instant
    watchStyle() {
        try {
            let dir = GLib.get_user_config_dir() + "/macmint"
            GLib.mkdir_with_parents(dir, 0o755)
            this.styleFile = Gio.File.new_for_path(dir + "/panel-buttons")
            this.readStyle()
            this.styleMon = this.styleFile.monitor_file(Gio.FileMonitorFlags.NONE, null)
            this.styleMon.connect("changed", () => { this.readStyle(); this.restyle() })
        } catch (e) { global.logError(e) }
    }

    // MacMint Settings > Menu bar writes these options; watching the file makes every change live
    watchOptions() {
        try {
            this.optFile = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/menubar.json")
            this.readOptions()
            this.optMon = this.optFile.monitor_file(Gio.FileMonitorFlags.NONE, null)
            this.optMon.connect("changed", () => { this.readOptions(); this.refresh() })
        } catch (e) { global.logError(e) }
    }

    readOptions() {
        this.opt = {}
        try {
            let [ok, bytes] = this.optFile.load_contents(null)
            if (ok) this.opt = JSON.parse(imports.byteArray.toString(bytes))
        } catch (e) { this.opt = {} }
    }

    readStyle() {
        try {
            let [ok, bytes] = this.styleFile.load_contents(null)
            let v = ok ? imports.byteArray.toString(bytes).trim() : ""
            this.mmStyle = STYLES.test(v) ? v : "color"
        } catch (e) { this.mmStyle = "color" }
    }

    // the size and spacing of the title bar buttons apply here too (MacMint Settings, written by macmint-buttons)
    watchSize() {
        try {
            this.sizeFile = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/window-buttons.json")
            this.readSize()
            this.sizeMon = this.sizeFile.monitor_file(Gio.FileMonitorFlags.NONE, null)
            this.sizeMon.connect("changed", () => { this.readSize(); this.restyle() })
        } catch (e) { global.logError(e) }
    }

    readSize() {
        this.custom = null          // null: the pictures and spacing of the style sheet
        try {
            let [ok, bytes] = this.sizeFile.load_contents(null)
            let d = JSON.parse(imports.byteArray.toString(bytes))
            if (STYLES.test(d.style) && d.size > 0 && (d.size != 14 || d.gap != 8)) this.custom = d
        } catch (e) {}
    }

    restyle() {
        let names = Object.keys(this.button)
        names.forEach((k, i) => this.dress(k, i))
    }

    // One button. At the usual size its picture comes from the style sheet; otherwise it is drawn from the same pictures as
    // the title bars, at their size. The first button's picture stays where it is, the others move with the spacing.
    dress(name, i) {
        let b = this.button[name], c = this.custom
        b.set_style_class_name(name + " window-button mm-" + this.mmStyle)
        if (!c) {
            b.set_style(null)
            if (b.get_child()) b.get_child().destroy()
            return
        }
        let dir = GLib.get_user_config_dir() + "/macmint/buttons/"
        let file = Gio.File.new_for_path(dir + c.style + "-" + c.size + "-" + name + "-" + (b.hover ? "hover" : "normal") + ".svg")
        if (!file.query_exists(null)) { b.set_style(null); return }
        let after = Math.floor(c.gap / 2), before = i ? c.gap - after : 4
        b.set_style("background-image: none; width: " + c.size + "px; padding: 0 " + after + "px 0 " + before + "px;")
        let icon = b.get_child()
        if (!icon) { icon = new St.Icon(); b.set_child(icon) }
        icon.set_icon_size(c.size)
        icon.set_gicon(new Gio.FileIcon({ file: file }))
    }

    // ---- build for the chosen role
    rebuild() {
        for (let k in this.button) this.button[k].destroy()
        this.button = {}
        if (this.role == "title") {
            this.actor.add_style_class_name("mm-title")
            this.hide_applet_icon && this.hide_applet_icon()
            this.hide_applet_label(false)
        } else {
            this.actor.remove_style_class_name("mm-title")
            this.hide_applet_label(true)
            this.set_applet_label("")
            this.loadSheet()
            this.actor.set_style_class_name("window-buttons")
            let ok = ["close", "minimize", "maximize"]
            let order = (this.order || "close:minimize:maximize").split(":").filter(n => ok.indexOf(n) >= 0)
            for (let name of order) this.addButton(name)
            this.onEditMode()
        }
        this.refresh()
    }

    addButton(name) {
        let b = new St.Button({ name: "windowButton", style_class: name + " window-button mm-" + this.mmStyle, reactive: true })
        b.connect("button-press-event", (actor, ev) => {
            if (ev.get_button() == 1) this.act(name)
            else if (ev.get_button() == 3) this._applet_context_menu.toggle()
            return true
        })
        b.connect("notify::hover", () => { if (this.custom) this.dress(name, Object.keys(this.button).indexOf(name)) })
        this.actor.add(b, { y_fill: false, y_align: St.Align.MIDDLE })
        this.button[name] = b
        this.dress(name, Object.keys(this.button).length - 1)
    }

    act(name) {
        let w = global.display.focus_window
        if (!w || this.button[name].opacity < 255 || !tracker.get_window_app(w)) return
        if (name == "minimize") w.minimize()
        else if (name == "close") w.delete(global.get_current_time())
        else if (w.get_maximized()) w.unmaximize(3)
        else w.maximize(3)
    }

    onEditMode() {
        let reactive = !global.settings.get_boolean("panel-edit-mode")
        for (let k in this.button) this.button[k].reactive = reactive
    }

    // ---- follow the focused window
    onFocus() {
        let w = global.display.focus_window
        if (this.watched) { try { this.watched[0].disconnect(this.watched[1]) } catch (e) {} this.watched = null }
        if (w && this.role == "title") this.watched = [w, w.connect("notify::title", () => this.refresh())]
        this.refresh()
    }

    makeRegex() {
        try { this.regex = this.titleRegex ? new RegExp(this.titleRegex, "g") : null } catch (e) { this.regex = null }
    }

    topWindow() {
        let wins = global.get_window_actors()
        for (let i = wins.length - 1; i >= 0; i--) {
            let m = wins[i].metaWindow
            if (m.get_monitor() != this.panel.monitorIndex || m.get_window_type() > 10 || m.get_window_type() == 1 || m.minimized) continue
            return m
        }
        return null
    }

    refresh() {
        if (!this.role) return
        let w = global.display.focus_window
        if (w && w.get_monitor() != this.panel.monitorIndex) w = this.topWindow()
        if (this.role == "title") {
            let t = ""
            if (w && w.get_window_type() != 1) t = w.get_title() || ""
            let strip = this.opt && this.opt.strip_urls !== undefined ? this.opt.strip_urls : !!this.regex
            if (this.regex && strip) t = t.replace(this.regex, "")
            let len = (this.opt && parseInt(this.opt.title_len)) || parseInt(this.titleLen) || 90
            this.set_applet_label(t.length > len ? t.substring(0, len).trimEnd() + "…" : t)
            return
        }
        let t = w ? w.get_window_type() : -1
        let onlyMax = this.opt && this.opt.only_max !== undefined ? this.opt.only_max : this.onlyMax
        let show = !!w && t < 5 && t != 1 && !!tracker.get_window_app(w) && (!onlyMax || !!w.get_maximized())
        for (let k in this.button) {
            // dialogs only get a close button
            let b = this.button[k]
            b.opacity = show && (t == 0 || k == "close") ? 255 : 0
        }
    }

    on_applet_removed_from_panel() {
        if (this.styleMon) { this.styleMon.cancel(); this.styleMon = null }
        if (this.optMon) { this.optMon.cancel(); this.optMon = null }
        if (this.sizeMon) { this.sizeMon.cancel(); this.sizeMon = null }
        if (this.watched) { try { this.watched[0].disconnect(this.watched[1]) } catch (e) {} }
        this.signals.disconnectAllSignals()
        try { St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(this.sheet()) } catch (e) {}
        this.settings.finalize()
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new MenuBar(metadata, orientation, panelHeight, instanceId)
}
