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

let Filter, Policies;
if (typeof require !== 'undefined') {
	Filter = require('./filter');
	Policies = require('./policies');
} else {
	const Self = imports.ui.extensionSystem.extensions[UUID];
	Filter = Self.filter;
	Policies = Self.policies;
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

	_mm_apply: function (panel, on) {
		let a = panel.actor;
		(a.get_style_class_name() || "").split(" ").filter(c => c.indexOf("mm-") === 0).forEach(c => a.remove_style_class_name(c));
		a.set_style(on ? this._mm_style : "");
		if(on)
			this._mm_classes.forEach(c => a.add_style_class_name(c));
		this._mm_tray(panel, on);
	},

	// Tray icons that are plain black (Claude, some Electron apps) vanish on a dark bar: show their dark pixels as white.
	// Coloured icons are left alone. Only applies while the bar's text is light.
	_mm_light: function (panel, on) {
		let a = panel.actor;
		if(on)
			return this._mm_classes.indexOf("mm-dark") < 0;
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

	_mm_refresh: function () {
		this._mm_read();
		Main.getPanels().forEach(panel => {
			if(panel) this._mm_apply(panel, !!this._panel_status[panel.panelId-1]);
		});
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
			this._mm_bgid = this._mm_bg.connect("changed::picture-uri", () => this._mm_bg_changed());
			this._mm_bg_changed();
		} catch (e) { global.logError(e); }
	},

	_mm_bg_changed: function () {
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
		if(o.dark && o.glass_dark) o.style = "glass";
		let a = this._mm_json(GLib.get_user_config_dir() + "/macmint/config.json").accent;
		o.accent = /^#[0-9a-fA-F]{6}$/.test(a) ? a : "#0a84ff";
		//             Blur Cinnamon effect, tint % (light, dark), saturation
		let kinds = { glass: [10, 65, 35, 140], frosted: [4, 80, 55, 110], matte: [4, 100, 100, 100], clear: [3, 65, 40, 100] };
		let k = kinds[o.style] || kinds.frosted;
		o.blur = k[0]; o.sat = k[3];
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
		             clear: dark ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.60)" }[o.style] || "#ffffff";
		// glass has a bright rim, the others a hairline
		let rim = o.style === "glass" ? `rgba(255,255,255,${Math.min(1, o.border_opacity / (dark ? 70 : 24))})` : `rgba(${ink},${o.border_opacity / 100})`;
		// on light glass a white rim alone disappears: menus keep a soft dark edge there
		let edge = o.border && !dark ? `1px solid rgba(0,0,0,${o.border_opacity / 100})` : null;
		let line = o.border ? `1px solid ${rim}` : "0px solid transparent";
		let r = o.radius, small = o.size !== "normal";
		let z = small ? { item: "4px 10px", pad: "4px", card: "8px 11px", width: "28em", font: "8.5pt", rows: "2px", gap: "2px 7px" }
		              : { item: "6px 12px", pad: "6px", card: "12px 14px", width: "34em", font: "9pt", rows: "6px", gap: "4px 8px" };
		let color = l => l && o.border ? l.replace(/^\S+ \S+ /, "") : null;
		let q = (fill, stroke, radius) => this._mm_squircle(fill, stroke, radius);
		let ir = Math.min(r, 7);
		return `
.menu, .menu.menu-top, .menu.menu-bottom, .menu.menu-left, .menu.menu-right, .popup-menu, .popup-combo-menu {
	${q(bg, color(edge || line), r + 2)}; color: ${fg}; border-radius: ${r + 2}px; box-shadow: 0 6px 18px rgba(0,0,0,0.28); }
.popup-menu-content { padding: ${z.pad} 0; }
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
#notification#notification { ${q(dark ? "rgba(44,44,48,0.96)" : "rgba(255,255,255,0.97)", color(edge || line), r)}; }
.popup-menu-content #notification#notification { ${q(card, color(edge || line), r)}; }
.menu .notification-applet-padding, .popup-menu .notification-applet-padding { padding: 0; }
#notification .url-highlighter { link-color: ${o.accent}; }
.notification-button, .notification-button:focus { background-color: rgba(${ink},0.09); color: ${fg}; border: none; border-radius: ${Math.min(r, 8)}px; padding: 4px 10px; }
.notification-button:hover { ${q(o.accent, null, ir)}; color: #ffffff; }
.notification-icon-button, .notification-icon-button:focus { background-color: rgba(${ink},0.09); border: none; border-radius: ${Math.min(r, 8)}px; padding: 4px; }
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
		} catch (e) { global.logError(e); }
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
				want[n + "-radius"] = o.radius + (n === "popup" ? 2 : 0); want[n + "-saturation"] = o.sat;
				want[n + "-grain"] = o.style === "frosted" ? 2 : 0;
			});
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
				// the dark line of light windows is twice as strong as the light one of dark windows (see macmint-rc)
				let was = m && m[1] === "0,0,0";
				let a = m && Math.min(1, +(was === !dark ? m[2] : dark ? m[2] / 2 : m[2] * 2).toString());
				let want = m && `rgba(${dark ? "255,255,255" : "0,0,0"},${Math.round(a * 1000) / 1000})`;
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

		if(this.settings.getValue("first-launch")) {
			this.settings.setValue("first-launch", false);
			this._show_startup_notification();
		}
	},

	disable: function () {
		(this._mm_ids || []).forEach(([o, i]) => { try { o.disconnect(i); } catch (e) {} });
		this._mm_ids = [];
		(this._mm_monitors || []).forEach(m => m.cancel());
		this._mm_monitors = [];
		if(this._mm_popt) { Mainloop.source_remove(this._mm_popt); this._mm_popt = 0; }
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

		Main.getPanels().forEach(panel => this.make_transparent(panel, false));
	},

	on_state_change: function (monitor) {
		this._filter.for_each_panel(panel => {
			let transparentize = this.policy.is_transparent(panel);
			this.make_transparent(panel, transparentize);
		}, monitor);
	},

	make_transparent: function (panel, transparent) {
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
