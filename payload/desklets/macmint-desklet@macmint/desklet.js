// MacMint desklets: one desklet, several kinds. Which kind an instance is, and its options, are in
// ~/.config/macmint/desklets.json, which MacMint Settings writes (and this file, when an edge is dragged).
const Cairo = imports.cairo;
const Cinnamon = imports.gi.Cinnamon;
const Clutter = imports.gi.Clutter;
const Cogl = imports.gi.Cogl;
const Gdk = imports.gi.Gdk;
const GdkPixbuf = imports.gi.GdkPixbuf;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const PangoCairo = imports.gi.PangoCairo;
const St = imports.gi.St;
const Desklet = imports.ui.desklet;
const PopupMenu = imports.ui.popupMenu;
const Util = imports.misc.util;
const DeskletManager = imports.ui.deskletManager;
const Main = imports.ui.main;
const Meta = imports.gi.Meta;
const {getCurrentExtension} = imports.ui.extension;
const Glass = getCurrentExtension ? getCurrentExtension().imports.glass : require("./glass");       // Cinnamon 6.8, 6.6

const ALL = new Set();              // every MacMint desklet on the desktop, for lining them up
const FRESH = new Set();            // copies of a note made here, to be written in as soon as they are on the desktop

const CONF = GLib.build_filenamev([GLib.get_user_config_dir(), "macmint"]);
const STORE = GLib.build_filenamev([CONF, "desklets.json"]);
const OLD_SIZES = {s: 0.8, m: 1, l: 1.35};
const MARGIN = 26;                  // room round a card for its shadow: the same at every size, so cards line up
const GAP = 16, NEAR = 22;          // between cards set side by side; how close counts as meant
// The materials, by the names every app of the family uses. The keys in desklets.json are older than the names:
// card = Solid, glass = Frosted (what is behind is blurred), liquid = Glass (clear, bent at the edge), clear = Clear
const LOOKS = ["card", "glass", "liquid", "mist", "clear"];     // Solid, Frosted, Glass, Liquid Glass, Clear
const TINTS = {glass: 58, liquid: 0};       // % of the theme's own white or black over it, until it is set
const WORDS = {
    en: {write: "Click to write", copy: "Duplicate", lumi: "Open with Lumi", folder: "Show in folder", wallpaper: "Set as wallpaper", choose: "Choose a place in MacMint Settings", feels: "Feels like", today: "Today", quiet: "Nothing playing", open: "Open this picture", play: "Open this video", fetching: "Fetching the album…",
         sky: ["Clear", "Partly cloudy", "Cloudy", "Fog", "Drizzle", "Rain", "Snow", "Thunderstorm"]},
    vi: {write: "Bấm để viết", copy: "Nhân bản", lumi: "Mở với Lumi", folder: "Mở thư mục chứa ảnh", wallpaper: "Đặt làm hình nền", choose: "Chọn nơi trong MacMint Settings", feels: "Cảm giác", today: "Nay", quiet: "Không có gì đang phát", open: "Mở ảnh này", play: "Mở video này", fetching: "Đang tải album…",
         sky: ["Trời quang", "Ít mây", "Nhiều mây", "Sương mù", "Mưa phùn", "Mưa", "Tuyết", "Dông"]},
    ja: {write: "クリックして入力", copy: "複製", lumi: "Lumi で開く", folder: "フォルダーで表示", wallpaper: "壁紙に設定", choose: "MacMint Settings で場所を選択", feels: "体感", today: "今日", quiet: "再生していません", open: "この写真を開く", play: "この動画を開く", fetching: "アルバムを取得中…",
         sky: ["快晴", "晴れ時々曇り", "曇り", "霧", "霧雨", "雨", "雪", "雷雨"]},
    zh: {write: "点击书写", copy: "复制一份", lumi: "用 Lumi 打开", folder: "在文件夹中显示", wallpaper: "设为壁纸", choose: "请在 MacMint Settings 中选择地点", feels: "体感", today: "今天", quiet: "未在播放", open: "打开这张图片", play: "打开这个视频", fetching: "正在获取相册…",
         sky: ["晴", "多云", "阴", "雾", "毛毛雨", "雨", "雪", "雷雨"]},
    ko: {write: "클릭하여 입력", copy: "복제", lumi: "Lumi로 열기", folder: "폴더에서 보기", wallpaper: "배경화면으로 설정", choose: "MacMint Settings에서 위치를 선택하세요", feels: "체감", today: "오늘", quiet: "재생 중인 항목 없음", open: "이 사진 열기", play: "이 동영상 열기", fetching: "앨범 가져오는 중…",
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

// the accent as letters on dark glass: as bright as it takes to read there
function lighter(colour) {
    let v = rgb(colour), light = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2], k = Math.max(0, (0.66 - light) / (1 - light));
    return "#" + v.map(p => Math.round((p + (1 - p) * k) * 255).toString(16).padStart(2, "0")).join("");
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

const VIDEO = /\.(mp4|webm|mkv|mov|m4v|avi|ogv)$/i;

// A video for a picture frame. Another program (macmint-livewall --film) plays it, without sound, into a file in memory;
// here its pictures only go on the screen, so a video that cannot be read does no harm. `image` is what an actor shows.
// told: {size(w, h), first(), end(), fail()}
class Film {
    constructor(path, area, once, start, told) {
        this.path = path;
        this.area = area;
        this.told = told;
        this.at = start;                // how far it is, in milliseconds
        this.shown = this.over = this.resting = false;
        this.once = once;
        this.image = new Clutter.Image();
        this.off = new Gio.Cancellable();
        let file = `${GLib.get_user_runtime_dir()}/macmint-film-${GLib.uuid_string_random()}`;
        this.player = Gio.Subprocess.new(["macmint-livewall", "--film", path, file, String(Math.round(area)), once ? "once" : "loop", String(Math.round(start))],
                                         Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        this.orders = this.player.get_stdin_pipe();
        let lines = new Gio.DataInputStream({base_stream: this.player.get_stdout_pipe()});
        let read = () => lines.read_line_async(GLib.PRIORITY_DEFAULT, this.off, (stream, result) => {
            let line;
            try {
                line = stream.read_line_finish_utf8(result)[0];
            } catch (e) {               // stopped
                return;
            }
            if (this.off.is_cancelled())
                return;
            if (line === null) {
                this.over = true;
                this.ended ? told.end() : told.fail();
                return;
            }
            try {
                this.hear(line, file);
            } catch (e) {
                global.logError(e);
                this.stop();
                told.fail();
                return;
            }
            read();
        });
        read();
    }

    hear(line, file) {
        let [word, a, b] = line.split(" ");
        if (word === "size") {
            [this.w, this.h] = [Number(a), Number(b)];
            let step = this.w * this.h * 4, all = GLib.MappedFile.new(file, false).get_bytes();
            this.slots = [0, 1].map(i => 16 + i * step).map(at =>       // Cinnamon 6.6, 6.8
                all.new_from_bytes ? all.new_from_bytes(at, step) : GLib.Bytes.new_from_bytes(all, at, step));
            Gio.File.new_for_path(file).delete(null);           // both of us have it; nothing is left behind
            this.told.size(this.w, this.h);
        } else if (word === "end") {
            this.ended = true;
        } else {
            this.at = Number(a);
            this.image.set_bytes(this.slots[Number(word) % 2], Cogl.PixelFormat.BGRA_8888_PRE, this.w, this.h, this.w * 4);
            if (!this.shown) {
                this.shown = true;
                this.told.first();
            }
        }
    }

    order(word) {
        try {
            if (!this.over && !this.off.is_cancelled())
                this.orders.write_all(word + "\n", null);
        } catch (e) {                   // it has just ended
        }
    }

    rest(on) {
        if (on !== this.resting)
            this.order(on ? "pause" : "play");
        this.resting = on;
    }

    again(once) {
        if (once !== this.once)
            this.order(once ? "once" : "loop");
        this.once = once;
    }

    stop() {
        this.off.cancel();
        if (!this.over)
            this.player.send_signal(15);        // it clears away its file
        this.over = true;
    }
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

function pictures(source, videos) {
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
                } else if (/\.(jpe?g|png|webp|bmp)$/i.test(name) || videos && VIDEO.test(name)) {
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
        let sum = GLib.Checksum.new(GLib.ChecksumType.MD5);
        for (let name of ["desklet.js", "glass.js"])
            sum.update(GLib.file_get_contents(folder + "/" + name)[1]);
        GLib.file_set_contents(GLib.get_user_runtime_dir() + "/macmint-desklet-running",
                               sum.get_string());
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
        this.timer = this.pending = this.look_timer = this.live = this.saving = this.halves = 0;
        this.resizing = this.editing = this.copier = null;
        this.signals = [];
        this.monitors = [];
        for (let path of [STORE, GLib.build_filenamev([CONF, "config.json"]),
                          GLib.build_filenamev([GLib.get_user_config_dir(), "framedeck", "palette.json"])]) {
            let monitor = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
            monitor.connect("changed", () => this.soon());
            this.monitors.push(monitor);
        }
        // the letters of a clear or glass card follow what is behind it: moved, or another wallpaper
        this.moved = Glass.calm(() => this.placePane());
        for (let way of ["notify::x", "notify::y"])
            this.watch(this.actor, way, () => {
                this.moved();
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
            if (this.files && this.files.length && VIDEO.test(this.files[this.at]))
                Util.spawn(["macmint-livewall", "--set", this.files[this.at]]);
            else if (this.files && this.files.length)
                asWallpaper(this.files[this.at]);
        });
        this._menu.addMenuItem(wall);
        let copy = new PopupMenu.PopupMenuItem(words().copy);
        copy.connect("activate", () => this.copy());
        this._menu.addMenuItem(copy);
        this.watch(this._menu, "open-state-changed", () => {
            copy.actor.visible = this.type === "note";
            open.actor.visible = folder.actor.visible = wall.actor.visible = this.type === "photo";
            let video = this.type === "photo" && this.files && this.files.length > 0 && VIDEO.test(this.files[this.at]);
            open.label.set_text(video ? words().play || words().open : words().open);
            if (first)
                first.actor.visible = this.type === "photo" && !video;
        });
        ALL.add(this);
        this.rest = new Glass.Rest(another => {
            if (this.gone || this.o.look !== "mist" && !(this.type === "photo" && this.o.border_glass))
                return;
            if (another && this.pane) {     // MacMint's own look of Liquid Glass, from Settings: at every step of a slider
                this.reglass();
            } else {
                this.build();
            }
        });
        this.build();
        if (this._draggable)
            this.watch(this._draggable, "drag-end", () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this.align();
                return GLib.SOURCE_REMOVE;
            }));
    }

    // Cinnamon hands presses only to the desklets it knew when the pointer last came onto the desktop. One that is let go
    // there, out of Settings, would not feel the pointer until that had been over a window.
    on_desklet_added_to_desktop() {
        if (DeskletManager.mouseTrackEnabled)
            this._trackMouse();
        if (FRESH.delete(this.id))
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {       // the last word written in the first one may still be on its way
                this.write(true);
                return GLib.SOURCE_REMOVE;
            });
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
        // Cinnamon loads a desklet anew (it blinks) when its saved place differs from what it remembers: tell it first,
        // in letters, as it reads them
        [x, y] = [String(x), String(y)];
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
        this.moved.end();
        ALL.delete(this);
        if (this.editing && global.stage_input_mode === Cinnamon.StageInputMode.FOCUSED)
            global.set_stage_input_mode(Cinnamon.StageInputMode.NORMAL);
        this.editing = null;
        for (let name of ["timer", "pending", "look_timer", "look_every", "saving", "halves"])
            if (this[name])
                GLib.source_remove(this[name]);
        this.timer = this.pending = this.look_timer = this.look_every = this.saving = this.halves = 0;
        if (this.resizing)
            this.resizing.stop();
        this.resizing = null;
        for (let [object, id] of this.signals)
            object.disconnect(id);
        this.signals = [];
        for (let monitor of this.monitors)
            monitor.cancel();
        this.rest.end();
        this.dropPane();
        this.dropFilm();
    }

    // several files change at once: build once, and only if something that shows has changed. What only needs painting
    // again (a slider of the glass, of a picture's frame) does not wait for that
    soon() {
        if (this.pending || this.gone)
            return;
        let changed = () => !this.resizing && JSON.stringify([this.options(), theme()]) !== this.built;
        this.pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10, () => {
            this.pending = 0;
            if (changed() && !this.restyle())
                this.pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
                    this.pending = 0;
                    if (changed() && !this.restyle())
                        this.build();
                    return GLib.SOURCE_REMOVE;
                });
            return GLib.SOURCE_REMOVE;
        });
    }

    // the glass looks another way; its shadow is painted only if that is another too
    reglass() {
        this.sizePane(this.corner());
        let shadow = Glass.mistOf(this.o.mist).shadow;
        if (shadow !== this.shadowed)
            this.back.queue_repaint();
        this.shadowed = shadow;
    }

    // A picture frame whose corners or frame changed only needs painting again: building it anew
    // would drop the picture and load it once more, which jumps at every step of a slider.
    restyle() {
        let next = this.options();
        if (this.pane && this.look === "mist" && JSON.stringify([Object.assign({}, next, {mist: 0}), theme()]) ===
                JSON.stringify([Object.assign({}, this.o, {mist: 0}), this.c])) {       // a slider of Liquid Glass
            this.o = next;
            this.built = JSON.stringify([next, theme()]);
            this.reglass();
            return true;
        }
        if (this.type !== "photo" || !this.art && !this.film || !this.shot)
            return false;
        let o = this.options(), c = theme();
        let rest = (options, look) => {
            let other = Object.assign({}, options);
            for (let key of ["corner", "round", "border", "border_color", "border_glass", "framed"])
                delete other[key];
            return JSON.stringify([other, look]);
        };
        if (rest(o, c) !== rest(this.o, this.c))
            return false;
        this.o = o;
        this.built = JSON.stringify([o, c]);
        if (!!this.pane !== this.glassFrame())
            this.makePane();
        this.fit(this.shot[0] + 2 * this.border(), this.shot[1] + 2 * this.border());
        this.back.queue_repaint();
        return true;
    }

    lookSoon() {
        if (this.look_timer || this.gone)
            return;
        this.look_timer = GLib.timeout_add(GLib.PRIORITY_LOW, 80, () => {
            this.look_timer = 0;
            this.lookBehind();
            return GLib.SOURCE_REMOVE;
        });
    }

    // ---- the pane of Frosted, Glass and Liquid Glass
    dropPane() {
        if (this.pane)
            this.pane.destroy();
        this.pane = null;
    }

    makePane() {
        this.dropPane();
        let kind = this.glassFrame() ? "mist" : this.type === "photo" ? "" : this.look;
        if (!["glass", "liquid", "mist"].includes(kind))
            return;
        try {
            this.pane = new Glass.Pane(kind);
            this.root.insert_child_at_index(this.pane.actor, 0);
            this.fillPane();
        } catch (e) {               // the card is painted without it
            global.logError(e);
            this.dropPane();
        }
    }

    fillPane() {
        if (!this.pane || this.gone)
            return;
        this.pane.fill(wallpapers());
        this.placePane();
    }

    placePane() {
        if (!this.pane || this.gone)
            return;
        let [x, y] = this.actor.get_position(), m = this.edge();
        this.pane.place(x + m, y + m);
    }

    sizePane(r) {
        if (!this.pane)
            return;
        if (this.glassFrame())
            this.onDark = this.darkBehind();
        this.pane.actor.set_position(this.edge(), this.edge());
        this.pane.shape({w: this.px(this.w), h: this.px(this.h), corner: r * (this.c.squircle ? 1.5 : 1), squircle: this.c.squircle,
                         unit: this.k * this.s, tint: this.tint, shade: this.shadeOf(), dark: this.onDark, mist: this.o.mist,
                         hollow: this.glassFrame() ? this.px(this.border() + 8) : 0});      // the picture lies over the rest
    }

    // a picture with a frame of Liquid Glass round it (while that rests it has a plain one)
    glassFrame() {
        return this.type === "photo" && this.o.border_glass === true && this.border() > 0 && !this.rest.due;
    }

    // the tint of Frosted is the theme's own; the one of Glass deepens what the letters need
    shadeOf() {
        return this.look !== "glass" ? (this.onDark ? 0.08 : 0.98) : this.c.dark ? 0.11 : 0.96;
    }

    corner() {
        let square = this.type === "photo" && this.o.round === false;
        // the picture frame may have a corner size of its own; until it does, it follows MacMint's
        let own = this.type === "photo" && Number.isFinite(this.o.corner);
        let level = own ? Math.max(0, Math.min(40, this.o.corner)) : this.c.radius;
        // as long as a window's and Halo's, whatever size the desklet itself is
        return square || !level ? 0 : Math.round(level * this.s);
    }

    // white letters or black ones: what is behind, with the glass's tint over it
    darkBehind() {
        let c = this.c;
        let [x, y] = this.actor.get_position();
        let behind = Glass.brightness(x + this.edge(), y + this.edge(), this.px(this.w), this.px(this.h));
        if (behind === null)
            return c.dark;
        if (this.look === "mist" || this.type === "photo")
            return behind < 0.45;
        let tint = this.look === "glass" ? this.tint : 0;
        return behind * (1 - tint) + (c.dark ? 0.11 : 0.96) * tint < (this.look === "glass" ? 0.48 : 0.58);     // on an even grey black reads better
    }

    lookBehind() {
        if (!this.gone && !this.resizing && this.pane && this.glassFrame()) {
            if (this.darkBehind() !== this.onDark)
                this.sizePane(this.corner());
            return;
        }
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

    // soft: the same card at another size - what stood on it gives way to the new without a blink
    build(soft) {
        if (this.resizing || this.editing) {        // news in the middle of a drag, or of writing, waits for its end
            this.missed = true;
            return;
        }
        this.missed = false;
        this.copier = null;
        let old = soft && this.holder, before = this.k;
        if (old)
            this.root.remove_child(old);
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
        if (this.look === "mist" && this.rest.due)
            this.look = "card";
        this.tint = Math.max(0, Math.min(100, Number.isFinite(o.tint) ? o.tint : TINTS[this.look] || 0)) / 100;
        this.art = null;
        if (this.type !== "photo")
            this.dropFilm();

        let look = this.look === "card" || this.type === "photo" ? null : this.darkBehind();
        this.onDark = look;
        this.ink = look === null ? c.text : look ? "#ffffff" : "#1c1c1e";
        this.faint = look === null ? c.dim : this.ink;
        this.accent = look ? lighter(c.accent) : c.accent;
        this.faintness = look === null ? 1 : this.look === "glass" ? 0.72 : this.look === "clear" ? 0.72 : 0.88;
        this.shade = look === null ? "" : look ? " text-shadow: 0px 1px 3px rgba(0,0,0,0.6);"
                                               : " text-shadow: 0px 1px 2px rgba(255,255,255,0.7);";

        this.root = new St.Widget({reactive: true, track_hover: true});
        this.back = new St.DrawingArea();
        this.back.connect("repaint", () => this.as(this.live || this.k, () => this.paintBack()));
        this.root.add_child(this.back);
        this.box = new St.BoxLayout({vertical: true});
        this.makePane();
        this.holder = new St.Bin({child: this.box, x_fill: true, y_fill: false, y_align: St.Align.MIDDLE});
        this.root.add_child(this.holder);
        this.setContent(this.root);
        this.handles();
        this.fit(this.w, this.h);
        this[face]();
        if (!old)
            return;
        this.root.insert_child_below(old, this.holder);
        old.set_scale(this.k / before, this.k / before);
        this.holder.opacity = 0;
        this.holder.ease({opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        old.ease({opacity: 0, duration: 160, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: () => {
            if (old.get_parent())
                old.destroy();
        }});
    }

    // the card's size, in the units before scaling
    fit(w, h) {
        this.w = w;
        this.h = h;
        this.sizeCard();
        this.holder.set_position(this.edge(), this.edge());
        this.holder.set_size(this.px(w), this.px(h));
    }

    // the card and its edges, without what stands on it
    sizeCard() {
        let m = this.edge(), w = this.px(this.w), h = this.px(this.h), side = this.px(20), thick = 16 * this.s, corner = 30 * this.s;
        this.root.set_size(w + 2 * m, h + 2 * m);
        this.back.set_size(w + 2 * m, h + 2 * m);
        this.back.queue_repaint();
        this.sizePane(this.corner());
        this.sizeFilm();
        if (this.copier) {
            this.copier.set_size(this.px(26), this.px(26));
            this.copier.set_position(m + w - this.px(26 + 8), m + this.px(8));
        }
        for (let [way, grip] of Object.entries(this.grips)) {
            let [left, right, top, bottom] = [..."lrtb"].map(one => way.includes(one));
            if (way.length === 2) {
                grip.set_size(corner, corner);
                grip.set_position(left ? m - 4 * this.s : m + w - corner + 4 * this.s, top ? m - 4 * this.s : m + h - corner + 4 * this.s);
            } else {
                grip.set_size(left || right ? thick : Math.max(1, w - 2 * side), top || bottom ? thick : Math.max(1, h - 2 * side));
                grip.set_position(left ? m - thick / 2 : right ? m + w - thick / 2 : m + side,
                                  top ? m - thick / 2 : bottom ? m + h - thick / 2 : m + side);
            }
        }
    }

    // while an edge is dragged the card is drawn at that size, truly; what stands on it is scaled, and made anew at the end
    stretch(k) {
        this.live = k;
        this.as(k, () => this.sizeCard());
        this.holder.set_scale(k / this.k, k / this.k);
    }

    as(k, draw) {
        let own = this.k;
        this.k = k;
        try {
            draw();
        } finally {
            this.k = own;
        }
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
            let strong = this.look === "card" || this.type === "photo" ? 0.02 : 0.014;
            if (this.look === "mist" || this.pane)
                strong *= Glass.mistOf(this.o.mist).shadow / 30;
            for (let i = 1; i < 19; i++) {
                let grow = this.px(i);
                shapePath(cr, m - grow, m - grow + this.px(6), w + 2 * grow, h + 2 * grow, r + grow, c.squircle);
                cr.setSourceRGBA(0, 0, 0, strong * (1 - i / 19));
                cr.fill();
            }
            cr.restore();
        }
        if (this.type === "photo" && (this.art || this.film)) {
            let b = this.px(this.border()), inner = Math.max(0, r - b);
            if (b > 0) {
                inner = r ? Math.max(this.px(6), r - b) : 0;
                if (this.pane) {            // the glass is the frame: the picture casts a little shadow on it
                    for (let i = 5; i > 0; i--) {
                        let grow = this.px(i * 0.7);
                        shapePath(cr, m + b - grow, m + b - grow + this.px(1), w - 2 * (b - grow), h - 2 * (b - grow), inner + grow, c.squircle);
                        cr.setSourceRGBA(0, 0, 0, 0.05);
                        cr.fill();
                    }
                } else {
                    cr.setSourceRGBA(...rgb(/^#[0-9a-f]{6}$/i.test(this.o.border_color) ? this.o.border_color : c.raised), 1);
                    outline(0);
                    cr.fill();
                }
            }
            if (!this.art) {                // a video lies over this, see mountFilm()
                cr.$dispose();
                return;
            }
            cr.save();
            shapePath(cr, m + b, m + b, w - 2 * b, h - 2 * b, inner, c.squircle);
            cr.clip();
            let [aw, ah] = [this.art.get_width(), this.art.get_height()], zoom = this.live ? Math.max((w - 2 * b) / aw, (h - 2 * b) / ah) : 1;
            cr.translate(m + w / 2, m + h / 2);
            cr.scale(zoom, zoom);
            Gdk.cairo_set_source_pixbuf(cr, this.art, -aw / 2, -ah / 2);
            cr.paint();
            cr.restore();
            if (this.pane)                  // a glint where the glass meets it
                shapePath(cr, m + b + 0.5, m + b + 0.5, w - 2 * b - 1, h - 2 * b - 1, Math.max(0, inner - 0.5), c.squircle);
            else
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
            } else if (this.look !== "mist" || !this.pane) {        // Liquid Glass draws its own
                line(0.5, 1, this.onDark ? [1, 1, 1] : [0, 0, 0], this.onDark ? [0.30, 0.20, 0.14] : [0.10, 0.10, 0.10]);
            }
        }
        cr.$dispose();
    }

    // every edge and corner can be dragged to make the desklet larger or smaller; the opposite one stays where it is
    handles() {
        let names = {l: "LEFT", r: "RIGHT", t: "TOP", b: "BOTTOM"};
        this.grips = {};
        for (let way of ["l", "r", "t", "b", "tl", "tr", "bl", "br"]) {
            let cursor = Cinnamon.Cursor ? Cinnamon.Cursor["RESIZE_" + [...way].map(one => names[one]).join("_")] : null;
            let grip = way === "br" ? new St.DrawingArea({reactive: true}) : new St.Widget({reactive: true});
            grip.connect("enter-event", () => {
                if (cursor !== null && cursor !== undefined && !this.locked() && !this.resizing)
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
            this.grips[way] = grip;
        }
        let corner = this.grips.br;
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
        if (this.resizing)
            return;
        this.written();
        let [x0, y0] = global.get_pointer(), [ax, ay] = this.actor.get_position();
        let start = this.k, width = this.px(this.w), height = this.px(this.h), k = start;
        let me = this.rect(), others = this.others(), near = 14 * this.s, gap = Math.round(GAP * this.s);
        let has = side => way.includes(side), snap = global.settings.get_boolean("desklet-snap");
        let step = () => {
            // the pointer is asked for: over the desktop's own window no events reach Cinnamon
            let [x, y, mods] = global.get_pointer(), sizes = [], fits = [], reach = near;
            if (has("l") || has("r"))
                sizes.push((width + (has("r") ? x - x0 : x0 - x)) / width);
            if (has("t") || has("b"))
                sizes.push((height + (has("b") ? y - y0 : y0 - y)) / height);
            k = start * Math.max(...sizes);
            // the size at which the dragged edge meets that of another card
            for (let o of snap ? others : []) {
                let at = (length, wanted) => fits.push([Math.abs(length * k / start - wanted), start * wanted / length]);
                if (has("r"))
                    [o.x + o.w, o.x - gap].forEach(edge => at(width, edge - me.x));
                if (has("l"))
                    [o.x, o.x + o.w + gap].forEach(edge => at(width, me.x + me.w - edge));
                if (has("b"))
                    [o.y + o.h, o.y - gap].forEach(edge => at(height, edge - me.y));
                if (has("t"))
                    [o.y, o.y + o.h + gap].forEach(edge => at(height, me.y + me.h - edge));
            }
            for (let [off, fit] of fits)
                if (off <= reach)
                    reach = off, k = fit;
            k = Math.round(Math.max(0.5, Math.min(2.5, k)) * 1000) / 1000;
            if (k !== this.live) {
                this.stretch(k);
                this.as(k, () => this.actor.set_position(has("l") ? ax + width - this.px(this.w) : ax, has("t") ? ay + height - this.px(this.h) : ay));
            }
            return !!(mods & Clutter.ModifierType.BUTTON1_MASK);
        };
        // once for each picture the screen shows, not by a clock of its own
        this.live = k;
        this.resizing = new Clutter.Timeline({duration: 1000, repeat_count: -1});
        if (this.resizing.set_actor)            // newer Cinnamon: a clock for each monitor
            this.resizing.set_actor(this.root);
        this.resizing.connect("new-frame", () => {
            if (this.gone || step())
                return;
            this.resizing.stop();
            this.resizing = null;
            this.resized = GLib.get_monotonic_time();
            global.unset_cursor();
            if (k !== start || this.missed) {
                if (has("l") || has("t"))
                    this.place(this.actor.x, this.actor.y);
                this.keep({scale: k});
                this.build(true);
            }
            this.live = 0;
        });
        this.resizing.start();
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
        let day = this.text("", 15, this.accent, "bold", " letter-spacing: 2px;");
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
            head.add_child(this.text(month.charAt(0).toUpperCase() + month.slice(1), 20, this.accent, "bold"));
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
        for (let [key, name, colour] of [["cpu", "CPU", this.accent], ["ram", "RAM", "#30d158"], ["disk", "DISK", "#ff9f0a"]]) {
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
        let videos = this.o.videos !== false, auto = this.o.auto !== false, pick = this.o.pick;
        if (source !== this.source || videos !== this.videos) {
            let showing = source === this.source && this.files.length ? this.files[this.at] : null;
            this.source = source;
            this.videos = videos;
            this.files = pictures(source, videos);
            this.at = this.files.indexOf(showing);
            if (this.at < 0)
                this.at = Math.floor(Math.random() * this.files.length);
        }
        // it does not change by itself: the one chosen in Settings or by clicking, else the one that is there now
        if (!auto && pick && GLib.file_test(pick, GLib.FileTest.EXISTS)) {
            if (!this.files.includes(pick))
                this.files.push(pick);
            this.at = this.files.indexOf(pick);
        } else if (!auto && this.files.length) {
            this.stay();
        }
        if (!this.files.length) {
            this.dropFilm();
            this.box.add_child(this.text("🖼", 54, this.ink));
            if (link) {             // the first fetch is on its way: look again shortly
                this.box.add_child(this.text(words().fetching, 13, this.faint));
                this.every(5, () => {
                    if (pictures(source, videos).length) {
                        this.source = null;
                        this.build();
                    }
                });
            }
            return;
        }
        let back = this.back, wanted = 0;
        // much the same area for a wide picture and a tall one
        let shape = aspect => [Math.round(Math.sqrt(340 * 240 * aspect)), Math.round(Math.sqrt(340 * 240 / aspect))];
        let play = path => {
            let area = Math.min(1300000, 340 * 240 * (this.k * this.s) ** 2), once = auto && this.files.length > 1, now = this.film;
            if (this.coming && this.coming.path === path && this.coming.area === area)
                return this.coming.again(once);
            if (this.coming)
                this.coming.stop();
            this.coming = null;
            let same = now && now.path === path && !now.over;
            if (same) {
                now.again(once);
                if (area < now.area * 1.3 && area > now.area * 0.4)     // drawn a little larger or smaller, it is still good
                    return;
            }
            let ours = () => !this.gone && (this.coming === film || this.film === film);
            let film = new Film(path, area, once, same ? now.at : 0, {
                size: (w, h) => film.shot = shape(w / h),
                first: () => {
                    if (!ours())
                        return;
                    this.coming = null;
                    this.dropFilm();                // the picture before it stayed until now
                    this.film = film;
                    this.art = this.kept = null;
                    this.shot = film.shot;
                    this.mountFilm();
                    this.fit(this.shot[0] + 2 * this.border(), this.shot[1] + 2 * this.border());
                },
                end: () => ours() && this.nextPicture(),
                fail: () => {                       // not one that can be played here
                    if (!ours())
                        return;
                    let shown = this.film === film;
                    this.coming = null;
                    this.files = this.files.filter(one => one !== path);
                    this.at = Math.floor(Math.random() * this.files.length);
                    if (!this.files.length)
                        this.build();
                    else if (auto || !shown)
                        this.load();
                },
            });
            this.coming = film;
        };
        // it is asked for by its name: a video goes on while the card is built anew
        let load = this.load = () => {
            let path = this.files[this.at], mine = ++wanted;
            if (VIDEO.test(path)) {
                if (this.timer)                     // it is shown to its end, however long that takes
                    GLib.source_remove(this.timer);
                this.timer = 0;
                play(path);
                return;
            }
            if (this.coming)
                this.coming.stop();
            this.coming = null;
            let [format, fw, fh] = GdkPixbuf.Pixbuf.get_file_info(path);
            if (!format || !fw || !fh)
                return;
            let turned = turnedSideways(path), aspect = turned ? fh / fw : fw / fh;
            aspect = Math.max(0.5, Math.min(2.4, aspect));
            let [width, height] = shape(aspect);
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
                            this.dropFilm();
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
                let showing = this.files[this.at], now = pictures(source, videos);
                if (now.length) {
                    this.files = now;
                    this.at = Math.max(0, now.indexOf(showing));
                }
            }
            if (this.files.length < 2) {
                if (this.film && this.film.over)
                    load();
                return;
            }
            this.at = (this.at + 1 + Math.floor(Math.random() * (this.files.length - 1))) % this.files.length;
            if (this.o.auto === false)
                this.stay();
            turns();
            load();
        };
        let turns = () => auto && this.every(Math.max(1, this.o.minutes || 10) * 60, this.nextPicture);
        // built anew (another size, another theme): the picture on show stays up while it is read again
        if (this.kept && this.kept.path === this.files[this.at]) {
            this.art = this.kept.art;
            this.shot = this.kept.shot;
            this.fit(this.shot[0] + 2 * this.border(), this.shot[1] + 2 * this.border());
        } else if (this.film) {
            this.shot = this.film.shot;
            this.mountFilm();
            this.fit(this.shot[0] + 2 * this.border(), this.shot[1] + 2 * this.border());
        }
        turns();
        load();
    }

    // the picture on show is the one that stays, after a new start too
    stay() {
        this.keep({pick: this.files[this.at]});
        this.o = this.options();
        this.built = JSON.stringify([this.o, theme()]);
    }

    // ---- a video in the frame
    mountFilm() {
        if (this.screen)
            this.screen.destroy();
        this.screen = new Clutter.Actor({content: this.film.image});
        this.screen.set_clip_to_allocation(true);       // for its effect
        this.round = Glass.rounded();
        if (this.round)
            this.screen.add_effect(this.round);
        this.root.insert_child_above(this.screen, this.back);
        let mine = this.screen;
        mine.connect("destroy", () => {
            if (this.screen === mine)
                this.screen = this.round = null;
        });
        this.sizeFilm();
        this.back.queue_repaint();
        if (!this.film_look)
            this.film_look = GLib.timeout_add(GLib.PRIORITY_LOW, 700, () => {
                if (this.film)
                    this.film.rest(this.hidden());
                return GLib.SOURCE_CONTINUE;
            });
    }

    sizeFilm() {
        if (!this.screen || !this.film)
            return;
        let b = this.px(this.border()), w = this.px(this.w) - 2 * b, h = this.px(this.h) - 2 * b, r = this.corner();
        let inner = b > 0 ? r ? Math.max(this.px(6), r - b) : 0 : r;
        this.screen.set_position(this.edge() + b, this.edge() + b);
        this.screen.set_size(w, h);
        if (this.round)
            this.round.give({card_w: w, card_h: h, corner: Math.max(1, Math.min(w / 2, h / 2, inner * (this.c.squircle ? 1.5 : 1))),
                             power: this.c.squircle ? 3 : 2, rise: 0, zoom: 1, glint: 0.22});
    }

    dropFilm() {
        for (let film of [this.film, this.coming])
            if (film)
                film.stop();
        this.film = this.coming = null;
        if (this.screen)
            this.screen.destroy();
        if (this.film_look)
            GLib.source_remove(this.film_look);
        this.film_look = 0;
    }

    // nothing of the card can be seen: windows lie over all of it, or the screen is locked
    hidden() {
        let lock = Main.screensaverController;
        if (lock && lock.locked)
            return true;
        if (Main.overview.visible || Main.expo.visible)
            return false;
        let me = this.rect(), over = [];
        for (let actor of global.get_window_actors()) {
            let w = actor.meta_window;
            if (w && actor.visible && w.get_window_type() !== Meta.WindowType.DESKTOP && !isFilm(actor))
                over.push(w.get_frame_rect());
        }
        for (let i = 0; i <= 6; i++)
            for (let j = 0; j <= 6; j++) {
                let x = me.x + 1 + (me.w - 2) * i / 6, y = me.y + 1 + (me.h - 2) * j / 6;
                let within = r => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
                if (Main.layoutManager.monitors.some(within) && !over.some(within))
                    return false;
            }
        return true;
    }

    border() {
        return this.o.framed === false ? 0 : Math.max(0, Math.min(40, Number.isFinite(this.o.border) ? this.o.border : 0));
    }

    // a click on a picture frame shows another picture, one on a note writes in it (moving or resizing is not a click)
    on_desklet_clicked(event) {
        if (this.resizing || GLib.get_monotonic_time() - (this.resized || 0) <= 400000 || event.get_button() !== 1)
            return;
        if (this.type === "photo" && this.nextPicture)
            this.nextPicture();
        else if (this.type === "note")
            this.write();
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
        let label = this.text(this.o.text || "✎  " + words().write, 19, this.o.text ? this.ink : this.faint);
        label.x_align = Clutter.ActorAlign.START;
        label.clutter_text.line_wrap = true;
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        label.clutter_text.ellipsize = 0;
        label.width = this.px(this.w - 66);
        line.add_child(label);
        this.box.add_child(line);
        this.line = line;
        this.words = label;
        let image = new St.Icon({icon_name: "edit-copy-symbolic", icon_type: St.IconType.SYMBOLIC, icon_size: Math.round(15 * this.k),
                                 style: `color: ${rgba(this.ink, 0.8)};`});
        let copier = this.copier = new St.Button({child: image, reactive: true, opacity: 0});
        copier.connect("clicked", () => this.copy());
        this.root.add_child(copier);
        this.root.connect("notify::hover", () => copier.ease({opacity: this.root.hover ? 255 : 0, duration: 120,
                                                              mode: Clutter.AnimationMode.EASE_OUT_QUAD}));
        copier.opacity = this.root.hover ? 255 : 0;
        this.asTall(label);
    }

    // the card is as tall as the words need
    asTall(label) {
        let tall = label.clutter_text.get_preferred_height(this.px(this.w - 66))[1] / (this.k * this.s);
        this.fit(this.w, Math.max(96, Math.ceil(tall) + 48));
    }

    // Writing in the note where it is. The keyboard goes to Cinnamon until a window is clicked, or Escape.
    write(all) {
        if (this.type !== "note" || this.editing || this.resizing || this.gone || !this.words)
            return;
        let ink = rgba(this.ink, this.ink === this.faint ? this.faintness : 1), entry = this.editing = new St.Entry({text: this.o.text || "", can_focus: true, x_align: Clutter.ActorAlign.START,
            style: `font-size: ${(19 * this.k).toFixed(1)}px; color: ${ink}; caret-color: ${ink}; caret-size: ${Math.max(1, Math.round(2 * this.s))}px;` +
                   ` selected-color: ${ink}; selection-background-color: ${rgba(this.accent, 0.4)}; background-color: transparent;` +
                   " background-gradient-direction: none; border: none; border-image: none; box-shadow: none; border-radius: 0;" +
                   " padding: 0; margin: 0; min-height: 0; width: auto;" + this.shade});
        let text = entry.clutter_text;
        text.single_line_mode = text.activatable = false;
        text.line_wrap = true;
        text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        text.ellipsize = 0;
        text.max_length = 2000;
        entry.width = this.px(this.w - 66);
        this.line.replace_child(this.words, entry);
        this.words.destroy();
        this.words = entry;
        this.asTall(entry);
        text.connect("text-changed", () => {
            this.asTall(entry);
            if (!this.saving)
                this.saving = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
                    this.saving = 0;
                    this.saveWords();
                    return GLib.SOURCE_REMOVE;
                });
        });
        text.connect("key-press-event", (actor, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this.written();
            return Clutter.EVENT_STOP;
        });
        global.set_stage_input_mode(Cinnamon.StageInputMode.FOCUSED);
        text.grab_key_focus();
        text.set_selection(all ? 0 : -1, -1);
        this.half = null;
        this.halves = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {      // nothing tells when an unfinished word changes
            if (global.stage.get_key_focus() === text) {
                let ready = entry.get_text(), whole = this.wholeText();
                this.half = whole === ready ? null : [ready, whole];
            }
            return GLib.SOURCE_CONTINUE;
        });
        text.connect("key-focus-out", () => {
            if (this.editing !== entry)         // finished already
                return;
            let whole = this.wholeText();
            if (this.half && this.half[0] === whole)        // the unfinished word has been dropped already
                whole = this.half[1];
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                if (this.editing === entry && global.stage.get_key_focus() !== text)
                    this.written(whole);
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    // what has been written, with the word an input method (Unikey, Pinyin...) has not handed over yet
    wholeText() {
        let text = this.editing.get_text(), im = Main.inputMethod, word = im && im._preeditVisible && im._preeditStr;
        if (!word || global.stage.get_key_focus() !== this.editing.clutter_text)
            return text;
        let letters = [...text], at = this.editing.clutter_text.cursor_position;
        letters.splice(at < 0 ? letters.length : at, 0, word);
        return letters.join("");
    }

    saveWords(whole) {
        let text = this.editing ? whole === undefined ? this.wholeText() : whole : null;
        if (text === null || text === (this.options().text || ""))
            return;
        this.keep({text: text});
    }

    written(whole) {
        if (!this.editing)
            return;
        if (whole === undefined)
            whole = this.wholeText();
        for (let name of ["saving", "halves"])
            if (this[name])
                GLib.source_remove(this[name]);
        this.saving = this.halves = 0;
        this.saveWords(whole);
        let text = this.editing.clutter_text;
        this.editing = null;
        if (global.stage.get_key_focus() === text)
            global.stage.set_key_focus(null);
        if (global.stage_input_mode === Cinnamon.StageInputMode.FOCUSED)
            global.set_stage_input_mode(Cinnamon.StageInputMode.NORMAL);
        this.build();
    }

    // another note like this one, beside it, ready to be written in
    copy() {
        if (this.gone || this.resizing)
            return;
        this.written();
        let list = global.settings.get_strv("enabled-desklets"), used = list.map(entry => Number(entry.split(":")[1]) + 1);
        let id = Math.max(global.settings.get_int("next-desklet-id"), ...used.filter(Number.isFinite)), [x, y] = this.beside();
        let data = readJSON(STORE);
        data.items = data.items || {};
        data.items[id] = Object.assign({}, this.options());
        GLib.file_set_contents(STORE, JSON.stringify(data));        // before Cinnamon builds it
        FRESH.add(String(id));
        global.settings.set_int("next-desklet-id", id + 1);
        global.settings.set_strv("enabled-desklets", list.concat([this.metadata.uuid, id, x, y].join(":")));
    }

    // a free place next to this card: under it, right, left, over it, then further away
    beside() {
        let me = this.rect(), gap = Math.round(GAP * this.s), others = this.others();
        let index = Main.layoutManager.findMonitorIndexForActor(this.actor);
        let area = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(index);
        for (let far = 1; far < 6; far++)
            for (let [right, down] of [[0, far], [far, 0], [-far, 0], [0, -far]]) {
                let dx = right * (me.w + gap), dy = down * (me.h + gap), x = me.x + dx, y = me.y + dy;
                if (x >= area.x && y >= area.y && x + me.w <= area.x + area.width && y + me.h <= area.y + area.height &&
                    !others.some(o => x < o.x + o.w && o.x < x + me.w && y < o.y + o.h && o.y < y + me.h))
                    return [Math.round(this.actor.x + dx), Math.round(this.actor.y + dy)];
            }
        return [Math.round(this.actor.x + 2 * gap), Math.round(this.actor.y + 2 * gap)];
    }
}

function main(metadata, desklet_id) {
    return new MacMintDesklet(metadata, desklet_id);
}
