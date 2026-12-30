# Tài liệu kỹ thuật

Tài liệu này dành cho kỹ sư sửa mã hoặc viết phần gọi API. Nguồn chính là mã trong `src/` và [REFERENCE.md](../REFERENCE.md).

## Kiến trúc

Máy chủ là một tập hàm nhận `Request` và trả `Response` theo chuẩn web. Cùng một mã chạy được trên Vercel Functions và trên máy chủ HTTP của Node.

| Lớp | Tệp | Vai trò |
| --- | --- | --- |
| Điểm vào | `api/*.ts`, `selfhost/server.ts` | Mỗi đường dẫn một hàm Vercel, hoặc một máy chủ Node với cùng bảng đường dẫn |
| Ghép nối | `src/production.ts` | Đọc cấu hình, tạo kho, bộ gửi, bộ giới hạn. Dùng lại giữa các lần gọi |
| Xử lý | `src/routes/*.ts` | Kiểm tra đầu vào, xác thực, quyết định đẩy |
| Dữ liệu | `src/store.ts`, `src/coalesce.ts`, `src/kv*.ts` | Bố cục Redis, khung gộp, giao diện kho |
| Gửi | `src/apns.ts`, `src/fcm.ts`, `src/fanout.ts` | Tạo nội dung, gửi song song, xoá thiết bị có mã chết |

Mọi thứ bên ngoài (kho, bộ giới hạn, bộ gửi, `fetch`, khoá công khai của Google, đồng hồ) được đưa vào qua `Deps`. Kiểm thử thay chúng bằng bản giả.

## Bản đồ mã nguồn

Thư mục `src/` có 22 tệp, 2.040 dòng (đếm bằng `cat src/*.ts src/routes/*.ts | wc -l`).

| Tệp | Nhiệm vụ |
| --- | --- |
| `routes/common.ts` | `route()` bắt lỗi và ghi nhật ký, `authenticate()` xác thực thiết bị, `limit()` xét giới hạn |
| `routes/devices.ts` | Tạo, cập nhật, quên thiết bị |
| `routes/accounts.ts` | Gắn và gỡ tài khoản |
| `routes/gmail.ts` | Nhận Pub/Sub: kiểm OIDC, bỏ tín hiệu cũ, gộp, đẩy |
| `routes/graph.ts` | Nhận Graph: bắt tay, thư mới, vòng đời đăng ký |
| `proofs.ts` | Hỏi Google tokeninfo và Microsoft Graph để xác nhận chủ tài khoản |
| `store.ts` | Mọi lần đọc ghi Redis, kèm thời hạn |
| `kv.ts` | Giao diện `Kv` gồm 11 lệnh, và phép so sánh số dài dạng chuỗi |
| `kv-upstash.ts`, `kv-memory.ts` | Bản chạy thật và bản trong bộ nhớ cho kiểm thử |
| `coalesce.ts` | Khung gộp 8 giây |
| `ratelimit.ts` | Ba giới hạn tần suất |
| `apns.ts` | Nội dung đẩy, mã nhà cung cấp ES256, gửi qua HTTP/2 |
| `fcm.ts` | Tin chỉ có dữ liệu, lấy mã truy cập, gửi qua HTTP v1 |
| `fanout.ts` | Gửi tới từng thiết bị, xử lý thiết bị mất hoặc mã chết |
| `validate.ts` | Kiểm dạng từng trường |
| `config.ts`, `deps.ts`, `production.ts` | Cấu hình và ghép nối |
| `crypto.ts`, `http.ts`, `log.ts` | Băm, đọc thân yêu cầu, nhật ký |

## API v1

Mọi thân yêu cầu là JSON. Trần dung lượng: 4 KB, riêng `POST /v1/accounts` 8 KB, hai đường Graph 64 KB. Bản tự vận hành còn chặn thân trên 1 MB ở lớp ngoài. Lỗi chỉ có mã HTTP, thân rỗng.

### Xác thực thiết bị

```http
X-HiTechCloud-Mail-Device: <uuid v4>
Authorization: Bearer <32 byte ngẫu nhiên, base64url, 43 ký tự>
```

Lần `POST /v1/devices` đầu tiên lưu SHA-256 của bí mật. Các lần sau phải gửi đúng bí mật đó. Thiếu hoặc sai dạng thì trả 401, không có thiết bị thì trả 404.

### Các đường dẫn

| Đường dẫn | Thân | Trả lời |
| --- | --- | --- |
| `POST /v1/devices` | iPhone: `apnsToken`, `env`, `gmailMode`. Android: `platform: "fcm"`, `fcmToken` | 204; 400, 401, 413, 429, 501 |
| `DELETE /v1/devices` | Không | 204; 401, 404, 429 |
| `POST /v1/accounts` | Gmail: `provider`, `email`, `accessToken`, `hint`, `expiresAt`, `folders`. Graph: thay `email` bằng `subscriptionId`, `clientState` | Gmail 200 `{"watch"}`, Graph 204; 400, 401, 403, 404, 413, 429, 502 |
| `DELETE /v1/accounts` | `provider` và `email` hoặc `subscriptionId` | 200 `{"remaining","watch"}`; 400, 401, 404, 429 |
| `POST /v1/gmail` | Tin Pub/Sub, có mã OIDC | 204 hoặc 401 |
| `POST /v1/graph` | Lô thông báo, hoặc `?validationToken=` | 202, 200 khi bắt tay, 400, 413 |
| `POST /v1/graph/lifecycle` | Như trên | Như trên |
| `GET /healthz` | Chỉ có trên máy chủ Node | 204 |

### Ràng buộc của từng trường

| Trường | Ràng buộc |
| --- | --- |
| `apnsToken` | 64 đến 200 ký tự hex, số ký tự chẵn |
| `fcmToken` | 32 đến 4096 ký tự trong `A-Z a-z 0-9 _ : -` |
| `env` | `sandbox` hoặc `production` |
| `gmailMode` | `background` hoặc `alert` |
| `accessToken` | 16 đến 6144 ký tự ASCII in được, không khoảng trắng |
| `hint` | 1 đến 128 ký tự ASCII in được, không có `@`, không khoảng trắng |
| `expiresAt` | Mili giây, trong tương lai, không quá 31 ngày |
| `folders` | `inbox` (mặc định) hoặc `all` |
| `subscriptionId` | UUID |
| `clientState` | 16 đến 128 ký tự trong `A-Z a-z 0-9 _ -` |

## Luồng dữ liệu

### Đăng ký tài khoản

1. Xét giới hạn theo IP, rồi xác thực thiết bị.
2. Kiểm dạng các trường, rồi xét giới hạn theo thiết bị.
3. Xác nhận chủ tài khoản:
   - **Gmail:** hỏi Google tokeninfo. `azp` hoặc `aud` phải nằm trong `GOOGLE_CLIENT_IDS`, địa chỉ phải trùng và đã xác minh.
   - **Graph:** đọc `subscriptions/{id}` bằng mã vừa nhận. `notificationUrl` phải là `PUBLIC_BASE_URL/v1/graph`. Với `folders: "all"`, `resource` phải là cả hộp thư.
4. Lưu đăng ký, làm mới hạn của thiết bị. Mã truy cập không được giữ lại.

Mỗi lần hỏi chờ tối đa 5 giây và không theo chuyển hướng. Không hỏi được thì trả 502, bị từ chối thì trả 403.

### Tín hiệu Gmail

1. Kiểm mã OIDC: Google ký bằng RS256, đúng `PUBSUB_AUDIENCE`, đúng `PUBSUB_SERVICE_ACCOUNT`.
2. Đổi địa chỉ thành HMAC, tìm các thiết bị đăng ký còn hạn.
3. `setIfGreater` chỉ nhận `historyId` lớn hơn giá trị đã lưu. Phép so sánh chạy trong Redis nên không bị tranh chấp, và so theo chuỗi số để đúng cả với số lớn hơn 2^53.
4. Mỗi thiết bị xin lượt trong khung gộp.
5. Trả 204 rồi đẩy ở phía sau.

Sau khi xác thực, câu trả lời luôn là 204, kể cả địa chỉ lạ hoặc thân hỏng.

### Tín hiệu Graph

1. Có `validationToken` thì trả lại nguyên văn. Mã rỗng hoặc trên 1 KB trả 400.
2. Mỗi mục phải có `clientState` khớp mã băm đã lưu. So sánh dùng `timingSafeEqual`.
3. Cùng đăng ký và cùng thư chỉ tính một lần trong 10 phút.
4. Đăng ký của Hộp thư đến sinh thông báo có chữ cho từng thư. Đăng ký mọi thư mục sinh lần đánh thức im lặng, có gộp.
5. Trả 202 rồi đẩy ở phía sau.

### Khung gộp

`claim()` trả một trong ba kết quả:

- `'lead'`: khung chưa mở. Đẩy ngay, mở khung 8 giây.
- Một số mili giây: khung đang mở và chưa ai hẹn. Lời gọi này nhận việc đẩy lúc khung đóng.
- `undefined`: đã có lần đẩy hẹn sẵn, bỏ qua.

Khi hết giờ chờ, `reopen()` mở khung mới rồi mới gửi. Khoá hẹn sống thêm 2 giây, để nếu tiến trình chết thì tín hiệu sau vẫn được xử lý.

## Nội dung đẩy

`n.v` là phiên bản, `n.a` là mã ẩn danh của tài khoản.

| Kiểu | Phần n | APNs | FCM |
| --- | --- | --- | --- |
| Thư Outlook mới | `p:"m"`, `m`: mã thư | alert, 10 | HIGH |
| Outlook, mọi thư mục | `p:"f"` | background, 5 | HIGH |
| Gmail, `background` | `p:"g"`, `h`: mã lịch sử | background, 5 | HIGH |
| Gmail, `alert` | `p:"g"`, `h`: mã lịch sử | alert, 10 | Không có |
| Gia hạn | `p:"r"` | background, 5 | NORMAL |

Bản FCM chép các trường trong `n` và đổi hết thành chuỗi. Không có khối `notification`. Cả hai dịch vụ giữ tin tối đa một giờ.

Thiết bị bị xoá khi APNs trả 410 hoặc 400 `BadDeviceToken`, hoặc FCM trả 404 `UNREGISTERED`, 400 `INVALID_ARGUMENT`, 403 `SENDER_ID_MISMATCH`.

## Lưu trữ

Kho duy nhất là Redis.

| Khoá | Nội dung | Thời hạn |
| --- | --- | --- |
| `dev:{deviceId}` | JSON thiết bị: băm bí mật, mã đẩy, môi trường, chế độ | 60 ngày, làm mới khi gọi |
| `dk:{deviceId}` | Tập các đăng ký của thiết bị | 60 ngày, làm mới khi gọi |
| `gm:{hmac}` | Bảng băm: thiết bị → mã ẩn danh, hạn, phạm vi | Hạn dài nhất cộng 1 ngày |
| `gh:{hmac}` | `historyId` gần nhất | 8 ngày, làm mới |
| `gr:{subscriptionId}` | Thiết bị, mã ẩn danh, băm `clientState`, phạm vi | Hạn đăng ký cộng 1 giờ |
| `gn:{hash}` | Dấu đã thấy một thông báo Graph | 10 phút |
| `gw:`, `fw:` | Khung gộp đang mở | 8 giây |
| `gt:`, `ft:` | Đã hẹn một lần đẩy | 10 giây |
| `rl:*` | Bộ đếm giới hạn | Theo khung đếm |

## Mô hình bảo mật

| Người gọi | Bằng chứng | Khi sai |
| --- | --- | --- |
| Ứng dụng | Mã thiết bị và bí mật 32 byte | 401 |
| Pub/Sub | Mã OIDC do Google ký | 401 |
| Graph | `clientState` của từng mục | Bỏ mục đó, vẫn 202 |

- Địa chỉ email chỉ lưu dưới dạng HMAC-SHA256 với `ADDRESS_HMAC_KEY`. Có cả khoá này và dữ liệu Redis thì thử được một địa chỉ có đăng ký hay không.
- IP và mã thiết bị dùng cho bộ đếm cũng được băm có khoá.
- `src/log.ts` là chỗ ghi nhật ký duy nhất của các đường dẫn. Trường ngoài danh sách và giá trị lạ bị bỏ. Lỗi chỉ ghi tên, không ghi câu thông báo. Riêng `selfhost/server.ts` ghi một dòng khởi động có `host` và `port`.
- Mọi câu trả lời có CSP `default-src 'none'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`.
- `clientIp()` đọc `X-Real-IP`, rồi phần đầu của `X-Forwarded-For`. Khi tự vận hành, reverse proxy phải ghi đè hai header này.

Báo lỗ hổng theo [SECURITY.md](../../SECURITY.md).

## Dựng và kiểm thử

```bash
pnpm install --frozen-lockfile
pnpm typecheck     # tsc --noEmit
pnpm test          # vitest run
pnpm build         # ra dist/
```

Dự án yêu cầu Node 24 và pnpm 12.18.0. Bộ kiểm thử có 165 bài trong 11 tệp, chạy không cần mạng: kho trong bộ nhớ, bộ gửi giả, đồng hồ giả, bộ khoá OIDC cục bộ và một máy chủ HTTP/2 cục bộ thay cho Apple.

| Tệp | Số bài | Kiểm |
| --- | --- | --- |
| `folders.test.ts` | 32 | Phạm vi mọi thư mục |
| `fcm.test.ts` | 30 | Android và FCM |
| `accounts.test.ts` | 27 | Đăng ký tài khoản, xác nhận chủ |
| `gmail.test.ts` | 23 | OIDC, tín hiệu cũ, gộp |
| `devices.test.ts` | 15 | Đăng ký thiết bị |
| `graph.test.ts` | 13 | Bắt tay, thông báo, vòng đời |
| `apns.test.ts`, `apns-http2.test.ts` | 14 | Nội dung, mã ES256, HTTP/2 |
| `ratelimit.test.ts` | 5 | Ba giới hạn |
| `config.test.ts`, `logging.test.ts` | 6 | Cấu hình, nhật ký kín |

`selfhost/server.ts` và `kv-upstash.ts` chưa có bài kiểm thử riêng.

## CI và phát hành

| Quy trình | Chạy khi | Việc |
| --- | --- | --- |
| `ci.yml` | Đẩy lên `main`, mở pull request | Kiểm kiểu, kiểm thử, dựng |
| `pr-title.yml` | Mở, sửa pull request | Kiểm tiêu đề theo Conventional Commits |
| `release.yml` | Đẩy thẻ `v*` | Kiểm thử, dựng, đóng gói `.tar.gz` kèm `.sha256`, tạo bản phát hành dạng pre-release |

### Cấu hình

Biến môi trường được đọc một lần trong `loadConfig()`. Danh sách đầy đủ nằm ở phần biến môi trường của [Hướng dẫn sử dụng](HUONG-DAN-SU-DUNG.md). Trên Vercel, `vercel.json` đặt vùng `iad1`, thời gian chạy tối đa 30 giây và các header bảo mật.

## Cách mở rộng

- **Thêm trường cho một yêu cầu:** viết hàm kiểm trong `validate.ts`, dùng trong `routes/`, thêm bài kiểm thử, cập nhật `REFERENCE.md`. Trường mới nên là tuỳ chọn để ứng dụng cũ vẫn chạy.
- **Thêm kiểu đẩy:** viết hàm trả `Push` trong `apns.ts`. FCM tự lấy các trường trong `n`. Ứng dụng phải hiểu giá trị `p` mới.
- **Đổi nơi lưu:** viết lớp theo giao diện `Kv` và `RateLimiter`, rồi thay trong `production.ts`. Lệnh `setIfGreater` và `set` với `nx` phải chạy nguyên tử.
- **Dùng Redis thường:** cần một `RateLimiter` không dựa vào `@upstash/ratelimit`, vì thư viện này dùng cờ script chỉ Upstash hiểu.
- **Đổi API:** sửa cùng lúc phần gọi trong `hitechcloud-mail-desktop-core`. Thay đổi không tương thích phải sang phiên bản đường dẫn mới.

Mỗi thay đổi thêm một dòng vào mục `[Unreleased]` của [CHANGELOG.md](../../CHANGELOG.md). Không thêm thư viện khi chưa trao đổi.

### Lấy thay đổi từ dự án gốc

```bash
git fetch upstream
git merge upstream/main
python3 tools/rebrand/rebrand.py push
pnpm typecheck && pnpm test
python3 tools/rebrand/rebrand.py push --check
```

## Thuật ngữ

| Thuật ngữ | Nghĩa |
| --- | --- |
| APNs | Dịch vụ thông báo đẩy của Apple |
| FCM | Firebase Cloud Messaging, dịch vụ thông báo đẩy của Google |
| Pub/Sub | Dịch vụ hàng đợi tin nhắn của Google Cloud |
| Graph | Bộ API của Microsoft cho Outlook và Microsoft 365 |
| Tín hiệu | Lời báo của nhà cung cấp rằng hộp thư vừa thay đổi |
| Mã ẩn danh (`hint`) | Chuỗi ngẫu nhiên ứng dụng đặt để nhận ra tài khoản |
| Mã lịch sử (`historyId`) | Số tăng dần Gmail gán cho thay đổi của hộp thư |
| `clientState` | Chuỗi bí mật Graph gửi kèm để chứng minh thông báo là thật |
| Đánh thức im lặng | Thông báo không hiện gì, chỉ cho ứng dụng chạy một lúc |
| OAuth | Cách cho ứng dụng truy cập tài khoản mà không đưa mật khẩu |
| OIDC | Chuẩn chứng minh danh tính bằng một mã có chữ ký |
| HMAC | Mã băm có khoá |
| TTL | Thời gian sống của một bản ghi |
| Reverse proxy | Máy chủ đứng trước, nhận HTTPS rồi chuyển vào trong |
