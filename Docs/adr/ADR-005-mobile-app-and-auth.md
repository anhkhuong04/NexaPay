# ADR-005 — Kiến trúc Mobile App (React Native / Expo) và Mobile Authentication

**Version:** 0.2\
**Status:** ACCEPTED — chủ dự án chấp thuận ADR và triển khai backend M0 ngày 2026-12-03.\
**Updated:** 2026-12-03\
**Scope:** Kênh mobile native cho ví VND mô phỏng trên Modular Monolith và PostgreSQL hiện có. Android là nền tảng nghiệm thu đầu tiên. iOS có mốc build và kiểm thử riêng.

---

## 1. Ngữ cảnh

- [ADR-001](ADR-001-project-baseline.md) (D09) chọn **HTTP Session Cookie (`HttpOnly`, `Secure`, `SameSite=Lax`) + CSRF cùng origin** cho Web SPA và ghi rõ: *"Thêm mobile/auth liên kết sau bằng ADR riêng."*
- Bản demo cần camera native, lưu token trên thiết bị, kết quả giao dịch có thể tra cứu và APK cài được. Backend hiện có hợp đồng money command và Web Business đã tạo QR cho `/pay/{ref}`.

---

## 2. Quyết định

| ID | Quyết định | Lý do / Hệ quả |
|---|---|---|
| D-M01 | **React Native + Expo Router + TypeScript strict**, pin SDK tương thích khi scaffold `mobile/` | Android development build từ M1. APK demo ở M3. iOS nghiệm thu riêng bằng development build có ký ứng dụng. |
| D-M02 | **Personal Wallet trước**, với funding, P2P, lịch sử và recovery ở M2, thanh toán QR của Web Business ở M3 | Web Business tạo và theo dõi payment request ở bản demo đầu. Mock bank ở M4, Business Mobile ở M5. Console dành cho Web Session `ADMIN` hiện hành. |
| D-M03 | **Opaque bearer token lưu hash trên PostgreSQL** qua `/api/v1/mobile/auth/*` và `V14__mobile_sessions.sql` | Logout và phát hiện token bị dùng lại có thể thu hồi theo `token_family_id`. Wallet lock áp dụng theo chính sách nghiệp vụ `BR-05`. |
| D-M04 | **Refresh token rotation và phát hiện dùng lại**. Access 15 phút, idle 30 phút, tuyệt đối 8 giờ | Đồng bộ refresh và thu hồi theo family. Lần xoay hợp lệ vô hiệu cả cặp cũ. Phát hiện dùng lại thu hồi cả family và ghi audit trong cùng transaction. |
| D-M05 | **Chọn luồng bearer độc lập với Web Session** | Bearer sai hoặc hết hạn trả `401`, kể cả khi có cookie hợp lệ. Bearer hợp lệ vào Console trả `403`. Luồng Web áp dụng session, CSRF cùng origin và các ngoại lệ endpoint đã định nghĩa. |
| D-M06 | **SecureStore cho token, khóa sinh trắc học tùy chọn** | Sinh trắc học bảo vệ truy cập app trên thiết bị. Server xác thực phiên và kiểm tra ownership, membership cho mỗi nghiệp vụ cần quyền. |
| D-M07 | **Dùng chung hợp đồng tiền và recovery** theo [Money Spec](../NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md) | Trước `POST` lưu tham chiếu tối thiểu cùng `Idempotency-Key`. Sau restart hoặc đăng nhập lại cùng actor, ưu tiên tra cứu. Chỉ gửi lại thủ công khi còn payload gốc và giữ đúng key. |
| D-M08 | **QR checkout dùng URL `/pay/{ref}` do Web Business tạo** | Scanner và ô dán link dùng cùng bộ kiểm tra origin và UUID. Checkout lấy nội dung từ API và yêu cầu xác nhận. Link HTTPS dùng chung cho trình duyệt và app khi có App Links. Custom scheme là đường mở app tùy chọn. |
| D-M09 | **Tách Android `dev-lan` và `release`** | Dev dùng URL cấu hình theo máy test và tài khoản demo. Release bắt buộc HTTPS, `usesCleartextTraffic=false`. APK kiểm thử LAN thuộc biến thể dev nội bộ. |

### Vòng đời phiên và xử lý lỗi

- Bản ghi đầu là điểm khóa ổn định của family. Refresh, logout và thu hồi do phát hiện dùng lại khóa cùng bản ghi này trong transaction, đọc lại trạng thái sau khi lấy khóa. Giữ hash đã xoay trong thời gian family còn hiệu lực để nhận diện dùng lại. Áp dụng idle theo hoạt động hợp lệ gần nhất, giới hạn mọi lần cấp bởi thời điểm hết hạn tuyệt đối ban đầu.
- Chọn security context bearer theo request, độc lập với `HttpSession`. Chỉ chấp nhận bearer đã xác thực trên endpoint cho phép. Các endpoint mobile `POST` login/register/refresh có phạm vi riêng và tự xác thực theo hợp đồng của chúng. Các API ký callback hoặc dùng credential merchant tiếp tục dùng cơ chế của chúng.
- Mobile thực hiện refresh single-flight. Nếu mất phản hồi refresh hoặc lưu cặp token mới thất bại, yêu cầu đăng nhập lại. Sau khi xác nhận cùng actor, kiểm tra lệnh tiền qua API recovery. Logout chủ động hoặc đổi tài khoản xóa token, cache, draft và tham chiếu cũ trên thiết bị. Khi phiên hết hạn trong lúc xác nhận giao dịch, giữ tham chiếu ẩn để tra cứu sau khi đăng nhập lại cùng actor và cùng môi trường.

---

## 3. So sánh các phương án thay thế và trade-offs

- **PWA:** Tận dụng triển khai Web hiện có. Kiểm thử camera qua trình duyệt cần secure context. APK cài trực tiếp và cấu hình native là yêu cầu của mốc demo.
- **Capacitor:** Có thể đóng gói giao diện Web. Cần thiết kế lại tương tác trên điện thoại và xử lý phiên giữa WebView và API.
- **Swift và Kotlin:** Cho phép tùy biến sâu theo từng nền tảng, đi kèm hai mã nguồn giao diện và lộ trình kiểm thử riêng.
- **Stateless JWT:** Giảm lookup phiên trên request. Thu hồi tức thời cần cơ chế trạng thái bổ sung. Opaque token dùng chỉ mục PostgreSQL hiện có trong kiến trúc và đưa việc thu hồi vào một transaction.

---

## 4. Ảnh hưởng đến bảo mật, dữ liệu và tài liệu liên quan

- **Database:** Thêm migration `V14__mobile_sessions.sql` (không sửa các migration `V1`–`V13` đã áp dụng).
- **Backend (`identity`):** `MobileSessionRepository` dùng JDBC để khóa family, xoay token và cập nhật mốc hoạt động có điều kiện. `MobileSessionService`, `MobileBearerAuthenticationFilter` và `MobileAuthController` chạy qua security chain stateless riêng. Phạm vi bearer M0 gồm mobile auth và các API cá nhân/checkout phục vụ M1–M3. M4 và M5 bổ sung quyền truy cập theo hợp đồng từng mốc.
- **Audit:** Ghi nhận các hành động mới `MOBILE_LOGIN`, `MOBILE_TOKEN_REFRESH`, `MOBILE_LOGOUT`, `MOBILE_TOKEN_REUSE_DETECTED`.
- **Rate Limiting:** Login dùng chung `LoginThrottle` với Web (5 lần sai/account/15 phút, 30 lần sai/IP/15 phút). Refresh có bộ đếm riêng với cùng ngưỡng theo hash token và IP.
- **Tài liệu liên quan:** [Kế hoạch Mobile](../NexaPay_MOBILE_IMPLEMENTATION_PLAN.md) và [OpenAPI Mobile Auth](../api/mobile-auth.openapi.yaml).

## 5. Changelog

- **v0.2 · 2026-12-03** — Ưu tiên Android, đưa P2P và recovery vào M2, lấy luồng QR từ Web Business làm gate APK ở M3. Làm rõ chọn cơ chế xác thực, thu hồi phiên đồng thời và xử lý mất phản hồi refresh.
- **Chấp thuận · 2026-12-03** — Ghi phạm vi bearer M0, hợp đồng và cách thực hiện transaction PostgreSQL.
