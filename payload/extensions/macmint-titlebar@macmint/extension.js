// MacMint Title Bars: a maximized window gives its title bar up, and gets it back when it is made smaller.
//
// Whether a window has a title bar is for the window to say, in its Motif hints. So those are changed, from outside
// (xprop), and what they were is noted on the window itself: whoever comes later - this extension after a restart of
// Cinnamon, too - finds there what to put back. A window that never had a title bar is left alone.
const Meta = imports.gi.Meta;
const Gio = imports.gi.Gio;
const Mainloop = imports.mainloop;

const HINTS = "_MOTIF_WM_HINTS";
const NOTE = "_MACMINT_TITLE_BAR";          // the window's own hints; the one number 0 when it had none
const KINDS = [Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG, Meta.WindowType.UTILITY];
const HAS_DECORATIONS = 2, BORDER = 2;      // flag: "decorations" counts; decorations: only a border
const EVERYTHING = [2, 0, 1, 0, 0];         // for a window that had no hints: Cinnamon does not notice them being removed

function xprop(id, args, done) {
    try {
        let run = Gio.Subprocess.new(["xprop", "-id", id].concat(args),
                                     Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        run.communicate_utf8_async(null, null, (p, result) => {
            let out = "";
            try {
                out = p.communicate_utf8_finish(result)[1] || "";
            } catch (e) {}                  // the window has gone in the meantime
            if (done)
                done(out);
        });
    } catch (e) {
        global.logError(e);
    }
}

// One change after the other: xprop takes a single value at a time
function change(id, steps, done) {
    if (steps.length)
        xprop(id, steps[0], () => change(id, steps.slice(1), done));
    else if (done)
        done();
}

function set(name, values) {
    return ["-f", name, "32c", "-set", name, values.join(",")];
}

// The numbers of a property in what xprop printed, or null when the window does not have it
function numbers(out, name) {
    let line = out.split("\n").find(l => l.startsWith(name + "(") && l.indexOf(" = ") > 0);
    return line ? line.split(" = ")[1].split(",").map(n => Number(n.trim())) : null;
}

function windowId(win) {
    let found = /^0x[0-9a-f]+/i.exec(win.get_description() || "");      // none for a Wayland window
    return found ? found[0] : null;
}

class TitleBars {
    constructor() {
        this.windows = new Map();           // window -> {id, signals, hidden, busy}
        this.timers = new Set();
        this.dragged = new Set();
        // A window as large as the screen and without a title bar would be taken for a full screen one while it is moved
        this.forced = Meta.prefs_get_force_fullscreen();
        Meta.prefs_set_force_fullscreen(false);
        this.signals = [
            global.display.connect("window-created", (d, win) => this.later(0, () => this.watch(win))),
            global.display.connect("grab-op-end", () => {
                let moved = [...this.dragged];
                this.dragged.clear();
                moved.forEach(win => this.follow(win));
            }),
        ];
        // the extension that did this before may just be giving title bars back
        this.later(500, () => global.get_window_actors().forEach(actor => this.watch(actor.meta_window)));
    }

    later(ms, job) {
        let timer = Mainloop.timeout_add(ms, () => {
            this.timers.delete(timer);
            job();
            return false;
        });
        this.timers.add(timer);
    }

    watch(win) {
        if (!win || this.windows.has(win) || KINDS.indexOf(win.get_window_type()) < 0)
            return;
        let id = windowId(win);
        if (!id)
            return;
        let state = {id: id, hidden: false, busy: false, signals: []};
        this.windows.set(win, state);
        for (let side of ["horizontally", "vertically"])
            state.signals.push(win.connect("notify::maximized-" + side, () => this.follow(win)));
        state.signals.push(win.connect("unmanaged", () => {
            this.windows.delete(win);
            this.dragged.delete(win);
        }));
        // hidden already, before Cinnamon started anew?
        state.busy = true;
        xprop(id, [NOTE], out => {
            state.hidden = numbers(out, NOTE) !== null;
            state.busy = false;
            this.follow(win);
        });
    }

    // Bring the title bar in line with the window's size
    follow(win) {
        let state = this.windows.get(win);
        if (!state || state.busy)
            return;
        let hide = win.get_maximized() === (Meta.MaximizeFlags.HORIZONTAL | Meta.MaximizeFlags.VERTICAL);
        if (hide === state.hidden)
            return;
        if (hide && !win.decorated)
            return;                         // it draws its own, or has none
        if (!hide && global.display.get_grab_op() !== Meta.GrabOp.NONE) {
            this.dragged.add(win);          // a new title bar under the pointer would end the drag
            return;
        }
        state.busy = true;
        state.hidden = hide;
        let done = () => {
            state.busy = false;
            this.follow(win);               // its size may have changed again
        };
        if (hide)
            this.hide(state.id, done);
        else
            giveBack(state.id, done);
    }

    hide(id, done) {
        xprop(id, [HINTS], out => {
            let own = numbers(out, HINTS), now = own ? own.slice() : [0, 0, 0, 0, 0];
            now[0] |= HAS_DECORATIONS;
            now[2] = BORDER;
            change(id, [set(NOTE, own || [0]), set(HINTS, now)], done);
        });
    }

    destroy() {
        this.signals.forEach(signal => global.display.disconnect(signal));
        this.timers.forEach(timer => Mainloop.source_remove(timer));
        this.windows.forEach((state, win) => {
            state.signals.forEach(signal => win.disconnect(signal));
            if (state.hidden)
                giveBack(state.id);
        });
        this.windows.clear();
        Meta.prefs_set_force_fullscreen(this.forced);
    }
}

function giveBack(id, done) {
    xprop(id, [NOTE], out => {
        let own = numbers(out, NOTE);
        change(id, own ? [set(HINTS, own.length < 3 ? EVERYTHING : own), ["-remove", NOTE]] : [], done);
    });
}

let bars = null;

function init() {}

function enable() {
    bars = new TitleBars();
}

function disable() {
    if (bars)
        bars.destroy();
    bars = null;
}
