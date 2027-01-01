# Bảo vệ video bài giảng (HLS mã hoá AES-128 trên Google Drive)

## Cách hoạt động

1. Admin/giảng viên tạo bài giảng bằng link Google Drive (file để "Bất kỳ ai có liên kết" trong lúc xử lý).
2. Backend tải video gốc về ổ tạm, dùng ffmpeg (`ffmpeg-static`) cắt thành các đoạn `VIDEO_HLS_SEGMENT_SECONDS` giây (mặc định 10) và khoá từng đoạn bằng AES-128.
   - Video H.264/AAC chỉ được cắt, không nén lại (nhanh, nhẹ).
   - Định dạng khác (HEVC, MOV iPhone...) được nén lại sang H.264/AAC (chậm hơn).
3. Các đoạn đã khoá được tải lên thư mục riêng của bài trên Google Drive; chìa khoá lưu trong bảng `lesson_video_assets` (chỉ backend đọc được).
4. Học viên xem: trình phát (hls.js) xin vé xem 5 phút gắn tài khoản, gửi vé qua header `X-Video-Token` để lấy danh sách phát, chìa khoá và từng đoạn qua backend. Trình phát tự xin vé mới trong lúc xem.
5. Bài chưa xử lý xong hoặc xử lý lỗi vẫn phát theo cách cũ (backend chuyển tiếp file gốc trên Drive), học viên không bị mất video.

Mỗi lần xử lý một video. Việc đang dở khi backend khởi động lại được tự xử lý lại (tối đa 3 lần). Video gốc tối đa 2 GB.

Bài dùng YouTube không áp dụng (không được phép tải video từ YouTube).

## Cấu hình lần đầu (miễn phí, không cần thẻ)

### 1. Tạo ứng dụng trên Google Cloud

1. Vào https://console.cloud.google.com, tạo project mới.
2. **APIs & Services → Library**: tìm **Google Drive API** → **Enable**.
3. **OAuth consent screen** (Google Auth Platform):
   - User type: **External**. Điền tên ứng dụng và email hỗ trợ.
   - Scopes: thêm `https://www.googleapis.com/auth/drive.file`.
   - **Publish app → In production.** Ở chế độ Testing, mã cấp quyền tự hết hạn sau 7 ngày.
4. **Credentials → Create credentials → OAuth client ID**, loại **Desktop app**. Copy Client ID và Client secret.

### 2. Lấy mã cấp quyền

1. Điền vào `backend/.env`:
   ```
   GOOGLE_DRIVE_CLIENT_ID=...
   GOOGLE_DRIVE_CLIENT_SECRET=...
   ```
2. Chạy `cd backend && npm run drive:auth`.
3. Mở link được in ra, đăng nhập **đúng tài khoản Google chứa video**, bấm Cho phép.
   Google có thể cảnh báo "ứng dụng chưa được xác minh": bấm **Nâng cao → Tiếp tục** (ứng dụng của chính bạn).
4. Copy 2 dòng `GOOGLE_DRIVE_REFRESH_TOKEN` và `GOOGLE_DRIVE_VIDEO_FOLDER_ID` vào `backend/.env`.
   Script đã tạo sẵn thư mục "Your English Voice - Video bài giảng (đã mã hoá)" trong Drive; không xoá hay đổi quyền thư mục này.

### 3. Database và máy chủ

1. Chạy migration `supabase/migrations/20270102090000_lesson_video_assets.sql` trên Supabase.
2. Thêm 4 biến `GOOGLE_DRIVE_*` vào Environment của máy chủ (Render/VPS), khởi động lại backend.
3. Vào **Quản lý bài giảng**: bấm **"Mã hoá lại tất cả video"** để xử lý các bài Drive đang có.

Không đưa refresh token / client secret lên git hay vào tài liệu.

## Vận hành

- Nhãn trạng thái ở danh sách bài giảng: **Chờ mã hoá / Đang mã hoá… / Đã bảo vệ / Lỗi mã hoá / Chưa bảo vệ**.
- Lỗi thường gặp: file gốc chưa để "Bất kỳ ai có liên kết" → bật chia sẻ rồi bấm **"Xử lý lại"** trong khung xem trước bài giảng.
- Khi bài đã **"Đã bảo vệ"**, có thể chuyển file gốc về riêng tư. Nếu sau này cần xử lý lại (đổi tài khoản Drive), phải bật lại chia sẻ file gốc.
- Dung lượng Drive: mỗi video chiếm khoảng gấp đôi (bản gốc + bản đã khoá).

## Đổi sang Google Drive khác (ví dụ của khách hàng)

1. Đăng nhập Google Cloud bằng tài khoản mới (hoặc dùng lại ứng dụng cũ), làm lại bước "Lấy mã cấp quyền" với tài khoản Drive mới.
2. Thay `GOOGLE_DRIVE_REFRESH_TOKEN` và `GOOGLE_DRIVE_VIDEO_FOLDER_ID` (và client ID/secret nếu đổi ứng dụng) trên máy chủ, khởi động lại backend.
3. Đảm bảo các file video gốc vẫn để "Bất kỳ ai có liên kết", rồi bấm **"Mã hoá lại tất cả video"**.
4. Sau khi mọi bài "Đã bảo vệ", xoá thư mục video đã mã hoá cũ trong Drive cũ.
