---
bump: patch
title: No stray gestures with a hand on the chin or at the mouth
---
## vi
### Sửa lỗi
- **Không còn cử chỉ nhầm khi chống cằm hay đang ăn.** Khi lòng bàn tay nằm trên mặt, trên cằm hoặc ngay dưới cằm, hoặc từ hai đầu ngón tay trở lên chạm vào mặt, tay đó bị bỏ qua và không kích hoạt cử chỉ nào. Sau khi bỏ tay xuống, cử chỉ vẫn bị chặn thêm 0,35 giây. Có thể tắt bằng khoá cấu hình `face_guard`.

## en
### Fixed
- **No stray gestures while resting the chin or eating.** A hand whose palm is on the face, on the chin or just under it, or with two or more fingertips on the face, is ignored and fires nothing. Gestures stay blocked for 0.35 s after the hand drops away. Turn it off with the `face_guard` config key.
