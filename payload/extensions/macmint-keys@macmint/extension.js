// Two keyboard helpers.
// 1. A screenshot tool that appears while a panel menu (or a view) holds the keyboard: the picture is taken by
//    then, so the menu is closed and the tool can be used. Without this the tool never gets the keyboard and quits.
// 2. In the window view and the workspace view every window / workspace carries a key: press it to go there.
//    The bottom letter row (Z X C V ...) and F1-F12 both work.
const Main = imports.ui.main;
const PopupMenu = imports.ui.popupMenu;
const { Clutter, GLib, Meta, St } = imports.gi;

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

function enable() {
    created = global.display.connect("window-created", onWindow);
    captured = global.stage.connect("captured-event", onKey);
    views = [Main.overview, Main.expo].map(view => [view, view.connect("showing", start), view.connect("hiding", clear)]);
}

function disable() {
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
