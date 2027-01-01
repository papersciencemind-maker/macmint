"""Shortcuts of the MacMint family of apps: the ones inside the apps (fixed), and GlassDeck/Glimmer/Media Deck/SysPulse actions that
can be given a global key (they become ordinary Cinnamon custom shortcuts)."""
import os, shutil

GROUP = "MacMint apps"
GUIDE_CMD = "macmint-settings --guide"
ORDER = ["MacMint", "Peeky", "GlassDeck", "Glimmer", "Lumi", "Media Deck", "SysPulse", "WaveDock"]
# command (first word) -> app
CMD_APP = {"glassdeck": "GlassDeck", "glimmer": "Glimmer", "lumi": "Lumi", "media-deck": "Media Deck", "syspulse": "SysPulse", "wavedock": "WaveDock",
           "macmint-settings": "MacMint", "macmint-shelf": "MacMint", "macmint-board": "MacMint"}

# global actions a key can start: (app, title, command, English tip, Vietnamese tip)
ACTIONS = [
    ("MacMint", "Open / close the Dashboard", "macmint-board --dashboard", "Opens the Dashboard from the top of the screen, also when the island is hidden. Press again to close it.", "Mở Dashboard từ mép trên màn hình, kể cả khi đã ẩn island. Bấm lần nữa để đóng."),
    ("MacMint", "Open / close the Shelf", "macmint-shelf", "A small floating tray: park files on it, go where you need, drag them out again.", "Khay nhỏ nổi trên màn hình: gửi tạm file vào, đi tới nơi cần, rồi kéo ra."),
    ("GlassDeck", "Open / close the panel", "glassdeck --toggle", "Shows or hides the Control Center panel.", "Hiện hoặc ẩn bảng Control Center."),
    ("GlassDeck", "Displays (projector…)", "glassdeck --page display", "Opens the panel on the displays page: mirror, extend, projector.", "Mở bảng ở trang màn hình: nhân bản, mở rộng, máy chiếu."),
    ("GlassDeck", "Color filter on / off", "glassdeck --grayscale", "Turns the screen color filter on or off.", "Bật hoặc tắt bộ lọc màu màn hình."),
    ("GlassDeck", "Grayscale", "glassdeck --filter grayscale", "Shows the screen in black and white.", "Hiển thị màn hình đen trắng."),
    ("GlassDeck", "Red–Green (deuteranomaly) filter", "glassdeck --filter deutan", "Color filter that helps with red–green color blindness (deuteranomaly).", "Bộ lọc màu hỗ trợ mù màu đỏ–lục (deuteranomaly)."),
    ("GlassDeck", "Red–Green (protanomaly) filter", "glassdeck --filter protan", "Color filter that helps with red–green color blindness (protanomaly).", "Bộ lọc màu hỗ trợ mù màu đỏ–lục (protanomaly)."),
    ("GlassDeck", "Blue–Yellow (tritanomaly) filter", "glassdeck --filter tritan", "Color filter that helps with blue–yellow color blindness.", "Bộ lọc màu hỗ trợ mù màu xanh dương–vàng."),
    ("GlassDeck", "CRT monitor filter", "glassdeck --filter crt", "Scan lines and glow of an old monitor, for retro games. Press again to turn it off. GlassDeck keeps the kind you picked last.", "Vạch quét và quầng sáng của màn hình đời cũ, hợp với game retro. Bấm lần nữa để tắt. GlassDeck nhớ kiểu bạn chọn gần nhất."),
    ("GlassDeck", "Night Light", "glassdeck --do night", "Warms the screen colors for the evening. Press again to turn it off.", "Làm màu màn hình ấm hơn vào buổi tối. Bấm lần nữa để tắt."),
    ("GlassDeck", "Dark Mode", "glassdeck --do dark", "Switches the desktop between light and dark.", "Chuyển desktop giữa chế độ sáng và tối."),
    ("GlassDeck", "Screenshot with editor", "glassdeck --snip", "Drag an area, draw on it, then copy, save or pin it on the screen.", "Kéo chọn một vùng, vẽ lên đó, rồi sao chép, lưu hoặc ghim lên màn hình."),
    ("GlassDeck", "Focus (do not disturb)", "glassdeck --do focus", "Silences notifications until you turn it off.", "Tắt thông báo cho đến khi bạn tắt chế độ này."),
    ("GlassDeck", "Keep Awake", "glassdeck --do awake", "Stops the screen from sleeping or locking while it is on.", "Giữ màn hình không ngủ hay khóa khi đang bật."),
    ("Glimmer", "Open search", "glimmer --toggle", "Opens the Spotlight-style search bar; press again to close it.", "Mở thanh tìm kiếm kiểu Spotlight; bấm lần nữa để đóng."),
    ("Media Deck", "Show / hide the widget", "media-deck --toggle", "Shows or hides the now-playing widget.", "Hiện hoặc ẩn widget đang phát nhạc."),
    ("SysPulse", "Open task manager", "syspulse", "Opens SysPulse: processes, performance, startup and services.", "Mở SysPulse: tiến trình, hiệu năng, khởi động và dịch vụ."),
]

# fixed shortcuts inside the apps: (app, title, [accelerators], English tip, Vietnamese tip)
IN_APP = [
    ("MacMint", "Go to a window or workspace by its key", ["z", "x", "c"], "While all windows or all workspaces are showing, each one has a key: Z X C V…, or F1–F12.", "Khi đang xem tất cả cửa sổ hoặc workspace, mỗi ô có một phím: Z X C V…, hoặc F1–F12."),
    ("MacMint", "Touchpad: slide along an edge", ["<Primary>"], "Hold the key and slide one finger along an edge: right volume, left brightness, bottom video, top a row of actions. Turn it on and change it in MacMint Settings > Touchpad.", "Giữ phím rồi vuốt một ngón dọc cạnh: phải là âm lượng, trái là độ sáng, dưới là video, trên là hàng tác vụ. Bật và chỉnh trong MacMint Settings > Touchpad."),
    ("MacMint", "Touchpad: double tap a corner", ["<Primary>"], "Hold the key and tap a corner twice: mute, screenshot, play or pause, next track. Each corner can be changed.", "Giữ phím rồi chạm đúp vào góc: tắt tiếng, chụp màn hình, phát hoặc dừng, bài kế. Mỗi góc đều đổi được."),
    ("MacMint", "Touchpad: magnify the screen", ["<Alt>"], "Hold the key and spread two fingers. The screen stays magnified until you pinch with two fingers.", "Giữ phím rồi mở hai ngón. Màn hình giữ nguyên độ phóng cho tới khi bạn chụm hai ngón lại."),
    ("Peeky", "Preview the selected file in Nemo", ["space"], "Select a file or folder in Nemo and press Space. Right-click the preview for Open with.", "Chọn file hoặc thư mục trong Nemo rồi bấm Space. Chuột phải trong khung xem để Open with."),
    ("Peeky", "Close the preview", ["Escape", "space"], "Esc or Space closes the preview.", "Esc hoặc Space đóng khung xem trước."),
    ("Peeky", "Previous / next file", ["Left", "Right"], "Moves to the file beside, and the selection in Nemo follows.", "Chuyển sang file bên cạnh, ô chọn trong Nemo đi theo."),
    ("Peeky", "File above / below", ["Up", "Down"], "Moves up or down, in the icon grid or the list.", "Chuyển lên hoặc xuống, ở dạng lưới hoặc danh sách."),
    ("Peeky", "Play / pause sound or video", ["p"], "Starts or pauses the sound or video being previewed.", "Phát hoặc tạm dừng nhạc, video đang xem."),
    ("Peeky", "File information", ["i"], "Shows or hides the panel with size, dates and other details of the file.", "Hiện hoặc ẩn bảng thông tin: dung lượng, ngày giờ và các chi tiết khác của file."),
    ("Peeky", "Zoom in", ["<Primary>plus", "<Primary>equal"], "Makes what is shown bigger. Ctrl + mouse wheel works too.", "Phóng to nội dung. Ctrl + lăn chuột cũng được."),
    ("Peeky", "Zoom out", ["<Primary>minus"], "Makes what is shown smaller.", "Thu nhỏ nội dung."),
    ("Peeky", "Zoom back to 100%", ["<Primary>0"], "Back to the normal size.", "Về kích thước bình thường."),
    ("Lumi", "Open a picture", ["<Primary>o"], "Choose a picture to open. You can also drop a file on the window.", "Chọn ảnh để mở. Cũng có thể kéo thả file vào cửa sổ."),
    ("Lumi", "Next picture", ["Right", "Page_Down"], "Shows the next picture in the folder.", "Xem ảnh kế tiếp trong thư mục."),
    ("Lumi", "Previous picture", ["Left", "Page_Up"], "Shows the previous picture in the folder. Backspace does the same.", "Xem ảnh trước đó trong thư mục. Backspace cũng làm vậy."),
    ("Lumi", "First / last picture", ["Home", "End"], "Home jumps to the first picture, End to the last.", "Home nhảy tới ảnh đầu, End nhảy tới ảnh cuối."),
    ("Lumi", "Zoom in", ["plus", "equal"], "Makes the picture bigger. The mouse wheel and pinching work too.", "Phóng to ảnh. Lăn chuột hoặc chụm hai ngón cũng được."),
    ("Lumi", "Zoom out", ["minus"], "Makes the picture smaller.", "Thu nhỏ ảnh."),
    ("Lumi", "Fit to window", ["0"], "Scales the picture to fill the window.", "Co ảnh vừa khung cửa sổ."),
    ("Lumi", "Actual size", ["1"], "Shows the picture at 100%, one picture pixel per screen pixel.", "Xem ảnh ở 100%, một điểm ảnh ứng với một điểm màn hình."),
    ("Lumi", "Full screen", ["f", "F11"], "Fills the screen with the picture; press again, or Esc, to leave.", "Ảnh phủ kín màn hình; bấm lại hoặc Esc để thoát."),
    ("Lumi", "Rotate the view", ["r"], "Turns the picture on screen only. The file is not changed.", "Xoay ảnh trên màn hình thôi. File không bị đổi."),
    ("Lumi", "Show / hide thumbnails", ["t"], "Shows or hides the strip of small pictures at the bottom.", "Hiện hoặc ẩn dải ảnh thu nhỏ ở dưới."),
    ("Lumi", "File details", ["i"], "Shows size, date, camera and other details of the picture.", "Hiện kích thước, ngày, máy ảnh và thông tin khác của ảnh."),
    ("Lumi", "Edit picture", ["e"], "Opens light, color, effects, crop and straighten. The file is never changed.", "Mở chỉnh sáng, màu, hiệu ứng, cắt và chỉnh thẳng. File gốc không bị đổi."),
    ("Lumi", "Mark up", ["m"], "Draw, add text, arrows, blur and stickers on top of the picture.", "Vẽ, thêm chữ, mũi tên, làm mờ và sticker lên ảnh."),
    ("Lumi", "Compare with the original (hold)", ["b"], "While editing, hold it to see the picture as it was. Y shows both side by side.", "Khi chỉnh sửa, giữ phím để xem ảnh gốc. Phím Y xem hai bản cạnh nhau."),
    ("Lumi", "Move to Trash", ["Delete"], "Moves the picture to the Trash after asking.", "Chuyển ảnh vào thùng rác sau khi hỏi."),
    ("Lumi", "Save a copy", ["<Primary>s"], "Writes the edited picture beside the original as name-edited.jpg.", "Lưu ảnh đã chỉnh bên cạnh ảnh gốc, dạng name-edited.jpg."),
    ("Lumi", "Copy picture", ["<Primary>c"], "Copies the picture to the clipboard.", "Chép ảnh vào clipboard."),
    ("Lumi", "Undo / redo (Mark up)", ["<Primary>z", "<Primary><Shift>z"], "Steps back or forward through what you drew.", "Lùi hoặc tiến qua các nét bạn đã vẽ."),
    ("Lumi", "Move the picture (Edit / Mark up, hold)", ["space"], "While editing, cropping or marking up, hold Space and drag to move the picture, as in Photoshop. In the plain viewer Space does nothing.", "Khi chỉnh sửa, cắt hoặc vẽ lên ảnh, giữ Space rồi kéo để dời ảnh, như trong Photoshop. Ở chế độ xem thường thì Space không làm gì."),
    ("Lumi", "Close Lumi", ["Escape", "<Primary>w", "<Primary>q"], "Esc leaves full screen first, then closes the window. Ctrl+W and Ctrl+Q close it too.", "Esc thoát toàn màn hình trước, rồi mới đóng cửa sổ. Ctrl+W và Ctrl+Q cũng đóng cửa sổ."),
    ("Glimmer", "Move through the results", ["Up", "Down"], "Moves the highlight. Tab works too.", "Di chuyển dòng đang chọn. Tab cũng được."),
    ("Glimmer", "Open the highlighted result", ["Return"], "Opens the app, file, window or web search that is highlighted.", "Mở ứng dụng, file, cửa sổ hoặc tìm web đang được chọn."),
    ("Glimmer", "Open result 1, 2, 3… directly", ["F1", "<Primary>1"], "F1…F12 (or Ctrl+1…9) open the result with that number without moving the highlight.", "F1…F12 (hoặc Ctrl+1…9) mở ngay kết quả có số đó mà không cần di chuyển."),
    ("Glimmer", "Clear the search, then close it", ["Escape"], "First press clears what you typed; the next one closes the bar.", "Bấm lần đầu xóa chữ đã gõ; lần sau đóng thanh tìm kiếm."),
    ("GlassDeck", "Screenshot editor: whole screen", ["<Primary>a"], "While choosing the area, selects the whole screen.", "Khi đang chọn vùng chụp, chọn cả màn hình."),
    ("GlassDeck", "Screenshot editor: undo", ["<Primary>z"], "Undoes the last thing you drew on the screenshot.", "Hoàn tác nét vẽ cuối cùng trên ảnh chụp."),
    ("GlassDeck", "Screenshot editor: cancel", ["Escape"], "Leaves the screenshot tool without saving.", "Thoát công cụ chụp mà không lưu."),
    ("SysPulse", "Search processes", ["<Primary>f"], "Jumps to the search box of the Processes tab.", "Nhảy tới ô tìm kiếm ở tab Processes."),
]


def peeky_on():
    """Is Peeky the one Nemo's Space key opens?"""
    service = os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"),
                           "dbus-1", "services", "org.nemo.Preview.service")
    try:
        with open(service) as f:
            return "macmint-preview" in f.read()
    except OSError:
        return False


def installed(app):
    if app == "Peeky":
        return peeky_on()
    return app == "MacMint" or shutil.which(app.lower().replace(" ", "-")) is not None     # MacMint's own actions are always here


def app_of(command):
    first = (command or "").strip().split(" ")[0].rsplit("/", 1)[-1]
    return CMD_APP.get(first)
