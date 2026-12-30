// MacMint desklets: one desklet, several kinds. Which kind an instance is, and its options, are in
// ~/.config/macmint/desklets.json, which MacMint Settings writes (and this file, when an edge is dragged).
const Cairo = imports.cairo;
const Cinnamon = imports.gi.Cinnamon;
const Clutter = imports.gi.Clutter;
const Gdk = imports.gi.Gdk;
const GdkPixbuf = imports.gi.GdkPixbuf;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const GObject = imports.gi.GObject;
const Pango = imports.gi.Pango;
const PangoCairo = imports.gi.PangoCairo;
const St = imports.gi.St;
const Desklet = imports.ui.desklet;
const PopupMenu = imports.ui.popupMenu;
const Util = imports.misc.util;
const DeskletManager = imports.ui.deskletManager;
const Main = imports.ui.main;

const ALL = new Set();              // every MacMint desklet on the desktop, for lining them up

const CONF = GLib.build_filenamev([GLib.get_user_config_dir(), "macmint"]);
const STORE = GLib.build_filenamev([CONF, "desklets.json"]);
const OLD_SIZES = {s: 0.8, m: 1, l: 1.35};
const MARGIN = 26;                  // room round a card for its shadow: the same at every size, so cards line up
const GAP = 16, NEAR = 22;          // between cards set side by side; how close counts as meant
// The materials, by the names every app of the family uses. The keys in desklets.json are older than the names:
// card = Solid, glass = Frosted (what is behind is blurred), liquid = Glass (clear, bent at the edge), clear = Clear
const LOOKS = ["card", "glass", "liquid", "clear"];
const TINTS = {glass: 58, liquid: 0};       // % of the theme's own white or black over it, until it is set
const WORDS = {
    en: {lumi: "Open with Lumi", folder: "Show in folder", wallpaper: "Set as wallpaper", choose: "Choose a place in MacMint Settings", feels: "Feels like", today: "Today", quiet: "Nothing playing", open: "Open this picture", fetching: "Fetching the album…",
         sky: ["Clear", "Partly cloudy", "Cloudy", "Fog", "Drizzle", "Rain", "Snow", "Thunderstorm"]},
    vi: {lumi: "Mở với Lumi", folder: "Mở thư mục chứa ảnh", wallpaper: "Đặt làm hình nền", choose: "Chọn nơi trong MacMint Settings", feels: "Cảm giác", today: "Nay", quiet: "Không có gì đang phát", open: "Mở ảnh này", fetching: "Đang tải album…",
         sky: ["Trời quang", "Ít mây", "Nhiều mây", "Sương mù", "Mưa phùn", "Mưa", "Tuyết", "Dông"]},
    ja: {lumi: "Lumi で開く", folder: "フォルダーで表示", wallpaper: "壁紙に設定", choose: "MacMint Settings で場所を選択", feels: "体感", today: "今日", quiet: "再生していません", open: "この写真を開く", fetching: "アルバムを取得中…",
         sky: ["快晴", "晴れ時々曇り", "曇り", "霧", "霧雨", "雨", "雪", "雷雨"]},
    zh: {lumi: "用 Lumi 打开", folder: "在文件夹中显示", wallpaper: "设为壁纸", choose: "请在 MacMint Settings 中选择地点", feels: "体感", today: "今天", quiet: "未在播放", open: "打开这张图片", fetching: "正在获取相册…",
         sky: ["晴", "多云", "阴", "雾", "毛毛雨", "雨", "雪", "雷雨"]},
    ko: {lumi: "Lumi로 열기", folder: "폴더에서 보기", wallpaper: "배경화면으로 설정", choose: "MacMint Settings에서 위치를 선택하세요", feels: "체감", today: "오늘", quiet: "재생 중인 항목 없음", open: "이 사진 열기", fetching: "앨범 가져오는 중…",
         sky: ["맑음", "구름 조금", "흐림", "안개", "이슬비", "비", "눈", "뇌우"]},
};

function words() {
    return WORDS[(GLib.get_language_names()[0] || "en").slice(0, 2)] || WORDS.en;
}

function readJSON(path) {
    try {
        let [ok, data] = GLib.file_get_contents(path);
        return ok ? JSON.parse(imports.byteArray.toString(data)) : {};
    } catch (e) {
        return {};
    }
}

function readFile(path) {
    try {
        let [ok, data] = GLib.file_get_contents(path);
        return ok ? imports.byteArray.toString(data) : "";
    } catch (e) {
        return "";
    }
}

// ---- Glass and Frosted: a live copy of the wallpaper (a video one too) under the card, and what a pane does to it.
// Cinnamon.GLSLEffect, not Clutter.ShaderEffect: that one never frees its pictures.
const PANE = `
uniform float card_w; uniform float card_h; uniform float corner; uniform float power;
// The picture an effect is given is up to three pixels larger than the actor, two of them before it
vec2 dot_size() { return vec2(abs(dFdx(cogl_tex_coord_in[0].x)), abs(dFdy(cogl_tex_coord_in[0].y))); }
vec2 on_card(vec2 one) { return cogl_tex_coord_in[0].xy / one - vec2(2.0); }
vec4 seen(vec2 at, vec2 one) {
    at = clamp(at, vec2(1.0), vec2(card_w, card_h) - 1.0);
    return texture2D(cogl_sampler0, (at + 2.0) * one);
}
// how far outside the card's edge (inside: below zero), and which way the edge faces
float reach(vec2 p, out vec2 way) {
    vec2 a = abs(p), half_size = vec2(card_w, card_h) * 0.5, q = a - (half_size - corner);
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
`;
const BLUR = PANE + `
uniform float step_x; uniform float step_y; uniform float last; uniform float tint; uniform float shade;
void pane() {
    vec2 one = dot_size(), at = on_card(one), way;
    vec3 sum = vec3(0.0); float all = 0.0;
    for (int i = -12; i <= 12; i++) {
        float w = exp(-float(i * i) / 60.0);
        sum += seen(at + vec2(step_x, step_y) * float(i), one).rgb * w; all += w;
    }
    vec3 c = sum / all; float cover = 1.0;
    if (last > 0.5) {
        c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.2);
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
                if (this.fresh)
                    for (let name in this.values)
                        this.set_uniform_float(this.get_uniform_location(name), 1, [this.values[name]]);
                this.fresh = false;
                super.vfunc_paint_target(...rest);
            }
        });
    }
    return new PaneEffects[source]();
}

// the wallpaper, and MacMint's video wallpaper, which is a window
function wallpapers() {
    let still = global.get_background_actors ? global.get_background_actors() : [global.background_actor];
    let film = global.get_window_actors().filter(isFilm);
    return still.concat(film).filter(a => a);
}

function isFilm(actor) {
    return String(actor.meta_window && actor.meta_window.get_wm_class()).toLowerCase() === "macmintlivewall";
}

function rgb(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function rgba(colour, alpha) {
    return `rgba(${rgb(colour).map(v => Math.round(v * 255)).join(",")},${alpha})`;
}

// the Frame theme's own colours when it is on, else light or dark with the accent; and the corners chosen
function theme() {
    let own = readJSON(GLib.build_filenamev([CONF, "config.json"]));
    let palette = own.preset === "frame" ?
        readJSON(GLib.build_filenamev([GLib.get_user_config_dir(), "framedeck", "palette.json"])) : {};
    let dark = own.mode === "dark";
    let c = palette.surface ?
        {surface: palette.surface, raised: palette.raised, soft: palette.soft, text: palette.text, dim: palette.dim,
         accent: palette.accent, on: palette.on_accent, dark: palette.mode === "dark"} :
        {surface: dark ? "#1c1c1f" : "#f2f2f5", raised: dark ? "#2a2a2f" : "#ffffff", soft: dark ? "#3a3a40" : "#d8d8de",
         text: dark ? "#f4f4f6" : "#1d1d1f", dim: dark ? "#a0a0a8" : "#6b6b73",
         accent: /^#[0-9a-f]{6}$/i.test(own.accent) ? own.accent : "#0a84ff", on: "#ffffff", dark: dark};
    c.squircle = own.squircle !== false;
    c.radius = Number.isFinite(own.corner_radius) ? Math.max(0, Math.min(40, own.corner_radius)) : 20;
    return c;
}

// a rectangle with round corners, or with the continuous corners of a squircle (as WaveDock and Media Deck draw them)
function shapePath(cr, x, y, w, h, radius, squircle) {
    let r = Math.max(0, Math.min(radius * (squircle ? 1.5 : 1), w / 2, h / 2));
    let e = squircle ? 2 / 3 : 1;
    cr.newSubPath();
    for (let [cx, cy, sx, sy, back] of [[x + w - r, y + r, 1, -1, true], [x + w - r, y + h - r, 1, 1, false],
                                        [x + r, y + h - r, -1, 1, true], [x + r, y + r, -1, -1, false]]) {
        for (let i = 0; i <= 14; i++) {
            let t = Math.PI / 2 * (back ? 1 - i / 14 : i / 14);
            cr.lineTo(cx + sx * r * Math.pow(Math.max(0, Math.cos(t)), e), cy + sy * r * Math.pow(Math.max(0, Math.sin(t)), e));
        }
    }
    cr.closePath();
}

// how bright is the wallpaper under a rectangle of the screen (0..1), or null when it cannot be told
let picture = null;         // [path, time written, pixbuf]
function brightness(x, y, w, h) {
    try {
        let source = Gio.SettingsSchemaSource.get_default().lookup("org.cinnamon.desktop.background", true);
        if (!source)
            return null;
        let settings = new Gio.Settings({schema_id: "org.cinnamon.desktop.background"});
        let option = settings.get_string("picture-options"), uri = "";
        if (source.has_key("picture-uri-list")) {          // Cinnamon 6.8
            let listed = settings.get_value("picture-uri-list").recursiveUnpack();
            uri = listed.length ? String(listed[0]["picture-uri"] || listed[0].uri || "") : "";
        }
        uri = uri || settings.get_string("picture-uri");
        if (option === "none" || !uri.startsWith("file://"))
            return null;
        let path = decodeURIComponent(uri.slice(7));
        let info = Gio.File.new_for_path(path).query_info("time::modified", Gio.FileQueryInfoFlags.NONE, null);
        let written = info.get_attribute_uint64("time::modified");
        if (!picture || picture[0] !== path || picture[1] !== written)
            picture = [path, written, GdkPixbuf.Pixbuf.new_from_file_at_size(path, 640, 640)];
        let pb = picture[2], pw = pb.get_width(), ph = pb.get_height();
        let monitor = global.display.get_monitor_geometry(global.display.get_primary_monitor());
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

// EXIF orientation 5 to 8: a camera held upright writes the picture lying down
function turnedSideways(path) {
    if (!/\.jpe?g$/i.test(path))
        return false;
    try {
        let stream = Gio.File.new_for_path(path).read(null);
        let head = stream.read_bytes(65536, null).get_data();
        stream.close(null);
        for (let at = 2; at + 12 < head.length;) {
            if (head[at] !== 0xff)
                return false;
            let length = head[at + 2] * 256 + head[at + 3];
            if (head[at + 1] === 0xe1 && head[at + 4] === 0x45 && head[at + 5] === 0x78) {
                let tiff = at + 10, little = head[tiff] === 0x49;
                let two = i => little ? head[i] + head[i + 1] * 256 : head[i] * 256 + head[i + 1];
                let four = i => little ? two(i) + two(i + 2) * 65536 : two(i) * 65536 + two(i + 2);
                let list = tiff + four(tiff + 4), count = two(list);
                for (let i = 0; i < count; i++)
                    if (two(list + 2 + 12 * i) === 0x0112)
                        return two(list + 10 + 12 * i) >= 5;
                return false;
            }
            at += 2 + length;
        }
    } catch (e) {
    }
    return false;
}

// an online album: macmint-album keeps its pictures in a folder, named after the link
const asked = new Map();
// an album's folder changes by itself, so its picture is copied first; a video wallpaper is stopped first
function asWallpaper(path) {
    if (/\/macmint\/albums\//.test(path)) {
        let kept = GLib.get_user_data_dir() + "/macmint/wallpapers";
        GLib.mkdir_with_parents(kept, 0o700);
        let copy = kept + "/" + GLib.path_get_basename(path);
        Gio.File.new_for_path(path).copy(Gio.File.new_for_path(copy), Gio.FileCopyFlags.OVERWRITE, null, null);
        path = copy;
    }
    let video = false;
    try {
        let [, data] = GLib.file_get_contents(GLib.get_user_config_dir() + "/macmint/livewall.json");
        video = !!JSON.parse(imports.byteArray.toString(data)).video;
    } catch (e) {
    }
    Gio.Subprocess.new(["sh", "-c", (video ? "macmint-livewall --off >/dev/null 2>&1; " : "") +
        "gsettings set org.cinnamon.desktop.background.slideshow slideshow-enabled false; " +
        'gsettings set org.cinnamon.desktop.background picture-uri "$1"', "sh", Gio.File.new_for_path(path).get_uri()],
        Gio.SubprocessFlags.NONE);
}

function albumFolder(link) {
    if (GLib.get_monotonic_time() - (asked.get(link) || -1e12) > 600e6) {
        asked.set(link, GLib.get_monotonic_time());
        try {
            Gio.Subprocess.new(["macmint-album", link], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
        }
    }
    return GLib.build_filenamev([GLib.get_user_cache_dir(), "macmint", "albums",
                                 GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, link, -1)]);
}

function pictures(source) {
    let files = [];
    let look = (folder, deeper) => {
        try {
            let list = folder.enumerate_children("standard::name,standard::type", Gio.FileQueryInfoFlags.NONE, null), info;
            while (files.length < 600 && (info = list.next_file(null))) {
                let name = info.get_name();
                if (name.startsWith("."))
                    continue;
                if (info.get_file_type() === Gio.FileType.DIRECTORY) {
                    if (deeper)
                        look(folder.get_child(name), false);
                } else if (/\.(jpe?g|png|webp|bmp)$/i.test(name)) {
                    files.push(folder.get_child(name).get_path());
                }
            }
            list.close(null);
        } catch (e) {
        }
    };
    if (GLib.file_test(source, GLib.FileTest.IS_DIR))
        look(Gio.File.new_for_path(source), true);
    else if (GLib.file_test(source, GLib.FileTest.EXISTS))
        files = [source];
    return files;
}

// Open-Meteo's weather codes: which of the eight skies of WORDS
function skyOf(code) {
    if (code === 0)
        return 0;
    if (code <= 2)
        return 1;
    if (code === 3)
        return 2;
    if (code <= 48)
        return 3;
    if (code >= 95)
        return 7;
    if ((code >= 71 && code <= 77) || code === 85 || code === 86)
        return 6;
    return code <= 57 ? 4 : 5;
}

// the sky in colour, drawn: the theme's symbolic icons are all one grey
function drawSky(cr, size, kind, day, ink) {
    let disc = (x, y, r) => {
        cr.newSubPath();
        cr.arc(x * size, y * size, r * size, 0, 2 * Math.PI);
    };
    let sun = (x, y, r) => {
        cr.setSourceRGBA(1, 0.76, 0.18, 1);
        disc(x, y, r);
        cr.fill();
        cr.setLineWidth(size * 0.055);
        cr.setLineCap(Cairo.LineCap.ROUND);
        for (let i = 0; i < 8; i++) {
            let a = i * Math.PI / 4;
            cr.moveTo((x + Math.cos(a) * r * 1.4) * size, (y + Math.sin(a) * r * 1.4) * size);
            cr.lineTo((x + Math.cos(a) * r * 1.75) * size, (y + Math.sin(a) * r * 1.75) * size);
            cr.stroke();
        }
    };
    let moon = (x, y, r) => {
        cr.setSourceRGBA(0.99, 0.86, 0.46, 1);
        cr.newSubPath();
        cr.arc(x * size, y * size, r * size, 0.35 * Math.PI, 1.65 * Math.PI);
        cr.arcNegative((x + r * 0.72) * size, y * size, r * 0.82 * size, 1.45 * Math.PI, 0.55 * Math.PI);
        cr.fill();
    };
    let cloud = (x, y, k, grey) => {
        let shade = new Cairo.LinearGradient(0, (y - 0.25 * k) * size, 0, (y + 0.2 * k) * size);
        shade.addColorStopRGBA(0, grey ? 0.82 : 1, grey ? 0.85 : 1, grey ? 0.9 : 1, 1);
        shade.addColorStopRGBA(1, grey ? 0.6 : 0.8, grey ? 0.65 : 0.85, grey ? 0.73 : 0.93, 1);
        cr.setSource(shade);
        disc(x - 0.2 * k, y + 0.04 * k, 0.16 * k);
        disc(x + 0.02 * k, y - 0.07 * k, 0.24 * k);
        disc(x + 0.24 * k, y + 0.05 * k, 0.15 * k);
        cr.rectangle((x - 0.2 * k) * size, (y + 0.04 * k) * size, 0.44 * k * size, 0.16 * k * size);
        cr.fill();
    };
    let body = day ? sun : moon;
    if (kind === 0) {
        body(0.5, 0.5, 0.26);
    } else if (kind === 1) {
        body(0.64, 0.35, 0.19);
        cloud(0.43, 0.62, 1, false);
    } else if (kind === 2) {
        cloud(0.62, 0.38, 0.8, true);
        cloud(0.44, 0.6, 1.05, false);
    } else if (kind === 3) {
        cloud(0.5, 0.36, 0.95, true);
        cr.setSourceRGBA(...rgb(ink), 0.6);
        cr.setLineWidth(size * 0.06);
        cr.setLineCap(Cairo.LineCap.ROUND);
        for (let [y, a, b] of [[0.68, 0.2, 0.74], [0.82, 0.3, 0.84]]) {
            cr.moveTo(a * size, y * size);
            cr.lineTo(b * size, y * size);
            cr.stroke();
        }
    } else {
        cloud(0.5, 0.4, 1.05, kind === 5 || kind === 7);
        cr.setLineCap(Cairo.LineCap.ROUND);
        if (kind === 6) {
            cr.setSourceRGBA(0.66, 0.86, 1, 1);
            for (let [x, y] of [[0.32, 0.74], [0.5, 0.86], [0.68, 0.74]]) {
                disc(x, y, 0.045);
                cr.fill();
            }
        } else if (kind === 7) {
            cr.setSourceRGBA(1, 0.76, 0.18, 1);
            cr.moveTo(0.54 * size, 0.58 * size);
            for (let [x, y] of [[0.4, 0.78], [0.5, 0.78], [0.44, 0.96], [0.64, 0.72], [0.53, 0.72], [0.62, 0.58]])
                cr.lineTo(x * size, y * size);
            cr.fill();
        } else {
            cr.setSourceRGBA(0.29, 0.66, 1, 1);
            cr.setLineWidth(size * (kind === 4 ? 0.045 : 0.065));
            for (let x of [0.34, 0.5, 0.66]) {
                cr.moveTo(x * size, 0.7 * size);
                cr.lineTo((x - 0.07) * size, (kind === 4 ? 0.8 : 0.9) * size);
                cr.stroke();
            }
        }
    }
}

// Cinnamon keeps the code it loaded first. Settings reads here which one that is, to tell when a restart is due
let noted = false;
function noteVersion(folder) {
    if (noted)
        return;
    noted = true;
    try {
        let [, code] = GLib.file_get_contents(folder + "/desklet.js");
        GLib.file_set_contents(GLib.get_user_runtime_dir() + "/macmint-desklet-running",
                               GLib.compute_checksum_for_data(GLib.ChecksumType.MD5, code));
    } catch (e) {
        global.logError(e);
    }
}

class MacMintDesklet extends Desklet.Desklet {
    constructor(metadata, id) {
        super(metadata, id);
        this.id = String(id);
        noteVersion(metadata.path);
        this.setHeader("MacMint");
        this.timer = this.pending = this.look_timer = this.resizing = 0;
        this.signals = [];
        this.monitors = [];
        for (let path of [STORE, GLib.build_filenamev([CONF, "config.json"]),
                          GLib.build_filenamev([GLib.get_user_config_dir(), "framedeck", "palette.json"])]) {
            let monitor = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
            monitor.connect("changed", () => this.soon());
            this.monitors.push(monitor);
        }
        // the letters of a clear or glass card follow what is behind it: moved, or another wallpaper
        for (let way of ["notify::x", "notify::y"])
            this.watch(this.actor, way, () => {
                this.placePane();
                this.lookSoon();
            });
        this.watch(Main.layoutManager, "monitors-changed", () => this.fillPane());
        this.watch(global.window_manager, "map", (wm, actor) => {
            if (isFilm(actor))
                this.fillPane();
        });
        this.watch(new Gio.Settings({schema_id: "org.cinnamon.desktop.background"}), "changed", () => this.lookSoon());
        this.look_every = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 20, () => {
            this.lookBehind();
            return GLib.SOURCE_CONTINUE;
        });
        let item = new PopupMenu.PopupMenuItem("MacMint Settings…");
        item.connect("activate", () => Util.spawnCommandLine("macmint-settings --desklets"));
        this._menu.addMenuItem(item);
        let lumi = Gio.DesktopAppInfo.new("io.github.papersciencemind.Lumi.desktop");
        let first = null;
        if (lumi) {                     // our own picture app, at the very top
            first = new PopupMenu.PopupMenuItem(words().lumi);
            first.connect("activate", () => {
                if (this.files && this.files.length)
                    lumi.launch([Gio.File.new_for_path(this.files[this.at])], global.create_app_launch_context());
            });
            this._menu.addMenuItem(first, 0);
        }
        let open = new PopupMenu.PopupMenuItem(words().open);
        open.connect("activate", () => {
            if (this.type === "photo" && this.files && this.files.length)
                Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(this.files[this.at]).get_uri(), null);
        });
        this._menu.addMenuItem(open);
        let folder = new PopupMenu.PopupMenuItem(words().folder);
        folder.connect("activate", () => {
            if (this.files && this.files.length)
                Gio.DBus.session.call("org.freedesktop.FileManager1", "/org/freedesktop/FileManager1",
                    "org.freedesktop.FileManager1", "ShowItems",
                    new GLib.Variant("(ass)", [[Gio.File.new_for_path(this.files[this.at]).get_uri()], ""]), null,
                    Gio.DBusCallFlags.NONE, -1, null, null);
        });
        this._menu.addMenuItem(folder);
        let wall = new PopupMenu.PopupMenuItem(words().wallpaper);
        wall.connect("activate", () => {
            if (this.files && this.files.length)
                asWallpaper(this.files[this.at]);
        });
        this._menu.addMenuItem(wall);
        this.watch(this._menu, "open-state-changed", () => {
            open.actor.visible = folder.actor.visible = wall.actor.visible = this.type === "photo";
            if (first)
                first.actor.visible = this.type === "photo";
        });
        ALL.add(this);
        this.build();
        if (this._draggable)
            this.watch(this._draggable, "drag-end", () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this.align();
                return GLib.SOURCE_REMOVE;
            }));
    }

    edge() {
        return Math.round(MARGIN * this.s);
    }

    // the card itself on the screen, without the room for its shadow
    rect() {
        let [ax, ay] = this.actor.get_position();
        let [tx, ty] = this.actor.get_transformed_position();
        let [bx, by] = this.back.get_transformed_position();
        return {x: Math.round(ax + bx - tx) + this.edge(), y: Math.round(ay + by - ty) + this.edge(),
                w: this.px(this.w), h: this.px(this.h)};
    }

    others() {
        return [...ALL].filter(d => d !== this && !d.gone && d.back).map(d => d.rect());
    }

    // dropped near another card or a side of the screen: set in line with it
    align() {
        if (this.gone || !global.settings.get_boolean("desklet-snap"))
            return;
        let me = this.rect(), gap = Math.round(GAP * this.s);
        // Cinnamon's own grid has already moved the drop by up to one of its steps: reach past that
        let near = Math.max(NEAR, global.settings.get_int("desklet-snap-interval") + 6) * this.s;
        let screen = global.display.get_current_monitor();
        let area = global.display.get_monitor_geometry(screen);
        let xs = [area.x + gap, area.x + area.width - gap - me.w], ys = [area.y + area.height - gap - me.h];
        for (let o of this.others()) {
            xs.push(o.x, o.x + o.w - me.w, o.x + o.w + gap, o.x - gap - me.w);
            ys.push(o.y, o.y + o.h - me.h, o.y + o.h + gap, o.y - gap - me.h);
        }
        let shift = (from, to) => to.reduce((best, v) =>
            Math.abs(v - from) <= near && (!best || Math.abs(v - from) < Math.abs(best)) ? v - from : best, 0);
        let dx = shift(me.x, xs), dy = shift(me.y, ys);
        if (dx || dy)
            this.place(Math.round(this.actor.x + dx), Math.round(this.actor.y + dy));
    }

    place(x, y) {
        this.actor.set_position(x, y);
        // Cinnamon loads a desklet anew when its saved place differs from what it remembers: tell it first
        for (let known of DeskletManager.definitions || [])
            if (String(known.desklet_id) === this.id && known.uuid === this.metadata.uuid)
                known.x = x, known.y = y;
        let list = global.settings.get_strv("enabled-desklets").map(entry => {
            let parts = entry.split(":");
            return parts[0] === this.metadata.uuid && parts[1] === this.id ? [parts[0], parts[1], x, y].join(":") : entry;
        });
        global.settings.set_strv("enabled-desklets", list);
    }

    watch(object, signal, callback) {
        this.signals.push([object, object.connect(signal, callback)]);
    }

    on_desklet_removed() {
        this.gone = true;
        ALL.delete(this);
        for (let name of ["timer", "pending", "look_timer", "look_every", "resizing"])
            if (this[name])
                GLib.source_remove(this[name]);
        this.timer = this.pending = this.look_timer = this.look_every = this.resizing = 0;
        for (let [object, id] of this.signals)
            object.disconnect(id);
        this.signals = [];
        for (let monitor of this.monitors)
            monitor.cancel();
        this.dropPane();
    }

    // several files change at once: build once, and only if something that shows has changed
    soon() {
        if (this.pending || this.gone)
            return;
        this.pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this.pending = 0;
            if (!this.resizing && JSON.stringify([this.options(), theme()]) !== this.built && !this.restyle())
                this.build();
            return GLib.SOURCE_REMOVE;
        });
    }

    // A picture frame whose corners or frame changed only needs painting again: building it anew
    // would drop the picture and load it once more, which jumps at every step of a slider.
    restyle() {
        if (this.type !== "photo" || !this.art || !this.shot)
            return false;
        let o = this.options(), c = theme();
        let rest = (options, look) => {
            let other = Object.assign({}, options);
            for (let key of ["corner", "round", "border", "border_color", "framed"])
                delete other[key];
            return JSON.stringify([other, look]);
        };
        if (rest(o, c) !== rest(this.o, this.c))
            return false;
        this.o = o;
        this.built = JSON.stringify([o, c]);
        this.fit(this.shot[0] + 2 * this.border(), this.shot[1] + 2 * this.border());
        this.back.queue_repaint();
        return true;
    }

    lookSoon() {
        if (this.look_timer || this.gone)
            return;
        this.look_timer = GLib.timeout_add(GLib.PRIORITY_LOW, 350, () => {
            this.look_timer = 0;
            this.lookBehind();
            return GLib.SOURCE_REMOVE;
        });
    }

    // ---- the pane of Glass and Frosted
    dropPane() {
        if (this.pane)
            this.pane.destroy();
        this.pane = this.copies = null;
    }

    makePane() {
        this.dropPane();
        this.effects = [];
        if (this.type === "photo" || (this.look !== "glass" && this.look !== "liquid"))
            return;
        try {
            let layer = () => {
                let a = new Clutter.Actor();
                a.set_clip_to_allocation(true);         // else the effects work on the whole wallpaper
                return a;
            };
            let sources = this.look === "liquid" ? [LENS] : [BLUR, BLUR];
            let effects = sources.map(paneEffect);
            if (effects.includes(null))
                return;
            let outer = layer(), inner = sources.length > 1 ? layer() : outer;
            if (inner !== outer)
                outer.add_child(inner);
            inner.add_effect(effects[0]);
            if (inner !== outer)
                outer.add_effect(effects[1]);
            this.pane = outer;
            this.copies = inner;
            this.effects = effects;
            this.root.insert_child_at_index(outer, 0);
            this.fillPane();
        } catch (e) {
            global.logError(e);
            this.pane = this.copies = null;
        }
    }

    fillPane() {
        if (!this.pane || this.gone)
            return;
        for (let child of this.copies.get_children())
            if (child.from)
                child.destroy();
        for (let source of wallpapers()) {
            let copy = new Clutter.Clone({source: source});
            copy.from = source;
            let id = source.connect("destroy", () => {      // a video wallpaper that is stopped
                copy.from = null;
                copy.destroy();
            });
            copy.connect("destroy", () => {
                if (copy.from)
                    copy.from.disconnect(id);
                copy.from = null;
            });
            this.copies.add_child(copy);
        }
        this.placePane();
    }

    placePane() {
        if (!this.pane || this.gone)
            return;
        let [x, y] = this.actor.get_position(), m = this.edge();
        for (let copy of this.copies.get_children())
            if (copy.from)
                copy.set_position(copy.from.x - x - m, copy.from.y - y - m);
    }

    sizePane(r) {
        if (!this.pane)
            return;
        let w = this.px(this.w), h = this.px(this.h), m = this.edge();
        for (let a of new Set([this.pane, this.copies]))
            a.set_size(w, h);
        this.pane.set_position(m, m);
        let half = Math.min(w, h) / 2;
        let all = {card_w: w, card_h: h, corner: Math.max(1, Math.min(half, r * (this.c.squircle ? 1.5 : 1))),
                   power: this.c.squircle ? 3 : 2, tint: this.tint, shade: this.shadeOf()};
        if (this.look === "liquid") {
            this.effects[0].give(Object.assign(all, {band: Math.min(half * 0.5, this.px(20)), white: this.onDark ? 1 : 0}));
        } else {
            let step = 1.9 * this.k * this.s;
            this.effects[0].give(Object.assign({}, all, {step_x: step, step_y: 0, last: 0}));
            this.effects[1].give(Object.assign({}, all, {step_x: 0, step_y: step, last: 1}));
        }
    }

    // the tint of Frosted is the theme's own; the one of Glass deepens what the letters need
    shadeOf() {
        return this.look === "liquid" ? (this.onDark ? 0.08 : 0.98) : this.c.dark ? 0.11 : 0.96;
    }

    corner() {
        let square = this.type === "photo" && this.o.round === false;
        // the picture frame may have a corner size of its own; until it does, it follows MacMint's
        let own = this.type === "photo" && Number.isFinite(this.o.corner);
        let level = own ? Math.max(0, Math.min(40, this.o.corner)) : this.c.radius;
        return square || !level ? 0 : this.px(own ? level * 1.3 : Math.max(level * 1.3, 10));
    }

    // white letters or black ones: what is behind, with the glass's tint over it
    darkBehind() {
        let c = this.c;
        let [x, y] = this.actor.get_position();
        let behind = brightness(x + this.edge(), y + this.edge(), this.px(this.w), this.px(this.h));
        if (behind === null)
            return c.dark;
        let tint = this.look === "glass" ? this.tint : 0;
        return behind * (1 - tint) + (c.dark ? 0.11 : 0.96) * tint < (this.look === "glass" ? 0.48 : 0.58);     // on an even grey black reads better
    }

    lookBehind() {
        if (!this.gone && !this.resizing && this.look !== "card" && this.type !== "photo" && this.darkBehind() !== this.onDark)
            this.build();
    }

    options() {
        let items = readJSON(STORE).items || {};
        return items[this.id] || {type: "clock"};
    }

    every(seconds, callback) {
        if (this.timer)
            GLib.source_remove(this.timer);
        this.timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            callback();
            return GLib.SOURCE_CONTINUE;
        });
    }

    build() {
        if (this.timer)
            GLib.source_remove(this.timer);
        this.timer = 0;
        let o = this.options(), c = theme();
        this.built = JSON.stringify([o, c]);
        this.o = o;
        this.c = c;
        this.k = Math.max(0.5, Math.min(2.5, Number.isFinite(o.scale) ? o.scale : OLD_SIZES[o.size] || 1));
        this.s = global.ui_scale;
        // each kind: how it is drawn, and its size before scaling
        let kinds = {clock: ["clockFace", 320, 190], analog: ["analogFace", 230, 230], calendar: ["calendarFace", 290, 300],
                     system: ["systemFace", 350, 180], weather: ["weatherFace", 340, 336], photo: ["photoFace", 320, 220],
                     note: ["noteFace", 300, 150], media: ["mediaFace", 380, 150]};
        this.type = kinds[o.type] ? o.type : "clock";
        let [face, w, h] = kinds[this.type];
        this.w = w;
        this.h = h;
        this.look = LOOKS.indexOf(o.look) >= 0 ? o.look : "card";
        this.tint = Math.max(0, Math.min(100, Number.isFinite(o.tint) ? o.tint : TINTS[this.look] || 0)) / 100;
        this.art = null;

        let look = this.look === "card" || this.type === "photo" ? null : this.darkBehind();
        this.onDark = look;
        this.ink = look === null ? c.text : look ? "#ffffff" : "#1c1c1e";
        this.faint = look === null ? c.dim : this.ink;
        this.faintness = look === null ? 1 : this.look === "liquid" ? 0.88 : 0.72;
        this.shade = look === null ? "" : look ? " text-shadow: 0px 1px 3px rgba(0,0,0,0.6);"
                                               : " text-shadow: 0px 1px 2px rgba(255,255,255,0.7);";

        this.root = new St.Widget({reactive: true, track_hover: true});
        this.back = new St.DrawingArea();
        this.back.connect("repaint", () => this.paintBack());
        this.root.add_child(this.back);
        this.box = new St.BoxLayout({vertical: true});
        this.makePane();
        this.holder = new St.Bin({child: this.box, x_fill: true, y_fill: false, y_align: St.Align.MIDDLE});
        this.root.add_child(this.holder);
        this.setContent(this.root);
        this.handles();
        this.fit(this.w, this.h);
        this[face]();
    }

    // the card's size, in the units before scaling
    fit(w, h) {
        this.w = w;
        this.h = h;
        let W = this.px(w) + 2 * this.edge(), H = this.px(h) + 2 * this.edge();
        this.root.set_size(W, H);
        this.back.set_size(W, H);
        this.back.queue_repaint();
        this.sizePane(this.corner());
        this.holder.set_position(this.edge(), this.edge());
        this.holder.set_size(this.px(w), this.px(h));
        let [right, bottom, corner] = this.grips;
        right.set_position((this.edge() + this.px(w)) - 8 * this.s, (this.edge() + this.px(20)));
        right.set_size(16 * this.s, this.px(h - 40));
        bottom.set_position((this.edge() + this.px(20)), (this.edge() + this.px(h)) - 8 * this.s);
        bottom.set_size(this.px(w - 40), 16 * this.s);
        corner.set_position((this.edge() + this.px(w)) - 26 * this.s, (this.edge() + this.px(h)) - 26 * this.s);
        corner.set_size(30 * this.s, 30 * this.s);
    }

    paintBack() {
        let cr = this.back.get_context();
        let [W, H] = this.back.get_surface_size();
        let c = this.c, m = this.edge(), w = this.px(this.w), h = this.px(this.h);
        let r = this.corner();
        let outline = (inset) => shapePath(cr, m + inset, m + inset, w - 2 * inset, h - 2 * inset, Math.max(0, r - inset), c.squircle);
        if (this.look !== "clear" || this.type === "photo") {
            cr.save();                  // the shadow stays outside the card, or it would show through the glass
            cr.setFillRule(Cairo.FillRule.EVEN_ODD);
            cr.rectangle(0, 0, W, H);
            outline(0);
            cr.clip();
            for (let i = 1; i < 19; i++) {
                let grow = this.px(i);
                shapePath(cr, m - grow, m - grow + this.px(6), w + 2 * grow, h + 2 * grow, r + grow, c.squircle);
                cr.setSourceRGBA(0, 0, 0, (this.look === "card" || this.type === "photo" ? 0.02 : 0.014) * (1 - i / 19));
                cr.fill();
            }
            cr.restore();
        }
        if (this.type === "photo" && this.art) {
            let b = this.px(this.border()), inner = Math.max(0, r - b);
            if (b > 0) {
                cr.setSourceRGBA(...rgb(/^#[0-9a-f]{6}$/i.test(this.o.border_color) ? this.o.border_color : c.raised), 1);
                outline(0);
                cr.fill();
                inner = r ? Math.max(this.px(6), r - b) : 0;
            }
            cr.save();
            shapePath(cr, m + b, m + b, w - 2 * b, h - 2 * b, inner, c.squircle);
            cr.clip();
            Gdk.cairo_set_source_pixbuf(cr, this.art, m + (w - this.art.get_width()) / 2, m + (h - this.art.get_height()) / 2);
            cr.paint();
            cr.restore();
            outline(0.5);
            cr.setSourceRGBA(1, 1, 1, 0.22);
            cr.setLineWidth(1);
            cr.stroke();
        } else if (this.look === "card" || this.type === "photo") {
            let shade = new Cairo.LinearGradient(0, m, 0, m + h);
            let top = rgb(c.raised), bottom = rgb(c.surface);
            shade.addColorStopRGBA(0, top[0], top[1], top[2], 1);
            shade.addColorStopRGBA(1, bottom[0], bottom[1], bottom[2], 1);
            cr.setSource(shade);
            outline(0);
            cr.fill();
            outline(0.5);
            cr.setSourceRGBA(...rgb(c.text), 0.1);
            cr.setLineWidth(1);
            cr.stroke();
        } else if (this.look !== "clear") {
            if (!this.pane) {               // no effects here: only the tint
                cr.setSourceRGBA(...[0, 0, 0].fill(this.shadeOf()), Math.max(0.14, this.tint));
                outline(0);
                cr.fill();
            }
            // light along the top and bottom edges, fading down the sides
            let line = (inset, width, colour, stops) => {
                let g = new Cairo.LinearGradient(0, m, 0, m + h), turn = Math.min(0.3, r * 1.1 / h);
                for (let [at, a] of [[0, stops[0]], [turn, stops[1]], [0.5, stops[2]], [1 - turn, stops[1]], [1, stops[0]]])
                    g.addColorStopRGBA(at, ...colour, a);
                cr.setSource(g);
                outline(inset);
                cr.setLineWidth(width * this.s);
                cr.stroke();
            };
            if (this.look === "liquid") {
                line(-0.5, 1, [0, 0, 0], this.onDark ? [0.10, 0.20, 0.28] : [0.14, 0.20, 0.24]);
                line(1, 1.6, [1, 1, 1], [0.92, 0.40, 0.16]);
            } else {
                line(0.5, 1, this.onDark ? [1, 1, 1] : [0, 0, 0], this.onDark ? [0.30, 0.20, 0.14] : [0.10, 0.10, 0.10]);
            }
        }
        cr.$dispose();
    }

    // the right and bottom edges and the corner between them can be dragged to make the desklet larger or smaller
    handles() {
        this.grips = [["x", Cinnamon.Cursor ? Cinnamon.Cursor.RESIZE_RIGHT : null],
                      ["y", Cinnamon.Cursor ? Cinnamon.Cursor.RESIZE_BOTTOM : null],
                      ["xy", Cinnamon.Cursor ? Cinnamon.Cursor.RESIZE_BOTTOM_RIGHT : null]].map(([way, cursor]) => {
            let grip = way === "xy" ? new St.DrawingArea({reactive: true}) : new St.Widget({reactive: true});
            grip.connect("enter-event", () => {
                if (cursor !== null && cursor !== undefined && !this.locked())
                    global.set_cursor(cursor);
                return Clutter.EVENT_PROPAGATE;
            });
            grip.connect("leave-event", () => {
                if (!this.resizing)
                    global.unset_cursor();
                return Clutter.EVENT_PROPAGATE;
            });
            grip.connect("button-press-event", (actor, event) => {
                if (event.get_button() !== 1 || this.locked())
                    return Clutter.EVENT_PROPAGATE;
                this.drag(way);
                return Clutter.EVENT_STOP;          // not the start of moving the desklet
            });
            this.root.add_child(grip);
            return grip;
        });
        let corner = this.grips[2];
        corner.opacity = 0;
        corner.connect("repaint", () => {
            let cr = corner.get_context();
            let [w, h] = corner.get_surface_size();
            cr.setLineCap(Cairo.LineCap.ROUND);
            for (let [colour, width] of [["#000000", 5], ["#ffffff", 2.5]]) {
                cr.setSourceRGBA(...rgb(colour), colour === "#000000" ? 0.3 : 0.95);
                cr.setLineWidth(width * this.s);
                cr.arc(w * 0.28, h * 0.28, w * 0.46, 0.08 * Math.PI, 0.42 * Math.PI);
                cr.stroke();
            }
            cr.$dispose();
        });
        this.root.connect("notify::hover", () => corner.opacity = this.root.hover && !this.locked() ? 255 : 0);
    }

    locked() {
        return global.settings.get_boolean("lock-desklets");
    }

    drag(way) {
        let [x0, y0] = global.get_pointer();
        let start = this.k, width = this.px(this.w), height = this.px(this.h), k = start;
        let me = this.rect(), others = this.others(), near = 14 * this.s;
        // the card's top left corner stays where it is while the rest grows
        this.root.set_pivot_point(this.edge() / this.root.width, this.edge() / this.root.height);
        // the pointer is asked for: over the desktop's own window no events reach Cinnamon
        this.resizing = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            let [x, y, mods] = global.get_pointer();
            let dx = (width + x - x0) / width, dy = (height + y - y0) / height;
            k = start * (way === "x" ? dx : way === "y" ? dy : Math.max(dx, dy));
            if (global.settings.get_boolean("desklet-snap")) {
                // the size at which the right or the bottom edge meets that of another card
                let fits = [], reach = near;
                for (let o of others) {
                    if (way !== "y")
                        for (let right of [o.x + o.w, o.x - Math.round(GAP * this.s)])
                            fits.push([Math.abs(me.x + width * k / start - right), start * (right - me.x) / width]);
                    if (way !== "x")
                        for (let bottom of [o.y + o.h, o.y - Math.round(GAP * this.s)])
                            fits.push([Math.abs(me.y + height * k / start - bottom), start * (bottom - me.y) / height]);
                }
                for (let [off, fit] of fits)
                    if (off <= reach)
                        reach = off, k = fit;
            }
            k = Math.max(0.5, Math.min(2.5, k));
            this.root.set_scale(k / start, k / start);
            if (mods & Clutter.ModifierType.BUTTON1_MASK)
                return GLib.SOURCE_CONTINUE;
            this.resizing = 0;
            this.resized = GLib.get_monotonic_time();
            global.unset_cursor();
            this.keep({scale: Math.round(k * 1000) / 1000});
            this.build();
            return GLib.SOURCE_REMOVE;
        });
    }

    keep(change) {
        let data = readJSON(STORE);
        data.items = data.items || {};
        data.items[this.id] = Object.assign({type: this.type}, data.items[this.id], change);
        GLib.mkdir_with_parents(CONF, 0o700);
        GLib.file_set_contents(STORE, JSON.stringify(data));
    }

    text(words_, size, colour, weight, more) {
        let ink = colour || this.ink;
        let alpha = ink === this.faint && this.faintness < 1 ? this.faintness : 1;
        let label = new St.Label({text: words_, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
            style: `font-size: ${(size * this.k).toFixed(1)}px; color: ${rgba(ink, alpha)};` +
                   (weight ? ` font-weight: ${weight};` : "") + this.shade + (more || "")});
        label.clutter_text.ellipsize = 0;           // spaced-out letters are not cut short
        return label;
    }

    soft(size, more) {
        return this.text("", size, this.faint, null, more);
    }

    px(value) {
        return Math.round(value * this.k * this.s);
    }

    css(value) {
        return Math.round(value * this.k);
    }

    now() {
        return GLib.DateTime.new_now_local();
    }

    canvas(w, h, draw) {
        let area = new St.DrawingArea({width: this.px(w), height: this.px(h), y_align: Clutter.ActorAlign.CENTER});
        area.connect("repaint", () => {
            let cr = area.get_context();
            let [width, height] = area.get_surface_size();
            draw(cr, width, height);
            cr.$dispose();
        });
        return area;
    }

    row(pad) {
        return new St.BoxLayout({x_align: Clutter.ActorAlign.CENTER, style: pad ? `spacing: ${this.css(pad)}px;` : ""});
    }

    clockFace() {
        let day = this.text("", 15, this.c.accent, "bold", " letter-spacing: 2px;");
        let time = this.text("", 94, this.ink, "200");
        let date = this.text("", 17, this.faint);
        for (let label of [day, time, date])
            this.box.add_child(label);
        let tick = () => {
            let now = this.now();
            day.set_text(now.format("%A").toUpperCase());
            time.set_text(now.format(this.o.hours === "12" ? "%l:%M" : "%H:%M").trim());
            date.set_text(now.format("%e %B %Y").trim());
        };
        tick();
        this.every(5, tick);
    }

    analogFace() {
        let c = this.c, seconds = this.o.seconds === true;
        let area = this.canvas(206, 206, (cr, w, h) => {
            let r = Math.min(w, h) / 2, now = this.now();
            cr.translate(w / 2, h / 2);
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.setSourceRGBA(...rgb(this.ink), 0.06);
            cr.arc(0, 0, r - 1, 0, 2 * Math.PI);
            cr.fill();
            for (let i = 0; i < 60; i++) {
                let a = i * Math.PI / 30, long = i % 5 === 0;
                cr.setSourceRGBA(...rgb(this.ink), long ? 0.55 : 0.22);
                cr.setLineWidth(r * (long ? 0.018 : 0.01));
                cr.moveTo(Math.cos(a) * r * (long ? 0.89 : 0.92), Math.sin(a) * r * (long ? 0.89 : 0.92));
                cr.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95);
                cr.stroke();
            }
            let layout = PangoCairo.create_layout(cr);
            let font = Pango.FontDescription.from_string("Inter, Sans Medium");
            font.set_absolute_size(r * 0.15 * Pango.SCALE);
            layout.set_font_description(font);
            cr.setSourceRGBA(...rgb(this.ink), 0.92);
            for (let n = 1; n <= 12; n++) {
                let a = n * Math.PI / 6 - Math.PI / 2;
                layout.set_text(String(n), -1);
                let [tw, th] = layout.get_pixel_size();
                cr.moveTo(Math.cos(a) * r * 0.73 - tw / 2, Math.sin(a) * r * 0.73 - th / 2);
                PangoCairo.show_layout(cr, layout);
            }
            let hand = (turn, from, to, width, colour) => {
                let a = turn * 2 * Math.PI - Math.PI / 2;
                for (let [shadow, dy] of [[true, r * 0.018], [false, 0]]) {
                    cr.setSourceRGBA(...rgb(shadow ? "#000000" : colour), shadow ? 0.22 : 1);
                    cr.setLineWidth(width * r);
                    cr.moveTo(Math.cos(a) * from * r, Math.sin(a) * from * r + dy);
                    cr.lineTo(Math.cos(a) * to * r, Math.sin(a) * to * r + dy);
                    cr.stroke();
                }
            };
            let minutes = now.get_minute() + (seconds ? now.get_second() / 60 : 0);
            hand(((now.get_hour() % 12) + minutes / 60) / 12, -0.08, 0.46, 0.066, this.ink);
            hand(minutes / 60, -0.08, 0.68, 0.043, this.ink);
            if (seconds)
                hand(now.get_second() / 60, -0.18, 0.78, 0.017, c.accent);
            cr.setSourceRGBA(...rgb(c.accent), 1);
            cr.arc(0, 0, r * 0.052, 0, 2 * Math.PI);
            cr.fill();
            cr.setSourceRGBA(1, 1, 1, 1);
            cr.arc(0, 0, r * 0.018, 0, 2 * Math.PI);
            cr.fill();
        });
        area.x_align = Clutter.ActorAlign.CENTER;
        let line = this.row(0);
        line.add_child(area);
        this.box.add_child(line);
        this.every(seconds ? 1 : 5, () => area.queue_repaint());
    }

    calendarFace() {
        let c = this.c, day = -1;
        let draw = () => {
            let now = this.now();
            if (now.get_day_of_month() === day)
                return;
            day = now.get_day_of_month();
            this.box.destroy_all_children();
            let cell = this.px(36);
            let head = new St.BoxLayout({style: `padding: 0 ${this.css(28)}px ${this.css(10)}px ${this.css(28)}px;`});
            let month = now.format("%B");
            head.add_child(this.text(month.charAt(0).toUpperCase() + month.slice(1), 20, c.accent, "bold"));
            head.add_child(new St.Widget({x_expand: true}));
            head.add_child(this.text(now.format("%Y"), 16, this.faint));
            this.box.add_child(head);
            let line = null;
            let row = () => {
                line = this.row(0);
                this.box.add_child(line);
            };
            let put = (label, today) => {
                let holder = new St.Bin({width: cell, height: cell, child: label, x_align: St.Align.MIDDLE, y_align: St.Align.MIDDLE});
                if (today)
                    holder.set_style(`background-color: ${c.accent}; border-radius: ${this.css(c.squircle ? 13 : 18)}px;`);
                line.add_child(holder);
            };
            row();
            for (let i = 0; i < 7; i++)         // 2024-01-01 was a Monday
                put(this.text(GLib.DateTime.new_local(2024, 1, 1 + i, 12, 0, 0).format("%a").slice(0, 2), 11, this.faint, "bold"));
            let first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 12, 0, 0);
            let lead = first.get_day_of_week() - 1;
            let days = first.add_months(1).add_days(-1).get_day_of_month();
            for (let i = 0; i < Math.ceil((lead + days) / 7) * 7; i++) {
                if (i % 7 === 0)
                    row();
                let date = first.add_days(i - lead), today = i - lead + 1 === day;
                let outside = i < lead || i >= lead + days;
                let label = this.text(String(date.get_day_of_month()), 14, today ? c.on : (i % 7 > 4 ? this.faint : this.ink),
                                      today ? "bold" : null);
                if (outside)
                    label.opacity = 70;
                put(label, today);
            }
        };
        draw();
        this.every(30, draw);
    }

    systemFace() {
        let c = this.c, last = null, parts = {};
        let row = this.row(20);
        this.box.add_child(row);
        for (let [key, name, colour] of [["cpu", "CPU", c.accent], ["ram", "RAM", "#30d158"], ["disk", "DISK", "#ff9f0a"]]) {
            let part = parts[key] = {value: 0};
            let column = new St.BoxLayout({vertical: true, style: `spacing: ${this.css(3)}px;`});
            let ring = new St.Widget({width: this.px(86), height: this.px(86), layout_manager: new Clutter.BinLayout()});
            part.area = this.canvas(86, 86, (cr, w, h) => {
                cr.setLineWidth(w * 0.1);
                cr.setLineCap(Cairo.LineCap.ROUND);
                cr.setSourceRGBA(...rgb(colour), 0.2);
                cr.arc(w / 2, h / 2, w * 0.43, 0, 2 * Math.PI);
                cr.stroke();
                cr.setSourceRGBA(...rgb(colour), 1);
                cr.arc(w / 2, h / 2, w * 0.43, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.max(0.004, part.value));
                cr.stroke();
            });
            part.label = this.text("", 19, this.ink, "bold");
            part.label.x_expand = part.label.y_expand = true;
            ring.add_child(part.area);
            ring.add_child(part.label);
            column.add_child(ring);
            column.add_child(this.text(name, 12, this.ink, "bold", ` padding-top: ${this.css(5)}px;`));
            part.more = this.soft(11);
            column.add_child(part.more);
            row.add_child(column);
        }
        let heat = null;
        for (let i = 0; i < 12 && !heat; i++)
            if (readFile(`/sys/class/thermal/thermal_zone${i}/type`).trim() === "x86_pkg_temp")
                heat = `/sys/class/thermal/thermal_zone${i}/temp`;
        let gb = bytes => (bytes / 1073741824).toFixed(bytes > 1e11 ? 0 : 1);
        let tick = () => {
            try {
                let cpu = readFile("/proc/stat").split("\n")[0].trim().split(/\s+/).slice(1, 9).map(Number);
                let total = cpu.reduce((a, b) => a + b, 0), idle = cpu[3] + cpu[4];
                if (last)
                    parts.cpu.value = 1 - (idle - last[1]) / Math.max(1, total - last[0]);
                last = [total, idle];
                parts.cpu.more.set_text(heat ? Math.round(Number(readFile(heat)) / 1000) + " °C"
                                             : readFile("/proc/loadavg").split(" ")[0]);
                let mem = readFile("/proc/meminfo");
                let kb = name => Number((mem.match(new RegExp(name + ":\\s+(\\d+)")) || [0, 0])[1]);
                parts.ram.value = 1 - kb("MemAvailable") / Math.max(1, kb("MemTotal"));
                parts.ram.more.set_text(gb((kb("MemTotal") - kb("MemAvailable")) * 1024) + " GB");
                let fs = Gio.File.new_for_path("/").query_filesystem_info("filesystem::size,filesystem::free", null);
                let size = fs.get_attribute_uint64("filesystem::size"), free = fs.get_attribute_uint64("filesystem::free");
                parts.disk.value = 1 - free / size;
                parts.disk.more.set_text(gb(free) + " GB ◦");
            } catch (e) {
                global.logError(e);
            }
            for (let key in parts) {
                parts[key].label.set_text(Math.round(parts[key].value * 100) + "%");
                parts[key].area.queue_repaint();
            }
        };
        tick();
        this.every(2, tick);
    }

    sky(size, code, day) {
        let ink = this.ink;
        return this.canvas(size, size, (cr, w) => drawSky(cr, w, skyOf(code), day, ink));
    }

    weatherFace() {
        let place = this.o.place, say = words();
        if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) {
            let line = this.row(0);
            line.add_child(this.sky(110, 2, true));
            this.box.add_child(line);
            this.box.add_child(this.text(say.choose, 13, this.faint));
            return;
        }
        let cache = GLib.build_filenamev([GLib.get_user_cache_dir(), "macmint",
                                          `weather-${place.lat.toFixed(4)}-${place.lon.toFixed(4)}.json`]);
        let box = this.box;
        let show = data => {
            if (box !== this.box || this.gone)
                return;
            box.destroy_all_children();
            let inner = this.w - 44, now = data.current, daily = data.daily;
            let pad = `padding: 0 ${this.css(22)}px;`;
            let head = new St.BoxLayout({style: pad});
            let left = new St.BoxLayout({vertical: true, x_expand: true});
            let name = this.text(place.name || "", 18, this.ink, "bold");
            name.x_align = Clutter.ActorAlign.START;
            left.add_child(name);
            if (!now || !daily) {
                head.add_child(left);
                box.add_child(head);
                box.add_child(this.text("…", 30, this.faint));
                return;
            }
            let state = this.text(say.sky[skyOf(now.weather_code)], 13, this.faint);
            state.x_align = Clutter.ActorAlign.START;
            left.add_child(state);
            let temp = this.text(Math.round(now.temperature_2m) + "°", 68, this.ink, "200");
            temp.x_align = Clutter.ActorAlign.START;
            left.add_child(temp);
            head.add_child(left);
            let right = new St.BoxLayout({vertical: true, style: `spacing: ${this.css(4)}px;`});
            let icon = this.sky(84, now.weather_code, now.is_day);
            icon.x_align = Clutter.ActorAlign.END;
            right.add_child(icon);
            let range = this.text(`↑ ${Math.round(daily.temperature_2m_max[0])}°   ↓ ${Math.round(daily.temperature_2m_min[0])}°`,
                                  14, this.ink, "bold");
            range.x_align = Clutter.ActorAlign.END;
            right.add_child(range);
            if (Number.isFinite(now.apparent_temperature)) {
                let feels = this.text(`${say.feels} ${Math.round(now.apparent_temperature)}° · ${now.relative_humidity_2m}%`,
                                      12, this.faint);
                feels.x_align = Clutter.ActorAlign.END;
                right.add_child(feels);
            }
            head.add_child(right);
            box.add_child(head);
            let line = new St.Widget({height: 1, style: `background-color: ${rgba(this.ink, 0.14)};`});
            box.add_child(new St.Bin({child: line, x_fill: true, style: `padding: ${this.css(8)}px ${this.css(22)}px;`}));
            // the days to come, each with where its cold and warm ends lie among them all
            let days = daily.time.slice(0, 5);
            let coldest = Math.min(...daily.temperature_2m_min.slice(0, 5));
            let spread = Math.max(1, Math.max(...daily.temperature_2m_max.slice(0, 5)) - coldest);
            days.forEach((date, i) => {
                let [y, m, d] = date.split("-").map(Number);
                let low = daily.temperature_2m_min[i], high = daily.temperature_2m_max[i];
                let item = new St.BoxLayout({style: pad + " height: " + this.css(27) + "px;"});
                let column = (label, width) => new St.Bin({child: label, width: this.px(width), x_align: St.Align.START, y_align: St.Align.MIDDLE});
                item.add_child(column(this.text(i ? GLib.DateTime.new_local(y, m, d, 12, 0, 0).format("%a") : say.today, 13, this.ink, "bold"), 56));
                item.add_child(column(this.sky(25, daily.weather_code[i], true), 40));
                item.add_child(column(this.text(Math.round(low) + "°", 13, this.faint), 34));
                item.add_child(this.canvas(inner - 164, 6, (cr, w, h) => {
                    cr.setLineCap(Cairo.LineCap.ROUND);
                    cr.setLineWidth(h);
                    cr.setSourceRGBA(...rgb(this.ink), 0.14);
                    cr.moveTo(h / 2, h / 2);
                    cr.lineTo(w - h / 2, h / 2);
                    cr.stroke();
                    let from = h / 2 + (w - h) * (low - coldest) / spread, to = h / 2 + (w - h) * (high - coldest) / spread;
                    let warmth = new Cairo.LinearGradient(0, 0, w, 0);
                    warmth.addColorStopRGBA(0, 0.39, 0.82, 1, 1);
                    warmth.addColorStopRGBA(0.55, 1, 0.84, 0.25, 1);
                    warmth.addColorStopRGBA(1, 1, 0.45, 0.22, 1);
                    cr.setSource(warmth);
                    cr.moveTo(from, h / 2);
                    cr.lineTo(Math.max(from + 0.1, to), h / 2);
                    cr.stroke();
                }));
                item.add_child(new St.Bin({child: this.text(Math.round(high) + "°", 13, this.ink, "bold"), width: this.px(34),
                                           x_align: St.Align.END, y_align: St.Align.MIDDLE}));
                box.add_child(item);
            });
        };
        let fetch = () => {
            let age = Infinity;
            try {
                let info = Gio.File.new_for_path(cache).query_info("time::modified", Gio.FileQueryInfoFlags.NONE, null);
                age = GLib.get_real_time() / 1e6 - info.get_attribute_uint64("time::modified");
            } catch (e) {
            }
            let kept = readJSON(cache);
            if (age < 850 && kept.current && kept.current.apparent_temperature !== undefined)
                return;
            // only the place chosen in the settings is sent, to Open-Meteo, to get its forecast
            let url = "https://api.open-meteo.com/v1/forecast?timezone=auto&forecast_days=5" +
                // four places of decimals: two moved a small island's town up onto its hill, 0.7 degrees cooler
                `&latitude=${place.lat.toFixed(4)}&longitude=${place.lon.toFixed(4)}` +
                "&current=temperature_2m,weather_code,is_day,apparent_temperature,relative_humidity_2m" +
                "&daily=weather_code,temperature_2m_max,temperature_2m_min";
            try {
                let get = Gio.Subprocess.new(["wget", "-q", "--prefer-family=IPv4", "--timeout=15", "--tries=1", "-O", "-", url],
                                             Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
                get.communicate_utf8_async(null, null, (process, result) => {
                    try {
                        let [, out] = process.communicate_utf8_finish(result);
                        let data = JSON.parse(out);
                        if (!data.current)
                            return;
                        GLib.mkdir_with_parents(GLib.path_get_dirname(cache), 0o700);
                        GLib.file_set_contents(cache, out);
                        show(data);
                    } catch (e) {
                    }
                });
            } catch (e) {
                global.logError(e);
            }
        };
        show(readJSON(cache));
        fetch();
        this.every(300, fetch);
    }

    // the card takes the picture's own shape, with a frame round it if one is asked for
    photoFace() {
        let source = this.o.source || GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ||
                     GLib.get_home_dir() + "/Pictures";
        let link = /^https:\/\//.test(source) ? source : null;
        if (link)
            source = albumFolder(link);
        // a change of frame or size builds the card anew: the picture on show stays
        if (source !== this.source) {
            this.source = source;
            this.files = pictures(source);
            this.at = Math.floor(Math.random() * this.files.length);
        }
        if (!this.files.length) {
            this.box.add_child(this.text("🖼", 54, this.ink));
            if (link) {             // the first fetch is on its way: look again shortly
                this.box.add_child(this.text(words().fetching, 13, this.faint));
                this.every(5, () => {
                    if (pictures(source).length) {
                        this.source = null;
                        this.build();
                    }
                });
            }
            return;
        }
        let back = this.back, wanted = 0;
        let load = () => {
            let path = this.files[this.at], mine = ++wanted;
            let [format, fw, fh] = GdkPixbuf.Pixbuf.get_file_info(path);
            if (!format || !fw || !fh)
                return;
            let turned = turnedSideways(path), aspect = turned ? fh / fw : fw / fh;
            aspect = Math.max(0.5, Math.min(2.4, aspect));
            // much the same area for a wide picture and a tall one
            let area = 340 * 240, width = Math.round(Math.sqrt(area * aspect)), height = Math.round(Math.sqrt(area / aspect));
            let scale = Math.max(this.px(width) / (turned ? fh : fw), this.px(height) / (turned ? fw : fh));
            Gio.File.new_for_path(path).read_async(GLib.PRIORITY_DEFAULT, null, (file, result) => {
                let stream;
                try {
                    stream = file.read_finish(result);
                } catch (e) {
                    return;
                }
                GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, Math.ceil(fw * scale), Math.ceil(fh * scale), true, null, (o, done) => {
                    try {
                        let pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(done);
                        if (mine === wanted && back === this.back && !this.gone) {
                            this.art = pixbuf.apply_embedded_orientation() || pixbuf;
                            this.shot = [width, height];
                            this.kept = {path: path, art: this.art, shot: this.shot};
                            this.fit(width + 2 * this.border(), height + 2 * this.border());
                            this.back.queue_repaint();
                        }
                    } catch (e) {
                        global.logError(e);
                    }
                    stream.close(null);
                });
            });
        };
        // any other one, never the same twice running
        this.nextPicture = () => {
            if (link) {             // the album may have gained or lost pictures
                albumFolder(link);
                let showing = this.files[this.at], now = pictures(source);
                if (now.length) {
                    this.files = now;
                    this.at = Math.max(0, now.indexOf(showing));
                }
            }
            if (this.files.length < 2)
                return;
            this.at = (this.at + 1 + Math.floor(Math.random() * (this.files.length - 1))) % this.files.length;
            load();
            turns();
        };
        let turns = () => this.every(Math.max(1, this.o.minutes || 10) * 60, this.nextPicture);
        // built anew (another size, another theme): the picture on show stays up while it is read again
        if (this.kept && this.kept.path === this.files[this.at]) {
            this.art = this.kept.art;
            this.shot = this.kept.shot;
            this.fit(this.shot[0] + 2 * this.border(), this.shot[1] + 2 * this.border());
        }
        load();
        turns();
    }

    border() {
        return this.o.framed === false ? 0 : Math.max(0, Math.min(40, Number.isFinite(this.o.border) ? this.o.border : 0));
    }

    // a click on a picture frame shows another picture (moving it or resizing it is not a click)
    on_desklet_clicked(event) {
        if (this.type === "photo" && this.nextPicture && !this.resizing && GLib.get_monotonic_time() - (this.resized || 0) > 400000 &&
            event.get_button() === 1)
            this.nextPicture();
    }

    mediaFace() {
        let c = this.c, bus = Gio.DBus.session, box = this.box;
        let say = words(), size = 106, player = null, shown = "", art = null, artOf = "", at = 0, length = 0;
        let row = new St.BoxLayout({style: `padding: 0 ${this.css(22)}px; spacing: ${this.css(16)}px;`});
        let cover = this.canvas(size, size, (cr, w, h) => {
            shapePath(cr, 0, 0, w, h, c.radius ? this.px(18) : 0, c.squircle);
            if (art) {
                cr.clip();
                Gdk.cairo_set_source_pixbuf(cr, art, (w - art.get_width()) / 2, (h - art.get_height()) / 2);
                cr.paint();
            } else {
                cr.setSourceRGBA(...rgb(this.ink), 0.1);
                cr.fill();
                cr.setSourceRGBA(...rgb(c.accent), 1);
                cr.setLineCap(Cairo.LineCap.ROUND);
                cr.setLineWidth(w * 0.055);
                [0.22, 0.42, 0.3, 0.16].forEach((tall, i) => {
                    let x = w * (0.32 + 0.12 * i);
                    cr.moveTo(x, h * (0.5 - tall / 2));
                    cr.lineTo(x, h * (0.5 + tall / 2));
                    cr.stroke();
                });
            }
        });
        row.add_child(cover);
        let side = new St.BoxLayout({vertical: true, y_align: Clutter.ActorAlign.CENTER, style: `spacing: ${this.css(4)}px;`});
        let wide = this.w - 44 - 16 - size;
        let line = (words_, big, colour, weight) => {
            let label = this.text(words_, big, colour, weight);
            label.x_align = Clutter.ActorAlign.START;
            label.clutter_text.ellipsize = 3;           // here a long title is cut short
            label.width = this.px(wide);
            side.add_child(label);
            return label;
        };
        let title = line(say.quiet, 17, this.ink, "bold");
        let artist = line("", 13, this.faint);
        let bar = this.canvas(wide, 5, (cr, w, h) => {
            cr.setLineCap(Cairo.LineCap.ROUND);
            cr.setLineWidth(h);
            cr.setSourceRGBA(...rgb(this.ink), 0.18);
            cr.moveTo(h / 2, h / 2);
            cr.lineTo(w - h / 2, h / 2);
            cr.stroke();
            if (length > 0) {
                cr.setSourceRGBA(...rgb(c.accent), 1);
                cr.moveTo(h / 2, h / 2);
                cr.lineTo(h / 2 + (w - h) * Math.max(0, Math.min(1, at / length)), h / 2);
                cr.stroke();
            }
        });
        side.add_child(new St.Bin({child: bar, x_align: St.Align.START, style: `padding: ${this.css(5)}px 0;`}));
        let keys = new St.BoxLayout({x_align: Clutter.ActorAlign.CENTER, style: `spacing: ${this.css(18)}px;`});
        let button = (name, big, method) => {
            let image = new St.Icon({icon_name: name, icon_type: St.IconType.SYMBOLIC, icon_size: Math.round(big * this.k),
                                     style: `color: ${this.ink};`});
            let b = new St.Button({child: image, reactive: true});
            b.connect("clicked", () => {
                if (player)
                    bus.call(player, "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player", method, null, null,
                             Gio.DBusCallFlags.NONE, 1000, null, null);
                this.poll();
            });
            keys.add_child(b);
            return image;
        };
        button("media-skip-backward-symbolic", 18, "Previous");
        let play = button("media-playback-start-symbolic", 26, "PlayPause");
        button("media-skip-forward-symbolic", 18, "Next");
        side.add_child(keys);
        row.add_child(side);
        this.box.add_child(row);

        let load = url => {
            if (url === artOf)
                return;
            artOf = url;
            art = null;
            cover.queue_repaint();
            let read = path => {
                try {
                    if (url === artOf) {
                        let side_ = this.px(size);
                        let [, fw, fh] = GdkPixbuf.Pixbuf.get_file_info(path);
                        let k = Math.max(side_ / fw, side_ / fh);
                        art = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, Math.ceil(fw * k), Math.ceil(fh * k), true);
                        cover.queue_repaint();
                    }
                } catch (e) {
                }
            };
            if (/^file:\/\//.test(url))
                read(Gio.File.new_for_uri(url).get_path());
            else if (/^https?:\/\//.test(url)) {      // the player's own address of the cover
                let kept = GLib.build_filenamev([GLib.get_user_cache_dir(), "macmint",
                    "art-" + GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, url, -1)]);
                if (GLib.file_test(kept, GLib.FileTest.EXISTS))
                    return read(kept);
                GLib.mkdir_with_parents(GLib.path_get_dirname(kept), 0o700);
                try {
                    Gio.Subprocess.new(["wget", "-q", "--timeout=15", "--tries=1", "-O", kept, url], Gio.SubprocessFlags.NONE)
                        .wait_async(null, () => read(kept));
                } catch (e) {
                    global.logError(e);
                }
            }
        };
        let alive = () => !this.gone && box === this.box;
        let show = found => {
            let data = found ? found.data : null, meta = data && data.Metadata || {};
            player = found ? found.name : null;
            at = data ? Number(found.position || 0) : 0;
            length = Number(meta["mpris:length"] || 0);
            let now = JSON.stringify([player, data && data.PlaybackStatus, meta["xesam:title"], meta["xesam:artist"], meta["mpris:artUrl"]]);
            if (now !== shown) {
                shown = now;
                title.set_text(String(meta["xesam:title"] || (data ? found.name.split(".")[3] : say.quiet)));
                artist.set_text([].concat(meta["xesam:artist"] || []).join(", "));
                play.icon_name = data && data.PlaybackStatus === "Playing" ? "media-playback-pause-symbolic"
                                                                           : "media-playback-start-symbolic";
                load(String(meta["mpris:artUrl"] || ""));
            }
            bar.queue_repaint();
        };
        // every player is asked, without waiting on any: the one playing is shown, else one paused
        let ask = (name, path, iface, method, args, then) =>
            bus.call(name, path, iface, method, args, null, Gio.DBusCallFlags.NONE, 1500, null, (b, result) => {
                let out = null;
                try {
                    out = b.call_finish(result).recursiveUnpack();
                } catch (e) {
                }
                if (alive())
                    then(out);
            });
        this.poll = () => ask("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames", null, out => {
            let names = (out ? out[0] : []).filter(n => n.startsWith("org.mpris.MediaPlayer2.")), left = names.length, found = [];
            if (!left)
                return show(null);
            for (let name of names)
                ask(name, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties", "GetAll",
                    new GLib.Variant("(s)", ["org.mpris.MediaPlayer2.Player"]), got => {
                        if (got)
                            found.push({name: name, data: got[0], position: got[0].Position});
                        if (--left)
                            return;
                        let rank = f => f.data.PlaybackStatus === "Playing" ? 0 : f.name === player ? 1 :
                                        f.data.PlaybackStatus === "Paused" ? 2 : 3;
                        show(found.sort((a, b) => rank(a) - rank(b))[0] || null);
                    });
        });
        this.poll();
        this.every(1, this.poll);
    }

    noteFace() {
        let line = new St.BoxLayout({style: `padding: ${this.css(4)}px ${this.css(22)}px; spacing: ${this.css(14)}px;`});
        line.add_child(new St.Widget({width: this.px(4), style: `background-color: ${this.c.accent}; border-radius: ${this.css(3)}px;`}));
        let label = this.text(this.o.text || "✎", 19, this.ink);
        label.x_align = Clutter.ActorAlign.START;
        label.clutter_text.line_wrap = true;
        label.clutter_text.ellipsize = 0;
        label.width = this.px(this.w - 66);
        line.add_child(label);
        this.box.add_child(line);
        // the card is as tall as the words need
        let tall = label.clutter_text.get_preferred_height(label.width)[1] / (this.k * this.s);
        this.fit(this.w, Math.max(96, Math.ceil(tall) + 48));
    }
}

function main(metadata, desklet_id) {
    return new MacMintDesklet(metadata, desklet_id);
}
