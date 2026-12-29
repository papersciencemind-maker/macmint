// Two keyboard helpers, one for the pointer, one for the desklets.
// 4. Desklets go back where they stood when a screen arrangement returns, and never stay off the screen.
// 3. With a second screen, the pointer does not slip past the corners of the main one into it: the hot
//    corners there stay easy to hit. It crosses over anywhere in between.
// 1. A screenshot tool that appears while a panel menu (or a view) holds the keyboard: the picture is taken by
//    then, so the menu is closed and the tool can be used. Without this the tool never gets the keyboard and quits.
// 2. In the window view and the workspace view every window / workspace carries a key: press it to go there.
//    The bottom letter row (Z X C V ...) and F1-F12 both work.
const Main = imports.ui.main;
const PopupMenu = imports.ui.popupMenu;
const { Clutter, Gio, GLib, Meta, St } = imports.gi;

// by the key's place on the keyboard (X11 keycodes), so it is the same under any input method or layout
const ROW = [["Z", 52], ["X", 53], ["C", 54], ["V", 55], ["B", 56], ["N", 57], ["M", 58], [",", 59], [".", 60], ["/", 61]];
const FKEYS = [67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 95, 96];
const SHOOTERS = ["GlassDeck screenshot"];
const SHOOTER_CLASS = /flameshot|gnome-screenshot|ksnip|shutter|spectacle/i;

let created = 0, captured = 0, views = [], timer = 0, badges = [], targets = [];

function init() {}

const openView = () => Main.overview.visible ? "windows" : Main.expo.visible ? "workspaces" : null;

function quickKeys() {
    try {
        const [ok, data] = GLib.file_get_contents(GLib.get_user_config_dir() + "/macmint/keys.json");
        return !ok || JSON.parse(imports.byteArray.toString(data)).quick_keys !== false;
    } catch (e) {
        return true;
    }
}

// ---- screenshots over menus

function closeMenus() {
    const roots = [Main.uiGroup, global.overlay_group, global.stage];
    for (const root of roots) {
        for (const actor of root.get_children()) {
            const menu = actor._delegate;
            if (menu instanceof PopupMenu.PopupMenuBase && menu.isOpen)
                menu.close(false);
        }
    }
    if (Main.overview.visible)
        Main.overview.hide();
    if (Main.expo.visible)
        Main.expo.hide();
}

// Cinnamon draws the magnified screen over windows like the screenshot tool's: it would be open but unseen
function leaveMagnifier() {
    const magnifier = Main.magnifier;
    if (magnifier && magnifier.isActive()) {
        magnifier.setMagFactor(1, 1);
        magnifier.setActive(false);
    }
}

function onWindow(display, window) {
    if (!SHOOTERS.includes(window.get_title()) && !SHOOTER_CLASS.test(window.get_wm_class() || ""))
        return;
    leaveMagnifier();       // the picture is taken by now, as it looked
    if (Main.modalCount > 0)
        closeMenus();
}

// ---- quick keys

// what can be picked, in reading order: top to bottom, then left to right
function collect() {
    const found = [];
    if (openView() === "windows") {
        const view = Main.overview.workspacesView;
        const workspace = view && view._workspaces[global.workspace_manager.get_active_workspace_index()];
        if (!workspace)
            return found;
        for (const monitor of workspace._monitors) {
            for (const clone of monitor._windows) {     // 6.8: the clone is the actor itself
                const go = () => monitor._onCloneActivated(clone, global.get_current_time());
                found.push({ actor: clone.actor || clone, go });
            }
        }
    } else if (openView() === "workspaces") {
        for (const thumbnail of Main.expo._expo.thumbnails)
            found.push({ actor: thumbnail.actor || thumbnail, go: () => thumbnail.activateWorkspace() });
    }
    return found;
}

function place() {
    const found = collect().map(t => {
        const [x, y] = t.actor.get_transformed_position();
        const [width, height] = t.actor.get_transformed_size();
        return Object.assign(t, { x, y, width, height });
    }).filter(t => t.width > 0);
    found.sort((a, b) => Math.abs(a.y + a.height / 2 - b.y - b.height / 2) > Math.min(a.height, b.height) / 2
        ? a.y - b.y : a.x - b.x);
    targets = found.slice(0, FKEYS.length);

    while (badges.length > targets.length)
        badges.pop().destroy();
    targets.forEach((t, i) => {
        if (!badges[i]) {
            badges[i] = new St.Label({ style: "font-size: 16px; font-weight: bold; color: white; min-width: 22px; "
                + "text-align: center; padding: 4px 8px; border-radius: 9px; background-color: rgba(20,20,22,0.85); "
                + "border: 1px solid rgba(255,255,255,0.35);" });
            global.stage.add_child(badges[i]);
        }
        const badge = badges[i];
        badge.set_text(i < ROW.length ? ROW[i][0] : "F" + (i + 1));
        global.stage.set_child_above_sibling(badge, null);
        badge.set_position(Math.round(t.x + (t.width - badge.width) / 2), Math.round(t.y + 8));
    });
}

function clear() {
    if (timer) {
        GLib.source_remove(timer);
        timer = 0;
    }
    badges.forEach(b => b.destroy());
    badges = [];
    targets = [];
}

// the windows fly into place after the view opens, and can be closed or moved while it is up
function start() {
    clear();
    if (!quickKeys())
        return;
    timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        if (!openView()) {
            timer = 0;
            clear();
            return GLib.SOURCE_REMOVE;
        }
        try {
            place();
        } catch (e) {
            global.logError(e);
            timer = 0;
            clear();
            return GLib.SOURCE_REMOVE;
        }
        return GLib.SOURCE_CONTINUE;
    });
}

function onKey(actor, event) {
    if (event.type() !== Clutter.EventType.KEY_PRESS || !badges.length || !openView() || Main.modalCount > 1)
        return Clutter.EVENT_PROPAGATE;
    const held = Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.MOD4_MASK
        | Clutter.ModifierType.SUPER_MASK;
    if (event.get_state() & held)
        return Clutter.EVENT_PROPAGATE;
    if (global.stage.get_key_focus() instanceof Clutter.Text)       // a workspace is being renamed
        return Clutter.EVENT_PROPAGATE;
    const code = event.get_key_code();
    let index = ROW.findIndex(k => k[1] === code);
    if (index < 0)
        index = FKEYS.indexOf(code);
    if (index < 0 || index >= targets.length)
        return Clutter.EVENT_PROPAGATE;
    const target = targets[index];
    clear();
    target.go();
    return Clutter.EVENT_STOP;
}

// ---- the corners between two screens

let fences = [], screensChanged = 0, screensFile = null;

function screensChoice() {
    try {
        const [ok, data] = GLib.file_get_contents(GLib.get_user_config_dir() + "/macmint/screens.json");
        const saved = ok ? JSON.parse(imports.byteArray.toString(data)) : {};
        return {on: saved.corner_guard !== false, size: Math.max(10, Math.min(300, Number(saved.guard) || 80))};
    } catch (e) {
        return {on: true, size: 80};
    }
}

// The pieces of the main screen's sides to close: [x1, y1, x2, y2, side]. Only towards a screen next to it,
// and only at the ends of that side; the way back is always open.
function corners(main, others, size) {
    const out = [];
    const ends = (from, to, mainFrom, mainTo, piece) => {
        if (to - from <= 3 * size)
            return;
        if (from === mainFrom)
            piece(from, from + size);
        if (to === mainTo)
            piece(to - size, to);
    };
    for (const m of others) {
        const top = Math.max(main.y, m.y), bottom = Math.min(main.y + main.height, m.y + m.height);
        const left = Math.max(main.x, m.x), right = Math.min(main.x + main.width, m.x + m.width);
        for (const [next, side, x] of [[m.x === main.x + main.width, "right", main.x + main.width],
                                       [m.x + m.width === main.x, "left", main.x]])
            if (next)
                ends(top, bottom, main.y, main.y + main.height, (a, b) => out.push([x, a, x, b, side]));
        for (const [next, side, y] of [[m.y === main.y + main.height, "bottom", main.y + main.height],
                                       [m.y + m.height === main.y, "top", main.y]])
            if (next)
                ends(left, right, main.x, main.x + main.width, (a, b) => out.push([a, y, b, y, side]));
    }
    return out;
}

function dropFences() {
    for (const fence of fences)
        fence.destroy();
    fences = [];
}

function buildFences() {
    dropFences();
    const choice = screensChoice(), main = Main.layoutManager.primaryMonitor;
    if (!choice.on || !main)
        return;
    const others = Main.layoutManager.monitors.filter(m => m !== main);
    const D = Meta.BarrierDirection, back = {right: D.NEGATIVE_X, left: D.POSITIVE_X, bottom: D.NEGATIVE_Y, top: D.POSITIVE_Y};
    for (const [x1, y1, x2, y2, side] of corners(main, others, Math.round(choice.size * global.ui_scale)))
        fences.push(new Meta.Barrier({display: global.display, x1, y1, x2, y2, directions: back[side]}));
}

// ---- where the desklets stand, remembered for every arrangement of screens

const DeskletManager = imports.ui.deskletManager;
let places = null, placedIn = "", settling = 0, saving = 0, deskletsChanged = 0, arranged = 0;

const layoutKey = () => Main.layoutManager.monitors.map(m => [m.x, m.y, m.width, m.height].join(",")).sort().join(";");
const placesFile = () => GLib.get_user_config_dir() + "/macmint/places.json";

function readPlaces() {
    try {
        const [ok, data] = GLib.file_get_contents(placesFile());
        const saved = JSON.parse(imports.byteArray.toString(data));
        if (ok && saved.layouts)
            return saved;
    } catch (e) {
    }
    return {layouts: {}};
}

function record() {
    if (settling || layoutKey() !== placedIn)       // the screens are changing: these places mean nothing yet
        return;
    const now = {};
    for (const d of DeskletManager.definitions)
        now[d.desklet_id] = [Number(d.x), Number(d.y)];      // the manager keeps them as words
    places.layouts[placedIn] = now;
    places.last = placedIn;
    GLib.mkdir_with_parents(GLib.get_user_config_dir() + "/macmint", 0o700);
    GLib.file_set_contents(placesFile(), JSON.stringify(places));
}

// A place that fits the screens as they are now: as far from the same corner of the main screen as it was
// from the corner of the screen it stood on.
function carried(x, y, w, h, from) {
    const screens = from.split(";").map(part => part.split(",").map(Number));
    const was = screens.find(([a, b, c, d]) => x >= a && x < a + c && y >= b && y < b + d) || screens[0];
    const to = Main.layoutManager.primaryMonitor;
    const along = (at, size, start, length, newStart, newLength) => {
        const before = at - start, after = start + length - at - size;
        const spot = before <= after ? newStart + before : newStart + newLength - size - after;
        return Math.round(Math.max(newStart, Math.min(spot, newStart + newLength - size)));
    };
    return [along(x, w, was[0], was[2], to.x, to.width), along(y, h, was[1], was[3], to.y, to.height)];
}

function arrange() {
    settling = 0;
    const key = layoutKey(), known = places.layouts[key] || {}, from = places.last || key;
    const list = global.settings.get_strv("enabled-desklets");
    let moved = false;
    for (const d of DeskletManager.definitions) {
        const actor = d.desklet && d.desklet.actor;
        const w = actor ? actor.width : 200, h = actor ? actor.height : 200;
        const x = Number(d.x), y = Number(d.y);
        const visible = Main.layoutManager.monitors.some(m => x + w / 2 >= m.x && x + w / 2 < m.x + m.width &&
                                                              y + h / 2 >= m.y && y + h / 2 < m.y + m.height);
        const spot = known[d.desklet_id] ? known[d.desklet_id].map(Number) : visible ? null : carried(x, y, w, h, from);
        if (!spot || (spot[0] === x && spot[1] === y))
            continue;
        const at = list.findIndex(line => line.split(":")[1] === String(d.desklet_id));
        if (at < 0)
            continue;
        [d.x, d.y] = spot;                  // told to the manager first, so it does not load the desklet anew
        if (actor)
            actor.set_position(d.x, d.y);
        list[at] = [d.uuid, d.desklet_id, d.x, d.y].join(":");
        moved = true;
    }
    placedIn = key;
    if (moved)
        global.settings.set_strv("enabled-desklets", list);
    record();
}

function screensMoved() {
    if (settling)
        GLib.source_remove(settling);
    settling = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
        arrange();
        return GLib.SOURCE_REMOVE;
    });
}

function followScreens() {
    places = readPlaces();
    arranged = Main.layoutManager.connect("monitors-changed", screensMoved);
    deskletsChanged = global.settings.connect("changed::enabled-desklets", () => {
        if (saving)
            GLib.source_remove(saving);
        saving = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            saving = 0;
            record();
            return GLib.SOURCE_REMOVE;
        });
    });
    screensMoved();         // at login the screens may differ from last time
}

function leaveScreens() {
    if (arranged)
        Main.layoutManager.disconnect(arranged);
    if (deskletsChanged)
        global.settings.disconnect(deskletsChanged);
    for (const timer of [settling, saving])
        if (timer)
            GLib.source_remove(timer);
    arranged = deskletsChanged = settling = saving = 0;
}

function enable() {
    followScreens();
    screensChanged = Main.layoutManager.connect("monitors-changed", buildFences);
    screensFile = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/screens.json")
        .monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
    screensFile.connect("changed", buildFences);
    buildFences();
    created = global.display.connect("window-created", onWindow);
    captured = global.stage.connect("captured-event", onKey);
    views = [Main.overview, Main.expo].map(view => [view, view.connect("showing", start), view.connect("hiding", clear)]);
}

function disable() {
    leaveScreens();
    if (screensChanged) {
        Main.layoutManager.disconnect(screensChanged);
        screensChanged = 0;
    }
    if (screensFile) {
        screensFile.cancel();
        screensFile = null;
    }
    dropFences();
    if (created) {
        global.display.disconnect(created);
        created = 0;
    }
    if (captured) {
        global.stage.disconnect(captured);
        captured = 0;
    }
    views.forEach(([view, a, b]) => {
        view.disconnect(a);
        view.disconnect(b);
    });
    views = [];
    clear();
}
