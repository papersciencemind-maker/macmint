/*
* Transparent panels - Cinnamon desktop extension
* Transparentize your panels when there are no any maximized windows
* Copyright (C) 2016  Germán Franco Dorca
*
* This program is free software: you can redistribute it and/or modify
* it under the terms of the GNU General Public License as published by
* the Free Software Foundation, either version 3 of the License, or
* (at your option) any later version.
*
* This program is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU General Public License for more details.
*
* You should have received a copy of the GNU General Public License
* along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/

const Meta = imports.gi.Meta;
const SignalManager = imports.misc.signalManager;
const config = imports.misc.config;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;

const META_WINDOW_MAXIMIZED = (Meta.MaximizeFlags.VERTICAL | Meta.MaximizeFlags.HORIZONTAL);

function PolicyBase(controller) {
	this._init(controller);
}

PolicyBase.prototype = {
	_init: function (controller) {
		this.controller = controller;
	},

	enable: function () {
	},

	disable: function () {
	},

	is_transparent: function (panel) {
		return true;
	}
};

function MaximizedPolicy(controller) {
	this._init(controller);
}

MaximizedPolicy.prototype = {
	__proto__: PolicyBase.prototype,

	_init: function (controller) {
		PolicyBase.prototype._init.call(this, controller);

		let n_monitors = global.screen.get_n_monitors();
		this.transparent = new Array(n_monitors);
		while(n_monitors--) this.transparent[n_monitors] = true;
	},

	enable: function () {
		this._signals = new SignalManager.SignalManager(null);

		if (config.PACKAGE_VERSION < "5.4") {
			this._signals.connect(global.window_manager, "maximize", this._on_window_appeared, this);
			this._signals.connect(global.window_manager, "unmaximize", this._on_window_disappeared, this);
		} else {
			this._signals.connect(global.window_manager, "size-change", this._on_window_size_changed, this);
			this._signals.connect(global.window_manager, "unminimize", this._on_window_appeared, this);
		}

		this._signals.connect(global.window_manager, "map", this._on_window_appeared, this);

		this._signals.connect(global.window_manager, "minimize", this._on_window_disappeared, this);
		this._signals.connect(global.screen, "window-removed", this.lookup_all_monitors, this);
		this._signals.connect(global.window_manager, "switch-workspace", this.lookup_all_monitors, this);

		this._set_up_startup_signals();
	},

	disable: function () {
		if (this._mm_timer) { Mainloop.source_remove(this._mm_timer); this._mm_timer = 0; }
		global.display.list_windows(0).forEach(w => {
			if (w._mm_ids) { w._mm_ids.forEach(i => { try { w.disconnect(i) } catch (e) {} }); w._mm_ids = null; w._mm_watched = false; }
		});
		this._forget_focus();
		this._signals.disconnectAllSignals();
		this._signals = null;

		if(this._startup_signals) {
			this._startup_signals.disconnectAllSignals();
			this._startup_signals = null;
		}

		this.controller = null;
	},

	is_transparent: function (panel) {
		return this.transparent[panel.monitorIndex];
	},

	// No windows present at startup, but we need to connect to desktops somehow.
	// Listen to a window-created when they don"t exist yet until any
	// window gains focus, when all are supposed to be created (can be improved).
	_set_up_startup_signals: function () {
		let windows = global.display.list_windows(0);

		if(windows.length == 0) { // When the extension is loaded at startup
			this._startup_signals = new SignalManager.SignalManager(null);
			this._startup_signals.connect(global.display, "window-created", this._on_window_added_startup, this);
			this._startup_signals.connect(global.display, "notify::focus-window", this._disconnect_startup_signals, this);
		} else { // When the extension is loaded in the middle of a session
			for(let i = 0; i < windows.length; i++)
				this._on_window_added_startup(global.display, windows[i]);
		}
		this.controller.on_state_change(-1);
	},

	_disconnect_startup_signals: function () {
		this._startup_signals.disconnectAllSignals();
		this._startup_signals = null;
	},

	// Parse windows status at startup
	_on_window_added_startup: function (display, win) {
		if(win.get_window_type() === Meta.WindowType.DESKTOP) {
			this._signals.connect(win, "focus", this._on_desktop_focused, this);
		} else if(this._watch_window(win), this._is_window_maximized(win)) {
			let monitor = win.get_monitor();
			if(this.transparent[monitor]) {
				this.transparent[monitor] = false;
				this.controller.on_state_change(monitor);
			}
		}
	},

	// MacMint: a window "counts" when it is maximized or touches the top panel (tiled, snapped or dragged up there),
	// so the menu bar turns solid whenever a window is against it, not only when one is maximized.
	_tile_gap: function () {
		try {
			let [ok, bytes] = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/tilegap.json").load_contents(null);
			let d = JSON.parse(imports.byteArray.toString(bytes));
			return d.enabled ? (parseInt(d.gap) || 0) : 0;
		} catch (e) { return 0; }
	},

	_panel_bottom: function (monitor) {
		let b = null;
		Main.getPanels().forEach(p => {
			if (p && p.monitorIndex == monitor && p.panelPosition == 0 /* top */) b = p.actor.get_y() + p.actor.get_height();
		});
		return b;
	},

	_is_window_maximized: function (win) {
		if (win.minimized || win.get_window_type() === Meta.WindowType.DESKTOP) return false;
		if ((win.get_maximized() & META_WINDOW_MAXIMIZED) === META_WINDOW_MAXIMIZED) return true;
		let t = win.get_window_type();
		if (t !== Meta.WindowType.NORMAL && t !== Meta.WindowType.DIALOG && t !== Meta.WindowType.MODAL_DIALOG) return false;
		let bottom = this._panel_bottom(win.get_monitor());
		if (bottom === null) return false;
		let r = win.get_frame_rect();
		return r.y <= bottom + 2 + this._tile_gap();
	},

	_watch_window: function (win) {
		if (!win || win._mm_watched || win.get_window_type() === Meta.WindowType.DESKTOP) return;
		win._mm_watched = true;
		let again = () => {
			if (this._mm_timer) return;
			this._mm_timer = Mainloop.timeout_add(80, () => { this._mm_timer = 0; this.lookup_all_monitors(); return false; });
		};
		win._mm_ids = [win.connect("position-changed", again), win.connect("size-changed", again)];
	},

	_on_window_appeared: function (wm, win) {
		let metawin = win.get_meta_window();
		this._watch_window(metawin);
		let monitor = metawin.get_monitor();
		if(this._is_window_maximized(metawin) && this.transparent[monitor]) {
			this.transparent[monitor] = false;
			this.controller.on_state_change(monitor);
		}
	},

	_on_window_disappeared: function (wm, win) {
		if(win.get_meta_window)
			win = win.get_meta_window();
		this.lookup_windows_state(win.get_monitor());
	},

	_on_window_size_changed: function (wm, win, change) {
		if (change === Meta.SizeChange.MAXIMIZE) {
			this._on_window_appeared(wm, win);
		} else if (change === Meta.SizeChange.UNMAXIMIZE || change === Meta.SizeChange.TILE) {
			this._on_window_disappeared(wm, win);
		}
	},

	_on_desktop_focused: function (desktop) {
		if(desktop.get_window_type() !== Meta.WindowType.DESKTOP)
			return;

		let monitor = desktop.get_monitor();
		this.transparent[monitor] = true;
		this.controller.on_state_change(monitor);

		// Listen to focus on other windows since desktop is focused until another
		// window gains focus, to avoid innecesary overhead each time focus changes.
		// MacMint: one listener at a time, by its own id. SignalManager.disconnect() forgets every listener of the same
		// signal, so a second one stayed connected after disable().
		this._forget_focus();
		this._focus_id = global.display.connect("notify::focus-window", (display) => {
			let focused = display.get_focus_window();
			if(!focused || desktop === focused || focused.get_monitor() !== monitor)
				return;
			this._forget_focus();
			this.lookup_all_monitors();
		});
	},

	_forget_focus: function () {
		if(this._focus_id)
			global.display.disconnect(this._focus_id);
		this._focus_id = 0;
	},

	_any_maximized_window: function (monitor) {
		let workspace = global.screen.get_active_workspace();
		let windows = workspace.list_windows();

		for(let i = 0; i < windows.length; i++) {
			let win = windows[i];
			if(this._is_window_maximized(win) && win.get_monitor() == monitor)
				return true;
		}
		return false;
	},

	lookup_windows_state: function (monitor) {
		let maximized = this._any_maximized_window(monitor);
		if(maximized === this.transparent[monitor]) {
			this.transparent[monitor] = !maximized;
			this.controller.on_state_change(monitor);
		}
	},

	lookup_all_monitors: function () {
		let monitors = global.screen.get_n_monitors();
		for(let i = 0; i < monitors; i++)
			this.lookup_windows_state(i);
	}
};
