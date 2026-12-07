# NexPay · Giai đoạn 1 Android

## Phạm vi

- Chốt mã nguồn Android M0–M5, Mobile Auth và Flyway V14 theo [ADR-005](../Docs/adr/ADR-005-mobile-app-and-auth.md). Dùng API và quy tắc tiền hiện hành cho FR-MOB01–05, FR-W02, FR-T04 và FR-R01.
- Sửa kiểm thử hồi quy hoàn tiền trên Web theo FR-R01 và US-09. Chọn liên kết trong vùng điều hướng tương ứng, giữ nguyên các khẳng định về kết quả và số dư.
- Cập nhật dependency và lockfile. CI chạy kiểm thử Web, PostgreSQL, Mobile Auth qua API thật, các kiểm tra Mobile và tạo APK demo Android.
- Bàn giao APK độc lập cho Android với cấu hình dev LAN. Kiểm tra chữ ký, đọc ví và một luồng giao dịch mô phỏng trên thiết bị nếu có. Ký phát hành và HTTPS thuộc giai đoạn sau.

## Tiêu chí nghiệm thu

| Nhóm | Tiêu chí |
|---|---|
| Web | Format, lint, unit, build, audit và Playwright desktop/mobile đạt |
| Backend | Maven verify với PostgreSQL, nâng cấp V13 → V14, smoke Mobile Auth và đối soát 0 sai lệch |
| Mobile | Typecheck, lint, format, unit, audit, Android prebuild và Gradle assembleRelease |
| APK | Xác minh chữ ký, ghi origin và ABI, thử cài và chạy trên thiết bị Android |

## Bằng chứng

Ghi kết quả thực chạy và kết quả GitHub Actions khi có. Xem [hướng dẫn cài và kiểm chứng](../mobile/README.md).
