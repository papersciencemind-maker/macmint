// MacMint: glass under the menus and the notification cards. What they stand on is made see-through by the stylesheet
// (the class mm-under); a pane of glass.js lies right below them, and goes where they go, as large and as faded as they are.
const Clutter = imports.gi.Clutter;
const Main = imports.ui.main;
const Meta = imports.gi.Meta;
const St = imports.gi.St;

var Under = class {
	// Glass: glass.js. anchor: the actor in Main.uiGroup the pane lies below; card: what it is as large as (the anchor, or in it)
	// o: {radius, mist (see glass.js), dark: the letters' side, or null to take that of what is behind}; done() when it is gone
	// o.soft: {sigma, colour, tint, shade, round}: nothing but a blur, under a card that keeps its own colour, edge and shadow
	constructor(Glass, anchor, card, o, done) {
		this.Glass = Glass;
		this.anchor = anchor;
		this.card = card;
		this.o = o;
		this.done = done;
		this.signals = [];
		this.due = 0;
		let u = this.unit = global.ui_scale || 1, r = this.rect(true);
		this.dark = o.dark;
		if (this.dark === null && !o.soft) {       // nothing of it has been drawn yet: this is still what lies behind
			let light = Glass.screenLight(...r);
			if (light === null)
				light = Glass.brightness(...r);
			this.dark = light === null ? !!o.otherwise : light < 0.45;
		}
		this.pane = new Glass.Pane(o.soft ? "soft" : "mist");   // throws before Cinnamon 6.2: the caller keeps its menu as it was
		this.pane.follow = true;
		this.cast = null;
		if (!o.soft) {
			let deep = Math.min(1.5, Glass.mistOf(o.mist).shadow / 30);
			this.cast = new St.Widget({ reactive: false, style: `background-color: rgba(0,0,0,0.01); border-radius: ${o.radius}px;` +
				` box-shadow: 0px 6px 18px rgba(0,0,0,${(0.30 * deep).toFixed(2)});` });
		}
		this.place(r);
		this.fill();
		let parent = anchor.get_parent();
		if (this.cast)
			parent.insert_child_below(this.cast, anchor);
		parent.insert_child_below(this.pane.actor, anchor);
		if (!o.soft)
			anchor.add_style_class_name("mm-under");
		for (let signal of ["notify::x", "notify::y", "notify::opacity"])
			this.listen(anchor, signal, () => this.soon());
		// its place and size are told in the middle of the layout, where nothing else may be moved (see calm in glass.js)
		for (let actor of new Set([anchor, card]))
			this.listen(actor, "notify::allocation", () => this.soon());
		this.listen(global.window_manager, "map", () => { this.stale = true; this.soon(); });      // a window opens meanwhile
		this.listen(anchor, "notify::visible", () => !anchor.visible && this.end());
		this.listen(anchor, "destroy", () => { this.gone = true; this.end(); });
		if (card !== anchor)
			this.listen(card, "destroy", () => this.end());
	}

	// every window: the menu may grow over one it did not touch at first. Those not behind it cost nothing (see cull in glass.js)
	fill() {
		let desktops = global.get_background_actors ? global.get_background_actors() : [global.background_actor];
		this.pane.fill(desktops.filter(a => a).concat(global.get_window_actors().filter(a => a.visible && a.width > 1 && a.height > 1)));
	}

	listen(object, signal, action) {
		this.signals.push([object, object.connect(signal, action)]);
	}

	// where the card is on the screen; before its first layout: as large as it wants to be
	rect(first) {
		let x = 0, y = 0;
		for (let a = this.card; a && a !== this.anchor; a = a.get_parent()) {
			x += a.x;
			y += a.y;
		}
		let [w, h] = [this.card.width, this.card.height];
		if (first || !(w > 1 && h > 1))
			[, , w, h] = this.card.get_preferred_size();
		return [this.anchor.x + x, this.anchor.y + y, w, h].map(Math.round);
	}

	soon() {
		if (!this.due)
			this.due = Meta.later_add(Meta.LaterType.BEFORE_REDRAW, () => {
				this.due = 0;
				if (this.stale)
					this.fill();
				this.stale = false;
				this.place();
				return false;
			});
	}

	place(r) {
		let [x, y, w, h] = r || this.rect();
		let seen = this.anchor.opacity;
		for (let actor of [this.cast, this.pane.actor].filter(a => a)) {
			actor.set_position(x, y);
			actor.opacity = seen;
		}
		this.pane.place(x, y);
		let now = w + "x" + h;
		if (now === this.was || w < 2 || h < 2)
			return;
		this.was = now;
		if (this.cast)
			this.cast.set_size(w, h);
		if (this.o.soft) {
			this.pane.shape(Object.assign({ w: w, h: h, corner: Math.max(1, this.o.radius * (this.o.soft.round ? 1 : 1.5) * this.unit),
			                                power: this.o.soft.round ? 2 : 3, unit: this.unit }, this.o.soft));
			return;
		}
		this.pane.shape({ w: w, h: h, corner: Math.max(1, this.o.radius * 1.5 * this.unit), power: 3, unit: this.unit, dark: this.dark,
		                  mist: this.o.mist, gleam: 1, small: Math.max(0, Math.min(1, 1 - (Math.min(w, h) / this.unit - 40) / 80)) });
	}

	end() {
		if (!this.pane)
			return;
		if (this.due)
			Meta.later_remove(this.due);
		this.due = 0;
		for (let [object, id] of this.signals.splice(0))
			if (!(this.gone && object === this.anchor))
				object.disconnect(id);
		if (!this.gone && !this.o.soft)
			this.anchor.remove_style_class_name("mm-under");
		this.pane.destroy();
		if (this.cast)
			this.cast.destroy();
		this.pane = this.cast = null;
		this.done();
	}
};

if (typeof module !== "undefined" && module)        // Cinnamon 6.6 reads this, 6.8 the name above
	module.exports = { Under };
