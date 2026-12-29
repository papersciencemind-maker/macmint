// MacMint desklets: one desklet, several kinds. Which kind an instance is, and its options, are in
// ~/.config/macmint/desklets.json, which MacMint Settings writes.
const Cairo = imports.cairo;
const Clutter = imports.gi.Clutter;
const Gdk = imports.gi.Gdk;
const GdkPixbuf = imports.gi.GdkPixbuf;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const St = imports.gi.St;
const Desklet = imports.ui.desklet;
const PopupMenu = imports.ui.popupMenu;
const Util = imports.misc.util;

const CONF = GLib.build_filenamev([GLib.get_user_config_dir(), "macmint"]);
const STORE = GLib.build_filenamev([CONF, "desklets.json"]);
const SIZES = {s: 0.8, m: 1, l: 1.35};
const CHOOSE = {vi: "Chọn nơi trong MacMint Settings", ja: "MacMint Settings で場所を選択", zh: "请在 MacMint Settings 中选择地点",
                ko: "MacMint Settings에서 위치를 선택하세요", en: "Choose a place in MacMint Settings"};

function readJSON(path) {
    try {
        let [ok, data] = GLib.file_get_contents(path);
        return ok ? JSON.parse(imports.byteArray.toString(data)) : {};
    } catch (e) {
        return {};
    }
}

function rgb(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
}

function css(hex, alpha) {
    return `rgba(${rgb(hex).map(v => Math.round(v * 255)).join(",")},${alpha})`;
}

// the Frame theme's own colours when it is on, else light or dark with the accent
function colours() {
    let own = readJSON(GLib.build_filenamev([CONF, "config.json"]));
    let palette = own.preset === "frame" ?
        readJSON(GLib.build_filenamev([GLib.get_user_config_dir(), "framedeck", "palette.json"])) : {};
    if (palette.surface)
        return {surface: palette.surface, raised: palette.raised, soft: palette.soft, text: palette.text, dim: palette.dim,
                accent: palette.accent, on: palette.on_accent};
    let dark = own.mode === "dark";
    return {surface: dark ? "#1c1c1f" : "#f4f4f6", raised: dark ? "#2a2a2e" : "#ffffff", soft: dark ? "#3a3a40" : "#dcdce2",
            text: dark ? "#f2f2f4" : "#1d1d1f", dim: dark ? "#a0a0a8" : "#6b6b73",
            accent: /^#[0-9a-f]{6}$/i.test(own.accent) ? own.accent : "#0a84ff", on: "#ffffff"};
}

function roundedPath(cr, w, h, r) {
    cr.newSubPath();
    cr.arc(w - r, r, r, -Math.PI / 2, 0);
    cr.arc(w - r, h - r, r, 0, Math.PI / 2);
    cr.arc(r, h - r, r, Math.PI / 2, Math.PI);
    cr.arc(r, r, r, Math.PI, 1.5 * Math.PI);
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

// Open-Meteo's weather codes, as the icons every theme has
function sky(code, day) {
    let night = day ? "" : "-night";
    if (code === 0)
        return "weather-clear" + night;
    if (code <= 2)
        return "weather-few-clouds" + night;
    if (code === 3)
        return "weather-overcast";
    if (code <= 48)
        return "weather-fog";
    if (code >= 95)
        return "weather-storm";
    if ((code >= 71 && code <= 77) || code === 85 || code === 86)
        return "weather-snow";
    if (code >= 80)
        return "weather-showers-scattered";
    return "weather-showers";
}

class MacMintDesklet extends Desklet.Desklet {
    constructor(metadata, id) {
        super(metadata, id);
        this.id = String(id);
        this.setHeader("MacMint");
        this.timer = 0;
        this.monitors = [];
        for (let path of [STORE, GLib.build_filenamev([CONF, "config.json"]),
                          GLib.build_filenamev([GLib.get_user_config_dir(), "framedeck", "palette.json"])]) {
            let monitor = Gio.File.new_for_path(path).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
            monitor.connect("changed", () => this.soon());
            this.monitors.push(monitor);
        }
        let item = new PopupMenu.PopupMenuItem("MacMint Settings…");
        item.connect("activate", () => Util.spawnCommandLine("macmint-settings --desklets"));
        this._menu.addMenuItem(item);
        this.build();
    }

    on_desklet_removed() {
        this.gone = true;
        for (let name of ["timer", "pending"])
            if (this[name])
                GLib.source_remove(this[name]);
        this.timer = this.pending = 0;
        for (let monitor of this.monitors)
            monitor.cancel();
    }

    // several files change at once: build once, and only if something that shows has changed
    soon() {
        if (this.pending || this.gone)
            return;
        this.pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this.pending = 0;
            if (JSON.stringify([this.options(), colours()]) !== this.built)
                this.build();
            return GLib.SOURCE_REMOVE;
        });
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
        let o = this.options(), c = colours();
        this.built = JSON.stringify([o, c]);
        this.o = o;
        this.c = c;
        this.k = SIZES[o.size] || 1;
        this.s = global.ui_scale;
        this.clear = o.look === "clear";
        this.ink = this.clear ? "#ffffff" : c.text;
        this.faint = this.clear ? "#e6e6ea" : c.dim;
        let kinds = {clock: "clockFace", analog: "analogFace", calendar: "calendarFace", system: "systemFace",
                     weather: "weatherFace", photo: "photoFace", note: "noteFace"};
        let type = kinds[o.type] ? o.type : "clock";
        this.box = new St.BoxLayout({vertical: true});
        let k = this.k, alpha = o.look === "glass" ? 0.62 : 0.97;
        let pad = type === "photo" ? 0 : Math.round(18 * k);
        let back = this.clear || type === "photo" ? "" :
            `background-color: ${css(c.surface, alpha)}; border: 1px solid ${css(c.soft, alpha)};`;
        this.box.set_style(`padding: ${pad}px; border-radius: ${Math.round(24 * k)}px; spacing: ${Math.round(6 * k)}px; ${back}`);
        this.setContent(this.box);
        this[kinds[type]]();
    }

    text(words, size, colour, bold) {
        let shadow = this.clear ? " text-shadow: 0px 1px 4px rgba(0,0,0,0.75);" : "";
        return new St.Label({text: words, x_align: Clutter.ActorAlign.CENTER,
            style: `font-size: ${Math.round(size * this.k)}px; color: ${colour || this.ink};` +
                   (bold ? " font-weight: bold;" : "") + shadow});
    }

    px(value) {
        return Math.round(value * this.k * this.s);
    }

    now() {
        return GLib.DateTime.new_now_local();
    }

    clockFace() {
        let time = this.text("", 72, this.ink, true), date = this.text("", 17, this.faint);
        this.box.set_width(this.px(280));
        this.box.add_child(time);
        this.box.add_child(date);
        let tick = () => {
            let now = this.now();
            time.set_text(now.format(this.o.hours === "12" ? "%l:%M" : "%H:%M").trim());
            date.set_text(now.format("%A, %e %B").replace("  ", " "));
        };
        tick();
        this.every(5, tick);
    }

    analogFace() {
        let side = this.px(190), c = this.c, seconds = this.o.seconds === true;
        let area = new St.DrawingArea({width: side, height: side});
        area.connect("repaint", () => {
            let cr = area.get_context();
            let [w, h] = area.get_surface_size();
            let r = Math.min(w, h) / 2, now = this.now();
            cr.translate(w / 2, h / 2);
            cr.setLineCap(Cairo.LineCap.ROUND);
            let hand = (turn, from, to, width, colour) => {
                let a = turn * 2 * Math.PI - Math.PI / 2;
                if (this.clear) {
                    cr.setSourceRGBA(0, 0, 0, 0.35);
                    cr.setLineWidth(width * r + 2);
                    cr.moveTo(Math.cos(a) * from * r, Math.sin(a) * from * r + 1);
                    cr.lineTo(Math.cos(a) * to * r, Math.sin(a) * to * r + 1);
                    cr.stroke();
                }
                cr.setSourceRGBA(...rgb(colour), 1);
                cr.setLineWidth(width * r);
                cr.moveTo(Math.cos(a) * from * r, Math.sin(a) * from * r);
                cr.lineTo(Math.cos(a) * to * r, Math.sin(a) * to * r);
                cr.stroke();
            };
            for (let i = 0; i < 60; i++)
                if (i % 5 === 0)
                    hand(i / 60, i % 15 ? 0.86 : 0.8, 0.94, i % 15 ? 0.022 : 0.034, i % 15 ? this.faint : this.ink);
            let minutes = now.get_minute();
            hand(((now.get_hour() % 12) + minutes / 60) / 12, 0, 0.5, 0.072, this.ink);
            hand(minutes / 60, 0, 0.74, 0.048, this.ink);
            if (seconds)
                hand(now.get_second() / 60, -0.12, 0.78, 0.018, c.accent);
            cr.setSourceRGBA(...rgb(c.accent), 1);
            cr.arc(0, 0, r * 0.055, 0, 2 * Math.PI);
            cr.fill();
            cr.$dispose();
        });
        this.box.add_child(area);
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
            let cell = this.px(32);
            this.box.add_child(this.text(now.format("%B %Y"), 17, this.ink, true));
            let row = () => {
                let line = new St.BoxLayout();
                this.box.add_child(line);
                return line;
            };
            let put = (line, label, mark) => {
                let holder = new St.Bin({width: cell, height: cell, child: label, x_align: St.Align.MIDDLE, y_align: St.Align.MIDDLE});
                if (mark)
                    holder.set_style(`background-color: ${c.accent}; border-radius: ${cell}px;`);
                line.add_child(holder);
            };
            let head = row();
            for (let i = 0; i < 7; i++)         // 2024-01-01 was a Monday
                put(head, this.text(GLib.DateTime.new_local(2024, 1, 1 + i, 12, 0, 0).format("%a").slice(0, 3), 11, this.faint));
            let first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 12, 0, 0);
            let lead = first.get_day_of_week() - 1;
            let days = first.add_months(1).add_days(-1).get_day_of_month();
            let line = null;
            for (let i = 0; i < lead + days; i++) {
                if (i % 7 === 0)
                    line = row();
                let number = i - lead + 1, today = number === day;
                put(line, this.text(number > 0 ? String(number) : "", 13, today ? c.on : (i % 7 > 4 ? this.faint : this.ink), today), today);
            }
        };
        draw();
        this.every(30, draw);
    }

    systemFace() {
        let c = this.c, values = {cpu: 0, ram: 0, disk: 0}, last = null, labels = {}, areas = [];
        let row = new St.BoxLayout({style: `spacing: ${Math.round(14 * this.k)}px;`});
        this.box.add_child(row);
        for (let [key, name] of [["cpu", "CPU"], ["ram", "RAM"], ["disk", "DISK"]]) {
            let side = this.px(84);
            let column = new St.BoxLayout({vertical: true, style: `spacing: ${Math.round(4 * this.k)}px;`});
            let ring = new St.Widget({width: side, height: side, layout_manager: new Clutter.BinLayout()});
            let area = new St.DrawingArea({width: side, height: side});
            area.connect("repaint", () => {
                let cr = area.get_context();
                let [w, h] = area.get_surface_size();
                cr.setLineWidth(w * 0.09);
                cr.setLineCap(Cairo.LineCap.ROUND);
                cr.setSourceRGBA(...rgb(this.clear ? "#000000" : c.soft), this.clear ? 0.35 : 1);
                cr.arc(w / 2, h / 2, w * 0.42, 0, 2 * Math.PI);
                cr.stroke();
                cr.setSourceRGBA(...rgb(c.accent), 1);
                cr.arc(w / 2, h / 2, w * 0.42, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.max(0.005, values[key]));
                cr.stroke();
                cr.$dispose();
            });
            labels[key] = this.text("", 17, this.ink, true);
            labels[key].x_expand = labels[key].y_expand = true;
            labels[key].y_align = Clutter.ActorAlign.CENTER;
            ring.add_child(area);
            ring.add_child(labels[key]);
            column.add_child(ring);
            column.add_child(this.text(name, 12, this.faint));
            row.add_child(column);
            areas.push(area);
        }
        let read = path => {
            let [ok, data] = GLib.file_get_contents(path);
            return ok ? imports.byteArray.toString(data) : "";
        };
        let tick = () => {
            try {
                let cpu = read("/proc/stat").split("\n")[0].trim().split(/\s+/).slice(1, 9).map(Number);
                let total = cpu.reduce((a, b) => a + b, 0), idle = cpu[3] + cpu[4];
                if (last)
                    values.cpu = 1 - (idle - last[1]) / Math.max(1, total - last[0]);
                last = [total, idle];
                let mem = read("/proc/meminfo");
                let kb = name => Number((mem.match(new RegExp(name + ":\\s+(\\d+)")) || [0, 0])[1]);
                values.ram = 1 - kb("MemAvailable") / Math.max(1, kb("MemTotal"));
                let fs = Gio.File.new_for_path("/").query_filesystem_info("filesystem::size,filesystem::free", null);
                values.disk = 1 - fs.get_attribute_uint64("filesystem::free") / fs.get_attribute_uint64("filesystem::size");
            } catch (e) {
                global.logError(e);
            }
            for (let key in labels)
                labels[key].set_text(Math.round(values[key] * 100) + "%");
            for (let area of areas)
                area.queue_repaint();
        };
        tick();
        this.every(2, tick);
    }

    weatherFace() {
        let place = this.o.place;
        this.box.set_width(this.px(280));
        if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) {
            let language = (GLib.get_language_names()[0] || "en").slice(0, 2);
            this.box.add_child(this.symbol("weather-few-clouds", 56));
            this.box.add_child(this.text(CHOOSE[language] || CHOOSE.en, 13, this.faint));
            return;
        }
        let cache = GLib.build_filenamev([GLib.get_user_cache_dir(), "macmint",
                                          `weather-${place.lat.toFixed(2)}-${place.lon.toFixed(2)}.json`]);
        let box = this.box;
        let show = data => {
            if (box !== this.box || this.gone)
                return;
            box.destroy_all_children();
            box.add_child(this.text(place.name || "", 15, this.faint, true));
            if (!data.current || !data.daily) {
                box.add_child(this.symbol("weather-overcast", 56));
                box.add_child(this.text("…", 17, this.faint));
                return;
            }
            let top = new St.BoxLayout({x_align: Clutter.ActorAlign.CENTER, style: `spacing: ${Math.round(14 * this.k)}px;`});
            top.add_child(this.symbol(sky(data.current.weather_code, data.current.is_day), 60));
            let temp = this.text(Math.round(data.current.temperature_2m) + "°", 56, this.ink, true);
            temp.y_align = Clutter.ActorAlign.CENTER;
            top.add_child(temp);
            box.add_child(top);
            let days = new St.BoxLayout({x_align: Clutter.ActorAlign.CENTER});
            data.daily.time.slice(0, 4).forEach((date, i) => {
                let column = new St.BoxLayout({vertical: true, width: this.px(60), style: `spacing: ${Math.round(4 * this.k)}px;`});
                let [y, m, d] = date.split("-").map(Number);
                column.add_child(this.text(GLib.DateTime.new_local(y, m, d, 12, 0, 0).format("%a"), 12, this.faint));
                column.add_child(this.symbol(sky(data.daily.weather_code[i], true), 24));
                column.add_child(this.text(Math.round(data.daily.temperature_2m_max[i]) + "°", 13, this.ink, true));
                column.add_child(this.text(Math.round(data.daily.temperature_2m_min[i]) + "°", 12, this.faint));
                days.add_child(column);
            });
            box.add_child(days);
        };
        let fetch = () => {
            let age = Infinity;
            try {
                let info = Gio.File.new_for_path(cache).query_info("time::modified", Gio.FileQueryInfoFlags.NONE, null);
                age = GLib.get_real_time() / 1e6 - info.get_attribute_uint64("time::modified");
            } catch (e) {
            }
            if (age < 1700)
                return;
            // only the place chosen in the settings is sent, to Open-Meteo, to get its forecast
            let url = "https://api.open-meteo.com/v1/forecast?timezone=auto&forecast_days=4" +
                `&latitude=${place.lat.toFixed(2)}&longitude=${place.lon.toFixed(2)}` +
                "&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min";
            try {
                let get = Gio.Subprocess.new(["wget", "-q", "--timeout=15", "--tries=1", "-O", "-", url],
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

    symbol(name, size) {
        return new St.Icon({icon_name: name + "-symbolic", icon_type: St.IconType.SYMBOLIC, icon_size: Math.round(size * this.k),
                            x_align: Clutter.ActorAlign.CENTER, style: `color: ${this.ink};`});
    }

    // the card takes the picture's own shape
    photoFace() {
        let source = this.o.source || GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ||
                     GLib.get_home_dir() + "/Pictures";
        let files = pictures(source), at = files.length ? Math.floor(Math.random() * files.length) : 0;
        let box = this.box, c = this.c;
        if (!files.length) {
            box.set_width(this.px(260));
            box.add_child(this.symbol("image-x-generic", 56));
            box.add_child(this.text("—", 13, this.faint));
            return;
        }
        let area = new St.DrawingArea(), shot = null, wanted = 0;
        area.connect("repaint", () => {
            let cr = area.get_context();
            let [w, h] = area.get_surface_size();
            roundedPath(cr, w, h, Math.min(w, h) * 0.08);
            if (shot) {
                cr.clip();
                Gdk.cairo_set_source_pixbuf(cr, shot, (w - shot.get_width()) / 2, (h - shot.get_height()) / 2);
                cr.paint();
            } else {
                cr.setSourceRGBA(...rgb(c.raised), 1);
                cr.fill();
            }
            cr.$dispose();
        });
        box.add_child(area);
        let load = () => {
            let path = files[at % files.length], mine = ++wanted;
            let [format, fw, fh] = GdkPixbuf.Pixbuf.get_file_info(path);
            if (!format || !fw || !fh)
                return;
            let turned = turnedSideways(path), aspect = turned ? fh / fw : fw / fh;
            aspect = Math.max(0.5, Math.min(2.4, aspect));
            // much the same area for a wide picture and a tall one
            let area_px = 320 * 220, width = this.px(Math.sqrt(area_px * aspect)), height = this.px(Math.sqrt(area_px / aspect));
            let scale = Math.max(width / (turned ? fh : fw), height / (turned ? fw : fh));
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
                        if (mine === wanted && box === this.box && !this.gone) {
                            shot = pixbuf.apply_embedded_orientation() || pixbuf;
                            area.set_size(width, height);
                            area.queue_repaint();
                        }
                    } catch (e) {
                        global.logError(e);
                    }
                    stream.close(null);
                });
            });
        };
        area.set_size(this.px(320), this.px(220));
        load();
        this.every(Math.max(1, this.o.minutes || 10) * 60, () => {
            at += 1 + Math.floor(Math.random() * Math.max(1, files.length - 1));
            load();
        });
    }

    noteFace() {
        let label = this.text(this.o.text || "✎", 18, this.ink);
        label.clutter_text.line_wrap = true;
        label.clutter_text.ellipsize = 0;
        this.box.set_width(this.px(280));
        this.box.add_child(label);
    }
}

function main(metadata, desklet_id) {
    return new MacMintDesklet(metadata, desklet_id);
}
