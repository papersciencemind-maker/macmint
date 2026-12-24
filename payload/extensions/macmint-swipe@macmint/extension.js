// The highlight of the window view (overview) and the workspace view (expo) follows the fingers, while they are still
// on the touchpad. Cinnamon only runs a gesture once, so this listens to Touchégg itself. It acts only for gestures
// that are set to "macmint-gesture" (MacMint Settings > Touchpad), and only when one of the two views is open.
const Main = imports.ui.main;
const { Cinnamon, Clutter, Gio } = imports.gi;
const { GestureType, GestureDirection } = imports.ui.gestures.ToucheggTypes;

const STEP = 15;          // percent of the touchpad for each further move within one swipe
const COMMAND = "EXEC::macmint-gesture ";

let client = null, settings = null, signals = [], captured = 0, drag = null;

function init() {}

const openView = () => Main.overview.visible ? "windows" : Main.expo.visible ? "workspaces" : null;
const windows = () => Main.overview.workspacesView._workspaces[global.workspace_manager.get_active_workspace_index()];

function move(key) {
    if (openView() === "windows")
        windows().selectAnotherWindow(key);
    else if (openView() === "workspaces")
        Main.expo._expo.selectNextWorkspace(key);
}

function pick() {
    if (openView() === "windows") {
        const view = windows();
        if (!view._monitors[view.currentMonitorIndex].activateSelectedWindow())
            Main.overview.hide();
    } else if (openView() === "workspaces") {
        Main.expo._expo.activateSelectedWorkspace();
    }
}

// the two keys a swipe moves with: along it, and back again
function keys(direction) {
    switch (direction) {
    case GestureDirection.LEFT: return ["left", Clutter.KEY_Left, Clutter.KEY_Right];
    case GestureDirection.RIGHT: return ["right", Clutter.KEY_Right, Clutter.KEY_Left];
    case GestureDirection.UP: return ["up", Clutter.KEY_Up, Clutter.KEY_Down];
    case GestureDirection.DOWN: return ["down", Clutter.KEY_Down, Clutter.KEY_Up];
    }
    return null;
}

function follow(percentage) {
    const target = 1 + Math.floor(Math.max(0, percentage) / STEP);
    while (drag.done < target) { move(drag.along); drag.done++; }
    while (drag.done > target) { move(drag.back); drag.done--; }
}

function begin(c, type, direction, percentage, fingers) {
    drag = null;
    const k = keys(direction);
    if (type !== GestureType.SWIPE || fingers < 3 || !k || !openView() || !settings.get_boolean("enabled"))
        return;       // a swipe that opens a view does not move in it
    const name = `swipe-${k[0]}-${fingers}`;
    if (!settings.list_keys().includes(name) || !settings.get_string(name).startsWith(COMMAND))
        return;
    drag = { along: k[1], back: k[2], done: 0 };
    follow(percentage);
}

function update(c, type, direction, percentage) {
    if (drag && openView())
        follow(percentage);
}

function end() {
    drag = null;
}

// A three finger tap arrives as a middle click from the touchpad. In these views Cinnamon would close the window
// under the pointer with it, so it opens the highlighted one instead. A mouse's middle button is left alone.
function onEvent(actor, event) {
    const type = event.type();
    if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.BUTTON_RELEASE)
        return Clutter.EVENT_PROPAGATE;
    if (event.get_button() !== 2 || !openView() || !settings.get_boolean("enabled"))
        return Clutter.EVENT_PROPAGATE;
    const device = event.get_source_device();
    if (!device || !(device.get_device_type() === Clutter.InputDeviceType.TOUCHPAD_DEVICE
            || /touchpad|trackpad/i.test(device.get_device_name())))
        return Clutter.EVENT_PROPAGATE;
    if (type === Clutter.EventType.BUTTON_RELEASE)
        pick();
    return Clutter.EVENT_STOP;
}

function enable() {
    settings = new Gio.Settings({ schema_id: "org.cinnamon.gestures" });
    client = new Cinnamon.ToucheggClient();
    signals = [client.connect("gesture-begin", begin), client.connect("gesture-update", update),
               client.connect("gesture-end", end)];
    captured = global.stage.connect("captured-event", onEvent);
    Main.macmintSwipe = true;        // tells macmint-gesture that moving in the views is taken care of
}

function disable() {
    if (client) {
        signals.forEach(id => client.disconnect(id));
        client = null;
    }
    if (captured) {
        global.stage.disconnect(captured);
        captured = 0;
    }
    signals = [];
    drag = null;
    Main.macmintSwipe = false;
}
