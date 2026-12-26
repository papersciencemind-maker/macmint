// A picture, or the video wallpaper, behind the lock screen built into Cinnamon 6.8 and later.
// Only what is behind it changes: the shield, the password box and the checking of the password are Cinnamon's.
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

function decorate() {
    let cfg = read()
    if (!cfg) return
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
        shield = null
    }
}
