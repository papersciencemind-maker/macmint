// The highlight of the window view (overview) and the workspace view (expo) follows the fingers, while they are still
// on the touchpad. Cinnamon only runs a gesture once, so this listens to Touchégg itself. It acts only for gestures
// that are set to "macmint-gesture" (MacMint Settings > Touchpad), and only when one of the two views is open.
const Main = imports.ui.main;
const { Cinnamon, Clutter, Gio, St } = imports.gi;
const { GestureType, GestureDirection } = imports.ui.gestures.ToucheggTypes;

const STEP = 15;          // percent of the touchpad for each further move within one swipe
const SLACK = 6;          // and this far back again before it undoes one, so a resting finger does not make it flicker
const GLIDE = 160;        // ms, the workspace frame moving from one workspace to the next
const FOLLOW = 0.3;       // how much the frame leans towards the next one while the finger is on the way there
const COMMAND = "EXEC::macmint-gesture ";

let client = null, settings = null, signals = [], captured = 0, hiding = 0, drag = null, frame = null;

function init() {}

const openView = () => Main.overview.visible ? "windows" : Main.expo.visible ? "workspaces" : null;
const windows = () => Main.overview.workspacesView._workspaces[global.workspace_manager.get_active_workspace_index()];

// one move; false when there is nowhere further to go
function move(key) {
    if (openView() === "windows") {
        windows().selectAnotherWindow(key);
        return true;
    }
    return openView() === "workspaces" && moveWorkspace(key);
}

// The workspaces are a grid. Cinnamon's arrow keys wrap round to another row, which is confusing under a finger,
// so this stops at the edges.
function moveWorkspace(key) {
    const box = Main.expo._expo, count = box.thumbnails.length, from = box.kbThumbnailIndex;
    const columns = box.getNumberOfColumnsAndRows(count)[0], column = from % columns;
    let to = from;
    if (key === Clutter.KEY_Left && column > 0)
        to = from - 1;
    else if (key === Clutter.KEY_Right && column < columns - 1 && from + 1 < count)
        to = from + 1;
    else if (key === Clutter.KEY_Up && from - columns >= 0)
        to = from - columns;
    else if (key === Clutter.KEY_Down && Math.floor(from / columns) < Math.floor((count - 1) / columns))
        to = Math.min(from + columns, count - 1);
    if (to === from)
        return false;
    box.thumbnails[from].showKeyboardSelectedState(false);
    box.kbThumbnailIndex = to;
    box.thumbnails[to].showKeyboardSelectedState(true);
    return true;
}

// A frame of our own round the chosen workspace: it glides, and leans the way the finger is going.
function showFrame(lean) {
    const box = Main.expo._expo, thumbnail = box.thumbnails[box.kbThumbnailIndex];
    const [x, y] = thumbnail.actor.get_transformed_position();
    const [width, height] = thumbnail.actor.get_transformed_size();
    if (!frame) {
        frame = new St.Bin({ style: "border: 4px solid #3b9cff; border-radius: 10px; background-color: rgba(59,156,255,0.10);" });
        global.overlay_group.add_actor(frame);
        frame.set_position(x - 4, y - 4);
        frame.set_size(width + 8, height + 8);
    }
    global.overlay_group.set_child_above_sibling(frame, null);
    let dx = 0, dy = 0;
    if (drag && lean) {
        const sign = drag.along === Clutter.KEY_Left || drag.along === Clutter.KEY_Up ? -1 : 1;
        if (drag.along === Clutter.KEY_Left || drag.along === Clutter.KEY_Right)
            dx = sign * lean * FOLLOW * width;
        else
            dy = sign * lean * FOLLOW * height;
    }
    frame.ease({ x: x - 4 + dx, y: y - 4 + dy, width: width + 8, height: height + 8,
                 duration: GLIDE, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
}

function removeFrame() {
    if (frame) {
        frame.destroy();
        frame = null;
    }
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
    let stuck = false;
    while (percentage >= drag.done * STEP) {       // the first move at once, then one every STEP
        if (!move(drag.along)) {
            stuck = true;
            break;
        }
        drag.done++;
    }
    while (drag.done > 1 && percentage < (drag.done - 1) * STEP - SLACK && move(drag.back))
        drag.done--;
    if (openView() === "workspaces") {
        const between = percentage / STEP - (drag.done - 1) - 0.5;      // -0.5 … 0.5 from one move to the next
        showFrame(Math.max(-0.5, Math.min(stuck ? 0.2 : 0.5, between)));     // a small give at the edge
    }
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
    if (drag && openView() === "workspaces") {
        drag = null;
        showFrame(0);         // settle on the chosen one
    }
    drag = null;
}

// A three finger tap arrives as a middle click from the touchpad. In these views Cinnamon would close the window
// under the pointer with it, so it opens the highlighted one instead. A mouse's middle button is left alone.
function onEvent(actor, event) {
    const type = event.type();
    if (type === Clutter.EventType.KEY_PRESS)
        removeFrame();        // the keyboard takes over: Cinnamon's own selection is what shows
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
