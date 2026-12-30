# PIXEL CLASH – chơi online (Render)

Thư mục này gồm:
- `server.js` – server Node.js (WebSocket) ghép 2 người chơi vào phòng bằng mã 4 chữ cái
- `public/index.html` – chính là game (đã có nút "🌐 Chơi online")
- `package.json`, `render.yaml` – cấu hình để deploy lên Render

## Chạy thử trên máy
```
npm install
npm start
```
Mở http://localhost:3000 ở 2 tab trình duyệt: tab 1 bấm "Chơi online" → "Tạo phòng", tab 2 nhập mã → "Vào phòng".

## Đưa lên Render
1. Tạo repo GitHub mới, đẩy toàn bộ thư mục này lên (không cần đẩy `node_modules`).
2. Vào https://render.com → **New +** → **Web Service** → chọn repo vừa tạo.
   (Hoặc **New + → Blueprint** để Render tự đọc `render.yaml`.)
3. Nếu tạo tay: Runtime **Node**, Build Command `npm install`, Start Command `node server.js`, Instance Type **Free**.
4. Bấm **Create Web Service**, chờ deploy xong. Render cấp địa chỉ dạng `https://pixel-clash-xxxx.onrender.com`.
5. Hai người cùng mở địa chỉ đó. Một người tạo phòng, gửi mã 4 chữ cho người kia.

## Lưu ý
- Gói Free của Render sẽ "ngủ" khi không ai truy cập ~15 phút; lần mở đầu có thể chờ ~30–60 giây.
- Cách hoạt động: máy người tạo phòng (host) chạy toàn bộ trận đấu, máy người vào (khách) gửi phím lên và nhận hình ảnh trận đấu về.
  Vì vậy host chơi không có độ trễ, còn khách sẽ trễ bằng ping (thường 50–150 ms). Nên để người có mạng tốt hơn làm host.
- Cài đặt trận (số hiệp, thời gian, hồi năng lượng) lấy theo máy host. Phím bấm của mỗi người theo cài đặt riêng của họ.
- Trong trận online không có nút tạm dừng. Bấm ESC để rời trận.
- Ai thoát thì phòng đóng; host sẽ quay lại màn chờ nếu khách thoát.

## Lưu dữ liệu trên MongoDB Atlas
Tài khoản, coin, trang phục và thành tích được lưu trong database `pixelclash`, collection `users`.
1. Atlas → **Database Access**: tạo user (quyền đọc/ghi).
2. Atlas → **Network Access**: thêm `0.0.0.0/0` (Render gói Free không có IP cố định).
3. Atlas → **Connect → Drivers**: chép chuỗi kết nối, thay `<db_password>` bằng mật khẩu.
4. Render → service → **Environment**: thêm `MONGODB_URI` = chuỗi đó. Không ghi chuỗi này vào mã nguồn hay đưa lên GitHub.

Chạy trên máy: `MONGODB_URI="mongodb+srv://..." npm start`
