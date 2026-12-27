// A picture, or the video wallpaper, behind the lock screen built into Cinnamon 6.8 and later, and if asked
// for, its clock and password box in the macOS manner. The shield and the checking of the password are Cinnamon's.
// Anything that goes wrong here is logged and leaves the lock screen as it was.
const { Clutter, Gio, GLib, St } = imports.gi

const CONF = GLib.get_user_config_dir() + "/macmint/lockshield.json"
const PLAYER = "macmintlivewall"

let shield = null, actors = [], films = [], created = 0, later = 0, seek = 0, background = null, changed = 0

function read() {
    try {
        let [ok, bytes] = GLib.file_get_contents(CONF)
        return JSON.parse(imports.byteArray.toString(bytes))
    } catch (e) {
        return null                  // nothing asked for
    }
}

function find() {
    for (let group of global.stage.get_children())
        if (group.get_name() === "screenShieldGroup")
            return group.get_children().find(c => c.get_name() === "screenShield") || null
    return null
}

function place(actor, x, y, width, height) {
    actor.set_position(x, y)
    actor.set_size(width, height)
    actor.reactive = false
    shield._backgroundLayer.add_child(actor)
    return actor
}

// the video wallpaper is a window: what it shows is shown here as well, so nothing is decoded twice
function show_films(cfg) {
    films.forEach(a => a.destroy())
    films = []
    for (let w of global.get_window_actors()) {
        if (String(w.meta_window && w.meta_window.get_wm_class()).toLowerCase() !== PLAYER) continue
        films.push(place(new Clutter.Clone({ source: w }), w.x, w.y, w.width, w.height))
        films.push(place(new St.Widget({ style: "background-color: black;", opacity: Math.round(cfg.dim * 2.55) }),
                         w.x, w.y, w.width, w.height))
    }
    global.macmint_video_on_shield = films.length > 0      // the player is told not to rest behind a full window
}

// ---- the macOS look: a big clock above, a round picture and a small field below ---------------------
// Sizes are hundredths of the screen's height, as in the preview in MacMint Settings.
const WEIGHTS = { "Light": 300, "Regular": 400, "Medium": 500, "Semi-Bold": 600, "Bold": 700, "Heavy": 900 }
let look = null, styled = []

function px(share, monitor) { return Math.max(1, Math.round(monitor.height * share / 100)) }

function style(actor, css) {                        // remembered, so that it can be put back
    if (!actor) return
    styled.push([actor, actor.style])
    actor.style = css
}

function styleClock(widget, monitor) {
    let c = look.color, weight = WEIGHTS[look.weight] || 600
    let rgb = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).join(",")
    let css = size => 'font-family: "' + look.font + '"; font-weight: ' + weight + '; font-size: ' +
        Math.round(size / global.ui_scale) + 'px; color: rgba(' + rgb + ',' + look.opacity / 100 + ');'
    style(widget._dateLabel, css(px(look.date_size / 10, monitor)))
    style(widget._timeLabel, css(px(look.time_size, monitor)))
    widget.box.set_child_below_sibling(widget._dateLabel, widget._timeLabel)
    widget._dateFormat = look.date_format
    widget._wallClock.set_format_string(look.time_format)
    widget._updateClock()
}

function placeClock(widget) {
    let monitor = imports.ui.main.layoutManager.primaryMonitor
    if (!widget._macmint) { widget._macmint = true; styleClock(widget, monitor) }
    let [, height] = widget.box.get_preferred_height(-1)
    widget.set_position(monitor.x, monitor.y + px(look.clock_y, monitor))
    widget.set_size(monitor.width, height)
}

function placeDialog() {
    let monitor = shield._getCurrentMonitor(), dialog = shield._dialog
    if (!monitor || !dialog) return
    // the field must stay clear of the round buttons at the foot of the screen
    let tall = actor => actor ? actor.get_preferred_height(-1)[1] : 0
    let used = tall(dialog._userWidget) + tall(dialog._passwordEntry) + 8
    let top = Math.max(0, Math.min(px(look.login_y, monitor), monitor.height - used - tall(shield._bottomButtonLayout) - 40 * global.ui_scale))
    shield._dialogBin.set_position(monitor.x, monitor.y + top)
    shield._dialogBin.set_size(monitor.width, monitor.height - top)
}

function styleDialog() {
    let dialog = shield._dialog, monitor = imports.ui.main.layoutManager.primaryMonitor, scale = global.ui_scale
    if (!dialog) return
    for (let actor of [dialog, dialog._dialogBox]) {
        styled.push([actor, null, actor.y_align])
        actor.y_align = Clutter.ActorAlign.START
    }
    let flat = "background-color: transparent; background-image: none; border: 0; box-shadow: none; padding: 0; spacing: 0;"
    style(dialog._dialogBox, flat)
    style(dialog._contentLayout, flat)
    let avatar = dialog._userWidget && dialog._userWidget._avatar
    if (avatar) avatar.setSize(Math.round(px(look.avatar, monitor) / scale))
    style(dialog._userWidget && dialog._userWidget._label, 'font-family: "' + look.font + '"; font-weight: 600; font-size: ' +
        Math.round(px(1.6, monitor) / scale) + 'px; color: white; padding: ' + Math.round(px(0.7, monitor) / scale) + 'px;')
    style(dialog._passwordEntry, 'width: ' + Math.round(px(look.field, monitor) / scale) + 'px; border-radius: 999px; border: 0; ' +
        'background-color: rgba(255,255,255,0.24); font-size: ' + Math.round(px(1.35, monitor) / scale) + 'px;')
}

function unstyle() {
    for (let [actor, css, align] of styled.reverse()) {
        try {
            if (align !== undefined) actor.y_align = align
            else actor.style = css
        } catch (e) {}                              // gone with the lock screen
    }
    styled = []
    if (shield) for (let widget of shield._widgets || []) widget._macmint = false
}

function positionWidget(widget, monitor, position) {
    if (look && widget._timeLabel && widget._dateLabel) {
        try { placeClock(widget); return } catch (e) { global.logError(e) }
    }
    Object.getPrototypeOf(shield)._positionWidget.call(shield, widget, monitor, position)
}

function positionDialog() {
    Object.getPrototypeOf(shield)._positionUnlockDialog.call(shield)
    if (look) {
        try { placeDialog() } catch (e) { global.logError(e) }
    }
}

function arrange() {                                // what is already on screen
    for (let widget of shield._widgets || []) shield._positionWidgetByState(widget)
    shield._positionUnlockDialog()
}

function decorate() {
    let cfg = read()
    if (!cfg) return
    if (cfg.look === "mac") {
        look = cfg
        styleDialog()
        arrange()
    }
    if (cfg.picture && GLib.file_test(cfg.picture, GLib.FileTest.EXISTS)) {
        for (let m of imports.ui.main.layoutManager.monitors) {
            actors.push(place(new St.Widget({ style: 'background-image: url("' + cfg.picture + '"); background-size: cover;' }),
                              m.x, m.y, m.width, m.height))
            actors.push(place(new St.Widget({ style: "background-color: black;", opacity: Math.round(cfg.dim * 2.55) }),
                              m.x, m.y, m.width, m.height))
        }
    } else {
        for (let bg of shield._backgrounds) {             // the desktop's picture, as dark as asked for
            bg.clear_effects()
            let effect = new Clutter.BrightnessContrastEffect()
            effect.set_brightness(-cfg.dim / 100)
            bg.add_effect(effect)
        }
    }
    if (cfg.video) {
        show_films(cfg)
        // a player that is (re)started while the screen is locked
        created = global.display.connect("window-created", () => {
            if (later) GLib.source_remove(later)
            later = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => {
                later = 0
                try { show_films(cfg) } catch (e) { global.logError(e) }
                return GLib.SOURCE_REMOVE
            })
        })
    }
}

function clear() {
    if (created) { global.display.disconnect(created); created = 0 }
    if (later) { GLib.source_remove(later); later = 0 }
    actors.concat(films).forEach(a => { try { a.destroy() } catch (e) {} })
    actors = []
    films = []
    global.macmint_video_on_shield = false
    look = null
    unstyle()
}

function hook() {
    let found = find()
    if (!found) return false
    shield = found
    let make = shield._createBackgrounds, drop = shield._destroyBackgrounds
    shield._createBackgrounds = function () {
        make.call(this)
        try { clear(); decorate() } catch (e) { global.logError(e) }
    }
    shield._destroyBackgrounds = function () {
        try { clear() } catch (e) { global.logError(e) }
        drop.call(this)
    }
    shield._positionWidget = positionWidget
    shield._positionUnlockDialog = positionDialog
    if (shield._backgrounds.length) shield._createBackgrounds()     // already locked (Cinnamon was restarted)
    return true
}

function init() {}

function enable() {
    let tries = 0
    if (!hook())                     // the lock screen may be made after the extensions are loaded
        seek = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            if (hook() || ++tries > 30) { seek = 0; return GLib.SOURCE_REMOVE }
            return GLib.SOURCE_CONTINUE
        })
    // a softened copy of the desktop's picture is made beforehand: make it again when the picture changes
    background = new Gio.Settings({ schema_id: "org.cinnamon.desktop.background" })
    changed = background.connect("changed", () => {
        let cfg = read()
        if (cfg && cfg.desktop && GLib.find_program_in_path("macmint-lockscreen"))
            GLib.spawn_command_line_async("macmint-lockscreen --apply")
    })
}

function disable() {
    if (seek) { GLib.source_remove(seek); seek = 0 }
    if (changed) { background.disconnect(changed); changed = 0 }
    background = null
    if (shield) {
        clear()
        delete shield._createBackgrounds          // back to the class's own
        delete shield._destroyBackgrounds
        delete shield._positionWidget
        delete shield._positionUnlockDialog
        shield = null
    }
}
