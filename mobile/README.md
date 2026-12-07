# NexPay Mobile

NexPay Personal dùng Expo SDK 58 cho Android. Home hiển thị số dư, Wallet ID và hoạt động gần nhất. App hỗ trợ cấp VND mô phỏng theo quota, chuyển P2P đến Wallet ID, lịch sử có bộ lọc và chi tiết. Profile quản lý khóa ứng dụng và đăng xuất.

Trên Web Business, tạo một yêu cầu thanh toán rồi mở mã QR. Trong app, chọn **Scan QR**, quét mã hoặc chọn **Paste checkout link**. Kiểm tra tên doanh nghiệp, số tiền, nội dung và ví nguồn trước khi xác nhận.

Nếu mất phản hồi sau khi xác nhận, vào **History → Saved Commands → Check status**. App giữ mã lệnh trong SecureStore theo tài khoản và môi trường. Khi mở lại app, đăng nhập lại cùng tài khoản nếu được yêu cầu rồi tra trạng thái. Nút **Retry same command** chỉ xuất hiện sau khi tra cứu chưa thấy kết quả và app vẫn giữ chi tiết lệnh gốc trong bộ nhớ.

Mở **Home → Simulated banking** để nạp hoặc rút VND qua ngân hàng mô phỏng. Dùng nhãn tài khoản demo. Sau khi xác nhận, mở chi tiết để theo dõi trạng thái và khoản tiền đang giữ. **Home** hiển thị số dư khả dụng, đang giữ và tổng số dư. **Notices** hiển thị thông báo cá nhân, liên kết chi tiết và nút đánh dấu đã đọc. Các kịch bản callback mô phỏng xuất hiện khi backend bật cấu hình thử nghiệm.

Tài khoản đã có cửa hàng trên Web Business có thể vào **Profile → Switch to Business**. Chọn **Create payment request**, nhập số tiền, mô tả và thời hạn rồi review để tạo QR. Trong chi tiết yêu cầu đang chờ, có thể chia sẻ link hoặc hủy yêu cầu. Sau khi khách trả, chi tiết hiển thị khoản thu, các lần hoàn và số còn có thể hoàn. **Switch to Personal** quay về ví cá nhân. **Saved Commands** trong Business lưu mã của yêu cầu tạo hoặc hoàn tiền cần tra cứu theo cửa hàng.

## Chạy Android

1. Khởi động backend NexPay theo [README dự án](../README.md#chạy-local). Mobile Auth cần schema V14. Kiểm tra API truy cập được từ thiết bị Android.
2. Cài JDK và Android SDK phù hợp với [Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/), đặt `ANDROID_HOME` và mở emulator hoặc kết nối thiết bị Android. Device build dùng [Expo CLI](https://docs.expo.dev/guides/local-app-development/).
3. Từ `mobile/`, cấu hình origin và chạy development build.

```powershell
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run android
```

Nếu nâng development client từ M1, chạy `npx expo prebuild --platform android` trước `npm run android` để áp dụng cấu hình Android của M2. Cấu hình này ngăn HTTP client tự gửi lại POST đã phát đi khi mất phản hồi. [Expo Prebuild](https://docs.expo.dev/workflow/overview/)

`http://10.0.2.2:8080` trong `.env.example` trỏ đến host từ Android Emulator. Với điện thoại thật, dùng IPv4 LAN và cổng API theo [hướng dẫn chạy LAN](../README.md#truy-cập-từ-điện-thoại-cùng-mạng). Cấu hình dev LAN dùng app ID `vn.nexapay.mobile.dev`. Sau lần cài đầu, chạy `npm start` để mở lại Metro cho development client. Cấu hình phát hành mặc định dùng app ID `vn.nexapay.mobile`, yêu cầu origin HTTPS và tắt cleartext.

Đặt `EXPO_PUBLIC_NEXAPAY_CHECKOUT_ORIGIN` thành origin chính xác đang mở trên Web Business, gồm giao thức, hostname và cổng. Origin này có thể khác địa chỉ API từ Android. Tên miền Web Business dùng HTTPS ở cấu hình phát hành. Cấu hình dev LAN có thể dùng HTTP cho hai origin thử nghiệm.

Business Mobile dùng cùng checkout origin để tạo QR và link chia sẻ. Khi demo trên hai thiết bị, cấu hình origin mà thiết bị người trả truy cập được.

Để tạo APK demo chạy độc lập, cấu hình hai origin và `NEXAPAY_MOBILE_VARIANT=dev-lan` trước khi chạy prebuild. Từ `mobile/`, chạy:

```powershell
npx expo prebuild --platform android
Push-Location android
.\gradlew.bat :app:assembleRelease
Pop-Location
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

APK dev LAN dùng cấu hình ký debug của dự án và chạy với JavaScript nhúng trong APK. Khi cấu hình API origin là loopback cho điện thoại qua USB, dùng `adb reverse tcp:<cổng-trên-app> tcp:<cổng-backend-local>`.

## Đóng gói APK Android qua HTTPS

Đặt `NEXAPAY_MOBILE_VARIANT=release`, `EXPO_PUBLIC_NEXAPAY_API_ORIGIN` và `EXPO_PUBLIC_NEXAPAY_CHECKOUT_ORIGIN`. Cả hai origin dùng HTTPS. Checkout origin xác định hostname Android nhận cho `/pay/`. Dùng Android prebuild sạch để áp dụng package `vn.nexapay.mobile` và intent filter có `autoVerify`.

```powershell
npx --no-install expo prebuild --clean --platform android --no-install
Push-Location android
.\gradlew.bat :app:assembleRelease '-PreactNativeArchitectures=arm64-v8a'
Pop-Location
```

Bản release tạo `android/app/build/outputs/apk/release/app-release-unsigned.apk`. Dùng `apksigner sign` với keystore phát hành, rồi chạy `apksigner verify --verbose --print-certs` và đối chiếu SHA-256 với `/.well-known/assetlinks.json`. Giữ keystore và mật khẩu trong nơi lưu trữ riêng để ký bản cập nhật sau này. Trên Windows, nếu Ninja gặp giới hạn độ dài đường dẫn, build từ đường dẫn ngắn và truyền `-DCMAKE_OBJECT_PATH_MAX=245` cho CMake trong `android.defaultConfig.externalNativeBuild.cmake`. Xem [Giai đoạn 2](<../Implementation Plan/Mobile-stage-2-https-release.md>) và [Android app signing](https://developer.android.com/studio/publish/app-signing).

## Kiểm chứng

```powershell
npm run typecheck
npm run lint
npm run format:check
npm test
npm run export:android
$env:NEXAPAY_SMOKE_API_ORIGIN = 'http://127.0.0.1:8080'
npm run smoke:auth
```

`smoke:auth` dùng client Mobile Auth thật và adapter lưu phiên trong bộ nhớ để chạy từ Node. Chỉ trỏ script vào backend loopback thử nghiệm vì script tạo một tài khoản giả lập. Kịch bản kiểm tra đăng ký, đăng nhập, khôi phục với access token bị server từ chối, refresh, đọc số dư và thu hồi phiên khi logout. Trên thiết bị, app dùng Expo SecureStore. Nghiệm thu SecureStore và khóa ứng dụng cần development build đã cài lên Android.

- [Hợp đồng Mobile Auth](../Docs/api/mobile-auth.openapi.yaml)
- [Kế hoạch và bằng chứng nghiệm thu Android](../Docs/NexaPay_MOBILE_IMPLEMENTATION_PLAN.md#8-trạng-thái-và-bước-bắt-đầu)
