// MacMint App Menu: a large launcher (a panel in the middle of the screen, or full screen) that takes the place of the
// Mint menu, for the logo button and the Super key alike. "mint" mode leaves the Mint menu exactly as it is.
// Settings: ~/.config/macmint/launcher.json (MacMint Settings > Menu bar). Pinned and new apps: launcher-state.json.
const Cairo = imports.cairo
const Cinnamon = imports.gi.Cinnamon
const Clutter = imports.gi.Clutter
const CMenu = imports.gi.CMenu
const Gio = imports.gi.Gio
const GLib = imports.gi.GLib
const Meta = imports.gi.Meta
const Pango = imports.gi.Pango
const St = imports.gi.St
const Main = imports.ui.main
const AppletManager = imports.ui.appletManager
const AppFavorites = imports.ui.appFavorites
const FileUtils = imports.misc.fileUtils
const Util = imports.misc.util
const Mainloop = imports.mainloop
const { getCurrentExtension } = imports.ui.extension
const Glass = getCurrentExtension ? getCurrentExtension().imports.glass : require("./glass")       // Cinnamon 6.8, 6.6

const DIR = GLib.get_user_config_dir() + "/macmint"
const DEFAULT = { layout: "default", mode: "grid", width: 60, height: 72, theme: "auto", style: "matte", clear_dark: true, tint: -1, icon: 64, search: 100, ready: false, animation: true, ink: "auto", auto_tint: true }
// style: [tint % on light, on dark, saturation, blur step in pixels] - as the menus (transparent-panels)
// portal: a way through the windows - the wallpaper itself, sharp, and live if it ever moves
const LOOKS = { matte: [100, 100, 1.0, 0], clear: [35, 30, 1.0, 0.6], portal: [22, 24, 1.0, 0], mist: [0, 0, 1.0, 0], frost: [60, 58, 1.0, 0] }      // mist: Liquid Glass, frost: Frosted, both drawn by glass.js
// the rim of Clear: light catching the edge - bright at the top left and bottom right corners, faint between
const RIM = [[0, 0.8], [0.22, 0.24], [0.5, 0.1], [0.78, 0.22], [1, 0.62]]
const NEW_DAYS = 7
const TEXT = {
    en: ["Search apps", "Pinned", "New", "All apps", "No app found", "Open", "Pin", "Unpin", "Settings", "Lock", "Log out", "Power off", "Run with dedicated GPU", "Add to panel", "Add to desktop", "Add to favorites", "Remove from favorites", "Properties", "Uninstall", "Add folder", "Choose a folder to pin", "Home", "Favorites", "Recent files", "Categories", "Often used", "Show all apps", "System", "Disk", "No recent files", "Suspend", "Restart", "Clear the list"],
    vi: ["Tìm ứng dụng", "Đã ghim", "Mới cài", "Tất cả ứng dụng", "Không tìm thấy ứng dụng", "Mở", "Ghim", "Bỏ ghim", "Cài đặt", "Khoá", "Đăng xuất", "Tắt máy", "Chạy bằng GPU rời", "Thêm vào thanh panel", "Thêm ra màn hình nền", "Thêm vào mục yêu thích", "Bỏ khỏi mục yêu thích", "Thuộc tính", "Gỡ cài đặt", "Thêm thư mục", "Chọn thư mục để ghim", "Trang chủ", "Yêu thích", "Mở gần đây", "Danh mục", "Hay dùng", "Xem tất cả ứng dụng", "Hệ thống", "Ổ đĩa", "Chưa mở tệp nào", "Ngủ", "Khởi động lại", "Xóa danh sách"],
    ja: ["アプリを検索", "ピン留め", "新着", "すべてのアプリ", "アプリが見つかりません", "開く", "ピン留め", "ピン留めを外す", "設定", "ロック", "ログアウト", "電源を切る", "専用GPUで実行", "パネルに追加", "デスクトップに追加", "お気に入りに追加", "お気に入りから削除", "プロパティ", "アンインストール", "フォルダーを追加", "ピン留めするフォルダーを選択", "ホーム", "お気に入り", "最近のファイル", "カテゴリ", "よく使う", "すべてのアプリを表示", "システム", "ディスク", "最近のファイルはありません", "サスペンド", "再起動", "一覧を消去"],
    zh: ["搜索应用", "已固定", "新安装", "所有应用", "未找到应用", "打开", "固定", "取消固定", "设置", "锁定", "注销", "关机", "使用独立显卡运行", "添加到面板", "添加到桌面", "添加到收藏", "从收藏中移除", "属性", "卸载", "添加文件夹", "选择要固定的文件夹", "主页", "收藏", "最近文件", "分类", "常用", "显示所有应用", "系统", "磁盘", "没有最近文件", "挂起", "重启", "清除列表"],
    ko: ["앱 검색", "고정됨", "새 앱", "모든 앱", "앱을 찾을 수 없습니다", "열기", "고정", "고정 해제", "설정", "잠금", "로그아웃", "전원 끄기", "전용 GPU로 실행", "패널에 추가", "바탕 화면에 추가", "즐겨찾기에 추가", "즐겨찾기에서 제거", "속성", "제거", "폴더 추가", "고정할 폴더 선택", "홈", "즐겨찾기", "최근 파일", "카테고리", "자주 사용", "모든 앱 보기", "시스템", "디스크", "최근 파일 없음", "절전", "다시 시작", "목록 지우기"],
}

function readJson(path, fallback) {
    try {
        let [ok, bytes] = Gio.File.new_for_path(path).load_contents(null)
        return JSON.parse(imports.byteArray.toString(bytes))
    } catch (e) { return fallback }
}

function writeJson(path, data) {
    try {
        GLib.mkdir_with_parents(DIR, 0o755)
        GLib.file_set_contents(path, JSON.stringify(data))
    } catch (e) { global.logError(e) }
}

function words() {
    let code = "en"
    try { code = imports.byteArray.toString(GLib.file_get_contents(DIR + "/language")[1]).trim() } catch (e) {}
    return TEXT[code] || TEXT.en
}

// the corners of MacMint's windows: radius, and whether they are squircles
function corners() {
    let rc = readJson(GLib.get_user_config_dir() + "/cinnamon/spices/RoundedCorners@klangman/RoundedCorners@klangman.json", null)
    let mm = readJson(DIR + "/config.json", {})
    let value = (key, saved, fallback) => rc && rc[key] ? rc[key].value : saved !== undefined ? saved : fallback
    return { r: value("corner-radius", mm.corner_radius, 20), squircle: !!value("corner-squircle", mm.squircle, true) }
}

// the outline of a rounded box; a squircle corner is the superellipse (n = 3) the windows and the dock use
function outline(w, h, r, squircle, inset) {
    let s = Math.min(squircle ? r * 1.5 : r, (Math.min(w, h) - 2 * inset) / 2), p = squircle ? 2 / 3 : 1, points = []
    let lo = inset, hi = w - inset, bottom = h - inset
    ;[[hi - s, lo + s, 1, -1, true], [hi - s, bottom - s, 1, 1, false], [lo + s, bottom - s, -1, 1, true], [lo + s, lo + s, -1, -1, false]]
        .forEach(([cx, cy, sx, sy, fromTop]) => {
            for (let i = 0; i <= 24; i++) {
                let t = (Math.PI / 2) * (fromTop ? 1 - i / 24 : i / 24)
                points.push([cx + sx * s * Math.pow(Math.abs(Math.cos(t)), p), cy + sy * s * Math.pow(Math.abs(Math.sin(t)), p)])
            }
        })
    return points
}

// CSS for a filled box with those corners. Cinnamon's CSS only has plain arcs, so a squircle is a small picture
// stretched as a nine-part border.
function shaped(fill, r, squircle, rim) {
    if (!squircle && !rim) return `background-color: ${fill}; border-radius: ${r}px;`
    let s = Math.max(2, Math.round(r * 1.5)), size = 2 * s + 8
    let d = outline(size, size, r, squircle, 0.5).map(p => p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" L")
    let v = /rgba?\(([^)]*)\)/.exec(fill), paint = `fill="${fill}"`
    if (v) { let c = v[1].split(","); paint = `fill="rgb(${c[0]},${c[1]},${c[2]})" fill-opacity="${c.length > 3 ? c[3].trim() : 1}"` }
    let defs = ""
    if (rim) {
        let stops = RIM.map(x => `<stop offset="${x[0]}" stop-color="#fff" stop-opacity="${(x[1] * 0.75).toFixed(2)}"/>`).join("")
        defs = `<defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs>`
        paint += ` stroke="url(#r)" stroke-width="1"`
    }
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${defs}<path d="M${d} Z" ${paint}/></svg>`
    let path = DIR + "/launcher-shape-" + GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, svg, -1).slice(0, 12) + ".svg"
    if (!GLib.file_test(path, GLib.FileTest.EXISTS)) GLib.file_set_contents(path, svg)
    return `background-color: transparent; border: 0px solid transparent; border-image: url("${path}") ${s + 2};`
}

// what is behind the menu, blurred: a copy of the windows, blurred across and then down. The second pass also lifts
// the colours and cuts the corners.
function blurShader(dx, dy, finish) {
    return `uniform sampler2D tex;
void main() {
    vec2 uv = cogl_tex_coord_in[0].st;
    vec2 px = vec2(dFdx(uv.x), dFdy(uv.y));
    vec4 sum = vec4(0.0);
    float total = 0.0;
    for (int i = -4; i <= 4; i++) {
        float at = float(i) * 3.5;
        float w = exp(-at * at / 90.0);
        sum += texture2D(tex, uv + vec2(${dx.toFixed(2)}, ${dy.toFixed(2)}) * px * at) * w;
        total += w;
    }
    vec4 c = sum / total;
    ${finish}
    cogl_color_out = c;
}`
}

// Portal shows the wallpaper as it is, so it may be white as snow or black as night behind the names. What is there
// is measured, from a small copy of the picture or of a few frames of the video, and the panel is tinted to suit.
const SEEN = {}                     // file + its time -> small pictures of it

function small(path) {
    try { return imports.gi.GdkPixbuf.Pixbuf.new_from_file_at_scale(path, 160, -1, true) } catch (e) { return null }
}

// three frames of a video, taken once, aside; until they are there the menu is tinted for a middling picture
function framesOf(path, key) {
    if (SEEN[key]) return SEEN[key]
    SEEN[key] = []
    let dir = GLib.get_user_cache_dir() + "/macmint"
    GLib.mkdir_with_parents(dir, 0o700)
    // kept from one login to the next, under a name of the video's own: only the first time has nothing to go by
    let own = dir + "/portal-" + GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, key, -1)
    let names = [1, 8, 20].map(at => [String(at), own + "-" + at + ".png"])
    SEEN[key] = names.map(n => GLib.file_test(n[1], GLib.FileTest.EXISTS) ? small(n[1]) : null).filter(p => p)
    if (SEEN[key].length) return SEEN[key]
    let script = 'f="$1"; shift; while [ $# -gt 0 ]; do rm -f "$2"; nice ffmpeg -nostdin -loglevel error -y -ss "$1" -i "$f" -frames:v 1 -vf scale=160:-1 "$2"; shift 2; done'
    try {
        let p = Gio.Subprocess.new(["sh", "-c", script, "sh", path].concat(...names), Gio.SubprocessFlags.STDERR_SILENCE)
        p.wait_async(null, () => { SEEN[key] = names.map(n => small(n[1])).filter(p => p) })
    } catch (e) { global.logError(e) }
    return SEEN[key]
}

// how light what lies behind a panel covering wide x high of the screen, in the middle of it, is: [its darker parts
// (a fifth are darker still), its brighter parts (a fifth are brighter)], 0 black .. 1 white. null when it cannot be told
function lightBehind(wide, high) {
    let video = readJson(DIR + "/livewall.json", {}).video, path = video
    if (!path) {
        try {
            let back = new Gio.Settings({ schema_id: "org.cinnamon.desktop.background" }), uri = ""
            if (back.list_keys().includes("picture-uri-list")) {      // 6.8 keeps one a monitor, and empties the old key
                let list = back.get_value("picture-uri-list").recursiveUnpack()
                uri = list.length ? list[0]["picture-uri"] || "" : ""
            }
            uri = uri || back.get_string("picture-uri")
            path = uri ? Gio.File.new_for_uri(uri).get_path() : ""
        } catch (e) { return null }
    }
    if (!path) return null
    let info
    try { info = Gio.File.new_for_path(path).query_info("time::modified", 0, null) } catch (e) { return null }
    let key = path + ":" + info.get_attribute_uint64("time::modified")
    let pictures = video ? framesOf(path, key) : SEEN[key] || (SEEN[key] = [small(path)].filter(p => p))
    let sw = global.screen_width, sh = global.screen_height, all = []
    for (let pix of pictures) {
        let iw = pix.get_width(), ih = pix.get_height(), bytes = pix.get_pixels(), n = pix.get_n_channels(), row = pix.get_rowstride()
        let s = Math.max(sw / iw, sh / ih), w = sw / s * wide, h = sh / s * high
        for (let y = Math.floor((ih - h) / 2); y < (ih + h) / 2; y += 2)
            for (let x = Math.floor((iw - w) / 2); x < (iw + w) / 2; x += 2) {
                let i = Math.max(0, Math.min(ih - 1, y)) * row + Math.max(0, Math.min(iw - 1, x)) * n
                all.push((0.2126 * bytes[i] + 0.7152 * bytes[i + 1] + 0.0722 * bytes[i + 2]) / 255)
            }
    }
    if (!all.length) return null
    all.sort((a, b) => a - b)
    return [0.2, 0.8].map(at => Math.round(all[Math.floor(all.length * at)] * 20) / 20)
}

// white or black letters: as chosen, or black only where even the darker parts are light (snow, fog, cream)
function inkFor(choice, light) {
    return choice === "white" || choice === "black" ? choice : light && light[0] > 0.62 ? "black" : "white"
}

// the panel's colours for that much light; veil: how much of it the black sheet over the screen lets through;
// auto: the tint may be raised (never lowered) until the letters read
function readable(c, light, veil, auto) {
    if (light === null) return c
    let raise = need => { if (auto && need > 0) c.alpha = Math.max(c.alpha, Math.min(0.75, need)) }
    let own = 0.2126 * c.base[0] + 0.7152 * c.base[1] + 0.0722 * c.base[2]      // a frame's colour is no grey
    if (own > 0.5) {                                        // black letters: the dark parts are the trouble
        let least = 0.68, dark = light[0]
        if (dark < least) raise((least - dark) / (own - dark))
        c.dim = "rgba(28,28,30,0.82)"
        return c
    }
    let seen = light[1] * veil, most = 0.36                 // white names read well on anything darker than this
    if (seen > most) raise((seen - most) / (seen - own))
    if (seen > 0.3) {                                       // bright: the quieter words are made firmer
        c.dim = "rgba(242,242,244,0.86)"
    } else if (seen < 0.15) {                               // nearly black: boxes and quiet words would sink into it
        c.base = [0.2, 0.2, 0.22]
        c.dim = "rgba(242,242,244,0.74)"
        c.field = "rgba(255,255,255,0.16)"
        c.hover = "rgba(255,255,255,0.19)"
    }
    return c
}

function glassBehind(monitor, box, step, saturation, radius, squircle, withWindows) {
    let effect = (actor, name, source) => {
        let fx = new Clutter.ShaderEffect({ shader_type: Clutter.ShaderType.FRAGMENT_SHADER })
        fx.set_shader_source(source)
        actor.add_effect_with_name(name, fx)
    }
    let mask = ""
    if (radius > 0) {
        let s = squircle ? radius * 1.5 : radius, n = squircle ? 3.0 : 2.0
        mask = `vec2 p = abs((uv - 0.5) / px) - vec2(${(box.width / 2 - s).toFixed(1)}, ${(box.height / 2 - s).toFixed(1)});
    vec2 q = max(p, 0.0) / ${s.toFixed(1)};
    float d = (pow(pow(q.x, ${n.toFixed(1)}) + pow(q.y, ${n.toFixed(1)}), ${(1 / n).toFixed(4)}) - 1.0) * ${s.toFixed(1)};
    c *= clamp(0.5 - d, 0.0, 1.0);`
    }
    let fixed = () => {
        let a = new Clutter.Actor()
        a.set_size(box.width, box.height)
        a.set_clip_to_allocation(true)     // else the effects work on everything the copies cover, far past the panel
        return a
    }
    let inner = fixed(), outer = fixed()
    // the desktop, then each window in stacking order (the layer that holds them has no size, so it cannot be copied whole)
    let copy = (source, x, y) => {
        let clone = new Clutter.Clone({ source: source })
        clone.set_position(x - monitor.x - box.x, y - monitor.y - box.y)
        inner.add_child(clone)
    }
    // Cinnamon 6.8 names them in the plural (one a monitor on Wayland); before it there is one for the whole screen
    let desktops = global.get_background_actors ? global.get_background_actors() : [global.background_actor]
    for (let b of desktops)
        if (b) copy(b, b.x, b.y)
    // Portal shows no windows - except MacMint's video wallpaper, which is one and keeps moving behind the menu
    let video = w => String(w.meta_window && w.meta_window.get_wm_class()).toLowerCase() === "macmintlivewall"
    for (let w of global.get_window_actors())
        if ((withWindows || video(w)) && w.visible && w.width > 1 && w.height > 1) copy(w, w.x, w.y)
    // nothing to blur (Portal, Matte): the two passes would still read every pixel 58 times, and behind a video
    // they would do so for every frame. One read for the rounded corners, or nothing at all
    if (!(step > 0)) {
        if (mask) effect(inner, "mm-corners", `uniform sampler2D tex;
void main() {
    vec2 uv = cogl_tex_coord_in[0].st;
    vec2 px = vec2(dFdx(uv.x), dFdy(uv.y));
    vec4 c = texture2D(tex, uv);
    c.a = 1.0;
    ${mask}
    cogl_color_out = c;
}`)
        return inner
    }
    outer.add_child(inner)
    effect(inner, "mm-across", blurShader(step, 0, ""))
    effect(outer, "mm-down", blurShader(0, step,
        `c.rgb = mix(vec3(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722))), c.rgb, ${saturation.toFixed(2)});
    c.a = 1.0;
    ${mask}`))
    return outer
}

// the same for Liquid Glass
function liquidBehind(monitor, box, c, scale, round, full, mist) {
    let pane = new Glass.Pane("mist")
    let desktops = global.get_background_actors ? global.get_background_actors() : [global.background_actor]
    pane.fill([...desktops, ...global.get_window_actors()].filter(a => a && a.visible && a.width > 1 && a.height > 1))
    pane.place(monitor.x + box.x, monitor.y + box.y)
    pane.shape({ w: box.width, h: box.height, corner: full ? 1 : round.r * scale * (round.squircle ? 1.5 : 1), squircle: round.squircle,
                 unit: scale, wide: Math.max(1, Math.min(2, Math.min(box.width, box.height) / scale / 560)), dark: c.dark, mist: mist })
    if (full) return pane.actor
    // a soft shadow lifts it off the desktop; the glass covers the part of it that falls inside
    let whole = new Clutter.Actor(), deep = Math.min(1.5, Glass.mistOf(mist).shadow / 30), r = Math.round(round.r)
    let cast = new St.Widget({ style: `background-color: rgba(0,0,0,0.01); border-radius: ${r}px; box-shadow: 0px 14px 44px rgba(0,0,0,${(0.42 * deep).toFixed(2)});` })
    cast.set_size(box.width, box.height)
    if (deep > 0) whole.add_child(cast)
    whole.add_child(pane.actor)
    return whole
}

// the colours of FrameDeck's screen frame while it is on, else null
function framePalette() {
    if (global.settings.get_strv("enabled-extensions").indexOf("framedeck@macmint") < 0) return null
    let p = readJson(GLib.get_user_config_dir() + "/framedeck/palette.json", null)
    return p && p.surface && p.gtk_accent ? p : null
}

// for searching: no capitals, no accents
function plain(s) {
    return (s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase()
}

// the top folders of the system's menu, with the apps in each
function categories(apps) {
    let byId = new Map(apps), out = []
    let iter = Cinnamon.AppSystem.get_default().get_tree().get_root_directory().iter(), type
    while ((type = iter.next()) != CMenu.TreeItemType.INVALID) {
        if (type != CMenu.TreeItemType.DIRECTORY) continue
        let top = iter.get_directory()
        if (top.get_is_nodisplay()) continue
        let found = new Set()
        let walk = dir => {
            let it = dir.iter(), t
            while ((t = it.next()) != CMenu.TreeItemType.INVALID) {
                if (t == CMenu.TreeItemType.DIRECTORY) walk(it.get_directory())
                else if (t == CMenu.TreeItemType.ENTRY && byId.has(it.get_entry().get_desktop_file_id())) found.add(it.get_entry().get_desktop_file_id())
            }
        }
        walk(top)
        if (found.size) out.push({ id: "cat:" + top.get_menu_id(), name: top.get_name(), icon: top.get_icon(), apps: apps.filter(a => found.has(a[0])) })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
}

function recentFiles(most) {
    try {
        let marks = new GLib.BookmarkFile()
        marks.load_from_file(GLib.get_user_data_dir() + "/recently-used.xbel")
        let uris = marks.get_uris()
        if (uris.length === 2 && Array.isArray(uris[0])) uris = uris[0]
        let when = u => { try { return marks.get_modified(u) } catch (e) { return 0 } }
        return uris.map(u => [when(u), Gio.File.new_for_uri(u)]).sort((a, b) => b[0] - a[0]).map(x => x[1])
            .filter(f => f.get_path() && f.query_exists(null)).slice(0, most)
    } catch (e) { return [] }
}

// a broom, in the colour of the text
function broom(colour) {
    let v = /rgba?\(([^)]*)\)/.exec(colour), fill = v ? "rgb(" + v[1].split(",").slice(0, 3).join(",") + ")" : colour
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="${fill}">` +
        `<path d="M19.4 2.4a1.5 1.5 0 0 1 2.2 2.1l-6.1 6.4-2.2-2.1z"/><path d="M11.6 8.6l4 3.8c.5.5.5 1.2 0 1.7l-.7.7-6-5.7.7-.7c.5-.5 1.4-.4 2 .2z"/>` +
        `<path d="M8 10.200l6 5.700c-1.600 2.700-3.700 4.900-6.200 6.100-.5.200-1 .1-1.400-.2l-.3-.3 1.700-2.6-2.7 1.6-1.100-1 2.300-2.800-3.2 1.8-.9-.9c-.3-.4-.2-.9.2-1.100 2.500-.9 4.300-2.900 5.600-6.300z"/></svg>`
    let path = DIR + "/launcher-broom-" + GLib.compute_checksum_for_string(GLib.ChecksumType.MD5, svg, -1).slice(0, 8) + ".svg"
    if (!GLib.file_test(path, GLib.FileTest.EXISTS)) GLib.file_set_contents(path, svg)
    return new Gio.FileIcon({ file: Gio.File.new_for_path(path) })
}

function readText(path) {
    try { return imports.byteArray.toString(GLib.file_get_contents(path)[1]) } catch (e) { return "" }
}

function allApps() {
    let system = Cinnamon.AppSystem.get_default(), found = new Map()
    let walk = dir => {
        let iter = dir.iter(), type
        while ((type = iter.next()) != CMenu.TreeItemType.INVALID) {
            if (type == CMenu.TreeItemType.DIRECTORY) {
                let sub = iter.get_directory()
                if (!sub.get_is_nodisplay()) walk(sub)
            } else if (type == CMenu.TreeItemType.ENTRY) {
                let id = iter.get_entry().get_desktop_file_id(), app = system.lookup_app(id)
                if (app && !app.get_nodisplay()) found.set(id, app)
            }
        }
    }
    walk(system.get_tree().get_root_directory())
    return [...found.entries()].sort((a, b) => a[1].get_name().localeCompare(b[1].get_name(), undefined, { sensitivity: "base" }))
}

// as the Mint menu does it: add the panel launchers applet if there is none, then hand it the app
function addToPanel(app) {
    let am = imports.ui.appletManager
    if (!am.get_role_provider_exists(am.Roles.PANEL_LAUNCHER)) {
        let id = global.settings.get_int("next-applet-id")
        global.settings.set_int("next-applet-id", id + 1)
        global.settings.set_strv("enabled-applets", global.settings.get_strv("enabled-applets").concat("panel1:right:0:panel-launchers@cinnamon.org:" + id))
    }
    let tries = 10
    Mainloop.timeout_add(100, () => {
        let launchers = am.get_role_provider(am.Roles.PANEL_LAUNCHER)
        if (launchers) launchers.acceptNewLauncher(app.get_id())
        return !launchers && --tries > 0
    })
}

// a pinned folder is stored as "dir:/path" and shown like an app
function folder(id) {
    if (!id.startsWith("dir:")) return null
    let file = Gio.File.new_for_path(id.slice(4))
    if (file.query_file_type(Gio.FileQueryInfoFlags.NONE, null) !== Gio.FileType.DIRECTORY) return null
    let icon = null
    try { icon = file.query_info("standard::icon", Gio.FileQueryInfoFlags.NONE, null).get_icon() } catch (e) {}
    let name = file.get_path() === GLib.get_home_dir() ? GLib.get_user_name() : file.get_basename()
    return {
        path: file.get_path(), get_name: () => name, get_description: () => file.get_path(), get_id: () => id, get_app_info: () => null,
        create_icon_texture: size => new St.Icon({ gicon: icon || new Gio.ThemedIcon({ name: "folder" }), icon_size: size, icon_type: St.IconType.FULLCOLOR }),
        open_new_window: () => Util.spawn(["xdg-open", file.get_path()]),
    }
}

// ---- pinned and new apps
class State {
    constructor() {
        this.path = DIR + "/launcher-state.json"
        let d = readJson(this.path, {})
        this.pinned = Array.isArray(d.pinned) ? d.pinned : global.settings.get_strv("favorite-apps")
        this.known = d.known || null          // id -> when first seen (0: was there from the start)
        this.uses = d.uses || {}              // id -> times opened from this menu
    }

    save() { writeJson(this.path, { pinned: this.pinned, known: this.known, uses: this.uses }) }

    // apps not seen before are "new" for a week, or until opened from here
    note(ids) {
        let now = Math.floor(Date.now() / 1000), changed = false
        let first = !this.known
        if (first) { this.known = {}; changed = true }
        for (let id of ids) if (!(id in this.known)) { this.known[id] = first ? 0 : now; changed = true }
        if (changed) this.save()
    }

    isNew(id) { return this.known[id] > 0 && Date.now() / 1000 - this.known[id] < NEW_DAYS * 86400 }

    opened(id) {
        if (id.startsWith("dir:")) return
        if (this.known && this.known[id]) this.known[id] = 0
        this.uses[id] = (this.uses[id] || 0) + 1
        this.save()
    }

    pin(id, on) {
        this.pinned = this.pinned.filter(x => x !== id)
        if (on) this.pinned.push(id)
        this.save()
    }
}

// ---- the menu itself
class Launcher {
    constructor() {
        this.overlay = null
        this.cfg = DEFAULT
    }

    toggle() {
        if (this.overlay) this.close()
        else this.open()
    }

    // light or dark, the look (glass, frosted, matte, clear) and how much the panel is tinted
    colours() {
        let theme = this.cfg.theme
        if (theme === "auto") {
            let name = new Gio.Settings({ schema_id: "org.cinnamon.desktop.interface" }).get_string("gtk-theme")
            let scheme = ""
            try { scheme = new Gio.Settings({ schema_id: "org.x.apps.portal" }).get_string("color-scheme") } catch (e) {}
            theme = scheme === "prefer-dark" || /dark|black|matte/i.test(name) ? "dark" : "light"
        }
        let style = LOOKS[this.cfg.style] ? this.cfg.style : "clear"
        let framed = framePalette()                        // the Frame theme: its colours, light or dark
        if (framed) theme = framed.mode === "light" ? "light" : "dark"
        // over a wallpaper of any colour: white names with a shadow, as on the desktop - whatever the theme
        let dark = theme === "dark" || style === "portal", light = null, full = this.cfg.mode === "full"
        if (style === "portal") {       // what is behind decides the letters
            let share = v => full ? 1 : Math.min(96, Math.max(30, v)) / 100
            light = lightBehind(share(this.cfg.width), share(this.cfg.height))
            dark = inkFor(this.cfg.ink, light) === "white"
        }
        let rests = (style === "mist" || style === "frost") && this.rest && !!this.rest.due        // a low battery, high contrast
        if (rests) style = "matte"
        if (style === "mist") {         // the glass takes the side of what is behind it: light glass over a dark picture is only fog
            let share = v => full ? 1 : Math.min(96, Math.max(30, v)) / 100
            light = lightBehind(share(this.cfg.width), share(this.cfg.height))
            if (light && (framed || this.cfg.theme === "auto")) dark = (light[0] + light[1]) / 2 < 0.45
        }
        if (dark && this.cfg.clear_dark && style === "matte" && !framed && !rests) style = "clear"
        let look = LOOKS[style]
        let tint = style !== "matte" && this.cfg.tint >= 0 ? this.cfg.tint : look[dark ? 1 : 0]
        let c = dark
            ? { base: [0.11, 0.11, 0.12], text: "#f2f2f4", dim: "rgba(242,242,244,0.6)", field: "rgba(255,255,255,0.11)", hover: "rgba(255,255,255,0.13)", solid: "#2a2a2d" }
            : { base: [0.96, 0.96, 0.97], text: "#1c1c1e", dim: "rgba(28,28,30,0.6)", field: "rgba(0,0,0,0.07)", hover: "rgba(0,0,0,0.08)", solid: "#ffffff" }
        c.accent = "#0a84ff"
        c.line = dark ? [1, 1, 1, 0.14] : [0, 0, 0, 0.12]     // the hairline of Matte
        if (framed) {       // part of the shell: Matte is the frame itself, Clear is glass of its colour
            let rgb = hex => [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255)
            c.accent = framed.gtk_accent
            if (!["portal", "mist", "frost"].includes(style))     // these show the wallpaper, and pick their letters from that
                Object.assign(c, { base: rgb(framed.surface), text: framed.text, dim: framed.dim, solid: framed.raised,
                                   line: [...rgb(framed.soft), 1] })
            if (style === "matte")
                return Object.assign(c, { style: style, alpha: 1, saturation: look[2], step: look[3] })
        }
        Object.assign(c, { style: style, alpha: Math.min(100, Math.max(15, tint)) / 100, saturation: look[2], step: look[3] })
        if (style === "frost") Object.assign(c, { style: "mist", frost: Math.max(15, tint) })       // the same pane, drawn another way
        if (style === "mist" || style === "frost") return Object.assign(c, { alpha: 0, dark: dark, dim: dark ? "rgba(242,242,244,0.78)" : "rgba(28,28,30,0.78)" })
        // Clear of a dark frame over a bright wallpaper (or the other way) needs the same care as Portal
        if (framed && style === "clear") light = lightBehind(1, 1)
        else if (style !== "portal") return c
        let veil = !dark || full || readJson(DIR + "/livewall.json", {}).video ? 1 : 0.75
        return readable(c, light, veil, this.cfg.auto_tint !== false)
    }

    paint(area, c, radius, squircle) {
        if (c.style === "mist") return      // the glass draws its own edge
        let cr = area.get_context(), [w, h] = area.get_surface_size()
        let path = inset => {
            outline(w, h, radius, squircle, inset).forEach((p, i) => i ? cr.lineTo(p[0], p[1]) : cr.moveTo(p[0], p[1]))
            cr.closePath()
        }
        if (radius) path(0.5)
        else cr.rectangle(0, 0, w, h)
        cr.setSourceRGBA(c.base[0], c.base[1], c.base[2], c.alpha)
        cr.fill()
        if (radius && c.style !== "matte") {
            let light = strength => {
                let g = new Cairo.LinearGradient(0, 0, w, h)
                for (let [at, a] of RIM) g.addColorStopRGBA(at, 1, 1, 1, a * strength)
                cr.setSource(g)
            }
            // a soft glow just inside the edge, then the edge itself
            cr.save()
            path(0.5)
            cr.clip()
            for (let [width, strength] of [[16, 0.05], [9, 0.08], [4, 0.16]]) {
                path(0.5)
                light(strength)
                cr.setLineWidth(width)
                cr.stroke()
            }
            cr.restore()
            if (c.base[0] > 0.5) {      // on a light panel a white edge alone disappears
                path(0.5)
                cr.setSourceRGBA(0, 0, 0, 0.14)
                cr.setLineWidth(1)
                cr.stroke()
            }
            path(c.base[0] > 0.5 ? 1.5 : 0.75)
            light(1)
            cr.setLineWidth(1.3)
            cr.stroke()
        } else if (radius) {
            path(0.5)
            cr.setSourceRGBA(c.line[0], c.line[1], c.line[2], c.line[3])
            cr.setLineWidth(1)
            cr.stroke()
        }
        cr.$dispose()
    }

    // What a kept menu was built from: when any of it differs, it is built anew
    signature(monitor) {
        let state = new State()
        // only what shows: the "often used" row of Detailed, once there is enough to show one
        let often = this.cfg.layout === "detailed" ? Object.keys(state.uses).sort((a, b) => state.uses[b] - state.uses[a]).slice(0, (this.columns || 0) * 2) : []
        if (often.length < 3) often = []
        return JSON.stringify([this.cfg, this.colours(), corners(), monitor.x, monitor.y, monitor.width, monitor.height, global.ui_scale,
            state.pinned, often, (this.apps || []).filter(a => state.isNew(a[0])).map(a => a[0]),
            !!readJson(DIR + "/livewall.json", {}).video, GLib.DateTime.new_now_local().format("%F")])
    }

    open() {
        let monitor = Main.layoutManager.monitors[global.display.get_current_monitor()] || Main.layoutManager.primaryMonitor
        if (this.kept) {
            if (this.cfg.ready && this.kept.signature === this.signature(monitor)) return this.reopen()
            this.forget()
        }
        let full = this.cfg.mode === "full", scale = global.ui_scale || 1
        let c = this.colours(), t = words()
        // Over a playing video the letters get no shadow: working out a shadow for every label held the desktop for
        // half a second at each opening
        c.shadow = readJson(DIR + "/livewall.json", {}).video || c.style === "matte" || ((c.style === "clear" || c.style === "mist") && c.base[0] > 0.5) ? "" : c.base[0] < 0.5 ? " text-shadow: 0 1px 3px rgba(0,0,0,0.85);" : " text-shadow: 0 1px 3px rgba(255,255,255,0.9);"
        let pct = v => Math.min(96, Math.max(30, v)) / 100
        let box = full ? { x: 0, y: 0, width: monitor.width, height: monitor.height }
            : { width: Math.round(monitor.width * pct(this.cfg.width)), height: Math.round(monitor.height * pct(this.cfg.height)) }
        let detailed = this.cfg.layout === "detailed"
        if (detailed && !full) {
            box.width = Math.max(box.width, Math.min(Math.round(monitor.width * 0.96), 1240 * scale))
            box.height = Math.max(box.height, Math.min(Math.round(monitor.height * 0.9), 760 * scale))
        }
        if (!full) { box.x = Math.round((monitor.width - box.width) / 2); box.y = Math.round((monitor.height - box.height) / 2) }
        this.c = c; this.t = t
        let round = corners()
        this.round = round
        let radius = full ? 0 : round.r * scale

        let overlay = new St.Widget({ reactive: true, style: full || readJson(DIR + "/livewall.json", {}).video || (c.style === "portal" && c.base[0] > 0.5) ? "" : `background-color: rgba(0,0,0,${c.style === "mist" ? 0.12 : 0.25});` })
        overlay.set_position(monitor.x, monitor.y)
        overlay.set_size(monitor.width, monitor.height)
        let panel = new St.Widget({ reactive: true, layout_manager: new Clutter.BinLayout() })
        panel.set_position(box.x, box.y)
        panel.set_size(box.width, box.height)
        // the see-through background shows the windows as they are now: made again at every showing
        this.makeGlass = c.style === "matte" ? null : c.style === "mist" ? () => liquidBehind(monitor, box, c, scale, round, full, c.frost ? { frost: c.frost } : this.cfg.mist)
            : () => glassBehind(monitor, box, c.step * scale, c.saturation, radius, round.squircle, c.style !== "portal")
        this.glass = null
        let back = new St.DrawingArea()
        back.set_size(box.width, box.height)
        back.connect("repaint", area => { try { this.paint(area, c, radius, round.squircle) } catch (e) { global.logError(e) } })
        panel.add_child(back)

        let column = new St.BoxLayout({ vertical: true, style: full ? "padding: 56px 0 24px 0;" : "padding: 22px 22px 14px 22px;" })
        column.set_size(box.width, box.height)
        panel.add_child(column)

        let big = Math.min(200, Math.max(70, this.cfg.search)) / 100
        let entry = new St.Entry({ hint_text: t[0], can_focus: true,
            style: `width: ${Math.round(380 * big)}px; padding: ${Math.round(9 * big)}px ${Math.round(14 * big)}px; box-shadow: none; background-image: none; background-gradient-direction: none; font-size: ${(1.1 * big).toFixed(2)}em; color: ${c.text}; caret-color: ${c.text}; ${this.shape(c.field, Math.round(10 * big))}` })
        entry.set_primary_icon(new St.Icon({ icon_name: "xsi-edit-find-symbolic", icon_size: Math.round(16 * big), style: `color: ${c.dim}; padding-right: 6px;` }))
        let top = new St.Bin({ x_align: St.Align.MIDDLE, child: entry, style: "padding-bottom: 14px;" })
        if (!detailed) column.add(top, { x_fill: true })

        let parts
        if (detailed) parts = this.buildDetailed(column, box, monitor, full, scale, entry, top)
        else {
            let inner = box.width - (full ? Math.round(monitor.width * 0.16) : 44 * scale)
            this.cellWidth = Math.round((this.cfg.icon + 52) * scale)
            this.columns = Math.max(3, Math.floor(inner / this.cellWidth))
            let list = new St.BoxLayout({ vertical: true })
            let holder = new St.BoxLayout({ x_align: Clutter.ActorAlign.CENTER })
            holder.add(list, { expand: true, x_fill: false, x_align: St.Align.MIDDLE })
            let scroll = new St.ScrollView({ hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC })
            scroll.set_clip_to_allocation(true)       // what is scrolled out of sight takes no clicks either
            scroll.add_actor(holder)
            column.add(scroll, { expand: true, x_fill: true, y_fill: true })
            column.add(this.bottom(), { x_fill: true })
            parts = [list, scroll]
        }
        let [list, scroll] = parts

        overlay.add_child(panel)
        this.panelHeight = box.height
        // The right-click menu goes into a layer of its own. Put beside the panel, it made the desktop work out the
        // look of every app cell again (the panel stops being the last child), a jerk each time it came or went
        this.layer = new St.Widget()
        this.layer.set_size(monitor.width, monitor.height)
        overlay.add_child(this.layer)
        Main.uiGroup.add_child(overlay)
        this.overlay = overlay; this.panelActor = panel; this.entry = entry; this.list = list; this.scroll = scroll
        this.popup = null; this.superDown = false

        this.apps = allApps()
        this.view = "home"
        this.state = new State()
        this.state.note(this.apps.map(a => a[0]))
        if (detailed) this.fillSidebar()
        this.fill("")

        entry.clutter_text.connect("text-changed", () => this.fill(entry.get_text()))
        overlay.connect("captured-event", (a, e) => this.captured(e))
        this.builtSignature = this.signature(monitor)      // of what was built, not of how things are at closing
        this.stale = false
        this.present()
    }

    // a kept menu again: only what goes by the minute is brought up to date
    reopen() {
        let kept = this.kept
        this.kept = null
        this.overlay = kept.overlay
        this.superDown = false
        if (this.sideRecent) this.fillRecent(this.sideRecent, 5)
        if (this.startMeter) this.startMeter()
        this.overlay.show()
        Main.uiGroup.set_child_above_sibling(this.overlay, null)
        this.present()
        this.unfoldRows()
    }

    // Showing every cell at once holds the desktop longer than building the first screenful does: the rows
    // below it are hidden while the menu is away, and come back one by one after it is on screen
    foldRows() {
        let shown = 0
        this.folded = []
        for (let row of this.list.get_children()) {
            if (shown >= this.firstCells()) { row.hide(); this.folded.push(row) }
            else shown += this.cells.filter(x => x.button.get_parent() === row).length
        }
    }

    unfoldRows() {
        for (let row of this.folded || []) this.later.push(() => row.show())
        this.folded = []
        if (this.later.length && !this.laterTimer) this.laterTimer = Mainloop.timeout_add(220, () => this.buildLater())
    }

    // on screen, with the keyboard
    present() {
        let overlay = this.overlay, panel = this.panelActor
        if (this.makeGlass && !this.glass) {
            try { this.glass = this.makeGlass(); panel.insert_child_at_index(this.glass, 0) }
            catch (e) { global.logError(e) }
        }
        if (!Main.pushModal(overlay)) { this.destroyActors(); return }
        this.modal = true
        this.entry.clutter_text.grab_key_focus()

        // a window that opens (a screenshot tool's too, which already has its picture of the menu) must be usable
        this.windowId = global.display.connect("window-created", (display, window) => {
            let T = Meta.WindowType
            if (![T.TOOLTIP, T.NOTIFICATION, T.DND, T.POPUP_MENU, T.DROPDOWN_MENU, T.COMBO].includes(window.get_window_type()))
                this.close()
        })

        if (!this.cfg.animation) return
        overlay.opacity = 0
        panel.set_pivot_point(0.5, 0.5)
        let liquid = this.c.style === "mist" && !this.c.frost        // it swells a touch past its size and settles, as a drop does
        panel.set_scale(liquid ? 0.93 : 0.97, liquid ? 0.93 : 0.97)
        overlay.ease({ opacity: 255, duration: 130, mode: Clutter.AnimationMode.EASE_OUT_QUAD })
        panel.ease({ scale_x: 1, scale_y: 1, duration: liquid ? 280 : 160,
                     mode: liquid ? Clutter.AnimationMode.EASE_OUT_BACK : Clutter.AnimationMode.EASE_OUT_QUAD })
    }

    // an inner box: the windows' corner shape, never rounder than `most`
    shape(fill, most) {
        return shaped(fill, Math.min(this.round.r, most), this.round.squircle, this.c.style !== "matte")
    }

    // a rounded button with an icon (and words), lit when the pointer is on it
    flat(iconName, text, action, opts) {
        let c = this.c, o = opts || {}
        let style = on => `padding: ${o.padding || "8px 12px"}; ${on || (o.lit && o.lit()) ? this.shape(c.hover, 8) : "background-color: transparent;"}`
        let b = new St.Button({ reactive: true, can_focus: true, x_align: text ? St.Align.START : St.Align.MIDDLE, accessible_name: o.name || text || "" })
        let line = new St.BoxLayout({ style: "spacing: 10px;" })
        let icon = typeof iconName === "string" ? new St.Icon({ icon_name: iconName, icon_type: St.IconType.SYMBOLIC, icon_size: o.size || 16, style: `color: ${c.text};` })
            : new St.Icon({ gicon: iconName, icon_size: o.size || 16 })
        line.add(icon, { y_fill: false, y_align: St.Align.MIDDLE })
        if (text) line.add(new St.Label({ text: text, style: `color: ${c.text};${o.font ? ` font-size: ${o.font};` : ""}${c.shadow}` }), { y_fill: false, y_align: St.Align.MIDDLE })
        b.set_child(line)
        b.restyle = () => b.set_style(style(b.hover))
        b.connect("notify::hover", b.restyle)
        b.connect("clicked", action)
        b.restyle()
        return b
    }

    card(padding) {
        return new St.BoxLayout({ vertical: true, style: `padding: ${padding || "10px"}; ${this.shape(this.c.field, 20)}` })
    }

    session(action) { this.close(); Util.spawnCommandLine(action) }

    buildDetailed(column, box, monitor, full, scale, entry, top) {
        let c = this.c, t = this.t
        column.set_style(full ? "padding: 40px 48px 28px 48px; spacing: 14px;" : "padding: 18px; spacing: 14px;")

        // search in the middle, who and power on the right
        let header = new St.BoxLayout({ style: "spacing: 14px;" })
        let left = new St.Widget({ style: "width: 290px;" })      // as wide as the name card, so the search is in the middle
        header.add(left)
        top.set_style(null)
        header.add(top, { expand: true })
        let who = new St.BoxLayout({ style: `width: 270px; padding: 8px 10px; spacing: 8px; ${this.shape(c.field, 11)}` })
        let name = GLib.get_real_name() === "Unknown" ? GLib.get_user_name() : GLib.get_real_name()
        let face = [GLib.get_home_dir() + "/.face", "/var/lib/AccountsService/icons/" + GLib.get_user_name()].find(p => GLib.file_test(p, GLib.FileTest.IS_REGULAR))
        who.add(new St.Icon(face ? { gicon: new Gio.FileIcon({ file: Gio.File.new_for_path(face) }), icon_size: 32 }
            : { icon_name: "avatar-default-symbolic", icon_type: St.IconType.SYMBOLIC, icon_size: 28, style: `color: ${c.text};` }), { y_fill: false, y_align: St.Align.MIDDLE })
        who.add(new St.Label({ text: name, style: `color: ${c.text}; font-weight: bold;${c.shadow}` }), { expand: true, y_fill: false, y_align: St.Align.MIDDLE })
        who.add(this.flat("preferences-system-symbolic", null, () => this.session("cinnamon-settings"), { padding: "8px", name: t[8] }), { y_fill: false, y_align: St.Align.MIDDLE })
        who.add(this.flat("system-shutdown-symbolic", null, () => this.session("cinnamon-session-quit --power-off"), { padding: "8px", name: t[11] }), { y_fill: false, y_align: St.Align.MIDDLE })
        header.add(who, { y_fill: false, y_align: St.Align.MIDDLE })
        column.add(header, { x_fill: true })

        let body = new St.BoxLayout({ style: "spacing: 14px;" })
        column.add(body, { expand: true, x_fill: true, y_fill: true })

        // left: where to look, categories, the session
        let side = new St.BoxLayout({ vertical: true, style: "width: 270px; spacing: 12px;" })
        this.nav = this.card("8px")
        side.add(this.nav)
        this.cats = new St.BoxLayout({ vertical: true })
        let catScroll = new St.ScrollView({ hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC })
        catScroll.set_clip_to_allocation(true)
        catScroll.add_actor(this.cats)
        let catCard = this.card("8px")
        catCard.add(catScroll, { expand: true, x_fill: true, y_fill: true })
        side.add(catCard, { expand: true })
        let session = new St.BoxLayout({ style: `padding: 6px; ${this.shape(c.field, 10)}` })
        for (let [icon, tip, command] of [["system-lock-screen-symbolic", t[9], "cinnamon-screensaver-command --lock"],
                ["system-log-out-symbolic", t[10], "cinnamon-session-quit --logout"], ["weather-clear-night-symbolic", t[30], "systemctl suspend"],
                ["view-refresh-symbolic", t[31], "cinnamon-session-quit --reboot"], ["system-shutdown-symbolic", t[11], "cinnamon-session-quit --power-off"]])
            session.add(this.flat(icon, null, () => this.session(command), { padding: "10px", size: 20, name: tip }), { expand: true, x_fill: false })
        side.add(session)
        body.add(side)

        // middle: the apps
        let widgets = 290
        let room = box.width - (full ? 96 : 36) * scale - (270 + 14) * scale
        this.cellWidth = Math.round((this.cfg.icon + 62) * scale)
        let show = room - (widgets + 14) * scale >= 3 * this.cellWidth
        if (show) room -= (widgets + 14) * scale
        this.columns = Math.max(3, Math.floor((room - 12 * scale) / this.cellWidth))
        let list = new St.BoxLayout({ vertical: true })
        let holder = new St.BoxLayout()
        holder.add(list, { expand: true, x_fill: false, x_align: St.Align.MIDDLE })
        let scroll = new St.ScrollView({ hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC })
        scroll.set_clip_to_allocation(true)
        scroll.add_actor(holder)
        body.add(scroll, { expand: true, x_fill: true, y_fill: true })

        // right: the computer, the date, recent files
        if (show) {
            let right = new St.BoxLayout({ vertical: true, style: "spacing: 12px;" })
            right.add(this.systemCard())
            right.add(this.dateCard())
            this.sideRecent = this.recentCard(5)
            right.add(this.sideRecent)
            let rightScroll = new St.ScrollView({ style: `width: ${widgets}px;`, hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC })
            rightScroll.set_clip_to_allocation(true)
            rightScroll.overlay_scrollbars = true       // no strip kept free for the bar: the cards end where the name card does
            rightScroll.add_actor(right)
            body.add(rightScroll, { y_fill: true })
        }
        return [list, scroll]
    }

    fillSidebar() {
        let t = this.t
        this.categoryList = categories(this.apps)
        this.navButtons = []
        let add = (parent, view, icon, text) => {
            let b = this.flat(icon, text, () => this.setView(view), { lit: () => this.view === view, size: 22, font: "1.2em", padding: "9px 12px" })
            this.navButtons.push(b)
            parent.add(b, { x_fill: true })
        }
        add(this.nav, "home", "go-home-symbolic", t[21])
        add(this.nav, "all", "view-grid-symbolic", t[3])
        add(this.nav, "favorites", "starred-symbolic", t[22])
        add(this.nav, "recent", "document-open-recent-symbolic", t[23])
        this.cats.add(new St.Label({ text: t[24], style: `color: ${this.c.dim}; padding: 4px 12px 6px 12px; font-size: 1.05em; font-weight: bold;${this.c.shadow}` }))
        for (let cat of this.categoryList) add(this.cats, cat.id, cat.icon || "folder-symbolic", cat.name)
    }

    setView(view) {
        this.view = view
        for (let b of this.navButtons) b.restyle()
        if (this.entry.get_text()) this.entry.set_text("")     // which lists the new view
        else this.fill("")
        this.entry.clutter_text.grab_key_focus()
    }

    fillView() {
        let t = this.t, byId = new Map(this.apps)
        let pick = ids => ids.map(id => [id, byId.get(id) || folder(id)]).filter(x => x[1])
        if (this.view === "home") {
            this.section(t[1], pick(this.state.pinned), this.addFolderButton())
            let fresh = this.apps.filter(a => this.state.isNew(a[0]))
            if (fresh.length) this.section(t[2], fresh)
            let often = pick(Object.keys(this.state.uses).sort((a, b) => this.state.uses[b] - this.state.uses[a])).slice(0, this.columns * 2)
            if (often.length >= 3) {
                this.section(t[25], often)
                let more = this.flat("view-grid-symbolic", t[26], () => this.setView("all"))
                this.add(() => this.list.add(more, { x_fill: false, x_align: St.Align.END }))
            } else this.section(t[3], this.apps)      // nothing to go by yet
        } else if (this.view === "all") this.section(t[3], this.apps)
        else if (this.view === "favorites") {
            let favorites = global.settings.get_strv("favorite-apps")
            this.section(t[22], pick(favorites))
        } else if (this.view === "recent") {
            let card = this.recentCard(14)
            card.set_width(this.columns * this.cellWidth)
            this.list.add(card)
        }
        else {
            let cat = this.categoryList.find(x => x.id === this.view)
            if (cat) this.section(cat.name, cat.apps)
        }
    }

    recentCard(most) {
        let card = this.card("10px")
        this.fillRecent(card, most)
        return card
    }

    fillRecent(card, most) {
        let c = this.c
        card.destroy_all_children()
        let files = recentFiles(most)
        let head = new St.BoxLayout({ style: "padding: 0 0 4px 8px;" })
        head.add(new St.Label({ text: this.t[23], style: `color: ${c.text}; font-weight: bold; font-size: 1.05em;${c.shadow}` }), { expand: true, y_fill: false, y_align: St.Align.MIDDLE })
        if (files.length) head.add(this.flat(broom(c.text), null, () => this.clearRecent(), { padding: "5px", size: 18, name: this.t[32] }), { y_fill: false })
        card.add(head, { x_fill: true })
        if (!files.length) card.add(new St.Label({ text: this.t[29], style: `color: ${c.dim}; padding: 4px 8px;${c.shadow}` }))
        for (let file of files) {
            let icon = null
            try { icon = file.query_info("standard::symbolic-icon", Gio.FileQueryInfoFlags.NONE, null).get_symbolic_icon() } catch (e) {}
            let title = file.get_basename()
            if (title.length > (most > 5 ? 60 : 28)) title = title.slice(0, most > 5 ? 58 : 26) + "…"
            card.add(this.flat(icon || new Gio.ThemedIcon({ name: "text-x-generic-symbolic" }), title,
                () => { this.close(); Util.spawn(["xdg-open", file.get_path()]) }, { padding: "6px 8px", size: 16, font: "1.05em", name: file.get_basename() }), { x_fill: true })
        }
    }

    // only the list is emptied (the system's own, as Files and the file choosers show it); no file is touched
    clearRecent() {
        try { new GLib.BookmarkFile().to_file(GLib.get_user_data_dir() + "/recently-used.xbel") }
        catch (e) { global.logError(e) }
        if (this.sideRecent) this.fillRecent(this.sideRecent, 5)
        if (this.view === "recent") this.fill("")
        this.entry.clutter_text.grab_key_focus()
    }

    dateCard() {
        let c = this.c, card = this.card("12px 14px"), now = GLib.DateTime.new_now_local()
        card.add(new St.Label({ text: now.format("%A, %-d %B"), style: `color: ${c.text}; font-weight: bold; font-size: 1.15em; padding-bottom: 8px;${c.shadow}` }))
        let first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 12, 0, 0)
        let lead = first.get_day_of_week() - 1       // weeks start on Monday
        let days = first.add_months(1).add_days(-1).get_day_of_month()
        let cell = (text, style) => new St.Label({ text: text, style: `width: 34px; padding: 3px 0; text-align: center; font-size: 0.9em; ${style}` })
        let head = new St.BoxLayout()
        for (let i = 0; i < 7; i++) head.add(cell(GLib.DateTime.new_local(2024, 1, 1 + i, 12, 0, 0).format("%a").slice(0, 3), `color: ${c.dim};`))
        card.add(head)
        for (let week = 0; week * 7 < lead + days; week++) {
            let row = new St.BoxLayout()
            for (let i = 0; i < 7; i++) {
                let day = week * 7 + i - lead + 1
                let today = day === now.get_day_of_month()
                row.add(cell(day >= 1 && day <= days ? String(day) : "",
                    today ? `color: #ffffff; font-weight: bold; background-color: ${c.accent}; border-radius: 99px;` : `color: ${c.text};`))
            }
            card.add(row)
        }
        return card
    }

    // processor, memory and disk as three rings, kept current while the menu is open
    systemCard() {
        let c = this.c, card = this.card("10px 8px")
        let row = new St.BoxLayout()
        card.add(row)
        let cpu = () => {
            let f = readText("/proc/stat").split("\n")[0].trim().split(/\s+/).slice(1, 9).map(Number)
            return [f.reduce((a, b) => a + b, 0), f[3] + f[4]]
        }
        let ram = () => {
            let text = readText("/proc/meminfo"), get = k => { let m = new RegExp(k + ":\\s+(\\d+)").exec(text); return m ? Number(m[1]) : 0 }
            return get("MemTotal") ? 1 - get("MemAvailable") / get("MemTotal") : 0
        }
        let disk = () => {
            try {
                let i = Gio.File.new_for_path("/").query_filesystem_info("filesystem::size,filesystem::free", null)
                let size = i.get_attribute_uint64("filesystem::size")
                return size ? 1 - i.get_attribute_uint64("filesystem::free") / size : 0
            } catch (e) { return 0 }
        }
        let rings = [["CPU", [0.04, 0.75, 0.85]], ["RAM", [0.62, 0.5, 1]], [this.t[28], [1, 0.72, 0.1]]].map(([title, colour]) => {
            let box = new St.BoxLayout({ vertical: true, style: "spacing: 4px;" })
            let stack = new St.Widget({ layout_manager: new Clutter.BinLayout() })
            let area = new St.DrawingArea({ style: "width: 66px; height: 66px;" })
            let ring = { value: 0, area: area, label: new St.Label({ text: "", style: `color: ${c.text}; font-weight: bold;${c.shadow}`,
                x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER }) }
            area.connect("repaint", () => {
                let cr = area.get_context(), [w, h] = area.get_surface_size(), line = w * 0.09, r = w / 2 - line
                cr.setLineWidth(line); cr.setLineCap(Cairo.LineCap.ROUND)
                cr.arc(w / 2, h / 2, r, 0, 2 * Math.PI); cr.setSourceRGBA(0.5, 0.5, 0.55, 0.3); cr.stroke()
                if (ring.value > 0.005) {
                    cr.arc(w / 2, h / 2, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.min(1, ring.value))
                    cr.setSourceRGBA(colour[0], colour[1], colour[2], 1); cr.stroke()
                }
                cr.$dispose()
            })
            stack.add_child(area); stack.add_child(ring.label)
            box.add(stack, { x_fill: false, x_align: St.Align.MIDDLE })
            box.add(new St.Label({ text: title, style: `color: ${c.dim}; font-size: 0.85em;` }), { x_fill: false, x_align: St.Align.MIDDLE })
            row.add(box, { expand: true })
            return ring
        })
        let set = (ring, value) => { ring.value = value; ring.label.set_text(Math.round(value * 100) + "%"); ring.area.queue_repaint() }
        let last = cpu()
        set(rings[1], ram()); set(rings[2], disk())
        let tick = () => {
            let now = cpu(), total = now[0] - last[0]
            if (total > 0) set(rings[0], 1 - (now[1] - last[1]) / total)
            set(rings[1], ram())
            last = now
        }
        this.startMeter = () => {
            if (this.meter) Mainloop.source_remove(this.meter)
            let quick = true
            last = cpu()
            this.meter = Mainloop.timeout_add(400, () => {
                tick()
                if (!quick) return true
                quick = false
                this.meter = Mainloop.timeout_add(1500, () => { tick(); return true })
                return false
            })
        }
        this.startMeter()
        let button = new St.Button({ reactive: true, child: card, x_fill: true, accessible_name: this.t[27] })
        button.connect("clicked", () => this.session(GLib.find_program_in_path("syspulse") ? "syspulse" : "gnome-system-monitor"))
        return button
    }

    bottom() {
        let c = this.c, t = this.t
        let bar = new St.BoxLayout({ style: "padding: 10px 12px 0 12px; spacing: 8px;" })
        bar.add(new St.Label({ text: GLib.get_real_name() === "Unknown" ? GLib.get_user_name() : GLib.get_real_name(),
            style: `color: ${c.text}; font-weight: bold;${c.shadow}`, y_align: Clutter.ActorAlign.CENTER }), { expand: true, y_fill: false })
        let button = (icon, tip, action) => {
            let b = new St.Button({ reactive: true, can_focus: true, accessible_name: tip })
            let edge = c.style !== "matte" ? " border: 1px solid rgba(255,255,255,0.24);" : ""
            let base = `padding: 8px; border-radius: 99px; background-color: ${c.field};${edge}`
            b.set_style(base)
            b.set_child(new St.Icon({ icon_name: icon, icon_size: 18, style: `color: ${c.text};` }))
            b.connect("notify::hover", () => b.set_style(b.hover ? `padding: 8px; border-radius: 99px; background-color: ${c.hover};${edge}` : base))
            b.connect("clicked", () => { this.close(); action() })
            bar.add(b)
        }
        button("preferences-system-symbolic", t[8], () => Util.spawnCommandLine("cinnamon-settings"))
        button("system-lock-screen-symbolic", t[9], () => Util.spawnCommandLine("cinnamon-screensaver-command --lock"))
        button("system-log-out-symbolic", t[10], () => Util.spawnCommandLine("cinnamon-session-quit --logout"))
        button("system-shutdown-symbolic", t[11], () => Util.spawnCommandLine("cinnamon-session-quit --power-off"))
        return bar
    }

    // ---- what is listed
    fill(query) {
        if (this.popup) { this.popup.destroy(); this.popup = null }
        this.stopLater()
        this.folded = []
        this.list.destroy_all_children()
        this.cells = []
        let q = plain(query.trim())
        if (q) {
            let rank = app => {
                let name = plain(app.get_name())
                if (name.startsWith(q)) return 0
                if (name.split(/\s+/).some(w => w.startsWith(q))) return 1
                if (name.includes(q)) return 2
                let info = app.get_app_info()
                let more = plain([app.get_description(), app.get_id(), ...((info && info.get_keywords && info.get_keywords()) || [])].join(" "))
                return more.includes(q) ? 3 : 9
            }
            let dirs = this.state.pinned.map(id => [id, folder(id)]).filter(x => x[1])
            let hits = dirs.concat(this.apps).map(a => [rank(a[1]), a]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1])
            if (hits.length) this.section(null, hits)
            else this.list.add(new St.Label({ text: this.t[4], style: `color: ${this.c.dim}; padding: 30px;` }))
            this.select(0)
        } else if (this.cfg.layout === "detailed") {
            this.fillView()
            this.selected = -1
        } else {
            let byId = new Map(this.apps)
            let pinned = this.state.pinned.map(id => [id, byId.get(id) || folder(id)]).filter(x => x[1])
            let fresh = this.apps.filter(a => this.state.isNew(a[0]))
            this.section(this.t[1], pinned, this.addFolderButton())
            if (fresh.length) this.section(this.t[2], fresh)
            this.section(this.t[3], this.apps)
            this.selected = -1
        }
        this.scroll.get_vscroll_bar().get_adjustment().set_value(0)
    }

    section(title, apps, extra, tiles) {
        if (title) {
            let head = new St.BoxLayout({ style: "padding: 8px 6px 6px 6px; spacing: 10px;" })
            head.add(new St.Label({ text: title, style: `color: ${this.c.shadow ? this.c.text : this.c.dim}; font-weight: bold;${this.c.shadow}` }), { y_fill: false, y_align: St.Align.MIDDLE })
            if (extra) head.add(extra, { y_fill: false, y_align: St.Align.MIDDLE })
            this.add(() => this.list.add(head))
        }
        for (let i = 0; i < apps.length; i += this.columns) {
            this.add(() => {
                let row = new St.BoxLayout({ style: tiles ? "spacing: 10px; padding-bottom: 10px;" : "" })
                for (let [id, app] of apps.slice(i, i + this.columns)) row.add(this.cell(id, app, tiles))
                this.list.add(row, { x_fill: false, x_align: St.Align.START })
            })
        }
    }

    // Building a hundred cells at once holds the whole desktop still (a video wallpaper stops for a moment).
    // What fits on screen is built at once, the rest a row at a time between frames - in the same order
    add(build) {
        if (!this.later.length && this.cells.length < this.firstCells()) return build()
        this.later.push(build)
        if (!this.laterTimer) this.laterTimer = Mainloop.timeout_add(this.overlay && this.modal ? 30 : 220, () => this.buildLater())
    }

    // how many cells are made (or shown) in one go; the rest follow a row at a time
    firstCells() {
        if (this.cfg.animation) return this.columns * 3
        let cell = (this.cfg.icon + 60) * (global.ui_scale || 1)
        return this.columns * Math.ceil(this.panelHeight / cell)
    }

    buildLater() {
        this.later.shift()()
        if (this.later.length) this.laterTimer = Mainloop.timeout_add(30, () => this.buildLater())
        else {
            this.laterTimer = 0
            if (!this.overlay && this.kept) this.foldRows()      // finished building while put away
        }
        return false
    }

    stopLater() {
        if (this.laterTimer) Mainloop.source_remove(this.laterTimer)
        this.laterTimer = 0
        this.later = []
    }

    addFolderButton() {
        let c = this.c, style = on => `padding: 2px 10px; border-radius: 99px; background-color: ${on ? c.hover : c.field};`
        let b = new St.Button({ reactive: true, can_focus: true, style: style(false), accessible_name: this.t[19] })
        let line = new St.BoxLayout({ style: "spacing: 6px;" })
        line.add(new St.Icon({ icon_name: "xsi-list-add", icon_type: St.IconType.SYMBOLIC, icon_size: 11, style: `color: ${c.dim};` }),
            { y_fill: false, y_align: St.Align.MIDDLE })
        line.add(new St.Label({ text: this.t[19], style: `color: ${c.dim}; font-size: 0.9em;` }))
        b.set_child(line)
        b.connect("notify::hover", () => b.set_style(style(b.hover)))
        b.connect("clicked", () => this.chooseFolder())
        return b
    }

    // the system's folder chooser; the menu comes back with the folder pinned
    chooseFolder() {
        let title = this.t[20]
        this.close()
        Util.spawn_async(["zenity", "--file-selection", "--directory", "--title=" + title, "--filename=" + GLib.get_home_dir() + "/"], out => {
            let path = String(out || "").replace(/\n+$/, "")
            if (!path.startsWith("/") || !GLib.file_test(path, GLib.FileTest.IS_DIR)) return
            new State().pin("dir:" + path, true)
            if (!this.overlay) this.open()
        })
    }

    cellStyle(on, tile) {
        let back = on ? this.shape(this.c.hover, tile ? 18 : 14) : tile ? this.shape(this.c.field, 18) : "background-color: transparent;"
        return `width: ${this.cfg.icon + 40}px; padding: ${tile ? "14px 6px 8px 6px" : "10px 6px"}; ${back}`
    }

    cell(id, app, tile) {
        let b = new St.Button({ reactive: true, style: this.cellStyle(false, tile) })
        b.set_button_mask(St.ButtonMask.ONE | St.ButtonMask.THREE)
        let box = new St.BoxLayout({ vertical: true })
        let icon = new St.Bin({ x_align: St.Align.MIDDLE, child: app.create_icon_texture(this.cfg.icon) })
        box.add(icon)
        let label = new St.Label({ text: app.get_name(), style: `color: ${this.c.text}; font-size: 0.92em; padding-top: 6px; text-align: center;${this.c.shadow}` })
        label.clutter_text.set_line_wrap(true)
        label.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR)
        label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END)
        label.clutter_text.set_line_alignment(Pango.Alignment.CENTER)
        label.set_width((this.cfg.icon + 40) * (global.ui_scale || 1))
        label.set_height(40 * (global.ui_scale || 1))
        box.add(label)
        b.set_child(box)
        let index = this.cells.length
        this.cells.push({ button: b, id: id, app: app, tile: tile })
        b.connect("notify::hover", () => {
            if (this.popup) return
            if (b.hover) this.select(index, true)
            else this.unlight(index, b)
        })
        b.connect("clicked", (actor, button) => {
            if (button === 3) this.context(id, app)
            else this.launch(id, app)
        })
        return b
    }

    select(index, byPointer) {
        if (!this.cells.length) { this.selected = -1; return }
        index = Math.min(Math.max(index, 0), this.cells.length - 1)
        let old = this.cells[this.selected]
        if (old) old.button.set_style(this.cellStyle(false, old.tile))
        this.selected = index
        let cell = this.cells[index]
        cell.button.set_style(this.cellStyle(true, cell.tile))
        if (!byPointer) {       // keep it in view
            let adj = this.scroll.get_vscroll_bar().get_adjustment()
            let row = cell.button.get_parent(), alloc = row.get_allocation_box(), height = alloc.y2 - alloc.y1
            if (height > 0) {
                if (alloc.y1 < adj.value) adj.set_value(alloc.y1 - 30)
                else if (alloc.y2 > adj.value + adj.page_size) adj.set_value(alloc.y2 - adj.page_size)
            }
        }
    }

    // the pointer left: nothing stays lit; while searching, Enter goes back to the first hit
    unlight(index, button) {
        let cell = this.cells[index]
        if (!this.overlay || this.selected !== index || !cell || cell.button !== button) return
        if (this.entry.get_text().trim()) return this.select(0, true)
        button.set_style(this.cellStyle(false, cell.tile))
        this.selected = -1
    }

    // up and down go to the cell below or above, whatever section it is in
    move(dy) {
        if (this.selected < 0) return this.select(0)
        let rows = []
        this.cells.forEach((cell, i) => {
            let row = cell.button.get_parent()
            if (!rows.length || rows[rows.length - 1].row !== row) rows.push({ row: row, items: [] })
            rows[rows.length - 1].items.push(i)
        })
        let r = rows.findIndex(x => x.items.includes(this.selected)), col = rows[r].items.indexOf(this.selected)
        let next = rows[Math.min(Math.max(r + dy, 0), rows.length - 1)]
        this.select(next.items[Math.min(col, next.items.length - 1)])
    }

    launch(id, app) {
        this.state.opened(id)
        this.close()
        app.open_new_window(-1)
    }

    context(id, app) {
        if (this.popup) this.popup.destroy()
        let c = this.c, t = this.t
        let menu = new St.BoxLayout({ vertical: true, reactive: true,
            style: `padding: 5px; min-width: 150px; ${this.shape(c.solid, 12)}` })
        let item = (text, icon, action) => {
            let b = new St.Button({ reactive: true, x_align: St.Align.START, style: "padding: 7px 14px;" })
            let line = new St.BoxLayout({ style: "spacing: 9px;" })
            line.add(new St.Icon({ icon_name: icon, icon_size: 14, icon_type: St.IconType.SYMBOLIC, style: `color: ${c.text};` }),
                { y_fill: false, y_align: St.Align.MIDDLE })
            line.add(new St.Label({ text: text, style: `color: ${c.text};` }))
            b.set_child(line)
            b.connect("notify::hover", () => b.set_style(`padding: 7px 14px; ${b.hover ? this.shape(c.hover, 8) : ""}`))
            b.connect("clicked", action)
            menu.add(b, { x_fill: true })
        }
        // the same actions as a right-click in the Mint menu, plus pinning to this menu
        if (app.path) {     // a pinned folder: open it, or take it off the menu
            item(t[5], "xsi-folder-open", () => this.launch(id, app))
            item(t[7], "xsi-view-pin", () => { this.state.pin(id, false); this.fill(this.entry.get_text()) })
            return this.showPopup(menu)
        }
        let info = app.get_app_info(), file = info ? info.get_filename() : null
        let leave = action => () => { this.close(); try { action() } catch (e) { global.logError(e) } }
        item(t[5], "xsi-media-playback-start", () => this.launch(id, app))
        if (Main.gpu_offload_supported)
            item(t[12], "xsi-cpu", leave(() => app.launch_offloaded(0, [], -1)))
        let pinned = this.state.pinned.includes(id)
        item(pinned ? t[7] : t[6], "xsi-view-pin", () => { this.state.pin(id, !pinned); this.fill(this.entry.get_text()) })
        item(t[13], "xsi-list-add", leave(() => addToPanel(app)))
        let desktop = FileUtils.getUserDesktopDir()
        if (desktop && file)
            item(t[14], "xsi-computer", leave(() => {
                let from = Gio.File.new_for_path(file), to = Gio.File.new_for_path(desktop + "/" + from.get_basename())
                from.copy(to, 0, null, null)
                FileUtils.changeModeGFile(to, 755)
            }))
        let favorites = AppFavorites.getAppFavorites(), favorite = favorites.isFavorite(app.get_id())
        item(favorite ? t[16] : t[15], favorite ? "xsi-starred" : "xsi-non-starred", () => {
            favorite ? favorites.removeFavorite(app.get_id()) : favorites.addFavorite(app.get_id())
            this.popup.destroy(); this.popup = null
        })
        if (file)
            item(t[17], "xsi-document-properties", leave(() => Util.spawnCommandLine("cinnamon-desktop-editor -mlauncher -o" + GLib.shell_quote(file))))
        if (file && GLib.file_test("/usr/bin/cinnamon-remove-application", GLib.FileTest.EXISTS))
            item(t[18], "xsi-edit-delete", leave(() => Util.spawn(["/usr/bin/cinnamon-remove-application", file])))
        // the app's own extras ("New window", "New private window"...)
        for (let name of info && info.list_actions ? info.list_actions() : [])
            item(info.get_action_name(name), Util.getDesktopActionIcon ? Util.getDesktopActionIcon(name) : "xsi-window-new",
                leave(() => info.launch_action(name, global.create_app_launch_context())))
        this.showPopup(menu)
    }

    showPopup(menu) {
        let [x, y] = global.get_pointer()
        this.layer.add_child(menu)
        let [, w] = menu.get_preferred_width(-1), [, h] = menu.get_preferred_height(-1)
        menu.set_position(Math.min(x - this.overlay.x, this.overlay.width - w - 8), Math.min(y - this.overlay.y, this.overlay.height - h - 8))
        this.popup = menu
        let index = this.selected, cell = this.cells[index]
        menu.connect("destroy", () => Mainloop.idle_add(() => {
            if (cell && !this.popup && this.overlay && this.cells[index] === cell && !cell.button.hover) this.unlight(index, cell.button)
            return false
        }))
    }

    // ---- keys and clicks
    captured(event) {
        let type = event.type()
        if (type === Clutter.EventType.BUTTON_PRESS) {
            let source = event.get_source()
            if (this.popup && !this.popup.contains(source)) { this.popup.destroy(); this.popup = null; return Clutter.EVENT_STOP }
            let outside = source === this.overlay
            if (this.cfg.mode === "full" && !outside) outside = false
            if (outside) { this.close(); return Clutter.EVENT_STOP }
            return Clutter.EVENT_PROPAGATE
        }
        if (type !== Clutter.EventType.KEY_PRESS && type !== Clutter.EventType.KEY_RELEASE) return Clutter.EVENT_PROPAGATE
        let key = event.get_key_symbol()
        if (key === Clutter.KEY_Super_L || key === Clutter.KEY_Super_R) {
            // a fresh press and release closes; the release of the press that opened it does not
            if (type === Clutter.EventType.KEY_PRESS) this.superDown = true
            else if (this.superDown) this.close()
            return Clutter.EVENT_STOP
        }
        if (type !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE
        this.superDown = false      // Super was part of a shortcut
        if (this.shortcut(event)) return Clutter.EVENT_STOP
        let typed = this.entry.get_text().length > 0
        if (key === Clutter.KEY_Escape) {
            if (this.popup) { this.popup.destroy(); this.popup = null }
            else if (typed) this.entry.set_text("")
            else if (this.cfg.layout === "detailed" && this.view !== "home") this.setView("home")
            else this.close()
        } else if (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) {
            let cell = this.cells[this.selected]
            if (cell) this.launch(cell.id, cell.app)
        } else if (key === Clutter.KEY_Down) this.move(1)
        else if (key === Clutter.KEY_Up) this.move(-1)
        else if (key === Clutter.KEY_Tab) this.select(this.selected + 1)
        else if (!typed && key === Clutter.KEY_Right) this.select(this.selected + 1)
        else if (!typed && key === Clutter.KEY_Left) this.select(this.selected - 1)
        else return Clutter.EVENT_PROPAGATE
        return Clutter.EVENT_STOP
    }

    // Shortcuts keep working while the menu is open. Cinnamon runs custom ones itself, but holds back the
    // system's (screenshots, volume...) while a menu has the keyboard, so those are passed on here.
    shortcut(event) {
        let action = global.display.get_keybinding_action(event.get_key_code(), Cinnamon.get_event_state(event))
        if (action <= 0) return false
        let binding = Main.keybindingManager.bindings.get(action)
        if (!binding) return false
        let media = /^media-keys-(\d+)$/.exec(binding.name)
        if (media) Main.keybindingManager._proxy.HandleKeybindingRemote(parseInt(media[1]))
        return true
    }

    close() {
        if (!this.overlay) return
        if (this.windowId) { global.display.disconnect(this.windowId); this.windowId = 0 }
        if (this.modal) { Main.popModal(this.overlay); this.modal = false }
        if (this.cfg.ready && !this.stale) this.tuckAway()
        else this.destroyActors()
    }

    // hidden instead of destroyed, and back at its first view, ready for the next time
    tuckAway() {
        let overlay = this.overlay
        if (this.meter) { Mainloop.source_remove(this.meter); this.meter = 0 }
        if (this.popup) { this.popup.destroy(); this.popup = null }
        overlay.remove_all_transitions()
        overlay.hide()
        if (this.glass) { this.glass.destroy(); this.glass = null }
        let changed = this.view !== "home"
        this.view = "home"
        for (let b of (this.navButtons || []).concat(this.cells.map(x => x.button))) b.set_hover(false)
        if (this.navButtons) for (let b of this.navButtons) b.restyle()
        if (this.entry.get_text()) this.entry.set_text("")      // which lists the first view
        else if (changed) this.fill("")
        else {
            let cell = this.cells[this.selected]
            if (cell) cell.button.set_style(this.cellStyle(false, cell.tile))
            this.selected = -1
            this.scroll.get_vscroll_bar().get_adjustment().set_value(0)
        }
        this.foldRows()
        this.overlay = null
        this.kept = { overlay: overlay, signature: this.builtSignature }
    }

    // apps installed or removed, or the menu is no longer wanted: what is kept is out of date
    forget() {
        this.stale = true
        if (!this.kept) return
        this.stopLater()
        this.kept.overlay.destroy()
        this.kept = null
        this.cells = []; this.navButtons = null; this.sideRecent = null; this.glass = null; this.startMeter = null
    }

    destroyActors() {
        this.stopLater()
        let overlay = this.overlay
        if (this.meter) { Mainloop.source_remove(this.meter); this.meter = 0 }
        this.overlay = null; this.popup = null; this.cells = []; this.navButtons = null; this.sideRecent = null; this.glass = null; this.startMeter = null
        if (overlay) overlay.destroy()
    }
}

// ---- taking the place of the Mint menu
class Controller {
    constructor() {
        this.launcher = new Launcher()
        this.hooked = []
        this.file = Gio.File.new_for_path(DIR + "/launcher.json")
        this.showFile = Gio.File.new_for_path(DIR + "/launcher-show")
        GLib.mkdir_with_parents(DIR, 0o755)
        this.read()
        this.mon = this.file.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null)
        this.mon.connect("changed", () => this.later())
        // MacMint Settings' "Try it" writes this file
        this.showMon = this.showFile.monitor_file(Gio.FileMonitorFlags.NONE, null)
        this.showMon.connect("changed", (m, f, o, event) => {
            if (event === Gio.FileMonitorEvent.CHANGES_DONE_HINT) { this.read(); this.launcher.close(); this.launcher.open() }
        })
        this.apps = Cinnamon.AppSystem.get_default()
        this.installed = this.apps.connect("installed-changed", () => this.launcher.forget())
        this.tick = Mainloop.timeout_add_seconds(2, () => { this.hook(); return true })   // the menu applet may load later, or again
        this.launcher.rest = new Glass.Rest(() => this.launcher.forget())
        if (this.launcher.cfg.style === "portal") lightBehind(1, 1)     // measured ahead, for the first opening
        this.hook()
    }

    later() {
        if (this.timer) Mainloop.source_remove(this.timer)
        this.timer = Mainloop.timeout_add(80, () => { this.timer = 0; this.read(); this.hook(); return false })
    }

    read() {
        this.launcher.cfg = Object.assign({}, DEFAULT, readJson(DIR + "/launcher.json", {}))
        if (!this.launcher.cfg.ready || this.launcher.cfg.mode === "mint") this.launcher.forget()
    }

    hook() {
        if (this.launcher.cfg.mode === "mint") return this.unhook()
        for (let applet of AppletManager.getRunningInstancesForUuid("menu@cinnamon.org")) {
            let menu = applet.menu
            if (!menu || menu._mmHooked) continue
            let own = {}
            for (let name of ["toggle", "toggle_with_options", "open"]) {
                own[name] = Object.prototype.hasOwnProperty.call(menu, name) ? menu[name] : undefined
                menu[name] = () => this.launcher.toggle()
            }
            menu._mmHooked = true
            this.hooked.push([menu, own])
        }
    }

    unhook() {
        for (let [menu, own] of this.hooked) {
            try {
                for (let name in own) {
                    if (own[name] === undefined) delete menu[name]
                    else menu[name] = own[name]
                }
                menu._mmHooked = false
            } catch (e) {}
        }
        this.hooked = []
    }

    destroy() {
        this.launcher.close()
        this.launcher.forget()
        this.launcher.rest.end()
        this.apps.disconnect(this.installed)
        this.unhook()
        this.mon.cancel(); this.showMon.cancel()
        if (this.timer) Mainloop.source_remove(this.timer)
        Mainloop.source_remove(this.tick)
    }
}

let controller = null

function init() {}
function enable() { controller = new Controller() }
function disable() { if (controller) { controller.destroy(); controller = null } }
