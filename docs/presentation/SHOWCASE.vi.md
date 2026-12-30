<p align="center"><img src="images/banner-vi.png" alt="HiTechCloud Mail push"></p>

# Showcase: HiTechCloud Mail push

[English](SHOWCASE.md) · **Tiếng Việt** · [Về README](../../README.vi.md)

Máy chủ đánh thức điện thoại khi hộp thư thay đổi mà không thấy nội dung thư.

Tải về: [PowerPoint](hitechcloud-mail-push-vi.pptx) · [PDF](hitechcloud-mail-push-vi.pdf)

Bản đầy đủ: [PowerPoint](hitechcloud-mail-push-day-du-vi.pptx) · [PDF](hitechcloud-mail-push-day-du-vi.pdf) · [Catalog](hitechcloud-mail-push-catalog-vi.pdf) · [Sổ tay kỹ thuật](hitechcloud-mail-push-so-tay-ky-thuat-vi.pdf) · [Tài liệu tiếng Việt](../vi/README.md)

## Báo ngay mà vẫn giữ riêng tư

| Trước đây | Với dự án này |
| --- | --- |
| Muốn báo ngay thì máy chủ phải đọc hộp thư | Máy chủ chỉ nhận một mã, không có tiêu đề, người gửi, nội dung |
| Dịch vụ thông báo giữ phiên đăng nhập của bạn | Mã truy cập dùng một lần để xác nhận chủ hộp thư rồi bỏ |
| Địa chỉ email tích lại trong cơ sở dữ liệu | Chỉ lưu HMAC của địa chỉ và có thời hạn |

## Dịch vụ làm gì

<img src="images/features-vi.png" alt="Hai nguồn tín hiệu; Hai đích đến; Kiểm tra người gọi; Gộp tín hiệu dồn; Có giới hạn; Nhật ký kín">

## Từ thay đổi đến thông báo

<img src="images/flow-vi.png" alt="Nhà cung cấp → Máy chủ chuyển tiếp → APNs hoặc FCM → Điện thoại">

## Trong repo

| Thành phần | Nhiệm vụ |
| --- | --- |
| api/, src/routes/ | Mỗi đường dẫn một hàm và phần xử lý |
| src/store.ts | Mọi dữ liệu trong Redis, đều có thời hạn |
| src/apns.ts, src/fcm.ts | Phần gửi tới Apple và Google |
| src/proofs.ts | Xác nhận ứng dụng là chủ tài khoản |
| selfhost/ | Máy chủ Node, Docker Compose và unit systemd |
| docs/REFERENCE.md | API, nội dung gửi, biến môi trường, thiết lập đám mây |

## Tự chạy một máy chủ

1. Tạo khoá APNs và tài khoản Firebase nếu cần Android
2. Tạo topic Pub/Sub và đăng ký đẩy
3. Điền .env theo .env.example
4. Triển khai trên Vercel hoặc bằng selfhost/, rồi thử /healthz và một lần gọi vào /v1/graph

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test     # runs offline
pnpm build

# plain Node 24 server behind a TLS proxy
PORT=8080 HOST=127.0.0.1 pnpm start

# or Docker, with an Upstash store in .env
docker build -f selfhost/Dockerfile -t hitechcloud-mail-push .
docker run -d --env-file .env -p 127.0.0.1:8080:8080 hitechcloud-mail-push
```

## Nên biết trước

- **Docker Compose chưa chạy với Redis thường.** Thư viện giới hạn tần suất cần Upstash, xem [REFERENCE](../REFERENCE.md#self-hosting-hitechcloud)
- **Chưa có máy chủ công khai.** Hiện chưa có gì chạy ở push-mail.hitechcloud.vn
- **Không áp dụng cho IMAP.** Tài khoản IMAP không có tín hiệu để chuyển, ứng dụng tự kiểm tra
- **Nghĩa vụ AGPL.** Chạy bản đã sửa cho người khác thì phải đưa họ mã nguồn
- **Cần tài khoản đám mây.** Bạn tự thiết lập phía Apple, Google Cloud và Firebase

## Xem trước bài giới thiệu

[<img src="images/deck-vi.png" alt="Xem trước bài giới thiệu">](hitechcloud-mail-push-vi.pdf)
