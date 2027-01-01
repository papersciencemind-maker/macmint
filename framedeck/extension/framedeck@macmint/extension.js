// FrameDeck: a frame around the screen, of which the Cinnamon panel is the top side, and a dashboard that
// comes down from it when the pointer rests on its middle (where the window title is).
// Colours come from ~/.config/framedeck/palette.json (written by `framedeck palette`).
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const St = imports.gi.St;
const Meta = imports.gi.Meta;
const Cinnamon = imports.gi.Cinnamon;
const Gtk = imports.gi.Gtk;
const Gdk = imports.gi.Gdk;
const GObject = imports.gi.GObject;
const GdkPixbuf = imports.gi.GdkPixbuf;
const Main = imports.ui.main;
const Util = imports.misc.util;
const Pango = imports.gi.Pango;
const MessageTray = imports.ui.messageTray;
const AppletManager = imports.ui.appletManager;

const PAUSE = 160;      // ms the bar stays empty between the dashboard's tabs and the title
const EDGE = 10, ROUND = 20, CARD = 16;       // ROUND: when MacMint has not set one
const PANEL_W = 660, BODY_H = 290;
const TOAST_W = 380, TOASTS = 3, TOAST_SECONDS = 6;      // notifications: width, how many at once, how long
const BANDS = 24, SAMPLES = 256, RATE = 8000;           // the dancing bars: 32 ms of sound at a time
const SHADOW = 22, SHADOW_STRENGTH = 45;       // unless set: how far the frame's shadow reaches; its opacity of 100
const SOFTNESS = 50;                            // unless set: how early it thins out, of 100
// what a card can be: how wide it likes to be, and how much of any spare room it takes
const CARDS = {clock: [170, 1.2], calendar: [260, 1.2], about: [180, 0.6], system: [190, 1], media: [240, 2],
               apps: [280, 1.5], photo: [250, 3], note: [220, 1], countdown: [170, 0.8],
               shelf: [320, 2], clips: [340, 2], workspaces: [440, 3]};
// what is shown until the user has chosen (MacMint Settings writes ~/.config/framedeck/dashboard.json)
const PAGES = [{name: "Dashboard", cards: [{type: "clock"}, {type: "calendar"}, {type: "photo"}]},
               {name: "Media", cards: [{type: "media"}]},
               {name: "Performance", cards: [{type: "system"}]},
               {name: "Clips", cards: [{type: "clips"}]},
               {name: "Workspaces", cards: [{type: "workspaces"}]}];
const MARKS = {calendar: "x-office-calendar-symbolic", media: "audio-x-generic-symbolic", system: "power-profile-performance-symbolic",
               apps: "view-grid-symbolic", photo: "image-x-generic-symbolic", note: "accessories-text-editor-symbolic",
               shelf: "folder-download-symbolic", clips: "edit-paste-symbolic", workspaces: "focus-windows-symbolic"};
const PLAYERS = ["spotify", "spotify_spotify", "com.spotify.Client", "org.gnome.Rhythmbox3", "rhythmbox", "vlc",
                 "io.github.celluloid_player.Celluloid", "org.gnome.Lollypop", "org.strawberrymusicplayer.strawberry"];
const DEFAULT = {surface: "#161318", raised: "#241f27", soft: "#3b3142", text: "#eae4ee", dim: "#a9a2ae",
                 accent: "#d0bcff", on_accent: "#2e2438", mode: "dark"};

// Words on screen, in the language chosen in MacMint Settings (or else the system's). {} takes a value.
// The order is that of the English list; what is not one of these languages shows English.
const SAY = {
    en: ["Dashboard", "Media", "Performance", "Apps", "Tab {}", "up {} h {} min", "Write a note in MacMint Settings",
         "Set a date in MacMint Settings", "days to go", "days since", "it is today",
         "Add favourites in Mint's menu to see them here", "Open with {}", "Show in folder", "Set as wallpaper",
         "No pictures there yet", "Desktop bars: on", "Desktop bars: off", "Good morning", "Good afternoon", "Good evening",
         "Unknown title", "A quiet desktop", "Last played", "Play something in any app and it shows up here",
         "Nothing playing", "CPU", "Memory", "Disk /", "Memory of {}", "No notifications", "1 notification",
         "{} notifications", "Clear all", "Notification settings", "Open", "now", "{} min", "{} h", "{} d",
         "Shelf", "Clips", "Workspaces", "Rename", "Remove", "Add a workspace", "Photos", "Calendar", "Notes", "Today"],
    vi: ["Dashboard", "Nhạc", "Hiệu năng", "Ứng dụng", "Tab {}", "đã bật {} giờ {} phút", "Viết ghi chú trong MacMint Settings",
         "Chọn ngày trong MacMint Settings", "ngày nữa", "ngày đã qua", "là hôm nay",
         "Thêm mục yêu thích trong menu của Mint để hiện ở đây", "Mở bằng {}", "Mở thư mục chứa ảnh", "Đặt làm hình nền",
         "Chưa có ảnh nào", "Vạch nhạc: bật", "Vạch nhạc: tắt", "Chào buổi sáng", "Chào buổi chiều", "Chào buổi tối",
         "Không rõ tên bài", "Màn hình đang yên tĩnh", "Nghe gần đây", "Phát nhạc ở bất kỳ ứng dụng nào, bài sẽ hiện ở đây",
         "Không có gì đang phát", "CPU", "Bộ nhớ", "Ổ đĩa /", "Bộ nhớ, tổng {}", "Không có thông báo", "1 thông báo",
         "{} thông báo", "Xóa hết", "Cài đặt thông báo", "Mở", "vừa xong", "{} phút", "{} giờ", "{} ngày",
         "Kệ", "Mẩu ghi", "Workspace", "Đổi tên", "Xóa", "Thêm workspace", "Ảnh", "Lịch", "Ghi chú", "Hôm nay"],
    ja: ["ダッシュボード", "メディア", "パフォーマンス", "アプリ", "タブ {}", "稼働 {} 時間 {} 分", "MacMint Settings でメモを書けます",
         "MacMint Settings で日付を設定", "日後", "日経過", "今日です",
         "Mint メニューでお気に入りを追加すると表示されます", "{} で開く", "フォルダーで表示", "壁紙に設定",
         "写真がまだありません", "デスクトップのバー: オン", "デスクトップのバー: オフ", "おはようございます", "こんにちは", "こんばんは",
         "不明なタイトル", "静かなデスクトップ", "最近の再生", "どのアプリで再生してもここに表示されます",
         "再生していません", "CPU", "メモリ", "ディスク /", "メモリ (全 {})", "通知はありません", "通知 1 件",
         "通知 {} 件", "すべて消去", "通知の設定", "開く", "たった今", "{} 分", "{} 時間", "{} 日",
         "シェルフ", "クリップ", "ワークスペース", "名前を変更", "削除", "ワークスペースを追加", "写真", "カレンダー", "メモ", "今日"],
    zh: ["仪表板", "媒体", "性能", "应用", "标签 {}", "已运行 {} 小时 {} 分", "在 MacMint Settings 中写便签",
         "在 MacMint Settings 中设置日期", "天后", "天前", "就是今天",
         "在 Mint 菜单中添加收藏后会显示在这里", "用 {} 打开", "在文件夹中显示", "设为壁纸",
         "还没有图片", "桌面音乐条：开", "桌面音乐条：关", "早上好", "下午好", "晚上好",
         "未知标题", "安静的桌面", "最近播放", "在任意应用中播放，就会显示在这里",
         "未在播放", "CPU", "内存", "磁盘 /", "内存，共 {}", "没有通知", "1 条通知",
         "{} 条通知", "全部清除", "通知设置", "打开", "刚刚", "{} 分钟", "{} 小时", "{} 天",
         "暂存架", "剪贴", "工作区", "重命名", "删除", "添加工作区", "照片", "日历", "便签", "今天"],
    ko: ["대시보드", "미디어", "성능", "앱", "탭 {}", "가동 {}시간 {}분", "MacMint Settings에서 메모를 쓰세요",
         "MacMint Settings에서 날짜를 정하세요", "일 남음", "일 지남", "오늘입니다",
         "Mint 메뉴에서 즐겨찾기를 추가하면 여기에 표시됩니다", "{}(으)로 열기", "폴더에서 보기", "배경화면으로 설정",
         "아직 사진이 없습니다", "바탕화면 막대: 켬", "바탕화면 막대: 끔", "좋은 아침입니다", "안녕하세요", "좋은 저녁입니다",
         "알 수 없는 제목", "조용한 바탕화면", "최근 재생", "어느 앱에서든 재생하면 여기에 표시됩니다",
         "재생 중인 항목 없음", "CPU", "메모리", "디스크 /", "메모리, 전체 {}", "알림 없음", "알림 1개",
         "알림 {}개", "모두 지우기", "알림 설정", "열기", "방금", "{}분", "{}시간", "{}일",
         "선반", "클립", "작업 공간", "이름 바꾸기", "삭제", "작업 공간 추가", "사진", "캘린더", "메모", "오늘"]
};
// day names from Monday, their short form, and how a date and a month are written (%s: the numbers or the month's name)
const DATES = {
    en: [["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"], ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
         (d, m) => `${d} ${MONTHS[m - 1]}`, (y, m) => `${MONTHS[m - 1]} ${y}`],
    vi: [["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"], ["T2", "T3", "T4", "T5", "T6", "T7", "CN"],
         (d, m) => `${d} tháng ${m}`, (y, m) => `Tháng ${m}, ${y}`],
    ja: [["月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"], ["月", "火", "水", "木", "金", "土", "日"],
         (d, m) => `${m}月${d}日`, (y, m) => `${y}年${m}月`],
    zh: [["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"], ["一", "二", "三", "四", "五", "六", "日"],
         (d, m) => `${m}月${d}日`, (y, m) => `${y}年${m}月`],
    ko: [["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"], ["월", "화", "수", "목", "금", "토", "일"],
         (d, m) => `${m}월 ${d}일`, (y, m) => `${y}년 ${m}월`]
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// the island in the menu bar (macmint-island): the bar's own colour or glass, Liquid Glass, or a colour of its own
const ISLAND_LOOKS = ["bar", "glass", "frosted", "black", "white", "accent", "own"];
const BOARD = "org.macmint.Board", BOARD_PATH = "/org/macmint/Board";       // macmint-board: the shelf and the clips, which are real windows

const STANDARD = ["Dashboard", "Media", "Performance", "Apps", "Shelf", "Clips", "Workspaces", "Photos", "Calendar", "Notes", "Today"];          // tab names that came with FrameDeck or Settings gives

let language = "en";

// asked for whenever something is about to be drawn, so a new choice in Settings counts from the next time on
function pickLanguage() {
    let said = readText(GLib.get_user_config_dir() + "/macmint/language").trim();
    language = said in SAY ? said : "en";
}

function say(words, ...values) {
    let at = SAY.en.indexOf(words);
    let found = at < 0 ? words : SAY[language][at];
    return values.reduce((line, value) => line.replace("{}", () => value), found);
}

let shell = null;

// a colour is "#rrggbb"; without the frame (macmint-island) some let the glass through: "rgba(r,g,b,a)"
function rgb(hex) {
    if (hex.startsWith("rgba"))
        return hex.slice(5, -1).split(",").slice(0, 3).map(v => Number(v) / 255);
    return [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255);
}

// A row of music bars along an edge of the screen (side: 0 bottom, 1 top, 2 left, 3 right), drawn by the graphics card from
// how loud each band is. As actors of their own the bars had to be laid out again, all of them, thirty times a second.
const ROW = `
uniform float level[${BANDS}]; uniform float side; uniform float w; uniform float h; uniform float count; uniform float thick; uniform float curve;
uniform float red; uniform float green; uniform float blue;
void row() {
    // the picture an effect is given starts two pixels before the actor
    vec2 one = vec2(abs(dFdx(cogl_tex_coord_in[0].x)), abs(dFdy(cogl_tex_coord_in[0].y)));
    vec2 at = cogl_tex_coord_in[0].xy / one - vec2(2.0);
    vec2 p = side < 0.5 ? vec2(at.x, h - at.y) : side < 1.5 ? at : side < 2.5 ? at.yx : vec2(at.y, w - at.x);     // along the edge, away from it
    float gap = (side < 1.5 ? w : h) / count, i = clamp(floor(p.x / gap), 0.0, count - 1.0);
    float band = abs(2.0 * (i + 0.5) / count - 1.0) * ${BANDS - 1}.0, low = floor(band);
    float loud = mix(level[int(low)], level[int(min(low + 1.0, ${BANDS - 1}.0))], band - low);
    float tall = floor(loud * (side < 1.5 ? h : w) + 0.5), start = floor(gap * (i + 0.5) - thick * 0.5 + 0.5);
    vec2 half_size = vec2(thick, tall) * 0.5;
    float r = min(curve, min(half_size.x, half_size.y));
    vec2 q = abs(p - vec2(start, 0.0) - half_size) - half_size + r;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    cogl_color_out = vec4(red, green, blue, tall > 1.5 ? clamp(0.5 - d, 0.0, 1.0) : 0.0) * vec4(vec3(1.0), cogl_color_in.a);
}
`;
const RowEffect = !Cinnamon.GLSLEffect ? null : GObject.registerClass({         // before Cinnamon 6.2: actors, as they were
    GTypeName: "MacMintBars_" + GLib.uuid_string_random().replace(/-/g, ""),
}, class extends Cinnamon.GLSLEffect {
    vfunc_build_pipeline() {
        this.add_glsl_snippet(Cinnamon.SnippetHook.FRAGMENT, ROW, "row();", true);
    }

    // values: a number, or a list of them, by name
    give(values) {
        this.values = Object.assign(this.values || {}, values);
        this.queue_repaint();
    }

    vfunc_paint_target(...rest) {
        for (let name in this.values)
            this.set_uniform_float(this.get_uniform_location(name), 1, [].concat(this.values[name]));
        this.values = null;
        super.vfunc_paint_target(...rest);
    }
});

function ink(cr, color, strength) {
    cr.setSourceRGBA(...rgb(color), strength * (color.startsWith("rgba") ? Number(color.slice(5, -1).split(",")[3]) : 1));
}

// Corners as everywhere in MacMint: a squircle (superellipse) reaching 1.5 times the radius, or a plain circle.
function corner(radius, squircle) {
    return squircle ? {reach: radius * 1.5, p: 2 / 3} : {reach: radius, p: 1};
}

// a quarter of such a corner as points: at t = 0 on the x side, at t = pi/2 on the y side, both 0..1
function quarter(p) {
    let points = [];
    for (let i = 0; i <= 16; i++) {
        let t = Math.PI / 2 * i / 16;
        points.push([Math.pow(Math.max(0, Math.cos(t)), p), Math.pow(Math.max(0, Math.sin(t)), p)]);
    }
    return points;
}

// How far the corners of a tab reach while only `h` of it is out: where it leaves the bar, and at its free end.
// Together never more than there is, or the outline would cross itself as the tab comes out.
function tabCorners(shape, w, h) {
    return [Math.min(shape.reach, h / 2), Math.min(shape.reach, w / 2, h / 2)];
}

// The outline of a tab hanging from the bar at `top`: out of the bar, round, and back into it - or, with `side`,
// into the frame's right side there. The tab and its shadow both follow it, so the two cannot come apart.
function hangingEdge(cr, shape, x, top, w, h, side) {
    let [f, r] = tabCorners(shape, w, h), q = quarter(shape.p);
    for (let [c, n] of q)
        cr.lineTo(x - f + f * n, top + f - f * c);
    for (let [c, n] of q)
        cr.lineTo(x + r - r * c, top + h - r + r * n);
    if (side !== undefined) {
        for (let [c, n] of q)
            cr.lineTo(side - f + f * n, top + h + f - f * c);
        return;
    }
    for (let [c, n] of q)
        cr.lineTo(x + w - r + r * n, top + h - r + r * c);
    for (let [c, n] of q)
        cr.lineTo(x + w + f - f * c, top + f - f * n);
}

function roundedPath(cr, w, h, shape) {
    let r = Math.min(shape.reach, w / 2, h / 2), q = quarter(shape.p), back = q.slice().reverse();
    for (let [c, s] of back)
        cr.lineTo(w - r + r * c, r - r * s);
    for (let [c, s] of q)
        cr.lineTo(w - r + r * c, h - r + r * s);
    for (let [c, s] of back)
        cr.lineTo(r - r * c, h - r + r * s);
    for (let [c, s] of q)
        cr.lineTo(r - r * c, r - r * s);
    cr.closePath();
}

// a widget on a coloured background with those corners (CSS only draws circles)
function backed(child, colorOf, shapeOf) {
    let holder = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: child.x_expand, y_expand: child.y_expand});
    let area = new St.DrawingArea({x_expand: true, y_expand: true});
    area.connect("repaint", () => {
        let cr = area.get_context();
        let [w, h] = area.get_surface_size();
        let color = colorOf();
        if (color) {
            ink(cr, color, 1);
            roundedPath(cr, w, h, shapeOf());
            cr.fill();
        }
        cr.$dispose();
    });
    holder.add_child(area);
    holder.add_child(child);
    holder.redraw = () => area.queue_repaint();
    return holder;
}

// EXIF orientation 5 to 8: the picture is to be shown turned by a quarter
// an online album: macmint-album keeps its pictures in a folder, named after the link
const asked = new Map();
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

function readText(path) {
    try {
        let [ok, bytes] = GLib.file_get_contents(path);
        return ok ? new TextDecoder().decode(bytes) : "";
    } catch (e) {
        return "";
    }
}

function icon(name, size, color) {
    return new St.Icon({icon_name: name, icon_type: St.IconType.SYMBOLIC, icon_size: size, style: "color: " + color + ";"});
}

function text(words, color, size, bold) {
    return new St.Label({text: words, style: `color: ${color}; font-size: ${size}pt;` + (bold ? " font-weight: bold;" : "")});
}

function button(child, style, action) {
    let b = new St.Button({child: child, style: style, reactive: true, can_focus: true, track_hover: true,
                           x_align: St.Align.MIDDLE, y_align: St.Align.MIDDLE});
    b.connect("clicked", action);
    return b;
}

function spawn(command) {
    Util.spawnCommandLine(command);
}

function have(program) {
    return GLib.find_program_in_path(program) !== null;
}

class Shell {
    constructor() {
        this.signals = [];
        this.timers = {};
        this.chrome = [];
        this.colors = DEFAULT;
        this.tab = 0;
        this.opens = 0;
        this.cpuLast = null;
        this.dir = GLib.build_filenamev([GLib.get_user_config_dir(), "framedeck"]);
    }

    enable() {
        this.looks = [];
        this.readColors();
        this.corners = this.readCorners();
        this.scale = global.ui_scale || 1;
        this.dressed = new Map();       // panel actor -> [the style it had, signal]
        this.tones = new Map();
        this.tabs = {};
        this.run = GLib.build_filenamev([GLib.get_user_runtime_dir(), "framedeck"]);
        GLib.mkdir_with_parents(this.run, 0o700);
        this.board = this.readBoard();
        this.build();
        this.boardMonitor = Gio.File.new_for_path(this.dir + "/dashboard.json")
            .monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.boardMonitor.connect("changed", () => this.later("board", 150, () => this.boardChanged()));
        this.every("viz", 700, () => this.watchVisualizer());
        this.tabMonitor = Gio.File.new_for_path(this.run).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.tabMonitor.set_rate_limit(16);
        this.tabMonitor.connect("changed", () => {
            if (!this.tabsDue)          // a dock on the move writes often: read at most sixty times a second
                this.tabsDue = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
                    this.tabsDue = 0;
                    this.readTabs();
                    return GLib.SOURCE_REMOVE;
                });
        });
        this.readTabs();
        this.every("panels", 1000, () => {      // a panel moved, resized, added or removed
            if (this.thickness().join() !== this.built)
                this.rebuild();
            else
                this.dressPanels();
            this.inkIcons();
            this.showCover();
            if (!this.panel && !this.leaving)
                this.showTitle(true);
            let top = this.panelAt(true);
            let lost = top && !Main.overview.visible && !Main.expo.visible && !global.display.get_monitor_in_fullscreen(this.homeIndex()) &&
                       (!top.actor.visible || top.actor.opacity < 255);
            if (lost && !this.lost)
                global.log(`framedeck: the top panel is not shown (visible ${top.actor.visible}, opacity ${top.actor.opacity})`);
            this.lost = lost;
        });
        this.dwell = 0;
        this.hands();
        this.zoneLoop();
        this.watch(global.stage, "captured-event", (stage, event) => this.onPress(event));

        let folder = Gio.File.new_for_path(this.dir);
        this.monitor = folder.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.monitor.connect("changed", () => this.later("colors", 200, () => {
            let before = JSON.stringify(this.colors);
            this.readColors();
            if (before !== JSON.stringify(this.colors))
                this.rebuild();
        }));
        this.background = new Gio.Settings({schema_id: "org.cinnamon.desktop.background"});
        for (let key of ["picture-uri", "picture-uri-list"]) {
            if (this.background.list_keys().indexOf(key) < 0)
                continue;
            this.watch(this.background, "changed::" + key,
                       () => this.later("wallpaper", 500, () => { if (have("framedeck")) spawn("framedeck palette"); }));
            this.background.get_value(key);     // changes are only told for keys that have been read
        }
        let settings = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/config.json");
        this.settingsMonitor = settings.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.settingsMonitor.connect("changed", () => this.later("corners", 300, () => {
            let now = this.readCorners();
            if (JSON.stringify(now) !== JSON.stringify(this.corners)) {
                this.corners = now;
                this.rebuild();
            }
        }));
        let preview = Gio.File.new_for_path(GLib.get_user_config_dir() + "/framedeck/shadow-preview");
        this.previewMonitor = preview.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.previewMonitor.connect("changed", () => this.later("preview", 100, () => {
            this.corners = this.readCorners();
            if (this.shadow) {
                let o = this.opening;
                this.addShadow(o.x, o.y, o.width, o.height);
            }
        }));
        this.watch(global.display, "restacked", () => this.later("shadow", 20, () => {
            this.placeShadow();
            this.placeVisualizer();
        }));
        this.watch(global.display, "in-fullscreen-changed", () => this.placeShadow());
        this.screensMonitor = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/screens.json")
            .monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.screensMonitor.connect("changed", () => this.later("screens", 300, () => {
            if (this.allScreens() !== ((this.openings || []).length > 1) && Main.layoutManager.monitors.length > 1)
                this.rebuild();
        }));
        this.dockMonitor = Gio.File.new_for_path(GLib.get_user_config_dir() + "/framedeck/dock")
            .monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this.dockMonitor.connect("changed", () => this.later("dock", 300, () => {
            if (this.dockHasTheEdge() !== this.docked)
                this.rebuild();
        }));
        // light or dark as the desktop is, at once: a theme preview, a dark mode button
        for (let [schema, key] of [["org.cinnamon.desktop.interface", "gtk-theme"], ["org.x.apps.portal", "color-scheme"]]) {
            if (!Gio.SettingsSchemaSource.get_default().lookup(schema, true))
                continue;
            let look = new Gio.Settings({schema_id: schema});
            this.looks.push(look);
            this.watch(look, "changed::" + key,
                       () => this.later("look", 300, () => { if (have("framedeck")) spawn("framedeck palette --mode system"); }));
            look.get_value(key);
        }
        for (let view of [Main.overview, Main.expo])
            for (let signal of ["showing", "hidden"])
                this.watch(view, signal, () => this.later("cover", 10, () => this.showCover()));
        // expo lays its workspaces over the whole screen: keep them below the frame's top side
        this.watch(Main.expo, "showing", () => {
            let grid = Main.expo._expo && (Main.expo._expo.actor || Main.expo._expo);
            if (grid && this.panelAt(true)) {
                let top = this.thickness()[0];
                grid.set_position(0, top);
                grid.set_size(grid.width, this.area.height - top);
            }
        });
        this.watch(Main.layoutManager, "monitors-changed", () => this.later("monitors", 300, () => this.rebuild()));
        // the bar has gone to another screen
        this.watch(global.settings, "changed::panels-enabled", () => this.later("moved", 600, () => this.home() !== this.area && this.rebuild()));
    }

    disable() {
        if (this.tabMonitor)
            this.tabMonitor.cancel();
        if (this.tabsDue)
            GLib.source_remove(this.tabsDue);
        this.tabsDue = 0;
        GLib.unlink(this.run + "/casts");
        this.handsOff();
        for (let [object, id] of this.signals)
            object.disconnect(id);
        this.signals = [];
        for (let name in this.timers)
            GLib.source_remove(this.timers[name]);
        this.timers = {};
        if (this.monitor)
            this.monitor.cancel();
        if (this.settingsMonitor)
            this.settingsMonitor.cancel();
        if (this.dockMonitor)
            this.dockMonitor.cancel();
        if (this.screensMonitor)
            this.screensMonitor.cancel();
        if (this.previewMonitor)
            this.previewMonitor.cancel();
        if (this.boardMonitor)
            this.boardMonitor.cancel();
        this.clear();
        this.showTitle(true);
        this.undressPanels();
    }

    watch(object, signal, callback) {
        this.signals.push([object, object.connect(signal, callback)]);
    }

    later(name, ms, callback) {
        if (this.timers[name])
            GLib.source_remove(this.timers[name]);
        this.timers[name] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            delete this.timers[name];
            callback();
            return GLib.SOURCE_REMOVE;
        });
    }

    every(name, ms, callback) {
        this.stop(name);
        this.timers[name] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            callback();
            return GLib.SOURCE_CONTINUE;
        });
    }

    stop(name) {
        if (this.timers[name])
            GLib.source_remove(this.timers[name]);
        delete this.timers[name];
    }

    readCorners() {
        let saved = {};
        try {
            saved = JSON.parse(readText(GLib.get_user_config_dir() + "/macmint/config.json"));
        } catch (e) {
        }
        let radius = Number.isFinite(saved.corner_radius) ? saved.corner_radius : ROUND;
        try {
            let tried = JSON.parse(readText(GLib.get_user_config_dir() + "/framedeck/shadow-preview"));
            saved = Object.assign({}, saved, typeof tried === "number" ? {frame_shadow: tried} : tried);
        } catch (e) {
        }
        let number = (value, low, high, unset) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : unset;
        return {radius: Math.max(0, Math.min(25, radius)), squircle: saved.squircle !== false,
                shadow: number(saved.frame_shadow, 0, 100, SHADOW_STRENGTH),
                size: number(saved.frame_shadow_size, 6, 60, SHADOW),
                soft: number(saved.frame_shadow_soft, 0, 100, SOFTNESS),
                over: saved.frame_shadow_over !== false};
    }

    readBoard() {
        let saved = {};
        try {
            saved = JSON.parse(readText(this.dir + "/dashboard.json")) || {};
        } catch (e) {
        }
        let pages = saved.pages;
        if (!Array.isArray(pages) && Array.isArray(saved.tabs)) {     // what 0.9 kept
            let old = {dashboard: (saved.cards || []).map(type => ({type: type})), media: [{type: "media"}],
                       performance: [{type: "system"}], apps: [{type: "apps"}]};
            let names = {dashboard: "Dashboard", media: "Media", performance: "Performance", apps: "Apps"};
            pages = saved.tabs.filter(k => k in old).map(k => ({name: names[k], cards: old[k]}));
        }
        if (Array.isArray(pages) && saved.added !== 1)          // from before 1.135: the tabs that came with it, until Settings writes them down
            pages = pages.concat(PAGES.slice(3).filter(one => !pages.some(page => page && Array.isArray(page.cards) &&
                page.cards.some(card => card && card.type === one.cards[0].type))));
        pages = (Array.isArray(pages) ? pages : PAGES).map((page, i) => ({
            name: String(page && page.name || say("Tab {}", i + 1)).slice(0, 24),
            cards: (page && Array.isArray(page.cards) ? page.cards : []).filter(card => card && card.type in CARDS).slice(0, 8)
        })).filter(page => page.cards.length).slice(0, 8);
        let number = (value, low, high, unset) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : unset;
        let places = (Array.isArray(saved.visualizer_places) ? saved.visualizer_places : ["bottom"])
            .filter((p, i, all) => ["bottom", "top", "left", "right", "circle"].indexOf(p) >= 0 && all.indexOf(p) === i);
        return {pages: pages.length ? pages : PAGES, visualizer: saved.visualizer === true,
                island_look: ISLAND_LOOKS.includes(saved.island_look) ? saved.island_look : saved.island_glass === true ? "glass" : "bar",
                island_color: /^#[0-9a-f]{6}$/i.test(saved.island_color) ? saved.island_color : "#0a84ff",
                drop_shelf: saved.drop_shelf !== false, drop_spaces: saved.drop_spaces !== false,
                island_hidden: saved.island_hidden === true,
                click: saved.dashboard_open === "click", wait: number(saved.dashboard_wait, 0.1, 1, 0.1),
                island_title: saved.island_title !== false, island_music: saved.island_music !== false, island_eyes: saved.island_eyes !== false,
                eyes: typeof saved.eyes === "string" ? saved.eyes : "cat",
                visualizer_places: places.length ? places : ["bottom"],
                visualizer_shape: saved.visualizer_shape === "square" ? "square" : "round",
                visualizer_width: number(saved.visualizer_width, 2, 30, 6),
                visualizer_height: number(saved.visualizer_height, 30, 300, 90),
                visualizer_size: number(saved.visualizer_size, 120, 700, 320),
                visualizer_on_battery: saved.visualizer_on_battery === true,
                visualizer_opacity: number(saved.visualizer_opacity, 10, 100, 100),
                photo_height: number(saved.photo_height, 30, 92, 0),
                photo_fit: saved.photo_fit === "same" ? "same" : "own", photo_beside: saved.photo_beside !== false,
                visualizer_color: /^#[0-9a-f]{6}$/i.test(saved.visualizer_color) ? saved.visualizer_color : ""};
    }

    saveBoard(change) {
        let saved = {};
        try {
            saved = JSON.parse(readText(this.dir + "/dashboard.json")) || {};
        } catch (e) {
        }
        try {
            GLib.mkdir_with_parents(this.dir, 0o700);
            GLib.file_set_contents(this.dir + "/dashboard.json", JSON.stringify(Object.assign(saved, change)));
        } catch (e) {
            global.logError(e);
        }
        this.boardChanged();
    }

    boardChanged() {
        let now = this.readBoard(), before = this.board;
        if (JSON.stringify(now) === JSON.stringify(before))
            return;
        let asked = this.wantsBoard();
        this.board = now;
        if (!asked && this.wantsBoard())
            this.startBoard();
        // only how strong the bars look: fade what is there, or a slider would start them again at every step
        // (and what nothing on show depends on)
        let rest = board => JSON.stringify(Object.assign({}, board, {visualizer_opacity: 0, click: 0, wait: 0, island_title: 0, island_music: 0, island_eyes: 0, eyes: 0,
                                                                   island_look: 0, island_color: 0, island_hidden: 0, drop_shelf: 0, drop_spaces: 0}));
        if (rest(now) === rest(before)) {
            for (let area of this.viz || [])
                area.opacity = Math.round(now.visualizer_opacity * 2.55);
            return;
        }
        if (JSON.stringify(now.pages) !== JSON.stringify(before.pages))
            this.rebuild();                                     // another width: the hover zone goes with it
        else {
            this.buildVisualizer();
            if (this.panel)
                this.showTab(this.tab);
        }
    }

    // one width for every page, or the tabs would move from under the pointer
    panelWidth() {
        let widest = Math.max(...(this.sheets || this.board.pages).map(page => page.cards.reduce((sum, c) => sum + CARDS[c.type][0] + 10, 26)));
        return Math.min(Math.max(PANEL_W, widest), this.area.width / this.scale - 80) * this.scale;
    }

    // -- music bars along the bottom of the desktop: under the windows, over the wallpaper

    buildVisualizer() {
        this.dropVisualizer();
        if (this.board.visualizer && have("parec")) {
            let m = this.area, s = this.scale, board = this.board;
            let [top, bottomSide] = this.thickness(), edge = this.edge();
            let round = Math.min(this.corners.radius, 25) * s, depth = board.visualizer_height * s;
            let x0 = m.x + edge, x1 = m.x + m.width - edge, y0 = m.y + top, y1 = m.y + m.height - bottomSide;
            let across = x1 - x0 - 2 * round, down = y1 - y0 - 2 * round;
            let ring = Math.min(board.visualizer_size * s + 2 * depth, y1 - y0, x1 - x0);
            let places = {bottom: [x0 + round, y1 - depth, across, depth], top: [x0 + round, y0, across, depth],
                          left: [x0, y0 + round, depth, down], right: [x1 - depth, y0 + round, depth, down],
                          circle: [x0 + (x1 - x0 - ring) / 2, y0 + (y1 - y0 - ring) / 2, ring, ring]};
            // one for each place chosen: a row of bars along an edge, or a drawing for the ring
            this.viz = board.visualizer_places.map(place => {
                let [x, y, w, h] = places[place];
                let area;
                if (place === "circle") {
                    area = new St.DrawingArea({reactive: false});
                    area.connect("repaint", () => this.paintRing(area));
                    area.dance = () => area.queue_repaint();
                } else {
                    area = this.barRow(place, w, h);
                }
                area.set_position(x, y);
                area.set_size(w, h);
                area.opacity = Math.round(board.visualizer_opacity * 2.55);
                global.window_group.add_child(area);
                return area;
            });
            this.placeVisualizer();
        }
        this.watchVisualizer();
    }

    // how thick the frame's sides are
    edge() {
        return EDGE * this.scale;
    }

    dropVisualizer() {
        for (let area of this.viz || [])
            area.destroy();
        this.viz = [];
    }

    placeVisualizer() {
        let first = global.window_group.get_children().find(
            a => a.meta_window && a.meta_window.get_window_type() !== Meta.WindowType.DESKTOP);
        for (let area of this.viz || []) {
            if (first)
                global.window_group.set_child_below_sibling(area, first);
            else
                global.window_group.set_child_above_sibling(area, null);
        }
    }

    // nothing is listened to while the desktop cannot be seen
    watchVisualizer() {
        if (this.viz && this.viz.length) {
            let primary = this.homeIndex();
            let covered = global.display.get_monitor_in_fullscreen(primary) ||
                global.workspace_manager.get_active_workspace().list_windows().some(
                    w => !w.minimized && w.showing_on_its_workspace() && w.get_monitor() === primary && w.maximized_horizontally && w.maximized_vertically);
            let resting = !this.board.visualizer_on_battery && this.unplugged();
            for (let area of this.viz)
                area.visible = !covered && !resting;
        }
        this.syncSound();
    }

    // is the computer running on its battery (UPower says so; where it does not, it counts as plugged in)
    unplugged() {
        if (this.power === undefined) {
            try {
                this.power = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null,
                    "org.freedesktop.UPower", "/org/freedesktop/UPower", "org.freedesktop.UPower", null);
            } catch (e) {
                this.power = null;
            }
        }
        let value = this.power && this.power.get_cached_property("OnBattery");
        return !!value && value.get_boolean();
    }

    // how loud it is at a point from 0 to 1 along a row of bars: low notes in the middle, smooth between bands
    loudness(levels, share) {
        let at = Math.abs(2 * share - 1) * (BANDS - 1), low = Math.floor(at), part = at - low;
        return levels[low] * (1 - part) + levels[Math.min(BANDS - 1, low + 1)] * part;
    }

    // a strip as wide as the screen painted by the processor made the desktop stutter: the graphics card does it
    barRow(place, w, h) {
        let row = new St.Widget({reactive: false});
        let thick = Math.round(this.board.visualizer_width * this.scale);
        let flat = place === "bottom" || place === "top";
        let length = flat ? w : h, depth = flat ? h : w, n = Math.max(1, Math.floor(length / (thick * 1.75)));
        let gap = length / n;
        let radius = this.board.visualizer_shape === "round" ? Math.floor(thick / 2 / this.scale) : 0;
        if (RowEffect) {
            let effect = new RowEffect(), [red, green, blue] = rgb(this.barColour());
            effect.give({side: ["bottom", "top", "left", "right"].indexOf(place), w: w, h: h, count: n, thick: thick, curve: radius * this.scale,
                         red: red, green: green, blue: blue});
            effect.set_enabled(false);
            row.add_effect(effect);
            row.dance = () => {
                let levels = this.levels || [], loud = levels.some(v => v > 0.02);
                if (loud)
                    effect.give({level: levels});
                if (effect.get_enabled() !== loud)          // silence costs nothing
                    effect.set_enabled(loud);
            };
            return row;
        }
        // each bar an actor of its own
        let style = `background-color: rgb(${rgb(this.barColour()).map(v => Math.round(v * 255)).join(",")}); ` +
                    `border-radius: ${radius}px;`;
        let bars = [];
        for (let i = 0; i < n; i++) {
            let bar = new St.Widget({style: style, visible: false});
            row.add_child(bar);
            bars.push({actor: bar, at: Math.round(gap * (i + 0.5) - thick / 2), tall: 0});
        }
        row.dance = () => {
            let levels = this.levels || [], loud = levels.some(v => v > 0.02);
            bars.forEach((bar, i) => {
                let level = loud ? this.loudness(levels, (i + 0.5) / n) : 0;
                let tall = loud ? Math.round(level * depth) : 0;
                if (tall === bar.tall)
                    return;
                bar.tall = tall;
                bar.actor.visible = tall > 1;
                if (tall <= 1)
                    return;
                if (flat) {
                    bar.actor.set_position(bar.at, place === "bottom" ? depth - tall : 0);
                    bar.actor.set_size(thick, tall);
                } else {
                    bar.actor.set_position(place === "left" ? 0 : depth - tall, bar.at);
                    bar.actor.set_size(tall, thick);
                }
            });
        };
        return row;
    }

    // the theme's accent, unless a colour of one's own was picked for the bars
    barColour() {
        return this.board.visualizer_color || this.colors.accent;
    }

    paintRing(area) {
        let cr = area.get_context();
        let [w, h] = area.get_surface_size();
        let levels = this.levels || [];
        if (levels.some(v => v > 0.02)) {
            let thick = this.board.visualizer_width * this.scale, step = thick * 1.75;
            let round = this.board.visualizer_shape === "round", cap = round ? thick / 2 : 0;
            cr.setLineWidth(thick);
            cr.setLineCap(round ? 1 : 0);
            let reach = Math.min(this.board.visualizer_height * this.scale, w * 0.3), inner = w / 2 - reach;
            let n = Math.max(24, Math.floor(2 * Math.PI * inner / step));
            for (let i = 0; i < n; i++) {
                let angle = 2 * Math.PI * i / n + Math.PI / 2;
                let level = this.loudness(levels, (i / n + 0.5) % 1);       // low notes at the bottom
                let dx = Math.cos(angle), dy = Math.sin(angle), tall = Math.max(thick, level * reach);
                let end = Math.max(cap + 0.1, tall - cap);
                ink(cr, this.barColour(), 1);      // how see-through is the slider's business
                cr.moveTo(w / 2 + dx * (inner + cap), h / 2 + dy * (inner + cap));
                cr.lineTo(w / 2 + dx * (inner + end), h / 2 + dy * (inner + end));
                cr.stroke();
            }
        }
        cr.$dispose();
    }

    syncSound() {
        let page = this.bars && this.playing, desktop = (this.viz || []).some(area => area.visible);
        let now = GLib.get_monotonic_time() / 1e6;
        if (!page && desktop && this.sound && now - this.heard > 10) {
            this.stopSound();
            this.wakeAt = now + 3;
        }
        if (page || (desktop && now >= (this.wakeAt || 0)))
            this.startSound(page);
        else
            this.stopSound();
    }

    shape(radius) {
        return corner(Math.min(radius, this.corners.radius) * this.scale, this.corners.squircle);
    }

    readColors() {
        try {
            this.colors = Object.assign({}, DEFAULT, JSON.parse(readText(this.dir + "/palette.json")));
        } catch (e) {
            this.colors = DEFAULT;
        }
    }

    // -- the Cinnamon panels: they stay, painted as part of the frame

    dressPanels() {
        let want = `background-color: ${this.colors.surface}; background-gradient-direction: none; border: 0px; box-shadow: none;`;
        for (let panel of Main.panelManager.panels) {
            if (!panel)
                continue;
            let actor = panel.actor;
            if (!this.dressed.has(actor)) {
                let before = actor.get_style();
                let signals = ["notify::style", "notify::style-class"].map(
                    name => actor.connect(name, () => this.later("dress", 50, () => this.dressPanels())));
                actor.connect("destroy", () => this.dressed.delete(actor));
                this.dressed.set(actor, [before, signals, actor.has_style_class_name("mm-dark")]);
            }
            if (actor.get_style() !== want)
                actor.set_style(want);
            let shade = this.colors.mode === "light" ? "framedeck-light" : "framedeck-dark";
            for (let name of ["framedeck-panel", "framedeck-text", shade])
                if (!actor.has_style_class_name(name))
                    actor.add_style_class_name(name);
            let other = shade === "framedeck-light" ? "framedeck-dark" : "framedeck-light";
            if (actor.has_style_class_name(other))
                actor.remove_style_class_name(other);
            // MacMint's menu bar colours its words by these classes; they have to suit the frame, not the wallpaper
            if (actor.has_style_class_name("mm-dark") !== (this.colors.mode === "light"))
                actor[this.colors.mode === "light" ? "add_style_class_name" : "remove_style_class_name"]("mm-dark");
            // and the size and weight chosen for the menu bar stay, maximized window or not (the bar's own
            // extension takes them away then, and the clock would shrink)
            for (let name of this.textClasses())
                if (!actor.has_style_class_name(name))
                    actor.add_style_class_name(name);
        }
    }

    // Tray icons are pictures the programs hand over: a white one is lost on a light frame, a black one
    // on a dark frame. Those without colour get turned round; coloured ones are left alone.
    inkIcons() {
        let light = this.colors.mode === "light";
        let visit = actor => {
            if (actor instanceof St.Icon) {
                let tone = this.toneOf(actor);
                let lost = tone !== null && (light ? tone > 0.6 : tone < 0.4);
                let effect = actor.get_effect("framedeck-ink");
                if (effect && (!lost || effect.forLight !== light)) {
                    actor.remove_effect(effect);
                    effect = null;
                }
                if (lost && !effect) {
                    effect = new Clutter.BrightnessContrastEffect();
                    effect.set_brightness(light ? -1.0 : 1.0);
                    effect.forLight = light;
                    actor.add_effect_with_name("framedeck-ink", effect);
                }
            }
            actor.get_children().forEach(visit);
        };
        for (let actor of this.dressed.keys())
            visit(actor);
    }

    // how light a colourless icon is (0..1); null for a coloured or symbolic one
    toneOf(actor) {
        let path = null;
        try {
            if (actor.gicon && actor.gicon.get_file)
                path = actor.gicon.get_file().get_path();
            else if (actor.icon_name && actor.icon_name.startsWith("/"))
                path = actor.icon_name;
            else if (actor.icon_name && !actor.icon_name.endsWith("-symbolic") && actor.icon_type !== St.IconType.SYMBOLIC) {
                let info = Gtk.IconTheme.get_default().lookup_icon(actor.icon_name, 24, 0);
                path = info ? info.get_filename() : null;
            }
        } catch (e) {
        }
        if (!path || path.indexOf("-symbolic") >= 0)
            return null;
        if (!this.tones.has(path)) {
            let tone = null;
            try {
                let p = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, 24, 24, true);
                let data = p.get_pixels(), n = p.get_n_channels(), stride = p.get_rowstride();
                let weight = 0, luma = 0, colour = 0;
                for (let y = 0; y < p.get_height(); y++) {
                    for (let x = 0; x < p.get_width(); x++) {
                        let i = y * stride + x * n, a = n === 4 ? data[i + 3] / 255 : 1;
                        let r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
                        weight += a;
                        luma += a * (0.2126 * r + 0.7152 * g + 0.0722 * b);
                        colour += a * (Math.max(r, g, b) - Math.min(r, g, b));
                    }
                }
                if (weight && colour / weight < 0.15)
                    tone = luma / weight;
            } catch (e) {
            }
            this.tones.set(path, tone);
        }
        return this.tones.get(path);
    }

    // weight, clock size and title size, as MacMint's Menu bar settings wrote them
    textClasses() {
        let line = readText(GLib.get_user_config_dir() + "/macmint/panelbg.style").split("\n")[1] || "";
        return line.split(/\s+/).filter(name => /^mm-(w|cs|ts)\d+$/.test(name));
    }

    undressPanels() {
        let plain = actor => {
            if (actor instanceof St.Icon)
                actor.remove_effect_by_name("framedeck-ink");
            actor.get_children().forEach(plain);
        };
        for (let actor of this.dressed.keys())
            plain(actor);
        for (let [actor, [before, signals, dark]] of this.dressed) {
            for (let signal of signals)
                actor.disconnect(signal);
            actor[dark ? "add_style_class_name" : "remove_style_class_name"]("mm-dark");
            for (let name of ["framedeck-panel", "framedeck-text", "framedeck-light", "framedeck-dark"])
                actor.remove_style_class_name(name);
            actor.set_style(before);
        }
        this.dressed.clear();
    }

    // the screen the menu bar is on: Cinnamon may have put it on another one than the main screen. No bar: the main screen
    homeIndex() {
        let screens = Main.layoutManager.monitors, main = Main.layoutManager.primaryIndex;
        let bars = Main.panelManager.panels.filter(p => p && screens[p.monitorIndex] && p.actor.get_height() > 0 &&
            p.actor.y < screens[p.monitorIndex].y + screens[p.monitorIndex].height / 2).map(p => p.monitorIndex);
        return !bars.length || bars.includes(main) ? main : bars[0];
    }

    home() {
        return Main.layoutManager.monitors[this.homeIndex()];
    }

    // the panel on that screen's top (or bottom) side, if there is one
    panelAt(top) {
        let index = this.homeIndex(), m = Main.layoutManager.monitors[index];
        return Main.panelManager.panels.find(p => p && p.monitorIndex === index &&
                                             p.actor.get_height() > 0 && (p.actor.y < m.y + m.height / 2) === top) || null;
    }

    // how thick the frame's top and bottom sides are: the panel where there is one
    thickness() {
        return [true, false].map(top => {
            let panel = this.panelAt(top);
            return panel ? Math.round(panel.actor.get_height()) : EDGE * this.scale;
        });
    }

    // -- the frame

    // WaveDock says so by leaving its process id in this file
    dockHasTheEdge() {
        let pid = parseInt(readText(GLib.get_user_config_dir() + "/framedeck/dock"));
        return pid > 0 && GLib.file_test("/proc/" + pid, GLib.FileTest.EXISTS);
    }

    add(actor, struts, input) {
        Main.layoutManager.addChrome(actor, {affectsStruts: struts, affectsInputRegion: input, visibleInFullscreen: false});
        this.chrome.push(actor);
        return actor;
    }

    // The frame casts one shadow onto the desktop, along the edge of its opening. Whatever grows out of the
    // frame (the dashboard, notifications, GlassDeck, WaveDock) is a `tab`: the edge goes round it. The part of
    // the shadow next to a tab is drawn by itself, just below that tab; the rest is cut out there.
    addShadow(x, y, w, h) {
        if (this.shadow)
            this.shadow.destroy();
        let shape = corner(this.corners.radius * this.scale, this.corners.squircle);
        this.opening = {x: x, y: y, width: w, height: h, monitor: this.homeIndex()};
        this.openings = [this.opening];
        this.shadow = new St.Widget({reactive: false});
        global.window_group.add_child(this.shadow);
        this.strips = [];
        this.addStrips(this.opening, shape);
        this.cutShadow();
        this.placeShadow();
    }

    addStrips(o, shape) {
        let {x, y, width: w, height: h} = o;
        let band = Math.ceil(shape.reach) + this.reach();
        band = Math.min(band, Math.floor(h / 2), Math.floor(w / 2));
        this.strips.push(...[
            {x: x, y: y, width: w, height: band},
            {x: x, y: y + h - band, width: w, height: band},
            {x: x, y: y + band, width: band, height: h - 2 * band, down: true},
            {x: x + w - band, y: y + band, width: band, height: h - 2 * band, down: true},
        ].map(rect => ({rect: rect, down: rect.down === true, shape: shape, areas: [], opening: o})));
    }

    // the opening a rectangle lies in: a tab belongs to the screen its middle is on
    openingAt(r) {
        let x = r.x + r.width / 2, y = r.y + r.height / 2;
        return (this.openings || []).find(o => x >= o.x && x <= o.x + o.width && y >= o.y - 80 && y <= o.y + o.height + 80) ||
               this.opening;
    }

    reach() {
        return Math.round(this.corners.size * this.scale);
    }

    paintStrip(area, strip) {
        let cr = area.get_context(), o = strip.opening;
        if (this.corners.shadow) {
            cr.translate(o.x - strip.rect.x, o.y - strip.rect.y);
            cr.translate(1, 1);                 // not over the frame's one-pixel rim, as the tabs' shadows
            roundedPath(cr, o.width - 2, o.height - 2, strip.shape);
            cr.translate(-1, -1);
            cr.clip();
            this.cast(cr, () => roundedPath(cr, o.width, o.height, strip.shape));
        }
        cr.$dispose();
    }

    // Show each strip but for the stretches the tabs draw themselves. Nothing is painted again for that: a strip
    // is shown once for every stretch left of it, each time clipped to that stretch, so a dock on the move costs
    // next to nothing.
    cutShadow() {
        if (!this.shadow)
            return;
        let cuts = Object.keys(this.tabs).map(name => this.tabs[name].cut).filter(cut => cut);
        for (let strip of this.strips) {
            let r = strip.rect, long = strip.down ? r.height : r.width, left = [[0, long]];
            for (let c of cuts) {
                if (c.x >= r.x + r.width || c.x + c.width <= r.x || c.y >= r.y + r.height || c.y + c.height <= r.y)
                    continue;
                let from = strip.down ? c.y - r.y : c.x - r.x, to = from + (strip.down ? c.height : c.width);
                let rest = [];
                for (let [a, b] of left) {
                    if (from > a)
                        rest.push([a, Math.min(b, from)]);
                    if (to < b)
                        rest.push([Math.max(a, to), b]);
                }
                left = rest.filter(([a, b]) => b > a);
            }
            while (strip.areas.length < left.length) {
                let area = new St.DrawingArea({reactive: false});
                area.set_position(r.x, r.y);
                area.set_size(r.width, r.height);
                area.connect("repaint", () => this.paintStrip(area, strip));
                this.shadow.add_child(area);
                strip.areas.push(area);
            }
            strip.areas.forEach((area, i) => {
                area.visible = i < left.length && !global.display.get_monitor_in_fullscreen(strip.opening.monitor);
                if (area.visible) {
                    let [a, b] = left[i];
                    if (strip.down)
                        area.set_clip(0, a, r.width, b - a);
                    else
                        area.set_clip(a, 0, b - a, r.height);
                }
            });
        }
    }

    // The profile is laid down line by line, each replacing what the wider one before it left: every distance from
    // the edge gets exactly its own strength. (Faint lines added up on top of each other came out in bands.)
    cast(cr, path, shown) {
        let reach = this.reach(), peak = this.corners.shadow / 100 * 0.55, fall = 1.2 + this.corners.soft / 50;
        cr.pushGroup();
        cr.setOperator(imports.cairo.Operator.SOURCE);
        cr.setLineJoin(1);
        for (let i = reach; i >= 1; i--) {
            cr.setSourceRGBA(0, 0, 0, peak * Math.pow(1 - (i - 0.5) / reach, fall));
            cr.setLineWidth(2 * i);
            path();
            cr.stroke();
        }
        cr.popGroupToSource();
        if (shown)
            shown();
        else
            cr.paint();
    }

    // Over the windows, the frame's shadow falls on whatever reaches its edges, the same all the way round;
    // otherwise it lies on the desktop, under them. A full screen window has neither.
    placeShadow() {
        if (!this.shadow)
            return;
        let over = this.corners.over;
        let first = !over && global.window_group.get_children().find(
            a => a !== this.shadow && a.meta_window && a.meta_window.get_window_type() !== Meta.WindowType.DESKTOP);
        if (first)
            global.window_group.set_child_below_sibling(this.shadow, first);
        else
            global.window_group.set_child_above_sibling(this.shadow, null);
        this.cutShadow();       // none on a screen where something fills it
        for (let name in this.tabs)
            this.drawTab(name);
    }

    // rect: the tab's body; sides: the sides of the opening it grows out of ("t", "tr", "b");
    // over: the actor it is drawn by (ours), or pid: the program whose window it is
    setTab(name, rect, sides, over, pid) {
        this.tabs[name] = Object.assign(this.tabs[name] || {}, {rect: rect, sides: sides, over: over, pid: pid});
        this.drawTab(name);
    }

    removeTab(name, over) {
        let tab = this.tabs[name];
        if (!tab || (over && tab.over !== over))
            return;
        if (tab.area)
            tab.area.destroy();
        delete this.tabs[name];
        this.cutShadow();
    }

    // the window (or our widget) the tab is drawn by
    tabActor(tab) {
        if (tab.over)
            return tab.over;
        let inside = a => {
            let w = a.meta_window, f = w && w.get_frame_rect(), r = tab.rect;
            return w && w.get_pid() === tab.pid && a.visible && f.x <= r.x + r.width / 2 &&
                   f.x + f.width >= r.x + r.width / 2 && f.y <= r.y + r.height / 2 && f.y + f.height >= r.y + r.height / 2;
        };
        for (let group of [global.top_window_group, global.window_group]) {
            let found = group && group.get_children().find(inside);
            if (found)
                return found;
        }
        return null;
    }

    drawTab(name) {
        let tab = this.tabs[name];
        if (!tab || !this.opening || !this.shadow)
            return;
        let o = this.openingAt(tab.rect);
        let s = this.scale, shape = corner(this.corners.radius * s, this.corners.squircle);
        let flare = shape.reach, reach = this.reach(), pad = flare + reach, r = tab.rect;
        let left = Math.max(o.x, r.x - pad), right = Math.min(o.x + o.width, r.x + r.width + pad);
        let top = o.y, bottom = o.y + o.height;
        if (tab.sides.indexOf("b") >= 0)
            top = Math.max(o.y, r.y - reach);
        else
            bottom = Math.min(o.y + o.height, r.y + r.height + (tab.sides === "tr" ? pad : reach));
        if (tab.sides === "tr")
            right = o.x + o.width;
        if (right <= left || bottom <= top || !this.corners.shadow) {
            tab.region = tab.cut = null;
            if (tab.area)
                tab.area.hide();
            this.cutShadow();
            return;
        }
        tab.region = {x: left, y: top, width: right - left, height: bottom - top};
        // the windows lying over this stretch of the edge: there the frame's shadow is out of sight,
        // and the tab's has to thin out by itself instead of stopping short
        let near = 2 * reach;
        tab.covering = this.corners.over ? [] : global.get_window_actors().filter(a => a.visible && a.meta_window &&
                [Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG,
                 Meta.WindowType.UTILITY].indexOf(a.meta_window.get_window_type()) >= 0 && a !== this.tabActor(tab))
            .map(a => a.meta_window.get_frame_rect())
            .filter(w => w.x < right + near && w.x + w.width > left - near && w.y < bottom + near && w.y + w.height > top - near)
            .map(w => ({x: w.x, y: w.y, width: w.width, height: w.height}));
        // what the frame's own shadow leaves out: only its band along that edge, so that a tab sliding
        // in does not make the whole screen's shadow be drawn again at every step
        let cut = tab.sides === "tr" ? tab.region :
                  {x: left, y: tab.sides === "b" ? o.y + o.height - reach : o.y, width: right - left, height: reach};
        if (JSON.stringify(tab.cut) !== JSON.stringify(cut)) {
            tab.cut = cut;
            this.cutShadow();
        }
        let region = tab.region;
        let area = tab.area;
        if (!area) {
            area = tab.area = new St.DrawingArea({reactive: false});
            area.connect("repaint", () => this.paintTab(area, this.tabs[name]));
        }
        let spread = 2 * reach;         // room for the ends that fade out along the edge
        area.set_position(left - spread, top - spread);
        area.set_size(region.width + 2 * spread, region.height + 2 * spread);
        // just below what draws the tab; over the windows that way
        let actor = this.tabActor(tab), parent = actor && actor.get_parent();
        if (parent === global.top_window_group) {
            // Cinnamon takes everything in there for a window: stay just outside
            actor = parent;
            parent = actor.get_parent() === Main.uiGroup ? Main.uiGroup : null;
            if (!parent)
                actor = null, parent = Main.uiGroup;
        }
        if (!parent) {
            parent = global.window_group;
            actor = null;
        }
        if (area.get_parent() !== parent) {
            if (area.get_parent())
                area.get_parent().remove_child(area);
            parent.add_child(area);
        }
        if (actor)
            parent.set_child_below_sibling(area, actor);
        else
            parent.set_child_above_sibling(area, this.shadow.get_parent() === parent ? this.shadow : null);
        area.show();
        area.queue_repaint();
    }

    // the edge of the opening where it goes round this tab, closed far away so that only that edge shows
    tabPath(cr, tab) {
        let s = this.scale, shape = corner(this.corners.radius * s, this.corners.squircle), o = this.openingAt(tab.rect);
        let {x, y, width: w, height: h} = tab.rect;
        let f = Math.min(shape.reach, tab.sides === "b" ? h / 2 : h), r = Math.min(shape.reach, w / 2, h / 2), q = quarter(shape.p);
        let L = x - f - 2000, T = o.y, B = o.y + o.height, R = o.x + o.width, far = 2000;
        cr.newPath();
        if (tab.sides === "b") {
            cr.moveTo(L, B);
            for (let [c, n] of q)                       // up out of the bottom edge
                cr.lineTo(x - f + f * n, B - f + f * c);
            for (let [c, n] of q)
                cr.lineTo(x + r - r * c, y + r - r * n);
            for (let [c, n] of q)
                cr.lineTo(x + w - r + r * n, y + r - r * c);
            for (let [c, n] of q)                       // and down into it again
                cr.lineTo(x + w + f - f * c, B - f + f * n);
            cr.lineTo(x + w + f + far, B);
            cr.lineTo(x + w + f + far, B - far);
            cr.lineTo(L, B - far);
        } else {
            cr.moveTo(L, T);
            if (tab.over) {                             // ours: exactly as it is drawn
                hangingEdge(cr, shape, x, T, w, y + h - T, tab.sides === "tr" ? R : undefined);
                f = tabCorners(shape, w, y + h - T)[0];
            } else {
                for (let [c, n] of q)                   // down out of the bar
                    cr.lineTo(x - f + f * n, T + f - f * c);
                for (let [c, n] of q)
                    cr.lineTo(x + r - r * c, y + h - r + r * n);
            }
            if (tab.over && tab.sides === "tr") {
                cr.lineTo(R, y + h + f + far);
            } else if (tab.over) {
                cr.lineTo(x + w + f + far, T);
                cr.lineTo(x + w + f + far, T + far);
            } else if (tab.sides === "tr") {
                for (let [c, n] of q)                   // into the frame's right side
                    cr.lineTo(R - f + f * n, y + h + f - f * c);
                cr.lineTo(R, y + h + f + far);
            } else {
                for (let [c, n] of q)
                    cr.lineTo(x + w - r + r * n, y + h - r + r * c);
                for (let [c, n] of q)
                    cr.lineTo(x + w + f - f * c, T + f - f * n);
                cr.lineTo(x + w + f + far, T);
                cr.lineTo(x + w + f + far, T + far);
            }
            cr.lineTo(L, tab.sides === "tr" ? y + h + f + far : T + far);
        }
        cr.closePath();
    }

    castTab(cr, tab) {
        this.tabPath(cr, tab);
        cr.clip();
        this.cast(cr, () => this.tabPath(cr, tab));
    }

    // The dashboard's shadow is too much work to be drawn anew at every step of its way out of the bar, and only its
    // straight sides grow. So it is drawn once, for a low tab, and from then on that picture is pulled apart there.
    stretchShadow(cr, tab) {
        if (tab.sides !== "t" || !tab.over)
            return false;
        let g = tab.region, r = tab.rect, s = this.scale, reach = this.reach(), straight = 8;
        let shape = corner(this.corners.radius * s, this.corners.squircle);
        let end = Math.ceil(shape.reach + reach) + 1, low = 2 * end + straight;     // all of either end, and some of the sides
        if (r.height < low || g.y !== r.y || r.width < 2 * end)
            return false;
        let key = JSON.stringify([r.x, r.y, r.width, g.x, g.width, s, this.corners]);
        if (!this.stretched || this.stretched.key !== key) {
            let picture = new imports.cairo.ImageSurface(imports.cairo.Format.ARGB32, Math.ceil(g.width), low + reach);
            let its = new imports.cairo.Context(picture);
            its.translate(-g.x, -g.y);
            this.castTab(its, Object.assign({}, tab, {rect: {x: r.x, y: r.y, width: r.width, height: low}}));
            its.$dispose();
            this.stretched = {key: key, picture: picture};
        }
        let picture = this.stretched.picture;
        // rows of the picture from `from` on, `rows` of them, over `height` from `y` down
        let lay = (from, rows, y, height) => {
            cr.save();
            cr.rectangle(g.x, y, g.width, height);
            cr.clip();
            cr.translate(g.x, y);
            cr.scale(1, height / rows);
            cr.setSourceSurface(picture, 0, -from);
            cr.paint();
            cr.restore();
        };
        let bottom = Math.floor(r.y + r.height) - end, part = r.height - Math.floor(r.height);
        lay(0, end, r.y, end);
        // from the middle of the straight stretch: its neighbours are the same, so nothing blurs into it
        lay(end + 3, 2, r.y + end, bottom - r.y - end);
        cr.save();
        cr.rectangle(g.x, bottom, g.width, end + reach + 1);
        cr.clip();
        cr.setSourceSurface(picture, g.x, bottom + part - end - straight);
        cr.paint();
        cr.restore();
        return true;
    }

    paintTab(area, tab) {
        let cr = area.get_context();
        if (tab && tab.region) {
            let r = tab.region, o = this.openingAt(tab.rect), [ax, ay] = area.get_position();
            let reach = this.reach();
            cr.translate(-ax, -ay);
            // never outside the opening, its rounded corners too, nor over the frame's one-pixel rim
            cr.translate(o.x + 1, o.y + 1);
            roundedPath(cr, o.width - 2, o.height - 2, corner(this.corners.radius * this.scale, this.corners.squircle));
            cr.translate(-o.x - 1, -o.y - 1);
            cr.clip();
            cr.save();
            cr.rectangle(r.x, r.y, r.width, r.height);
            cr.clip();
            if (!this.stretchShadow(cr, tab))
                this.castTab(cr, tab);
            cr.restore();
            if (tab.covering.length) {
                for (let w of tab.covering)
                    cr.rectangle(w.x, w.y, w.width, w.height);
                cr.clip();
                for (let end of this.ends(tab))
                    this.fade(cr, end);
            }
        }
        cr.$dispose();
    }

    // where a tab's shadow goes on along the edge beyond the tab
    ends(tab) {
        let r = tab.region, o = r && this.openingAt(tab.rect), reach = this.reach();
        if (!r || !o)
            return [];
        let T = o.y, B = o.y + o.height, R = o.x + o.width, long = 2 * reach, out = [];
        let edge = tab.sides === "b" ? B : T, band = tab.sides === "b" ? B - reach : T;
        if (r.x > o.x)
            out.push({from: [r.x, edge], to: [r.x - long, edge], rect: {x: r.x - long, y: band, width: long, height: reach}});
        if (tab.sides === "tr")
            out.push({from: [R, r.y + r.height], to: [R, r.y + r.height + long],
                      rect: {x: R - reach, y: r.y + r.height, width: reach, height: long}});
        else if (r.x + r.width < R)
            out.push({from: [r.x + r.width, edge], to: [r.x + r.width + long, edge],
                      rect: {x: r.x + r.width, y: band, width: long, height: reach}});
        return out;
    }

    // the edge's shadow along one end, thinning out
    fade(cr, end) {
        let [x0, y0] = end.from, [x1, y1] = end.to, r = end.rect;
        cr.save();
        cr.rectangle(r.x, r.y, r.width, r.height);
        cr.clip();
        this.cast(cr, () => {
            cr.newPath();
            cr.moveTo(x0, y0);
            cr.lineTo(x1, y1);
        }, () => {
            let along = new imports.cairo.LinearGradient(x0, y0, x1, y1);
            along.addColorStopRGBA(0, 0, 0, 0, 1);
            along.addColorStopRGBA(1, 0, 0, 0, 0);
            cr.mask(along);
        });
        cr.restore();
    }

    // tabs of other programs: each leaves a small file in the runtime directory while its tab is out
    readTabs() {
        let seen = {};
        try {
            let files = Gio.File.new_for_path(this.run).enumerate_children("standard::name", 0, null);
            let info;
            while ((info = files.next_file(null))) {
                let name = info.get_name();
                if (!name.endsWith(".tab"))
                    continue;
                try {
                    let t = JSON.parse(readText(this.run + "/" + name));
                    if (![t.x, t.y, t.width, t.height, t.pid].every(Number.isFinite) || !GLib.file_test("/proc/" + t.pid, GLib.FileTest.EXISTS))
                        continue;
                    seen["app:" + name] = t;
                } catch (e) {
                }
            }
        } catch (e) {
        }
        for (let name in this.tabs)
            if (name.startsWith("app:") && !seen[name])
                this.removeTab(name);
        for (let name in seen) {
            let t = seen[name];
            this.setTab(name, {x: t.x, y: t.y, width: t.width, height: t.height},
                        t.sides === "b" ? "b" : t.sides === "tr" ? "tr" : "t", null, t.pid);
        }
    }

    clear() {
        this.dropVisualizer();
        this.close(true);
        this.dropOld();
        if (this.cover) {
            Main.layoutManager.removeChrome(this.cover);
            this.cover.destroy();
            this.cover = null;
        }
        if (this.shadow)
            this.shadow.destroy();
        this.shadow = null;
        for (let name in this.tabs) {
            if (this.tabs[name].area)
                this.tabs[name].area.destroy();
            this.tabs[name].area = null;
            this.tabs[name].region = this.tabs[name].cut = null;
        }
        for (let actor of this.chrome) {
            Main.layoutManager.removeChrome(actor);
            actor.destroy();
        }
        this.chrome = [];
        if (this.cover) {
            Main.layoutManager.removeChrome(this.cover);
            this.cover.destroy();
        }
        this.panel = this.cover = null;
    }

    // the window views (scale, expo) take the panel away: the frame keeps its top side meanwhile. The strip
    // is only there while they are up, and looked after every second: left behind, it would hide the bar
    showCover() {
        let wanted = (Main.overview.visible || Main.expo.visible) && !!this.panelAt(true);
        if (wanted && !this.cover) {
            let m = this.area;
            this.cover = new St.Widget({style: "background-color: " + this.colors.surface + ";", reactive: false});
            this.cover.set_position(m.x, m.y);
            this.cover.set_size(m.width, this.thickness()[0]);
            Main.layoutManager.addChrome(this.cover, {affectsStruts: false, affectsInputRegion: false});
        } else if (!wanted && this.cover) {
            Main.layoutManager.removeChrome(this.cover);
            this.cover.destroy();
            this.cover = null;
        }
    }

    // the words in the middle of the bar make way for the dashboard's tabs
    showTitle(on) {
        this.stop("title");
        this.leaving = null;
        for (let panel of Main.panelManager.panels) {
            let box = panel && panel._centerBox;
            if (box && box.opacity !== (on ? 255 : 0))
                box.ease({opacity: on ? 255 : 0, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
    }

    rebuild() {
        this.close(true);
        this.dropOld();
        this.old = this.chrome;
        this.chrome = [];
        this.build();
        for (let actor of this.chrome) {
            if (!actor.visible)
                continue;
            actor.opacity = 0;
            actor.ease({opacity: 255, duration: 400, mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD});
        }
        this.later("old", 450, () => this.dropOld());
        if (this.toasts)
            this.toasts.later();
    }

    dropOld() {
        for (let actor of this.old || []) {
            Main.layoutManager.removeChrome(actor);
            actor.destroy();
        }
        this.old = [];
    }

    build() {
        let c = this.colors, s = this.scale;
        let m = this.home();
        this.area = m;
        let edge = EDGE * s;
        let [top, bottomSide] = this.thickness();
        this.built = [top, bottomSide].join();
        this.dressPanels();
        let shape = corner(this.corners.radius * s, this.corners.squircle), round = Math.ceil(shape.reach);
        let strip = (x, y, w, h) => {
            let actor = new St.Widget({style: "background-color: " + c.surface + ";", reactive: false});
            actor.set_position(x, y);
            actor.set_size(w, h);
            return this.add(actor, true, false);
        };
        if (!this.panelAt(true))
            strip(m.x + edge, m.y, m.width - 2 * edge, top);
        if (!this.panelAt(false))
            strip(m.x + edge, m.y + m.height - bottomSide, m.width - 2 * edge, bottomSide);
        let sideTop = this.panelAt(true) ? m.y + top : m.y;
        let sideHeight = m.y + m.height - (this.panelAt(false) ? bottomSide : 0) - sideTop;
        strip(m.x, sideTop, edge, sideHeight);
        strip(m.x + m.width - edge, sideTop, edge, sideHeight);

        let x0 = m.x + edge, y0 = m.y + top, x1 = m.x + m.width - edge - round, y1 = m.y + m.height - bottomSide - round;
        this.docked = !this.panelAt(false) && this.dockHasTheEdge();
        let lines = [[x0 + round, y0, x1 - x0 - round, 1],
                     [x0, y0 + round, 1, y1 - y0 - round], [m.x + m.width - edge - 1, y0 + round, 1, y1 - y0 - round]];
        if (!this.docked)       // a dock that rises out of the frame draws the bottom line itself
            lines.push([x0 + round, m.y + m.height - bottomSide - 1, x1 - x0 - round, 1]);
        for (let [x, y, w, h] of lines) {
            let line = new St.Widget({style: "background-color: " + c.soft + ";", reactive: false});
            line.set_position(x, y);
            line.set_size(w, h);
            this.add(line, false, false);
        }

        if (this.shadow)
            this.shadow.destroy();
        // what the others need: that the shadow is cast for them, and where the pointer opens the dashboard
        let zone = this.zone();
        try {
            GLib.file_set_contents(this.run + "/casts",
                                   JSON.stringify({zone: [zone.x, zone.y, zone.width, zone.height].map(Math.round)}));
        } catch (e) {
            global.logError(e);
        }
        this.addShadow(x0, y0, m.width - 2 * edge, m.height - top - bottomSide);
        this.buildOthers(shape, round);
        this.buildVisualizer();

        this.cover = null;
        this.showCover();

        this.addCorners(x0, y0, x1, y1, shape, round);
    }

    // rounded inner corners: drawn for the top left one, mirrored for the others
    addCorners(x0, y0, right, bottom, shape, round) {
        let c = this.colors;
        for (let [x, y, flipX, flipY] of [[x0, y0, 1, 1], [right, y0, -1, 1], [x0, bottom, 1, -1], [right, bottom, -1, -1]]) {
            if (!round)
                break;
            let area = new St.DrawingArea({reactive: false});
            area.set_position(x, y);
            area.set_size(round, round);
            area.connect("repaint", () => {
                let cr = area.get_context();
                let [w, h] = area.get_surface_size();
                cr.translate(flipX < 0 ? w : 0, flipY < 0 ? h : 0);
                cr.scale(flipX, flipY);
                let curve = inset => quarter(shape.p).map(([c, s]) => [w - (w - inset) * c, h - (h - inset) * s]);
                ink(cr, c.surface, 1);
                cr.moveTo(0, 0);
                for (let [px, py] of curve(0))
                    cr.lineTo(px, py);
                cr.closePath();
                cr.fill();
                ink(cr, c.soft, 1);
                cr.setLineWidth(1);
                let line = curve(0.5);
                cr.moveTo(...line[0]);
                for (let [px, py] of line.slice(1))
                    cr.lineTo(px, py);
                cr.stroke();
                cr.$dispose();
            });
            this.add(area, false, false);
        }
    }

    // every other screen gets the frame too: its four sides, its corners and its shadow. The bar, the dashboard,
    // the notifications and the visualizer stay with the main screen.
    buildOthers(shape, round) {
        if (!this.allScreens())
            return;
        let c = this.colors, edge = EDGE * this.scale, primary = this.homeIndex();
        let dockToo = readText(GLib.get_user_config_dir() + "/framedeck/dock").indexOf("all") >= 0 && this.dockHasTheEdge();
        Main.layoutManager.monitors.forEach((m, index) => {
            if (index === primary)
                return;
            // a Cinnamon panel there is that side of the frame
            let panels = Main.panelManager.panels.filter(p => p && p.monitorIndex === index && p.actor.get_height() > 0);
            let above = panels.find(p => p.actor.y < m.y + m.height / 2), below = panels.find(p => p.actor.y >= m.y + m.height / 2);
            let top = above ? Math.round(above.actor.get_height()) : edge, foot = below ? Math.round(below.actor.get_height()) : edge;
            let block = (colour, x, y, w, h, struts) => {
                let actor = new St.Widget({style: "background-color: " + colour + ";", reactive: false});
                actor.set_position(x, y);
                actor.set_size(w, h);
                return this.add(actor, struts, false);
            };
            if (!above)
                block(c.surface, m.x + edge, m.y, m.width - 2 * edge, top, true);
            if (!below)
                block(c.surface, m.x + edge, m.y + m.height - foot, m.width - 2 * edge, foot, true);
            let sideTop = above ? m.y + top : m.y, sideFoot = m.y + m.height - (below ? foot : 0);
            block(c.surface, m.x, sideTop, edge, sideFoot - sideTop, true);
            block(c.surface, m.x + m.width - edge, sideTop, edge, sideFoot - sideTop, true);
            let x0 = m.x + edge, y0 = m.y + top, x1 = m.x + m.width - edge - round, y1 = m.y + m.height - foot - round;
            block(c.soft, x0 + round, y0, x1 - x0 - round, 1, false);
            block(c.soft, x0, y0 + round, 1, y1 - y0 - round, false);
            block(c.soft, m.x + m.width - edge - 1, y0 + round, 1, y1 - y0 - round, false);
            if (!(dockToo && !below))
                block(c.soft, x0 + round, m.y + m.height - foot - 1, x1 - x0 - round, 1, false);
            let opening = {x: x0, y: y0, width: m.width - 2 * edge, height: m.height - top - foot, monitor: index};
            this.openings.push(opening);
            this.addStrips(opening, shape);
            this.addCorners(x0, y0, x1, y1, shape, round);
        });
        this.cutShadow();
    }

    // MacMint: Settings, Features, Second screen
    allScreens() {
        try {
            return JSON.parse(readText(GLib.get_user_config_dir() + "/macmint/screens.json")).frame_all !== false;
        } catch (e) {
            return true;
        }
    }

    // where resting the pointer brings the dashboard down: the middle of the top side
    zone() {
        let m = this.area, s = this.scale, panel = this.panelAt(true);
        // as wide as the dashboard itself, the whole height of the bar
        let width = Math.min(this.panelWidth(), m.width);
        return {x: m.x + (m.width - width) / 2, width: width, y: m.y, height: this.thickness()[0]};
    }

    inZone(x, y) {
        let z = this.zone();
        return x >= z.x && x <= z.x + z.width && y >= z.y && y <= z.y + z.height;
    }

    zoneLoop() {
        let near = false;
        if (this.area) {
            let y = global.get_pointer()[1];
            near = y - this.area.y < 160 * this.scale;
            this.watchZone();
        }
        this.timers.zone = GLib.timeout_add(GLib.PRIORITY_DEFAULT, near ? 40 : 90, () => {
            this.zoneLoop();
            return GLib.SOURCE_REMOVE;
        });
    }

    watchZone() {
        let [x, y, mods] = global.get_pointer();
        let busy = global.menuStackLength > 0 || (mods & Clutter.ModifierType.BUTTON1_MASK) || Main.overview.visible ||
                   Main.expo.visible || (global.display.focus_window && global.display.focus_window.is_fullscreen());
        let now = GLib.get_monotonic_time() / 1e6;
        if (this.dropZone(x, y, mods & Clutter.ModifierType.BUTTON1_MASK, now))
            return;
        // at the very edge of the screen the pointer was sent there: it need not rest, only be there at two looks
        let edge = y <= this.area.y + 1 && this.board.wait <= 0.1;
        if (this.panel || busy || this.board.click || !this.inZone(x, y))
            this.dwell = 0;
        else if (!this.dwell)
            this.dwell = now;
        else if (now - this.dwell >= (edge ? 0.02 : this.board.wait - 0.03))        // looked at every 0.04 s; a pointer flying past is ignored
            this.open();
    }

    // a key opens the Dashboard and closes it again (macmint-board --dashboard). Opened that way it waits for the pointer,
    // wherever that is, until something else is clicked
    byKey() {
        if (this.panel) {
            this.close(false);
            return;
        }
        if (global.menuStackLength > 0 || Main.overview.visible || Main.expo.visible || global.display.get_monitor_in_fullscreen(this.homeIndex()))
            return;
        this.open();
        this.keyed = !!this.panel;
    }

    stays(inside) {
        if (inside || global.get_pointer()[2] & Clutter.ModifierType.BUTTON1_MASK)
            this.keyed = false;
        return inside || !!this.keyed;
    }

    // opened by a click: on the title or on an empty part of the bar, not on what stands there to be pressed
    onPress(event) {
        if (!this.board.click || this.panel || event.type() !== Clutter.EventType.BUTTON_PRESS || event.get_button() !== 1 ||
            global.menuStackLength > 0 || Main.overview.visible || Main.expo.visible || global.settings.get_boolean("panel-edit-mode"))
            return Clutter.EVENT_PROPAGATE;
        let [x, y] = event.get_coords(), panel = this.panelAt(true);
        if (!panel || !this.inZone(x, y))
            return Clutter.EVENT_PROPAGATE;
        let on = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        if (![panel.actor, panel._leftBox, panel._rightBox].includes(on) && !panel._centerBox.contains(on))
            return Clutter.EVENT_PROPAGATE;
        this.open();
        return Clutter.EVENT_STOP;
    }

    // -- the dashboard: its tabs lie in the bar, the page hangs below

    open() {
        if (this.panel)
            return;
        this.sheets = this.pages();
        let c = this.colors, s = this.scale, m = this.area;
        let width = this.width = this.panelWidth(), height = BODY_H * s;
        let barH = Math.max(this.thickness()[0], 34 * s), drop = this.thickness()[0];
        let edgeShape = corner(this.corners.radius * s, this.corners.squircle), fillet = Math.ceil(edgeShape.reach);
        let panel = new St.Widget({reactive: true});
        this.swipe = {sum: 0, at: 0, done: false};
        this.opens++;
        this.pictures = 0;
        panel.connect("scroll-event", (actor, event) => this.onSwipe(event));
        panel.set_position(m.x + (m.width - width) / 2 - fillet, m.y);
        panel.set_size(width + 2 * fillet, drop + height);

        // the page, sliding out from under the bar on a sheet that grows out of it
        let window = new St.Widget({clip_to_allocation: true});
        window.set_position(0, drop);
        window.set_size(width + 2 * fillet, height);
        let slide = new St.Widget();
        slide.set_size(width + 2 * fillet, height);
        let shape = new St.DrawingArea();
        shape.set_size(width + 2 * fillet, height);
        shape.connect("repaint", () => {
            let cr = shape.get_context();
            let [w, h] = shape.get_surface_size(), out = Math.min(h, h + slide.translation_y);
            if (out > 1) {
                hangingEdge(cr, edgeShape, fillet, 0, w - 2 * fillet, out);
                ink(cr, c.surface, 1);
                cr.fillPreserve();
                ink(cr, c.soft, 1);
                cr.setLineWidth(1);
                cr.stroke();
            }
            cr.$dispose();
        });
        window.add_child(shape);            // it stays at the bar and grows; only what is on it slides
        this.body = new St.Bin({x_fill: true, y_fill: true});
        this.body.set_position(fillet + 18 * s, 6 * s);
        slide.add_child(this.body);
        window.add_child(slide);
        panel.add_child(window);
        this.parts = {panel: panel, window: window, slide: slide, shape: shape, drop: drop, barH: barH,
                      fillet: fillet, bar: null, width: 0, height: 0};

        // the tabs, in place of the bar's middle
        let bar = new St.Widget({style: "background-color: " + c.surface + ";", layout_manager: new Clutter.BinLayout()});
        bar.set_position(fillet, 0);
        bar.set_size(width, barH);
        let tabs = this.tabRow(barH);
        bar.add_child(tabs);
        panel.add_child(bar);
        this.parts.bar = bar;
        this.parts.tabs = tabs;

        this.panel = panel;
        Main.layoutManager.addChrome(panel, {affectsStruts: false, visibleInFullscreen: false});
        this.showTitle(false);
        this.parts.narrowest = tabs.get_preferred_width(-1)[1] + 40 * s;
        this.showTab(this.tab);
        height = this.parts.height;
        bar.opacity = 0;
        bar.ease({opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        slide.translation_y = -height;
        slide.ease({translation_y: 0, duration: 180, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        this.slide = slide;
        let parts = this.parts;             // this panel's own: it still slides away after the next one is wanted
        this.cast_ = () => this.setTab("dashboard", {x: panel.x + fillet, y: panel.y + drop, width: parts.width,
                                                   height: Math.max(0, parts.height + slide.translation_y)}, "t", panel);
        let cast = this.cast_;
        slide.connect("notify::translation-y", () => {
            shape.queue_repaint();
            cast();
        });
        panel.connect("destroy", () => this.removeTab("dashboard", panel));
        cast();

        this.away = 0;
        this.every("watch", 50, () => {
            let [x, y] = global.get_pointer();
            let within = (r) => r && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
            if (within(panel))
                this.held = null;               // back on it: only where it is now counts
            let inside = this.stays(within(panel) || within(this.held) || this.inZone(x, y));
            this.away = inside ? 0 : this.away + 1;
            if (this.busyHands(x, y))
                return;
            if (this.away > 1 || global.menuStackLength > 0)    // a tenth of a second: gone as soon as the pointer is
                this.close(false);
        });
        // only what has changed is drawn again: a button rebuilt under the pointer would lose its click
        this.every("live", 1000, () => {
            if (this.stamp() !== this.shown)
                this.showTab(this.tab);
            else
                for (let tick of this.ticks)
                    tick();
        });
    }

    // the names of the pages, and the way to their settings
    tabRow(barH) {
        let c = this.colors, s = this.scale;
        let tabs = new St.BoxLayout({style: "spacing: 6px;", x_align: Clutter.ActorAlign.CENTER, x_expand: true,
                                     y_align: Clutter.ActorAlign.CENTER, y_expand: true});
        this.tabButtons = [];
        pickLanguage();
        if (this.tab >= this.sheets.length)
            this.tab = 0;
        let born = GLib.get_monotonic_time(), at = global.get_pointer();
        let pad = Math.max(1, Math.min(6, Math.floor((barH / s - 24) / 2)));
        this.sheets.forEach((page, key) => {
            let inner = new St.BoxLayout({style: "spacing: 6px;"});
            let ink = () => this.tab === key ? c.on_accent : c.text;
            let symbol = MARKS[page.cards[0].type] || "view-app-grid-symbolic";
            let name = STANDARD.indexOf(page.name) < 0 ? page.name : say(page.name);      // one the user typed stays as it is
            let mark = icon(symbol, 14, ink()), words = text(name, ink(), 9.5, true);
            mark.y_align = words.y_align = Clutter.ActorAlign.CENTER;
            inner.add_child(mark);
            inner.add_child(words);
            let b = button(inner, `padding: ${pad}px ${this.sheets.length > 5 ? 11 : 18}px;`, () => this.showTab(key));
            // resting on a tab picks it; one that appears under a resting pointer does not
            b.connect("enter-event", () => {
                let [x, y] = global.get_pointer();
                if (GLib.get_monotonic_time() - born > 450000 && Math.hypot(x - at[0], y - at[1]) > 4)
                    this.later("tab", 130, () => b.hover && this.showTab(key));
                return Clutter.EVENT_PROPAGATE;
            });
            let holder = backed(b, () => this.tab === key ? c.accent : null, () => this.shape(14));
            holder.ink = () => {
                mark.set_style("color: " + ink() + ";");
                words.set_style(`color: ${ink()}; font-size: 9.5pt; font-weight: bold;`);
            };
            tabs.add_child(holder);
            this.tabButtons.push(holder);
        });
        if (have("macmint-settings")) {
            let gear = button(icon("emblem-system-symbolic", 14, c.dim), `padding: ${pad}px 8px;`, () => {
                this.close(true);
                spawn("macmint-settings --dashboard");
            });
            tabs.add_child(gear);
        }
        return tabs;
    }

    close(at_once) {
        this.stop("watch");
        this.stop("live");
        this.stop("tab");
        this.leaveCards(true);
        this.bars = null;
        this.ticks = [];
        this.syncSound();
        if (!this.panel)
            return;
        let panel = this.panel, slide = this.slide, tabs = this.parts.tabs;
        this.panel = this.body = this.bars = this.parts = this.cast_ = this.held = null;
        let gone = () => {
            Main.layoutManager.removeChrome(panel);
            panel.destroy();
        };
        if (at_once) {
            gone();
            this.showTitle(true);
            return;
        }
        this.leaving = panel;       // the title waits for it
        // one after the other: the tabs go in with the page, the bar is empty for a moment, then the title is back
        tabs.ease({opacity: 0, duration: 130, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        slide.ease({translation_y: -panel.height, duration: 130, mode: Clutter.AnimationMode.EASE_IN_CUBIC,
                    onComplete: () => {
                        gone();
                        if (this.leaving === panel)         // not opened again, or switched off, in the meantime
                            this.later("title", PAUSE, () => this.showTitle(true));
                    }});
    }

    // one swipe of two fingers, one tab; after the last comes the first again
    onSwipe(event) {
        let step = 0, direction = event.get_scroll_direction();
        if (direction === Clutter.ScrollDirection.SMOOTH) {
            let [dx, dy] = event.get_scroll_delta();
            if (Math.abs(dx) > Math.abs(dy))
                step = dx;
        } else if (direction === Clutter.ScrollDirection.LEFT) {
            step = -0.5;
        } else if (direction === Clutter.ScrollDirection.RIGHT) {
            step = 0.5;
        }
        if (!step)
            return Clutter.EVENT_PROPAGATE;
        let now = GLib.get_monotonic_time() / 1000, swipe = this.swipe;
        if (now - swipe.at > 220)           // the fingers were lifted
            swipe.sum = 0, swipe.done = false;
        swipe.at = now;
        swipe.sum += step;
        if (!swipe.done && Math.abs(swipe.sum) >= 1.5) {
            swipe.done = true;
            let count = this.sheets.length, way = swipe.sum > 0 ? 1 : -1;
            this.showTab((this.tab + way + count) % count, way);
        }
        return Clutter.EVENT_STOP;
    }

    showTab(key, way) {
        if (!this.body)
            return;
        if (way === undefined && key !== this.tab)
            way = Math.sign(key - this.tab);
        this.leaveCards();
        this.tab = key;
        this.tabButtons.forEach(holder => {
            holder.ink();
            holder.redraw();
        });
        this.bars = null;
        this.playing = false;
        this.ticks = [];
        this.pictures = 0;
        this.body.destroy_all_children();
        this.shown = this.stamp();
        let layout = this.measurePage(this.sheets[key]);
        this.resize(layout.width, layout.height);
        let page = this.page(this.sheets[key], layout);
        this.body.set_child(page);
        this.syncSound();
        if (way) {              // the new page comes in from the side it was fetched from
            page.translation_x = way * 60 * this.scale;
            page.opacity = 0;
            page.ease({translation_x: 0, opacity: 255, duration: 180, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        }
    }

    // what a page shows that changes it, to tell when it is out of date
    stamp() {
        let types = this.sheets[this.tab].cards.map(card => card.type);
        let spaces = types.includes("workspaces") ? this.naming || this.carrying ? this.spaces_ : this.spacesNow() : "";
        this.spaces_ = spaces;
        let media = types.indexOf("media") >= 0 ? JSON.stringify(this.player()) : "";
        return media + spaces + GLib.DateTime.new_now_local().format(types.some(t => t === "clock") ? "%F %H:%M" : "%F");
    }

    card(vertical) {
        return new St.BoxLayout({vertical: vertical, x_expand: true, y_expand: true, style: "padding: 14px; spacing: 6px;"});
    }

    onCard(box) {
        return backed(box, () => this.colors.raised, () => this.shape(CARD));
    }

    middle(child) {
        return new St.Bin({x_align: St.Align.MIDDLE, child: child});
    }

    // how big the dashboard is for a page, and each card in it. A picture keeps its own shape, so the
    // dashboard grows or narrows with it; one picture alone may also be taller than the other pages.
    // Or (photo_fit "same") the page is as large as the others, and the pictures fill the room left to them
    measurePage(page) {
        let s = this.scale, m = this.area;
        let shots = page.cards.map((card, place) => card.type === "photo" ? this.pickPhoto(card, place) : null);
        let widest = m.width / s - 80, least = this.parts.narrowest / s;
        let inner = BODY_H - 22, gaps = 10 * (page.cards.length - 1);
        let others = page.cards.filter(card => card.type !== "photo"), pictures = shots.filter(shot => shot && shot.path).length;
        if (page.cards.length === 1 && pictures && this.board.photo_fit !== "same") {
            // an upright picture gets most of the screen's height; a lying one less, and a very long
            // one spreads across the width. The panel narrows no further than its tabs need.
            let share = this.board.photo_height ? this.board.photo_height / 100 : shots[0].aspect < 1 ? 0.72 : 0.56;
            let tall = m.height / s * share, wide = tall * shots[0].aspect;
            let most = Math.min(widest - 36, m.width / s * 0.9);
            if (wide > most)
                tall = most / shots[0].aspect, wide = most;
            // the panel is wider than an upright picture that opens low: others stand beside it
            let laid = this.lay(shots[0], Math.max(wide, least - 36), tall, shots[0].aspect < 1 ? 3 : 1, 0.98);
            return {width: Math.max(least, laid.width + 36) * s, height: (tall + 22) * s, inner: tall, cards: [laid]};
        }
        let rest = others.reduce((sum, c) => sum + CARDS[c.type][0], 0), flex = others.reduce((sum, c) => sum + CARDS[c.type][1], 0);
        let same = this.board.photo_fit === "same", width = Math.max(least, this.width / s), laid;
        if (same || !shots.some(shot => shot)) {            // the width all pages without pictures share
            let each = Math.max(120, (width - 36 - gaps - rest) / Math.max(1, page.cards.length - others.length));
            laid = shots.map(shot => shot && this.lay(shot, each, inner, 3, 0.86));
        } else {                                            // what the pictures ask for
            laid = shots.map(shot => shot && this.lay(shot, 520, inner, 1, 1));
            width = Math.max(least, Math.min(widest, laid.reduce((sum, one) => sum + (one ? one.width : 0), rest) + gaps + 36));
        }
        let room = width - 36 - gaps, taken = laid.reduce((sum, one) => sum + (one ? one.width : 0), 0), spare = room - taken - rest;
        if (spare < 0 && taken) {       // too many cards for the width: all of them narrower, the pictures still whole
            let k = room / (taken + rest);
            laid = laid.map((one, i) => one && this.lay(shots[i], one.width * k, inner, one.shot.parts ? one.shot.parts.length : 1, 0));
            taken *= k;
        }
        return {width: width * s, height: BODY_H * s, inner: inner, cards: page.cards.map((card, i) => {
            let [natural, part] = CARDS[card.type];
            return laid[i] || {width: Math.floor(spare < 0 ? natural * (room - taken) / rest : natural + spare * part / flex), shot: null};
        })};
    }

    resize(width, height) {
        let parts = this.parts, s = this.scale, m = this.area;
        width = Math.round(width);
        height = Math.round(height);
        if (!parts || (parts.width === width && parts.height === height))
            return;
        if (parts.panel.width > 0)
            this.held = {x: parts.panel.x, y: parts.panel.y, width: parts.panel.width, height: parts.panel.height};
        parts.width = width;
        parts.height = height;
        let full = width + 2 * parts.fillet;
        parts.panel.set_position(Math.round(m.x + (m.width - width) / 2 - parts.fillet), m.y);
        parts.panel.set_size(full, parts.drop + height);
        parts.window.set_size(full, height);
        parts.slide.set_size(full, height);
        parts.shape.set_size(full, height);
        parts.shape.queue_repaint();
        this.body.set_size(width - 36 * s, height - 22 * s);
        if (parts.bar) {
            parts.bar.set_position(parts.fillet, 0);
            parts.bar.set_size(width, parts.barH);
        }
        if (this.cast_)
            this.cast_();
    }

    page(page, layout) {
        pickLanguage();
        let row = new St.BoxLayout({style: "spacing: 10px;", x_align: Clutter.ActorAlign.CENTER, x_expand: true});
        let height = layout.inner;
        page.cards.forEach((card, i) => {
            let width = layout.cards[i].width;
            let holder;
            if (card.type === "photo") {
                holder = this.photoCard(layout.cards[i].shot, width, height);
            } else {
                let box = this.card(true);
                box.y_align = Clutter.ActorAlign.CENTER;
                this[card.type + "Card"](box, width, height, card);
                holder = this.onCard(box);
                holder.x_expand = false;
            }
            holder.width = Math.floor(width * this.scale);
            row.add_child(holder);
        });
        return new St.Bin({x_align: St.Align.MIDDLE, y_fill: true, child: row});
    }

    // the numbers grow with the card; a wide one sets the time in one line
    clockCard(box, w, h) {
        let c = this.colors, now = GLib.DateTime.new_now_local();
        box.set_style("padding: 8px; spacing: 0px;");
        if (w > h * 1.6) {
            let line = new St.BoxLayout();
            let size = Math.min(96, Math.floor(w / 5));
            line.add_child(text(now.format("%H"), c.accent, size, true));
            line.add_child(text(":" + now.format("%M"), c.text, size, true));
            box.add_child(this.middle(line));
        } else {
            let size = Math.floor(Math.max(28, Math.min(64, w * 0.34, (h - 70) / 3.3)));
            box.add_child(this.middle(text(now.format("%H"), c.accent, size, true)));
            box.add_child(this.middle(text(now.format("%M"), c.text, size, true)));
        }
        box.add_child(this.middle(text(DATES[language][0][now.get_day_of_week() - 1], c.text, 11, true)));
        box.add_child(this.middle(text(DATES[language][2](now.get_day_of_month(), now.get_month()), c.dim, 10)));
    }

    calendarCard(box, w, h) {
        let c = this.colors, now = GLib.DateTime.new_now_local();
        let cellW = Math.floor(Math.max(22, Math.min(52, (w - 24) / 7 - 4)));
        let cellH = Math.floor(Math.max(17, Math.min(30, (h - 56) / 7 - 4)));
        let size = Math.max(9, Math.min(12.5, cellH * 0.42));
        box.add_child(this.middle(text(DATES[language][3](now.get_year(), now.get_month()), c.text, size + 1.5, true)));
        let grid = new St.Widget({layout_manager: new Clutter.GridLayout({column_homogeneous: true, column_spacing: 4, row_spacing: 3})});
        let layout = grid.layout_manager;
        let put = (words, color, column, line, today) => {
            let label = new St.Label({text: words, style: `color: ${color}; font-size: ${size}pt; text-align: center;`});
            label.clutter_text.y_align = Clutter.ActorAlign.CENTER;
            let child = label;
            if (today) {            // a round mark behind today
                let side = Math.min(cellW, cellH) * this.scale;
                label.set_style(`color: ${color}; font-size: ${size}pt; font-weight: bold; text-align: center;`);
                child = new St.Bin({width: side, height: side, child: label,
                                    style: `background-color: ${c.accent}; border-radius: ${side / 2}px;`});
            }
            let bin = new St.Bin({width: cellW * this.scale, height: cellH * this.scale, child: child});
            layout.attach(bin, column, line, 1, 1);
        };
        DATES[language][1].forEach((d, i) => put(d, c.dim, i, 0));
        let first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 0, 0, 0);
        let days = first.add_months(1).add_days(-1).get_day_of_month();
        for (let day = 1; day <= days; day++) {
            let at = first.get_day_of_week() - 1 + day - 1;
            let today = day === now.get_day_of_month();
            put(String(day), today ? c.on_accent : at % 7 > 4 ? c.dim : c.text, at % 7, 1 + Math.floor(at / 7), today);
        }
        box.add_child(this.middle(grid));
    }

    // the user's picture in a circle, or a plain figure
    aboutCard(box, w) {
        let c = this.colors, s = this.scale, side = Math.min(104, w * 0.45) * s;
        let up = Math.floor(parseFloat(readText("/proc/uptime")) || 0);
        let face = GLib.get_home_dir() + "/.face", has = GLib.file_test(face, GLib.FileTest.EXISTS);
        let picture = new St.Bin({width: side, height: side, style: `border-radius: ${side / 2}px; background-color: ${c.soft};` +
            (has ? ` background-image: url("file://${face}"); background-size: cover;` : "")});
        if (!has)
            picture.set_child(icon("avatar-default-symbolic", 44, c.accent));
        box.add_child(this.middle(picture));
        box.add_child(this.middle(text(GLib.get_user_name(), c.text, 13, true)));
        box.add_child(this.middle(text(GLib.get_host_name(), c.dim, 9)));
        box.add_child(this.middle(text(say("up {} h {} min", Math.floor(up / 3600), Math.floor(up / 60) % 60), c.dim, 9)));
    }

    noteCard(box, w, h, card) {
        let c = this.colors, words = String(card.text || say("Write a note in MacMint Settings")).slice(0, 400);
        let label = text(words, c.text, words.length < 60 ? 15 : words.length < 160 ? 12 : 10, words.length < 60);
        label.style += " text-align: center;";
        label.clutter_text.line_wrap = true;
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        label.width = (w - 28) * this.scale;
        box.add_child(this.middle(label));
    }

    countdownCard(box, w, h, card) {
        let c = this.colors, now = GLib.DateTime.new_now_local();
        let found = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(card.date || "");
        let then = found && GLib.DateTime.new_local(Number(found[1]), Number(found[2]), Number(found[3]), 0, 0, 0);
        let today = GLib.DateTime.new_local(now.get_year(), now.get_month(), now.get_day_of_month(), 0, 0, 0);
        let days = then ? Math.round(then.difference(today) / 86400e6) : null;
        box.add_child(this.middle(text(days === null ? "—" : String(Math.abs(days)), c.accent, Math.min(54, w * 0.26), true)));
        box.add_child(this.middle(text(say(days === null ? "Set a date in MacMint Settings" : days > 0 ? "days to go" :
                                           days < 0 ? "days since" : "it is today"), c.dim, 10)));
        if (card.title)
            box.add_child(this.middle(text(String(card.title).slice(0, 40), c.text, 11, true)));
    }

    // -- the shelf and the clips. Files can only be dropped on a real window: macmint-board shows its own in the room these cards
    // leave free, over the Dashboard. Presses there are let through to it.

    shelfCard(box, w, h) {
        this.slot("shelf", box, w, h);
    }

    clipsCard(box, w, h) {
        this.slot("clips", box, w, h);
    }

    slot(kind, box, w, h) {
        let s = this.scale, room = new St.Widget();
        box.set_style("padding: 6px;");
        room.set_size(Math.floor((w - 12) * s), Math.floor((h - 12) * s));
        box.add_child(room);
        let one = {kind: kind, room: room};
        this.slots = (this.slots || []).concat(one);
        room.connect("destroy", () => this.slots = this.slots.filter(o => o !== one));
        this.every("slots", 50, () => this.fitSlots());
    }

    // nothing slides or grows any more
    steady() {
        let page = this.body && this.body.get_child();
        return !!page && page.translation_x === 0 && !(this.slide && this.slide.translation_y !== 0);
    }

    // the actor that takes the presses on the Dashboard
    pressed_() {
        return this.panel;
    }

    fitSlots() {
        if (!this.panel || !this.slots.length)
            return;
        if (!this.steady())
            return;
        let places = this.slots.map(({kind, room}) => {
            let [x, y] = room.get_transformed_position();
            return {kind: kind, x: Math.round(x), y: Math.round(y), w: Math.round(room.width), h: Math.round(room.height)};
        });
        let key = JSON.stringify([places, this.colors]);
        if (key === this.seated)
            return;
        this.unslot();
        this.seated = key;
        this.cutHoles(places);
        this.askBoard("Show", new GLib.Variant("(s)", [JSON.stringify({panes: places, colors: this.colors, scale: this.scale})]), key);
    }

    // it may not run yet, or have been stopped: started, and asked again
    askBoard(method, args, key, again = 0) {
        Gio.DBus.session.call(BOARD, BOARD_PATH, BOARD, method, args, null, Gio.DBusCallFlags.NO_AUTO_START, 3000, null, (bus, result) => {
            try {
                bus.call_finish(result);
            } catch (e) {
                if (!key || key !== this.seated || again > 12)
                    return;
                if (!again)
                    this.startBoard();
                this.later("board-again", 300, () => key === this.seated && this.askBoard(method, args, key, again + 1));
            }
        });
    }

    startBoard() {
        if (have("macmint-board"))
            spawn("macmint-board");
    }

    // presses go to what lies under Cinnamon's own things only where those take none: the panel is told in strips round the rooms
    cutHoles(places) {
        let main = this.pressed_(), x0 = main.x, y0 = main.y, x1 = x0 + main.width, y1 = y0 + main.height;
        let top = Math.min(...places.map(p => p.y)), foot = Math.max(...places.map(p => p.y + p.h)), at = x0, parts = [];
        parts.push([x0, y0, x1 - x0, top - y0], [x0, foot, x1 - x0, y1 - foot]);
        for (let p of places.slice().sort((a, b) => a.x - b.x)) {
            parts.push([at, top, p.x - at, foot - top]);
            at = p.x + p.w;
        }
        parts.push([at, top, x1 - at, foot - top]);
        let how = {affectsStruts: false, visibleInFullscreen: false};
        this.rims = parts.filter(p => p[2] > 0 && p[3] > 0).map(([x, y, w, h]) => {
            let strip = new St.Widget({reactive: false});
            strip.set_position(x, y);
            strip.set_size(w, h);
            Main.layoutManager.addChrome(strip, how);
            return strip;
        });
        Main.layoutManager.untrackChrome(main);
        this.holed = main;
    }

    unslot() {
        if (!this.seated)
            return;
        this.seated = null;
        this.askBoard("Hide", null);
        for (let strip of this.rims || []) {
            Main.layoutManager.removeChrome(strip);
            strip.destroy();
        }
        this.rims = [];
        if (this.holed)
            Main.layoutManager.addChrome(this.holed, {affectsStruts: false, visibleInFullscreen: false, doNotAdd: true});
        this.holed = null;
    }

    // what the page on show has under way ends with it
    leaveCards(closing) {
        this.stop("slots");
        this.unslot();
        this.endNaming();
        this.dropGhost();
        this.thumbs = [];
        if (closing && this.panel) {
            if (this.back !== undefined)
                this.tab = this.back;
            this.guest = this.back = undefined;
            this.sheets = null;
        }
    }

    // -- things carried to the Dashboard: a file finds the shelf, a window the workspaces, on a tab of their own if they have none

    hands() {
        let bus = Gio.DBus.session, hear = (name, action) =>
            bus.signal_subscribe(BOARD, BOARD, name, BOARD_PATH, null, Gio.DBusSignalFlags.NONE, (c, from, path, face, signal, args) =>
                action(args.deepUnpack()[0]));
        this.ears = [hear("Drag", on => this.filing = on), hear("Busy", on => this.boardBusy = on)];
        this.watch(global.display, "grab-op-begin", (...a) => {
            let op = a[a.length - 1], win = a[a.length - 2];
            this.carried = win && (op & ~1024) === Meta.GrabOp.MOVING ? {win: win, from: win.get_frame_rect(), full: win.get_maximized ? win.get_maximized() : 0} : null;
        });
        this.watch(global.display, "grab-op-end", () => {
            let one = this.carried, [x, y] = global.get_pointer(), to = one && this.panel ? this.thumbAt(x, y) : -1;
            this.carried = null;
            this.lightThumb(-1);
            if (to >= 0)
                this.later("let-go", 30, () => {        // Cinnamon is done with the window first
                    let r = one.from;
                    if (one.win.get_compositor_private && one.win.get_compositor_private())
                        this.sendTo(one.win, to, () => one.full ? one.win.maximize(one.full) : one.win.move_frame(true, r.x, r.y));
                });
            else if (one && this.panel && this.guest === "workspaces")
                this.close(false);          // it only came for this
        });
        let asked = Gio.File.new_for_path(GLib.get_user_config_dir() + "/macmint/dashboard-show");
        this.key = asked.monitor_file(Gio.FileMonitorFlags.NONE, null);
        this.key.connect("changed", (m, file, other, event) => {
            if (event !== Gio.FileMonitorEvent.CHANGES_DONE_HINT)
                return;
            try {       // written just now? The folder being put back, or its removal, is told the same way
                let when = asked.query_info("time::modified", Gio.FileQueryInfoFlags.NONE, null).get_attribute_uint64("time::modified");
                if (Math.abs(GLib.get_real_time() / 1e6 - when) < 3)
                    this.byKey();
            } catch (e) {
            }
        });
        this.later("hands", 2500, () => this.wantsBoard() && this.startBoard());        // it takes a second copy as a call to the first
    }

    handsOff() {
        if (this.wantsBoard())
            this.askBoard("Quit", null);
        for (let id of this.ears || [])
            Gio.DBus.session.signal_unsubscribe(id);
        this.ears = [];
        if (this.key)
            this.key.cancel();
        this.key = null;
    }

    hasCard(type) {
        return this.board.pages.some(page => page.cards.some(card => card.type === type));
    }

    wantsBoard() {
        return this.board.drop_shelf || this.hasCard("shelf") || this.hasCard("clips");
    }

    // is anything lying on the shelf?
    parked() {
        try {
            return JSON.parse(readText(GLib.get_user_state_dir() + "/macmint/board-shelf.json")).length > 0;
        } catch (e) {
            return false;
        }
    }

    pages() {
        let own = this.board.pages, has = type => this.hasCard(type);
        let more = [];
        if (!has("shelf") && (this.guest === "shelf" || this.board.drop_shelf && this.parked()))
            more.push({name: "Shelf", cards: [{type: "shelf"}]});
        if (!has("workspaces") && this.guest === "workspaces")
            more.push({name: "Workspaces", cards: [{type: "workspaces"}]});
        return own.concat(more);
    }

    summon(kind) {
        let place = () => (this.sheets || []).findIndex(page => page.cards.some(card => card.type === kind));
        if (this.panel && place() >= 0) {
            if (place() !== this.tab)
                this.showTab(place());
            return;
        }
        if (this.panel)
            this.close(true);
        this.guest = kind;
        this.sheets = this.pages();
        this.back = this.tab;
        this.tab = place();
        this.open();
    }

    // -> is something being carried here?
    dropZone(x, y, held, now) {
        let kind = !held || this.carrying ? null : this.filing === "files" && this.board.drop_shelf ? "shelf" :
                   this.filing === "words" && this.hasCard("clips") ? "clips" :
                   this.carried && this.board.drop_spaces ? "workspaces" : null;
        let front = global.display.focus_window, taken = Main.overview.visible || Main.expo.visible || !!front && front.is_fullscreen();
        if (!kind || !this.panel && (taken || !this.inZone(x, y))) {
            this.over_ = 0;
            return !!kind;
        }
        this.over_ = this.over_ || now;
        if (now - this.over_ >= (kind === "workspaces" && !this.panel ? 0.45 : 0.12))      // a window on its way to the edge, to fill the screen, passes
            this.summon(kind);
        return true;
    }

    // the Dashboard stays while something is carried about in it, or a menu of the shelf is open
    busyHands(x, y) {
        if (this.boardBusy && this.away > 2 && !this.filing && global.get_pointer()[2] & Clutter.ModifierType.BUTTON1_MASK)
            this.boardBusy = false;
        if (this.carried || this.carrying)
            this.lightThumb(this.thumbAt(x, y));
        if (this.carrying)
            this.away = 0;
        return !!this.carrying || !!(this.boardBusy && this.seated);
    }

    // -- the workspaces: small pictures of them; a window is dragged from one to another, a name is clicked to change it

    spaceWindows(index) {
        let space = global.workspace_manager.get_workspace_by_index(index), home = this.homeIndex();
        return global.get_window_actors().filter(a => {
            let w = a.meta_window;
            return w && !w.minimized && !w.is_override_redirect() && [0, 3, 4].includes(w.get_window_type()) && !w.is_skip_taskbar() &&
                w.get_monitor() === home && (w.is_on_all_workspaces() || w.get_workspace() === space);
        });
    }

    spacesNow() {
        let manager = global.workspace_manager, all = [manager.get_active_workspace_index()];
        for (let i = 0; i < manager.n_workspaces; i++)
            all.push(Main.getWorkspaceName(i), this.spaceWindows(i).map(a => [a.meta_window.get_stable_sequence(), a.x, a.y, a.width, a.height]));
        return JSON.stringify(all);
    }

    workspacesCard(box, w, h) {
        let c = this.colors, s = this.scale, m = this.area, manager = global.workspace_manager, n = manager.n_workspaces;
        let gap = 12, plus = n < 10 ? 34 : 0, aspect = m.width / m.height, best = [0, 1];
        box.set_style("padding: 8px; spacing: 0px;");
        for (let rows of [1, 2, 3]) {
            let each = Math.ceil(n / rows);
            let wide = Math.min((w - 16 - plus - gap * each) / each, ((h - 16) / rows - 34) * aspect);
            if (wide > best[0])
                best = [wide, rows];
        }
        let wide = Math.floor(best[0] * s), high = Math.floor(best[0] * s / aspect), each = Math.ceil(n / best[1]);
        let lines = new St.BoxLayout({vertical: true, style: "spacing: 6px;", x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this.thumbs = [];
        for (let i = 0, line = null; i < n; i++) {
            if (i % each === 0) {
                line = new St.BoxLayout({style: `spacing: ${gap}px;`, x_align: Clutter.ActorAlign.CENTER});
                lines.add_child(line);
            }
            line.add_child(this.thumb(i, wide, high));
            if (i === n - 1 && plus) {
                let more = button(icon("list-add-symbolic", 15, c.text), `width: 30px; height: 30px; border-radius: 15px; background-color: ${c.soft};`, () => {
                    Main._addWorkspace();
                    this.showTab(this.tab);
                });
                more.accessible_name = say("Add a workspace");
                more.set_y_align(Clutter.ActorAlign.CENTER);        // of the button itself, not of what is in it
                line.add_child(more);
            }
        }
        box.add_child(this.middle(lines));
    }

    thumb(index, wide, high) {
        let c = this.colors, s = this.scale, m = this.area, manager = global.workspace_manager, k = wide / m.width;
        let whole = new St.BoxLayout({vertical: true, style: "spacing: 3px;", reactive: true, track_hover: true});
        let here = index === manager.get_active_workspace_index();
        let rim = new St.Bin({x_fill: true, y_fill: true});
        let dress = lit => rim.set_style(`border-radius: 9px; padding: 3px; background-color: ${lit ? c.text : here ? c.accent : c.soft};`);
        dress(false);
        let view = new St.Widget({reactive: true, clip_to_allocation: true});
        view.set_size(wide, high);
        // MacMint's video wallpaper is a window above the picture, and that picture is a frame of it: enough here, unless asked for
        let video = this.board.pages.some(page => page.cards.some(card => card.type === "workspaces" && card.wallpaper === "video"));
        let still = (global.get_background_actors ? global.get_background_actors() : [global.background_actor]).filter(a => a)
            .concat(global.get_window_actors().filter(a => a.visible && a.meta_window && a.meta_window.get_window_type() === Meta.WindowType.DESKTOP &&
                (video || a.meta_window.get_wm_class() !== "MacMintLiveWall")));
        let copy = (actor, reactive) => {
            let one = new Clutter.Clone({source: actor, reactive: reactive});
            one.set_position((actor.x - m.x) * k, (actor.y - m.y) * k);
            one.set_scale(k, k);
            let gone = actor.connect("destroy", () => {
                gone = 0;
                one.destroy();
            });
            one.connect("destroy", () => gone && actor.disconnect(gone));
            view.add_child(one);
            return one;
        };
        for (let actor of still)
            copy(actor, false);
        for (let actor of this.spaceWindows(index)) {
            let one = copy(actor, true);
            one.connect("button-press-event", (a, event) => {
                if (event.get_button() !== 1)
                    return Clutter.EVENT_PROPAGATE;
                this.carry(actor.meta_window, one, index);
                return Clutter.EVENT_STOP;
            });
        }
        view.connect("button-press-event", () => {
            manager.get_workspace_by_index(index).activate(global.get_current_time());
            this.later("spaces", 60, () => this.panel && this.showTab(this.tab));
            return Clutter.EVENT_STOP;
        });
        rim.set_child(view);
        whole.add_child(rim);
        this.thumbs.push({at: index, view: whole, dress: dress});        // its name counts as well

        let foot = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true});
        let label = text(Main.getWorkspaceName(index), c.text, 9.5, here);
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        label.style += ` max-width: ${Math.floor(wide / s - 34)}px;`;
        let name = button(label, "padding: 2px 8px; border-radius: 7px;", () => this.nameSpace(index, name, foot, wide));
        name.accessible_name = say("Rename");
        name.set_x_align(Clutter.ActorAlign.CENTER);        // of the button itself, not of what is in it
        name.x_expand = true;
        name.connect("notify::hover", () => name.set_style(`padding: 2px 8px; border-radius: 7px;${name.hover ? ` background-color: ${c.soft};` : ""}`));
        foot.add_child(name);
        if (manager.n_workspaces > 1) {
            let cross = button(icon("window-close-symbolic", 11, c.dim), "padding: 3px;", () => {
                Main._removeWorkspace(manager.get_workspace_by_index(index));
                this.showTab(this.tab);
            });
            cross.accessible_name = say("Remove");
            cross.set_x_align(Clutter.ActorAlign.END);        // of the button itself, not of what is in it
            cross.set_y_align(Clutter.ActorAlign.CENTER);        // of the button itself, not of what is in it
            cross.x_expand = true;
            cross.opacity = 0;
            whole.connect("notify::hover", () => cross.ease({opacity: whole.hover ? 255 : 0, duration: 100, mode: Clutter.AnimationMode.EASE_OUT_QUAD}));
            foot.add_child(cross);
        }
        whole.add_child(foot);
        return whole;
    }

    thumbAt(x, y) {
        let on = (this.thumbs || []).find(({view}) => {
            let [vx, vy] = view.get_transformed_position();
            return x >= vx && x <= vx + view.width && y >= vy && y <= vy + view.height;
        });
        return on ? on.at : -1;
    }

    lightThumb(at) {
        if (at === (this.lit === undefined ? -1 : this.lit))
            return;
        this.lit = at;
        for (let one of this.thumbs || [])
            one.dress(one.at === at);
    }

    sendTo(win, index, before) {
        let space = global.workspace_manager.get_workspace_by_index(index);
        if (!space)
            return;
        if (before)
            before();
        if (win.get_workspace() !== space)
            win.change_workspace(space);
        this.later("spaces", 60, () => this.panel && this.showTab(this.tab));
    }

    // a small window in the hand: let go over another workspace it goes there; only pressed, it is gone to
    carry(win, from, index) {
        let [x0, y0] = global.get_pointer(), [ax, ay] = from.get_transformed_position(), s = this.scale;
        this.dropGhost();
        this.carrying = {win: win, ghost: null};
        this.every("carry", 16, () => {
            let one = this.carrying, [x, y, mods] = global.get_pointer();
            if (!one)
                return;
            if (!one.ghost && Math.hypot(x - x0, y - y0) > 6 * s) {
                let source = win.get_compositor_private && win.get_compositor_private();
                if (!source) {
                    this.dropGhost();
                    return;
                }
                one.ghost = new Clutter.Clone({source: source, reactive: false, opacity: 215});
                one.ghost.set_scale(from.scale_x, from.scale_y);
                Main.uiGroup.add_child(one.ghost);
                from.opacity = 70;
            }
            if (one.ghost)
                one.ghost.set_position(ax + x - x0, ay + y - y0);
            if (mods & Clutter.ModifierType.BUTTON1_MASK)
                return;
            let moved = !!one.ghost, to = this.thumbAt(x, y);
            this.dropGhost();
            this.lightThumb(-1);
            if (!moved) {
                this.close(false);
                Main.activateWindow(win, global.get_current_time());
            } else if (to >= 0 && to !== index) {
                this.sendTo(win, to);
            } else if (this.panel) {
                this.showTab(this.tab);
            }
        });
    }

    dropGhost() {
        this.stop("carry");
        if (this.carrying && this.carrying.ghost)
            this.carrying.ghost.destroy();
        this.carrying = null;
    }

    nameSpace(index, name, foot, wide) {
        this.endNaming();
        let c = this.colors, entry = new St.Entry({text: Main.hasDefaultWorkspaceName(index) ? "" : Main.getWorkspaceName(index), can_focus: true,
            x_align: Clutter.ActorAlign.CENTER, x_expand: true, hint_text: Main.getWorkspaceName(index),
            style: `font-size: 9.5pt; color: ${c.text}; caret-color: ${c.text}; background-color: ${c.soft}; background-gradient-direction: none; border: none;` +
                   ` border-image: none; box-shadow: none; border-radius: 7px; padding: 2px 8px; margin: 0; min-height: 0; width: ${Math.floor(wide / this.scale - 20)}px;`});
        name.hide();
        foot.add_child(entry);
        this.naming = {index: index, entry: entry};
        let words = entry.clutter_text;
        words.max_length = 40;
        let end = () => {
            if (this.naming && this.naming.entry === entry) {
                this.endNaming();
                if (this.panel)
                    this.showTab(this.tab);
            }
        };
        words.connect("activate", end);
        words.connect("key-press-event", (a, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this.naming.old = true;
            end();
            return Clutter.EVENT_STOP;
        });
        global.set_stage_input_mode(Cinnamon.StageInputMode.FOCUSED);
        words.grab_key_focus();
        words.set_selection(0, -1);
        words.connect("key-focus-out", () => this.later("named", 10, end));
    }

    endNaming() {
        let one = this.naming;
        if (!one)
            return;
        let im = Main.inputMethod, half = im && im._preeditVisible && im._preeditStr;       // a word Unikey has not handed over yet
        let words = one.entry.get_text(), at = one.entry.clutter_text.cursor_position;
        if (half && global.stage.get_key_focus() === one.entry.clutter_text) {
            let letters = [...words];
            letters.splice(at < 0 ? letters.length : at, 0, half);
            words = letters.join("");
        }
        this.naming = null;
        if (!one.old)
            Main.setWorkspaceName(one.index, words.trim());
        if (global.stage.get_key_focus() === one.entry.clutter_text)
            global.stage.set_key_focus(null);
        if (global.stage_input_mode === Cinnamon.StageInputMode.FOCUSED)
            global.set_stage_input_mode(Cinnamon.StageInputMode.NORMAL);
    }

    // the programs Mint keeps as favourites
    appsCard(box, w, h) {
        let c = this.colors, system = Cinnamon.AppSystem.get_default();
        let columns = Math.max(3, Math.floor((w - 20) / 96)), cell = Math.floor((w - 20) / columns * this.scale);
        let apps = global.settings.get_strv("favorite-apps").map(id => system.lookup_app(id)).filter(a => a).slice(0, columns * 3);
        for (let at = 0; at < apps.length; at += columns) {
            let line = new St.BoxLayout({x_align: Clutter.ActorAlign.CENTER});
            for (let app of apps.slice(at, at + columns)) {
                let inner = new St.BoxLayout({vertical: true, width: cell - 12, style: "spacing: 4px;"});
                inner.add_child(this.middle(app.create_icon_texture(40 * this.scale)));
                let name = text(app.get_name(), c.text, 8.5);
                name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                name.style += " text-align: center;";
                inner.add_child(name);
                line.add_child(button(inner, "padding: 6px;", () => {
                    this.close(true);
                    app.open_new_window(-1);
                }));
            }
            box.add_child(line);
        }
        if (!apps.length)
            box.add_child(this.middle(text(say("Add favourites in Mint's menu to see them here"), c.dim, 10)));
    }

    // -- pictures: a folder gives the next one each time the dashboard comes down

    photosIn(source) {
        this.albums = this.albums || {};
        let known = this.albums[source], now = GLib.get_monotonic_time();
        if (known && known.files.length && now - known.at < 60e6)
            return known.files;
        let files = [];
        let look = (folder, deeper) => {
            try {
                let list = folder.enumerate_children("standard::name,standard::type", Gio.FileQueryInfoFlags.NONE, null);
                let info;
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
        files.sort();
        this.albums[source] = {at: now, files: files};
        return files;
    }

    // which picture a card shows this time, and how wide it is for its height
    pickPhoto(card, place) {
        let source = card.source || GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ||
                     GLib.get_home_dir() + "/Pictures";
        if (/^https:\/\//.test(source))
            source = albumFolder(source);
        let files = this.photosIn(source), pick = 0, key = source + "#" + place;
        if (files.length)
            pick = card.order === "random" ? Math.abs(Math.imul(this.opens * 31 + place + 1, 2654435761)) % files.length
                                           : (this.opens - 1 + place * 7) % files.length;
        // clicked on: what was chosen stays until the dashboard closes
        this.turned = this.turned || {};
        if (this.turned[key] && this.turned[key].opens === this.opens && files.length)
            pick = this.turned[key].pick % files.length;
        let path = files[pick], aspect = 1;
        if (path) {
            let [wide, tall] = this.pictureSize(path);
            aspect = wide / tall;
        }
        return {path: path, aspect: aspect, key: key, source: source, pick: pick, count: files.length, random: card.order === "random",
                album: /\/macmint\/albums\//.test(path || "")};
    }

    // A picture in a room so wide and high, whole: nothing of it is cut off. Beside it as many others of its folder as
    // still fit, up to `many` in all, each in its own shape; for an upright one upright ones, and where there are no
    // others, itself again. shrink: how much lower the row may get to take one more (1: not at all)
    lay(shown, room, high, many, shrink) {
        if (!shown.path)
            return {width: Math.min(room, CARDS.photo[0]), shot: shown};
        let row = [[shown.path, shown.aspect]], last = shown.pick, sum = shown.aspect, gap = 8;
        let fits = aspect => (sum + aspect) * high * shrink + gap * row.length <= room;
        if (many > 1 && this.board.photo_beside) {
            let files = this.photosIn(shown.source), upright = false;
            this.sizes = this.sizes || {};
            for (let i = 1; i < Math.min(files.length, 60) && row.length < many; i++) {
                let at = (shown.pick + i) % files.length, path = files[at];
                let [w, h] = this.sizes[path] = this.sizes[path] || this.pictureSize(path);
                if (shown.aspect < 1 && w >= h)
                    continue;
                upright = true;
                if (fits(w / h)) {
                    row.push([path, w / h]);
                    sum += w / h;
                    last = at;
                }
            }
            while (shown.aspect < 1 && !upright && row.length < many && fits(shown.aspect)) {
                row.push(row[0]);
                sum += shown.aspect;
            }
        }
        let tall = Math.min(high, (room - gap * (row.length - 1)) / sum);
        gap = Math.max(gap, Math.min(18, (room - sum * tall) / (row.length + 1)));      // some of what is left goes between them
        let x = 0, parts = row.map(([path, aspect]) => {
            let part = {path: path, x: x, y: (high - tall) / 2, w: tall * aspect, h: tall};
            x += part.w + gap;
            return part;
        });
        return {width: x - gap, shot: Object.assign({}, shown, {parts: parts, next: row.length > 1 ? last + 1 : undefined})};
    }

    nextPhoto(shown) {
        if (shown.count < 2)
            return;
        if (shown.next !== undefined && !shown.random) {            // after those that were beside it
            this.turned[shown.key] = {opens: this.opens, pick: shown.next % shown.count};
            this.showTab(this.tab);
            return;
        }
        let step = shown.random ? 1 + Math.floor(Math.random() * (shown.count - 1)) : 1;
        this.turned[shown.key] = {opens: this.opens, pick: (shown.pick + step) % shown.count};
        this.showTab(this.tab);
    }

    wallpaper(path, fromAlbum) {
        if (fromAlbum) {            // the album's folder changes by itself: keep a copy of this one
            let kept = GLib.get_user_data_dir() + "/macmint/wallpapers";
            GLib.mkdir_with_parents(kept, 0o700);
            let copy = kept + "/" + GLib.path_get_basename(path);
            Gio.File.new_for_path(path).copy(Gio.File.new_for_path(copy), Gio.FileCopyFlags.OVERWRITE, null, null);
            path = copy;
        }
        let video = false;
        try {
            video = !!JSON.parse(readText(GLib.get_user_config_dir() + "/macmint/livewall.json")).video;
        } catch (e) {
        }
        // a video wallpaper would cover it, and stopping it puts the old picture back: so that comes first
        Gio.Subprocess.new(["sh", "-c", (video ? "macmint-livewall --off >/dev/null 2>&1; " : "") +
            "gsettings set org.cinnamon.desktop.background.slideshow slideshow-enabled false; " +
            'gsettings set org.cinnamon.desktop.background picture-uri "$1"', "sh", Gio.File.new_for_path(path).get_uri()],
            Gio.SubprocessFlags.NONE);
    }

    photoActions(path, fromAlbum) {
        let file = Gio.File.new_for_path(path), list = [];
        let [type] = Gio.content_type_guess(path, null);
        // Lumi, our own picture app, comes first when it is installed
        let lumi = Gio.DesktopAppInfo.new("io.github.papersciencemind.Lumi.desktop");
        let apps = Gio.AppInfo.get_all_for_type(type)
            .filter(app => app.should_show() && !(lumi && app.get_id() === lumi.get_id())).slice(0, 4);
        if (lumi)
            apps.unshift(lumi);
        for (let app of apps)
            list.push([say("Open with {}", app.get_display_name()), () => app.launch([file], global.create_app_launch_context())]);
        list.push([say("Show in folder"), () => Gio.DBus.session.call("org.freedesktop.FileManager1", "/org/freedesktop/FileManager1",
            "org.freedesktop.FileManager1", "ShowItems", new GLib.Variant("(ass)", [[file.get_uri()], ""]), null,
            Gio.DBusCallFlags.NONE, -1, null, null)]);
        list.push([say("Set as wallpaper"), () => this.wallpaper(path, fromAlbum)]);
        return list;
    }

    // width and height as shown: a camera held upright writes the picture lying down and says so in its head
    pictureSize(path) {
        let [format, width, height] = GdkPixbuf.Pixbuf.get_file_info(path);
        if (!format || !width || !height)
            return [1, 1];
        if (turnedSideways(path))
            return [height, width];
        return [width, height];
    }

    // room: where its list of actions may lie, when it is one of several side by side
    photoCard(shown, w, h, room) {
        let c = this.colors, s = this.scale, width = Math.floor(w * s), height = Math.floor(h * s);
        let path = shown.path;
        if (shown.parts) {
            let row = new St.Widget({width: width, height: height});
            for (let one of shown.parts) {
                let part = this.photoCard(Object.assign({}, shown, {path: one.path, parts: null}), one.w, one.h, row);
                part.set_position(Math.round(one.x * s), Math.round(one.y * s));
                row.add_child(part);
            }
            return row;
        }
        if (!path) {
            let box = new St.Widget({width: width, height: height, layout_manager: new Clutter.BinLayout()});
            let empty = new St.BoxLayout({vertical: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
                                          x_expand: true, y_expand: true, style: "spacing: 8px;"});
            empty.add_child(this.middle(icon("image-x-generic-symbolic", 42, c.accent)));
            empty.add_child(this.middle(text(say("No pictures there yet"), c.dim, 10)));
            box.add_child(empty);
            return this.onCard(box);
        }
        let area = this.shot(path, width, height, () => this.shape(CARD), () => c.raised, 1);
        let holder = new St.Widget({width: width, height: height});
        let home = room || holder;
        let drop = () => {
            if (home.menu_)
                home.menu_.destroy();
            home.menu_ = null;
        };
        area.reactive = true;
        area.connect("button-release-event", (actor, event) => {
            if (event.get_button() !== 3) {
                if (home.menu_)
                    drop();
                else
                    this.nextPhoto(shown);
                return Clutter.EVENT_STOP;
            }
            drop();
            // a list laid over the picture: a real popup menu would take the pointer and close the dashboard
            let menu = home.menu_ = new St.BoxLayout({vertical: true, reactive: true,
                style: `background-color: ${c.surface}; border: 1px solid ${c.soft}; border-radius: 10px; padding: 5px;`});
            for (let [label, action] of this.photoActions(path, shown.album)) {
                let words = text(label, c.text, 9.5, false);
                let item = button(words, "padding: 6px 14px; border-radius: 6px;", () => {
                    this.close(true);
                    action();
                });
                item.x_align = St.Align.START;
                item.connect("notify::hover", () => item.set_style("padding: 6px 14px; border-radius: 6px;" +
                    (item.hover ? ` background-color: ${c.soft};` : "")));
                menu.add_child(item);
            }
            home.add_child(menu);
            let [ex, ey] = event.get_coords();
            let [ok, x, y] = home.transform_stage_point(ex, ey);
            let [, mw] = menu.get_preferred_width(-1), [, mh] = menu.get_preferred_height(-1);
            menu.set_position(Math.max(0, Math.min(x, home.width - mw)), Math.max(0, Math.min(y, height - mh)));
            return Clutter.EVENT_STOP;
        });
        holder.add_child(area);
        return holder;
    }

    // a picture filling a given box, cut to the box's shape: nothing of it can stick out
    shot(path, width, height, shapeOf, colorOf, strength) {
        let area = new St.DrawingArea({width: width, height: height});
        let key = `${path}@${width}x${height}`;
        area.connect("repaint", () => {
            let cr = area.get_context();
            let [w, h] = area.get_surface_size();
            roundedPath(cr, w, h, shapeOf());
            let shot = this.shots && this.shots[key];
            if (shot) {
                cr.clip();
                Gdk.cairo_set_source_pixbuf(cr, shot, (w - shot.get_width()) / 2, (h - shot.get_height()) * 0.3);     // more is cut off below: faces are above
                cr.paintWithAlpha(strength);
            } else {
                ink(cr, colorOf(), 1);
                cr.fill();
            }
            cr.$dispose();
        });
        this.loadShot(path, width, height, key, area);
        return area;
    }

    // read off the main loop and no bigger than shown: a large photo must not stall the desktop
    loadShot(path, width, height, key, area) {
        this.shots = this.shots || {};
        if (this.shots[key])
            return;
        let [format, fw, fh] = GdkPixbuf.Pixbuf.get_file_info(path);
        if (!format || !fw || !fh)
            return;
        let [ow, oh] = this.pictureSize(path);
        let scale = Math.max(width / ow, height / oh);
        if (scale * ow * scale * oh > 4e6)          // a very long panorama
            scale = Math.sqrt(4e6 / (ow * oh));
        let gone = false;                           // the Dashboard may close, or be built anew, before the picture is read
        area.connect("destroy", () => { gone = true; });
        Gio.File.new_for_path(path).read_async(GLib.PRIORITY_DEFAULT, null, (file, result) => {
            let stream;
            try {
                stream = file.read_finish(result);
            } catch (e) {
                return;
            }
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, Math.ceil(fw * scale), Math.ceil(fh * scale), true, null, (o, done) => {
                try {
                    let shot = GdkPixbuf.Pixbuf.new_from_stream_finish(done);
                    let turned = shot.apply_embedded_orientation() || shot;
                    let keys = Object.keys(this.shots);
                    if (keys.length >= 12)          // only the last few are kept in memory
                        delete this.shots[keys[0]];
                    this.shots[key] = turned;
                    if (this.panel && !gone && area.get_stage())
                        area.queue_repaint();
                } catch (e) {
                    global.logError(e);
                }
                stream.close(null);
            });
        });
    }

    player() {
        let bus = Gio.DBus.session;
        let call = (name, path, iface, method, args) =>
            bus.call_sync(name, path, iface, method, args, null, Gio.DBusCallFlags.NONE, 300, null).deepUnpack();
        try {
            let [names] = call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames", null);
            let found = null;
            for (let name of names.filter(n => n.startsWith("org.mpris.MediaPlayer2."))) {
                let [props] = call(name, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties", "GetAll",
                                   new GLib.Variant("(s)", ["org.mpris.MediaPlayer2.Player"]));
                let meta = props.Metadata ? props.Metadata.deepUnpack() : {};
                let value = key => meta[key] ? meta[key].deepUnpack() : "";
                let one = {name: name, playing: props.PlaybackStatus && props.PlaybackStatus.deepUnpack() === "Playing",
                           title: value("xesam:title"), artist: [].concat(value("xesam:artist") || []).join(", "),
                           art: value("mpris:artUrl"), length: Number(value("mpris:length") || 0)};
                try {
                    let [root] = call(name, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties", "GetAll",
                                      new GLib.Variant("(s)", ["org.mpris.MediaPlayer2"]));
                    one.entry = root.DesktopEntry ? String(root.DesktopEntry.deepUnpack()) : "";
                    one.identity = root.Identity ? String(root.Identity.deepUnpack()) : "";
                } catch (e) {
                }
                if (!found || one.playing)
                    found = one;
            }
            return found;
        } catch (e) {
            return null;
        }
    }

    // a cover in a squircle; without one, a record in the accent's colours
    picture(file, size, strength) {
        let c = this.colors;
        let path = file && Gio.File.new_for_uri(file).get_path();
        if (path && GdkPixbuf.Pixbuf.get_file_info(path)[0])
            return this.shot(path, Math.round(size), Math.round(size), () => this.shape(26), () => c.soft, strength);
        let area = new St.DrawingArea({width: size, height: size});
        area.connect("repaint", () => {
            let cr = area.get_context();
            let [w, h] = area.get_surface_size();
            let x = w / 2, y = h / 2, r = w / 2 - 1;
            let disc = (radius, color, alpha) => {
                ink(cr, color, alpha);
                cr.arc(x, y, radius, 0, 2 * Math.PI);
                cr.fill();
            };
            disc(r, c.soft, 1);
            cr.setLineWidth(1);
            for (let k = 0.9; k > 0.45; k -= 0.09) {
                ink(cr, c.text, 0.08);
                cr.arc(x, y, r * k, 0, 2 * Math.PI);
                cr.stroke();
            }
            disc(r * 0.4, c.accent, 1);
            disc(r * 0.07, c.raised, 1);
            cr.$dispose();
        });
        return area;
    }

    lastPlayed() {
        if (this.last === undefined) {
            try {
                this.last = JSON.parse(readText(GLib.get_user_cache_dir() + "/framedeck/last.json"));
            } catch (e) {
                this.last = null;
            }
        }
        return this.last;
    }

    remember(one) {
        let now = {title: one.title, artist: one.artist, art: one.art};
        if (!one.title || JSON.stringify(now) === JSON.stringify(this.lastPlayed()))
            return;
        this.last = now;
        try {
            GLib.mkdir_with_parents(GLib.get_user_cache_dir() + "/framedeck", 0o700);
            GLib.file_set_contents(GLib.get_user_cache_dir() + "/framedeck/last.json", JSON.stringify(now));
        } catch (e) {
            global.logError(e);
        }
    }

    controls(one, scale) {
        let c = this.colors;
        let controls = new St.BoxLayout({style: `spacing: ${14 * scale}px;`});
        for (let [name, method] of [["media-skip-backward-symbolic", "Previous"],
                                    [one.playing ? "media-playback-pause-symbolic" : "media-playback-start-symbolic", "PlayPause"],
                                    ["media-skip-forward-symbolic", "Next"]]) {
            let main = method === "PlayPause";
            controls.add_child(button(icon(name, Math.round((main ? 22 : 18) * scale), main ? c.on_accent : c.text),
                `padding: ${Math.round((main ? 12 : 10) * scale)}px; border-radius: 30px; background-color: ${main ? c.accent : c.soft};`, () => {
                    Gio.DBus.session.call(one.name, "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player", method,
                                          null, null, Gio.DBusCallFlags.NONE, 1000, null, null);
                    this.later("media", 200, () => this.panel && this.showTab(this.tab));
                }));
        }
        return controls;
    }

    // the music players there are, to start one from the quiet page
    players() {
        let system = Cinnamon.AppSystem.get_default(), box = new St.BoxLayout({style: "spacing: 8px;"}), seen = [];
        for (let id of PLAYERS) {
            let app = system.lookup_app(id + ".desktop");
            if (!app || seen.indexOf(app.get_name()) >= 0 || seen.length >= 4)
                continue;
            seen.push(app.get_name());
            let b = button(app.create_icon_texture(30 * this.scale), "padding: 8px;", () => {
                this.close(true);
                app.activate();
            });
            box.add_child(backed(b, () => this.colors.soft, () => this.shape(14)));
        }
        return box;
    }

    barsSwitch() {
        let c = this.colors, on = this.board.visualizer;
        let inner = new St.BoxLayout({style: "spacing: 6px;"});
        inner.add_child(icon("audio-volume-high-symbolic", 14, on ? c.on_accent : c.text));
        inner.add_child(text(say(on ? "Desktop bars: on" : "Desktop bars: off"), on ? c.on_accent : c.text, 9, true));
        let b = button(inner, "padding: 6px 12px;", () => this.saveBoard({visualizer: !this.board.visualizer}));
        return backed(b, () => on ? c.accent : c.soft, () => this.shape(14));
    }

    mediaCard(box, w, h) {
        if (w < 440)
            return this.smallMedia(box, w);
        let c = this.colors, s = this.scale, one = this.player(), last = one ? null : this.lastPlayed();
        if (one)
            this.remember(one);
        this.playing = !!(one && one.playing);
        let row = box;
        row.vertical = false;
        row.y_align = Clutter.ActorAlign.FILL;
        row.set_style("padding: 16px; spacing: 22px;");
        let size = Math.min(200, h - 40) * s;
        let art = new St.Widget({width: size, height: size});
        art.add_child(this.picture(this.cover_of(one ? one.art : last && last.art), size, one ? 1 : 0.55));
        if (one) {          // whose music it is, small, on the cover's corner
            let badge = new St.Bin({width: 40 * s, height: 40 * s,
                                    style: `background-color: ${c.surface}; border-radius: ${20 * s}px;`});
            badge.set_child(this.appIcon(one, 28));
            badge.set_position(size - 36 * s, size - 36 * s);
            art.add_child(badge);
        }
        row.add_child(new St.Bin({y_align: St.Align.MIDDLE, child: art}));

        let side = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style: "spacing: 6px;"});
        let width = (w - 32 - 22) * s - size;
        let hour = GLib.DateTime.new_now_local().get_hour();
        let hello = say(hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
        let lines = one ? [[one.title || say("Unknown title"), c.text, 13], [one.artist, c.dim, 10]] :
            [[hello + ", " + GLib.get_user_name(), c.accent, 10], [last ? last.title : say("A quiet desktop"), c.text, 14],
             [last ? say("Last played") + (last.artist ? " · " + last.artist : "") : say("Play something in any app and it shows up here"), c.dim, 9.5]];
        for (let [words, color, points] of lines) {
            let label = text(words, color, points, points > 11);
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            label.width = width;
            side.add_child(label);
        }
        this.levels = this.levels || new Array(BANDS).fill(0);
        if (!one) {
            side.add_child(new St.Widget({height: 8 * s}));
            side.add_child(this.players());
            side.add_child(new St.Widget({height: 8 * s}));
            if (have("parec"))
                side.add_child(new St.Bin({x_align: St.Align.START, child: this.barsSwitch()}));
            row.add_child(side);
            return;
        }

        // the bars: they move with what comes out of the speakers
        this.levels = this.levels || new Array(BANDS).fill(0);
        let bars = new St.DrawingArea({width: width, height: 64 * s});
        bars.connect("repaint", () => {
            let cr = bars.get_context();
            let [w, h] = bars.get_surface_size();
            let n = BANDS * 2, gap = w / n, thick = Math.max(2, gap * 0.52);
            cr.setLineWidth(thick);
            cr.setLineCap(1);
            for (let i = 0; i < n; i++) {
                let level = this.levels[i < BANDS ? BANDS - 1 - i : i - BANDS];     // low notes in the middle
                let tall = Math.max(0.5, level * (h - thick));
                ink(cr, c.accent, 0.45 + 0.55 * level);
                cr.moveTo(gap * (i + 0.5), (h - tall) / 2);
                cr.lineTo(gap * (i + 0.5), (h + tall) / 2);
                cr.stroke();
            }
            cr.$dispose();
        });
        side.add_child(bars);
        this.bars = bars;

        {
            let at = 0;
            let progress = new St.DrawingArea({width: width, height: 6 * s});
            progress.connect("repaint", () => {
                let cr = progress.get_context();
                let [w, h] = progress.get_surface_size();
                cr.setLineWidth(h);
                cr.setLineCap(1);
                for (let [share, color] of [[1, c.soft], [at, c.accent]]) {
                    if (!share)
                        continue;
                    ink(cr, color, 1);
                    cr.moveTo(h / 2, h / 2);
                    cr.lineTo(h / 2 + (w - h) * share, h / 2);
                    cr.stroke();
                }
                cr.$dispose();
            });
            side.add_child(progress);
            let times = new St.BoxLayout({width: width});
            let past = text("", c.dim, 8.5), left = text("", c.dim, 8.5);
            past.x_expand = true;
            times.add_child(past);
            times.add_child(left);
            side.add_child(times);
            let clock = us => `${Math.floor(us / 60e6)}:${String(Math.floor(us / 1e6) % 60).padStart(2, "0")}`;
            let tick = () => {
                let where = this.position(one.name);
                at = one.length ? Math.max(0, Math.min(1, where / one.length)) : 0;
                past.set_text(clock(where));
                left.set_text(one.length ? clock(one.length) : "");
                progress.queue_repaint();
            };
            tick();
            this.ticks.push(tick);

            let under = new St.BoxLayout({width: width});
            let play = this.controls(one, 1);
            play.x_expand = true;
            under.add_child(play);
            if (have("parec"))
                under.add_child(new St.Bin({y_align: St.Align.MIDDLE, child: this.barsSwitch()}));
            side.add_child(under);
        }
        row.add_child(side);
    }

    smallMedia(box, w) {
        let c = this.colors, s = this.scale, one = this.player(), last = one ? null : this.lastPlayed();
        if (one)
            this.remember(one);
        let side = Math.min(120, w * 0.5) * s, file = this.cover_of(one ? one.art : last && last.art);
        box.add_child(this.middle(this.picture(file, side, one ? 1 : 0.55)));
        for (let [words, color, size] of [[one ? one.title || say("Unknown title") : last ? last.title : say("Nothing playing"), c.text, 10],
                                          [one ? one.artist : say(last ? "Last played" : "A quiet desktop"), c.dim, 9]]) {
            let label = text(words, color, size, size > 9.5);
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            label.width = (w - 28) * s;
            label.style += " text-align: center;";
            box.add_child(label);
        }
        if (one)
            box.add_child(this.middle(this.controls(one, 0.75)));
    }

    // the cover as a file: as it is, or fetched once from the web (Spotify gives an address)
    cover_of(art) {
        if (!art)
            return null;
        if (art.startsWith("file://"))
            return art;
        art = art.replace("https://open.spotify.com/image/", "https://i.scdn.co/image/");
        if (!/^https?:\/\//.test(art) || !have("wget"))
            return null;
        let dir = GLib.build_filenamev([GLib.get_user_cache_dir(), "framedeck", "art"]);
        let path = GLib.build_filenamev([dir, GLib.compute_checksum_for_string(GLib.ChecksumType.SHA1, art, -1)]);
        if (GLib.file_test(path, GLib.FileTest.EXISTS))
            return "file://" + path;
        this.fetching = this.fetching || {};
        if (!this.fetching[art]) {
            this.fetching[art] = true;              // tried once: a dead address is not asked again
            GLib.mkdir_with_parents(dir, 0o700);
            try {
                let wget = Gio.Subprocess.new(["wget", "-q", "--timeout=10", "--tries=1", "-O", path + ".part", "--", art],
                                              Gio.SubprocessFlags.STDERR_SILENCE);
                wget.wait_check_async(null, (process, result) => {
                    try {
                        process.wait_check_finish(result);
                        Gio.File.new_for_path(path + ".part").move(Gio.File.new_for_path(path),
                            Gio.FileCopyFlags.OVERWRITE, null, null);
                        delete this.fetching[art];
                        if (this.panel)
                            this.showTab(this.tab);
                    } catch (e) {
                        GLib.unlink(path + ".part");
                    }
                });
            } catch (e) {
                global.logError(e);
            }
        }
        return null;
    }

    appIcon(one, size) {
        let names = [one.entry, one.name.split(".")[3], one.identity && one.identity.toLowerCase()].filter(n => n);
        let system = Cinnamon.AppSystem.get_default();
        for (let name of names) {
            let app = system.lookup_app(name + ".desktop");
            if (app)
                return app.create_icon_texture(size * this.scale);
        }
        let themed = names.find(n => Gtk.IconTheme.get_default().has_icon(n));
        return new St.Icon({icon_name: themed || "audio-x-generic", icon_type: St.IconType.FULLCOLOR, icon_size: size});
    }

    position(player) {
        try {
            let [value] = Gio.DBus.session.call_sync(player, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties",
                "Get", new GLib.Variant("(ss)", ["org.mpris.MediaPlayer2.Player", "Position"]), null,
                Gio.DBusCallFlags.NONE, 300, null).deepUnpack();
            return Number(value.deepUnpack());
        } catch (e) {
            return 0;
        }
    }

    // -- the sound going to the speakers (not the microphone), only while the bars are on show

    startSound(fresh) {
        if (this.sound || !have("parec"))
            return;
        // after a rest, one and a half seconds to hear something before resting again
        this.heard = GLib.get_monotonic_time() / 1e6 - (fresh || !this.wakeAt ? 0 : 8.5);
        try {
            this.sound = Gio.Subprocess.new(["parec", "--device=@DEFAULT_MONITOR@", "--format=s16le", "--rate=" + RATE,
                                             "--channels=1", "--latency-msec=30", "--raw"],
                                            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
            global.logError(e);
            return;
        }
        this.peak = 0.02;
        this.levels = this.levels || new Array(BANDS).fill(0);
        this.listen(this.sound, this.sound.get_stdout_pipe(), []);
    }

    listen(process, stream, held) {
        stream.read_bytes_async(SAMPLES * 2, GLib.PRIORITY_DEFAULT, null, (source, result) => {
            let data;
            try {
                data = source.read_bytes_finish(result).get_data();
            } catch (e) {
                return;
            }
            if (this.sound !== process)
                return;
            if (!data || !data.length) {        // the sound server went away: try again at the next look
                this.sound = null;
                return;
            }
            for (let i = 0; i + 1 < data.length; i += 2) {
                let v = data[i] | (data[i + 1] << 8);
                held.push((v > 32767 ? v - 65536 : v) / 32768);
            }
            if (held.length >= SAMPLES) {
                this.hear(held.slice(-SAMPLES));
                held = [];
            }
            this.listen(process, stream, held);
        });
    }

    // how loud each of the bands is (Goertzel), rising at once and falling gently
    hear(samples) {
        let power = [];
        for (let band = 0; band < BANDS; band++) {
            let hz = 60 * Math.pow(3600 / 60, band / (BANDS - 1));
            let k = 2 * Math.cos(2 * Math.PI * hz / RATE), one = 0, two = 0;
            for (let i = 0; i < samples.length; i++) {
                let now = samples[i] + k * one - two;
                two = one;
                one = now;
            }
            power.push(Math.sqrt(Math.max(0, one * one + two * two - k * one * two)) / samples.length * (1 + band / 8));
        }
        this.peak = Math.max(0.004, this.peak * 0.985, ...power);      // quiet music still fills the bars
        let was = this.levels.some(v => v > 0.02);
        if (samples.some(v => Math.abs(v) > 0.002))
            this.heard = GLib.get_monotonic_time() / 1e6;
        this.levels = power.map((p, i) => Math.max(Math.pow(p / this.peak, 0.6), this.levels[i] * 0.85));
        if (this.bars)
            this.bars.queue_repaint();
        if (was || this.levels.some(v => v > 0.02))           // silence is not drawn again and again
            for (let area of this.viz || [])
                if (area.visible)
                    area.dance();
    }

    stopSound() {
        if (!this.sound)
            return;
        this.sound.force_exit();
        this.sound = null;
        this.levels = new Array(BANDS).fill(0);
        if (this.bars)
            this.bars.queue_repaint();
        for (let area of this.viz || [])
            area.dance();
    }

    measure() {
        let fields = readText("/proc/stat").split("\n")[0].trim().split(/\s+/).slice(1, 9).map(Number);
        let total = fields.reduce((a, b) => a + b, 0), idle = fields[3] + (fields[4] || 0);
        let cpu = 0;
        if (this.cpuLast && total > this.cpuLast[0])
            cpu = 1 - (idle - this.cpuLast[1]) / (total - this.cpuLast[0]);
        this.cpuLast = [total, idle];
        let memory = {};
        for (let line of readText("/proc/meminfo").split("\n")) {
            let [key, value] = line.split(":");
            memory[key] = parseInt(value, 10) * 1024;
        }
        let heat = null;
        for (let i = 0; i < 16 && heat === null; i++) {
            let name = readText(`/sys/class/hwmon/hwmon${i}/name`).trim();
            if (["coretemp", "k10temp", "zenpower"].indexOf(name) >= 0)
                heat = parseInt(readText(`/sys/class/hwmon/hwmon${i}/temp1_input`), 10) / 1000;
        }
        let disk = Gio.File.new_for_path("/").query_filesystem_info("filesystem::size,filesystem::free", null);
        let size = disk.get_attribute_uint64("filesystem::size"), free = disk.get_attribute_uint64("filesystem::free");
        return {cpu: cpu, heat: heat, used: memory.MemTotal - memory.MemAvailable, total: memory.MemTotal,
                disk: size - free, size: size};
    }

    ring(c, side) {
        let box = new St.Widget({width: side, height: side});
        let area = new St.DrawingArea({width: side, height: side});
        let share = 0;
        area.connect("repaint", () => {
            let cr = area.get_context();
            let [w] = area.get_surface_size();
            let from = 0.75 * Math.PI, sweep = 1.5 * Math.PI;
            cr.setLineWidth(10 * this.scale);
            cr.setLineCap(1);
            ink(cr, c.soft, 1);
            cr.arc(w / 2, w / 2, w / 2 - 10 * this.scale, from, from + sweep);
            cr.stroke();
            ink(cr, c.accent, 1);
            cr.arc(w / 2, w / 2, w / 2 - 10 * this.scale, from, from + sweep * Math.min(1, Math.max(0.01, share)));
            cr.stroke();
            cr.$dispose();
        });
        box.add_child(area);
        let words = new St.BoxLayout({vertical: true, width: side, y: side * 0.34});
        let big = text("", c.text, 17, true), small = text("", c.dim, 9);
        words.add_child(this.middle(big));
        words.add_child(this.middle(small));
        box.add_child(words);
        box.set = (now, value, name) => {
            share = now;
            big.set_text(value);
            small.set_text(name);
            area.queue_repaint();
        };
        return box;
    }

    systemCard(box, w) {
        let gb = n => (n / 1073741824).toFixed(1), wide = w >= 440;
        let shown = [];
        if (wide) {
            box.vertical = false;
            box.y_align = Clutter.ActorAlign.FILL;
            let side = Math.min(160, w / 3 - 20) * this.scale;
            for (let i = 0; i < 3; i++) {
                shown.push(this.ring(this.colors, side));
                box.add_child(new St.Bin({x_expand: true, x_align: St.Align.MIDDLE, y_align: St.Align.MIDDLE, child: shown[i]}));
            }
        } else {
            box.set_style("padding: 14px; spacing: 16px;");
            for (let name of ["CPU", "Memory", "Disk /"]) {
                shown.push(this.bar(say(name), 0, ""));
                box.add_child(shown[shown.length - 1]);
            }
        }
        let tick = () => {
            let m = this.measure();
            let heat = m.heat === null ? "" : ` · ${Math.round(m.heat)}°C`;
            let shares = [m.cpu, m.used / m.total, m.disk / m.size];
            if (wide) {
                shown[0].set(shares[0], `${Math.round(m.cpu * 100)}%`, "CPU" + heat);
                shown[1].set(shares[1], gb(m.used) + " GiB", say("Memory of {}", gb(m.total)));
                shown[2].set(shares[2], `${Math.round(shares[2] * 100)}%`, say("Disk /"));
            } else {
                shares.forEach((v, i) => shown[i].set(v, `${Math.round(v * 100)}%`));
            }
        };
        tick();
        this.ticks.push(tick);
    }

    bar(label, share, value) {
        let c = this.colors, s = this.scale;
        let box = new St.BoxLayout({vertical: true, style: "spacing: 4px;"});
        let line = new St.BoxLayout();
        let name = text(label, c.dim, 9), number = text(value, c.text, 9, true);
        name.x_expand = true;
        line.add_child(name);
        line.add_child(number);
        box.add_child(line);
        let area = new St.DrawingArea({height: 8 * s, x_expand: true});
        area.share = share;
        area.connect("repaint", () => {
            let cr = area.get_context();
            let [w, h] = area.get_surface_size();
            cr.setLineWidth(h);
            cr.setLineCap(1);
            for (let [part, color] of [[1, c.soft], [Math.max(0.02, Math.min(1, area.share)), c.accent]]) {
                ink(cr, color, 1);
                cr.moveTo(h / 2, h / 2);
                cr.lineTo(h / 2 + (w - h) * part, h / 2);
                cr.stroke();
            }
            cr.$dispose();
        });
        box.add_child(area);
        box.set = (now, words) => {
            area.share = now;
            number.set_text(words);
            area.queue_repaint();
        };
        return box;
    }
}

// Notifications as cards that come out of the frame's top right corner. Cinnamon keeps its say: they are
// taken from its queue (so do-not-disturb and per-program settings hold), and go on to the bell's history.
class Toasts {
    constructor(shell) {
        this.shell = shell;
        this.cards = [];        // newest last: {notification, open, timer, gone}
        this.box = null;
        this.bell = null;           // the notifications applet on the panel
        this.history = false;       // its list is open, as cards
        this.opened = new Set();    // cards unfolded in that list
    }

    enable() {
        this.hook();
        // the applet may be loaded after this, or be taken off the panel and put back
        this.hooker = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
            this.hook();
            return GLib.SOURCE_CONTINUE;
        });
        let tray = Main.messageTray, toasts = this;
        this.own = Object.prototype.hasOwnProperty.call(tray, "_updateState") ? tray._updateState : null;
        this.original = tray._updateState;
        tray._updateState = function () {
            if (this._notificationsEnabled && this._notificationState === 0) {      // none of its own banners on screen
                while (this._notificationQueue.length)
                    toasts.add(this._notificationQueue.shift());
            }
            return toasts.original.apply(this, arguments);
        };
    }

    // the bell opens the cards instead of its menu
    hook() {
        let found = null;
        try {
            found = AppletManager.getRunningInstancesForUuid("notifications@cinnamon.org")[0] || null;
        } catch (e) {
        }
        if (found === this.bell)
            return;
        this.unhook();
        if (!found)
            return;
        this.bell = found;
        found._openMenu = () => this.history ? this.closeHistory() : this.openHistory();
        found._setKeybinding();         // its shortcut too
    }

    unhook() {
        let bell = this.bell;
        this.bell = null;
        this.closeHistory();
        if (!bell)
            return;
        try {
            delete bell._openMenu;
            bell._setKeybinding();
        } catch (e) {
        }
    }

    openHistory() {
        this.history = true;
        this.opened.clear();
        this.scrolled = 0;
        for (let card of this.cards.slice())    // those still on show join the list
            this.expire(card);
        this.shell.close(false);
        this.draw();
        let within = (actor, x, y) => {
            if (!actor)
                return false;
            let [ax, ay] = actor.get_transformed_position();
            let [w, h] = actor.get_transformed_size();
            return x >= ax && x <= ax + w && y >= ay && y <= ay + h;
        };
        // held like a menu: a press anywhere else, or Escape, puts it away
        this.grabber = new St.Widget({reactive: true});
        Main.uiGroup.add_child(this.grabber);
        if (Main.pushModal(this.grabber)) {
            this.modal = true;
            this.pressed = global.stage.connect("captured-event", (stage, event) => {
                let type = event.type();
                if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
                    this.closeHistory();
                    return Clutter.EVENT_STOP;
                }
                if (type === Clutter.EventType.BUTTON_PRESS || type === Clutter.EventType.TOUCH_BEGIN) {
                    let [x, y] = event.get_coords();
                    if (!within(this.box, x, y)) {
                        this.closeHistory();
                        return Clutter.EVENT_STOP;
                    }
                }
                return Clutter.EVENT_PROPAGATE;
            });
        }
        let entered = false, away = 0;
        this.watcher = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => {
            let [x, y] = global.get_pointer();
            let inside = within(this.box, x, y), onBell = within(this.bell.actor, x, y);
            entered = entered || inside;
            away = entered && !inside && !onBell ? away + 1 : 0;
            if (away > 8 || Main.overview.visible || Main.expo.visible) {
                this.watcher = 0;
                this.closeHistory();
                return GLib.SOURCE_REMOVE;
            }
            if (this.listed() !== this.shownList)
                this.later();
            return GLib.SOURCE_CONTINUE;
        });
    }

    release() {
        if (this.pressed)
            global.stage.disconnect(this.pressed);
        this.pressed = 0;
        if (this.modal)
            Main.popModal(this.grabber);
        this.modal = false;
        if (this.grabber)
            this.grabber.destroy();
        this.grabber = null;
    }

    closeHistory() {
        if (this.watcher)
            GLib.source_remove(this.watcher);
        this.watcher = 0;
        this.release();
        if (!this.history)
            return;
        this.history = false;
        this.draw();
    }

    // to tell when the list is out of date
    listed() {
        let all = this.bell ? this.bell.notifications : [];
        return all.map(n => `${n._timestamp.getTime()} ${n.title}`).join("\n");
    }

    disable() {
        if (this.hooker)
            GLib.source_remove(this.hooker);
        this.hooker = 0;
        this.unhook();
        let tray = Main.messageTray;
        if (this.own)
            tray._updateState = this.own;
        else
            delete tray._updateState;
        for (let card of this.cards.slice())
            this.expire(card);
        if (this.redraw)
            GLib.source_remove(this.redraw);
        this.redraw = 0;
        this.clearBox();
    }

    add(notification) {
        let card = this.cards.find(one => one.notification === notification);
        if (!card) {
            card = {notification: notification, open: false, timer: 0};
            card.gone = notification.connect("destroy", () => this.drop(card));
            this.cards.push(card);
        }
        if (this.history) {         // the list is open: it goes straight in
            this.expire(card);
            this.later();
            return;
        }
        this.wait(card);
        while (this.cards.length > TOASTS)
            this.expire(this.cards[0]);
        this.draw();
    }

    wait(card) {
        if (card.timer)
            GLib.source_remove(card.timer);
        card.timer = 0;
        if (card.notification.urgency === MessageTray.Urgency.CRITICAL)
            return;
        card.timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TOAST_SECONDS, () => {
            let [x, y] = global.get_pointer(), box = this.box;
            if (box && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)
                return GLib.SOURCE_CONTINUE;            // being read
            card.timer = 0;
            this.expire(card);
            return GLib.SOURCE_REMOVE;
        });
    }

    // its time is up: off the screen, on to the history
    expire(card) {
        let notification = card.notification;
        this.drop(card);
        if (MessageTray.extensionsHandlingNotifications > 0)
            Main.messageTray.emit("notify-applet-update", notification);
        else if (notification.isTransient)
            notification.destroy(MessageTray.NotificationDestroyedReason.EXPIRED);
    }

    drop(card) {
        let at = this.cards.indexOf(card);
        if (at < 0)
            return;
        this.cards.splice(at, 1);
        if (card.timer)
            GLib.source_remove(card.timer);
        if (card.gone) {
            try {
                card.notification.disconnect(card.gone);
            } catch (e) {
            }
        }
        card.timer = card.gone = 0;
        this.later();
    }

    // drawn again once the click or signal that asked for it is over
    later() {
        if (!this.redraw)
            this.redraw = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this.redraw = 0;
                this.draw();
                return GLib.SOURCE_REMOVE;
            });
    }

    // `up`: it goes back into the bar it came from, rather than vanishing
    clearBox(up) {
        if (!this.box)
            return;
        let box = this.box, slide = this.slide;
        this.box = this.slide = null;
        let gone = () => {
            Main.layoutManager.removeChrome(box);
            box.destroy();
        };
        if (up)
            slide.ease({translation_y: -box.height, duration: 150, mode: Clutter.AnimationMode.EASE_IN_CUBIC,
                        onComplete: gone});
        else
            gone();
    }

    draw() {
        let fresh = !this.box;
        if (this.scroll)
            this.scrolled = this.scroll.get_vscroll_bar().get_adjustment().value;
        this.scroll = null;
        if (!this.history && !this.cards.length) {
            this.clearBox(true);
            return;
        }
        this.clearBox();
        let shell = this.shell, c = shell.colors, s = shell.scale, m = shell.area;
        let shape = corner(shell.corners.radius * s, shell.corners.squircle), fillet = Math.ceil(shape.reach);
        let width = TOAST_W * s;
        let box = new St.Widget({reactive: true, clip_to_allocation: true});
        let slide = new St.Widget();
        box.add_child(slide);
        let back = new St.DrawingArea();
        box.insert_child_below(back, slide);
        let list = new St.BoxLayout({vertical: true, width: width - 20 * s, style: "spacing: 8px;"});
        list.set_position(fillet + 10 * s, 6 * s);
        slide.add_child(list);
        // on the stage first: a widget measured outside it knows nothing of its style
        Main.layoutManager.addChrome(box, {affectsStruts: false, visibleInFullscreen: false});
        let height = 0;
        if (this.history) {
            height = this.fillHistory(slide, list, fillet, width - 20 * s);
        } else {
            for (let card of this.cards.slice().reverse())
                list.add_child(this.card(card, width - 20 * s));
            [, height] = list.get_preferred_height(width - 20 * s);
        }
        height += 18 * s;
        back.set_size(width + fillet, height + fillet);
        back.connect("repaint", () => {
            let cr = back.get_context(), out = Math.min(height, height + slide.translation_y);
            if (out > 1) {
                hangingEdge(cr, shape, fillet, 0, width, out, fillet + width);
                cr.lineTo(fillet + width, 0);
                cr.closePath();
                ink(cr, c.surface, 1);
                cr.fill();
            }
            cr.$dispose();
        });
        slide.set_size(width + fillet, height + fillet);
        box.set_size(width + fillet, height + fillet);
        box.set_position(m.x + m.width - EDGE * s - width - fillet, m.y + shell.thickness()[0]);
        this.box = box;
        this.slide = slide;
        let cast = () => {
            if (!this.box || this.box === box)      // not the one on its way out, once another is there
                shell.setTab("toasts", {x: box.x + fillet, y: box.y, width: width,
                                        height: Math.max(0, height + slide.translation_y)}, "tr", box);
        };
        slide.connect("notify::translation-y", () => {
            back.queue_repaint();
            cast();
        });
        box.connect("destroy", () => shell.removeTab("toasts", box));
        if (fresh) {        // down out of the bar, like the dashboard
            slide.translation_y = -(height + fillet);
            slide.ease({translation_y: 0, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        }
        cast();
    }

    // every notification kept by the bell, newest first, between a count and the settings
    fillHistory(box, list, fillet, width) {
        pickLanguage();
        let c = this.shell.colors, s = this.shell.scale;
        let all = this.bell ? this.bell.notifications.slice().reverse() : [];
        this.shownList = this.listed();
        box.remove_child(list);
        let column = new St.BoxLayout({vertical: true, width: width, style: "spacing: 8px;"});
        column.set_position(fillet + 10 * s, 6 * s);
        box.add_child(column);
        let pill = (words, action) => button(text(words, c.text, 9.5),
            `padding: 5px 12px; border-radius: 14px; background-color: ${c.soft};`, action);
        let head = new St.BoxLayout({style: "padding: 0px 4px;"});
        let count = text(all.length > 1 ? say("{} notifications", all.length) : say(all.length ? "1 notification" : "No notifications"),
                         c.text, 10.5, true);
        count.x_expand = true;
        head.add_child(new St.Bin({x_expand: true, x_align: St.Align.START, y_align: St.Align.MIDDLE, child: count}));
        if (all.length)
            head.add_child(pill(say("Clear all"), () => {
                this.bell._clear_all();
                this.closeHistory();
            }));
        column.add_child(head);
        if (all.length) {
            let fill = wide => {
                list.destroy_all_children();
                list.width = wide;
                for (let notification of all)
                    list.add_child(this.card({notification: notification, open: this.opened.has(notification)}, wide));
                return list.get_preferred_height(wide)[1];
            };
            column.add_child(list);
            let tall = fill(width), most = this.shell.area.height * 0.66;
            if (tall > most) {          // only then a scroll bar, and room made for it
                column.remove_child(list);
                let scroll = new St.ScrollView({width: width, height: most});
                scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
                column.add_child(scroll);
                scroll.add_actor(list);
                fill(width - 22 * s);
                this.scroll = scroll;
                let back = this.scrolled;
                GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                    if (this.scroll === scroll)
                        scroll.get_vscroll_bar().get_adjustment().set_value(back);
                    return GLib.SOURCE_REMOVE;
                });
            }
        }
        let settings = pill(say("Notification settings"), () => {
            this.closeHistory();
            Util.spawnCommandLine("cinnamon-settings notifications");
        });
        column.add_child(new St.Bin({x_align: St.Align.START, child: settings}));
        let [, height] = column.get_preferred_height(width);
        return height;
    }

    card(card, width) {
        pickLanguage();
        let c = this.shell.colors, s = this.shell.scale, n = card.notification;
        let body = "";
        try {
            body = n._bodyUrlHighlighter ? n._bodyUrlHighlighter.actor.clutter_text.get_text() : "";
        } catch (e) {
        }
        let title = String(n.title || "").replace(/<[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
        let when = Math.floor((Date.now() - n._timestamp.getTime()) / 60000);
        let ago = when < 1 ? say("now") : when < 60 ? say("{} min", when) : when < 1440 ? say("{} h", Math.floor(when / 60)) :
                  say("{} d", Math.floor(when / 1440));
        let from = `${n.source.title || ""}  •  ${ago}`;

        let row = new St.BoxLayout({style: "padding: 10px; spacing: 10px;", width: width});
        let badge = new St.Bin({width: 38 * s, height: 38 * s, y_align: St.Align.START,
                                style: `background-color: ${c.soft}; border-radius: ${19 * s}px;`});
        let picture = null;
        let image = n._imageBin && n._imageBin.child;
        if (image instanceof St.Icon && image.gicon)
            picture = new St.Icon({gicon: image.gicon, icon_size: 24});
        else {
            try {
                picture = n.source.createNotificationIcon();
                if (picture instanceof St.Icon)
                    picture.icon_size = 22;
            } catch (e) {
            }
        }
        badge.set_child(picture || icon("dialog-information-symbolic", 20, c.text));
        row.add_child(new St.Bin({y_align: St.Align.START, child: badge}));

        let words = new St.BoxLayout({vertical: true, x_expand: true, style: "spacing: 2px;"});
        let inner = width - (10 + 38 + 10 + 10 + 28 + 10 + (this.history ? 28 : 0)) * s;
        let line = (string, color, points, bold, wrap) => {
            let label = text(string, color, points, bold);
            label.width = inner;
            if (wrap) {
                label.clutter_text.line_wrap = true;
                label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
                label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            } else {
                label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            }
            words.add_child(label);
        };
        if (card.open) {
            line(from, c.dim, 9);
            line(title, c.text, 10.5, true, true);
            if (body)
                line(body.slice(0, 600), c.dim, 9.5, false, true);
        } else {
            line(`${title}  •  ${ago}`, c.text, 10.5, true);
            line(body.replace(/\s+/g, " ") || n.source.title || "", c.dim, 9.5);
        }
        let actions = n._actionArea ? n._actionArea.get_children() : [];
        if (card.open && actions.length) {
            let buttons = new St.BoxLayout({style: "spacing: 6px; padding-top: 6px;"});
            for (let action of actions.slice(0, 3)) {
                let name = action.label || "";
                buttons.add_child(button(text(name || say("Open"), c.text, 9.5),
                    `padding: 5px 12px; border-radius: 14px; background-color: ${c.soft};`, () => {
                        this.closeHistory();
                        action.emit("clicked", 1);
                    }));
            }
            words.add_child(buttons);
        }
        row.add_child(words);
        row.add_child(new St.Bin({y_align: St.Align.START, child: button(
            icon(card.open ? "pan-up-symbolic" : "pan-down-symbolic", 16, c.text), "padding: 4px;", () => {
                card.open = !card.open;
                if (this.history)
                    card.open ? this.opened.add(n) : this.opened.delete(n);
                else
                    this.wait(card);
                this.later();
            })}));

        if (this.history)
            row.add_child(new St.Bin({y_align: St.Align.START, child: button(icon("window-close-symbolic", 14, c.dim),
                "padding: 5px 2px;", () => n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED))}));
        let holder = backed(row, () => c.raised, () => this.shell.shape(CARD));
        holder.reactive = true;
        holder.connect("button-release-event", (actor, event) => {
            if (event.get_button() === 2)
                n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
            else if (event.get_button() === 1) {
                this.closeHistory();
                n._onClicked();
            }
            return Clutter.EVENT_STOP;
        });
        return holder;
    }
}

function init() {
}

function enable() {
    shell = new Shell();
    shell.enable();
    shell.toasts = new Toasts(shell);
    shell.toasts.enable();
}

function disable() {
    if (shell) {
        if (shell.toasts)
            shell.toasts.disable();
        shell.disable();
    }
    shell = null;
}

// for macmint-island, which shows the same dashboard without the frame: this file is its shell.js
var parts = {Shell, say, icon, text, button, rgb, ink, readText, have, spawn, pickLanguage: () => pickLanguage()};
