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

const UUID = "transparent-panels@germanfr";

const Gettext = imports.gettext;
const GLib = imports.gi.GLib;
const Gio = imports.gi.Gio;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const MessageTray = imports.ui.messageTray;
const Panel = imports.ui.panel;
const Settings = imports.ui.settings;
const St = imports.gi.St;
const Util = imports.misc.util;
const SignalManager = imports.misc.signalManager;

let Filter, Policies, Glass, PopupGlass;
if (typeof require !== 'undefined') {
	Filter = require('./filter');
	Policies = require('./policies');
	Glass = require('./glass');
	PopupGlass = require('./popupglass');
} else {
	const Self = imports.ui.extensionSystem.extensions[UUID];
	Filter = Self.filter;
	Policies = Self.policies;
	Glass = Self.glass;
	PopupGlass = Self.popupglass;
}

const ANIMATIONS_DURATION = 200;
const INTERNAL_PREFIX = "__internal";


function _(str) {
	let customTranslation = Gettext.dgettext(UUID, str);
	if(customTranslation !== str) {
		return customTranslation;
	}
	return Gettext.gettext(str);
}

function MyExtension(meta) {
	this._init(meta);
}

MyExtension.prototype = {
	_init: function (meta) {
		this.meta = meta;
		this._signals = new SignalManager.SignalManager(null);
		this._panel_status = new Array(Main.panelManager.panelCount);
		for(let i = 0; i < this._panel_status.length; i++)
			this._panel_status[i] = false;

		this._filter = new Filter.PanelFilter();
		this.policy = new Policies.MaximizedPolicy(this);

		this.settings = new Settings.ExtensionSettings(this, meta.uuid);
		this.settings.bind("transparency-type", "transparency_type", this.on_settings_changed);
		this.settings.bind("theme-defined", "theme_defined", this.on_settings_changed);
		this.settings.bind("opacify", "opacify", this.on_settings_changed);

		this.settings.bind("panel-top", "enable_position_top", this.on_settings_changed);
		this.settings.bind("panel-right", "enable_position_right", this.on_settings_changed);
		this.settings.bind("panel-bottom", "enable_position_bottom", this.on_settings_changed);
		this.settings.bind("panel-left", "enable_position_left", this.on_settings_changed);

		this._signals.connect(Main.layoutManager, 'monitors-changed', this.on_monitors_changed, this);
		this._classname = this.theme_defined ? this.transparency_type : this.transparency_type + INTERNAL_PREFIX;

		Gettext.bindtextdomain(meta.uuid, GLib.get_home_dir() + "/.local/share/locale");
	},

	// ---- MacMint: look of the transparent panel, read from ~/.config/macmint/panelbg.style and applied live.
	// Line 1: style declarations for the panel itself; line 2: helper classes (text colour, text shadow, weight).
	_mm_read: function () {
		try {
			let [ok, bytes] = this._mm_file.load_contents(null);
			let lines = ok ? imports.byteArray.toString(bytes).split("\n") : [];
			this._mm_style = (lines[0] || "").trim();
			this._mm_classes = (lines[1] || "").trim().split(/\s+/).filter(c => c.indexOf("mm-") === 0);
		} catch (e) { this._mm_style = ""; this._mm_classes = []; }
	},

	// Solid: the bar as the theme paints it
	_mm_solid: function () { return this._mm_classes.indexOf("mm-solid") >= 0; },

	_mm_apply: function (panel, on) {
		let a = panel.actor;
		(a.get_style_class_name() || "").split(" ").filter(c => c.indexOf("mm-") === 0).forEach(c => a.remove_style_class_name(c));
		a.set_style(on ? this._mm_style || null : null);
		// painted by the theme (Solid, or over a maximized window) the text keeps the size and weight chosen for it
		let text = !on && !this._mm_ended && this._filter.panels.indexOf(panel) >= 0;
		if(on || text)
			this._mm_classes.filter(c => on || /^mm-(w|cs|ts)\d+$/.test(c)).forEach(c => a.add_style_class_name(c));
		let bar = this._mm_isl && this._mm_isl.glass && this._mm_isl.bars.find(b => b.panel === panel);
		if(bar && bar.ink) a.add_style_class_name("mm-dark");
		this._mm_tray(panel, on);
	},

	// Tray icons that are plain black (Claude, some Electron apps) vanish on a dark bar: show their dark pixels as white.
	// Coloured icons are left alone. Only applies while the bar's text is light.
	_mm_light: function (panel, on) {
		let a = panel.actor;
		if(on)
			return !a.has_style_class_name("mm-dark");
		try {
			let c = a.get_theme_node().get_background_color();
			return c.alpha > 40 && (0.299 * c.red + 0.587 * c.green + 0.114 * c.blue) < 128;
		} catch (e) { return false; }
	},

	_mm_shader: "uniform sampler2D tex;\n" +
		"void main() {\n" +
		"  vec4 c = texture2D(tex, cogl_tex_coord_in[0].st);\n" +
		"  vec3 u = c.a > 0.001 ? c.rgb / c.a : vec3(0.0);\n" +
		"  float hi = max(u.r, max(u.g, u.b)); float lo = min(u.r, min(u.g, u.b));\n" +
		"  float k = (1.0 - smoothstep(0.30, 0.55, hi)) * (1.0 - smoothstep(0.10, 0.25, hi - lo));\n" +
		"  cogl_color_out = vec4(mix(c.rgb, vec3(c.a), k), c.a) * cogl_color_in;\n" +
		"}\n",

	_mm_tray: function (panel, on) {
		let want = this._mm_light(panel, on);
		let visit = (actor) => {
			let n = actor.constructor.name || "";
			let isIcon = n === "St_Icon" || n === "Cinnamon_TrayIcon" || (n === "Clutter_Actor" && actor.get_n_children() === 0 && actor.content);   // status icons that are drawn from a picture
			if(isIcon) {
				let name = actor.icon_name || "";
				let symbolic = name.indexOf("symbolic") >= 0 || (actor.gicon && actor.gicon.to_string && actor.gicon.to_string().indexOf("symbolic") >= 0);
				if(!symbolic) {
					let has = actor.get_effect("mm-tray") !== null;
					if(want && !has) {
						let fx = new imports.gi.Clutter.ShaderEffect({ shader_type: imports.gi.Clutter.ShaderType.FRAGMENT_SHADER });
						fx.set_shader_source(this._mm_shader);
						actor.add_effect_with_name("mm-tray", fx);
					} else if(!want && has) {
						actor.remove_effect_by_name("mm-tray");
					}
				}
				return;
			}
			if(actor.get_children) actor.get_children().forEach(visit);
		};
		try {
			let box = panel._rightBox;
			if(box) box.get_children().forEach(visit);
		} catch (e) { global.logError(e); }
	},

	// ---- MacMint: the "Islands" menu bar. Three black shapes hang from the top edge behind the menu, the window
	// title and the status icons; they follow their contents and glide to the new size.
	_mm_ink: function (a) {   // is anything of this actor really seen?
		if(!a.visible || a.opacity === 0 || a.width < 2) return false;
		let kids = a.get_children ? a.get_children() : [];
		if(a.get_text) return a.get_text() !== "";
		return kids.length === 0 || kids.some(k => this._mm_ink(k));
	},

	_mm_extent: function (box) {
		let lo = Infinity, hi = -Infinity, pending = null, count = 0, mid = 0;
		box.get_children().forEach(applet => {
			// a separator counts, and is seen, only when something follows it
			if(/separator/.test(applet.get_style_class_name() || "") || (applet._applet && applet._applet._uuid === "separator@cinnamon.org")) {
				pending = applet; return;
			}
			if(!this._mm_ink(applet)) return;
			let x = applet.get_transformed_position()[0], w = applet.get_transformed_size()[0];
			if(isNaN(x) || w < 2) return;
			if(pending) { this._mm_isl.seps.add(pending); pending.opacity = 255; pending = null; }
			lo = Math.min(lo, x); hi = Math.max(hi, x + w);
			count++; mid = x + w / 2;
		});
		if(pending) { this._mm_isl.seps.add(pending); pending.opacity = 0; }
		return hi > lo ? [lo, hi, count === 1 ? mid : null] : null;
	},

	// With Islands, menus hang free instead of sticking to the screen edge: the same gap as tiled windows from the
	// edge and from the bar, so that their corners run parallel to the bar's curve like the windows' do
	_mm_place_menus: function (on) {
		let proto = imports.ui.popupMenu.PopupMenu.prototype, ext = this;
		if(!on) {
			if(this._mm_place_orig) proto._calculatePosition = this._mm_place_orig;
			this._mm_place_orig = null;
			return;
		}
		if(this._mm_place_orig) return;
		let orig = this._mm_place_orig = proto._calculatePosition;
		proto._calculatePosition = function () {
			let [x, y] = orig.call(this);
			try {
				let s = ext._mm_isl;
				if(s && this._orientation === St.Side.TOP && !this.sideFlipped) {
					let m = Main.layoutManager.findMonitorForActor(this.sourceActor);
					let bar = s.bars.find(b => b.panel.monitorIndex === m.index);
					if(bar && y <= m.y + bar.panel.actor.get_height() + 1) {   // a menu hanging from the menu bar
						let w = this.actor.get_preferred_size()[2];
						y = m.y + bar.panel.actor.get_height() + s.gap;
						x = Math.round(Math.max(m.x + s.gap, Math.min(x, m.x + m.width - w - s.gap)));
					}
				}
			} catch (e) { global.logError(e); }
			return [x, y];
		};
	},

	_mm_islands_set: function (on) {
		if(on === !!this._mm_isl) return;
		if(!on) {
			let s = this._mm_isl; this._mm_isl = null;
			this._mm_place_menus(false);
			if(this._mm_iface) this._mm_popups_load();
			Mainloop.source_remove(s.poll);
			if(s.soon) Mainloop.source_remove(s.soon);
			s.ids.forEach(([o, id]) => o.disconnect(id));
			if(s.anim) Mainloop.source_remove(s.anim);
			s.seps.forEach(a => { try { a.opacity = 255; } catch (e) {} });
			s.bars.forEach(b => {
				if(b.soon) Mainloop.source_remove(b.soon);
				b.labels.forEach(([text, id]) => { try { text.disconnect(id); } catch (e) {} });
				try { b.panel._centerBox.remove_all_transitions(); b.panel._centerBox.opacity = 255; } catch (e) {}
			});
			s.bars.forEach(b => this._mm_glass_drop(b));
			s.bars.forEach(b => { try { b.panel.actor.disconnect(b.vis); b.panel.actor.disconnect(b.slide); } catch (e) {} b.area.destroy(); b.foot.destroy(); b.sides.forEach(a => a.destroy()); });
			return;
		}
		let s = this._mm_isl = { bars: [], anim: 0, seps: new Set(), tick: 0, flare: 11, gap: 4, glass: this._mm_glass_due(), frost: this._mm_classes.indexOf("mm-if") >= 0 };
		this._mm_place_menus(true);
		Main.getPanels().forEach(panel => {
			if(!panel || panel.panelPosition !== Panel.PanelLoc.top) return;
			let area = new St.DrawingArea({ reactive: false });
			panel.actor.get_parent().insert_child_below(area, panel.actor);
			let bar = { panel: panel, area: area, now: [null, null, null], want: [null, null, null], from: [], t0: [], labels: new Map(), low: [{ v: 1, from: 1, to: 1, t0: 0 }, { v: 1, from: 1, to: 1, t0: 0 }], full: { v: 0, from: 0, to: 0, t0: 0 },
			            edge: [0, 1, 2].map(() => ({ v: 1, from: 1, to: 1, t0: 0 })) };   // left, right, bottom screen edge free
			bar.sides = [0, 1].map(() => {   // the outline down the two sides of the screen
				let side = new St.Widget({ reactive: false, visible: false });
				panel.actor.get_parent().insert_child_below(side, panel.actor);
				return side;
			});
			bar.foot = new St.DrawingArea({ reactive: false });
			panel.actor.get_parent().insert_child_below(bar.foot, panel.actor);
			bar.foot.connect("repaint", () => this._mm_islands_foot(bar));
			bar.see = () => {   // out of the way of a full-screen window, as the bar is
				area.visible = bar.foot.visible = panel.actor.visible && !global.display.get_monitor_in_fullscreen(panel.monitorIndex);
				this._mm_glass_shape(bar);
				this._mm_islands_sides(bar);
			};
			if(s.glass) this._mm_glass_make(bar);
			bar.vis = panel.actor.connect("notify::visible", bar.see);
			bar.see();
			area.connect("repaint", () => this._mm_islands_paint(bar));
			bar.slide = panel.actor.connect("notify::y", () => this._mm_islands_place(bar));   // auto-hide: move with the bar
			s.bars.push(bar);
		});
		// react at once when windows come and go; the timer only catches what has no signal
		let soon = () => {
			if(!s.soon) s.soon = Mainloop.idle_add(() => { s.soon = 0; if(this._mm_isl === s) this._mm_islands_measure(); return false; });
		};
		s.ids = [[global.display, "notify::focus-window"], [global.window_manager, "minimize"], [global.window_manager, "unminimize"],
		         [global.window_manager, "size-change"], [global.window_manager, "destroy"], [global.window_manager, "switch-workspace"]]
			.map(([o, sig]) => [o, o.connect(sig, soon)]);
		s.ids.push([global.display, global.display.connect("in-fullscreen-changed", () => s.bars.forEach(bar => bar.see()))]);
		s.poll = Mainloop.timeout_add(120, () => { this._mm_islands_measure(); return true; });
		this._mm_islands_measure();
	},

	// ---- the Islands as Liquid Glass: each shape a pane of its own, floating in the bar as the Dashboard's island does.
	// Over a maximized window the panes give way to the one black bar.
	_mm_glass_due: function () {
		if(this._mm_classes.indexOf("mm-ig") < 0) {
			if(this._mm_rest) { this._mm_rest.end(); this._mm_rest = null; }
			return false;
		}
		if(!this._mm_rest)
			this._mm_rest = new Glass.Rest(another => {
				if(another && this._mm_isl && this._mm_isl.glass) {   // another look of the glass, a slider maybe: only that
					this._mm_isl.bars.forEach(bar => { bar.drawn = bar.shaded = null; this._mm_glass_shape(bar); });
					return;
				}
				if(!this._mm_isl || this._mm_rested) return;
				this._mm_rested = Mainloop.idle_add(() => { this._mm_rested = 0; if(this._mm_isl) this._mm_refresh(); return false; });
			});
		return !this._mm_rest.due;
	},

	_mm_glass_make: function (bar) {
		let s = this._mm_isl;
		try {
			bar.panes = [0, 1, 2].map(() => new Glass.Pane("mist"));
		} catch (e) {   // before Cinnamon 6.2: black ones
			s.glass = false; bar.panes = null;
			return;
		}
		let parent = bar.panel.actor.get_parent();
		bar.shade = new St.DrawingArea({ reactive: false });
		parent.insert_child_below(bar.shade, bar.area);
		bar.panes.forEach(pane => parent.insert_child_below(pane.actor, bar.area));
		bar.shade.connect("repaint", () => this._mm_glass_shade(bar));
		this._mm_glass_fill(bar);
	},

	// the logo of the menu, alone in its capsule: small enough for the glass to be seen round about it
	_mm_glass_logo: function (bar) {
		let applet = bar.panes && bar.panel._leftBox.get_children().find(a => this._mm_ink(a));
		let logo = applet && bar.lone && applet.get_children().find(a => a.visible && a.width > 1);
		if(bar.logo && bar.logo !== logo) { try { bar.logo.set_scale(1, 1); } catch (e) {} }
		bar.logo = logo || null;
		if(!logo) return;
		let icon = logo;
		while(icon.get_first_child && icon.get_n_children() === 1 && !(icon instanceof St.Icon)) icon = icon.get_first_child();
		let u = global.ui_scale || 1, k = Math.min(1, 21 * u / Math.max(1, Math.min(icon.width, icon.height)));
		if(Math.abs(logo.scale_x - k) < 0.005) return;
		let picture = icon.get_first_child && icon.get_first_child() || icon, filter = imports.gi.Clutter.ScalingFilter;
		try { picture.set_content_scaling_filters(filter.TRILINEAR, filter.LINEAR); } catch (e) {}
		logo.set_pivot_point(0.5, 0.5);
		logo.set_scale(k, k);
	},

	_mm_glass_drop: function (bar) {
		bar.lone = false; this._mm_glass_logo(bar);
		if(bar.panes) bar.panes.forEach(pane => pane.destroy());
		if(bar.shade) bar.shade.destroy();
		bar.panes = bar.shade = null;
	},

	// what is behind them: the wallpaper and the desktop's icons. A window that comes this far makes the bar black
	_mm_glass_fill: function (bar) {
		if(!bar.panes) return;
		let desk = a => a.meta_window && a.meta_window.get_window_type() === imports.gi.Meta.WindowType.DESKTOP;
		let now = (global.get_background_actors ? global.get_background_actors() : [global.background_actor])
			.concat(global.get_window_actors().filter(desk)).filter(a => a);
		if(bar.behind && bar.behind.length === now.length && now.every((a, i) => a === bar.behind[i])) return;
		bar.behind = now;
		bar.panes.forEach(pane => pane.fill(now));
	},

	// dark letters or light ones: what the wallpaper is like in the middle, where the Dashboard's island looks too
	_mm_glass_light: function () {
		let s = this._mm_isl, scale = global.ui_scale || 1, screens = Main.layoutManager.monitors;
		let m = s && s.bars.map(bar => screens[bar.panel.monitorIndex]).find(m => m) || Main.layoutManager.primaryMonitor;
		if(!s || !s.glass || !m) return;
		let light = s.frost ? 0 : Glass.brightness(m.x + m.width / 2 - 200, m.y, 400, 120 * scale);      // Frosted is dark
		s.dark = light === null ? this._mm_json(GLib.get_user_config_dir() + "/macmint/config.json").mode !== "light" : light < 0.45;
		s.bars.forEach(bar => { bar.ink = !s.dark && !bar.full.to; bar.drawn = bar.shaded = null; this._mm_glass_shape(bar); });
	},

	// each pane: [x, y, w, h] in the bar, or null
	_mm_glass_places: function (bar) {
		let u = global.ui_scale || 1, h = bar.panel.actor.get_height(), W = bar.panel.actor.width;
		let high = Math.round(Math.max(24 * u, Math.min(34 * u, h - 8 * u))), y = Math.round((h - high) / 2), side = Math.max(4 * u, y);
		return bar.now.map((n, i) => {
			if(!n) return null;
			let l = Math.round(i ? n[0] : Math.max(side, n[0])), r = Math.round(i < 2 ? n[1] : Math.min(W - side, n[1]));
			return r - l < high * 0.6 ? null : [l, y, r - l, high];
		});
	},

	_mm_glass_shape: function (bar) {
		let s = this._mm_isl;
		if(!s || !bar.panes) return;
		let a = bar.panel.actor, u = global.ui_scale || 1, seen = 1 - bar.full.v, places = this._mm_glass_places(bar);
		// looked at all the time, drawn only when something is another
		let now = JSON.stringify([a.x, a.y, a.width, a.get_height(), places, bar.full.v, bar.area.visible, s.dark]);
		if(now === bar.drawn) return;
		bar.drawn = now;
		bar.area.opacity = bar.foot.opacity = Math.round(255 * bar.full.v);
		bar.panes.forEach((pane, i) => {
			let p = places[i];
			pane.actor.visible = !!p && seen > 0.01 && bar.area.visible;
			if(!pane.actor.visible) return;
			pane.actor.opacity = Math.round(255 * seen);
			pane.actor.set_position(a.x + p[0], a.y + p[1]);
			pane.place(a.x + p[0], a.y + p[1]);
			pane.shape({ w: p[2], h: p[3], corner: Math.min(p[2], p[3]) / 2, power: 2.2, unit: u, dark: s.dark !== false, gleam: 1, small: 1, mist: s.frost ? { frost: true } : null });
		});
		bar.shade.visible = seen > 0.01 && bar.area.visible;
		bar.shade.opacity = Math.round(255 * seen);
		bar.shade.set_position(a.x, a.y);
		if(bar.shade.width !== a.width || bar.shade.height !== a.get_height() + 12 * u) bar.shade.set_size(a.width, a.get_height() + 12 * u);
		let shape = JSON.stringify(places);
		if(shape !== bar.shaded) { bar.shaded = shape; bar.shade.queue_repaint(); }
	},

	// their shadow, outside of them only: the glass would show it
	_mm_glass_shade: function (bar) {
		let cr = bar.shade.get_context(), [w, h] = bar.shade.get_surface_size(), u = global.ui_scale || 1;
		let strong = Glass.mistOf(null).shadow / 30, reach = Math.round(9 * u);
		let path = ([x, y, pw, ph], down) => {
			let r = Math.min(pw, ph) / 2;
			cr.newSubPath();
			cr.arc(x + pw - r, y + down + r, r, -Math.PI / 2, Math.PI / 2);
			cr.arc(x + r, y + down + r, r, Math.PI / 2, 1.5 * Math.PI);
			cr.closePath();
		};
		this._mm_glass_places(bar).forEach(p => {
			if(!p) return;
			cr.save();
			cr.setFillRule(1);
			cr.rectangle(0, 0, w, h);
			path(p, 0);
			cr.clip();
			for(let i = reach; i > 0; i -= 2) {
				path(p, reach * 0.2);
				cr.setLineWidth(2 * i);
				cr.setSourceRGBA(0, 0, 0, 0.030 * (1 - i / (reach + 1)) * strong);
				cr.stroke();
			}
			cr.restore();
		});
		cr.$dispose();
	},

	// does a window reach the bar (maximized, or tiled against it)? Then the islands join into one black bar.
	_mm_touched: function (panel) {
		// measured from where the bar stands when shown: while it is hidden or sliding in, its own position says nothing yet
		let bottom = Main.layoutManager.monitors[panel.monitorIndex].y + panel.actor.get_height(), ws = global.workspace_manager.get_active_workspace();
		return ws.list_windows().some(w => {
			let type = w.get_window_type();
			if(w.minimized || !w.showing_on_its_workspace() || (type !== 0 && type !== 3 && type !== 4) || w.get_monitor() !== panel.monitorIndex) return false;   // normal and dialogs
			return w.get_frame_rect().y <= bottom + 1;
		});
	},

	// Where a shape meets a screen edge it flows down beside the window below. That curve runs parallel to the
	// window's own corner: same centre, larger by the tiling gap.
	_mm_flare: function () {
		let dir = GLib.get_user_config_dir();
		let rc = this._mm_json(dir + "/cinnamon/spices/RoundedCorners@klangman/RoundedCorners@klangman.json");
		let tg = this._mm_json(dir + "/macmint/tilegap.json");
		let on = (imports.gi.Gio.Settings.new("org.cinnamon").get_strv("enabled-extensions")).indexOf("RoundedCorners@klangman") >= 0;
		let r = on && rc["corner-radius"] ? rc["corner-radius"].value : 0;
		if(rc["corner-squircle"] && rc["corner-squircle"].value) r *= 1.5;   // as the window corners are drawn
		let gap = tg.enabled && tg.edges !== false ? tg.gap : 4;
		if(this._mm_isl) this._mm_isl.gap = gap;
		return Math.max(11, Math.round(r + gap));
	},

	// is a window full screen, or (with nothing maximized) lying right in this bottom corner (side 0 left, 1 right)?
	_mm_corner_taken: function (panel, side) {
		let m = Main.layoutManager.monitors[panel.monitorIndex], ws = global.workspace_manager.get_active_workspace();
		let here = ws.list_windows().filter(w => {
			let type = w.get_window_type();
			return !w.minimized && w.showing_on_its_workspace() && (type === 0 || type === 3 || type === 4) && w.get_monitor() === panel.monitorIndex;
		});
		if(here.some(w => w.is_fullscreen())) return true;
		if(here.some(w => w.get_maximized() === 3)) return false;   // the screen stays rounded around a maximized window
		return here.some(w => {
			let r = w.get_frame_rect();
			return r.y + r.height >= m.y + m.height - 1 && (side ? r.x + r.width >= m.x + m.width - 1 : r.x <= m.x + 1);
		});
	},

	// does a window lie over this screen edge (0 left, 1 right, 2 bottom), where the outline would cross it?
	_mm_edge_taken: function (panel, k) {
		let m = Main.layoutManager.monitors[panel.monitorIndex], ws = global.workspace_manager.get_active_workspace();
		let lw = this._mm_isl.line ? this._mm_isl.line.w : 2;
		return ws.list_windows().some(w => {
			let type = w.get_window_type();
			if(w.minimized || !w.showing_on_its_workspace() || (type !== 0 && type !== 3 && type !== 4) || w.get_monitor() !== panel.monitorIndex) return false;
			if(w.get_maximized() === 3) return true;
			let r = w.get_frame_rect();
			return k === 0 ? r.x < m.x + lw : k === 1 ? r.x + r.width > m.x + m.width - lw : r.y + r.height > m.y + m.height - lw;
		});
	},

	// the two vertical runs of the outline, from where the bar's flow ends to where the bottom corner begins
	_mm_islands_sides: function (bar) {
		let s = this._mm_isl;
		if(!s) return;
		let line = s.line, m = Main.layoutManager.monitors[bar.panel.monitorIndex], a = bar.panel.actor;
		bar.sides.forEach((side, k) => {
			let alpha = line ? line.a * bar.edge[k].v * (1 - bar.full.v) : 0;
			let y0 = Math.round(a.y + a.get_height() + s.flare * (1 - bar.full.v)), y1 = Math.round(m.y + m.height - s.flare * bar.low[k].v);
			side.visible = a.visible && alpha > 0.01 && y1 > y0;
			if(!side.visible) return;
			side.set_position(k ? m.x + m.width - line.w : m.x, y0);
			side.set_size(line.w, y1 - y0);
			side.set_style("background-color: rgba(" + line.css + "," + alpha.toFixed(3) + ");");
		});
	},

	// The shapes sit on the bar. While an auto-hiding bar slides away they go a little further, so that the
	// curves hanging below it leave the screen too.
	_mm_islands_place: function (bar) {
		let s = this._mm_isl;
		if(!s) return;
		let a = bar.panel.actor, m = Main.layoutManager.monitors[bar.panel.monitorIndex];
		let gone = a.get_height() ? Math.max(0, Math.min(1, (m.y - a.y) / a.get_height())) : 0;
		bar.area.set_position(a.x, Math.round(a.y - gone * (s.flare + 2)));
		this._mm_glass_shape(bar);
	},

	// The height of a bar is asked with get_height(): since Cinnamon 6.8 its `height` is an old name that writes a warning each time.
	_mm_islands_measure: function () {
		let s = this._mm_isl;
		if(!s) return;
		let moved = false;
		if(!(s.tick++ % 16)) {   // the radius or the gap may have been changed: look again every two seconds
			this._mm_islands_line();
			let flare = this._mm_flare();
			if(flare !== s.flare) {
				s.flare = flare; s.bars.forEach(b => { b.area.queue_repaint(); b.foot.queue_repaint(); });
				if(this._mm_iface) this._mm_popups_load();   // menus follow the same curve
			}
		}
		s.bars.forEach(bar => {
			this._mm_title_watch(bar);
			let a = bar.panel.actor, x = a.x, w = a.width, h = a.get_height(), pad = 13;
			let full = this._mm_touched(bar.panel) ? 1 : 0;
			if(bar.panel._hidden && bar.full.v !== full) {   // out of sight: comes back already in its shape
				bar.full = { v: full, from: full, to: full, t0: 0 };
				bar.area.queue_repaint();
			}
			if(full !== bar.full.to) { bar.full = { v: bar.full.v, from: bar.full.v, to: full, t0: GLib.get_monotonic_time() }; moved = true; }
			if(s.glass) {
				this._mm_glass_fill(bar);
				let ink = s.dark === false && !full;   // light letters on the black bar
				if(ink !== !!bar.ink) { bar.ink = ink; this._mm_apply(bar.panel, !!this._panel_status[bar.panel.panelId-1]); }
			}
			bar.low.forEach((u, side) => {
				let want = this._mm_corner_taken(bar.panel, side) ? 0 : 1;
				if(want !== u.to) { u.from = u.v; u.to = want; u.t0 = GLib.get_monotonic_time(); moved = true; }
			});
			bar.edge.forEach((u, k) => {
				let want = this._mm_edge_taken(bar.panel, k) ? 0 : 1;
				if(want !== u.to) { u.from = u.v; u.to = want; u.t0 = GLib.get_monotonic_time(); moved = true; }
			});
			let m = Main.layoutManager.monitors[bar.panel.monitorIndex];
			if(bar.foot.width !== m.width || bar.foot.height !== s.flare) bar.foot.set_size(m.width, s.flare);
			bar.foot.set_position(m.x, m.y + m.height - s.flare);
			if(bar.area.width !== w || bar.area.height !== h + s.flare + 2) bar.area.set_size(w, h + s.flare + 2);
			this._mm_islands_place(bar);
			this._mm_islands_sides(bar);
			[bar.panel._leftBox, bar.panel._centerBox, bar.panel._rightBox].forEach((box, i) => {
				let e = this._mm_extent(box);
				let t = e && [e[0] - x - pad, e[1] - x + pad];
				// left: the round corner is drawn around the menu button itself (same centre, half the bar in radius)
				if(t && i === 0) t = [0, e[2] !== null ? e[2] - x + h / 2 : e[1] - x + 8];
				if(t && i === 2) t[1] = w;
				if(t && s.glass && i === 0) {   // round about a menu button that is alone
					let half = Math.max(24, Math.min(34, h / (global.ui_scale || 1) - 8)) * (global.ui_scale || 1) / 2 ;
					bar.lone = e[2] !== null; this._mm_glass_logo(bar);
					t = e[2] !== null ? [e[2] - x - half, e[2] - x + half] : [e[0] - x - 8, e[1] - x + 10];
				}
				if(t && s.glass && i === 2) t[1] = e[1] - x + pad;
				if(!t && i === 1) {   // no title: keep its place see-through, so the next one waits for its island
					box.remove_all_transitions(); box.opacity = 0; bar.hidden = true;
				}
				if(JSON.stringify(t) !== JSON.stringify(bar.want[i])) {
					bar.want[i] = t; moved = true; bar.t0[i] = GLib.get_monotonic_time();
					bar.from[i] = bar.now[i] ? bar.now[i].slice() : null;
					if(!bar.now[i] && t) bar.from[i] = (bar.now[i] = i === 1 || s.glass ? [(t[0] + t[1]) / 2, (t[0] + t[1]) / 2] : i ? [w, w] : [0, 0]).slice();
				}
			});
		});
		if(moved && !s.anim)
			s.anim = Mainloop.timeout_add(16, () => {
				let busy = false, now = GLib.get_monotonic_time();
				s.bars.forEach(bar => {
					for(let i = 0; i < 3; i++) {
						let n = bar.now[i], t = bar.want[i];
						if(!n) continue;
						if(!t) { bar.now[i] = null; continue; }
						let f = Math.min(1, (now - bar.t0[i]) / 240000), e = 1 - Math.pow(1 - f, 3);   // ease out
						for(let k = 0; k < 2; k++)
							n[k] = bar.from[i][k] + (t[k] - bar.from[i][k]) * e;
						if(f < 1) busy = true;
						if(i === 1 && f >= 1) this._mm_title_show(bar);
					}
					[bar.full, bar.low[0], bar.low[1], ...bar.edge].forEach(u => {
						if(u.v === u.to) return;
						let f = Math.min(1, (now - u.t0) / 200000);
						u.v = u.from + (u.to - u.from) * (1 - Math.pow(1 - f, 3));
						if(f < 1) busy = true; else u.v = u.to;
					});
					this._mm_islands_sides(bar);
					this._mm_glass_shape(bar);
					bar.foot.queue_repaint();
					bar.area.queue_repaint();
				});
				if(!busy) s.anim = 0;
				return busy;
			});
		s.bars.forEach(bar => {   // nothing to grow: show the title again at once
			if(!s.anim) this._mm_title_show(bar);
		});
	},

	// The title waits for its island: hidden when a text of another width arrives, faded in once the shape is there.
	_mm_title_watch: function (bar) {
		let box = bar.panel._centerBox;
		let visit = a => {
			if(a.get_clutter_text && !bar.labels.has(a)) {
				let text = a.get_clutter_text();
				bar.labels.set(a, [text, text.connect("text-changed", () => {
					let width = a.get_preferred_width(-1)[1];
					if(Math.abs(width - (bar.textw || 0)) < 8) return;   // same size (a counter, a percentage): no blink
					bar.textw = width;
					box.remove_all_transitions();
					box.opacity = 0; bar.hidden = true;
					if(bar.soon) Mainloop.source_remove(bar.soon);
					bar.soon = Mainloop.timeout_add(30, () => { bar.soon = 0; this._mm_islands_measure(); return false; });
				})]);
				a.connect("destroy", () => bar.labels.delete(a));
			}
			if(a.get_children) a.get_children().forEach(visit);
		};
		visit(box);
	},

	_mm_title_show: function (bar) {
		if(!bar.hidden || bar.soon || !bar.want[1]) return;
		bar.hidden = false;
		bar.panel._centerBox.ease({ opacity: 255, duration: 150, mode: imports.gi.Clutter.AnimationMode.EASE_OUT_QUAD });
	},

	_mm_islands_foot: function (bar) {
		let line = this._mm_isl && this._mm_isl.line;
		let cr = bar.foot.get_context(), W = bar.foot.width, H = bar.foot.height;
		// around a maximized window the corner is the window's own (no tiling gap)
		let inset = this._mm_isl ? this._mm_isl.gap * (this._mm_isl.glass ? 1 : bar.full.v) : 0;
		bar.low.forEach((u, side) => {
			let E = (H - inset) * u.v;
			if(E < 1) return;
			let h2 = line ? line.w / 2 : 0;   // the stroke stays wholly on the screen
			// the screen corner minus the same squircle quarter as at the top
			let x = t => side ? W - E + E * t : E - E * t;
			let curve = open => {
				for(let i = 0; i <= 24; i++) {
					let a = Math.PI / 2 * i / 24;
					let px = x(Math.pow(Math.sin(a), 2 / 3)), py = H - E + E * Math.pow(Math.cos(a), 2 / 3);
					if(open) { px = Math.min(Math.max(px, h2), W - h2); py = Math.min(py, H - h2); }
					cr.lineTo(px, py);
				}
			};
			cr.moveTo(side ? W : 0, H);
			curve();
			cr.closePath();
			cr.setSourceRGBA(0, 0, 0, 1);
			cr.fill();
			if(line) {
				cr.newPath();
				curve(true);
				cr.setLineWidth(line.w);
				cr.setSourceRGBA(line.rgb[0], line.rgb[1], line.rgb[2], line.a * (1 - bar.full.v));
				cr.stroke();
			}
		});
		if(line && bar.edge[2].v > 0.01) {   // along the bottom, from corner to corner
			cr.newPath();
			cr.moveTo(H * bar.low[0].v, H - line.w / 2);
			cr.lineTo(W - H * bar.low[1].v, H - line.w / 2);
			cr.setLineWidth(line.w);
			cr.setSourceRGBA(line.rgb[0], line.rgb[1], line.rgb[2], line.a * bar.edge[2].v);
			cr.stroke();
		}
		cr.$dispose();
	},

	_mm_islands_paint: function (bar) {
		let cr = bar.area.get_context(), h = bar.panel.actor.get_height(), W = bar.panel.actor.width;
		// over a maximized window the flow stays, by the window's own radius: the screen keeps its rounded corners
		// (with glass there is only that black bar: it comes and goes as a whole)
		let glass = !!this._mm_isl && this._mm_isl.glass, black = glass ? 1 : bar.full.v;
		let E = this._mm_isl ? this._mm_isl.flare - this._mm_isl.gap * black : 11;
		const F = 11, R = h - F;   // squircle bottom corners running straight into the flare where a shape meets a screen edge where a shape meets a screen edge
		// a quarter of a superellipse (n = 3, the squircle of the windows and the dock), from angle a0 to a1
		let line = this._mm_isl && this._mm_isl.line, clamp = false;
		let arc = (cx, cy, r, a0, a1, maxX) => {
			for(let i = 0; i <= 16; i++) {
				let t = a0 + (a1 - a0) * i / 16, c = Math.cos(t), s = Math.sin(t);
				let x = cx + r * Math.sign(c) * Math.pow(Math.abs(c), 2 / 3);
				if(maxX !== undefined && x > maxX) continue;
				let y = cy + r * Math.sign(s) * Math.pow(Math.abs(s), 2 / 3);
				// an outline running into a screen edge stays wholly on the screen
				if(clamp) cr.lineTo(Math.min(Math.max(x, line.w / 2), W - line.w / 2), Math.max(y, line.w / 2));
				else cr.lineTo(x, y);
			}
		};
		const P = Math.PI;
		// "open" leaves out the runs along the screen edges, so that only the inner contour gets the outline
		let path = (i, l, r, open) => {
			if(i === 0) {           // left: flush with the left edge, flaring down along it; round like the menu button
				let C = h / 2;
				if(!open) { cr.moveTo(0, 0); cr.lineTo(r + F, 0); }
				arc(r + F, F, F, 1.5 * P, P);
				cr.arc(r - C, h - C, C, 0, 0.5 * P);
				if(E <= r - C) cr.lineTo(E, h);   // else the flow starts right under the round corner: no doubling back
				arc(E, h + E, E, 1.5 * P, P, E <= r - C ? undefined : r - C);
			} else if(i === 2) {    // right: the mirror image
				if(!open) { cr.moveTo(W, 0); cr.lineTo(l - F, 0); }
				arc(l - F, F, F, 1.5 * P, 2 * P);
				arc(l + R, h - R, R, P, 0.5 * P);
				cr.lineTo(W - E, h);
				arc(W - E, h + E, E, 1.5 * P, 2 * P);
			} else {                // middle: a notch
				if(!open) { cr.moveTo(l - F, 0); cr.lineTo(r + F, 0); }
				arc(r + F, F, F, 1.5 * P, P);
				arc(r - R, h - R, R, 0, 0.5 * P);
				arc(l + R, h - R, R, 0.5 * P, P);
				arc(l - F, F, F, 2 * P, 1.5 * P);
			}
			if(!open) cr.closePath();
		};
		if(black > 0) {
			cr.rectangle(0, 0, W, h);
			cr.setSourceRGBA(0, 0, 0, black);
			cr.fill();
		}
		if(glass) {
			path(0, 0, W / 3); cr.fill();
			path(2, W * 2 / 3, W); cr.fill();
			cr.$dispose();
			return;
		}
		let shown = [];
		bar.now.forEach((n, i) => {
			if(!n || n[1] - n[0] < (i === 1 ? 2 * R : i === 0 ? h / 2 + F : R + F)) return;
			shown.push([i ? n[0] - F : 0, i < 2 ? n[1] + F : W]);
			path(i, n[0], n[1]);
			cr.setSourceRGBA(0, 0, 0, 1);
			cr.fill();
			if(line && bar.full.v < 1) {   // fades away as the bar turns solid over a maximized window
				cr.newPath();
				clamp = true; path(i, n[0], n[1], true); clamp = false;
				cr.setLineWidth(line.w);
				cr.setSourceRGBA(line.rgb[0], line.rgb[1], line.rgb[2], line.a * (1 - bar.full.v));
				cr.stroke();
			}
		});
		if(line && bar.full.v < 1) {   // along the top of the screen, between the islands
			let from = 0;
			shown.concat([[W, W]]).forEach(seg => {
				if(seg[0] > from) {
					cr.newPath();
					cr.moveTo(from, line.w / 2); cr.lineTo(seg[0], line.w / 2);
					cr.setLineWidth(line.w);
					cr.setSourceRGBA(line.rgb[0], line.rgb[1], line.rgb[2], line.a * (1 - bar.full.v));
					cr.stroke();
				}
				from = Math.max(from, seg[1]);
			});
		}
		cr.$dispose();
	},

	_mm_refresh: function () {
		this._mm_read();
		if(this._mm_isl) this._mm_isl.frost = this._mm_classes.indexOf("mm-if") >= 0;
		let islands = this._mm_classes.indexOf("mm-islands") >= 0;
		if(islands && this._mm_isl && this._mm_glass_due() !== this._mm_isl.glass) this._mm_islands_set(false);   // black or glass: made anew
		if(islands !== !!this._mm_isl) {
			this._mm_islands_set(islands);
			// islands stay up with maximized windows too; back to Standard, let the usual rule decide again
			Main.getPanels().forEach(panel => { if(panel) this.make_transparent(panel, islands); });
			if(!islands) this.on_state_change(-1);
		}
		if(this._mm_isl) this._mm_islands_line();
		if(this._mm_isl) this._mm_glass_light();
		let solid = this._mm_solid();
		if(solid !== !!this._mm_was_solid) {
			this._mm_was_solid = solid;
			this.on_state_change(-1);
		}
		Main.getPanels().forEach(panel => {
			if(panel) this._mm_apply(panel, !!this._panel_status[panel.panelId-1]);
		});
	},

	// the optional outline of the islands, in the accent colour of the current theme (null when switched off)
	_mm_islands_line: function () {
		let s = this._mm_isl, line = null;
		if(this._mm_classes.indexOf("mm-ib") >= 0 && !s.glass) {   // glass has a rim of its own
			let theme = imports.gi.Gio.Settings.new("org.cinnamon.desktop.interface").get_string("gtk-theme");
			let m = theme.match(/-([0-9a-fA-F]{6})$/), hex = m ? m[1] : "0860f2";
			let num = (re, d) => { let n = this._mm_classes.map(c => c.match(re)).find(x => x); return n ? Number(n[1]) : d; };
			let rgb = [0, 2, 4].map(i => parseInt(hex.substr(i, 2), 16));
			line = { rgb: rgb.map(v => v / 255), css: rgb.join(","), a: num(/^mm-ibo(\d+)$/, 100) / 100, w: num(/^mm-ibw(\d+)$/, 2) };
		}
		if(JSON.stringify(line) === JSON.stringify(s.line)) return;
		s.line = line;
		s.bars.forEach(b => { b.area.queue_repaint(); b.foot.queue_repaint(); this._mm_islands_sides(b); });
	},

	// icons appear and disappear while you work: look again every few seconds
	_mm_rescan: function () {
		this._mm_scan = imports.mainloop.timeout_add_seconds(3, () => {
			Main.getPanels().forEach(panel => { if(panel) this._mm_tray(panel, !!this._panel_status[panel.panelId-1]); });
			return true;
		});
	},

	_mm_watch: function () {
		try {
			// a second stylesheet with MacMint's text rules, loaded by path so Cinnamon always parses the current copy
			this._mm_sheet = this.meta.path + "/macmint-panel.css";
			let theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
			try { theme.unload_stylesheet(this._mm_sheet); } catch (e) {}
			theme.load_stylesheet(this._mm_sheet);
			let dir = GLib.get_user_config_dir() + "/macmint";
			GLib.mkdir_with_parents(dir, 0o755);
			this._mm_file = Gio.File.new_for_path(dir + "/panelbg.style");
			this._mm_mon = this._mm_file.monitor_file(Gio.FileMonitorFlags.NONE, null);
			this._mm_mon.connect("changed", () => this._mm_refresh());
			this._mm_read();
			GLib.file_set_contents(dir + "/ext-ready", "2\n");   // tells MacMint Settings this copy can paint the bar live
		} catch (e) { global.logError(e); }
	},

	// Auto picks dark or light text from the wallpaper: look again whenever the wallpaper changes
	_mm_wallpaper: function () {
		try {
			this._mm_bg = new Gio.Settings({ schema_id: "org.cinnamon.desktop.background" });
			this._mm_bgid = this._mm_bg.connect("changed", () => this._mm_bg_changed());     // Cinnamon 6.8 changes picture-uri-list
			this._mm_bg_changed();
		} catch (e) { global.logError(e); }
	},

	_mm_bg_changed: function () {
		if(!this._mm_bgs) this._mm_bgs = imports.mainloop.timeout_add(60, () => {   // the glass, at once: dark letters or light ones
			this._mm_bgs = 0;
			if(this._mm_isl && this._mm_isl.glass) this._mm_refresh();
			return false;
		});
		if(this._mm_bgt) imports.mainloop.source_remove(this._mm_bgt);
		this._mm_bgt = imports.mainloop.timeout_add(1200, () => {
			this._mm_bgt = 0;
			try { Util.spawn(["macmint-panelbg", "refresh"]); } catch (e) {}
			return false;
		});
	},

	// ---- MacMint: menus and notification cards. The look comes from ~/.config/macmint/popups.json (MacMint Settings)
	_mm_json: function (path) {
		try {
			let [ok, bytes] = GLib.file_get_contents(path);
			return JSON.parse(imports.byteArray.toString(bytes));
		} catch (e) { return {}; }
	},

	_mm_look: function () {
		let o = Object.assign({ style: "frosted", glass_dark: true, tint: -1, radius: 12, border: true, border_opacity: 20, size: "compact" },
		                      this._mm_json(GLib.get_user_config_dir() + "/macmint/popups.json"));
		let scheme = this._mm_portal ? this._mm_portal.get_string("color-scheme") : "";
		o.dark = scheme === "prefer-dark" || /dark|black|matte/i.test(this._mm_iface.get_string("gtk-theme"));
		if(o.dark && o.glass_dark && o.style !== "mist") o.style = "glass";
		if(o.style === "mist" || o.style === "frosted") {      // drawn by glass.js, and resting when that rests
			if(!this._mm_prest)
				this._mm_prest = new Glass.Rest(another => {
					if(another || this._mm_popt) return;
					this._mm_popt = Mainloop.timeout_add(100, () => { this._mm_popt = 0; this._mm_popups_load(); return false; });
				});
			if(this._mm_prest.due && o.style === "mist") o.style = "matte";
			o.under = !this._mm_prest.due;
		}
		let a = this._mm_json(GLib.get_user_config_dir() + "/macmint/config.json").accent;
		o.accent = /^#[0-9a-fA-F]{6}$/.test(a) ? a : "#0a84ff";
		//             Blur Cinnamon effect, tint % (light, dark), saturation
		let kinds = { glass: [10, 65, 35, 140], frosted: [4, 80, 55, 110], matte: [4, 100, 100, 100], clear: [3, 65, 40, 100], mist: [0, 96, 96, 100] };
		let k = kinds[o.style] || kinds.frosted;
		o.blur = k[0]; o.sat = k[3];
		// with Islands a menu takes the windows' corner, to lie parallel to the bar's curve
		o.menuR = this._mm_isl ? Math.max(o.radius + 2, Math.round((this._mm_isl.flare - this._mm_isl.gap) / 1.5)) : o.radius + 2;
		o.opacity = o.tint >= 0 && o.style !== "matte" ? o.tint : k[o.dark ? 2 : 1];
		return o;
	},

	// Squircle corners (the same superellipse as the dock, GlassDeck and Glimmer). Cinnamon's CSS only has plain
	// arcs, so each shape is a small SVG stretched as a 9-slice border-image.
	_mm_squircle: function (fill, stroke, r) {
		let s = Math.max(2, Math.round(r * 1.5)), size = 2 * s + 8, pts = [];
		let lo = 0.5, hi = size - 0.5;
		[[hi - s, lo + s, 1, -1, true], [hi - s, hi - s, 1, 1, false], [lo + s, hi - s, -1, 1, true], [lo + s, lo + s, -1, -1, false]]
			.forEach(([cx, cy, sx, sy, fromTop]) => {
				for(let i = 0; i <= 16; i++) {
					let t = (Math.PI / 2) * (fromTop ? 1 - i / 16 : i / 16);
					pts.push((cx + sx * s * Math.pow(Math.cos(t), 2 / 3)).toFixed(2) + " " + (cy + sy * s * Math.pow(Math.sin(t), 2 / 3)).toFixed(2));
				}
			});
		let paint = (name, c) => {
			if(!c) return `${name}="none"`;
			let m = /rgba?\(([^)]*)\)/.exec(c);
			if(!m) return `${name}="${c}"`;
			let v = m[1].split(",");
			return `${name}="rgb(${v[0]},${v[1]},${v[2]})" ${name}-opacity="${v.length > 3 ? v[3].trim() : 1}"`;
		};
		let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><path d="M${pts.join(" L")} Z" ${paint("fill", fill)} ${paint("stroke", stroke)} stroke-width="1"/></svg>`;
		let path = GLib.get_user_config_dir() + "/macmint/shape-" + GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, svg, -1).slice(0, 12) + ".svg";
		if(!GLib.file_test(path, GLib.FileTest.EXISTS))
			GLib.file_set_contents(path, svg);
		return `background-color: transparent; border: 0px solid transparent; border-image: url("${path}") ${s + 2}`;
	},

	_mm_popup_css: function (o) {
		let dark = o.dark, a = o.opacity / 100;
		let fg = dark ? "#f2f2f4" : "#1d1d1f", dim = dark ? "rgba(242,242,244,0.55)" : "rgba(29,29,31,0.55)";
		let ink = dark ? "255,255,255" : "0,0,0";
		let bg = { glass: dark ? `rgba(30,30,34,${a})` : `rgba(250,250,252,${a})`,
		           matte: dark ? "rgb(40,40,44)" : "rgb(236,236,238)" }[o.style]
		         || (dark ? `rgba(40,40,44,${a})` : `rgba(246,246,248,${a})`);
		let card = { glass: dark ? "rgba(255,255,255,0.09)" : "rgba(255,255,255,0.45)",
		             frosted: dark ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.85)",
		             matte: dark ? "#3a3a3f" : "#ffffff",
		             mist: dark ? "rgba(255,255,255,0.11)" : "rgba(255,255,255,0.42)",
		             clear: dark ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.60)" }[o.style] || "#ffffff";
		// glass has a bright rim, the others a hairline
		let rim = o.style === "glass" || o.style === "mist" ? `rgba(255,255,255,${Math.min(1, o.border_opacity / (dark ? 70 : 24))})` : `rgba(${ink},${o.border_opacity / 100})`;
		// on light glass a white rim alone disappears: menus keep a soft dark edge there
		let edge = o.border && !dark ? `1px solid rgba(0,0,0,${o.border_opacity / 100})` : null;
		let line = o.border ? `1px solid ${rim}` : "0px solid transparent";
		let r = o.radius, small = o.size !== "normal";
		let z = small ? { item: "4px 10px", pad: "4px", card: "8px 11px", width: "28em", font: "8.5pt", rows: "2px", gap: "2px 7px" }
		              : { item: "6px 12px", pad: "6px", card: "12px 14px", width: "34em", font: "9pt", rows: "6px", gap: "4px 8px" };
		let color = l => l && o.border ? l.replace(/^\S+ \S+ /, "") : null;
		let q = (fill, stroke, radius) => this._mm_squircle(fill, stroke, radius);
		let ir = Math.min(r, 7);
		// standing on a pane of glass.js (popupglass.js): that is the background, with its own rim and shadow
		let under = !o.under ? "" : `
.mm-under #notification#notification { ${q("rgba(0,0,0,0)", null, r)}; box-shadow: none; }
` + (o.style !== "mist" ? "" : `
.menu.mm-under, .menu.mm-under.menu-top, .menu.mm-under.menu-bottom, .menu.mm-under.menu-left, .menu.mm-under.menu-right {
	${q("rgba(0,0,0,0)", null, o.menuR)}; box-shadow: none; }
.mm-under .popup-menu-content #notification#notification { ${q(card, null, r)}; box-shadow: none; }
.mm-under .appmenu-sidebar { background-color: rgba(${ink},0.07); border-color: rgba(${ink},0.10); }`);
		return `
.menu, .menu.menu-top, .menu.menu-bottom, .menu.menu-left, .menu.menu-right, .popup-menu, .popup-combo-menu {
	${q(bg, color(edge || line), o.menuR)}; color: ${fg}; border-radius: ${o.menuR}px; box-shadow: 0 6px 18px rgba(0,0,0,0.28); }
.popup-menu-content { padding: ${z.pad} 0; }
.appmenu-background .popup-menu-content { padding: 0; }
/* Cinnamon drops its built-in style of an element as soon as any rule here touches it: repeat the sizes too */
.appmenu-sidebar { padding: 10px 0px; border-right-width: 1px; border-radius: ${o.menuR + 4}px 0 0 ${o.menuR + 4}px;
	background-color: ${dark ? "#303030" : "rgba(0,0,0,0.06)"}; border-color: ${dark ? "#333333" : "rgba(0,0,0,0.08)"}; }
${dark && !o.other ? "" : this._mm_light_css(o, fg, dim, ink)}
.popup-menu-item, .menu .popup-menu-item { color: ${fg}; border: none; border-radius: ${Math.min(r, 8)}px; margin: 0 5px; padding: ${z.item}; font-size: ${z.font}; }
.popup-menu-item:active, .menu .popup-menu-item:active { ${q(o.accent, null, ir)}; color: #ffffff; }
.popup-menu-item:insensitive, .menu .popup-menu-item:insensitive { background-color: transparent; color: ${dim}; }
.popup-inactive-menu-item { color: ${dim}; }
.menu .popup-subtitle-menu-item, .menu .popup-menu-item.popup-subtitle-menu-item:insensitive { font-weight: bold; color: ${fg}; }
.popup-sub-menu { background-color: rgba(${ink},0.06); border-radius: ${r}px; margin: 0 5px; }
.popup-separator-menu-item { height: 1px; margin: 3px 12px; background-color: rgba(${ink},0.10); border: none; }
#notification#notification, #notification#notification.multi-line-notification, .popup-menu-content #notification#notification {
	color: ${fg}; border-radius: ${r}px; padding: ${z.card};
	width: ${z.width}; font-size: ${z.font}; spacing-rows: ${z.rows}; spacing-columns: 8px; }
.popup-menu-content #notification#notification { margin: ${z.gap}; box-shadow: 0 1px 3px rgba(0,0,0,0.14); }
/* pop-up toasts have nothing behind them: keep them nearly solid */
#notification#notification { ${q(o.style === "matte" ? (dark ? "rgb(44,44,48)" : "rgb(255,255,255)") : dark ? "rgba(44,44,48,0.96)" : "rgba(255,255,255,0.97)", color(edge || line), r)}; }
.popup-menu-content #notification#notification { ${q(card, color(edge || line), r)}; }
.menu .notification-applet-padding, .popup-menu .notification-applet-padding { padding: 0; }
#notification .url-highlighter { link-color: ${o.accent}; }
.notification-button, .notification-button:focus { background-color: rgba(${ink},0.09); color: ${fg}; border: none; border-radius: ${Math.min(r, 8)}px; padding: 4px 10px; }
.notification-button:hover { ${q(o.accent, null, ir)}; color: #ffffff; }
.notification-icon-button, .notification-icon-button:focus { background-color: rgba(${ink},0.09); border: none; border-radius: ${Math.min(r, 8)}px; padding: 4px; }
${under}`;
	},

	// the Cinnamon theme paints the calendar and the app menu for a dark background: repaint them for a light one
	_mm_light_css: function (o, fg, dim, ink) {
		return `
.calendar, .calendar-month-label, .datemenu-date-label, .calendar-day-base, .calendar-day, .calendar-day-heading, .calendar-week-number, .calendar-day-with-events { color: ${fg}; }
.calendar-other-month-day { color: rgba(${ink},0.30); }
.calendar-day-base:hover { color: ${o.accent}; }
.calendar-today, .calendar-today:hover { color: #ffffff; background-color: ${o.accent}; }
.calendar-main-box { margin: 8px; color: ${fg}; }
.calendar-events-date-label { font-weight: 700; font-size: 1.182em; text-align: center; color: ${fg}; }
.calendar-events-no-events-label { font-weight: 700; font-size: 1.364em; text-align: center; margin-top: 16px; color: ${dim}; }
.calendar-events-no-events-icon { icon-size: 128px; color: ${dim}; }
.calendar-event-summary { color: ${fg}; }
.calendar-event-time { color: ${dim}; }
.calendar-event-countdown { font-weight: 400; font-size: 0.818em; color: ${dim}; }
.appmenu-application-button, .appmenu-category-button, .appmenu-application-button-selected, .appmenu-category-button-selected, .appmenu-category-button-greyed { padding: 6px; spacing: 4px; border-radius: 8px; color: ${fg}; }
.appmenu-sidebar-button { padding: 3px 6px; margin: 0 10px; spacing: 4px; border-radius: 8px; color: ${fg}; }
.appmenu-sidebar-button:hover { background-color: rgba(${ink},0.08); }
.appmenu-sidebar .popup-menu-item { color: ${fg}; }
.appmenu-sidebar StLabel, .appmenu-sidebar-user-box StIcon { color: ${fg}; }
.appmenu-sidebar .appmenu-system-button-shutdown StIcon { color: #ffffff; }
.appmenu-application-button-description { font-weight: 400; font-size: 0.818em; color: ${dim}; }
.appmenu-application-button-selected { color: #ffffff; background-color: ${o.accent}; }
.appmenu-application-button-selected .appmenu-application-button-description { color: #ffffff; }
.appmenu-category-button-selected { background-color: rgba(${ink},0.10); }
.appmenu-category-button-greyed { font-style: italic; color: ${dim}; }
.appmenu-sidebar .appmenu-system-button { padding: 8.4px; border-radius: 9999px; color: ${fg}; background-color: rgba(${ink},0.10); border: 1px solid rgba(${ink},0.10); }
.appmenu-sidebar .appmenu-system-button:hover { background-color: rgba(${ink},0.18); }
.appmenu-sidebar .appmenu-system-button-shutdown { color: #ffffff; background-color: #c01c28; }
.appmenu-sidebar .appmenu-system-button-shutdown:hover { background-color: #d61f2d; }
#appmenu-search-entry { min-height: 22px; border-radius: 8px; padding: 6px 9px; caret-size: 1px; color: ${fg}; caret-color: ${fg}; background-color: rgba(${ink},0.06); border: 1px solid rgba(${ink},0.12); }
#appmenu-search-entry:focus { border-color: ${o.accent}; }
.appmenu-search-entry-icon { icon-size: 1.091em; color: ${dim}; }
`;
	},

	_mm_popups_load: function () {
		try {
			let o = this._mm_look();
			let css = this._mm_popup_css(o).replace(/\/\*[^]*?\*\//g, "");
			let key = "mmp" + GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, css, -1).slice(0, 10);
			this._mm_current = o;
			this._mm_blur_tint();   // blur settings can change while the CSS does not
			// prefix every selector with the class of this look
			css = css.replace(/([^{}]+)\{/g, (m, sel) => sel.split(",").map(x => "." + key + " " + x.trim()).join(", ") + " {");
			// Cinnamon keeps the first copy of a stylesheet it has read under a given name: the name follows the content
			let path = GLib.get_user_config_dir() + "/macmint/popups-" + key + ".css";
			if(!this._mm_loaded[path]) {
				GLib.file_set_contents(path, css);
				St.ThemeContext.get_for_stage(global.stage).get_theme().load_stylesheet(path);
				this._mm_loaded[path] = true;
			}
			this._mm_popups_unload();
			Main.uiGroup.add_style_class_name(key);
			this._mm_class = key;
			this._mm_other = o.style === "mist" ? this._mm_other_side(o) : null;
		} catch (e) { global.logError(e); }
	},

	// Liquid Glass takes the side of what is behind it, whatever the theme: the same look with letters of the other colour,
	// for whatever has the class that is returned
	_mm_other_side: function (o) {
		let css = this._mm_popup_css(Object.assign({}, o, { dark: !o.dark, other: true })).replace(/\/\*[^]*?\*\//g, "");
		let key = "mmo" + GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, css, -1).slice(0, 10);
		css = css.replace(/([^{}]+)\{/g, (m, sel) => sel.split(",").map(x => x.trim()).map(x => {
			let own = /^\.(menu|popup-menu|popup-combo-menu)(?![\w-])/.exec(x);       // the one that has the class, or something in it
			let on = `.${key}.${key}`;           // named twice: of two rules as strong as each other St takes the one read first
			return `${on} ${x}` + (own ? `, ${own[0]}${on}${x.slice(own[0].length)}` : "");
		}).join(", ") + " {");
		let path = GLib.get_user_config_dir() + "/macmint/popups-" + key + ".css";
		if(!this._mm_loaded[path]) {
			GLib.file_set_contents(path, css);
			St.ThemeContext.get_for_stage(global.stage).get_theme().load_stylesheet(path);
			this._mm_loaded[path] = true;
		}
		return key;
	},

	// ---- the panes themselves. A menu gets one at each opening, a notification at each showing.
	_mm_under: function (anchor, card, o, radius) {
		if(anchor._mm_pane) return;
		try {
			let mist = o.style === "mist";
			let pane = new PopupGlass.Under(Glass, anchor, card, {
				radius: radius, mist: mist ? null : { frost: o.opacity }, dark: mist ? null : o.dark, otherwise: o.dark
			}, () => {
				this._mm_panes.delete(pane);
				anchor._mm_pane = null;
				if(pane.side && !pane.gone) anchor.remove_style_class_name(pane.side);
			});
			if(mist && pane.dark !== o.dark && this._mm_other) {
				pane.side = this._mm_other;
				anchor.add_style_class_name(pane.side);
			}
			anchor._mm_pane = pane;
			this._mm_panes.add(pane);
		} catch (e) {       // it keeps its own background
			anchor._mm_pane = null;
			if(!this._mm_told) global.logError(e);
			this._mm_told = true;
		}
	},

	_mm_menu_glass: function () {
		this._mm_panes = new Set();
		let proto = imports.ui.popupMenu.PopupMenu.prototype, ext = this, orig = proto.open;
		this._mm_open = { orig: orig };
		proto.open = this._mm_open.mine = function (animate) {
			let was = this.isOpen;
			orig.call(this, animate);
			let o = ext._mm_current;
			if(ext._mm_open && o && o.style === "mist" && o.under && !was && this.isOpen && this.actor.get_parent() === Main.uiGroup)
				ext._mm_under(this.actor, this.actor, o, o.menuR);
		};
		let bin = Main.messageTray && Main.messageTray._notificationBin;
		if(bin)
			this._mm_ids.push([bin, bin.connect("notify::visible", () => {
				let o = ext._mm_current, n = Main.messageTray._notification;
				if(bin.visible && o && o.under && n && n._table) ext._mm_under(bin, n._table, o, o.radius);
			})]);
	},

	_mm_menu_glass_end: function () {
		let proto = imports.ui.popupMenu.PopupMenu.prototype;
		if(this._mm_open && proto.open === this._mm_open.mine) proto.open = this._mm_open.orig;
		this._mm_open = null;       // wrapped by someone else: it passes through
		[...(this._mm_panes || [])].forEach(pane => pane.end());
		if(this._mm_prest) { this._mm_prest.end(); this._mm_prest = null; }
	},

	// Blur Cinnamon draws the background of menus and notifications itself (its tint replaces the theme's colour),
	// so it has to be told the look too
	_mm_blur_tint: function () {
		try {
			let o = this._mm_current;
			if(!o) return;
			let path = GLib.get_user_config_dir() + "/cinnamon/spices/BlurCinnamon@klangman/BlurCinnamon@klangman.json";
			let d = this._mm_json(path);
			let color = o.dark ? "rgb(0,0,0)" : "rgb(255,255,255)";
			// without "override" Blur Cinnamon ignores these and uses its general (dark) tint
			// "allow-transparent-color" off: Blur only blurs behind, the colours of menus and cards are MacMint's
			let want = { "enable-popup-override": true, "enable-notification-override": true, "popup-accent-opacity": 0,
			             "allow-transparent-color-popup": false, "allow-transparent-color-notifications": false };
			["popup", "notification"].forEach(n => {
				want[n + "-blendColor"] = color; want[n + "-opacity"] = 0; want[n + "-blurType"] = o.blur;
				want[n + "-radius"] = n === "popup" ? o.menuR : o.radius; want[n + "-saturation"] = o.sat;
				want[n + "-grain"] = o.style === "frosted" ? 2 : 0;
			});
			// Liquid Glass is the background already. What was switched off for it is switched on again after it
			let off = GLib.get_user_config_dir() + "/macmint/popups-unblurred", rests = GLib.file_test(off, GLib.FileTest.EXISTS);
			let blurs = d["enable-popup-effects"];
			if(o.style === "mist" && blurs && blurs.value) { want["enable-popup-effects"] = false; GLib.file_set_contents(off, ""); }
			else if(o.style !== "mist" && rests) { want["enable-popup-effects"] = true; Gio.File.new_for_path(off).delete(null); }
			let changed = false;
			for(let k in want)
				if(d[k] && d[k].value !== want[k]) { d[k].value = want[k]; changed = true; }
			if(!changed) return;
			GLib.file_set_contents(path, JSON.stringify(d, null, 4));
			// make the running Blur Cinnamon read the file again
			let running = Main.settingsManager.uuids["BlurCinnamon@klangman"];
			for(let id in running)
				if(running[id]) running[id].remoteUpdate("", "");
		} catch (e) {}   // Blur Cinnamon not installed
	},

	// window outline (Rounded Corners): white around dark windows, black around light ones, at the chosen strength
	_mm_outline: function () {
		try {
			let dark = this._mm_current && this._mm_current.dark;
			let d = this._mm_json(GLib.get_user_config_dir() + "/cinnamon/spices/RoundedCorners@klangman/RoundedCorners@klangman.json");
			if(!d["border-mode"] || d["border-mode"].value !== "custom-colors") return;
			let running = Main.settingsManager.uuids["RoundedCorners@klangman"];
			["border-color", "border-color-unfocused"].forEach(k => {
				let m = d[k] && /^rgba?\((0,0,0|255,255,255),([\d.]+)\)$/.exec(String(d[k].value).replace(/ /g, ""));
				let want = m && `rgba(${dark ? "255,255,255" : "0,0,0"},${m[2]})`;
				if(m && want !== d[k].value)
					for(let id in running)
						if(running[id]) running[id].setValue(k, want);
			});
		} catch (e) { global.logError(e); }
	},

	_mm_popups_unload: function () {
		if(this._mm_class) Main.uiGroup.remove_style_class_name(this._mm_class);
		this._mm_class = null;
	},

	// menu looks are generated files: drop the ones left by earlier settings
	_mm_cleanup: function () {
		try {
			let dir = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint");
			let list = dir.enumerate_children("standard::name", Gio.FileQueryInfoFlags.NONE, null), info;
			while((info = list.next_file(null)) !== null)
				if(/^(popups-.*\.css|shape-.*\.svg)$/.test(info.get_name()))
					dir.get_child(info.get_name()).delete(null);
		} catch (e) {}
	},

	// Apps like Chrome send "urgent" notifications, which Cinnamon never takes off the screen. Let them leave after
	// a few seconds like the others (they stay in the notification list); power, disk and system warnings stay.
	_mm_autoclose: function () {
		let tray = Main.messageTray;
		if(!tray || tray._mm_shown) return;
		tray._mm_shown = tray._showNotificationCompleted;
		let ext = this;
		tray._showNotificationCompleted = function () {
			this._mm_shown.call(this);
			let n = this._notification;
			let opts = ext._mm_json(GLib.get_user_config_dir() + "/macmint/popups.json");
			if(!n || n.urgency != MessageTray.Urgency.CRITICAL || opts.autoclose === false ||
			   /power|battery|disk|cinnamon|system|update|network/i.test((n.source && n.source.title) || "")) return;
			if(ext._mm_close) Mainloop.source_remove(ext._mm_close);
			let secs = Math.max(6, this.settings.get_int("notification-duration"));
			ext._mm_close = Mainloop.timeout_add_seconds(secs, () => {
				if(this._notification !== n) { ext._mm_close = 0; return false; }
				if(n.actor.hover) return true;   // being read: look again later
				ext._mm_close = 0;
				n.urgency = MessageTray.Urgency.HIGH;
				this._updateNotificationTimeout(0);
				this._updateState();
				return false;
			});
		};
	},

	_mm_popups: function () {
		try {
			this._mm_loaded = {};
			this._mm_cleanup();
			this._mm_iface = new Gio.Settings({ schema_id: "org.cinnamon.desktop.interface" });
			let restyle = () => { this._mm_popups_load(); this._mm_outline(); };
			this._mm_ids = [[this._mm_iface, this._mm_iface.connect("changed::gtk-theme", restyle)]];
			if(Gio.SettingsSchemaSource.get_default().lookup("org.x.apps.portal", true)) {
				this._mm_portal = new Gio.Settings({ schema_id: "org.x.apps.portal" });
				this._mm_ids.push([this._mm_portal, this._mm_portal.connect("changed::color-scheme", restyle)]);
			}
			// switching the Cinnamon theme reloads all stylesheets and drops ours
			this._mm_ids.push([Main.themeManager, Main.themeManager.connect("theme-set", () => {
				let theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
				try { theme.unload_stylesheet(this._mm_sheet); } catch (e) {}
				theme.load_stylesheet(this._mm_sheet);
				this._mm_loaded = {}; this._mm_popups_load(); this._mm_refresh();
			})]);
			this._mm_monitors = [];
			let watch = (path, fn) => {
				let m = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.NONE, null);
				this._mm_monitors.push(m);
				this._mm_ids.push([m, m.connect("changed", fn)]);
			};
			// MacMint Settings previews live; MacMint Apply writes Blur Cinnamon's settings afresh: put ours back
			watch(GLib.get_user_config_dir() + "/macmint/popups.json", () => {
				if(this._mm_popt) Mainloop.source_remove(this._mm_popt);
				this._mm_popt = Mainloop.timeout_add(300, () => { this._mm_popt = 0; this._mm_popups_load(); return false; });
			});
			watch(GLib.get_user_config_dir() + "/cinnamon/spices/BlurCinnamon@klangman/BlurCinnamon@klangman.json", () => this._mm_blur_tint());
			this._mm_menu_glass();
			this._mm_popups_load();
		} catch (e) { global.logError(e); }
	},

	enable: function () {
		this._mm_watch();
		this._mm_popups();
		this._mm_autoclose();
		this._mm_wallpaper();
		this._mm_rescan();
		this._update_filter();
		this.policy.enable();
		this._mm_refresh();

		if(this.settings.getValue("first-launch")) {
			this.settings.setValue("first-launch", false);
			this._show_startup_notification();
		}
	},

	disable: function () {
		this._mm_ended = true;
		this._mm_islands_set(false);
		if(this._mm_rested) { Mainloop.source_remove(this._mm_rested); this._mm_rested = 0; }
		if(this._mm_rest) { this._mm_rest.end(); this._mm_rest = null; }
		(this._mm_ids || []).forEach(([o, i]) => { try { o.disconnect(i); } catch (e) {} });
		this._mm_ids = [];
		(this._mm_monitors || []).forEach(m => m.cancel());
		this._mm_monitors = [];
		if(this._mm_popt) { Mainloop.source_remove(this._mm_popt); this._mm_popt = 0; }
		this._mm_menu_glass_end();
		this._mm_popups_unload();
		if(this._mm_close) { Mainloop.source_remove(this._mm_close); this._mm_close = 0; }
		if(Main.messageTray && Main.messageTray._mm_shown) {
			Main.messageTray._showNotificationCompleted = Main.messageTray._mm_shown;
			delete Main.messageTray._mm_shown;
		}
		if(this._mm_bgt) { imports.mainloop.source_remove(this._mm_bgt); this._mm_bgt = 0; }
		if(this._mm_bg && this._mm_bgid) { this._mm_bg.disconnect(this._mm_bgid); this._mm_bgid = 0; }
		if(this._mm_scan) { imports.mainloop.source_remove(this._mm_scan); this._mm_scan = 0; }
		this._mm_light = () => false;
		Main.getPanels().forEach(panel => { if(panel) this._mm_tray(panel, false); });
		this.policy.disable();
		if(this._mm_mon) { this._mm_mon.cancel(); this._mm_mon = null; }
		try { St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(this._mm_sheet); } catch (e) {}
		this.settings.finalize();
		this.settings = null;
		this._signals.disconnectAllSignals();
		this._signals = null;

		Main.getPanels().forEach(panel => { if(panel) { this.make_transparent(panel, false); this._mm_apply(panel, false); } });
	},

	on_state_change: function (monitor) {
		this._filter.for_each_panel(panel => {
			let transparentize = this.policy.is_transparent(panel);
			this.make_transparent(panel, transparentize);
		}, monitor);
	},

	make_transparent: function (panel, transparent) {
		if(this._mm_isl && panel.panelPosition === Panel.PanelLoc.top)
			transparent = true;
		else if(this._mm_solid())
			transparent = false;
		if(transparent === this._panel_status[panel.panelId-1])
			return;
		if(transparent) {
			if(this.opacify)
				this._set_background_opacity(panel, 0);
			panel.actor.add_style_class_name(this._classname);
			this._mm_apply(panel, true);
		} else {
			this._mm_apply(panel, false);
			if(this.opacify)
				this._set_background_opacity(panel, 255);
			panel.actor.remove_style_class_name(this._classname);
		}
		this._panel_status[panel.panelId-1] = transparent;
	},

	_set_background_opacity: function (panel, alpha) {
		let actor = panel.actor;
		let color = actor.get_background_color();
		color.alpha = alpha;
		actor.save_easing_state();
		actor.set_easing_duration(ANIMATIONS_DURATION);
		actor.set_background_color(color);
		actor.restore_easing_state();
	},

	_update_filter: function () {
		if(this.enable_position_top) this._filter.add(Panel.PanelLoc.top);
		else this._filter.remove(Panel.PanelLoc.top);

		if(this.enable_position_right) this._filter.add(Panel.PanelLoc.right);
		else this._filter.remove(Panel.PanelLoc.right);

		if(this.enable_position_bottom) this._filter.add(Panel.PanelLoc.bottom);
		else this._filter.remove(Panel.PanelLoc.bottom);

		if(this.enable_position_left) this._filter.add(Panel.PanelLoc.left);
		else this._filter.remove(Panel.PanelLoc.left);
	},

	on_settings_changed: function () {
		// Remove old classes
		Main.getPanels().forEach(panel => this.make_transparent(panel, false));

		this._classname = this.transparency_type;
		if(!this.theme_defined)
			this._classname += INTERNAL_PREFIX;

		this._update_filter();

		this.on_state_change(-1);
	},

	on_monitors_changed: function () {
		Main.getPanels().forEach(panel => this.make_transparent(panel, false));

		this._panel_status = new Array(Main.panelManager.panelCount);
		for(let i = 0; i < this._panel_status.length; i++)
			this._panel_status[i] = false;

		this.policy.disable();
		this.policy = new Policies.MaximizedPolicy(this);
		this.policy.enable();
		this.on_state_change(-1);
	},

	// This will be called only once, the first time the extension is loaded.
	// It's not worth it to create a separate class, so we build everything here.
	_show_startup_notification: function () {
		let source = new MessageTray.Source(this.meta.name);
		let params = {
			icon: new St.Icon({
					icon_name: "transparent-panels",
					icon_type: St.IconType.FULLCOLOR,
					icon_size: source.ICON_SIZE })
		};

		let notification = new MessageTray.Notification(source,
			_("%s enabled").format(_(this.meta.name)),
			_("Open the extension settings and customize your panels"),
			params);

		notification.addButton("open-settings", _("Open settings"));
		notification.connect("action-invoked", () => this.launch_settngs());

		Main.messageTray.add(source);
		source.notify(notification);
	},

	launch_settngs: function () {
		Util.spawnCommandLine("xlet-settings extension " + this.meta.uuid);
	}
};


let extension = null;

function enable() {
	try {
		extension.enable();
	} catch (err) {
		extension.disable();
		throw err;
	}
}

function disable() {
	try {
		extension.disable();
	} catch(err) {
		global.logError(err);
	} finally {
		extension = null;
	}
}

function init(metadata) {
	extension = new MyExtension(metadata);
}
