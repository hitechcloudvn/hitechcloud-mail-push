# Hướng dẫn cài đặt và vận hành

Tài liệu này dành cho người vận hành. Người dùng ứng dụng thư không phải làm gì với máy chủ này.

## Trước khi bắt đầu

Bạn cần có:

- Tài khoản Apple Developer và một khoá APNs (tệp `.p8`), nếu phục vụ iPhone.
- Dự án Google Cloud có bật Pub/Sub, nếu phục vụ Gmail.
- Mã OAuth client mà ứng dụng dùng để đăng nhập Google.
- Dự án Firebase, nếu phục vụ Android.
- Một kho Upstash Redis.
- Tên miền có HTTPS.
- Ứng dụng HiTechCloud Mail do chính bạn dựng, nếu không chạy ở địa chỉ mặc định.

Hai điều hay bị bỏ sót:

1. **Địa chỉ máy chủ nằm cố định trong ứng dụng.** Lõi thư chỉ chấp nhận `push-mail.hitechcloud.vn`. Dùng tên miền khác thì phải sửa danh sách này trong [hitechcloud-mail-desktop-core](https://github.com/hitechcloudvn/hitechcloud-mail-desktop-core) và địa chỉ trong mã ứng dụng, rồi dựng lại.
2. **Khoá APNs chỉ gửi được tới ứng dụng của cùng nhóm Apple.** `APNS_TOPIC` phải là mã gói của ứng dụng đó.

## Bước 1: tạo khoá APNs

1. Đăng nhập trang Apple Developer, vào mục khoá và tạo một khoá có quyền Apple Push Notifications service.
2. Tải tệp `.p8`. Apple chỉ cho tải một lần.
3. Ghi lại mã khoá (`APNS_KEY_ID`) và mã nhóm (`APNS_TEAM_ID`).

## Bước 2: thiết lập Pub/Sub cho Gmail

Pub/Sub là dịch vụ hàng đợi tin nhắn của Google Cloud. Gmail phát tín hiệu vào một topic, Pub/Sub gọi máy chủ của bạn.

```bash
PROJECT=<mã dự án>
PROJECT_NUMBER=<số dự án>
PUBLIC_BASE_URL=https://push.example.com
INVOKER=hitechcloud-mail-push-invoker@$PROJECT.iam.gserviceaccount.com

gcloud services enable pubsub.googleapis.com --project $PROJECT

# topic và quyền phát của Gmail
gcloud pubsub topics create gmail-push --project $PROJECT
gcloud pubsub topics add-iam-policy-binding gmail-push --project $PROJECT \
  --member serviceAccount:gmail-api-push@system.gserviceaccount.com \
  --role roles/pubsub.publisher

# tài khoản dùng để gọi máy chủ, không tạo khoá cho tài khoản này
gcloud iam service-accounts create hitechcloud-mail-push-invoker --project $PROJECT
gcloud iam service-accounts add-iam-policy-binding $INVOKER --project $PROJECT \
  --member serviceAccount:service-$PROJECT_NUMBER@gcp-sa-pubsub.iam.gserviceaccount.com \
  --role roles/iam.serviceAccountTokenCreator

# đăng ký đẩy
gcloud pubsub subscriptions create gmail-push-relay --project $PROJECT \
  --topic gmail-push \
  --push-endpoint $PUBLIC_BASE_URL/v1/gmail \
  --push-auth-service-account $INVOKER \
  --push-auth-token-audience $PUBLIC_BASE_URL/v1/gmail \
  --ack-deadline 10 \
  --expiration-period never
```

## Bước 3: thiết lập Firebase cho Android

Bỏ qua bước này nếu chỉ phục vụ iPhone. Dùng đúng dự án Firebase mà ứng dụng Android được cấu hình.

```bash
PROJECT=<mã dự án Firebase>
SENDER=hitechcloud-mail-push-fcm@$PROJECT.iam.gserviceaccount.com

gcloud services enable fcm.googleapis.com --project $PROJECT
gcloud iam service-accounts create hitechcloud-mail-push-fcm --project $PROJECT
gcloud projects add-iam-policy-binding $PROJECT \
  --member serviceAccount:$SENDER --role roles/firebasecloudmessaging.admin

# đưa khoá thẳng vào Vercel, không ghi ra đĩa
gcloud iam service-accounts keys create /dev/stdout --iam-account $SENDER \
  | jq -r .private_key | vercel env add FCM_PRIVATE_KEY production --sensitive
```

## Bước 4: điền biến môi trường

Mẫu nằm trong [.env.example](../../.env.example).

| Biến | Bắt buộc | Giá trị |
| --- | --- | --- |
| `APNS_KEY_ID` | Có | Mã khoá APNs |
| `APNS_TEAM_ID` | Có | Mã nhóm Apple Developer |
| `APNS_TOPIC` | Có | Mã gói ứng dụng, mặc định của HiTechCloud Mail là `vn.hitechcloud.mail` |
| `APNS_PRIVATE_KEY` | Có | Nội dung tệp `.p8`, xuống dòng có thể viết `\n` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Có | Địa chỉ và mã Upstash Redis. Tên `UPSTASH_REDIS_REST_URL` và `_TOKEN` cũng được |
| `ADDRESS_HMAC_KEY` | Có | Ít nhất 32 ký tự ngẫu nhiên, tạo bằng `openssl rand -base64 48` |
| `GOOGLE_CLIENT_IDS` | Có | Các OAuth client được phép, cách nhau bằng dấu phẩy. Gồm cả client của Android |
| `PUBSUB_AUDIENCE` | Có | `PUBLIC_BASE_URL/v1/gmail` |
| `PUBSUB_SERVICE_ACCOUNT` | Có | Email tài khoản gọi ở bước 2 |
| `PUBLIC_BASE_URL` | Có | Địa chỉ công khai, bắt đầu bằng `https://`, không có `/` ở cuối |
| `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` | Không | Đặt cả ba để bật Android, bỏ cả ba để tắt. Đặt thiếu thì máy chủ báo lỗi cấu hình |
| `PORT`, `HOST` | Không | Chỉ cho máy chủ Node. Mặc định `8080` và `127.0.0.1` |

Mã nguồn đòi đủ mười một biến bắt buộc, kể cả khi bạn chỉ dùng một nguồn tín hiệu. Không đưa giá trị thật vào kho mã.

## Bước 5: triển khai

### Vercel

1. Tạo dự án từ kho mã, chọn Framework Preset là **Other**, gắn tên miền.
2. Thêm tích hợp Upstash Redis. Tích hợp này tự đặt `KV_REST_API_URL` và `KV_REST_API_TOKEN`.
3. Điền các biến còn lại. Đánh dấu Sensitive cho `APNS_PRIVATE_KEY`, `FCM_PRIVATE_KEY` và `ADDRESS_HMAC_KEY`.
4. Đẩy lên nhánh `main`.

Tệp `vercel.json` đặt vùng chạy là `iad1` và thời gian chạy tối đa 30 giây. Nên đặt kho Upstash gần vùng này.

### Node trên máy chủ của bạn

Cần Node 24 và pnpm.

```bash
pnpm install --frozen-lockfile
pnpm build
# nạp các biến môi trường, rồi:
PORT=8080 HOST=127.0.0.1 pnpm start
```

Hoặc dùng gói đã dựng trên [trang phát hành](https://github.com/hitechcloudvn/hitechcloud-mail-push/releases): giải nén, chạy `pnpm install --prod` rồi `node dist/selfhost/server.js`.

### systemd

Mẫu dịch vụ ở [selfhost/hitechcloud-mail-push.service](../../selfhost/hitechcloud-mail-push.service).

1. Đặt mã ở `/opt/hitechcloud-mail-push` và tạo người dùng hệ thống `hitechcloud-mail-push`.
2. Chạy `pnpm install --frozen-lockfile`, `pnpm build`, rồi `pnpm prune --prod`. Phải cài đủ thư viện trước khi dựng, vì bước dựng cần TypeScript.
3. Ghi biến vào `/etc/hitechcloud-mail-push.env`, đặt quyền `0600`.
4. Kiểm tra `/usr/bin/node` là Node 24. Khác thì sửa dòng `ExecStart`.
5. Chép tệp dịch vụ vào `/etc/systemd/system/`, rồi chạy `systemctl daemon-reload` và `systemctl enable --now hitechcloud-mail-push`.

### Reverse proxy

Máy chủ Node chỉ nói HTTP, nên phải có một máy chủ đứng trước nhận HTTPS. Máy chủ này phải ghi đè header `X-Real-IP` bằng IP thật của người gọi. Ví dụ với nginx (minh hoạ, chưa có trong kho mã):

```nginx
location / {
  proxy_pass http://127.0.0.1:8080;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $remote_addr;
}
```

Thiếu header này, mọi người dùng chung một bộ đếm 10 lần đăng ký mỗi phút. Giữ nguyên giá trị do người gọi gửi thì họ né được giới hạn.

### Docker Compose

Kho mã có mẫu `selfhost/docker-compose.yml` gồm máy chủ, một lớp REST và Redis 7.

> **Mẫu này cần sửa trước khi dùng.** Thư viện `@upstash/ratelimit` 2.2.2 gửi kèm cờ `allow-key-locking` mà chỉ Upstash hiểu. Khi thử cùng đoạn script trên Redis 7.0.15, Redis trả lỗi `Unexpected flag in script shebang: allow-key-locking`. Khi đó `/v1/devices` và `/v1/accounts` trả 500. Lớp REST trong mẫu không lọc cờ này.

Cách tránh lỗi này là dùng Upstash và chỉ chạy máy chủ trong Docker, bằng `selfhost/Dockerfile`. Lệnh dưới viết theo Dockerfile, chưa được chạy thử khi soạn tài liệu này:

```bash
docker build -f selfhost/Dockerfile -t hitechcloud-mail-push .
docker run -d --env-file .env -p 127.0.0.1:8080:8080 hitechcloud-mail-push
```

Lưu ý: `--env-file` của Docker giữ nguyên dấu nháy, nên viết giá trị khoá riêng trên một dòng với `\n` và không có dấu nháy bao ngoài.

## Bước 6: kiểm tra

```bash
# tiến trình còn sống (chỉ có trên máy chủ Node)
curl -i https://push.example.com/healthz
# 204

# cấu hình đọc được
curl -i -X POST 'https://push.example.com/v1/graph?validationToken=ok'
# 200, thân là: ok

# đường Pub/Sub từ chối người lạ
curl -i -X POST https://push.example.com/v1/gmail -d '{}'
# 401
```

`/healthz` trả 204 cả khi thiếu biến môi trường. Vì vậy hãy luôn chạy thêm lệnh thứ hai. Nếu lệnh thứ hai trả 500 thì cấu hình sai.

Thử thêm một lần đăng ký để chắc Redis hoạt động. Lệnh dưới dùng mã giả nên không gửi được thông báo nào, và xoá thiết bị ngay sau đó:

```bash
B=https://push.example.com
ID=$(node -e 'console.log(crypto.randomUUID())')
SECRET=$(node -e 'console.log(require("crypto").randomBytes(32).toString("base64url"))')
TOKEN=$(openssl rand -hex 32)

curl -i -X POST $B/v1/devices \
  -H "X-HiTechCloud-Mail-Device: $ID" -H "Authorization: Bearer $SECRET" \
  -d "{\"apnsToken\":\"$TOKEN\",\"env\":\"production\",\"gmailMode\":\"background\"}"
# 204

curl -i -X DELETE $B/v1/devices \
  -H "X-HiTechCloud-Mail-Device: $ID" -H "Authorization: Bearer $SECRET"
# 204
```

## Vận hành hằng ngày

### Đọc nhật ký

Mỗi dòng là một mục JSON.

| Sự kiện (event) | Ghi khi | Kết quả (outcome) thường gặp |
| --- | --- | --- |
| `request` | Mỗi lời gọi vào một đường dẫn | `status.<mã>`, `error.<tên lỗi>` |
| `push` | Xong một đợt gửi | `ok`, `partial`, kèm `count` và `ms` |
| `apns`, `fcm` | Một lần gửi bị từ chối hoặc lỗi | `status.<mã>`, kèm `apnsReason` hoặc `fcmError` |
| `gmail` | Tín hiệu bị bỏ hoặc hẹn lại | `stale`, `coalesced`, `trailing`, `rate_limited` |
| `graph` | Như trên, cho Outlook | `client_state_mismatch`, `coalesced`, `trailing`, `rate_limited` |
| `device_forgotten` | Xoá thiết bị vì mã không còn dùng | `dead_token` |
| `config` | Cấu hình thiếu hoặc sai | `error.ConfigError` |

Lệnh lọc, dùng với dịch vụ systemd:

```bash
# lỗi gửi tới Apple, đếm theo lý do
journalctl -u hitechcloud-mail-push -o cat \
  | jq -rR 'fromjson? | select(.event=="apns") | .apnsReason // .outcome' \
  | sort | uniq -c

# số lần trả lời theo đường dẫn và mã
journalctl -u hitechcloud-mail-push -o cat \
  | jq -rR 'fromjson? | select(.event=="request") | .route+" "+.outcome' \
  | sort | uniq -c
```

### Nên theo dõi

- Dòng `request` có `outcome` bắt đầu bằng `error.` hoặc là `status.500`.
- `apnsReason` và `fcmError` mới xuất hiện.
- Số dòng `rate_limited` tăng bất thường.
- Hạn chứng chỉ HTTPS và đồng hồ của máy chủ. Mã OIDC chỉ được lệch giờ 30 giây.

### Đổi khoá

| Khoá | Ảnh hưởng | Cách làm |
| --- | --- | --- |
| `APNS_PRIVATE_KEY` | Không mất đăng ký | Tạo khoá mới, đổi cả `APNS_KEY_ID`, triển khai, rồi thu hồi khoá cũ |
| `FCM_PRIVATE_KEY` | Không mất đăng ký | Tạo khoá mới, triển khai, rồi xoá khoá cũ |
| `ADDRESS_HMAC_KEY` | Mọi đăng ký Gmail mất tác dụng tới khi ứng dụng đăng ký lại | Chỉ đổi khi nghi bị lộ |
| `KV_REST_API_TOKEN` | Không mất dữ liệu nếu vẫn dùng kho cũ | Đổi ở Upstash rồi triển khai ngay |

### Nâng cấp

1. Đọc [CHANGELOG.md](../../CHANGELOG.md).
2. Chạy `pnpm typecheck` và `pnpm test`.
3. Dựng lại và khởi động lại dịch vụ. Trạng thái nằm trong Redis nên không mất đăng ký.
4. Chạy lại phần kiểm tra ở bước 6.

### Sao lưu

Không bắt buộc sao lưu Redis. Nếu mất dữ liệu, thông báo ngừng cho tới khi ứng dụng đăng ký lại.

## Xử lý lỗi

### Đường dẫn `/v1` nào cũng trả 500

| Nhật ký ghi | Nguyên nhân | Cách xử lý |
| --- | --- | --- |
| `config`, `error.ConfigError` | Thiếu biến, `ADDRESS_HMAC_KEY` dưới 32 ký tự, `PUBLIC_BASE_URL` không phải https, hoặc chỉ đặt một phần ba biến FCM | So từng biến với `.env.example`. Nhật ký không nêu tên biến bị thiếu |
| `request`, `error.UpstashError` | Redis từ chối lệnh hoặc sai mã | Kiểm hai biến `KV_`. Nếu dùng Redis thường, xem [Docker Compose](#docker-compose) |
| `request`, `error.TypeError` | Không kết nối được tới Redis | Kiểm mạng từ máy chủ tới địa chỉ Redis |

### Điện thoại không nhận được thông báo

1. Kiểm loại tài khoản. IMAP không có báo đẩy.
2. Tìm dòng `request` có `route` là `gmail` hoặc `graph`. Không có thì tín hiệu chưa tới, kiểm Pub/Sub hoặc đăng ký Graph.
3. `gmail` trả `status.401`: so `PUBSUB_AUDIENCE` và `PUBSUB_SERVICE_ACCOUNT` với đăng ký Pub/Sub.
4. Có `client_state_mismatch`: ứng dụng cần đăng ký lại tài khoản.
5. Có `apnsReason`: `BadTopic` là sai `APNS_TOPIC`; `InvalidProviderToken` là sai mã khoá, mã nhóm hoặc khoá; `BadDeviceToken` là sai môi trường sandbox hay production, thiết bị sẽ bị xoá.
6. Có `fcm` với `not_configured`: đặt đủ ba biến FCM.
7. Mọi dòng đều `ok` mà điện thoại vẫn im: iOS có thể trì hoãn hoặc bỏ lần đánh thức im lặng.

### Đăng ký bị từ chối

| Mã | Nguyên nhân thường gặp | Cách xử lý |
| --- | --- | --- |
| 401 | Bí mật thiết bị không khớp | Ứng dụng tạo mã và bí mật mới rồi đăng ký lại |
| 403 | OAuth client chưa có trong `GOOGLE_CLIENT_IDS` | Thêm client rồi triển khai lại |
| 403 | `PUBLIC_BASE_URL` khác địa chỉ trong đăng ký Graph | Đặt đúng địa chỉ công khai |
| 404 | Thiết bị chưa đăng ký hoặc đã hết hạn 60 ngày | Gọi `POST /v1/devices` trước |
| 429 | Vượt giới hạn, hoặc proxy không gửi `X-Real-IP` | Kiểm reverse proxy, chờ rồi thử lại |
| 501 | Android nhưng máy chủ chưa có FCM | Đặt đủ ba biến FCM |
| 502 | Google hoặc Microsoft không trả lời trong 5 giây | Thử lại, kiểm đường mạng ra ngoài |

## Câu hỏi thường gặp

**Khi nào HiTechCloud mở máy chủ công khai?** Tài liệu dự án không nêu ngày. Hiện ứng dụng tự kiểm tra thư trong nền.

**Có chạy nhiều tiến trình cùng lúc được không?** Được. Trạng thái nằm trong Redis. Mã truy cập và kết nối tới Apple được giữ riêng trong từng tiến trình.

**Vì sao máy chủ trả 204 cho địa chỉ Gmail không có đăng ký?** Để người gọi không dò được địa chỉ nào đã đăng ký, và để Pub/Sub không gửi lại.

**Ứng dụng trên máy tính có dùng máy chủ này không?** Không. Máy chủ chỉ phục vụ iPhone và Android.

**Tôi sửa mã rồi chạy cho khách hàng thì sao?** Theo AGPL, bạn phải cung cấp mã nguồn của bản đang chạy cho người dùng dịch vụ.

**Có thử được khi chưa có khoá không?** Có. `pnpm test` chạy toàn bộ kiểm thử mà không cần mạng hay khoá.
