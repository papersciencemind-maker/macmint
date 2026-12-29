# Làm một theme cho MacMint

Theme (preset) là một bộ giao diện làm sẵn, chọn ở **Settings → Appearance → Theme**. `Horizon` (khóa nội bộ `custom`) là cách dùng
thông thường (thanh menu, dock, mọi cài đặt tự chỉnh). Theme đầu tiên là `Halo` (khóa nội bộ `frame`) (vỏ giao diện: dự án
FrameDeck, đặt cạnh thư mục này).

## Nguyên tắc

- Sáng / Tối / Tự động luôn do MacMint quyết định; theme phải chạy được cả sáng lẫn tối.
- Theme không sửa cấu hình panel, dock hay phím tắt của người dùng theo cách không trả lại được.
  Chọn lại `Horizon` rồi Apply là mọi thứ về như cũ.
- Cài đặt không áp dụng cho theme thì ẩn đi.
- Không chép mã, hình nền, tên hay logo của dự án khác. Chỉ học bố cục, rồi tự viết.
- Phần giao diện mới là một dự án riêng (thư mục, git, deb riêng).

## Các bước

1. **Nghiên cứu**: xem video/ảnh theo từng khung hình, liệt kê từng thành phần, ghi rõ cái nào làm được trên
   Cinnamon X11, cái nào không (ví dụ tự xếp cửa sổ kiểu Hyprland).
2. **Đối chiếu app sẵn có**: GlassDeck (điều khiển), Glimmer (tìm kiếm), Media Deck (nhạc), SysPulse (máy),
   WaveDock (dock), MacMint (GTK, góc cửa sổ, hình nền).
3. **Vỏ giao diện** (nếu cần): tiện ích Cinnamon trong dự án riêng, kèm lệnh `<tên> on|off|palette|status`.
4. **Gắn vào MacMint**:
   - `payload/lib/mmtheme.py`: thêm vào `PRESETS` (kèm chương trình cần có) và `HIDDEN_PAGES`.
   - `bin/macmint-settings`: `draw_preset()` (hình thu nhỏ), `preset_sync()` (ẩn cài đặt thừa).
   - `bin/macmint-apply`: nhận `preset`, tắt phần không dùng, gọi `<tên> on/off`.
   - `payload/i18n/strings.txt`: bản dịch cho chữ mới.
5. **Thử** trong phiên ảo (bên dưới), trên cả Cinnamon 6.6 và 6.8, rồi mới đóng gói bản beta.

## Màu theo hình nền

`framedeck palette` thu nhỏ hình nền còn 64×64, lấy tông màu nổi nhất và độ sáng trung bình (trên 0,55 là
sáng), rồi ghi `~/.config/framedeck/palette.json`. MacMint lấy `gtk_accent` làm màu nhấn cho cửa sổ.

## Thử an toàn

- Xvfb + `dbus-run-session` + HOME tạm + `GSETTINGS_BACKEND=keyfile`; kiểm tra địa chỉ bus trước mọi lệnh
  `gsettings`.
- Trước khi chạy `macmint-apply`: đặt lệnh giả `pkill`, `pgrep`, `wavedock`, `glassdeck`, `glimmer` lên đầu
  `PATH`, nếu không nó sẽ dừng chương trình trong phiên thật.
- Chụp màn hình từng trạng thái; đọc log Cinnamon tìm `JS ERROR`.

## Bẫy đã gặp (Cinnamon)

- Ẩn actor của panel **không** trả lại chỗ: phải `modifyActorParams(panel.actor, {affectsStruts: false})`
  rồi `Main.panelManager.disablePanels()`. Overview và Expo bật lại panel khi đóng.
- Đặt lại vị trí một nhãn bên trong BoxLayout có thể làm bố cục tính lại mãi (tốn CPU). Ô chứa nhãn phải
  không đòi kích thước (`height: 0`, `y_expand`), và đếm số lần gọi khi thử.
- Nút bị dựng lại dưới con trỏ sẽ mất cú bấm: chỉ vẽ lại khi nội dung đổi.
