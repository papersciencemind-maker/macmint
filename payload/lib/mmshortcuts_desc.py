"""One or two plain sentences for each shortcut: what it does and how it behaves (English, and Vietnamese)."""
import os
import re

PREF = os.path.expanduser("~/.config/macmint/language")


def language():
    try:
        return open(PREF).read().strip() or "en"
    except OSError:
        return "en"


# key: (English, Tiếng Việt)
D = {
    # ---- windows
    "close": ("Closes the active window. The program may ask to save first.", "Đóng cửa sổ đang dùng. Chương trình có thể hỏi lưu trước khi đóng."),
    "minimize": ("Hides the active window in the taskbar. Click its button in the taskbar to bring it back.", "Thu cửa sổ đang dùng xuống thanh tác vụ. Bấm nút của nó trên thanh tác vụ để mở lại."),
    "maximize": ("Makes the active window fill the whole screen.", "Phóng to cửa sổ đang dùng ra toàn màn hình."),
    "unmaximize": ("Gives a maximized window back its previous size.", "Trả cửa sổ đang phóng to về kích thước trước đó."),
    "toggle-maximized": ("Maximizes the window, or restores it if it is already maximized.", "Phóng to cửa sổ, hoặc thu về cỡ cũ nếu đang phóng to."),
    "maximize-horizontally": ("Stretches the window to the full width of the screen, keeping its height.", "Kéo cửa sổ giãn hết chiều ngang màn hình, giữ nguyên chiều cao."),
    "maximize-vertically": ("Stretches the window to the full height of the screen, keeping its width.", "Kéo cửa sổ giãn hết chiều cao màn hình, giữ nguyên chiều ngang."),
    "toggle-fullscreen": ("Fullscreen on or off: the window covers everything, panels included.", "Bật/tắt toàn màn hình: cửa sổ phủ kín, kể cả thanh panel."),
    "toggle-shaded": ("Rolls the window up so only its title bar shows; press again to unroll.", "Cuộn cửa sổ lại chỉ còn thanh tiêu đề; bấm lần nữa để mở ra."),
    "toggle-above": ("Keeps the window on top of all others (“always on top”), or turns that off.", "Giữ cửa sổ luôn nằm trên mọi cửa sổ khác (“always on top”), hoặc tắt chế độ đó."),
    "toggle-on-all-workspaces": ("Shows the window on every workspace, or only on this one.", "Hiện cửa sổ trên mọi workspace, hoặc chỉ ở workspace này."),
    "begin-move": ("Starts moving the window with the arrow keys; press Enter to finish.", "Bắt đầu dời cửa sổ bằng phím mũi tên; bấm Enter để xong."),
    "begin-resize": ("Starts resizing the window with the arrow keys; press Enter to finish.", "Bắt đầu đổi cỡ cửa sổ bằng phím mũi tên; bấm Enter để xong."),
    "activate-window-menu": ("Opens the window’s title-bar menu (move, resize, always on top…) from the keyboard.", "Mở menu của thanh tiêu đề cửa sổ (di chuyển, đổi cỡ, luôn ở trên…) bằng bàn phím."),
    "raise": ("Brings the window in front of the others.", "Đưa cửa sổ lên trước các cửa sổ khác."),
    "lower": ("Sends the window behind the others.", "Đẩy cửa sổ ra sau các cửa sổ khác."),
    "raise-or-lower": ("Brings the window to the front if something covers it, otherwise sends it back.", "Đưa cửa sổ lên trước nếu đang bị che, nếu không thì đẩy ra sau."),
    "increase-opacity": ("Makes the active window a little more solid.", "Làm cửa sổ đang dùng đặc hơn một chút."),
    "decrease-opacity": ("Makes the active window a little more see-through.", "Làm cửa sổ đang dùng trong suốt hơn một chút."),
    "show-desktop": ("Hides every window to show the desktop; press again to bring them back.", "Ẩn mọi cửa sổ để thấy màn hình nền; bấm lần nữa để hiện lại."),
    "panel-run-dialog": ("Opens a small box where you type a command or program name and press Enter to run it.", "Mở hộp nhỏ để gõ lệnh hoặc tên chương trình rồi Enter để chạy."),
    "toggle-recording": ("Starts or stops recording a video of your screen.", "Bắt đầu hoặc dừng quay video màn hình."),
    "rotate-monitor": ("Rotates the built-in screen by 90°, handy on tablets and 2-in-1 laptops.", "Xoay màn hình trong máy 90°, tiện cho máy tính bảng và laptop 2 trong 1."),
    "switch-monitor": ("Cycles through screen layouts: mirror, extend, single screen…", "Chuyển vòng qua các kiểu hiển thị: nhân bản, mở rộng, một màn hình…"),
    # ---- tiling and placing
    "push-tile-left": ("Snaps the window to the left half. Press other arrows to step to a corner or back to its free size.", "Dán cửa sổ vào nửa trái màn hình. Bấm các mũi tên khác để chuyển sang góc hoặc trở về cỡ tự do."),
    "push-tile-right": ("Snaps the window to the right half. Press other arrows to step to a corner or back to its free size.", "Dán cửa sổ vào nửa phải màn hình. Bấm các mũi tên khác để chuyển sang góc hoặc trở về cỡ tự do."),
    "push-tile-up": ("Snaps the window to the top half; from a left or right half it goes to the upper corner.", "Dán cửa sổ vào nửa trên; từ nửa trái hoặc phải thì lên góc trên."),
    "push-tile-down": ("Snaps the window to the bottom half; from a left or right half it goes to the lower corner. Down from the top half restores it.", "Dán cửa sổ vào nửa dưới; từ nửa trái hoặc phải thì xuống góc dưới. Bấm xuống từ nửa trên thì trả về cỡ cũ."),
    "move-to-center": ("Moves the window to the middle of the screen without resizing it.", "Dời cửa sổ vào giữa màn hình, không đổi cỡ."),
    "move-to-side-n": ("Moves the window against the top edge of the screen.", "Dời cửa sổ sát mép trên màn hình."),
    "move-to-side-s": ("Moves the window against the bottom edge of the screen.", "Dời cửa sổ sát mép dưới màn hình."),
    "move-to-side-e": ("Moves the window against the right edge of the screen.", "Dời cửa sổ sát mép phải màn hình."),
    "move-to-side-w": ("Moves the window against the left edge of the screen.", "Dời cửa sổ sát mép trái màn hình."),
    "move-to-corner-nw": ("Moves the window into the top-left corner.", "Dời cửa sổ vào góc trên bên trái."),
    "move-to-corner-ne": ("Moves the window into the top-right corner.", "Dời cửa sổ vào góc trên bên phải."),
    "move-to-corner-sw": ("Moves the window into the bottom-left corner.", "Dời cửa sổ vào góc dưới bên trái."),
    "move-to-corner-se": ("Moves the window into the bottom-right corner.", "Dời cửa sổ vào góc dưới bên phải."),
    "move-to-monitor-left": ("Sends the window to the screen on your left.", "Chuyển cửa sổ sang màn hình bên trái."),
    "move-to-monitor-right": ("Sends the window to the screen on your right.", "Chuyển cửa sổ sang màn hình bên phải."),
    "move-to-monitor-up": ("Sends the window to the screen above.", "Chuyển cửa sổ sang màn hình phía trên."),
    "move-to-monitor-down": ("Sends the window to the screen below.", "Chuyển cửa sổ sang màn hình phía dưới."),
    # ---- switching
    "switch-windows": ("Alt+Tab: shows all open windows; keep holding Alt and press Tab to pick one, or Q to close it.", "Alt+Tab: hiện mọi cửa sổ đang mở; giữ Alt và bấm Tab để chọn, bấm Q để đóng cửa sổ đang chọn."),
    "switch-windows-backward": ("Like Alt+Tab but moving the other way through the list.", "Giống Alt+Tab nhưng đi ngược chiều trong danh sách."),
    "switch-group": ("Cycles through the windows of the same program (for example several browser windows).", "Chuyển vòng qua các cửa sổ cùng một chương trình (ví dụ nhiều cửa sổ trình duyệt)."),
    "switch-group-backward": ("Cycles through windows of the same program, the other way round.", "Chuyển vòng qua các cửa sổ cùng chương trình, theo chiều ngược lại."),
    "switch-panels": ("Moves the keyboard focus between the panels (taskbar, menu bar) and your windows.", "Chuyển tiêu điểm bàn phím giữa các panel (thanh tác vụ, thanh menu) và cửa sổ."),
    "switch-panels-backward": ("Same as above, the other direction.", "Như trên, theo chiều ngược lại."),
    "switch-input-source": ("Switches to the next keyboard layout or input method (for example English ↔ Vietnamese).", "Chuyển sang bộ gõ/bố cục bàn phím kế tiếp (ví dụ Anh ↔ Việt)."),
    "switch-input-source-backward": ("Switches to the previous keyboard layout or input method.", "Chuyển về bộ gõ/bố cục bàn phím trước đó."),
    "tab-popup-select": ("Chooses the highlighted window in the Alt+Tab list.", "Chọn cửa sổ đang sáng trong danh sách Alt+Tab."),
    "tab-popup-cancel": ("Closes the Alt+Tab list without switching.", "Đóng danh sách Alt+Tab mà không chuyển cửa sổ."),
    # ---- workspaces
    "switch-to-workspace-left": ("Goes to the workspace on the left.", "Chuyển sang workspace bên trái."),
    "switch-to-workspace-right": ("Goes to the workspace on the right.", "Chuyển sang workspace bên phải."),
    "switch-to-workspace-up": ("Goes to the workspace above.", "Chuyển sang workspace phía trên."),
    "switch-to-workspace-down": ("Goes to the workspace below.", "Chuyển sang workspace phía dưới."),
    "move-to-workspace-left": ("Sends the window to the workspace on the left and follows it there.", "Đưa cửa sổ sang workspace bên trái."),
    "move-to-workspace-right": ("Sends the window to the workspace on the right.", "Đưa cửa sổ sang workspace bên phải."),
    "move-to-workspace-up": ("Sends the window to the workspace above.", "Đưa cửa sổ sang workspace phía trên."),
    "move-to-workspace-down": ("Sends the window to the workspace below.", "Đưa cửa sổ sang workspace phía dưới."),
    "move-to-workspace-new": ("Creates a new workspace and moves the window into it.", "Tạo workspace mới và chuyển cửa sổ vào đó."),
    # ---- media keys / system
    "volume-up": ("Raises the system volume.", "Tăng âm lượng hệ thống."),
    "volume-down": ("Lowers the system volume.", "Giảm âm lượng hệ thống."),
    "volume-mute": ("Mutes or unmutes all sound.", "Tắt hoặc bật lại toàn bộ âm thanh."),
    "volume-up-quiet": ("Raises the volume without playing the feedback beep.", "Tăng âm lượng mà không phát tiếng bíp phản hồi."),
    "volume-down-quiet": ("Lowers the volume without playing the feedback beep.", "Giảm âm lượng mà không phát tiếng bíp phản hồi."),
    "mute-quiet": ("Mutes or unmutes without the feedback beep.", "Tắt/bật tiếng mà không phát tiếng bíp phản hồi."),
    "mic-mute": ("Mutes or unmutes the microphone.", "Tắt hoặc bật lại micro."),
    "play": ("Plays or pauses the current song or video in the media player.", "Phát hoặc tạm dừng bài hát/video đang chạy."),
    "pause": ("Pauses playback.", "Tạm dừng phát."),
    "stop": ("Stops playback.", "Dừng phát."),
    "next": ("Skips to the next track.", "Chuyển sang bài kế tiếp."),
    "previous": ("Goes back to the previous track.", "Quay lại bài trước."),
    "audio-forward": ("Skips forward inside the current track.", "Tua tới trong bài đang phát."),
    "audio-rewind": ("Skips back inside the current track.", "Tua lùi trong bài đang phát."),
    "audio-repeat": ("Cycles the repeat mode (off, one, all).", "Đổi chế độ lặp (tắt, một bài, tất cả)."),
    "audio-random": ("Turns shuffle on or off.", "Bật hoặc tắt phát ngẫu nhiên."),
    "eject": ("Ejects the disc from the optical drive.", "Đẩy đĩa ra khỏi ổ đĩa quang."),
    "screen-brightness-up": ("Makes the display brighter.", "Tăng độ sáng màn hình."),
    "screen-brightness-down": ("Makes the display dimmer.", "Giảm độ sáng màn hình."),
    "kbd-brightness-up": ("Makes the keyboard backlight brighter.", "Tăng độ sáng đèn nền bàn phím."),
    "kbd-brightness-down": ("Makes the keyboard backlight dimmer.", "Giảm độ sáng đèn nền bàn phím."),
    "kbd-brightness-toggle": ("Turns the keyboard backlight on or off.", "Bật hoặc tắt đèn nền bàn phím."),
    "touchpad-toggle": ("Turns the touchpad on or off, useful when you use a mouse.", "Bật hoặc tắt bàn di chuột, tiện khi dùng chuột rời."),
    "touchpad-on": ("Turns the touchpad on.", "Bật bàn di chuột."),
    "touchpad-off": ("Turns the touchpad off.", "Tắt bàn di chuột."),
    "screensaver": ("Locks the screen. You need your password to get back in.", "Khóa màn hình. Cần mật khẩu để vào lại."),
    "logout": ("Opens the log-out prompt to end your session.", "Mở hộp thoại đăng xuất để kết thúc phiên làm việc."),
    "shutdown": ("Opens the shut-down prompt.", "Mở hộp thoại tắt máy."),
    "suspend": ("Puts the computer to sleep. Press a key to wake it.", "Cho máy ngủ. Bấm phím bất kỳ để đánh thức."),
    "hibernate": ("Saves everything to disk and powers off; your session comes back on next start.", "Lưu mọi thứ ra đĩa rồi tắt nguồn; phiên làm việc trở lại ở lần bật sau."),
    "restart-cinnamon": ("Restarts the desktop shell (panels, menus) without closing your programs. Use it when the desktop freezes or glitches.", "Khởi động lại phần giao diện desktop (panel, menu) mà không đóng chương trình. Dùng khi desktop bị đơ hay lỗi hiển thị."),
    "battery": ("Shows the battery status.", "Hiện tình trạng pin."),
    "video-rotation-lock": ("Locks or unlocks automatic screen rotation.", "Khóa hoặc mở khóa tự xoay màn hình."),
    "screenreader": ("Turns the screen reader (spoken description of the screen) on or off.", "Bật hoặc tắt trình đọc màn hình (đọc to nội dung trên màn hình)."),
    "on-screen-keyboard": ("Shows or hides the on-screen keyboard.", "Hiện hoặc ẩn bàn phím ảo trên màn hình."),
    "increase-text-size": ("Makes text bigger everywhere.", "Làm chữ to hơn trên toàn hệ thống."),
    "decrease-text-size": ("Makes text smaller everywhere.", "Làm chữ nhỏ hơn trên toàn hệ thống."),
    "toggle-contrast": ("Switches high-contrast mode on or off.", "Bật hoặc tắt chế độ tương phản cao."),
    # ---- screenshots
    "screenshot": ("Takes a picture of the whole screen and saves it in Pictures.", "Chụp toàn màn hình và lưu vào thư mục Pictures."),
    "window-screenshot": ("Takes a picture of the active window only.", "Chụp riêng cửa sổ đang dùng."),
    "area-screenshot": ("Lets you drag a rectangle and takes a picture of that area.", "Cho kéo chọn một vùng hình chữ nhật rồi chụp vùng đó."),
    "screenshot-clip": ("Screenshot of the whole screen, copied to the clipboard instead of saved.", "Chụp toàn màn hình và chép vào clipboard thay vì lưu file."),
    "window-screenshot-clip": ("Screenshot of the active window, copied to the clipboard.", "Chụp cửa sổ đang dùng và chép vào clipboard."),
    "area-screenshot-clip": ("Screenshot of a dragged area, copied to the clipboard.", "Chụp vùng kéo chọn và chép vào clipboard."),
    # ---- launchers
    "terminal": ("Opens a terminal window.", "Mở cửa sổ terminal."),
    "www": ("Opens your default web browser.", "Mở trình duyệt web mặc định."),
    "email": ("Opens your default email program.", "Mở chương trình email mặc định."),
    "home": ("Opens your Home folder in the file manager.", "Mở thư mục Home trong trình quản lý file."),
    "search": ("Opens the search tool.", "Mở công cụ tìm kiếm."),
    "calculator": ("Opens the calculator.", "Mở máy tính."),
    "media": ("Opens your default media player.", "Mở trình phát nhạc/video mặc định."),
    "help": ("Opens the help browser.", "Mở trình xem hướng dẫn."),
    # ---- cinnamon
    "show-desklets": ("Brings desklets (little widgets on the desktop) above your windows for a moment.", "Đưa các desklet (tiện ích nhỏ trên màn hình nền) lên trên cửa sổ trong chốc lát."),
    "looking-glass-keybinding": ("Opens Looking Glass, Cinnamon’s developer console. Not needed for everyday use.", "Mở Looking Glass, bảng điều khiển dành cho lập trình viên của Cinnamon. Dùng thường ngày không cần tới."),
    "magnifier-zoom-in": ("Zooms the screen magnifier in.", "Phóng to kính lúp màn hình."),
    "magnifier-zoom-out": ("Zooms the screen magnifier out.", "Thu nhỏ kính lúp màn hình."),
    "magnifier-zoom-reset": ("Puts the screen magnifier back to normal size (1×).", "Đưa kính lúp màn hình về cỡ bình thường (1×)."),
    "pointer-next-monitor": ("Jumps the mouse pointer to the next screen.", "Nhảy con trỏ chuột sang màn hình kế tiếp."),
    "pointer-previous-monitor": ("Jumps the mouse pointer to the previous screen.", "Nhảy con trỏ chuột về màn hình trước."),
}

_PAT = [
    (r"switch-to-workspace-(\d+)", ("Goes to workspace {0}.", "Chuyển sang workspace {0}.")),
    (r"move-to-workspace-(\d+)", ("Sends the window to workspace {0}.", "Đưa cửa sổ sang workspace {0}.")),
    (r"switch-input-source-(\d+)", ("Switches to input source number {0} in your list (counting from 0).", "Chuyển sang bộ gõ số {0} trong danh sách (đếm từ 0).")),
]


def describe(entry):
    """The tooltip text for an Entry, in the interface language (English where there is no translation)."""
    vi = language() == "vi"
    if entry.kind in ("app", "template") and entry.tip[0]:
        return entry.tip[1] if vi else entry.tip[0]
    if entry.kind == "custom" and entry.command.strip() == "macmint-settings --guide":
        return "Mở bảng hướng dẫn nhanh liệt kê mọi phím tắt." if vi else "Opens the quick guide window listing every shortcut."
    if entry.kind == "custom":
        base = ("Runs: " + entry.command) if entry.command else ""
        return ("Chạy lệnh: " + entry.command) if vi and entry.command else base
    k = entry.key
    d = D.get(k)
    if d is None:
        for pat, txt in _PAT:
            m = re.fullmatch(pat, k)
            if m:
                d = (txt[0].format(*m.groups()), txt[1].format(*m.groups())); break
    if d is None:
        return ""
    return d[1] if vi else d[0]
