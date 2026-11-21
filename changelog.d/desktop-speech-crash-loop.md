---
bump: patch
title: Desktop window no longer reloads in a loop
---
## vi
### Sửa lỗi
- **Cửa sổ desktop không còn tải lại liên tục.** Trình duyệt tích hợp không hỗ trợ nhận dạng giọng nói của trình duyệt, gọi vào đó làm sập trang và app tải lại mãi. Giờ tính năng này được ẩn trong cửa sổ desktop, và nếu trang vẫn sập nhiều lần trong một phút thì app dừng tải lại và hiện nút thử lại.

## en
### Fixed
- **The desktop window no longer reloads in a loop.** Its built-in browser cannot run the browser's speech recognition, and calling it crashed the page, which the app then reloaded forever. The window now hides that API, and if the page still crashes several times in a minute the app stops reloading and shows a retry link.
