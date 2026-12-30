<div align="center">
  <img src=".github/assets/icon-light.png" alt="HiTechCloud Mail" width="128" height="128" />

  <h1>HiTechCloud Mail push</h1>

  <p><a href="README.md">English</a> · <strong>Tiếng Việt</strong></p>

  <p><strong>Báo có thư mới ngay lập tức. Không bao giờ chạm vào nội dung thư.</strong></p>
</div>

> **HiTechCloud Mail** là bản chỉnh sửa của một dự án mã nguồn mở, do [HiTechCloud](https://hitechcloud.vn) đổi thương hiệu theo cùng giấy phép AGPL-3.0-or-later. Dự án gốc và tác giả được ghi trong [NOTICE](NOTICE), các thay đổi trong [CHANGES-HITECHCLOUD.md](CHANGES-HITECHCLOUD.md).

Máy chủ chuyển tiếp thông báo cho HiTechCloud Mail trên [iOS](https://github.com/hitechcloudvn/hitechcloud-mail-ios) và [Android](https://github.com/hitechcloudvn/hitechcloud-mail-android).

> **Chưa vận hành.** Ứng dụng được cài sẵn địa chỉ `push-mail.hitechcloud.vn` nhưng chưa có máy chủ nào chạy ở đó. Trước khi HiTechCloud triển khai, ứng dụng kiểm tra thư mới trong nền.

## Cách hoạt động

1. **Điện thoại nhờ nhà cung cấp theo dõi hộp thư** bằng chính phiên đăng nhập của nó: Gmail qua Google Cloud Pub/Sub, Outlook qua Microsoft Graph.
2. **Nhà cung cấp báo cho máy chủ này** rằng hộp thư có thay đổi. Không có tiêu đề, người gửi hay nội dung.
3. **Máy chủ đánh thức đúng điện thoại** qua APNs (iPhone) hoặc Firebase Cloud Messaging (Android), với một mã ẩn danh cho tài khoản.
4. **Điện thoại tự tải thư mới** thẳng từ Gmail hoặc Outlook và hiện thông báo.

Tài khoản IMAP không có cơ chế này; ứng dụng kiểm tra chúng trong nền.

## Quyền riêng tư

- Không nhận, không lưu nội dung thư.
- Không giữ mã truy cập OAuth: chỉ dùng một lần khi đăng ký để xác nhận chủ tài khoản rồi bỏ.
- Địa chỉ Gmail chỉ được lưu dưới dạng HMAC; thông báo đẩy không bao giờ chứa địa chỉ.
- Mọi dữ liệu lưu trong Redis đều có thời hạn, và nhật ký chỉ ghi một số trường cố định, không có địa chỉ hay mã.

## Phát triển và triển khai

API, biến môi trường, cách chạy trên máy và cách triển khai có trong [README tiếng Anh](README.md#api-v1).

## Giấy phép

AGPL-3.0-or-later ([LICENSE](LICENSE)). Báo lỗ hổng bảo mật theo [SECURITY.md](SECURITY.md); hỗ trợ tại [HiTechCloud Support](https://support.hitechcloud.vn).
