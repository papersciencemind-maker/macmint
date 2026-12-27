// A picture, or the video wallpaper, behind the lock screen built into Cinnamon 6.8 and later, and if asked
// for, its clock, password box and music arranged as chosen. The shield and the checking of the password are Cinnamon's.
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

// ---- the custom look: clock, sign-in and music where they were put ----------------------------------
// Sizes are hundredths of the screen's height, as in the preview in MacMint Settings.
const WEIGHTS = { "Light": 300, "Regular": 400, "Medium": 500, "Semi-Bold": 600, "Bold": 700, "Heavy": 900 }
let look = null, styled = []

function px(share, monitor) { return Math.max(1, Math.round(monitor.height * share / 100)) }

// how far right or left of the middle a part this wide goes, all of it staying on the screen
function across(share, monitor, width) {
    let left = Math.max(0, Math.min(Math.round(monitor.width * share / 100 - width / 2), monitor.width - width))
    return Math.round(left - (monitor.width - width) / 2)
}

function style(actor, css) {                        // remembered, so that it can be put back
    if (!actor) return
    styled.push([actor, actor.style])
    actor.style = css
}

// the clock and the music are made anew each time the screen locks: nothing of theirs has to be put back
function paint(actor, css) { if (actor) actor.style = css }

function styleClock(widget, monitor) {
    let c = look.color, weight = WEIGHTS[look.weight] || 600
    let rgb = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).join(",")
    let css = size => 'font-family: "' + look.font + '"; font-weight: ' + weight + '; font-size: ' +
        Math.round(size / global.ui_scale) + 'px; color: rgba(' + rgb + ',' + look.opacity / 100 + ');'
    paint(widget._dateLabel, css(px(look.date_size / 10, monitor)))
    paint(widget._timeLabel, css(px(look.time_size, monitor)))
    widget.box.set_child_below_sibling(widget._dateLabel, widget._timeLabel)
    widget._dateFormat = look.date_format
    widget._wallClock.set_format_string(look.time_format)
    widget._updateClock()
}

function placeClock(widget) {
    let monitor = imports.ui.main.layoutManager.primaryMonitor
    if (!widget._macmint) { widget._macmint = true; styleClock(widget, monitor) }
    let [, height] = widget.box.get_preferred_height(-1)
    let [, width] = widget.box.get_preferred_width(-1)
    widget.set_position(monitor.x + across(look.clock_x, monitor, width), monitor.y + px(look.clock_y, monitor))
    widget.set_size(monitor.width, height)
}

function placeDialog() {
    let monitor = shield._getCurrentMonitor(), dialog = shield._dialog
    if (!monitor || !dialog) return
    // the field must stay clear of the round buttons at the foot of the screen
    let tall = actor => actor ? actor.get_preferred_height(-1)[1] : 0
    let used = tall(dialog._userWidget) + tall(dialog._passwordEntry) + 8
    let top = Math.max(0, Math.min(px(look.login_y, monitor), monitor.height - used - tall(shield._bottomButtonLayout) - 40 * global.ui_scale))
    let bottom = monitor.height
    if (shield._oskVisible) {                       // the sign-in stays clear of the keyboard, wherever that is
        let keys = shield._keyboardBox
        if (keys.y > monitor.y) {
            bottom = keys.y - monitor.y
            top = Math.max(0, Math.min(top, bottom - used - 8 * global.ui_scale))
        } else
            top = Math.max(top, keys.height)
    }
    for (let widget of shield._widgets || [])       // and the music card steps aside for it
        if (widget._titleLabel && widget._trackInfoBox) {
            widget.opacity = shield._oskVisible ? 0 : 255
            widget.box.reactive = !shield._oskVisible
        }
    let [, width] = dialog._dialogBox.get_preferred_width(-1)
    shield._dialogBin.set_position(monitor.x + across(look.login_x, monitor, width), monitor.y + top)
    shield._dialogBin.set_size(monitor.width, bottom - top)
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

// the music: Cinnamon's own widget, made a card with the cover beside or above the words
function mediaSize(monitor) {
    let column = look.media === "column", w = px(look.media_width, monitor)
    if (column) w = Math.round(w * 0.62)
    let pad = Math.max(1, Math.round(w * (column ? 0.08 : 0.04)))
    return { column, w, pad, art: column ? w - 2 * pad : Math.round(w * 0.3) }
}

function styleMedia(widget, monitor) {
    let g = mediaSize(monitor), scale = global.ui_scale, logical = v => Math.round(v / scale)
    let box = widget.box, words = widget._trackInfoBox
    let inner = g.w - 2 * g.pad, room = g.column ? inner : inner - g.art - g.pad
    box.visible = look.media !== "none"
    box.vertical = g.column
    // the theme asks for more width than a card has: every part is told its own
    paint(box, 'min-width: 0; padding: ' + logical(g.pad) + 'px; spacing: ' + logical(g.pad) +
        'px; background-image: none; border: 1px solid rgba(255,255,255,0.14); box-shadow: 0 8px 28px rgba(0,0,0,0.35); border-radius: ' +
        logical(g.w * (g.column ? 0.11 : 0.06)) + 'px; background-color: rgba(20,20,26,' + look.media_bg / 100 + ');')
    box.set_width(g.w)
    paint(words, 'min-width: 0; padding: 0;')
    words.set_width(room)
    let font = 'min-width: 0; font-family: "' + look.font + '"; color: white; font-size: '
    paint(widget._titleLabel, font + logical(px(2, monitor)) + 'px; font-weight: 600;')
    for (let label of [widget._artistLabel, widget._albumLabel])
        paint(label, font + logical(px(1.6, monitor)) + 'px; font-weight: 400; color: rgba(255,255,255,0.72);')
    if (widget._artBin) paint(widget._artBin, 'border-radius: ' + logical(g.art * 0.14) + 'px; box-shadow: 0 4px 14px rgba(0,0,0,0.35);')
    for (let label of [widget._titleLabel, widget._artistLabel, widget._albumLabel])
        label.set_width(g.column ? -1 : room)        // beside the cover it reads from the left, below it is centred
    // a round white button to play and pause, the two others plain around it
    let side = px(4, monitor), round = 'min-width: 0; padding: 0; border: 0; box-shadow: none; border-radius: 999px; width: ' +
        logical(side) + 'px; height: ' + logical(side) + 'px; '
    for (let button of [widget._prevButton, widget._nextButton])
        paint(button, round + 'background-color: transparent; color: white;')
    paint(widget._playPauseButton, round + 'background-color: rgba(255,255,255,0.95); color: #1a1a20;')
    if (widget._volumeSlider) {
        paint(widget._volumeSlider.actor, 'min-width: 0;')
        widget._volumeSlider.actor.set_width(Math.max(1, room - Math.round(28 * scale)))
    }
    if (widget._artBin) {
        widget._artBin.set_size(g.art, g.art)
        // the cover decoded at the size it is shown
        widget._loadAlbumArt = url => widget._artLoader.load(url, logical(g.art), actor => {
            if (actor) widget._artBin.set_child(actor)
            else defaultCover(widget, logical(g.art))
        })
        if (widget._currentArtUrl) widget._loadAlbumArt(widget._currentArtUrl)
        else defaultCover(widget, logical(g.art))
    }
}

function defaultCover(widget, size) {
    widget._artBin.set_child(new St.Icon({ icon_name: "media-optical", icon_size: size, icon_type: St.IconType.FULLCOLOR }))
}

function placeMedia(widget) {
    let monitor = imports.ui.main.layoutManager.primaryMonitor
    if (!widget._macmint) { widget._macmint = true; styleMedia(widget, monitor) }
    let g = mediaSize(monitor)
    widget.set_size(-1, -1)                     // as tall as the card is, whatever it shows
    let [, width] = widget.box.get_preferred_width(-1)
    let [, height] = widget.box.get_preferred_height(width)
    widget.set_position(monitor.x + Math.round((monitor.width - width) / 2) + across(look.media_x, monitor, width),
        monitor.y + Math.max(0, Math.min(px(look.media_y, monitor), monitor.height - Math.max(height, g.art + 2 * g.pad))))
}

function unstyle() {
    for (let [actor, css, align] of styled.reverse()) {
        try {
            if (align !== undefined) actor.y_align = align
            else actor.style = css
        } catch (e) {}                              // gone with the lock screen
    }
    styled = []
}

function positionWidget(widget, monitor, position) {
    if (look && widget._timeLabel && widget._dateLabel) {
        try { placeClock(widget); return } catch (e) { global.logError(e) }
    }
    if (look && widget._titleLabel && widget._trackInfoBox) {
        try { placeMedia(widget); return } catch (e) { global.logError(e) }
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
    if (cfg.look === "custom") {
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
