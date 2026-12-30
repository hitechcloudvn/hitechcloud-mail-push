<p align="center"><img src="docs/presentation/images/banner-vi.png" alt="HiTechCloud Mail push: Máy chủ đánh thức điện thoại khi hộp thư thay đổi mà không thấy nội dung thư"></p>

# HiTechCloud Mail push

[English](README.md) · **Tiếng Việt**

Gmail và Outlook báo được là hộp thư có thay đổi, nhưng không gọi thẳng tới ứng dụng trên điện thoại. Dịch vụ TypeScript này nhận tín hiệu đó rồi đánh thức đúng iPhone hoặc máy Android, và điện thoại tự tải thư. **Dịch vụ chưa vận hành:** các ứng dụng HiTechCloud Mail vẫn kiểm tra thư trong nền cho tới khi có máy chủ được triển khai.

**Showcase**: [tính năng, luồng xử lý, thành phần](docs/presentation/SHOWCASE.vi.md) · **Bài giới thiệu**: [PowerPoint](docs/presentation/hitechcloud-mail-push-vi.pptx), [PDF](docs/presentation/hitechcloud-mail-push-vi.pdf)

**Tài liệu tiếng Việt**: [mục lục](docs/vi/README.md) · [giới thiệu](docs/vi/GIOI-THIEU.md) · [cài đặt và vận hành](docs/vi/HUONG-DAN-SU-DUNG.md) · [kỹ thuật](docs/vi/KY-THUAT.md)

**Bản đầy đủ**: [PowerPoint](docs/presentation/hitechcloud-mail-push-day-du-vi.pptx), [PDF](docs/presentation/hitechcloud-mail-push-day-du-vi.pdf) · [Catalog](docs/presentation/hitechcloud-mail-push-catalog-vi.pdf) · [Sổ tay kỹ thuật](docs/presentation/hitechcloud-mail-push-so-tay-ky-thuat-vi.pdf)

<p align="center"><img src="docs/presentation/images/features-vi.png" alt="Dịch vụ làm gì: Hai nguồn tín hiệu; Hai đích đến; Kiểm tra người gọi; Gộp tín hiệu dồn; Có giới hạn; Nhật ký kín"></p>

## Cách hoạt động

<p align="center"><img src="docs/presentation/images/flow-vi.png" alt="Nhà cung cấp → Máy chủ chuyển tiếp → APNs hoặc FCM → Điện thoại"></p>

## Nguồn gốc

> **HiTechCloud Mail** là bản chỉnh sửa của một dự án mã nguồn mở, do [HiTechCloud](https://hitechcloud.vn) đổi thương hiệu theo cùng giấy phép AGPL-3.0-or-later. Dự án gốc và tác giả được ghi trong [NOTICE](NOTICE), các thay đổi trong [CHANGES-HITECHCLOUD.md](CHANGES-HITECHCLOUD.md).

## Máy chủ biết những gì

- **Không có thư.** Tín hiệu của Gmail gồm địa chỉ và mã lịch sử, của Graph gồm mã đăng ký và mã thư. Điện thoại tự tải thư bằng kết nối của nó.
- **Không giữ mã OAuth.** Lúc đăng ký, ứng dụng gửi mã truy cập một lần để chứng minh là chủ tài khoản. Mã này không được lưu, không vào nhật ký.
- **Không giữ địa chỉ.** Địa chỉ Gmail lưu dưới dạng HMAC. Thông báo đẩy mang một mã ẩn danh, máy chủ từ chối mã có ký tự `@`.
- **Dữ liệu nào cũng hết hạn.** Mọi bản ghi trong Redis đều có thời hạn.
- **Nhật ký** chỉ có các trường cố định, không có địa chỉ, mã truy cập hay mã định danh.

Tài khoản IMAP không có tín hiệu để nghe. Ứng dụng kiểm tra chúng trong nền.

## Các đường dẫn

| Đường dẫn | Mục đích |
| --- | --- |
| `POST`, `DELETE /v1/devices` | Đăng ký, cập nhật hoặc quên một thiết bị |
| `POST`, `DELETE /v1/accounts` | Đăng ký địa chỉ Gmail hoặc subscription Graph cho thiết bị |
| `POST /v1/gmail` | Nhận tín hiệu Pub/Sub, xác thực bằng OIDC |
| `POST /v1/graph`, `/v1/graph/lifecycle` | Nhận thông báo từ Microsoft Graph |
| `GET /healthz` | Trả 204 trên máy chủ tự vận hành |

Nội dung yêu cầu, câu trả lời, dữ liệu đẩy, cách gộp và giới hạn nằm trong [docs/REFERENCE.md](docs/REFERENCE.md#api-v1) (tiếng Anh).

## Biến môi trường

| Biến | Dùng cho |
| --- | --- |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_TOPIC`, `APNS_PRIVATE_KEY` | Thông báo đẩy của Apple |
| `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` | Thông báo Android, đặt cả ba hoặc bỏ cả ba |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis |
| `ADDRESS_HMAC_KEY` | Ít nhất 32 ký tự ngẫu nhiên |
| `GOOGLE_CLIENT_IDS`, `PUBSUB_AUDIENCE`, `PUBSUB_SERVICE_ACCOUNT` | Đăng ký Gmail và Pub/Sub |
| `PUBLIC_BASE_URL` | Địa chỉ công khai của máy chủ, không có dấu `/` ở cuối |

Không commit khoá riêng. [docs/REFERENCE.md](docs/REFERENCE.md#environment) giải thích từng biến.

## Phát triển

```bash
pnpm install
pnpm typecheck
pnpm test
```

Bộ kiểm thử chạy không cần mạng, dùng kho trong bộ nhớ và phần gửi giả.

## Triển khai

- **Vercel:** tạo dự án từ repo này kèm tích hợp Upstash Redis. Xem [Deploy](docs/REFERENCE.md#deploy).
- **Máy chủ của bạn:** `pnpm build`, rồi `PORT=8080 HOST=127.0.0.1 pnpm start` sau một reverse proxy có TLS, hoặc Docker với `selfhost/Dockerfile` và kho Upstash. Mẫu Docker Compose chưa chạy được với Redis thường. Xem [Self-hosting](docs/REFERENCE.md#self-hosting-hitechcloud).
- **Tài khoản đám mây:** lệnh thiết lập [Pub/Sub](docs/REFERENCE.md#google-cloud-pubsub-setup) và [Firebase](docs/REFERENCE.md#firebase-android-setup).

## Đóng góp

[CONTRIBUTING.md](CONTRIBUTING.md) mô tả cách làm việc. Báo lỗ hổng bảo mật riêng theo [SECURITY.md](SECURITY.md). Câu hỏi gửi tới [HiTechCloud Support](https://support.hitechcloud.vn).

## Giấy phép

GNU Affero General Public License v3.0 trở lên ([LICENSE](LICENSE)). Các phiên bản phát hành trước khi đổi giấy phép dùng MIT ([docs/license-history/MIT-LICENSE.txt](docs/license-history/MIT-LICENSE.txt)). Nếu bạn chạy bản đã sửa dưới dạng dịch vụ mạng, hãy cung cấp mã nguồn cho người dùng theo cùng giấy phép.

## Tài liệu dự án

[Giấy phép](LICENSE) · [Thông báo pháp lý](NOTICE) · [Chính sách bảo mật](SECURITY.md) · [Đóng góp](CONTRIBUTING.md) · [Quy tắc ứng xử](CODE_OF_CONDUCT.md) · [Hỗ trợ](SUPPORT.md) · [Nhật ký thay đổi](CHANGELOG.md)
