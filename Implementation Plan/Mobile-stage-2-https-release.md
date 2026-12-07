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

## Bằng chứng ngày 07/12/2026

- Preview HTTPS chạy trên database riêng. HTTP chuyển hướng sang HTTPS, Web dùng cookie Secure, HttpOnly và SameSite=Lax. Yêu cầu ghi thiếu CSRF trả 403. Không có cổng ứng dụng hay PostgreSQL công bố trên host.
- Google Digital Asset Links trả `linked=true`. APK ARM64 ký bằng chứng thư NexPay Android Release, xác minh v2 và v3, manifest tắt cleartext. SHA-256 của APK là `CAB4CF4D795FF9FA5AAD8D0787AD792ED9FB08CE679BD683435CB0EB1939E278`.
- Nokia 8 chạy Android 9 cài được APK. Android đánh dấu hostname là `always`, tự chọn NexPay cho `/pay/{ref}` và vẫn chọn trình duyệt cho URL gốc. Kiểm tra liên kết khi app đang mở và khi khởi động lạnh đều đạt.
- Trên Nokia, đăng nhập và cấp 100.000 ₫ demo qua HTTPS, mở link thanh toán khi biên lai nạp tiền còn mở, trả 27.000 ₫ và bấm **Back to wallet** một lần. Wallet hiển thị 73.000 ₫. Backend trả `PAID`, ghi một payment với hai bút toán cân bằng và đối soát 0 sai lệch.
- Kiểm thử thiết bị đi qua hostname public và Wi-Fi với ADB reverse trống. Google xác minh liên kết qua mạng bên ngoài. Nokia không có SIM hoạt động nên chưa nghiệm thu qua mạng di động.
- Kiểm tra local đạt 13 ca backend, gồm Mobile Auth trên PostgreSQL và hợp đồng Asset Links. Mobile đạt 32 unit, typecheck, lint, format và audit 0 lỗ hổng. Gradle tạo APK release unsigned và apksigner ký thành công.

- [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/47768178748) đạt ở commit `b4dedaf` với 183 ca backend, 62 Playwright desktop/mobile, 32 unit Mobile, kiểm tra App Links HTTPS và build APK CI. CLI CI tải plugin Foojay từ Gradle Plugin Portal, giữ repos mặc định cho các dependency còn lại.
