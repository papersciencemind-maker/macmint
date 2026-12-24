// The highlight of the window view (overview) and the frame of the workspace view (expo) follow the fingers, while they are still
// on the touchpad. Cinnamon only runs a gesture once, so this listens to Touchégg itself. It acts only for gestures
// that are set to "macmint-gesture" (MacMint Settings > Touchpad), and only when one of the two views is open.
const Main = imports.ui.main;
const { Cinnamon, Clutter, Gio, St } = imports.gi;

// Cinnamon 6.8 renamed this file
function gestureTypes() {
    try {
        if (imports.ui.gestures.gestureTypes)
            return imports.ui.gestures.gestureTypes;
    } catch (e) {}
    return imports.ui.gestures.ToucheggTypes;
}
const { GestureType, GestureDirection } = gestureTypes();

const STEP = { workspaces: 9, windows: 14 };   // percent of the touchpad for each further move within one swipe
const SLACK = 4;          // and this far back again before it undoes one, so a resting finger does not make it flicker
const COMMAND = "EXEC::macmint-gesture ";

let client = null, settings = null, signals = [], captured = 0, hiding = 0, drag = null, frame = null;

function init() {}

const openView = () => Main.overview.visible ? "windows" : Main.expo.visible ? "workspaces" : null;
const windows = () => Main.overview.workspacesView._workspaces[global.workspace_manager.get_active_workspace_index()];

// The workspaces are a grid: the next one that way, or null at the edge (Cinnamon's arrow keys wrap round to
// another row, which is confusing under a finger).
function neighbour(from, key) {
    const box = Main.expo._expo, count = box.thumbnails.length;
    const columns = box.getNumberOfColumnsAndRows(count)[0], column = from % columns;
    if (key === Clutter.KEY_Left && column > 0)
        return from - 1;
    if (key === Clutter.KEY_Right && column < columns - 1 && from + 1 < count)
        return from + 1;
    if (key === Clutter.KEY_Up && from - columns >= 0)
        return from - columns;
    if (key === Clutter.KEY_Down && Math.floor(from / columns) < Math.floor((count - 1) / columns))
        return Math.min(from + columns, count - 1);
    return null;
}

// Our own frame round the chosen workspace. It just appears there: Cinnamon's selection is not used while fingers
// drive it, because changing that one rearranges the little windows with an animation, which stutters.
function showFrame() {
    const box = Main.expo._expo, thumbnail = box.thumbnails[box.kbThumbnailIndex];
    const actor = thumbnail.actor || thumbnail;      // 6.8: the thumbnail is the actor itself
    const layer = Main.switcherGroup || global.overlay_group;       // where the workspace view lives
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    if (!frame) {
        frame = new St.Bin({ style: "border: 4px solid #3b9cff; border-radius: 10px; background-color: rgba(59,156,255,0.18);" });
        layer.add_child(frame);
        if (thumbnail.isSelected)
            thumbnail.showKeyboardSelectedState(false);
    }
    layer.set_child_above_sibling(frame, null);
    frame.set_position(x - 4, y - 4);
    frame.set_size(width + 8, height + 8);
}

function removeFrame() {
    if (frame) {
        frame.destroy();
        frame = null;
    }
}

// one move; false when there is nowhere further to go
function move(key) {
    if (drag.view === "windows") {
        windows().selectAnotherWindow(key);
        return true;
    }
    const box = Main.expo._expo, next = neighbour(box.kbThumbnailIndex, key);
    if (next === null)
        return false;
    box.kbThumbnailIndex = next;
    return true;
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
    const step = STEP[drag.view];
    while (percentage >= drag.done * step && move(drag.along))       // the first move at once, then one every STEP
        drag.done++;
    while (drag.done > 1 && percentage < (drag.done - 1) * step - SLACK && move(drag.back))
        drag.done--;
    if (drag.view === "workspaces")
        showFrame();
}

function begin(c, type, direction, percentage, fingers) {
    drag = null;
    const k = keys(direction);
    if (type !== GestureType.SWIPE || fingers < 3 || !k || !openView() || !settings.get_boolean("enabled"))
        return;       // a swipe that opens a view does not move in it
    const name = `swipe-${k[0]}-${fingers}`;
    if (!settings.list_keys().includes(name) || !settings.get_string(name).startsWith(COMMAND))
        return;
    drag = { view: openView(), along: k[1], back: k[2], done: 0 };
    follow(percentage);
}

function update(c, type, direction, percentage) {
    if (drag && openView() === drag.view)
        follow(percentage);
}

function end() {
    drag = null;
}

// A three finger tap arrives as a middle click from the touchpad. In these views Cinnamon would close the window
// under the pointer with it, so it opens the highlighted one instead. A mouse's middle button is left alone.
function onEvent(actor, event) {
    const type = event.type();
    if (type === Clutter.EventType.KEY_PRESS && frame) {
        removeFrame();        // the keyboard takes over: give Cinnamon its selection back
        const box = Main.expo._expo;
        box.thumbnails[box.kbThumbnailIndex].showKeyboardSelectedState(true);
    }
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
    // 6.8 has one source of gestures for both kinds of session; before it, listen to Touchégg ourselves
    client = (Main.gesturesManager && Main.gesturesManager.gestureSource) || new Cinnamon.ToucheggClient();
    signals = [client.connect("gesture-begin", begin), client.connect("gesture-update", update),
               client.connect("gesture-end", end)];
    captured = global.stage.connect("captured-event", onEvent);
    hiding = Main.expo.connect("hiding", removeFrame);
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
    if (hiding) {
        Main.expo.disconnect(hiding);
        hiding = 0;
    }
    removeFrame();
    signals = [];
    drag = null;
    Main.macmintSwipe = false;
}
