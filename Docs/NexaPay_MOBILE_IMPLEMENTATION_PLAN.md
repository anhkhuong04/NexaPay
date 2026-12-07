# NexPay — Kế hoạch triển khai Mobile App

**Version:** 0.9\
**Status:** ADR-005 Accepted. M0 backend đã nghiệm thu local. M1–M5 đã nghiệm thu trên Android Emulator. M3 và M5 đã nghiệm thu thêm trên Nokia 8. Bằng chứng ở mục 8.\
**Updated:** 2026-12-07\
**ADR đi kèm:** [ADR-005 — Mobile App & Mobile Authentication](adr/ADR-005-mobile-app-and-auth.md)\
**Tài liệu nền tảng tham chiếu:** [Context](NexaPay_Context.md), [PRD](NexaPay_PRD_v0.1.md), [ADR-001](adr/ADR-001-project-baseline.md), [Money Spec](NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md), [System Architecture](NexaPay_SYSTEM_ARCHITECTURE_v0.1.md), [UI/UX Spec](NexaPay_UIUX_DESIGN_SPEC_v0.1.md)

---

## 1. Mục tiêu & Định vị sản phẩm

Bản demo đầu là APK Android dùng React Native, Expo và TypeScript. Người dùng đăng nhập, xem ví, nhận tiền demo, chuyển P2P, tra lịch sử và kiểm tra lệnh khi mất kết nối. Ở M3, người bán tạo QR trên Web Business và người mua quét để thanh toán bằng Android. M4 bổ sung ngân hàng mô phỏng và thông báo trong app. M5 bổ sung Business Mobile. iOS có mốc build và nghiệm thu riêng.

Web phục vụ checkout cho người chưa cài app, Business Portal và Admin Operations Console. Spring Boot và PostgreSQL dùng chung nghiệp vụ ví, thanh toán và ledger. Mọi biến động tiền đi qua `MoneyPostingService` trong transaction nghiệp vụ của backend.

---

## 2. Kiến trúc tổng thể hệ thống

```mermaid
flowchart LR
    subgraph Clients["Kênh người dùng"]
        Mobile["Android App (React Native / Expo)\nPersonal M2–M3 · Business M5"]
        Web["Web SPA (React / Vite)\nCheckout + Business Portal + Admin Console"]
    end

    subgraph Backend["Spring Boot Modular Monolith (Java 21)"]
        WebAuth["Web Security Chain\nHttpSession Cookie + CSRF"]
        MobileAuth["Mobile Bearer Chain\nAuthorization: Bearer"]
        API["REST API (/api/v1/*)\nWallet · Transfer · Payment · Refund · MockBank"]
        ConsoleAPI["Admin Console API (/api/v1/console/**)\nChỉ cho phép Web Session ADMIN"]
        Ledger["Ledger & MoneyPostingService\nAtomic Transactions + Idempotency"]
    end

    subgraph Data["PostgreSQL"]
        Sessions["mobile_sessions (V14)"]
        CoreDB["users · wallets · ledger_entries · commands · payments"]
    end

    Web -->|"Cookie + X-XSRF-TOKEN"| WebAuth
    Mobile -->|"Bearer Token (SecureStore)"| MobileAuth
    WebAuth --> API
    WebAuth --> ConsoleAPI
    MobileAuth --> API
    MobileAuth -. "403 ACCESS_DENIED" .-> ConsoleAPI
    MobileAuth --> Sessions
    API --> Ledger
    Ledger --> CoreDB
    ConsoleAPI --> CoreDB
```

### Nguyên tắc bảo vệ bất biến hiện có
1. Web gọi `/api/v1/auth/*` với `credentials: "same-origin"`, cookie `HttpOnly/Secure/SameSite=Lax` và `X-XSRF-TOKEN`.
2. Request chọn cơ chế mobile bearer dùng security context độc lập. Bearer sai hoặc hết hạn trả `401`, kể cả khi có cookie hợp lệ. Console yêu cầu Web Session và quyền `ADMIN` hiện hành. Bearer hợp lệ vào Console trả `403 ACCESS_DENIED`.
3. M2 gọi `POST /api/v1/demo-fundings` và `POST /api/v1/transfers`. M3 gọi `POST /api/v1/checkout/{ref}/pay`. Các lệnh tiền dùng `Idempotency-Key` và tra cứu qua `/api/v1/commands/{type}/{key}` từ lần gửi đầu tiên. Ownership, membership, giới hạn và kết quả do backend xác định.

---

## 3. Thiết kế chi tiết Backend (Mobile Auth & Migration `V14`)

### 3.1. Database Schema (`V14__mobile_sessions.sql`)

Migration [V14__mobile_sessions.sql](../backend/src/main/resources/db/migration/V14__mobile_sessions.sql) lưu hash SHA-256 thay cho token gốc. Mỗi family có tối đa một cặp token hiện hành. Runtime chỉ cập nhật các cột vòng đời phiên.

**Chính sách vòng đời token** theo [ADR-005 D-M04](adr/ADR-005-mobile-app-and-auth.md#2-quyết-định).
- **Access token:** sinh 32 byte ngẫu nhiên bằng `SecureRandom` (Base64URL, tiền tố `nxm_at_`), thời hạn **15 phút**.
- **Refresh token:** sinh 32 byte ngẫu nhiên (Base64URL, tiền tố `nxm_rt_`). Idle **30 phút** theo hoạt động hợp lệ của phiên. Cập nhật `last_seen_at` và mốc idle nhất quán. Trần tuyệt đối **8 giờ** từ đăng nhập đầu, áp dụng cho toàn family.
- **Điểm khóa:** bản ghi đầu có `id = token_family_id`. Refresh, logout và thu hồi khóa bản ghi này, sau đó đọc lại trạng thái. Rotation đánh dấu `rotated_at`, vô hiệu cặp token cũ và tạo cặp mới trong cùng transaction. Khi phát hiện dùng lại, commit thu hồi cả family và audit `MOBILE_TOKEN_REUSE_DETECTED` trước khi trả `401 SESSION_REVOKED`.

### 3.2. Hợp đồng API Mobile Auth (`/api/v1/mobile/auth/*`)

| Method & Path | Auth | Request Body | Response thành công | Lỗi chính |
|---|---|---|---|---|
| `POST /api/v1/mobile/auth/register` | Public | `{ email, password, displayName }` | `201 Created`: `{ userId, walletId }` | `400 VALIDATION_ERROR`, `409 ACCOUNT_CONFLICT` |
| `POST /api/v1/mobile/auth/login` | Public (Throttle) | `{ email, password, deviceLabel, platform }` | `200 OK`: `{ accessToken, refreshToken, accessExpiresAt, absoluteExpiresAt, session: { userId, roles, merchantId, authenticatedAt, absoluteExpiresAt } }` | `401 INVALID_CREDENTIALS`, `429 RATE_LIMITED` |
| `POST /api/v1/mobile/auth/refresh` | Refresh token (Throttle) | `{ refreshToken }` | `200 OK`: `{ accessToken, refreshToken, accessExpiresAt, absoluteExpiresAt, session }` | `401 SESSION_EXPIRED`, `401 SESSION_REVOKED`, `429 RATE_LIMITED` |
| `GET /api/v1/mobile/auth/session` | Bearer | — | `200 OK`: `{ userId, roles, merchantId, authenticatedAt, absoluteExpiresAt }` | `401 UNAUTHENTICATED` |
| `POST /api/v1/mobile/auth/logout` | Bearer | — | `204 No Content` (thu hồi toàn bộ `token_family_id` hiện tại) | `401 UNAUTHENTICATED` |

### 3.3. Luồng xác thực & xoay vòng token

```mermaid
sequenceDiagram
    participant App as Mobile App (SecureStore)
    participant Filter as MobileBearerAuthenticationFilter
    participant Auth as MobileAuthController / Service
    participant DB as PostgreSQL (mobile_sessions)

    App->>Auth: POST /api/v1/mobile/auth/login (email, password, device)
    Auth->>DB: Lưu hash(accessToken), hash(refreshToken), familyId
    Auth-->>App: 200 OK (accessToken, refreshToken, session)
    App->>App: Cất token vào Keychain / Keystore

    App->>Filter: GET /api/v1/wallets/me (Authorization: Bearer accessToken)
    Filter->>DB: Tìm bằng hash, kiểm tra rotated/revoked, hạn token và phiên
    Filter->>DB: Cập nhật mốc hoạt động hợp lệ
    Filter-->>App: 200 OK (Wallet balance JSON string VND)

    Note over App,Auth: Khi accessToken hết hạn (401)
    App->>Auth: POST /api/v1/mobile/auth/refresh (refreshToken)
    Auth->>DB: Khóa bản ghi đầu của family và đọc lại trạng thái
    alt Refresh token hợp lệ
        Auth->>DB: Vô hiệu cặp cũ và tạo cặp mới trong một transaction
        Auth-->>App: 200 OK (newAccessToken, newRefreshToken)
    else Phát hiện dùng lại token đã rotated
        Auth->>DB: Commit revoke toàn family và audit
        Auth-->>App: 401 SESSION_REVOKED (xóa SecureStore, bắt đăng nhập lại)
    end
```

### 3.4. Thay đổi tối thiểu ở `backend/src/main/java/vn/nexapay/identity/`
- `MobileSessionRepository.java`: JDBC với khóa bản ghi đầu của family khi xoay hoặc thu hồi token và cập nhật mốc hoạt động có điều kiện.
- `MobileSessionService.java`: tạo/xác thực/xoay vòng/thu hồi token, tích hợp `LoginThrottle`, `IdentityService`, `MerchantService`, `AuditService` và `Clock`.
- `MobileBearerAuthenticationFilter.java` dùng `OncePerRequestFilter` để xác thực bearer và tạo `SecurityContext` với `ActorPrincipal` trong chain stateless. M4 bổ sung các API mock bank theo chủ ví và thông báo `PERSONAL` vào phạm vi Bearer. Callback nhà cung cấp vẫn dùng xác thực chữ ký. [Hợp đồng Mock Banking](api/p1c-01.openapi.yaml) · [Hợp đồng Notifications](api/p1b-01.openapi.yaml)
- `MobileAuthController.java`: 5 endpoint ở mục 3.2, ẩn toàn bộ giá trị nhạy cảm trong `toString()` (giống `AuthController.java`).
- `SecurityConfiguration.java`: áp dụng ranh giới xác thực D-M05. Luồng bearer xác thực độc lập, dùng phạm vi API được phép và kết thúc tại lỗi xác thực của chính nó. Luồng Web dùng `HttpSession` và CSRF. Các endpoint `POST` mobile login/register/refresh có cấu hình riêng.

---

## 4. Kiến trúc ứng dụng và UI/UX

### 4.1. Stack và cấu trúc

- `mobile/` dùng Expo Router, TypeScript strict, TanStack Query, React Hook Form và Zod. Giữ các route `(auth)`, `(personal)` và `pay/[ref]` theo mốc bàn giao. Thêm `(business)` ở M5. Ghi lệnh thực tế và quy ước vào `mobile/AGENTS.md` khi scaffold.
- `src/api/` xử lý typed error, bearer và refresh single-flight. Cache theo actor, môi trường và tài nguyên. Hủy query cũ khi đổi phiên. Tiền JSON là chuỗi số nguyên VND, lấy quy tắc hợp đồng và hạn mức từ backend.
- `src/auth/` dùng `expo-secure-store` cho token và `expo-local-authentication` cho khóa app tùy chọn. `src/money/` quản lý review, idempotency và recovery. `src/qr/` dùng `expo-camera` và bộ kiểm tra link dùng chung cho scanner, ô dán link và deep link. `src/theme/` ánh xạ token NexPay sang native controls. Kiểm thử component với `jest-expo` và React Native Testing Library.
- Dùng Android development build từ M1 để kiểm tra cấu hình native và kết nối. Expo Go hỗ trợ thử giao diện nhanh. iOS cần development build riêng để nghiệm thu Face ID và Universal Links. [Expo development builds](https://docs.expo.dev/develop/development-builds/faq/) · [Expo LocalAuthentication](https://docs.expo.dev/versions/latest/sdk/local-authentication/)

### 4.2. Luồng Personal và quy tắc hiển thị

| Màn hình | Nội dung và hành động |
|---|---|
| **Home** | Số dư khả dụng, đang giữ và tổng số dư từ server, Wallet ID có thể sao chép và hoạt động gần nhất. Đặt **Send money** và **Scan QR** ở vị trí dễ chạm từ trang chủ. **Add demo funds** là thao tác cấp tiền mô phỏng với quota từ server. |
| **Send money** | Dán hoặc nhập Wallet ID → tra người nhận từ server → nhập số tiền và ghi chú tùy chọn → **Review** → **Confirm**. Màn hình review ưu tiên tên người nhận, số tiền và ví nguồn. |
| **History** | Phân trang theo cursor, lọc và xem chi tiết. Đưa **Saved Commands** vào History, làm nổi khi có lệnh chưa rõ kết quả. Từ chi tiết, cho kiểm tra trạng thái và sao chép mã tham chiếu khi có. |
| **Profile** | Hồ sơ, đăng xuất và tùy chọn khóa ứng dụng nếu thiết bị hỗ trợ. Business switch ở M5 dựa trên membership. Khi ở Business, luôn hiện nhãn workspace và tên cửa hàng tại màn hình giao dịch. |
| **QR checkout** | Từ Home đã mở khóa và đã cấp quyền camera, mục tiêu **3 chạm** gồm **Scan QR → Review payment → Confirm payment**. Review hiển thị số tiền, tên merchant, mô tả và ví nguồn. CTA xác nhận ghi số tiền. Người dùng từ chối camera có thể dán URL checkout. |
| **Simulated banking** | Từ Home, chọn nạp hoặc rút, chọn ngân hàng, nhập nhãn tài khoản demo và số tiền rồi review trước khi xác nhận. Danh sách operation mở chi tiết trạng thái, khoản đang giữ và mã tham chiếu. |
| **Notices** | Danh sách thông báo cá nhân có phân trang, chỉ báo số chưa đọc, liên kết mở chi tiết và thao tác đánh dấu đã đọc. |

Personal dùng **Home**, **History** và **Profile**. M4 bổ sung tab **Notices** và lối vào **Simulated banking** trên Home. **Scan QR** là hành động trên Home. Copy mặc định English theo PRD R10 và UI Spec UX-D01, sẵn sàng quốc tế hóa. Hiển thị tiền VND theo định dạng số nguyên, có dấu `+`/ `−` và nhãn loại giao dịch. Gắn nhận diện **Simulated VND · No real money** ở Home, funding, review và checkout.

Dùng Deep Teal `#102E37` cho chữ chính và CTA, nền sáng và Mint `#5FE0C2` làm điểm nhấn. Cặp Deep Teal/trắng đạt khoảng 14,31:1, Mint/trắng khoảng 1,62:1. Prototype cần kiểm tra tương phản cặp thực tế, TalkBack, chữ phóng lớn, vùng chạm 48 dp Android và 44 pt iOS, safe area và CTA khi bàn phím mở. Chỉ hiển thị `0 ₫` khi API trả số dư 0. Khi tải dùng skeleton, khi lỗi có thông báo và nút thử tải lại. [UI Spec](NexaPay_UIUX_DESIGN_SPEC_v0.1.md#4-visual-identity--design-tokens)

Khi ví bị khóa, hiện lý do thao tác tiền mới bị chặn và giữ đường vào lịch sử, chi tiết lệnh và tra cứu kết quả. Hoàn tiền về ví người trả gốc và hoàn tất mock operation đã được nhận tiếp tục theo BR-05. [Money Spec](NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md#7-wallet-lock-policy)

### 4.3. Recovery dùng chung từ M2

1. Tại bước xác nhận, khóa payload đã review trong bộ nhớ, tạo key cho intent và lưu tham chiếu trước `POST`. Tham chiếu gồm `actorId`, `environmentEpoch`, loại lệnh, key và ID tài nguyên tối thiểu khi cần. Lưu được nhiều tham chiếu lệnh đang chờ. Giữ nội dung form, ghi chú và dữ liệu đầy đủ của người nhận trong bộ nhớ. Nếu lưu tham chiếu thất bại, giữ người dùng ở bước xác nhận với hướng dẫn thử lại.
2. `201` và business `422` đã commit hiển thị kết quả chính thức, bỏ tham chiếu đã xử lý và tải lại dữ liệu liên quan. Timeout, mất mạng hoặc lỗi chưa rõ commit hiển thị **Result not confirmed**. `COMMAND_NOT_OBSERVED` giữ trạng thái này.
3. **Check status** dùng `GET /api/v1/commands/{type}/{key}`. `GET /api/v1/commands` phục vụ danh sách lệnh đã commit theo actor. Chỉ cho gửi lại qua thao tác chủ động của người dùng, sau lookup, khi payload gốc còn trong bộ nhớ và đúng key. Sau app bị đóng hoặc mất draft, tiếp tục lookup bằng tham chiếu đã lưu. Mỗi intent chưa rõ kết quả giữ key ban đầu. Một kết quả đã từ chối cho phép người dùng sửa thông tin, review và tạo intent mới.
4. Sau hết hạn phiên hoặc mất phản hồi refresh, đăng nhập lại cùng actor rồi lookup trước mọi hành động trên lệnh cũ. Tham chiếu chỉ hiển thị khi đúng actor và epoch. Logout chủ động hoặc đổi tài khoản xóa tham chiếu, draft, token và cache trên thiết bị. Các lệnh đã commit vẫn tra được trên server theo actor.
5. Ở M4, `202 Accepted` của mock bank là kết quả chấp nhận lệnh. **Check status** dùng `GET /api/v1/mock-bank/operations/by-command/{type}/{commandKey}` để tìm operation thuộc chủ ví. Chi tiết hiển thị **Pending** hoặc **Needs review** cùng khoản đang giữ cho lệnh rút. Hiển thị **Succeeded** hoặc **Failed** theo kết quả cuối cùng của server. [Money Spec](NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md#33-result-lookup-và-frontend-recovery)

### 4.4. QR xuyên Web–Mobile ở M3

- Web Business tạo Payment Request và QR từ URL hiện có `/pay/{ref}`. Cấu hình origin checkout cho phép theo môi trường, tách với API base URL khi emulator và Web Business dùng hai địa chỉ truy cập khác nhau. Scanner và ô dán link kiểm tra origin chính xác, path và UUID `publicRef`. Dùng HTTPS cho link chia sẻ. Custom scheme `nexapay://pay/{ref}` có thể mở cùng route qua bộ kiểm tra tương ứng. App Links và Universal Links được kiểm thử khi có tên miền đã xác minh. [Cách Web sinh URL](../frontend/src/payment.ts) · [Expo Linking](https://docs.expo.dev/linking/overview/)
- Sau khi nhận mã hợp lệ, ngừng nhận thêm callback camera trong lúc điều hướng. Gọi `GET /api/v1/checkout/{ref}` và tải số dư. Chỉ hiển thị dữ liệu hóa đơn từ API. Xử lý quyền camera bị từ chối, mã sai origin, hóa đơn hết hạn, bị hủy, đã trả và số dư không đủ. Luồng đăng nhập từ link đưa người dùng trở lại hóa đơn để xem lại.
- Sau review, `POST /api/v1/checkout/{ref}/pay` trả `201` khi thành công hoặc `422` khi có quyết định từ chối nghiệp vụ đã commit. Timeout đi qua recovery M2. Biên lai chỉ hiển thị khi backend xác nhận, với mã tham chiếu và chi tiết giao dịch. Merchant kiểm tra kết quả trên Web bằng dữ liệu server. [OpenAPI checkout](api/p1a-02.openapi.yaml)

### 4.5. Mẫu tương tác tham khảo

- **MoMo:** Xác định người nhận trước khi xác nhận số tiền. Đưa tra cứu sự cố vào chi tiết giao dịch. [Luồng chuyển tiền](https://www.momo.vn/chuyen-nhan-tien) · [Tra cứu sự cố](https://www.momo.vn/hoi-dap/khi-chuyen-tien-neu-gap-su-co-va-nguoi-nhan-khong-nhan-duoc-toi-phai-lam-sao)
- **Zalopay:** Một QR động tương ứng một yêu cầu thanh toán. Người mua xác nhận và phía bán theo dõi trạng thái từ hệ thống. [QR động](https://docs.zalopay.vn/vi/docs/guides/payment-acceptance/qrcode/dynamic-qr/)
- **Wise:** Trạng thái nằm trong chi tiết giao dịch. Biên lai đi cùng kết quả đã hoàn tất. [Theo dõi](https://wise.com/help/articles/2977947/how-do-i-track-my-transfer) · [Biên lai](https://wise.com/help/articles/2977946/how-do-i-download-a-transfer-confirmation)
- **Stripe Dashboard:** Bắt đầu hoàn tiền từ giao dịch gốc, với mức hoàn toàn phần hoặc một phần. NexPay áp dụng hoàn đồng bộ theo BR-17/18. [Hoàn tiền trên Dashboard](https://support.stripe.com/questions/how-do-i-issue-refunds)

### 4.6. Business Mobile ở M5

- **Profile → Switch to Business** dùng membership `OWNER` từ `GET /api/v1/merchants/me`. Màn hình Business hiện tên cửa hàng, số dư ví, khoản thu và khoản hoàn trong ngày theo UTC. **Switch to Personal** trở về ví cá nhân. Backend kiểm tra quyền sở hữu ở mỗi API Business. [API merchant và ví](api/p1a-01.openapi.yaml)
- Review số tiền, mô tả và thời hạn trước khi tạo yêu cầu. Chi tiết dùng trạng thái server. QR và link chia sẻ dùng đường dẫn `/pay/{ref}` trên checkout origin đã cấu hình và hiển thị khi yêu cầu đang chờ. Merchant có thể hủy yêu cầu hoặc mở chi tiết khoản đã trả để hoàn một phần hay toàn bộ số tiền còn được hoàn. [API payment request](api/p1a-02.openapi.yaml) · [API refund](api/p1a-03.openapi.yaml)
- **Saved Commands** của Business giữ mã lệnh theo actor, epoch và cửa hàng. Sau mất phản hồi, tạo yêu cầu được tra qua `/payment-requests/by-key/{key}` của cửa hàng. Hoàn tiền được tra theo `REFUND` và kiểm tra lại qua chi tiết refund thuộc cửa hàng. Mở lại app vẫn tra được mã lệnh đã lưu.

## 5. Ánh xạ yêu cầu

`FR-MOB01` là yêu cầu M0 trong [PRD](NexaPay_PRD_v0.1.md). Các ID mobile còn lại là tiêu chí trong plan. [Money Spec](NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md) sở hữu bất biến tiền và recovery.

| ID Mobile | Nội dung | Yêu cầu hiện hành | Mốc |
|---|---|---|---|
| `FR-MOB01` | Đăng ký, đăng nhập, session, refresh rotation, thu hồi và logout. Tách bearer khỏi cookie/CSRF. | FR-A01/02/04, BR-20/23, ADR-005 D-M03–06 | M0–M1 |
| `FR-MOB02` | Home, quota cấp tiền demo, P2P, history và recovery dùng chung. | FR-W01–03, FR-F01, FR-T01–04, FR-H01, FR-L01, BR-11/13, US-02–06, MM-01–08 | M2 |
| `FR-MOB03` | Quét hoặc dán URL Web Business, review, thanh toán và tra kết quả. | FR-P01–03, BR-14–16, US-07/08, MM-09 | M3 |
| `FR-MOB04` | Nạp/rút ngân hàng mô phỏng, held, chi tiết operation và thông báo trong app. | FR-B01, FR-N01, BR-05, US-10/12 | M4 |
| `FR-MOB05` | Business Mobile tạo và quản lý QR theo request, theo dõi khoản thu, hoàn toàn phần hoặc một phần. | FR-M01, FR-P01–03, FR-R01, BR-17/18/20, US-07/09, MM-09 | M5 |

## 6. Kế hoạch và tiêu chí nghiệm thu

| Mốc | Phạm vi bàn giao | Nghiệm thu dự kiến |
|---|---|---|
| **M0 · Mobile Auth** | [OpenAPI Mobile Auth](api/mobile-auth.openapi.yaml), migration `V14` và kênh bearer riêng. | PostgreSQL kiểm tra đăng ký, login/throttle, idle và absolute expiry, refresh đồng thời, replay refresh cũ, logout và thu hồi theo family. Hồi quy Web login/CSRF, request có đồng thời cookie và bearer, bearer hợp lệ bị Console từ chối kể cả actor ADMIN. |
| **M1 · Android scaffold** | Expo development build, màn hình đăng ký/đăng nhập, đọc số dư, token store, khóa app tùy chọn và API client. | Đăng ký tài khoản demo qua luồng thật. Đăng nhập và đọc ví trên emulator và điện thoại Android. Kiểm tra restart trong hạn, refresh single-flight, mất phản hồi refresh, đổi tài khoản và khóa app trên thiết bị hỗ trợ. |
| **M2 · Personal Core** | Home, cấp tiền demo, **P2P**, history/detail và **Saved Commands dùng chung**. | Hai ví Personal, cấp tiền theo quota, tra người nhận, chuyển và so sánh số dư/lịch sử với Web. Kiểm tra gửi trùng, từ chối thiếu tiền, mất phản hồi trước/sau commit, app bị đóng, đăng nhập lại và cách ly actor/epoch. PostgreSQL xác nhận intent thành công ghi sổ đúng một lần, lệnh bị từ chối hoặc rollback không phát sinh bút toán và đối soát 0 sai lệch. |
| **M3 · QR từ Web Business và APK đầu tiên** | Scan/dán URL, checkout, recovery M2 và APK cài được trên Android. | Chuẩn bị một merchant trên Web và một payer khác có tiền demo trên Android. Web Business tạo QR → Android quét → review và confirm → Android có biên lai → Web Business thấy `PAID`. Chạy lại với mất phản hồi sau Confirm, đóng/mở app, kiểm tra trạng thái. Kiểm tra hai payer cùng trả, QR lạ, request hết hạn/hủy/đã trả; chỉ một payment được ghi sổ. Cài APK trên điện thoại và ghi kết quả đối soát. |
| **M4 · Mock Banking** | Nạp/rút mô phỏng, tiền đang giữ, chi tiết operation, thông báo in-app và đánh dấu đã đọc. | Kiểm tra `202`, callback, `NEEDS_REVIEW`, settle/release, giữ tiền sau timeout và hoàn tất operation đã nhận khi ví bị khóa theo spec. So sánh Web và Mobile. |
| **M5 · Business Mobile** | Chuyển workspace theo OWNER, xem ví/thu trong ngày, tạo/chia sẻ/hủy yêu cầu, theo dõi tiền về và hoàn toàn phần hoặc một phần. | Mobile Business tạo QR → Personal trả → Business xem tiền về và hoàn một phần. Kiểm tra ownership, tổng hoàn, replay và đối soát trên Web Console. |

Backend chạy Maven Wrapper và PostgreSQL Testcontainers theo [hướng dẫn backend](../backend/AGENTS.md). Kiểm tra hồi quy Web theo [hướng dẫn frontend](../frontend/AGENTS.md). M1 bổ sung lệnh mobile unit/component/build theo manifest thực tế. Ở mỗi cổng nghiệm thu, lưu thiết bị và bản build, ca thực chạy, kết quả API/DB và điểm chưa kiểm chứng.

## 7. Kết nối và rủi ro kỹ thuật

| Điểm cần kiểm chứng | Cách kiểm chứng |
|---|---|
| **Địa chỉ emulator khác điện thoại thật** | Emulator truy cập host loopback qua `10.0.2.2`. Điện thoại dùng LAN IP và cổng `APP_PORT` của cấu hình Compose LAN, mặc định 8080. Mở Web Business từ origin đã cấu hình để QR quét được. [README chạy LAN](../README.md#truy-cập-từ-điện-thoại-cùng-mạng) · [Android Emulator Networking](https://developer.android.com/studio/run/emulator-networking-address) |
| **Dev HTTP và release HTTPS** | Dev LAN dùng tài khoản demo và cấu hình riêng. Kiểm tra manifest của bản release với HTTPS và cleartext tắt. APK M3 được kiểm thử theo đúng biến thể và URL backend đã ghi trong evidence. |
| **Lệch DTO và copy giữa Web–Mobile** | Dùng OpenAPI và fixture tiền chung để kiểm tra cả hai client. Kiểm tra copy tiếng Anh, định dạng VND, trạng thái và lỗi theo UI Spec. |
| **Mất phiên lúc xác nhận** | Kiểm tra app khôi phục cùng actor, lookup lệnh cũ, giữ đúng payload/key khi thao tác gửi lại, và ẩn dữ liệu khi đổi actor. |
| **iOS** | Lập mốc riêng khi có công cụ build, ký ứng dụng và thiết bị iOS. Dùng development build để kiểm tra Face ID và Universal Links. |

## 8. Trạng thái và bước bắt đầu

Chủ dự án chấp thuận ADR-005 và triển khai backend M0 ngày 2026-12-03. Giao diện Personal M1–M4 và Business Mobile M5 trong [`mobile/`](../mobile/README.md) đã nghiệm thu trên Android Emulator.

### Bằng chứng M0 · 2026-12-03

- `MobileAuthIntegrationTest` đạt 8/8 trên PostgreSQL 17.7 Testcontainers. Các ca bao phủ đăng ký trùng, lưu hash, hết hạn idle/absolute, rotation và refresh đồng thời, thu hồi và audit khi dùng lại token cũ, logout theo từng nhóm phiên, throttle và ranh giới bearer/Cookie/CSRF.
- `IdentityWalletIntegrationTest` đạt 15/15 và `AdminAccessIntegrationTest` đạt 7/7 trên PostgreSQL. Bài hồi quy Mobile Auth kiểm tra thêm bearer của tài khoản ADMIN bị Console từ chối và Web Session vẫn hoạt động sau mobile logout.
- [OpenAPI](api/mobile-auth.openapi.yaml) có năm endpoint và các tham chiếu schema nội bộ hợp lệ. V14 chạy với migration owner và bài kiểm thử ứng dụng dùng role `nexapay_app`.
- Nghiệm thu toàn backend từ `backend/` bằng `mvnw.cmd -B -ntp verify` trên PostgreSQL 17.7 Testcontainers. **178/178 ca đạt**, 0 lỗi, 0 bỏ qua. Luồng nâng cấp giữ mốc V13 trước khi áp dụng V14. Build JAR và Spotless đạt trong cùng lượt.
- Hồi quy đối soát Console (`FR-Q02`, `MM-08`) bao gồm snapshot trên tập 10.001 giao dịch và chuyển lệnh mock bank quá hạn sang `NEEDS_REVIEW`. `EXPLAIN ANALYZE` trên fixture 10.001 giao dịch đo truy vấn khoảng 277 ms khi bật JIT và 11 ms khi tắt. Console tắt JIT trong transaction snapshot và áp dụng ngân sách 6 giây. Bài Sandbox dùng PostgreSQL riêng và quét fixture quá hạn trong `finally` để cách ly dữ liệu kiểm thử.

### Bằng chứng M1 · 2026-12-03

- `FR-MOB01` và `FR-W02` có màn hình đăng ký, đăng nhập, đăng xuất và đọc số dư. Client lưu một cặp token bằng Expo SecureStore theo origin, làm mới phiên single-flight khi API đọc trả `401` và cách ly cache ví theo phiên. Có tùy chọn khóa ứng dụng bằng xác thực trên thiết bị.
- Từ `mobile/`, `npm run typecheck`, `npm run lint`, `npm run format:check`, kiểm tra tương thích dependency của Expo và `npm test` đạt. Unit test **12/12** gồm refresh đồng thời, mất phản hồi, lỗi lưu token, đăng xuất khi đang refresh và cách ly kết quả cũ khi đổi tài khoản.
- `npm run smoke:auth` đạt với JAR M0 chạy trên PostgreSQL 17.7 riêng. Client Node dùng cùng lớp Mobile Auth và adapter bộ nhớ trong bài test. Smoke kiểm tra đăng ký tài khoản giả lập, đăng nhập, đọc số dư từ API thật, khôi phục phiên qua `401` và refresh rồi đọc lại số dư, sau đó logout.
- Expo Android prebuild và `npm run export:android` đạt. Cấu hình Android dev LAN bật cleartext, cấu hình release tắt cleartext và client yêu cầu HTTPS.
- **Nghiệm thu Android Emulator đạt.** Windows dùng Android SDK 37.0, `adb` 37.0.3 và WHPX. AVD `NexPay_M1_AOSP36` dùng Android 16 AOSP (API 36, x86_64), với backend local và PostgreSQL 17.7 riêng. `:app:assembleDebug` tạo APK development. Bản build kiểm thử dùng bản sao nguồn đường dẫn ngắn và giới hạn CMake object path 245 ký tự để xử lý lỗi Windows ở đường dẫn gốc. JavaScript chạy từ Metro.
- Đăng nhập qua UI, kiểm tra ví và số dư `0 ₫` của tài khoản thử nghiệm. Sau `force-stop` và khởi động lại tiến trình, app mở đúng ví bằng phiên lưu trong SecureStore. Sau khi cho access token hết hạn trong DB thử nghiệm, **Refresh balance** lấy số dư và backend ghi đúng một `MOBILE_TOKEN_REFRESH` trong cùng nhóm phiên. Đóng mở app lần nữa vẫn đọc được ví bằng cặp token đã xoay.
- Bật khóa app bằng vân tay mô phỏng. Đưa app xuống nền rồi mở lại trong cùng tiến trình hiển thị **App locked** và che số dư. Xác thực vân tay qua prompt hệ thống mở lại ví. Logout và đăng nhập lại cũng giữ thiết lập khóa app. Bằng chứng này áp dụng cho emulator. Kiểm thử điện thoại thật còn riêng.
- Nghiệm thu phát hiện Hermes trên Android không hỗ trợ đường gọi `Intl.NumberFormat` với `BigInt` đã dùng trước đó. Đã định dạng trực tiếp từ chuỗi số nguyên VND, kiểm tra lại trên emulator và chạy lại 12/12 unit test, typecheck, lint và format.

### Bằng chứng M2 · 2026-12-03

- **FR-MOB02 đạt trên Android Emulator.** Development build Expo SDK 58 chạy trên Android 16 AOSP (API 36, x86_64) với backend local và PostgreSQL 17.7 riêng. Build Windows dùng lại bản sao đường dẫn ngắn của M1. Android cấu hình POST một lần ở tầng HTTP để giữ quyết định gửi lại trong Saved Commands.
- **Cấp tiền demo, P2P và lịch sử.** Chạm xác nhận hai lần chỉ gửi một POST cấp `100.000 ₫`, quota cá nhân giảm từ `500.000 ₫` xuống `400.000 ₫`. Tra người nhận trước review, chuyển `20.000 ₫` và `15.000 ₫`, rồi xác nhận lệnh `100.000 ₫` bị từ chối do thiếu tiền. Trên Android, kiểm tra lọc theo chiều giao dịch và trạng thái, tải trang kế tiếp và mở chi tiết. Proxy giới hạn mỗi trang lịch sử nhận tiền còn một dòng để kiểm tra cursor. Hai ví còn `65.000 ₫` và `35.000 ₫`, khớp với lịch sử và số dư đọc qua Web Session. Cursor Web trả hai giao dịch P2P thành công liên tiếp mà không lặp.
- **Khôi phục trên Android.** Proxy ngắt kết nối trước khi chuyển POST đến backend. Tra cứu trả `COMMAND_NOT_OBSERVED` và app chỉ gửi lại sau thao tác chủ động với cùng key. Với ca ngắt phản hồi sau commit, app hiển thị **Result not confirmed**. Sau khi đóng tiến trình, thu hồi phiên thử nghiệm và đăng nhập lại cùng tài khoản, Saved Commands lấy kết quả `201` đã lưu bằng GET và proxy ghi đúng một POST. Ca đóng app khi lệnh chưa được quan sát chỉ cho tra cứu. Đăng xuất và đổi tài khoản cách ly lệnh cũ. Unit test kiểm tra thêm cách ly theo epoch.
- **Sổ cái và hồi quy.** PostgreSQL xác nhận ba lệnh thành công, mỗi lệnh một journal và hai bút toán cân bằng. Lệnh thiếu tiền không có bút toán và `reconciliation_findings()` trả 0. `FundingIntegrationTest` (13), `TransferIntegrationTest` (11) và `MobileAuthIntegrationTest` (8) đạt **32/32** trên PostgreSQL Testcontainers, bao gồm gửi trùng và rollback. Mobile đạt **19/19** unit test, typecheck, lint, format, Android export và development build.

### Bằng chứng M3 · 2026-12-03

- **FR-MOB03 đạt trên Android Emulator.** APK Expo SDK 58 biến thể `dev-lan` được tạo bằng `:app:assembleRelease`, ký bằng khóa debug và chứa ABI `arm64-v8a` và `x86_64`. Emulator Android 16 (API 36) chạy JavaScript nhúng trong APK, không cần Metro. Cấu hình phát hành mặc định yêu cầu HTTPS và tắt cleartext trong manifest Android.
- **QR từ Web Business và checkout.** App quét QR do Web Business tạo, hiển thị đúng doanh nghiệp và số tiền để review trước xác nhận. Web Business hiển thị **Đã thanh toán** cho hai ca 20.000 ₫ và 30.000 ₫. Đã kiểm tra link ngoài origin, dán link khi từ chối quyền camera, quay lại đúng hóa đơn sau đăng nhập và các trạng thái đã trả, đã hủy, hết hạn.
- **Khôi phục và đối soát.** Với ca ngắt phản hồi sau commit, đóng rồi mở lại app vẫn tra được kết quả bằng GET trong Saved Commands. Proxy ghi đúng một POST cho mã lệnh đó. Hai payer trả đồng thời nhận một `201` và một `422` đã lưu. PostgreSQL xác nhận mỗi khoản thành công có một journal và hai bút toán cân bằng. Lệnh từ chối không phát sinh bút toán. `reconciliation_findings()` trả 0. `PaymentIntegrationTest` và `MobileAuthIntegrationTest` đạt **22/22** trên PostgreSQL 17.7 Testcontainers. Mobile đạt **23/23** unit test, typecheck, lint và format.
- **Nghiệm thu điện thoại Nokia 8.** Cài và mở APK bằng adb trên Nokia 8 (TA-1004, Android 9/API 28, ARM64), dùng `adb reverse` để kết nối backend local với PostgreSQL 17.7. Đăng nhập ví mô phỏng, thấy số dư 100.000 ₫, mở hóa đơn qua deep link, review và xác nhận 12.000 ₫ trên điện thoại. Biên lai trên app thành công, API Web Business trả `PAID` và số dư còn 88.000 ₫. PostgreSQL xác nhận một payment, một journal và hai bút toán cân bằng. Đối soát trả 0 sai lệch sau ca điện thoại. Camera đã được kiểm thử trên emulator.

### Bằng chứng M4 · 2026-12-03

- **FR-MOB04 đạt trên Android Emulator.** APK độc lập Expo SDK 58 biến thể `dev-lan` chạy trên Android 16 (API 36) với backend local và PostgreSQL 17.7. APK có ABI `arm64-v8a` và `x86_64`. Các ca M4 chạy trên emulator.
- **Nạp, rút và thông báo.** Cả ba lệnh nhận `202`. Nạp 100.000 ₫ với callback lặp chỉ ghi có một lần. Rút 30.000 ₫ gặp callback thất bại và giải phóng khoản giữ, đưa số dư khả dụng về 100.000 ₫. Lịch sử hiển thị kết quả; thông báo cá nhân hiển thị trạng thái thành công, thất bại và cần đối soát. Nút **View details** mở chi tiết đúng operation. Khi đánh dấu thông báo nạp đã đọc trên Android, phiên Web thấy cùng trạng thái.
- **Khôi phục, giữ tiền và tất toán.** Với lệnh rút 80.000 ₫ bị ngắt phản hồi sau commit, đóng rồi mở lại app và tra Saved Commands. Proxy ghi một POST và một GET theo cùng mã lệnh. Operation chuyển sang `NEEDS_REVIEW` với 20.000 ₫ khả dụng, 80.000 ₫ đang giữ và 100.000 ₫ tổng số dư. Bài test đặt ngưỡng timeout local là 20 giây. Console khóa ví trước khi gửi callback có chữ ký. Callback tất toán khoản đã tiếp nhận và replay được nhận diện trùng. Android và Web cùng hiển thị `SUCCEEDED`, 20.000 ₫ khả dụng, 0 ₫ đang giữ và 20.000 ₫ tổng số dư.
- **Sổ cái.** PostgreSQL xác nhận một journal cho nạp, hai journal giữ/giải phóng cho lệnh rút thất bại và hai journal giữ/tất toán cho lệnh rút thành công. Mỗi journal có hai bút toán cân bằng, và `reconciliation_findings()` trả 0.
- **Hồi quy.** Sáu nhóm kiểm thử liên quan đến M4 đạt **29/29** trên PostgreSQL 17.7 Testcontainers, gồm quyền sở hữu operation, giới hạn thông báo cá nhân và Web Session/CSRF. Lượt `mvnw.cmd -B -ntp verify` chạy đủ **180/180** ca, 0 lỗi và 0 bỏ qua. Tiến trình demo đang giữ file JAR trên Windows, nên kiểm tra đóng gói và Spotless bằng `verify -DskipTests` trong thư mục build riêng. Cả hai bước đạt. Mobile đạt **25/25** unit test, typecheck, lint và format.

### Bằng chứng M5 · 2026-12-03

- **FR-MOB05 đạt trên Android Emulator.** Cài APK độc lập Expo SDK 58 biến thể `dev-lan` trên Android 16 (API 36), kết nối backend local với PostgreSQL 17.7. APK chứa ABI `arm64-v8a` và `x86_64`. OWNER chuyển giữa Personal và Business. Tài khoản chỉ có ví Personal không thấy nút chuyển Business. API trả `404` khi OWNER của cửa hàng khác thử đọc, hủy hoặc hoàn tiền cho yêu cầu ngoài phạm vi.
- **Tạo QR, chia sẻ và theo dõi.** Business Mobile review và tạo yêu cầu 40.000 ₫, hiển thị QR và mở bảng chia sẻ Android với đúng link. Ảnh QR lấy từ màn hình Business được đưa vào camera mô phỏng của emulator. Personal quét ảnh QR bằng camera trong app rồi review và xác nhận. Business Mobile và phiên Web thấy cùng yêu cầu `PAID`, ví cửa hàng nhận 40.000 ₫ và ví người trả còn 60.000 ₫. App hiển thị `CANCELLED` và `EXPIRED` cho hai yêu cầu khác, đồng thời ẩn QR của chúng.
- **Khôi phục và hoàn tiền.** Với lệnh tạo yêu cầu bị ngắt phản hồi sau `201`, mở lại app và tra **Saved Commands** trong Business. Proxy ghi đúng một POST và một GET theo mã lệnh. Lệnh hoàn một phần 15.000 ₫ cũng mất phản hồi sau `201` và được tra qua **Saved Commands** với đúng một POST và một GET tra mã lệnh. Sau đó hoàn 25.000 ₫ còn lại. Yêu cầu gốc vẫn `PAID`, tổng hoàn là 40.000 ₫ và số còn có thể hoàn là 0 ₫. Ví cửa hàng về 0 ₫, ví người trả về 100.000 ₫.
- **Sổ cái và hồi quy.** PostgreSQL ghi một lần thanh toán và hai lần hoàn, mỗi journal có hai bút toán cân bằng. Hai yêu cầu hủy và hết hạn có 0 lần thanh toán. Web Console và `reconciliation_findings()` cùng trả 0 sai lệch. Lượt `verify` cho Merchant, Mobile Auth, Payment, Refund và Architecture đạt **49/49**, đóng gói và Spotless đạt. Mobile đạt **27/27** unit test, typecheck, lint và format.

### Bằng chứng M5 trên Nokia 8 · 2026-12-03

- **Cài APK và chuyển workspace.** Cài APK M5 `dev-lan` đã xác minh chữ ký lên Nokia 8 (TA-1004, Android 9/API 28, ARM64) bằng `adb install -r`. App kết nối backend local qua USB `adb reverse` với PostgreSQL 17.7. Tài khoản OWNER chuyển từ ví Personal sang đúng cửa hàng và quay lại đúng ví Personal.
- **QR và thanh toán.** Business tạo yêu cầu 36.000 ₫ và hiển thị QR trên Nokia. Giải mã ảnh chụp màn hình xác nhận QR chứa đúng checkout link của yêu cầu. Trên cùng thiết bị, sao chép link qua bảng chia sẻ, dán vào checkout Personal của tài khoản người trả riêng, review và xác nhận 36.000 ₫. Business và Web cùng thấy `PAID`, ví cửa hàng có 36.000 ₫ và ví người trả còn 64.000 ₫.
- **Hoàn tiền và đối soát.** Business Mobile hoàn 12.000 ₫ rồi hoàn 24.000 ₫ còn lại trên Nokia. Yêu cầu gốc vẫn `PAID`, trạng thái hoàn là `FULL` và số còn có thể hoàn là 0 ₫. Ví cửa hàng về 0 ₫, ví người trả về 100.000 ₫. PostgreSQL xác nhận một lần thanh toán, hai lần hoàn và ba journal với sáu bút toán cân bằng. Web Console và `reconciliation_findings()` cùng trả 0 sai lệch.

### Bằng chứng quét QR bằng camera Nokia 8 · 2026-12-07

- **Camera thật.** Hiển thị QR của một yêu cầu Business 28.000 ₫ trên màn hình máy tính. APK M5 `dev-lan` trên Nokia 8 (Android 9/API 28, ARM64) dùng camera sau để quét từ màn hình đó. ADB xác nhận camera đang phục vụ NexPay. Màn hình **Scan payment QR** tự chuyển sang checkout của Nokia Demo Cafe với đúng mô tả và số tiền.
- **Thanh toán và đối soát.** Ví Personal review và xác nhận 28.000 ₫ trên Nokia qua kết nối USB `adb reverse`. App hiển thị thanh toán thành công, Web Business trả `PAID`, ví cửa hàng có 28.000 ₫ và ví người trả còn 72.000 ₫. PostgreSQL 17.7 xác nhận đúng một payment, một journal và hai bút toán −28.000 ₫, +28.000 ₫. Web Console và `reconciliation_findings()` cùng trả 0 sai lệch.

### Bằng chứng APK demo M5 qua Wi‑Fi · 2026-12-07

- **Đóng gói và cài đặt.** Tạo APK độc lập biến thể `dev-lan` bằng Gradle `:app:assembleRelease`, xác minh chữ ký APK v2. Bản demo có ABI `arm64-v8a` và `x86_64`, nhúng cùng origin `http://192.168.1.17:18096` cho API và checkout. Cài lên Nokia 8 (Android 9/API 28) qua ADB.
- **Đăng nhập và quét QR khi đã rút cáp.** Bỏ các ánh xạ `adb reverse` của lượt USB. Sau khi máy tính ghi nhận Nokia rời USB, quan sát kết nối TCP từ Nokia qua Wi‑Fi tới backend. PostgreSQL ghi `MOBILE_LOGIN` thành công cho ví Personal sau thời điểm rút cáp. Nokia quét QR 21.000 ₫ hiển thị trên máy tính và xác nhận thanh toán trong khi ADB vẫn không thấy thiết bị USB.
- **Đối soát.** Web Business trả `PAID`, ví cửa hàng có 68.000 ₫ và ví người trả còn 32.000 ₫. PostgreSQL 17.7 ghi đúng một payment, một journal và hai bút toán −21.000 ₫, +21.000 ₫ cho yêu cầu này. Web Console và `reconciliation_findings()` cùng trả 0 sai lệch.

## 9. Changelog

- **v0.9 · 2026-12-07** — Đóng gói APK demo M5 qua LAN và nghiệm thu đăng nhập, quét QR và thanh toán trên Nokia 8 sau khi rút USB.
- **v0.8 · 2026-12-07** — Bổ sung nghiệm thu quét QR từ màn hình máy tính bằng camera sau Nokia 8, thanh toán Personal và đối soát PostgreSQL.
- **v0.7 · 2026-12-03** — Bổ sung nghiệm thu M5 trên Nokia 8 với chuyển workspace, tạo QR, thanh toán qua checkout link và hoàn tiền với PostgreSQL.
- **v0.6 · 2026-12-03** — Nghiệm thu M5 Business Mobile với chuyển workspace, QR checkout, theo dõi trạng thái, hoàn tiền, khôi phục và đối soát.
- **v0.5 · 2026-12-03** — Nghiệm thu M4 trên Android Emulator với PostgreSQL, gồm nạp/rút mô phỏng, khoản giữ, khôi phục, chi tiết và thông báo cá nhân.
- **v0.4 · 2026-12-03** — Nghiệm thu QR checkout M3 trên Android Emulator và APK độc lập trên Nokia 8. Ghi nhận kết quả Saved Commands, Web Business và PostgreSQL.
- **v0.3 · 2026-12-03** — Nghiệm thu M2 Personal Core trên Android Emulator với PostgreSQL. Ghi nhận cấp tiền demo, P2P, lịch sử và khôi phục lệnh.
- **v0.2 · 2026-12-03** — Chốt Android-first và UI Personal. Đưa P2P và recovery vào M2. Chuyển gate APK đến M3 với QR từ Web Business. Đồng bộ đường dẫn funding, status checkout, ID yêu cầu mobile và chính sách phiên với ADR-005.
