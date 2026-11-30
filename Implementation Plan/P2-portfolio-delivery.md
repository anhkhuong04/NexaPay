# NexaPay · Kế hoạch hoàn thiện portfolio

Ngày 29/11/2026. Phạm vi gồm chốt P1c, Developer Sandbox và vận hành. WorkspaceEcommerce là merchant demo với kho dữ liệu riêng. Mọi thanh toán dùng VND mô phỏng.

## Hiện trạng và quyết định thiết kế

- Khi lập kế hoạch, NexaPay P1c V12 đã đạt 166 test backend và 62 E2E ở local. GitHub main còn ở P1b. Bản V12 cần mốc CI riêng trước khi đánh giá thay đổi P2. [Bằng chứng P1c](P1c-01-mock-banking.md)
- NexaPay đã có khóa tạo yêu cầu theo merchant, checkout `/pay/:ref`, ghi sổ atomic và outbox ký HMAC. API trình duyệt dùng session/CSRF. Webhook P1b hiện chỉ có một địa chỉ do hệ thống cấu hình. [ADR-001](../Docs/adr/ADR-001-project-baseline.md) · [ADR-002](../Docs/adr/ADR-002-p1b-delivery-operations.md) · [Money Spec](../Docs/NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md)
- WorkspaceEcommerce hỗ trợ checkout thường và checkout theo báo giá, ghi đơn cùng payment transaction ở PostgreSQL. Luồng VNPay là mẫu tham chiếu cho trạng thái đơn, quyền xem kết quả, khóa khi nhận callback và outbox vận chuyển. Checkout và mã giao diện đang có thay đổi local. Chỉ áp dụng các thay đổi gắn với NexaPay.

## Giai đoạn 1 · Mốc phát hành P1c V12

1. Kiểm tra diff và tập tin được stage. Commit baseline P1c trên nhánh `codex/p1c-mock-banking`. Giữ thay đổi P2 trong commit tiếp theo. Push nhánh P1c để kích hoạt GitHub Actions hiện có.
2. Đối chiếu SHA và kết quả các bước trên CI với local. Nếu hạ tầng hoặc quyền truy cập cản CI, ghi rõ nguyên nhân và tiếp tục xác minh độc lập ở local.
3. Giữ hướng dẫn chạy Compose và quy trình nâng từ V11 đã có. Thêm kịch bản demo tái lập trên checkout mới.

**Nghiệm thu.** Có commit V12 riêng, workflow chạy ở đúng SHA, kết quả được ghi vào kế hoạch P1c. Kiểm tra giữ nguyên V11, đối soát và smoke.

## Giai đoạn 2 · Developer Sandbox và WorkspaceEcommerce

**Phạm vi** `FR-Q04`, `FR-I01`, `FR-P01–03`, `FR-T04`, `US-08`, `US-12` và các bất biến `MM-09`.

### NexaPay

- Thêm API backend merchant sau cờ cấu hình sandbox mặc định tắt. Credential riêng của server ánh xạ đến một merchant và OWNER cấu hình. Scope, membership và authority được kiểm tra phía server. Các route session hiện có giữ session/CSRF. API sandbox chưa nhận thông tin ngân hàng hoặc dữ liệu khách hàng.
- `POST /api/v1/sandbox/checkouts` tạo yêu cầu bằng ID đơn UUID, số tiền VND dạng chuỗi, mô tả và idempotency key ổn định. Tái dùng request/posting hiện có. V13 lưu liên kết bất biến giữa merchant, ID đơn ngoài và payment request. Cùng đơn và cùng intent trả cùng checkout. Intent khác trả 409.
- `GET /api/v1/sandbox/checkouts/{orderId}` phục hồi theo đơn. `GET /api/v1/sandbox/payments/{paymentId}` trả kết quả đã ghi sổ cùng ID đơn và số tiền chỉ trong merchant được cấp quyền. Checkout trình duyệt dùng URL công khai đã cấu hình của NexaPay.
- Tái sử dụng webhook v1 và HMAC. Ở chế độ sandbox, giới hạn đối tác nhận webhook theo merchant ngay trước khi gửi, kể cả delivery cũ còn trong outbox. Dùng cùng cơ chế retry và lịch sử delivery.

### WorkspaceEcommerce

- Thêm phương thức thanh toán NexaPay mô phỏng sau cấu hình mặc định tắt. Cả hai luồng checkout tạo đơn và payment transaction atomically qua luồng hiện có. Trạng thái ban đầu là Pending. Tái dùng trang payment result với token theo đơn, lưu token ở URL fragment như VNPay. Trang có thao tác mở checkout NexaPay trong tab riêng để người mua theo dõi kết quả ở website gốc.
- `POST /api/payments/nexapay/session` gọi NexaPay sau khi đơn đã commit. Chỉ chấp nhận chủ đơn hoặc token hợp lệ theo đúng đơn. Lấy tổng tiền và ID đơn từ dữ liệu đã lưu. Gửi lại cùng idempotency key nếu timeout. Nếu NexaPay gián đoạn, khách dùng lại đơn Pending từ trang kết quả.
- Receiver `POST /api/v1/demo-webhooks/events` kiểm tra HMAC raw body, timestamp, event ID và merchant trước khi tra cứu kết quả. Lấy mã đơn từ API NexaPay có xác thực. Xác nhận payment ID, số tiền, tiền tệ và quyền sở hữu ở server. Khóa payment transaction và order theo luồng hiện có, ghi Paid tối đa một lần và dùng outbox vận chuyển hiện có trong cùng transaction. Áp dụng luồng đối soát giao dịch đến sau khi đơn bị hủy. Refund webhook được ghi nhận theo khả năng của receiver demo, chưa tự chuyển đơn sang hoàn tiền dựa trên thông báo đơn lẻ.
- Ranh giới tin cậy. URL quay về và trạng thái từ trình duyệt chỉ hỗ trợ hiển thị. Hai dịch vụ tự quản lý PostgreSQL. Khóa merchant và khóa HMAC đặt ở server. Tiếp tục dùng COD, chuyển khoản và VNPay qua đường chạy hiện có.

**Nghiệm thu.** Đơn từ checkout thật của WorkspaceEcommerce đi sang trang NexaPay, có bút toán tương ứng, webhook hợp lệ làm đơn Paid đúng một lần. Callback lặp, chữ ký sai, sai số tiền hoặc sai phạm vi merchant có kiểm thử. Lỗi mạng khôi phục cùng đơn. Kiểm tra cả checkout theo báo giá và checkout thường, UI pending, kết quả Paid, và chạy lại hồi quy tiền PostgreSQL. Chạy hai ứng dụng và cơ sở dữ liệu cô lập cho demo.

## Giai đoạn 3 · Đối soát, đo tải và bàn giao

**Phạm vi** `FR-Q02`, `FR-RC01`, `NFR-06`, `NFR-08`.

- Console hiển thị snapshot đối soát chỉ đọc có giới hạn kết quả từ hàm PostgreSQL hiện có, tuổi lệnh PENDING và số delivery lỗi từ các bảng vận hành. Chỉ ADMIN hiện tại truy cập. Điều hướng từ phát hiện đến công cụ điều tra có sẵn. Không có thao tác cập nhật số dư.
- Thêm kịch bản tải cho transfer và checkout trên local cô lập, đo p95, throughput, lỗi kỹ thuật, lượng tải và môi trường. Chạy đối soát sau tải. Ghi lệnh tái lập và số đo thật, không suy ra năng lực production.
- Hoàn thiện README, sơ đồ hai hệ thống và kịch bản demo thành công, webhook lặp và phục hồi, cùng hướng dẫn chạy/cấu hình bằng dữ liệu giả. Demo công khai tùy môi trường hosting.

**Nghiệm thu.** Điều tra ít nhất một giao dịch thực bằng Console. Test scope ADMIN và kiểm tra dashboard chỉ đọc. Có kết quả benchmark và đối soát sau tải, cùng bằng chứng Playwright hoặc hành trình tích hợp chạy thật.

## Bằng chứng triển khai

### 1 · P1c V12

- GitHub Actions đạt ở commit `a1af75e769264bc1216c6f024ac2a930a31845da` trên nhánh `codex/p1c-mock-banking`. Workflow gồm kiểm thử PostgreSQL, nâng cấp migration, runtime smoke, Chromium desktop/mobile và đối soát. [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46268800958)

### 2 · Checkout WorkspaceEcommerce

- WorkspaceEcommerce checkout thường chạy bằng hai ứng dụng và hai PostgreSQL riêng. Chromium mở checkout từ storefront, bấm xác nhận trên NexaPay và thấy đơn `ORD-20261129-9E00974B` chuyển Paid. Tạo lại checkout cho cùng đơn trả cùng URL. Xin link thiếu quyền trả 404. Thay đổi intent cùng khóa trả 409. NexaPay ghi một giao dịch vào sổ. Webhook nhận 503 ở lần đầu, gửi lại thành công và WorkspaceEcommerce xác nhận đúng một payment transaction. Webhook lặp được ACK. Chữ ký sai trả 401, sai merchant trả 403 và số tiền sai trả 409.
- WorkspaceEcommerce đạt 14/14 PostgreSQL integration tests, 373/373 Application tests và 241/241 Infrastructure tests. Bài kiểm thử checkout theo báo giá gửi đồng thời hai webhook đã ký vào cùng đơn và xác nhận duy nhất một kết quả thanh toán. Storefront đã qua typecheck và build.
- NexaPay đạt 170/170 backend tests (gồm `SandboxMerchantTest` và `SandboxCheckoutAndReconciliationIntegrationTest`), 0 bỏ qua, và đóng gói web JAR thành công qua `mvnw.cmd -B -ntp -Pweb verify`. Frontend NexaPay đạt 79/79 unit tests (gồm `operationKey.test.ts` và `ConsoleReconciliation.test.tsx`), 62/62 E2E (cập nhật `console-investigation.spec.ts` kiểm tra `/console/reconciliation`), format, lint và build.
- API tích hợp, loại tiền, quyền merchant và webhook nằm trong [ADR-004](../Docs/adr/ADR-004-merchant-sandbox.md) và [OpenAPI](../Docs/api/p2-sandbox.openapi.yaml).

### 3 · Đối soát và đo tải

- Console trả 401 khi chưa đăng nhập và 403 với tài khoản ví thường. Admin tra được payment `a42a3a0f-2a7e-4d8b-957d-cbd349e04631`, sự kiện `payment.succeeded` và hai bút toán có tổng 0. Console và CLI báo 0 sai lệch sau bài đo. Console báo 0 webhook còn thất bại.
- Lần đo trên Windows, 16 luồng CPU, 16 GiB RAM và PostgreSQL 17.7 trong Docker, chạy cùng lúc với kiểm thử frontend. Cơ sở dữ liệu cô lập theo ứng dụng. Bài đo dùng số mẫu nhỏ và phản ánh lần chạy local này.

| Kịch bản | Số mẫu | Đồng thời | p95 | Thông lượng | Lỗi |
| --- | ---: | ---: | ---: | ---: | ---: |
| P2P transfer | 12 | 3 | 273 ms | 15,71 giao dịch/s | 0 |
| Tạo checkout và thanh toán | 8 | 2 | 4.207 ms | 0,65 lượt/s | 0 |

- Kết quả JSON và năm ảnh Chromium của lần chạy nằm tại `.tools/portfolio-1795961201861/`. [Lệnh chạy lại và sơ đồ](../README.md#demo-checkout-và-webhook)
- P1c đã có CI trên nhánh phát hành riêng ([GitHub Actions #46268800958](https://github.com/anhkhuong04/NexaPay/actions/runs/46268800958)). P2 (Developer Sandbox, Console đối soát, 170 backend / 79 frontend unit / 62 E2E) đã vượt qua toàn bộ quy trình kiểm chứng trên GitHub Actions ([GitHub Actions #46341947868](https://github.com/anhkhuong04/NexaPay/actions/runs/46341947868)). Demo hai hệ thống dùng một merchant, một receiver và VND mô phỏng.
