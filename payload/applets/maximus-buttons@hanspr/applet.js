const Main = imports.ui.main
const Applet = imports.ui.applet
const Settings = imports.ui.settings
const SignalManager = imports.misc.signalManager
const Cinnamon = imports.gi.Cinnamon
const St = imports.gi.St
const Gio = imports.gi.Gio
const GLib = imports.gi.GLib

const APPNAME = 'Maximus Tittle Buttons'
const tracker = Cinnamon.WindowTracker.get_default()
const UUID = 'maximus-title-buttons@hanspr'

class MyApplet extends Applet.TextIconApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        try {
            super(orientation, panelHeight, instanceId)
            this.metadata = metadata
            this.uuid = metadata.uuid
            this.orientation = orientation
            this.panelHeight = panelHeight
            this.instanceId = instanceId
            this.appletPath = metadata.path
            this.hide_applet_label(false)
            this.bindSettings()
            this.mmWatch()
            this.initButtons()
            this.connectSignals()
            setTimeout(() => {
                this.initialized = true
            }, 500)
        } catch (e) {
            global.logError(e)
        }
    }

    initButtons() {
        let buttons = this.buttons_style.split(":")
        if (this.checkButton(buttons, "maximize") || this.checkButton(buttons, "minimize") || this.checkButton(buttons, "close")) {
            this.loadTheme()
        }
        this.button = []
        this.createButtons(this.buttons_style)
        this.on_panel_edit_mode_changed
        this.setButtons("hide")
    }

    bindSettings() {
        this.settings = new Settings.AppletSettings(this, this.uuid, this.instanceId)

        this.settings.bind("buttons-style", "buttons_style", this.on_settings_changed)
        this.settings.bind("buttons-theme", "buttonsTheme", this.on_theme_changed)
        this.settings.bind("only-maximized", "onlyMaximized", this.on_settings_changed)
        this.settings.bind("hide-buttons", "hideButtons", this.on_settings_changed)
    }

    connectSignals() {
        this.signalManager = new SignalManager.SignalManager(null)

        this.signalManager.connect(Main.themeManager, 'theme-set', this.loadTheme, this)
        this.signalManager.connect(global.settings, 'changed::panel-edit-mode', this.on_panel_edit_mode_changed, this)
        this.signalManager.connect(global.window_manager, 'size-change', () => {
            let w = global.display.focus_window
            if (w) {
                this._showButtons(w)
            }
        }, this)

        this.signalManager.connect(global.display, 'notify::focus-window', () => {
            let w = global.display.focus_window
            if (w) {
                this._showButtons(w)
            }
        }, this)
        this.signalManager.connect(global.screen, 'window-monitor-changed', () => {
            let w = global.display.focus_window
            if (w) {
                this._onMonitorChange(w, w.get_monitor)
            }
        }, this)
        this.signalManager.connect(global.screen, 'monitors-changed', () => {
            let w = global.display.focus_window
            if (w == null) {
                this.setButtons("hide")
            } else {
                this._showButtons(w)
            }
        }, this)
    }

    _onMonitorChange(w, monitorIndex) {
        if (monitorIndex != this.panel.monitorIndex) {
            //console.log("set icon other monitor")
            this.updateWindowIcon(this._getTopWindowFromMonitor(this.panel.monitorIndex))
        }
        this._showButtons(w)
    }

    _getTopWindowFromMonitor(monitorIndex) {
        const panelMonitorIndex = this.panel.monitorIndex
        const windows = global.get_window_actors();
        for (let i = windows.length - 1; i > 0; i--) {
            if (panelMonitorIndex != windows[i].metaWindow.get_monitor() || windows[i].metaWindow.get_window_type() > 10 || windows[i].metaWindow.get_window_type() == 1) {
                continue
            }
            return tracker.get_window_app(windows[i].metaWindow).create_icon_texture(20)
        }
        const icon = new St.Icon({
            icon_name: "video-display",
            icon_type: St.IconType.SYMBOLIC,
            style: "icon-size:20px;"
        })
        return icon
    }

    on_panel_edit_mode_changed() {
        let reactive = !global.settings.get_boolean("panel-edit-mode")

        let b = this.buttons_style.split(":")
        for (let i = 0; i < b.length; ++i) {
            this.button[b[i]].reactive = reactive
        }
    }

    // MacMint: the "MacMint-<style>" themes share one stylesheet; the style is an mm-<style> class on each button,
    // so changing the style takes effect at once, without reloading the applet.
    mmClass() {
        if (this.mmStyle) return " mm-" + this.mmStyle
        return (this.buttonsTheme || "").indexOf("MacMint-") == 0 ? " mm-" + this.buttonsTheme.substr(8) : ""
    }

    // MacMint Settings writes the style to ~/.config/macmint/panel-buttons; watching it makes the preview instant
    mmWatch() {
        try {
            let dir = GLib.get_user_config_dir() + "/macmint"
            GLib.mkdir_with_parents(dir, 0o755)
            this.mmFile = Gio.File.new_for_path(dir + "/panel-buttons")
            this.mmRead()
            this.mmMon = this.mmFile.monitor_file(Gio.FileMonitorFlags.NONE, null)
            this.mmMon.connect("changed", () => { this.mmRead(); this.on_theme_changed() })
        } catch (e) { global.logError(e) }
    }

    mmRead() {
        try {
            let [ok, bytes] = this.mmFile.load_contents(null)
            let v = ok ? imports.byteArray.toString(bytes).trim() : ""
            this.mmStyle = /^(color|glossy|symbols|grey|outline)$/.test(v) ? v : ""
        } catch (e) { this.mmStyle = "" }
    }

    on_applet_removed_from_panel() {
        if (this.mmMon) { this.mmMon.cancel(); this.mmMon = null }
    }

    on_theme_changed() {
        if (!this.button) return
        for (let name in this.button) {
            if (name != "icon" && this.button[name]) {
                this.button[name].set_style_class_name(name + " window-button" + this.mmClass())
            }
        }
    }

    getCssPath(theme) {
        if (theme.indexOf("MacMint-") == 0) theme = "MacMint"
        let cssPath = this.appletPath + "/themes/" + theme + "/style.css"
        return cssPath
    }

    loadTheme() {
        this.actor.set_style_class_name("window-buttons")
        let theme = St.ThemeContext.get_for_stage(global.stage).get_theme()
        theme.load_stylesheet(this.getCssPath(this.buttonsTheme))
        this.oldTheme = this.buttonsTheme
    }

    createButtons(buttonsStyle) {
        buttonsStyle = buttonsStyle.split(":")
        for (let i = 0; i < buttonsStyle.length; ++i) {
            let buttonName = buttonsStyle[i] + "Button"
            if (this[buttonName]) {
                this[buttonName]()
            }
        }
    }

    iconButton() {
        this.button["icon"] = new St.Button({
            name: "iconButton",
            style_class: "window-list-item",
            reactive: true
        })
        this.actor.add(this.button["icon"])
    }

    minimizeButton() {
        this.button["minimize"] = new St.Button({
            name: "windowButton",
            style_class: "minimize window-button" + this.mmClass(),
            reactive: true
        })
        this.actor.add(this.button["minimize"])
        this.button["minimize"].connect("button-press-event", (actor, event) => {
            let button = event.get_button()
            if (button == 1) {
                this.minimizeWindow()
                return true
            } else if (button == 3) {
                this._applet_context_menu.toggle()
            }
            return true
        })
    }

    minimizeWindow() {
        if (this.button["minimize"].opacity < 255) {
            return false
        }
        let activeWindow = global.display.focus_window
        let app = tracker.get_window_app(activeWindow)
        if (!app) {
            return
        } else {
            activeWindow.minimize()
        }
    }

    maximizeButton() {
        this.button["maximize"] = new St.Button({
            name: "windowButton",
            style_class: "maximize window-button" + this.mmClass(),
            reactive: true
        })
        this.actor.add(this.button["maximize"])
        this.button["maximize"].connect("button-press-event", (actor, event) => {
            let button = event.get_button()
            if (button == 1) {
                this.maximizeWindow()
                return true
            } else if (button == 3) {
                this._applet_context_menu.toggle()
            }
            return true
        })
    }

    maximizeWindow() {
        if (this.button["minimize"].opacity < 255) {
            return false
        }
        let activeWindow = global.display.focus_window
        if (activeWindow) {
            let app = tracker.get_window_app(activeWindow)
            if (!app) {
                return
            } else {
                if (activeWindow.get_maximized()) {
                    activeWindow.unmaximize(3)
                } else {
                    activeWindow.maximize(3)
                }
            }
        }

    }

    closeButton() {
        this.button["close"] = new St.Button({
            name: "windowButton",
            style_class: "close window-button" + this.mmClass(),
            reactive: true
        })
        this.actor.add(this.button["close"])
        this.button["close"].connect("button-press-event", (actor, event) => {
            let button = event.get_button()
            if (button == 1) {
                this.closeWindow()
                return true
            }
            return true
        })
    }

    closeWindow() {
        if (this.button["minimize"].opacity < 255) {
            return false
        }
        let activeWindow = global.display.focus_window
        let app = tracker.get_window_app(activeWindow)

        if (app) {
            activeWindow.delete(global.get_current_time())
        }

    }

    updateWindowIcon(this_icon) {
        if (this.button["icon"] == undefined) {
            return
        }
        if (this_icon != undefined) {
            this.button["icon"].set_child(this_icon)
            return
        }
        let activeWindow = global.display.focus_window
        if (activeWindow) {
            if (activeWindow.get_monitor() != this.panel.monitorIndex) {
                return
            }
            let app = tracker.get_window_app(activeWindow)
            if (app) {
                let icon = tracker.get_window_app(activeWindow).create_icon_texture(20)
                this.button["icon"].set_child(icon)
            } else {
                let icon = new St.Icon({
                    icon_name: "video-display",
                    icon_type: St.IconType.SYMBOLIC,
                    style: "icon-size:20px;"
                })
                this.button["icon"].set_child(icon)
            }
        } else {
            let icon = new St.Icon({
                icon_name: "video-display",
                icon_type: St.IconType.SYMBOLIC,
                style: "icon-size:20px;"
            })
            this.button["icon"].set_child(icon)
        }
    }

    _showButtons(w) {
        if (!w) {
            return
        }
        if (w.get_monitor() != this.panel.monitorIndex) {
            this.setButtons("hide")
            return
        }
        //console.log("WINDOW TYPE = ", w.get_window_type())
        if (w.get_window_type() >= 5 || w.get_window_type() == 1) {
            this.setButtons("hide")
            return
        }
        if (this.onlyMaximized == true) {
            this.onlyMaximize(w)
        } else {
            this.setButtons("show", w.get_window_type())
        }
    }

    on_settings_changed() {
        this.actor.destroy_all_children()
        let buttons = this.buttons_style.split(":")
        if (this.checkButton(buttons, "maximize") || this.checkButton(buttons, "minimize") || this.checkButton(buttons, "close")) {
            this.loadTheme()
        }
        this.button = []
        this.createButtons(this.buttons_style)
        this._showButtons(global.display.focus_window)
    }

    checkButton(arr, obj) {
        for (var i = 0; i < arr.length; i++) {
            if (arr[i] == obj) {
                return true
            }
        }
        return null
    }

    onlyMaximize(w) {
        let app = tracker.get_window_app(w)
        if (app && w.get_maximized()) {
            this.setButtons("show", w.get_window_type())
        } else {
            this.setButtons("hide")
        }
    }

    setButtons(what, wtype) {
        let buttons = this.buttons_style.split(":")
        let skip = 0
        if (what == "show") {
            skip = 255
        }
        if (wtype == undefined) {
            wtype = 0
        }
        for (let i = 0; i < buttons.length; ++i) {
            if (buttons[i] == "icon") {
                this.updateWindowIcon()
                continue
            }
            if (buttons[i] == undefined || this.button[buttons[i]] == undefined || (this.button[buttons[i]].opacity == skip && wtype == 0)) {
                continue
            }
            let show = true
            if (wtype > 0 && buttons[i] != "close") {
                show = false
            }
            if (what == "show" && show) {
                if (this.hideButtons == "hide") {
                    this.button[buttons[i]].show()
                }
                this.button[buttons[i]].opacity = 255
            } else {
                if (this.hideButtons == "hide") {
                    this.button[buttons[i]].hide()
                    this.button[buttons[i]].opacity = 0
                } else if (this.hideButtons == "dim") {
                    this.button[buttons[i]].opacity = 100
                } else {
                    this.button[buttons[i]].opacity = 0
                }
            }
        }
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new MyApplet(metadata, orientation, panelHeight, instanceId)
}
