---
bump: minor
title: Live HUD home screen with three selectable styles
---
## vi
### Thêm mới
- **Màn hình chính dạng HUD sống.** Hiện các agent đang chạy, mọi nút đều mở tính năng thật (chat, code, camera, tác vụ...).
- **Chọn kiểu màn hình chính trong Cài đặt:** Bảng, Quỹ đạo, Mạng, Tắt.
- **Mã QR ghép điện thoại ngay trên màn hình đăng nhập.** Chỉ hiện khi mở từ chính máy chủ.
- **Ô chọn model có mục "Khác..."** để gõ tên model bất kỳ, thêm chế độ "Toàn quyền".
- **Workspace: đổi tên và xóa phiên** ngay trên thẻ phiên, có hỏi xác nhận trước khi xóa.
- **Workspace: lệnh riêng cho từng dự án,** bấm một lần là chạy, kết quả hiện ở thẻ terminal.
- **Workspace: chọn nhánh đích khi gộp,** mặc định là nhánh hiện tại.
- **Workspace: chọn mức suy nghĩ** (thấp, vừa, cao, tối đa) cho model hỗ trợ.
- **Workspace: đính kèm ảnh** bằng dán, kéo thả hoặc chọn tệp, có ảnh xem trước và nút bỏ.
- **Workspace: nút Commit, Push và Mở PR** cho phiên chạy trong worktree. Push luôn hỏi trước, Mở PR chỉ hiện khi máy có GitHub CLI.
- **Workspace: hoàn tác một lượt.** Trước mỗi lượt của tác tử, worktree được chụp lại; mỗi lượt có nút "Quay về trước lượt này" (hỏi lại kèm danh sách tệp ngắn) và "Thay đổi của lượt này". Không bao giờ đụng tới tệp bị bỏ qua như node_modules hay .env, và không hoàn tác được khi phiên đang chạy.
- **Workspace: terminal tương tác thật cho từng phiên,** mở ngay trong thư mục worktree (PowerShell trên Windows, shell mặc định trên Linux/macOS). Mở nhiều terminal, đổi kích thước, mất mạng thì tự nối lại và giữ nguyên màn hình, có nút Khởi động lại và Tắt. Chỉ chủ máy mới mở được; thiết bị ghép đôi không có quyền này. Trên Windows cần cài pywinpty.
- **Workspace: duyệt từng công cụ ở chế độ An toàn.** Với Claude Code, mỗi lệnh, sửa file hay truy cập web rủi ro hiện thẻ duyệt có tên công cụ, lệnh hoặc đường dẫn và bản xem trước ngắn; lượt chạy chờ bạn chọn Duyệt, Từ chối hoặc "Luôn cho phép trong phiên này" (chỉ cho loại đó, chỉ trong phiên đó). Không ai trả lời trong 10 phút thì tự từ chối, máy chủ khởi động lại thì các yêu cầu đang chờ bị từ chối. Danh sách phiên có huy hiệu đếm số yêu cầu chờ. Chỉ chủ máy được quyết định.
- **Codex ở chế độ An toàn chạy chỉ đọc,** vì Codex chưa có kênh duyệt từng công cụ ổn định; chú thích trên ô chọn quyền nói rõ điều này.

### Sửa lỗi
- **Nút "Về màn hình đăng nhập" mở đúng màn hình đăng nhập.**
- **Thiết bị, điện thoại và camera mở đúng bảng,** không còn báo "chưa tải xong".

### Cải thiện
- Bỏ tên cũ trên giao diện, chỉ còn Lunax.
- Chế độ "Giám sát" đổi tên thành "An toàn", kèm chú thích rõ việc gì bị từ chối.
- **README viết lại từ đầu, có ảnh chụp màn hình thật** của màn hình chính, workspace và màn hình đăng nhập.
- **Các tệp phát hành giờ mang tên Lunax:** `Lunax-Setup.exe`, `Lunax-macOS.dmg` và APK Android `Lunax-*-android.apk`. Liên kết tải trong tài liệu và lệnh cài một dòng đã đổi theo.

### Bảo mật
- **Mã QR đăng nhập chỉ trả về cho yêu cầu loopback trực tiếp.** Yêu cầu qua proxy, tunnel, LAN hoặc khác site không nhận được token.
- **Token truy cập chỉ trả về khi trình duyệt mở bằng localhost hoặc 127.0.0.1.** Chặn trang lạ trỏ tên miền về máy này để lấy token.

## en
### Added
- **Live HUD home screen.** Shows the agents running now, and every button opens a real feature (chat, code, camera, tasks...).
- **Pick the home style in Settings:** Panel, Orbit, Net, Off.
- **Phone pairing QR on the login screen.** Shown only when opened on the server machine itself.
- **The model picker has an "Other..." entry** for typing any model name, plus a "Full access" mode.
- **Workspace: rename and delete sessions** from the session card, with a confirm before deleting.
- **Workspace: per-project scripts** that run with one click, output in the terminal tab.
- **Workspace: pick the merge target branch,** defaulting to the current branch.
- **Workspace: reasoning effort picker** (low, medium, high, max) for models that support it.
- **Workspace: image attachments** by paste, drag and drop or file picker, with removable previews.
- **Workspace: Commit, Push and Open PR buttons** for worktree sessions. Push always asks first; Open PR shows only when GitHub CLI is installed.
- **Workspace: revert a turn.** Before each agent turn the worktree is snapshotted; every turn gets "Revert to before this turn" (with a short file list to confirm) and "Changes in this turn". Ignored files like node_modules and .env are never touched, and a running session cannot be reverted.
- **Workspace: a real interactive terminal per session,** opened in the worktree folder (PowerShell on Windows, the default shell on Linux and macOS). Several terminals at once, resize, auto reconnect that keeps the screen, plus Restart and Kill buttons. Only the owner can open one; paired devices cannot. Windows needs pywinpty.
- **Workspace: per-tool approval in Safe mode.** With Claude Code, each risky command, file edit or web call shows an approval card with the tool name, the command or path and a short preview; the turn waits for Approve, Deny or "Always allow in this session" (that kind only, that session only). No answer in 10 minutes means deny, and a server restart denies pending requests. The session list shows a count badge. Only the owner can decide.
- **Codex runs read-only in Safe mode,** because Codex has no stable per-tool approval channel yet; the permission picker tooltip says so.

### Fixed
- **The "Go to login screen" button opens the real login screen.**
- **Devices, phone and camera open the right panel** instead of saying "not loaded yet".

### Improved
- Old names removed from the interface; it says Lunax everywhere.
- The "Supervised" mode is now called "Safe", with a tooltip saying what gets refused.
- **README rewritten from scratch, with real screenshots** of the home screen, the workspace and the login screen.
- **Release files are now named Lunax:** `Lunax-Setup.exe`, `Lunax-macOS.dmg` and the Android APK `Lunax-*-android.apk`. Download links in the docs and the one-line installers follow the new names.

### Security
- **The login QR is returned only to direct loopback requests.** Requests through a proxy, tunnel, LAN or another site get no token.
- **The access token is handed out only when the browser opens the app as localhost or 127.0.0.1.** This blocks a foreign site pointing its domain at this machine to grab the token.
