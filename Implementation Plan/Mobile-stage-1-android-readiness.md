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

## Bằng chứng ngày 07/12/2026

- [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/47763149684) đạt ở commit `510c69d`. Job Web/Backend đạt 181 ca Maven/PostgreSQL, 79 unit Web, 62 Playwright desktop/mobile, Mobile Auth smoke và đối soát. Job Android đạt 32 unit, typecheck, lint, format, audit, Expo prebuild và Gradle `:app:assembleRelease`. APK CI dành cho môi trường emulator.
- Cả hai dự án npm đã cài từ lockfile và `npm audit --audit-level=moderate` trả 0 lỗ hổng. Web cập nhật `cross-spawn` và `minimatch`. Mobile cập nhật `minimatch` cho nhánh phụ thuộc `@expo/fingerprint`.
- Với bản Web đang phát triển trong workspace, Playwright đạt 59 ca trong lượt chạy cùng Gradle. Ba ca chạm timeout đã đạt khi chạy lại riêng. Ca hồi quy số dư sau hoàn tiền đã đạt trên desktop và mobile trong lượt chính. Web unit đạt 84 ca trong lượt chạy song song và ca Console chạm timeout đã đạt khi chạy riêng.
- Android LAN ARM64 được build từ source Mobile khớp commit `510c69d`, có bundle JavaScript nhúng. Trên Windows, chạy từ đường dẫn ngắn và đặt `-DCMAKE_OBJECT_PATH_MAX=245` cho CMake trong Gradle đã sinh. APK qua `apksigner verify` và kiểm tra ZIP alignment 16 KB.
- Cài và mở APK trên Nokia 8 chạy Android 9. App truy cập backend qua Wi-Fi với ADB reverse trống. Ca đăng nhập, nhận 100.000 ₫ demo, mở link và thanh toán 17.000 ₫ đạt. Server ghi `PAID` với một payment và hai bút toán -17.000 ₫, +17.000 ₫. App cũng ghi nhận ca nạp 21.000 ₫ qua ngân hàng mô phỏng thành công. Đối soát sau hai lượt trả 0 sai lệch.
- Hai nhóm CSV snapshot và nâng cấp dữ liệu từ V6 chạm timeout trong lần chạy Maven song song trên Windows. Chạy riêng lại đúng hai nhóm, giữ nguyên timeout và các khẳng định, đạt 4/4.
- Khi mở link thanh toán lúc biên lai nạp tiền đang mở, nút **Back to wallet** trên biên lai thanh toán đã quay về biên lai nạp tiền. Bấm tiếp **Back to wallet** ở đó thì về ví. Đây là điểm điều hướng còn mở.

Xem [hướng dẫn cài và kiểm chứng](../mobile/README.md).
