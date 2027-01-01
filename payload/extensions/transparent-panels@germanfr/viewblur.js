// MacMint: the wallpaper behind Cinnamon's views of all windows and workspaces and behind its Coverflow and Timeline
// switchers is blurred and darkened; the plain window switcher stands on frosted glass.
const Main = imports.ui.main;
const Clutter = imports.gi.Clutter;
const GLib = imports.gi.GLib;
const St = imports.gi.St;
const AppSwitcher3D = imports.ui.appSwitcher.appSwitcher3D.AppSwitcher3D;
const ClassicSwitcher = imports.ui.appSwitcher.classicSwitcher.ClassicSwitcher;

const SIGMA = 4.5, DARK = 0.72, DARK_SWITCHER = 0.6;

var Views = class {
	// wanted(part): is "overview", "expo" or "appswitcher" ours? resting(): then it is only darkened
	constructor(Glass, Under, wanted, resting) {
		this.resting = resting;
		this.Glass = Glass;
		this.Under = Under;
		this.wanted = wanted;
		this.ids = [];
		this.panes = new Set();
		this.deeps = new Set();             // the Coverflow or Timeline on the screen
		for (let [view, part] of [[Main.overview, "overview"], [Main.expo, "expo"]])
			if (view)
				this.ids.push([view, view.connect("showing", () => this.attempt(part, () => this[part](view)))]);
		let me = this;
		this.wrap(AppSwitcher3D.prototype, "_show", function () { me.attempt("appswitcher", () => me.deep(this)); });
		this.wrap(AppSwitcher3D.prototype, "_hide", function () { me.deepEnd(this); });
		this.wrap(ClassicSwitcher.prototype, "_show", function () { me.attempt("appswitcher", () => me.plain(this)); });
		// a window that goes meanwhile: Cinnamon makes the list anew
		this.wrap(ClassicSwitcher.prototype, "_updateList", function () { if (this._mmPlain) me.attempt("appswitcher", () => me.plain(this)); });
	}

	// what Cinnamon does is done first, whatever becomes of ours
	wrap(proto, name, after) {
		let orig = proto[name];
		let mine = function (...rest) {
			let result = orig.apply(this, rest);
			after.call(this);
			return result;
		};
		proto[name] = mine;
		this.wraps = this.wraps || [];
		this.wraps.push({ proto, name, orig, mine });
	}

	attempt(part, action) {
		try {
			if (this.Glass && this.wanted(part))
				action();
		} catch (e) {
			global.logError(e);
		}
	}

	soften(actor) {
		return this.resting() ? [] : this.Glass.soften(actor, global.screen_width, global.screen_height, SIGMA, global.ui_scale || 1);
	}

	darken(shade) {
		shade.set_style("background-color: #000000;");
		shade.opacity = 0;
		shade.ease({ opacity: Math.round(255 * DARK), duration: Main.animations_enabled === false ? 0 : 250, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
	}

	shadeIn(parent) {
		let shade = new St.Bin();
		shade.set_size(global.screen_width, global.screen_height);
		parent.add_child(shade);
		return shade;
	}

	// up to Cinnamon 6.6 the background is a picture with a shade on it, from 6.8 one picture for each monitor
	overview(view) {
		let [picture, shade] = view._background.get_children(), old = !Main.switcherGroup && shade;
		this.soften(old ? picture : view._background);
		this.darken(old ? shade : this.shadeIn(view._background));
	}

	expo(view) {
		view._gradient.hide();              // else the picture is not seen
		this.soften(view._background);
		this.darken(this.shadeIn(view._background));
	}

	deep(switcher) {
		if (!switcher._background || !switcher.actor || switcher._destroyed || this.deeps.has(switcher))
			return;
		this.deeps.add(switcher);
		switcher._mmEffects = this.soften(switcher._background);
		switcher.actor.set_style(`background-color: rgba(0,0,0,${DARK_SWITCHER});`);
		switcher._mmPanels = Main.getPanels().filter(panel => panel);
		switcher._mmPanels.forEach(panel => panel.disable());
	}

	deepEnd(switcher) {
		this.deeps.delete(switcher);
		if (switcher._background)
			for (let effect of switcher._mmEffects || [])
				switcher._background.remove_effect(effect);
		switcher._mmEffects = null;
		let panels = switcher._mmPanels || [];
		switcher._mmPanels = null;
		if (panels.length)                  // enabled at once their applets would not come back
			GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
				panels.forEach(panel => Main.getPanels().includes(panel) && panel.enable());
				return GLib.SOURCE_REMOVE;
			});
	}

	plain(switcher) {
		let list = switcher._appList && switcher._appList.actor;
		if (!list || switcher._destroyed || switcher._previewEnabled || this.resting())
			return;
		switcher._mmPlain = true;
		let radius = list.get_theme_node().get_border_radius(St.Corner.TOPLEFT) / (global.ui_scale || 1);
		let pane = new this.Under(this.Glass, switcher.actor, list, { radius: radius, dark: true, soft: { sigma: SIGMA, tint: DARK_SWITCHER, shade: 0, round: true } },
		                          () => this.panes.delete(pane));
		this.panes.add(pane);
		list.set_style("background-gradient-direction: none; background-color: transparent; background-image: none;");
	}

	end() {
		for (let [object, id] of this.ids)
			object.disconnect(id);
		for (let { proto, name, orig, mine } of this.wraps)
			if (proto[name] === mine)
				proto[name] = orig;
		this.Glass = null;                  // wrapped by someone else: it passes through
		[...this.deeps].forEach(switcher => this.deepEnd(switcher));
		[...this.panes].forEach(pane => pane.end());
	}
};

if (typeof module !== "undefined" && module)        // Cinnamon 6.6 reads this, 6.8 the name above
	module.exports = { Views };
