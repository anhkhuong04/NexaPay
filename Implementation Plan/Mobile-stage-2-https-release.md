# NexPay · Giai đoạn 2 Android

## Phạm vi

- Sửa **Back to wallet** để về tab Wallet khi liên kết thanh toán được mở từ một màn khác. Giữ hợp đồng kiểm tra origin và UUID của checkout theo FR-MOB03, US-08 và ADR-005 D-M08.
- Dùng cấu hình HTTPS và package `vn.nexapay.mobile` cho bản phát hành Android theo D-M09. Hệ điều hành mở link HTTPS `/pay/{ref}` bằng App Links sau khi xác minh chứng thư ký.
- Dùng PostgreSQL mới và hợp đồng Mobile Auth hiện hành thuộc FR-MOB01. Bảo toàn session Web, CSRF và ghi sổ khi xác nhận thanh toán.

## Môi trường thử nghiệm HTTPS

NexPay hiện chưa có tên miền và hosting được cấp quyền. Compose [HTTPS preview](../infra/compose.https-preview.yaml) chạy database và ứng dụng trên mạng Docker riêng. Cloudflare Quick Tunnel cấp hostname HTTPS tạm thời và kết nối trực tiếp đến dịch vụ `app`. Dùng cấu hình này để kiểm thử dữ liệu mô phỏng. Hostname còn hiệu lực khi tunnel tiếp tục chạy. Bản APK giữ hostname tại lúc build.

Các biến cần đặt thông qua env file tại môi trường triển khai.

| Biến | Giá trị |
|---|---|
| `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD` | Hai mật khẩu riêng dành cho database mới và role ứng dụng. |
| `NEXAPAY_MOCKBANK_CALLBACK_SECRET` | Khóa gọi lại riêng cho ngân hàng mô phỏng, tối thiểu 32 ký tự. |
| `NEXAPAY_MOBILE_ANDROID_RELEASE_SHA256` | SHA-256 dạng 32 cặp hex cách bằng dấu hai chấm của chứng thư ký APK. |

```powershell
docker compose --project-name nexpay-https --env-file .env.https -f infra/compose.yaml -f infra/compose.https-preview.yaml --profile app up --build -d --wait
docker run -d --name nexpay-https-tunnel --network nexpay-https_default cloudflare/cloudflared:2026.11.1 tunnel --protocol http2 --url http://app:8080
docker logs --tail 40 nexpay-https-tunnel
```

Khi chuyển sang tên miền cố định, đặt DNS và HTTPS cho cùng ứng dụng, cập nhật API origin và checkout origin rồi ký APK bằng cùng khóa. Xem [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) và [Android App Links](https://developer.android.com/training/app-links/verify-applinks).

## Tiêu chí nghiệm thu

| Phần | Điều kiện |
|---|---|
| Kiểm tra mã | Mobile typecheck/lint/format/unit, kiểm định cấu hình App Links và kiểm thử backend với PostgreSQL. |
| Public HTTPS | TLS hợp lệ, health hoạt động, file asset links công khai đúng chứng thư và không đổi URL. Web dùng cookie Secure, HttpOnly, SameSite=Lax và kiểm tra CSRF. Không công bố cổng ứng dụng hoặc PostgreSQL ra host. |
| Android | APK release ký đúng chứng thư, cleartext tắt, App Links chỉ nhận path checkout. Cài APK và xác nhận Android tự mở link HTTPS. |
| Giao dịch | Dùng backend HTTPS để đăng nhập, nhận tiền demo, mở link từ biên lai nạp, trả tiền, về ví và đối soát. Ghi riêng kết quả thiết bị thật và đường truy cập ngoài LAN. |
