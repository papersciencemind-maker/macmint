// MacMint's glass: panes of Frosted, Glass and Liquid Glass, drawn by Cinnamon from copies of what is behind them.
// One file, kept the same wherever it is used (tests/test_glass.py): the desklets, the app menu, the windows of the apps.
// Liquid Glass is the Mist style of the "Liquid Glass Preview" study: a soft body that keeps the patches of colour
// behind it, and a wide edge that bends the picture. Its formulas and starting values are that study's.
const Cinnamon = imports.gi.Cinnamon;
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GdkPixbuf = imports.gi.GdkPixbuf;
const GLib = imports.gi.GLib;
const GObject = imports.gi.GObject;
const Main = imports.ui.main;
const Meta = imports.gi.Meta;

// the settings of Liquid Glass, all 0 to 100, and where they start
var MIST = {strength: 60, blur: 45, refraction: 60, edge: 24, softness: 48, dispersion: 30, rim: 60, shadow: 30, grain: 50};

function clean(own) {
    let all = {};
    for (let key in MIST)
        all[key] = own && Number.isFinite(own[key]) ? Math.max(0, Math.min(100, own[key])) : MIST[key];
    return all;
}

// The look set in MacMint Settings, Liquid Glass, for everything that follows it. Whoever has settings of its own keeps
// beside them "follow" (is MacMint's look used?) and "seen": the "applied" of MacMint's file when that was chosen.
// "Apply to all" raises applied, and whoever has not seen it yet follows again. The same rules are in the apps' liquid.py.
const COMMON = GLib.get_user_config_dir() + "/macmint/glass.json";
let common = null;

function readCommon() {
    let saved = {};
    try {
        saved = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(COMMON)[1])) || {};
    } catch (e) {               // not saved yet
    }
    return common = {look: clean(saved), applied: Number.isInteger(saved.applied) ? saved.applied : 0};
}

function follows(own) {
    if (!common)
        readCommon();
    own = own || {};
    if (common.applied > (Number.isInteger(own.seen) ? own.seen : 0))
        return true;
    if (typeof own.follow === "boolean")
        return own.follow;
    return JSON.stringify(clean(own)) === JSON.stringify(MIST);         // never touched
}

// Frosted, where it stands beside Liquid Glass: {frost: true}, or how deep its layer is, in %. A light blur under an even
// layer, dark under white letters; no bent edge. The numbers are those of the desklets' and GlassDeck's Frosted.
const PLAIN = {strength: 100, blur: 28, refraction: 0, edge: 0, softness: 48, dispersion: 0, rim: 0, shadow: 30, grain: 50, frost: 58};

// the settings in force
function mistOf(own) {
    if (own && own.frost)
        return Object.assign({}, PLAIN, Number.isFinite(own.frost) ? {frost: Math.max(15, Math.min(100, own.frost))} : {});
    return follows(own) ? common.look : clean(own);
}

// The same look, but one to read on: no thinner than this, whatever the settings are. how: 0 (as it is) to 1
const FROST = {blur: 100, strength: 80};
function frosted(own, how) {
    let look = Object.assign({}, mistOf(own), {follow: false, seen: Number.MAX_SAFE_INTEGER});
    for (let key in FROST)
        look[key] += (Math.max(look[key], FROST[key]) - look[key]) * how;
    return look;
}

const PANE = `
uniform float card_w; uniform float card_h; uniform float corner; uniform float power;
uniform float hump_x; uniform float hump_h; uniform float hump_flat; uniform float hump_w; uniform float rise; uniform float turn;
uniform float hollow;       // something covers the pane further in than this many pixels from its edge (0: nothing does)
uniform float zoom;         // the actor is drawn larger or smaller now: so many pixels of the picture to one of the card
// The picture an effect is given is up to three pixels larger than the actor, two of them before it
vec2 dot_size() { return vec2(abs(dFdx(cogl_tex_coord_in[0].x)), abs(dFdy(cogl_tex_coord_in[0].y))); }
vec2 on_card(vec2 one) { return (cogl_tex_coord_in[0].xy / one - vec2(2.0)) / zoom; }
vec4 seen(vec2 at, vec2 one) {
    at = clamp(at, vec2(1.0), vec2(card_w, card_h) - 1.0);
    return texture2D(cogl_sampler0, (at * zoom + 2.0) * one);
}
// how far outside the card's edge (inside: below zero), and which way the edge faces
float round_box(vec2 p, vec2 half_size, float corner, float power, out vec2 way) {
    vec2 a = abs(p), q = a - (half_size - corner);
    vec2 side = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
    if (q.x <= 0.0 || q.y <= 0.0) {
        vec2 d = a - half_size;
        way = d.x > d.y ? vec2(side.x, 0.0) : vec2(0.0, side.y);
        return max(d.x, d.y);
    }
    vec2 u = q / corner;
    way = side * normalize(pow(u, vec2(power - 1.0)) + 0.00001);
    return (pow(pow(u.x, power) + pow(u.y, power), 1.0 / power) - 1.0) * corner;
}
float plain(vec2 p, vec2 half_size, out vec2 way) { return round_box(p, half_size, corner, power, way); }
// The glass of a dock swells round the icons that grow under the pointer: where the hump is, the pane is stretched away
// from the side of the screen it stands on (turn: 0 bottom, 1 left, 2 right). rise is the room kept for that.
float reach(vec2 p, out vec2 way) {
    vec2 half_size = vec2(card_w, card_h) * 0.5;
    if (rise < 0.5)
        return plain(p, half_size, way);
    vec2 q = turn < 0.5 ? vec2(p.x, -p.y) : turn < 1.5 ? vec2(p.y, p.x) : vec2(p.y, -p.x);
    if (turn > 0.5)
        half_size = half_size.yx;
    float thick = 2.0 * half_size.y - rise, up = q.y + half_size.y;
    float u = q.x - hump_x, v = clamp((abs(u) - hump_flat) / hump_w, 0.0, 1.0);
    float tall = hump_h * 0.5 * (1.0 + cos(3.14159265 * v));
    float slope = -hump_h * 1.57079633 / hump_w * sin(3.14159265 * v) * (u < 0.0 ? -1.0 : 1.0);
    float k = thick / (thick + tall);
    vec2 n;
    float f = plain(vec2(q.x, up * k - thick * 0.5), vec2(half_size.x, thick * 0.5), n);
    n = vec2(n.x - n.y * up * k * slope / (thick + tall), n.y * k);
    float steep = max(length(n), 0.0001);
    n /= steep;
    way = turn < 0.5 ? vec2(n.x, -n.y) : turn < 1.5 ? vec2(n.y, n.x) : vec2(-n.y, n.x);
    return f / steep;
}
`;
// gleam: how much the light has a side. 1: it lies on the top left corner and runs out along both edges, and comes back
// weaker at the bottom right; 0: every edge that faces it is as bright from end to end
const LIT = `
uniform float gleam; uniform float misty; uniform float evenly; uniform float split; uniform float tint; uniform float dark; uniform float light;
uniform float dim; uniform float unit; uniform float bevel;
// what is seen through the edge of a piece of glass: a is 0 where the edge begins, 1 at its rim; q the place on it, -1 to 1
vec3 edge(vec2 at, vec2 one, float d, float a, vec2 way, vec2 q, float bend, float deep, float power) {
    vec2 o = at - way * bend * 1.25 * a * a;
    vec2 apart = (o - at) * split;
    vec3 c = vec3(seen(o + apart, one).r, seen(o, one).g, seen(o - apart, one).b);
    vec3 soft = vec3(0.0);
    for (int i = 0; i < 12; i++) {
        float turn = float(i) * 2.39996, far = sqrt((float(i) + 0.5) / 12.0) * 11.0 * unit;
        soft += seen(o + vec2(cos(turn), sin(turn)) * far, one).rgb;
    }
    soft /= 12.0;
    float grey = dot(soft, vec3(0.2126, 0.7152, 0.0722)), white = smoothstep(0.72, 0.95, grey);
    c = mix(c, soft, 0.45 * misty);
    c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, mix(1.5, 1.15, gleam));
    c = mix(c, mix(mix(vec3(0.96, 0.97, 0.98), vec3(0.10, 0.13, 0.12), dark), vec3(mix(0.96, 0.11, dark)), evenly), tint * (1.0 - 0.70 * a * a));
    c = kept(c, dark, guard * (1.0 - 0.70 * a * a));
    c += a * a * a * 0.10;
    // light from the top left, and what the glass throws back at the bottom right
    float f = dot(way, vec2(-0.552, -0.833)), s = dot(clamp(q, vec2(-1.0), vec2(1.0)), vec2(-0.5));
    float line = exp(-pow((d + mix(1.2, 1.0, gleam) * unit) / (mix(1.1, 0.8, gleam) * unit), 2.0)), u = clamp(1.0 + d / deep, 0.0, 1.0);
    float even = 0.14 + 0.80 * pow(max(f, 0.0), 2.0) + 0.45 * pow(max(-f, 0.0), 3.0);
    float sided = 0.12 + 0.80 * pow(max(f, 0.0), 1.2) * (0.16 + 0.84 * pow(max(s, 0.0), 1.3)) + 0.55 * pow(max(-f, 0.0), 1.6) * (0.10 + 0.90 * pow(max(-s, 0.0), 1.3));
    vec3 glow = mix(vec3(1.0), clamp(soft / max(grey, 0.12), 0.0, 1.8), 0.12 * gleam * (1.0 - white));     // the rim takes some colour from behind
    c += light * power * line * mix(even, sided, gleam) * glow;
    c += light * power * u * u * u * u * mix(1.0, 0.55, gleam) * (0.18 * max(f, 0.0) + 0.04) * glow;
    c = clamp(c, 0.0, 1.0);
    // white glass on white would vanish: a grey edge, strongest at the two corners the light runs across
    float arc = pow(abs(dot(way, vec2(-0.7071))), 5.0);
    return c * (1.0 - white * (0.05 + dim * (0.025 + 0.11 * arc) * exp(-max(-d, 0.0) / (8.0 * unit))
                               + (0.035 + 0.24 * arc) * exp(-pow((d + 0.9 * unit) / (1.2 * unit), 2.0))));
}
`;
// Liquid Glass keeps to the side its letters need: dark under white ones, light under dark ones, whatever is behind
const GUARD = `
uniform float guard;
vec3 kept(vec3 c, float dark, float amount) {
    float now = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float goal = dark > 0.5 ? min(now, 0.38 + 0.12 * max(now - 0.38, 0.0)) : max(now, 0.62 - 0.12 * max(0.62 - now, 0.0));
    return c + (goal - now) * amount;
}
`;
const BLUR = PANE + GUARD + `
uniform float step_x; uniform float step_y; uniform float last; uniform float tint; uniform float shade;
uniform float mist; uniform float band; uniform float colour; uniform float morph; uniform float grain;
uniform float dark; uniform float evenly; uniform float unit; uniform float gleam;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way;
    if (hollow > 0.5 && reach(at - vec2(card_w, card_h) * 0.5, way) < -hollow - (1.0 - last) * (18.0 * step_x + 2.0)) {
        cogl_color_out = vec4(0.0);
        return;
    }
    vec3 sum = vec3(0.0); float all = 0.0;
    for (int i = -18; i <= 18; i++) {
        float w = exp(-float(i * i) / 130.0);
        sum += seen(at + vec2(step_x, step_y) * float(i), one).rgb * w; all += w;
    }
    vec3 c = sum / all; float cover = 1.0;
    if (last > 0.5) {
        float d = reach(at - vec2(card_w, card_h) * 0.5, way);
        float speck = fract(52.9829189 * fract(dot(floor(at), vec2(0.06711056, 0.00583715)))) - 0.5;
        float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(light), c, colour);
        if (mist > 0.5) {
            float a = clamp(1.0 + d / band, 0.0, 1.0) * (1.0 - morph);
            c = mix(c, mix(mix(vec3(0.96, 0.97, 0.98), vec3(0.10, 0.13, 0.12), dark), vec3(mix(0.96, 0.11, dark)), evenly), tint * (1.0 - 0.70 * a * a));
            c = kept(c, dark, guard * (1.0 - 0.70 * a * a));
            c = mix(c, vec3(1.0), morph * mix(0.60, 0.28, dark) * exp(-pow((d + 0.8 * unit) / (0.7 * unit), 2.0)));
            c *= 1.0 - 0.05 * smoothstep(0.72, 0.95, light);
            float high = at.y / card_h;                                     // a little light from above gives it body
            c += gleam * mix(0.03, 0.055, dark) * (1.0 - smoothstep(0.0, 0.55, high));
            c += speck * 0.012 * grain;
        } else {
            c = mix(c, vec3(shade), tint);
        }
        c += speck / 255.0;                                             // no bands
        cover = clamp(0.5 - d, 0.0, 1.0);
    }
    cogl_color_out = vec4(clamp(c, 0.0, 1.0), cover) * vec4(vec3(1.0), cogl_color_in.a);
}
`;
// A plain blur under what has its own colour: `step` apart, so wide that the graphics card's own smoothing fills the gaps
const SOFT = PANE + `
uniform float step_x; uniform float step_y; uniform float last; uniform float tint; uniform float shade; uniform float colour;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way;
    vec3 sum = vec3(0.0); float all = 0.0;
    for (int i = -8; i <= 8; i++) {
        float w = exp(-float(i * i) / 14.6);
        sum += seen(at + vec2(step_x, step_y) * float(i), one).rgb * w; all += w;
    }
    vec3 c = sum / all; float cover = 1.0;
    if (last > 0.5) {
        c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, colour);
        c = mix(c, vec3(shade), tint);
        c += (fract(52.9829189 * fract(dot(floor(at), vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;     // no bands
        cover = clamp(0.5 - reach(at - vec2(card_w, card_h) * 0.5, way), 0.0, 1.0);
    }
    cogl_color_out = vec4(clamp(c, 0.0, 1.0), cover) * vec4(vec3(1.0), cogl_color_in.a);
}
`;
const LENS = PANE + `
uniform float band; uniform float tint; uniform float shade; uniform float white;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way;
    float d = reach(at - vec2(card_w, card_h) * 0.5, way);
    float t = clamp(1.0 + d / band, 0.0, 0.985);                        // 0 in the flat middle, 1 at the very edge
    vec2 bend = -way * band * 1.15 * (1.0 - sqrt(1.0 - t * t));         // the rounded edge looks further in
    vec3 c = vec3(seen(at + bend * 0.95, one).r, seen(at + bend, one).g, seen(at + bend * 1.05, one).b);
    c = mix(c, vec3(shade), tint);
    c = white > 0.5 ? c * 0.80 : mix(c, vec3(1.0), 0.18);               // a touch of body, so the letters stand
    c += 0.10 * t * t * t * abs(way.y);                                 // light gathers under the top and bottom edge
    c *= 1.0 - 0.10 * t * t * abs(way.x);
    cogl_color_out = vec4(clamp(c, 0.0, 1.0), clamp(0.5 - d, 0.0, 1.0)) * vec4(vec3(1.0), cogl_color_in.a);
}
`;

// the edge of Liquid Glass, laid over its blurred body and fading into it
const RIM = PANE + GUARD + LIT + `
uniform float band; uniform float bend; uniform float fade; uniform float morph;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way, half_size = vec2(card_w, card_h) * 0.5;
    float d = reach(at - half_size, way);
    float a = clamp(1.0 + d / band, 0.0, 1.0), cover = clamp(0.5 - d, 0.0, 1.0);
    vec3 c = vec3(0.0); float there = 0.0;
    if (a > 0.0 && cover > 0.0 && (hollow < 0.5 || d > -hollow)) {
        c = edge(at, one, d, a, way, at / half_size - 1.0, bend, bevel, 1.0);
        there = smoothstep(0.0, fade, a) * (1.0 - morph);
    }
    cogl_color_out = vec4(clamp(c, 0.0, 1.0), there * cover) * vec4(vec3(1.0), cogl_color_in.a);
}
`;
// A frame of glass round something that covers the rest: only a ring is drawn, so wide
const FRAME = PANE + GUARD + LIT + `
uniform float band; uniform float bend; uniform float ring;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way, half_size = vec2(card_w, card_h) * 0.5;
    float d = reach(at - half_size, way);
    vec4 all = vec4(0.0);
    if (d < 0.5 && d > -ring - 0.5)
        all = vec4(edge(at, one, d, clamp(1.0 + d / band, 0.0, 1.0), way, at / half_size - 1.0, bend, bevel, 1.0),
                   clamp(0.5 - d, 0.0, 1.0) * clamp(d + ring + 0.5, 0.0, 1.0));
    cogl_color_out = vec4(clamp(all.rgb, 0.0, 1.0), all.a) * vec4(vec3(1.0), cogl_color_in.a);
}
`;
// Pieces of clearer glass set into a pane: each bends what is behind at its own edge, and casts a little shadow on the pane
// A moving picture with round corners, and a thin light line along its edge
const ROUND = PANE + `
uniform float glint;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way;
    float d = reach(at - vec2(card_w, card_h) * 0.5, way);
    vec3 c = mix(texture2D(cogl_sampler0, cogl_tex_coord_in[0].xy).rgb, vec3(1.0), glint * clamp(1.0 - abs(d + 0.5), 0.0, 1.0));
    cogl_color_out = vec4(c, clamp(0.5 - d, 0.0, 1.0)) * vec4(vec3(1.0), cogl_color_in.a);
}
`;
const TILES = 32;
const INLAY = PANE + GUARD + LIT + `
uniform vec4 tile[${TILES}]; uniform vec4 clip; uniform float tiles; uniform float tile_corner; uniform float morph;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way = vec2(0.0), q = vec2(0.0);
    float d = 1000.0, low = 1000.0, half_tile = 1.0;
    for (int i = 0; i < ${TILES}; i++) {
        if (float(i) >= tiles)
            break;
        vec2 half_size = tile[i].zw * 0.5, p = at - tile[i].xy - half_size, n;
        vec2 far = abs(p) - half_size;
        if (max(far.x, far.y) > 12.0 * unit)
            continue;
        float least = min(half_size.x, half_size.y), curve = min(tile_corner, least);
        float e = round_box(p, half_size, curve, 3.0, n);
        low = min(low, round_box(p - vec2(0.0, 2.0 * unit), half_size, curve, 3.0, way));
        if (e < d) {
            d = e; q = p / half_size; half_tile = least;
        }
    }
    vec2 inside = min(at - clip.xy, clip.xy + clip.zw - at);
    float open = clamp(min(inside.x, inside.y) + 0.5, 0.0, 1.0), cover = clamp(0.5 - d, 0.0, 1.0);
    vec4 all = vec4(0.0);
    if (cover > 0.0) {
        for (int i = 0; i < ${TILES}; i++) {            // once more for the way its edge faces here
            if (float(i) >= tiles)
                break;
            vec2 half_size = tile[i].zw * 0.5, p = at - tile[i].xy - half_size, far = abs(p) - half_size;
            if (max(far.x, far.y) < 0.6)
                round_box(p, half_size, min(tile_corner, min(half_size.x, half_size.y)), 3.0, way);
        }
        float band = min(half_tile * 0.75, bevel * 0.85), a = clamp(1.0 + d / band, 0.0, 1.0);
        float film = mix(0.30, 0.085, dark) * mix(1.12, 0.88, q.y * 0.5 + 0.5), there = smoothstep(0.0, 0.85, a) * (1.0 - morph);
        vec3 c = a > 0.0 ? edge(at, one, d, a, way, q, min(half_tile, bevel * 1.5), band * 0.8, 0.85) : vec3(1.0);
        c = mix(c, vec3(1.0), film * 0.7);
        float body = film * (1.0 - there);
        all = vec4((c * there + vec3(1.0) * body) / max(there + body, 0.0001), there + body);
    }
    float shade = 0.20 * dim * exp(-pow(max(low, 0.0) / (5.0 * unit), 2.0)) * mix(0.40, 1.0, dark);
    float solid = all.a * cover, sum = solid + shade * (1.0 - solid);      // the piece over its shadow
    all = vec4(all.rgb * solid / max(sum, 0.0001), sum);
    cogl_color_out = vec4(clamp(all.rgb, 0.0, 1.0), all.a * open) * vec4(vec3(1.0), cogl_color_in.a);
}
`;

const PaneEffects = {};
function paneEffect(source) {
    if (!Cinnamon.GLSLEffect)               // before Cinnamon 6.2: the card is painted without it
        return null;
    if (!PaneEffects[source]) {
        PaneEffects[source] = GObject.registerClass({
            GTypeName: "MacMintPane_" + GLib.uuid_string_random().replace(/-/g, ""),
        }, class extends Cinnamon.GLSLEffect {
            vfunc_build_pipeline() {
                this.add_glsl_snippet(Cinnamon.SnippetHook.FRAGMENT, source, "pane();", true);
            }

            give(values) {
                this.values = Object.assign(this.values || {}, values);
                this.fresh = true;
                this.queue_repaint();
            }

            vfunc_paint_target(...rest) {
                let actor = this.get_actor(), size = actor ? actor.get_transformed_size()[0] : 0;
                let zoom = size > 0 && actor.width > 0 ? size / actor.width : 1;
                if (Math.abs(zoom - 1) < 0.0005)
                    zoom = 1;
                if (zoom !== this.zoom)
                    this.set_uniform_float(this.get_uniform_location("zoom"), 1, [this.zoom = zoom]);
                if (this.fresh)
                    for (let name in this.values) {
                        let v = this.values[name], many = Array.isArray(v);         // a list: of vec4
                        this.set_uniform_float(this.get_uniform_location(name), many ? 4 : 1, many ? v : [v]);
                    }
                this.fresh = false;
                super.vfunc_paint_target(...rest);
            }
        });
    }
    return new PaneEffects[source]();
}

// for an actor of its own; none before Cinnamon 6.2
function rounded() {
    return paneEffect(ROUND);
}

// blurs an actor as large as the screen where it is (sigma: how far, in the design's pixels); none before Cinnamon 6.2
function soften(actor, w, h, sigma, unit) {
    let effects = [paneEffect(SOFT), paneEffect(SOFT)], step = sigma / 2.7 * unit;
    if (effects.includes(null))
        return [];
    let all = {card_w: w, card_h: h, corner: 1, power: 2, rise: 0, turn: 0, hollow: 0, hump_x: 0, hump_h: 0, hump_flat: 0, hump_w: 1,
               tint: 0, shade: 0, colour: 1};
    effects[0].give(Object.assign({}, all, {step_x: 0, step_y: step, last: 1}));
    effects[1].give(Object.assign({}, all, {step_x: step, step_y: 0, last: 0}));
    for (let effect of effects)             // the first one is the outermost
        actor.add_effect(effect);
    return effects;
}

const SHADERS = {soft: [[SOFT, SOFT]], glass: [[BLUR, BLUR]], liquid: [[LENS]], mist: [[BLUR, BLUR], [RIM]], frame: [[FRAME]]};

// What a change of place or size sets off may not move or resize anything itself: Cinnamon often tells of it in the middle of its
// layout, and what is moved then is marked as waiting for a layout that has already gone by. Everything in it is stuck from then
// on: windows are touched where they were, new glass stays black. So it is done right before the picture is drawn, once.
function calm(act) {
    let id = 0, ask = () => {
        if (!id)
            id = Meta.later_add(Meta.LaterType.BEFORE_REDRAW, () => {
                id = 0;
                act();
                return false;
            });
    };
    ask.end = () => {
        if (id)
            Meta.later_remove(id);
        id = 0;
    };
    return ask;
}

// Cinnamon leaves out what other windows cover of a window, in its copies too: behind the rim of one over a maximized window
// there was the wallpaper. Not so with a window that has an effect; this one draws nothing. (One switched off does not count.)
let Nothing = null, wholes = new Map();         // window's actor -> {effect, count: the copies that are on the screen, id}
function whole(actor, on) {
    let it = wholes.get(actor);
    if (on && !it) {
        Nothing = Nothing || GObject.registerClass({GTypeName: "MacMintWhole_" + GLib.uuid_string_random().replace(/-/g, "")}, class extends Clutter.Effect {});
        it = {effect: new Nothing(), count: 0};
        it.id = actor.connect("destroy", () => wholes.delete(actor));
        actor.add_effect(it.effect);
        wholes.set(actor, it);
    }
    if (!it)
        return;
    it.count += on ? 1 : -1;
    if (it.count < 1) {
        wholes.delete(actor);
        actor.disconnect(it.id);
        actor.remove_effect(it.effect);
    }
}

// A pane of one kind ("soft" only blurs: o.sigma far, o.colour strong; "glass" is Frosted, "liquid" Glass, "mist" Liquid Glass, "frame" only its edge, `ring` wide). Its actor goes under what stands on it;
// fill() says what is behind, place() where the pane is on the screen, shape() its size and how it looks.
var Pane = class {
    constructor(kind) {
        this.kind = kind;
        this.actor = new Clutter.Actor();
        this.layers = [];
        this.follow = false;
        for (let shaders of SHADERS[kind])
            this.layer(shaders);
        this.x = this.y = 0;
        this.again = calm(() => this.place(this.x, this.y));        // for signals, see calm()
        this.actor.connect("destroy", () => this.again.end());
    }

    layer(shaders) {
        let actors = [], effects = shaders.map(paneEffect);
        if (effects.includes(null))
            throw new Error("this Cinnamon has no GLSLEffect");
        for (let effect of effects.slice().reverse()) {     // the last shader on the outermost actor
            let a = new Clutter.Actor();
            a.set_clip_to_allocation(true);                 // else the effects work on everything behind
            a.add_effect(effect);
            (actors.length ? actors[actors.length - 1] : this.actor).add_child(a);
            actors.push(a);
        }
        this.layers.push({actors, effects, copies: actors[actors.length - 1]});
    }

    fill(sources) {
        for (let {copies} of this.layers) {
            for (let child of copies.get_children())
                child.destroy();
            for (let source of sources) {
                let part = Array.isArray(source) ? source : [source, null];     // [actor, the one it stands in]
                source = part[0];
                let copy = new Clutter.Clone({source: source});
                copy.from = source;
                copy.within = part[1];
                let ids = [source.connect("destroy", () => {    // a window closed, a video wallpaper stopped
                    copy.from = null;
                    copy.destroy();
                })];
                if (copy.within || source.meta_window)
                    ids.push(source.connect("notify::size", () => this.again()));
                if (this.follow && source.meta_window)          // for who does not tell it itself when a window moves
                    for (let way of ["notify::x", "notify::y"])
                        ids.push(source.connect(way, () => this.again()));
                // the window knows its new size before its picture has it: else the pane is a frame late
                let w = (copy.within || source).meta_window, told = w ? ["size-changed", "position-changed"].map(name => w.connect(name, () => this.again())) : [];
                if (w)
                    copy.connect("notify::mapped", () => this.again());
                copy.connect("destroy", () => {
                    if (copy.whole)
                        whole(copy.whole, false);
                    copy.whole = null;
                    if (copy.from)
                        ids.forEach(id => copy.from.disconnect(id));
                    told.splice(0).forEach(id => w.disconnect(id));
                    copy.from = null;
                });
                copies.add_child(copy);
            }
        }
        this.place(this.x, this.y);
    }

    place(x, y) {
        this.x = x;
        this.y = y;
        for (let {copies} of this.layers)
            for (let copy of copies.get_children())
                if (copy.from)
                    copy.set_position(copy.from.x + (copy.within ? copy.within.x : 0) - x, copy.from.y + (copy.within ? copy.within.y : 0) - y);
        this.cull();
    }

    // A window that is not behind the pane is not copied: else each change in it has the whole pane drawn again
    cull() {
        for (let {copies} of this.layers)
            for (let copy of copies.get_children())
                if (copy.from && (copy.within || copy.from.meta_window)) {
                    let soon = (copy.within || copy.from).meta_window.get_buffer_rect();       // as large as it is about to be
                    let w = Math.max(copy.from.width, soon.width), h = Math.max(copy.from.height, soon.height);
                    let behind = copy.x < this.actor.width && copy.y < this.actor.height && copy.x + w > 0 && copy.y + h > 0;
                    if (copy.visible !== behind)
                        copy.visible = behind;
                    let needs = copy.mapped ? copy.within || copy.from : null;
                    if (needs && !copy.whole)
                        whole(needs, true);
                    else if (!needs && copy.whole)
                        whole(copy.whole, false);
                    copy.whole = needs;
                }
    }

    // w, h, corner (as long as it is on a side), squircle (or power: of the corner's curve), unit (pixels to one of the design's), dark (white letters on it),
    // tint, shade; mist: the settings of Liquid Glass; wide: how much wider its edge is on a pane much larger than a card;
    // hump: {x, h, flat, w, rise, turn}, see reach(); gleam: see LIT; tiles: [[x, y, w, h]...] pieces of glass set into
    // this one, with corners of tile_corner, seen only within clip [x, y, w, h]; small: 0 to 1, a capsule no taller than a
    // line of text, whose rim would else be a white ring: finer, and more of a glint than a line; hollow: see PANE
    shape(o) {
        if (o.tiles && o.tiles.length && this.kind === "mist" && this.layers.length < 3) {
            let behind = this.layers[0].copies.get_children().map(copy => copy.within ? [copy.from, copy.within] : copy.from).filter(a => a);
            this.layer([INLAY]);
            this.fill(behind);
        }
        let hump = o.hump || {}, rise = hump.rise || 0, unit = o.unit || 1;
        let half = (hump.turn ? Math.min(o.w - rise, o.h) : Math.min(o.w, o.h - rise)) / 2;
        for (let {actors} of this.layers)
            for (let a of actors)
                a.set_size(o.w, o.h);
        this.actor.set_size(o.w, o.h);
        this.cull();
        let all = {card_w: o.w, card_h: o.h, corner: Math.max(1, Math.min(half, o.corner)), power: o.power || (o.squircle ? 3 : 2),
                   tint: o.tint || 0, shade: o.shade || 0, unit: unit, rise: rise, turn: hump.turn || 0, hollow: o.hollow || 0,
                   hump_x: hump.x || 0, hump_h: hump.h || 0, hump_flat: hump.flat || 0, hump_w: Math.max(1, hump.w || 1)};
        let step = 1.29 * unit;
        if (this.kind === "liquid") {
            this.layers[0].effects[0].give(Object.assign(all, {band: Math.min(half * 0.5, 20 * unit), white: o.dark ? 1 : 0}));
            return;
        }
        if (this.kind === "mist" || this.kind === "frame") {
            let m = mistOf(o.mist), v = {};
            for (let key in m)
                v[key] = m[key] / 100;
            let morph = Math.max(0, (v.strength - 0.6) / 0.4), body = (o.dark ? 0.34 : 0.24) * 0.95 * Math.min(1, v.strength / 0.6);
            let wide = unit * (o.wide || 1), bevel = Math.min(half * 0.6, (10 + 60 * v.edge) * wide), misty = Math.min(1, v.blur / 0.45);
            step = 2.04 * unit * (misty + Math.max(0, v.blur - 0.45) * 1.8);
            Object.assign(all, {
                mist: 1, dark: o.dark ? 1 : 0, evenly: m.frost ? 1 : 0, morph: morph, misty: misty, colour: 1.5 - 0.25 * morph,
                tint: body + ((o.dark ? 0.42 : 0.34) - body) * morph,
                bevel: bevel, band: Math.min(half * 0.8, bevel * 1.35), bend: Math.min(half, 110 * v.refraction * wide),
                fade: Math.max(0.05, Math.min(1.5, 0.9 + 1.2 * (v.softness - 0.48))), split: 0.264 * v.dispersion,
                guard: Math.min(1, v.strength / 0.3), light: 2 * v.rim, dim: Math.min(1, v.shadow / 0.3), grain: v.grain <= 0.5 ? 2 * v.grain : 1 + 14 * (v.grain - 0.5),
                gleam: o.gleam || 0,
            });
            if (this.kind === "frame") {        // the whole of its edge has to fit into the ring
                this.layers[0].effects[0].give(Object.assign(all, {ring: o.ring, band: o.ring * 1.5, bevel: o.ring * 1.3,
                                                                   bend: Math.min(half, 6 * o.ring * v.refraction)}));
                return;
            }
            this.layers[1].actors[0].visible = !m.frost;
            if (m.frost) {
                step = 1.29 * unit;
                Object.assign(all, {colour: 1.2, tint: m.frost / 100});
            }
            let small = o.small || 0;
            all.light *= 1 - 0.45 * small;
            if (this.layers[2]) {
                let tiles = (o.tiles || []).slice(0, TILES), flat = [].concat(...tiles);
                while (flat.length < 4 * TILES)
                    flat.push(0);
                this.layers[2].actors[0].visible = tiles.length > 0;
                this.layers[2].effects[0].give(Object.assign({}, all, {tile: flat, tiles: tiles.length,
                    tile_corner: Math.max(1, o.tile_corner || 24 * unit), clip: o.clip || [0, 0, o.w, o.h]}));
            }
            this.layers[1].effects[0].give(Object.assign({}, all, {unit: unit * (1 - 0.35 * small)}));
        } else if (this.kind === "soft") {
            step = (o.sigma || 7) / 2.7 * unit;
            all.colour = o.colour || 1;
        } else {
            Object.assign(all, {mist: 0, guard: 0, colour: 1.2, morph: 0, band: 1, grain: 0, dark: 0, gleam: 0});
        }
        this.layers[0].effects[0].give(Object.assign({}, all, {step_x: step, step_y: 0, last: 0}));
        this.layers[0].effects[1].give(Object.assign({}, all, {step_x: 0, step_y: step, last: 1}));
    }

    destroy() {
        this.actor.destroy();
        this.layers = [];
    }
};

// the number of the screen a point is on, or nearest to
function screenAt(x, y) {
    let display = global.display, best = 0, least = Infinity;
    for (let i = 0; i < display.get_n_monitors(); i++) {
        let m = display.get_monitor_geometry(i);
        let far = Math.max(m.x - x, x - m.x - m.width + 1, 0) + Math.max(m.y - y, y - m.y - m.height + 1, 0);
        if (far < least)
            [best, least] = [i, far];
    }
    return best;
}

// Cinnamon 6.8 can have a picture for every screen; each says which it is for, by the name of its plug or by number
function listedFor(listed, screen) {
    let manager = Meta.MonitorManager && Meta.MonitorManager.get && Meta.MonitorManager.get();
    let mine = one => one.connector && manager && manager.get_monitor_for_connector ? manager.get_monitor_for_connector(one.connector) === screen
                                                                                    : one.index === screen;
    return listed.length > 1 && listed.find(mine) || listed[0] || {};
}

// how bright is the wallpaper under a rectangle of the screen (0..1), or null when it cannot be told
let pictures = new Map();   // path -> [time written, pixbuf]
function brightness(x, y, w, h) {
    try {
        let source = Gio.SettingsSchemaSource.get_default().lookup("org.cinnamon.desktop.background", true);
        if (!source)
            return null;
        let settings = new Gio.Settings({schema_id: "org.cinnamon.desktop.background"});
        let option = settings.get_string("picture-options"), uri = "", screen = screenAt(x + w / 2, y + h / 2);
        if (source.has_key("picture-uri-list")) {          // Cinnamon 6.8
            let listed = settings.get_value("picture-uri-list").recursiveUnpack();
            let one = listedFor(listed, screen);
            uri = String(one["picture-uri"] || one.uri || "");
            option = one["picture-options"] || option;
            if (source.has_key("background-mode") && settings.get_string("background-mode") === "spanned")
                option = "spanned";
        }
        uri = uri || settings.get_string("picture-uri");
        if (option === "none" || !uri.startsWith("file://"))
            return null;
        let path = decodeURIComponent(uri.slice(7));
        let info = Gio.File.new_for_path(path).query_info("time::modified", Gio.FileQueryInfoFlags.NONE, null);
        let written = info.get_attribute_uint64("time::modified");
        let kept = pictures.get(path);
        if (!kept || kept[0] !== written) {
            if (pictures.size > 3)
                pictures.clear();
            pictures.set(path, kept = [written, GdkPixbuf.Pixbuf.new_from_file_at_size(path, 640, 640)]);
        }
        let pb = kept[1], pw = pb.get_width(), ph = pb.get_height();
        let [all, high] = global.display.get_size(), monitor = {x: 0, y: 0, width: all, height: high};     // one picture across all screens
        if (option !== "spanned")
            monitor = global.display.get_monitor_geometry(screen);
        let k = option === "centered" ? 1 : option === "scaled" ? Math.min(monitor.width / pw, monitor.height / ph)
                                                                : Math.max(monitor.width / pw, monitor.height / ph);
        let left = (monitor.width - pw * k) / 2, top = (monitor.height - ph * k) / 2;
        let data = pb.get_pixels(), stride = pb.get_rowstride(), n = pb.get_n_channels(), total = 0, count = 0;
        for (let j = 0; j < 8; j++) {
            for (let i = 0; i < 16; i++) {
                let u = Math.floor((x - monitor.x + w * (i + 0.5) / 16 - left) / k);
                let v = Math.floor((y - monitor.y + h * (j + 0.5) / 8 - top) / k);
                if (u >= 0 && u < pw && v >= 0 && v < ph) {
                    let o = v * stride + u * n;
                    total += 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
                    count++;
                }
            }
        }
        return count ? total / count / 255 : null;
    } catch (e) {
        global.logError(e);
        return null;
    }
}

// How light the screen is there, windows and all, 0 to 1. On X only; null when it cannot be told.
function screenLight(x, y, w, h) {
    if (Meta.is_wayland_compositor())
        return null;
    try {
        let Gdk = imports.gi.Gdk, all = global.display.get_size();
        x = Math.max(0, Math.round(x));
        y = Math.max(0, Math.round(y));
        w = Math.min(all[0] - x, Math.round(w));
        h = Math.min(all[1] - y, Math.round(h));
        let unit = Gdk.get_default_root_window().get_scale_factor();
        let shot = Gdk.pixbuf_get_from_window(Gdk.get_default_root_window(), Math.floor(x / unit), Math.floor(y / unit), Math.floor(w / unit), Math.floor(h / unit));
        let small = shot.scale_simple(24, 12, GdkPixbuf.InterpType.BILINEAR), data = small.get_pixels(), total = 0;
        let stride = small.get_rowstride(), n = small.get_n_channels();
        for (let j = 0; j < 12; j++)
            for (let i = 0; i < 24; i++) {
                let o = j * stride + i * n;
                total += 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
            }
        return total / 288 / 255;
    } catch (e) {
        global.logError(e);
        return null;
    }
}

// ---- Liquid Glass is decoration: it gives way to Solid on a battery that is low or saved, where the graphics card does
// not do the drawing, and for whoever asked for more contrast. changed() is called when that turns, and with true when
// the look set in MacMint Settings is another.
var Rest = class {
    constructor(changed) {
        this.changed = changed;
        this.proxies = {};
        this.signals = [];
        this.stop = new Gio.Cancellable();
        let system = (key, name, path, face) => Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM,
            Gio.DBusProxyFlags.DO_NOT_AUTO_START_AT_CONSTRUCTION | Gio.DBusProxyFlags.DO_NOT_CONNECT_SIGNALS, null,
            name, path, face, this.stop, (source, result) => {
                try {
                    this.proxies[key] = Gio.DBusProxy.new_for_bus_finish(result);
                } catch (e) {               // no such service here
                    return;
                }
                this.listen(this.proxies[key], "g-properties-changed");
                this.look();
            });
        system("power", "org.freedesktop.UPower", "/org/freedesktop/UPower", "org.freedesktop.UPower");
        system("battery", "org.freedesktop.UPower", "/org/freedesktop/UPower/devices/DisplayDevice", "org.freedesktop.UPower.Device");
        system("profile", "net.hadess.PowerProfiles", "/net/hadess/PowerProfiles", "net.hadess.PowerProfiles");
        let settings = (id, key) => {
            let schema = Gio.SettingsSchemaSource.get_default().lookup(id, true);
            if (!schema || !schema.has_key(key))
                return null;
            let s = new Gio.Settings({schema_id: id});
            this.listen(s, "changed::" + key);
            return s;
        };
        this.contrast = settings("org.gnome.desktop.a11y.interface", "high-contrast");
        this.theme = settings("org.cinnamon.desktop.interface", "gtk-theme");
        this.due = this.reason();
        this.file = Gio.File.new_for_path(COMMON).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.file.connect("changed", () => {
            let before = JSON.stringify(common);
            if (JSON.stringify(readCommon()) !== before || before !== this.known)
                this.changed(true);
            this.known = JSON.stringify(common);
        });
        this.known = JSON.stringify(common || readCommon());
    }

    listen(object, signal) {
        this.signals.push([object, object.connect(signal, () => this.look())]);
    }

    reason() {
        let read = (key, property) => {
            let v = this.proxies[key] && this.proxies[key].get_cached_property(property);
            return v ? v.recursiveUnpack() : null;
        };
        if (Main.software_rendering && !GLib.getenv("MACMINT_GLASS"))
            return "software";
        if (this.contrast && this.contrast.get_boolean("high-contrast") || this.theme && /high-?contrast/i.test(this.theme.get_string("gtk-theme")))
            return "contrast";
        if (read("profile", "ActiveProfile") === "power-saver")
            return "saver";
        if (read("power", "OnBattery") && read("battery", "Percentage") !== null && read("battery", "Percentage") <= 20)
            return "battery";
        return "";
    }

    look() {
        let now = this.reason();
        if (now === this.due)
            return;
        this.due = now;
        this.changed();
    }

    end() {
        this.stop.cancel();
        this.file.cancel();
        for (let [object, id] of this.signals)
            object.disconnect(id);
        this.signals = [];
    }
};

if (typeof module !== "undefined" && module)        // Cinnamon 6.6 reads this, 6.8 the names above
    module.exports = {MIST, clean, follows, mistOf, frosted, brightness, screenLight, rounded, soften, calm, Pane, Rest};
