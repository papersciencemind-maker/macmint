// The highlight of the window view (overview) and the frame of the workspace view (expo) follow the fingers, while they are still
// on the touchpad. Cinnamon only runs a gesture once, so this listens to Touchégg itself. It acts only for gestures
// that are set to "macmint-gesture" (MacMint Settings > Touchpad), and only when one of the two views is open.
const Main = imports.ui.main;
const { Cinnamon, Clutter, Gio, St } = imports.gi;
const { GestureType, GestureDirection } = imports.ui.gestures.ToucheggTypes;

const STEP = 13;          // window view: percent of the touchpad for each further move within one swipe
const SLACK = 5;          // and this far back again before it undoes one, so a resting finger does not make it flicker
const CELL = 12;          // workspace view: percent of the touchpad from one workspace to the next
const HEAD_START = 0.35;  // of that way, at once: a swipe is only reported after the fingers have already moved
const SMOOTH = 40;        // ms, just enough to even out the steps Touchégg reports in
const SETTLE = 110;       // ms, into place when the fingers lift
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

function select(index) {
    const box = Main.expo._expo;
    if (index === box.kbThumbnailIndex)
        return;
    box.thumbnails[box.kbThumbnailIndex].showKeyboardSelectedState(false);
    box.kbThumbnailIndex = index;
    box.thumbnails[index].showKeyboardSelectedState(true);
}

function cell(index) {
    const actor = Main.expo._expo.thumbnails[index].actor;
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return { x: x - 4, y: y - 4, width: width + 8, height: height + 8 };
}

// Our own frame round the chosen workspace.
function place(to, duration, mode) {
    if (!frame) {
        frame = new St.Bin({ style: "border: 4px solid #3b9cff; border-radius: 10px; background-color: rgba(59,156,255,0.10);" });
        global.overlay_group.add_actor(frame);
        const from = cell(drag ? drag.path[0] : Main.expo._expo.kbThumbnailIndex);
        frame.set_position(from.x, from.y);
        frame.set_size(from.width, from.height);
    }
    global.overlay_group.set_child_above_sibling(frame, null);
    frame.ease({ x: to.x, y: to.y, width: to.width, height: to.height, duration, mode });
}

function removeFrame() {
    if (frame) {
        frame.destroy();
        frame = null;
    }
}

// The frame is where the fingers are: between two workspaces while they are between them.
function slide(percentage) {
    const path = drag.path, last = path.length - 1;
    const reached = percentage / CELL + HEAD_START;
    const at = Math.min(reached, last);
    const low = Math.floor(at), high = Math.min(low + 1, last), part = at - low;
    const a = cell(path[low]), b = cell(path[high]);
    const rect = {};
    for (const name of ["x", "y", "width", "height"])
        rect[name] = a[name] + (b[name] - a[name]) * part;
    if (reached > last) {       // a small give at the edge
        const give = Math.min(reached - last, 1) * 0.07;
        rect.x += drag.sign[0] * give * rect.width;
        rect.y += drag.sign[1] * give * rect.height;
    }
    if (Math.abs(at - drag.done) > 0.6)
        drag.done = Math.round(at);
    select(path[drag.done]);
    drag.peak = Math.max(drag.peak, percentage);
    drag.last = percentage;
    place(rect, SMOOTH, Clutter.AnimationMode.LINEAR);
}

// Fingers lifted: the nearest workspace. A short flick that was not pulled back counts as one.
function settle() {
    let index = Math.round(Math.min(drag.last / CELL + HEAD_START, drag.path.length - 1));
    if (index === 0 && drag.path.length > 1 && drag.last >= drag.peak - SLACK)
        index = 1;
    select(drag.path[index]);
    place(cell(drag.path[index]), SETTLE, Clutter.AnimationMode.EASE_OUT_CUBIC);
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

// window view: one highlight at a time, as the arrow keys do
function follow(percentage) {
    while (percentage >= drag.done * STEP) {       // the first move at once, then one every STEP
        windows().selectAnotherWindow(drag.along);
        drag.done++;
    }
    while (drag.done > 1 && percentage < (drag.done - 1) * STEP - SLACK) {
        windows().selectAnotherWindow(drag.back);
        drag.done--;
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
    drag = { view: openView(), along: k[1], back: k[2], done: 0, peak: 0, last: 0,
             sign: [k[0] === "left" ? -1 : k[0] === "right" ? 1 : 0, k[0] === "up" ? -1 : k[0] === "down" ? 1 : 0] };
    if (drag.view === "workspaces") {
        drag.path = [Main.expo._expo.kbThumbnailIndex];        // where it can go in this direction
        for (let next = neighbour(drag.path[0], drag.along); next !== null; next = neighbour(next, drag.along))
            drag.path.push(next);
    }
    update(c, type, direction, percentage);
}

function update(c, type, direction, percentage) {
    if (!drag || openView() !== drag.view)
        return;
    if (drag.view === "windows")
        follow(percentage);
    else
        slide(percentage);
}

function end() {
    if (drag && openView() === drag.view && drag.view === "workspaces")
        settle();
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
