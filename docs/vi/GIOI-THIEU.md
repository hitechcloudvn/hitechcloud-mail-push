# Giới thiệu HiTechCloud Mail push

HiTechCloud Mail push là máy chủ báo cho iPhone và điện thoại Android biết hộp thư vừa có thay đổi. Điện thoại nhận lời báo rồi tự tải thư từ Gmail hoặc Outlook. Máy chủ không nhận nội dung thư.

> **Chưa có máy chủ công khai.** Ứng dụng HiTechCloud Mail được đặt sẵn địa chỉ `push-mail.hitechcloud.vn`, nhưng theo tài liệu dự án thì chưa có gì chạy ở đó. Trong lúc này ứng dụng tự kiểm tra thư trong nền.

## Máy chủ giải quyết việc gì

Hệ điều hành của điện thoại quyết định khi nào ứng dụng được chạy nền. Nếu chỉ dựa vào đó, thư đến giữa hai lần kiểm tra phải chờ.

Gmail và Microsoft có thể báo ngay khi hộp thư đổi, nhưng chỉ báo được tới một địa chỉ web. Điện thoại không có địa chỉ web, và chỉ được đánh thức qua dịch vụ của Apple (APNs) hoặc Google (FCM). Vì vậy cần một máy chủ ở giữa.

## Cách hoạt động

1. Ứng dụng nhờ Gmail hoặc Microsoft theo dõi hộp thư, bằng phiên đăng nhập nằm trong điện thoại.
2. Khi hộp thư đổi, nhà cung cấp gửi tín hiệu tới máy chủ. Gmail gửi địa chỉ và mã lịch sử. Microsoft gửi mã đăng ký và mã thư.
3. Máy chủ tìm thiết bị đã đăng ký rồi gửi thông báo đẩy qua APNs hoặc FCM.
4. Ứng dụng thức dậy, tự tải thư và hiện người gửi, tiêu đề.

## Dành cho ai

| Bạn là | Máy chủ này giúp gì |
| --- | --- |
| Người dùng HiTechCloud Mail | Khi dịch vụ được mở, thư Gmail và Outlook được báo sớm hơn. Bạn không phải cài gì thêm |
| Người vận hành | Có mã nguồn để chạy trên Vercel hoặc trên máy chủ Node riêng |
| Kỹ sư | Có API nhỏ, có bộ kiểm thử chạy không cần mạng |

## Tính năng

- **Hai nguồn tín hiệu:** Gmail qua Google Cloud Pub/Sub, Outlook.com và Microsoft 365 qua Microsoft Graph.
- **Hai nền tảng nhận:** iPhone và iPad qua APNs, Android qua FCM. Phần Android chỉ bật khi đã cấu hình Firebase.
- **Chọn phạm vi:** chỉ Hộp thư đến, hoặc mọi thư mục.
- **Gộp tín hiệu dồn:** với Gmail và chế độ mọi thư mục, mỗi thiết bị nhận nhiều nhất một lần đẩy trong một khung 8 giây.
- **Giới hạn tần suất:** 10 lần đăng ký mỗi phút cho một IP, 30 lần mỗi ngày cho một thiết bị, 120 lần đẩy mỗi giờ cho một đăng ký.
- **Tự dọn:** mọi bản ghi đều có thời hạn. Mã thiết bị không còn dùng thì bị xoá.

## Máy chủ biết gì về bạn

| Dữ liệu | Có lưu không |
| --- | --- |
| Nội dung, tiêu đề, người gửi | Không bao giờ đi qua máy chủ |
| Địa chỉ Gmail | Chỉ lưu ở dạng HMAC, tức mã băm có khoá |
| Mã truy cập tài khoản (OAuth) | Dùng một lần lúc đăng ký rồi bỏ, không lưu |
| Mã đẩy của điện thoại | Có lưu, hết hạn sau 60 ngày nếu thiết bị không gọi lại |
| Tên thư mục, nhãn | Không gửi, không lưu |

Nhật ký chỉ có tám trường cố định, không có địa chỉ, mã truy cập hay mã định danh.

## Giới hạn

- Chưa có máy chủ công khai. Tài liệu dự án không nêu ngày mở.
- Bản phát hành `v0.1.0-hitechcloud.1` được đánh dấu pre-release. Tài liệu chưa ghi kết quả thử với điện thoại thật.
- Tài khoản IMAP không dùng được báo đẩy, kể cả Gmail kết nối bằng mật khẩu ứng dụng.
- Muốn tự vận hành, bạn cần tài khoản Apple Developer, Google Cloud, Redis và ứng dụng do chính bạn dựng. Ứng dụng có sẵn chỉ gọi `push-mail.hitechcloud.vn`.
- Mẫu Docker Compose đi kèm chưa chạy được với Redis thường. Xem [Hướng dẫn sử dụng](HUONG-DAN-SU-DUNG.md#docker-compose).

## Nguồn gốc, giấy phép và liên hệ

<!-- hitechcloud:keep -->
HiTechCloud Mail push là bản sửa đổi của [Nimbra push](https://github.com/nimbra-mail/push) do Luan Gjokaj và những người đóng góp cho Nimbra phát triển. Các tác giả của Nimbra không làm ra, không bảo trợ và không hỗ trợ bản này.
<!-- /hitechcloud:keep -->

Giấy phép là GNU AGPL phiên bản 3 trở lên. Ai chạy máy chủ như một dịch vụ mạng thì phải cung cấp mã nguồn của bản đang chạy cho người dùng dịch vụ. Xem [LICENSE](../../LICENSE) và [NOTICE](../../NOTICE).

Mã nguồn ở [GitHub](https://github.com/hitechcloudvn/hitechcloud-mail-push). Cần hỗ trợ thì vào <https://support.hitechcloud.vn>. Trang chủ là <https://hitechcloud.vn>.
