"""MacMint's Shortcuts page (a mixin for the Settings window) and the quick-guide window."""
import os
import shutil
import subprocess
import sys

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, Gio, GLib, Gtk

import mmshortcuts as S
import mmshortcuts_desc as DESC

MOD_KEYS = {Gdk.KEY_Control_L, Gdk.KEY_Control_R, Gdk.KEY_Alt_L, Gdk.KEY_Alt_R, Gdk.KEY_Super_L, Gdk.KEY_Super_R,
            Gdk.KEY_Shift_L, Gdk.KEY_Shift_R, Gdk.KEY_ISO_Level3_Shift, Gdk.KEY_Meta_L, Gdk.KEY_Meta_R,
            Gdk.KEY_Hyper_L, Gdk.KEY_Hyper_R, Gdk.KEY_Caps_Lock, Gdk.KEY_Num_Lock}
CSS = b"""
.sc-key { border-radius: 6px; padding: 3px 10px; min-height: 0; }
.sc-key.sc-dup { color: #d93025; border-color: #d93025; }
.sc-key.sc-none { opacity: .55; }
.sc-warn { background: alpha(#f5a623, 0.20); border-radius: 10px; padding: 10px 14px; }
.sc-cap { border: 1px solid alpha(@theme_fg_color, 0.28); border-bottom-width: 2px; border-radius: 6px; padding: 1px 7px;
          background: alpha(@theme_fg_color, 0.06); font-size: 12px; }
.sc-guide-title { font-weight: 700; }
.sc-guide-group { font-size: 12px; font-weight: 700; opacity: .6; margin-top: 12px; }
window.sc-guide { border-radius: 14px; }
"""


def install_css():
    if getattr(install_css, "done", False):
        return
    p = Gtk.CssProvider(); p.load_from_data(CSS)
    Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), p, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
    install_css.done = True


def accel_from_event(ev):
    """(accel, problem). The accelerator string for a key press, or why it can't be used."""
    mods = ev.state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.MOD1_MASK | Gdk.ModifierType.SHIFT_MASK
                       | Gdk.ModifierType.SUPER_MASK | Gdk.ModifierType.MOD4_MASK)
    if mods & Gdk.ModifierType.MOD4_MASK:
        mods = (mods & ~Gdk.ModifierType.MOD4_MASK) | Gdk.ModifierType.SUPER_MASK
    keymap = Gdk.Keymap.get_for_display(Gdk.Display.get_default())
    ok, keyval, *_ = keymap.translate_keyboard_state(ev.hardware_keycode, 0, ev.group)
    if not ok or not keyval:
        keyval = Gdk.keyval_to_lower(ev.keyval)
    if keyval == Gdk.KEY_ISO_Left_Tab:
        keyval = Gdk.KEY_Tab
    name = Gdk.keyval_name(keyval) or ""
    solid = Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.MOD1_MASK | Gdk.ModifierType.SUPER_MASK
    standalone = name.startswith(("F", "XF86")) and (name.startswith("XF86") or name[1:].isdigit()) or name in ("Print", "Pause", "Scroll_Lock")
    if not mods & solid and not standalone:
        return None, "Add Ctrl, Alt or Super so it does not get in the way of typing."
    return Gtk.accelerator_name(keyval, mods), ""


class Capture(Gtk.Dialog):
    """'Press the new shortcut'. Esc cancels, Backspace removes the shortcut."""
    def __init__(self, parent, what, removable=True):
        super().__init__(title="Set shortcut", transient_for=parent, modal=True, resizable=False)
        self.result = None            # ("set", accel) | ("clear", None)
        box = self.get_content_area(); box.set_spacing(8)
        for m in ("margin_start", "margin_end"):
            setattr(box, m, 30)
        box.set_margin_top(20); box.set_margin_bottom(10)
        t = Gtk.Label(label=what, xalign=0.5); t.get_style_context().add_class("mm-title"); t.set_markup(f"<b>{GLib.markup_escape_text(what)}</b>")
        box.pack_start(t, False, False, 0)
        box.pack_start(Gtk.Label(label="Press the keys you want to use…"), False, False, 0)
        self.hint = Gtk.Label(label="Esc cancels" + ("  ·  Backspace removes it" if removable else ""))
        self.hint.get_style_context().add_class("dim-label"); box.pack_start(self.hint, False, False, 0)
        self.msg = Gtk.Label(label=""); box.pack_start(self.msg, False, False, 4)
        self.removable = removable
        self.add_button("Cancel", Gtk.ResponseType.CANCEL)
        self.connect("key-press-event", self.on_key)
        self.connect("map", lambda *_: GLib.idle_add(self.grab))
        self.connect("response", lambda *_: self.release())
        self.seat = None; self.show_all()

    def grab(self):
        win = self.get_window()
        if win is None:
            return False
        seat = Gdk.Display.get_default().get_default_seat()
        if seat.grab(win, Gdk.SeatCapabilities.KEYBOARD, False, None, None, None, None) == Gdk.GrabStatus.SUCCESS:
            self.seat = seat
        return False

    def release(self):
        if self.seat is not None:
            self.seat.ungrab(); self.seat = None

    def on_key(self, w, ev):
        if ev.keyval in MOD_KEYS:
            return True
        if ev.keyval == Gdk.KEY_Escape:
            self.response(Gtk.ResponseType.CANCEL); return True
        if ev.keyval == Gdk.KEY_BackSpace and self.removable:
            self.result = ("clear", None); self.response(Gtk.ResponseType.OK); return True
        accel, problem = accel_from_event(ev)
        if problem:
            self.msg.set_text(problem); return True
        self.result = ("set", accel); self.response(Gtk.ResponseType.OK); return True


def ask_capture(parent, what, removable=True):
    d = Capture(parent, what, removable)
    d.run(); res = d.result; d.release(); d.destroy()
    return res


def caps(accel):
    """A row of little key caps: Ctrl + Alt + T."""
    box = Gtk.Box(spacing=4, valign=Gtk.Align.CENTER)
    parts = S.label(accel).split("+") if accel else []
    if accel and S.label(accel).endswith("+"):      # the plus key itself
        parts = S.label(accel)[:-1].split("+") + ["+"]
        parts = [p for p in parts if p]
    for p in parts:
        l = Gtk.Label(label=p, valign=Gtk.Align.CENTER); l.get_style_context().add_class("sc-cap"); box.pack_start(l, False, False, 0)
    return box


class ShortcutsPage:
    """Mixed into the Settings window: self.row / self.card / self.section / self.page come from there."""

    def page_shortcuts(self):
        install_css()
        box = self.page("Shortcuts")
        self.sc_box = box
        self.sc_search = ""; self.sc_unassigned = False; self.sc_dups_only = False
        self.sc_open = {"Custom shortcuts"}
        self.sc_notice = Gtk.Label(xalign=0, wrap=True); self.sc_notice.get_style_context().add_class("mm-status")

        # --- quick guide + new shortcut
        top = []
        gb = Gtk.Button(label="Show quick guide"); gb.get_style_context().add_class("mm-primary")
        gb.connect("clicked", lambda *_: self.show_guide())
        self.sc_guide_key = Gtk.Button(); self.sc_guide_key.get_style_context().add_class("mm-soft")
        self.sc_guide_key.connect("clicked", lambda *_: self.set_guide_key())
        gbox = Gtk.Box(spacing=8); gbox.pack_start(self.sc_guide_key, False, False, 0); gbox.pack_start(gb, False, False, 0)
        top.append(self.row("Quick guide", gbox, "A small window with every shortcut. Give it a key (Super+/ is a good one) and press it any time; click anywhere else to close it."))
        nb = Gtk.Button(label="New shortcut…"); nb.get_style_context().add_class("mm-soft")
        nb.connect("clicked", lambda *_: self.edit_custom(None))
        top.append(self.row("Your own shortcuts", nb, "Make a key start any program or command."))
        self.section(box, "Quick guide"); self.card(box, top)

        # --- duplicates warning
        self.sc_warn = Gtk.Box(spacing=10); self.sc_warn.get_style_context().add_class("sc-warn")
        self.sc_warn_label = Gtk.Label(xalign=0, wrap=True, max_width_chars=70)
        self.sc_warn_btn = Gtk.Button(label="Show them"); self.sc_warn_btn.get_style_context().add_class("mm-soft")
        self.sc_warn_btn.connect("clicked", lambda *_: self.toggle_dups())
        self.sc_warn.pack_start(Gtk.Image.new_from_icon_name("dialog-warning-symbolic", Gtk.IconSize.LARGE_TOOLBAR), False, False, 0)
        self.sc_warn.pack_start(self.sc_warn_label, True, True, 0); self.sc_warn.pack_end(self.sc_warn_btn, False, False, 0)
        self.sc_warn.set_no_show_all(True)
        box.pack_start(self.sc_warn, False, False, 0)

        # --- search + filters
        bar = Gtk.Box(spacing=10)
        se = Gtk.SearchEntry(placeholder_text="Search shortcuts", hexpand=True)
        se.connect("search-changed", lambda e: self.sc_filter(search=e.get_text()))
        ck = Gtk.CheckButton(label="Show unassigned")
        ck.connect("toggled", lambda c: self.sc_filter(unassigned=c.get_active()))
        bar.pack_start(se, True, True, 0); bar.pack_start(ck, False, False, 0)
        self.sc_search_entry = se
        box.pack_start(bar, False, False, 0)
        box.pack_start(self.sc_notice, False, False, 0)

        self.sc_list = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.pack_start(self.sc_list, False, False, 0)
        self.sc_load()
        return box

    # ------------------------------------------------------------ data
    def sc_load(self):
        self.sc_entries = S.load()
        self.sc_rebuild()

    def sc_filter(self, search=None, unassigned=None):
        if search is not None:
            self.sc_search = search.strip().lower()
        if unassigned is not None:
            self.sc_unassigned = unassigned
        self.sc_rebuild()

    def toggle_dups(self):
        self.sc_dups_only = not self.sc_dups_only
        self.sc_rebuild()

    def sc_rebuild(self):
        for c in self.sc_list.get_children():
            self.sc_list.remove(c); c.destroy()
        es = self.sc_entries
        dups = S.duplicates(es)
        dup_ids = {e.id for l in dups.values() for e in l}
        # guide key button
        g = next((e for e in es if e.kind == "custom" and e.key == S.GUIDE_ID and e.accels), None)
        self.sc_guide_key.set_label(S.label(g.accels[0]) if g else "Set shortcut…")
        # warning
        if dups:
            shown = []
            for a, l in list(dups.items())[:3]:
                shown.append(f"{S.label(a)} ({', '.join(e.name for e in l[:3])}{'…' if len(l) > 3 else ''})")
            self.sc_warn_label.set_text(f"{len(dups)} shortcut{'s are' if len(dups) != 1 else ' is'} used by more than one action, so only one of them will work: " + "; ".join(shown) + ("…" if len(dups) > 3 else ""))
            self.sc_warn_btn.set_label("Show all" if self.sc_dups_only else "Show them")
            self.sc_warn.set_no_show_all(False); self.sc_warn.show_all()
        else:
            self.sc_dups_only = False
            self.sc_warn.hide(); self.sc_warn.set_no_show_all(True)
        q = self.sc_search
        searching = bool(q) or self.sc_dups_only
        total = 0
        for group, items in S.by_group(es, only_bound=not (self.sc_unassigned or self.sc_dups_only)):
            if self.sc_dups_only:
                items = [e for e in items if e.id in dup_ids]
            if q:
                items = [e for e in items if q in e.name.lower() or q in e.command.lower() or any(q in S.label(a).lower() for a in e.accels)]
            if not items:
                continue
            total += len(items)
            rows = [self.sc_row(e, e.id in dup_ids) for e in items]
            holder = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
            self.card(holder, rows)
            self.sc_fold(self.sc_list, f"{group} ({len(items)})", holder, group, searching or group in self.sc_open)
        if not total:
            self.sc_list.pack_start(Gtk.Label(label="Nothing matches.", xalign=0), False, False, 0)
        self.sc_list.show_all()

    def sc_fold(self, box, title, content, group, opened):
        hb = Gtk.Button(relief=Gtk.ReliefStyle.NONE, halign=Gtk.Align.START); hb.get_style_context().add_class("mm-fold")
        row = Gtk.Box(spacing=6)
        lab = Gtk.Label(label=title.upper(), xalign=0); lab.get_style_context().add_class("mm-section")
        arrow = Gtk.Image.new_from_icon_name("pan-down-symbolic" if opened else "pan-end-symbolic", Gtk.IconSize.BUTTON)
        row.pack_start(arrow, False, False, 0); row.pack_start(lab, False, False, 0); hb.add(row)
        rev = Gtk.Revealer(transition_type=Gtk.RevealerTransitionType.SLIDE_DOWN, transition_duration=150)
        content.show_all(); rev.add(content); rev.set_reveal_child(opened)

        def toggle(*_):
            on = not rev.get_reveal_child()
            rev.set_reveal_child(on)
            (self.sc_open.add if on else self.sc_open.discard)(group)
            arrow.set_from_icon_name("pan-down-symbolic" if on else "pan-end-symbolic", Gtk.IconSize.BUTTON)
        hb.connect("clicked", toggle)
        wrap = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        wrap.pack_start(hb, False, False, 0); wrap.pack_start(rev, False, False, 0)
        box.pack_start(wrap, False, False, 0)

    # ------------------------------------------------------------ rows
    def sc_row(self, e, is_dup):
        right = Gtk.Box(spacing=6)
        dup_keys = {a for a, l in S.duplicates(self.sc_entries).items() if e in l} if is_dup else set()
        for i, a in enumerate(e.accels):
            b = Gtk.Button(label=S.label(a)); ctx = b.get_style_context(); ctx.add_class("sc-key")
            if a in dup_keys:
                ctx.add_class("sc-dup")
                b.set_tooltip_text("Also used by: " + ", ".join(x.name for x in S.conflicts(a, self.sc_entries, ignore=e)))
            else:
                b.set_tooltip_text("Click to change it")
            b.connect("clicked", lambda _b, e=e, i=i: self.sc_capture(e, i))
            right.pack_start(b, False, False, 0)
        if not e.accels:
            b = Gtk.Button(label="Not set"); b.get_style_context().add_class("sc-key"); b.get_style_context().add_class("sc-none")
            b.connect("clicked", lambda _b, e=e: self.sc_capture(e, None))
            right.pack_start(b, False, False, 0)
        else:
            ab = Gtk.Button.new_from_icon_name("list-add-symbolic", Gtk.IconSize.BUTTON); ab.set_relief(Gtk.ReliefStyle.NONE)
            ab.set_tooltip_text("Add another shortcut for this")
            ab.connect("clicked", lambda _b, e=e: self.sc_capture(e, None))
            right.pack_start(ab, False, False, 0)
        if e.changed:
            rb = Gtk.Button.new_from_icon_name("edit-undo-symbolic", Gtk.IconSize.BUTTON); rb.set_relief(Gtk.ReliefStyle.NONE)
            rb.set_tooltip_text("Back to the default: " + (", ".join(S.label(a) for a in e.default) or "none"))
            rb.connect("clicked", lambda _b, e=e: self.sc_reset(e))
            right.pack_start(rb, False, False, 0)
        if e.kind == "custom":
            eb = Gtk.Button.new_from_icon_name("document-edit-symbolic", Gtk.IconSize.BUTTON); eb.set_relief(Gtk.ReliefStyle.NONE)
            eb.set_tooltip_text("Edit"); eb.connect("clicked", lambda _b, e=e: self.edit_custom(e))
            db = Gtk.Button.new_from_icon_name("user-trash-symbolic", Gtk.IconSize.BUTTON); db.set_relief(Gtk.ReliefStyle.NONE)
            db.set_tooltip_text("Delete"); db.connect("clicked", lambda _b, e=e: self.sc_delete(e))
            right.pack_start(eb, False, False, 0); right.pack_start(db, False, False, 0)
        row = self.row(e.name, right, ("Runs: " + e.command) if e.kind == "custom" and e.command else None)
        tip = DESC.describe(e)
        if tip:
            def mark(w):        # the whole row says what it is; the key buttons keep their own hint
                if not isinstance(w, Gtk.Button):
                    w.set_tooltip_text(tip)
                    if isinstance(w, Gtk.Container) and not isinstance(w, Gtk.Button):
                        w.foreach(mark)
            mark(row)
        return row

    # ------------------------------------------------------------ changing things
    def sc_say(self, text):
        self.sc_notice.set_text(text)

    def sc_confirm_conflict(self, accel, others):
        names = ", ".join(o.name for o in others)
        d = Gtk.MessageDialog(transient_for=self, modal=True, message_type=Gtk.MessageType.WARNING, text=f"{S.label(accel)} is already used")
        d.format_secondary_text(f"It belongs to: {names}.\n\n“Move it here” takes the key away from them. “Use for both” keeps both, and only one of them will work.")
        d.add_button("Cancel", Gtk.ResponseType.CANCEL); d.add_button("Use for both", 2); d.add_button("Move it here", Gtk.ResponseType.OK)
        d.set_default_response(Gtk.ResponseType.OK)
        r = d.run(); d.destroy()
        return {Gtk.ResponseType.OK: "move", 2: "both"}.get(r)

    def sc_assign(self, e, idx, accel):
        """Give `accel` to entry e (replacing its idx-th shortcut, or adding one). Warns when it is taken."""
        others = S.conflicts(accel, self.sc_entries, ignore=e)
        if accel in e.accels and (idx is None or e.accels[idx] != accel):
            self.sc_say(f"{e.name} already uses {S.label(accel)}."); return False
        if others:
            choice = self.sc_confirm_conflict(accel, others)
            if not choice:
                return False
            if choice == "move":
                for o in others:
                    S.set_accels(o, [a for a in o.accels if a != accel])
        accels = list(e.accels)
        if idx is None:
            accels.append(accel)
        else:
            accels[idx] = accel
        S.set_accels(e, accels)
        self.sc_say(f"{e.name}: {S.label(accel)}")
        return True

    def sc_capture(self, e, idx):
        res = ask_capture(self, e.name, removable=idx is not None)
        if not res:
            return
        kind, accel = res
        if kind == "clear":
            S.set_accels(e, [a for i, a in enumerate(e.accels) if i != idx]); self.sc_say(f"{e.name}: shortcut removed.")
        else:
            self.sc_assign(e, idx, accel)
        self.sc_load()

    def sc_reset(self, e):
        S.reset(e); self.sc_say(f"{e.name}: back to the default."); self.sc_load()

    def sc_delete(self, e):
        d = Gtk.MessageDialog(transient_for=self, modal=True, message_type=Gtk.MessageType.QUESTION, text=f"Delete “{e.name}”?")
        d.format_secondary_text("The shortcut stops working. The program it ran is not touched.")
        d.add_button("Cancel", Gtk.ResponseType.CANCEL); d.add_button("Delete", Gtk.ResponseType.OK)
        r = d.run(); d.destroy()
        if r == Gtk.ResponseType.OK:
            S.delete_custom(e); self.sc_load()

    def edit_custom(self, e):
        d = Gtk.Dialog(title="Edit shortcut" if e else "New shortcut", transient_for=self, modal=True)
        area = d.get_content_area(); area.set_spacing(10)
        area.set_margin_start(22); area.set_margin_end(22); area.set_margin_top(18); area.set_margin_bottom(10)
        name = Gtk.Entry(text=e.name if e else "", placeholder_text="Name, e.g. Open terminal here", width_chars=38)
        cmd = Gtk.Entry(text=e.command if e else "", placeholder_text="Command, e.g. gnome-terminal")
        pick = Gtk.Button(label="Choose a program…"); pick.get_style_context().add_class("mm-soft")
        cb = Gtk.Box(spacing=8); cb.pack_start(cmd, True, True, 0); cb.pack_start(pick, False, False, 0)
        state = {"accels": list(e.accels) if e else []}
        key = Gtk.Button(); key.get_style_context().add_class("mm-soft")
        msg = Gtk.Label(xalign=0, wrap=True)

        def show():
            key.set_label(", ".join(S.label(a) for a in state["accels"]) or "Set shortcut…")
        show()

        def grab(_b):
            res = ask_capture(d, name.get_text() or "New shortcut", removable=True)
            if not res:
                return
            if res[0] == "clear":
                state["accels"] = []
            else:
                others = [o for o in S.conflicts(res[1], self.sc_entries, ignore=e)]
                if others and not self.sc_confirm_conflict_simple(res[1], others, d):
                    return
                state["accels"] = [res[1]]
            show()
        key.connect("clicked", grab)

        def choose(_b):
            ch = Gtk.AppChooserDialog(transient_for=d, modal=True, content_type="application/octet-stream")
            ch.get_widget().set_show_all(True)
            if ch.run() == Gtk.ResponseType.OK:
                app = ch.get_app_info()
                if app:
                    cmd.set_text(app.get_commandline().replace("%U", "").replace("%u", "").replace("%F", "").replace("%f", "").strip())
                    if not name.get_text():
                        name.set_text("Open " + app.get_display_name())
            ch.destroy()
        pick.connect("clicked", choose)
        for label, w in (("Name", name), ("Command", cb), ("Shortcut", key)):
            l = Gtk.Label(label=label, xalign=0); l.get_style_context().add_class("dim-label")
            area.pack_start(l, False, False, 0); area.pack_start(w, False, False, 0)
        area.pack_start(msg, False, False, 0)
        d.add_button("Cancel", Gtk.ResponseType.CANCEL); ok = d.add_button("Save", Gtk.ResponseType.OK)
        ok.get_style_context().add_class("mm-primary")
        area.show_all()
        while True:
            if d.run() != Gtk.ResponseType.OK:
                break
            if not name.get_text().strip() or not cmd.get_text().strip():
                msg.set_text("Give it a name and a command."); continue
            if e:
                S.update_custom(e, name.get_text().strip(), cmd.get_text().strip(), state["accels"])
                for o in S.conflicts(state["accels"][0], self.sc_entries, ignore=e) if state["accels"] and getattr(d, "_take", False) else []:
                    S.set_accels(o, [a for a in o.accels if a not in state["accels"]])
            else:
                S.add_custom(name.get_text().strip(), cmd.get_text().strip(), state["accels"])
                for o in S.conflicts(state["accels"][0], self.sc_entries) if state["accels"] and getattr(d, "_take", False) else []:
                    S.set_accels(o, [a for a in o.accels if a not in state["accels"]])
            self.sc_open.add("Custom shortcuts")
            break
        d.destroy(); self.sc_load()

    def sc_confirm_conflict_simple(self, accel, others, parent):
        d = Gtk.MessageDialog(transient_for=parent, modal=True, message_type=Gtk.MessageType.WARNING, text=f"{S.label(accel)} is already used")
        d.format_secondary_text("It belongs to: " + ", ".join(o.name for o in others) + ".\n\nTake it from them, or use it for both (only one will work)?")
        d.add_button("Cancel", Gtk.ResponseType.CANCEL); d.add_button("Use for both", 2); d.add_button("Take it", Gtk.ResponseType.OK)
        r = d.run(); d.destroy()
        parent._take = r == Gtk.ResponseType.OK
        return r in (Gtk.ResponseType.OK, 2)

    # ------------------------------------------------------------ quick guide key
    def set_guide_key(self):
        cur = S.guide_entry()
        res = ask_capture(self, "Quick guide", removable=cur is not None)
        if not res:
            return
        if res[0] == "clear":
            if cur:
                S.delete_custom(cur)
        else:
            others = S.conflicts(res[1], self.sc_entries, ignore=cur)
            if others:
                choice = self.sc_confirm_conflict(res[1], others)
                if not choice:
                    return
                if choice == "move":
                    for o in others:
                        S.set_accels(o, [a for a in o.accels if a != res[1]])
            if cur:
                S.update_custom(cur, cur.name, cur.command, [res[1]])
            else:
                S.add_custom("Shortcut quick guide", S.GUIDE_COMMAND, [res[1]], cid=S.GUIDE_ID)
        self.sc_load()

    def show_guide(self):
        exe = shutil.which("macmint-settings") or os.path.abspath(sys.argv[0])
        subprocess.Popen([exe, "--guide"] if exe.endswith("macmint-settings") else [sys.executable, exe, "--guide"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


class GuideWindow(Gtk.Window):
    """Every shortcut at a glance. Esc, or a click anywhere else, closes it."""
    def __init__(self, app):
        super().__init__(application=app, title="Keyboard shortcuts", decorated=False, skip_taskbar_hint=True)
        install_css()
        self.get_style_context().add_class("sc-guide")
        self.zoom = self.load_zoom()
        self.zcss = Gtk.CssProvider()
        Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), self.zcss, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1)
        self.apply_zoom(rebuild=False)
        self.set_type_hint(Gdk.WindowTypeHint.DIALOG); self.set_keep_above(True); self.set_position(Gtk.WindowPosition.CENTER)
        scr = Gdk.Display.get_default().get_primary_monitor() or Gdk.Display.get_default().get_monitor(0)
        geo = scr.get_geometry()
        self.set_default_size(min(1180, int(geo.width * 0.82)), int(geo.height * 0.80))
        self.entries = [e for e in S.load() if e.accels]
        self.dups = S.duplicates(self.entries)
        self.groups = S.by_group(self.entries)
        self.ncols = 0
        outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin_start=26, margin_end=18, margin_top=14, margin_bottom=6)
        # the title bar: drag it to move the window
        head = Gtk.Box(); t = Gtk.Label(label="Keyboard shortcuts", xalign=0); t.get_style_context().add_class("sc-guide-title")
        h = Gtk.Label(label="Drag the title to move · drag an edge to resize · Ctrl+scroll zooms · Esc closes", xalign=1)
        h.get_style_context().add_class("dim-label")
        zb = Gtk.Box(spacing=0); zb.get_style_context().add_class("linked")
        self.zl = Gtk.Label(label="100%", width_chars=5)
        for txt, fn in (("−", lambda *_: self.set_zoom(self.zoom - 0.1)), ("+", lambda *_: self.set_zoom(self.zoom + 0.1))):
            b = Gtk.Button(label=txt, can_focus=False); b.connect("clicked", fn); zb.pack_start(b, False, False, 0)
            if txt == "−":
                rb = Gtk.Button(can_focus=False); rb.add(self.zl); rb.set_tooltip_text("Back to 100%"); rb.connect("clicked", lambda *_: self.set_zoom(1.0)); zb.pack_start(rb, False, False, 0)
        zb.set_valign(Gtk.Align.CENTER)
        self.zl.set_text(f"{round(self.zoom * 100)}%")
        head.pack_start(t, True, True, 0); head.pack_end(zb, False, False, 0); head.pack_end(h, False, False, 14)
        drag = Gtk.EventBox(); drag.add(head); drag.set_margin_bottom(4)
        drag.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
        drag.connect("button-press-event", lambda w, ev: ev.button == 1 and (self.begin_move_drag(1, int(ev.x_root), int(ev.y_root), ev.time) or True))
        drag.connect("realize", lambda w: w.get_window().set_cursor(Gdk.Cursor.new_from_name(Gdk.Display.get_default(), "move")))
        outer.pack_start(drag, False, False, 0)
        self.sc = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True, overlay_scrolling=False)
        self.holder = Gtk.Box(); self.holder.set_margin_end(14)      # room for the scroll bar, so it never sits on the text
        self.sc.add(self.holder)
        outer.pack_start(self.sc, True, True, 0)
        # edges and a corner grip to resize (the window has no frame of its own)
        E = Gdk.WindowEdge
        def edge(widget, which, cursor):
            eb = Gtk.EventBox(); eb.add(widget); eb.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
            eb.connect("button-press-event", lambda w, ev: ev.button == 1 and (self.begin_resize_drag(which, 1, int(ev.x_root), int(ev.y_root), ev.time) or True))
            eb.connect("realize", lambda w: w.get_window().set_cursor(Gdk.Cursor.new_from_name(Gdk.Display.get_default(), cursor)))
            return eb
        da = Gtk.DrawingArea(); da.set_size_request(16, 16)
        def paint(w, cr):                      # three little diagonal lines, tucked into the corner
            fg = w.get_style_context().get_color(Gtk.StateFlags.NORMAL)
            cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.45); cr.set_line_width(1.4)
            for k in (4, 8, 12):
                cr.move_to(15, 15 - k); cr.line_to(15 - k, 15); cr.stroke()
            return False
        da.connect("draw", paint)
        grip = edge(da, E.SOUTH_EAST, "se-resize")
        grip.set_halign(Gtk.Align.END); grip.set_valign(Gtk.Align.END)
        bottom = edge(Gtk.Box(), E.SOUTH, "s-resize"); bottom.set_size_request(-1, 8)
        right = edge(Gtk.Box(), E.EAST, "e-resize"); right.set_size_request(8, -1)
        left = edge(Gtk.Box(), E.WEST, "w-resize"); left.set_size_request(8, -1)
        foot = Gtk.Box(); foot.pack_start(bottom, True, True, 0); foot.pack_end(grip, False, False, 0)
        outer.pack_start(foot, False, False, 0)
        frame = Gtk.Box(); frame.pack_start(left, False, False, 0); frame.pack_start(outer, True, True, 0); frame.pack_end(right, False, False, 0)
        self.add(frame)
        self.set_resizable(True)
        self.connect("size-allocate", lambda w, a: GLib.idle_add(self.relayout, a.width))
        self.connect("scroll-event", self.on_scroll)
        self.relayout(self.get_default_size()[0])
        self.focused = False
        self.connect("key-press-event", self.on_key)
        self.connect("focus-in-event", self.on_in)
        self.connect("focus-out-event", self.on_out)
        self.show_all()

    ZOOM_FILE = os.path.expanduser("~/.config/macmint/guide.json")

    def load_zoom(self):
        try:
            import json
            return max(0.6, min(2.4, float(json.load(open(self.ZOOM_FILE)).get("zoom", 1.0))))
        except (OSError, ValueError, AttributeError):
            return 1.0

    def apply_zoom(self, rebuild=True):
        z = self.zoom
        self.zcss.load_from_data(f"""
        window.sc-guide label {{ font-size: {13 * z:.1f}px; }}
        window.sc-guide label.sc-cap {{ font-size: {12 * z:.1f}px; }}
        window.sc-guide label.sc-guide-title {{ font-size: {22 * z:.1f}px; }}
        window.sc-guide label.sc-guide-group {{ font-size: {12 * z:.1f}px; }}
        window.sc-guide label.dim-label {{ font-size: {11 * z:.1f}px; }}
        """.encode())
        if hasattr(self, "zl"):
            self.zl.set_text(f"{round(z * 100)}%")
        if rebuild:
            self.ncols = 0
            self.relayout(self.get_allocated_width())

    def set_zoom(self, z):
        z = max(0.6, min(2.4, round(z, 2)))
        if z == self.zoom:
            return
        self.zoom = z; self.apply_zoom()
        try:
            import json
            os.makedirs(os.path.dirname(self.ZOOM_FILE), exist_ok=True); json.dump({"zoom": z}, open(self.ZOOM_FILE, "w"))
        except OSError:
            pass

    def on_scroll(self, w, ev):
        if not ev.state & Gdk.ModifierType.CONTROL_MASK:
            return False
        step = 0
        if ev.direction == Gdk.ScrollDirection.UP:
            step = 1
        elif ev.direction == Gdk.ScrollDirection.DOWN:
            step = -1
        elif ev.direction == Gdk.ScrollDirection.SMOOTH:
            step = -1 if ev.delta_y > 0 else 1 if ev.delta_y < 0 else 0
        if step:
            self.set_zoom(self.zoom + 0.1 * step)
        return True

    def on_key(self, w, ev):
        if ev.keyval == Gdk.KEY_Escape:
            self.destroy(); return True
        if ev.state & Gdk.ModifierType.CONTROL_MASK:
            if ev.keyval in (Gdk.KEY_plus, Gdk.KEY_equal, Gdk.KEY_KP_Add):
                self.set_zoom(self.zoom + 0.1); return True
            if ev.keyval in (Gdk.KEY_minus, Gdk.KEY_KP_Subtract):
                self.set_zoom(self.zoom - 0.1); return True
            if ev.keyval in (Gdk.KEY_0, Gdk.KEY_KP_0):
                self.set_zoom(1.0); return True
        return False

    def relayout(self, width):
        """Columns follow the width of the window (and the zoom), so a wider window fits more on screen."""
        width = width / self.zoom
        n = 3 if width >= 1000 else 2 if width >= 640 else 1
        if n == self.ncols:
            return False
        self.ncols = n
        for c in self.holder.get_children():
            self.holder.remove(c); c.destroy()
        cols = [Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, hexpand=True, valign=Gtk.Align.START) for _ in range(n)]
        total = sum(len(i) + 2 for _g, i in self.groups); done = 0
        for g, items in self.groups:
            k = min(n - 1, int(done * n / max(total, 1)))
            cols[k].pack_start(self.group(g, items, self.dups), False, False, 0)
            done += len(items) + 2
        row = Gtk.Box(spacing=36, homogeneous=True)
        for c in cols:
            row.pack_start(c, True, True, 0)
        self.holder.pack_start(row, True, True, 0); self.holder.show_all()
        return False

    def group(self, name, items, dups):
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=3)
        l = Gtk.Label(label=name.upper(), xalign=0); l.get_style_context().add_class("sc-guide-group"); box.pack_start(l, False, False, 2)
        for e in items:
            r = Gtk.Box(spacing=10)
            n = Gtk.Label(label=e.name, xalign=0, wrap=True, max_width_chars=34, hexpand=True)
            r.pack_start(n, True, True, 0)
            kb = Gtk.Box(spacing=6, valign=Gtk.Align.CENTER)
            for i, a in enumerate(e.accels[:2]):
                if i:
                    kb.pack_start(Gtk.Label(label="/"), False, False, 0)
                kb.pack_start(caps(a), False, False, 0)
            r.pack_end(kb, False, False, 0)
            box.pack_start(r, False, False, 0)
        return box

    def on_in(self, *_):
        GLib.timeout_add(400, lambda: setattr(self, "focused", True) and False)   # ignore focus shuffling while it opens
        return False

    def on_out(self, *_):
        if self.focused:
            GLib.timeout_add(120, self.maybe_close)
        return False

    def maybe_close(self):
        if not self.is_active():
            self.destroy()
        return False


def run_guide():
    """macmint-settings --guide: show the guide; run it again (e.g. press its key again) to hide it."""
    app = Gtk.Application(application_id=os.environ.get("MACMINT_GUIDE_ID", "io.github.macmint.Guide"))
    try:
        app.register(None)
    except GLib.Error:
        pass
    if app.get_is_remote():
        app.activate_action("close", None)
        return 0
    close = Gio.SimpleAction.new("close", None)
    app.add_action(close)
    state = {}
    def activate(a):
        if "w" not in state:
            state["w"] = GuideWindow(a)
            state["w"].connect("destroy", lambda *_: a.quit())
        state["w"].present()
    close.connect("activate", lambda *_: state["w"].destroy() if "w" in state else None)
    app.connect("activate", activate)
    return app.run([])
