# ADR-003: P1c — Mock Banking (Deposit & Withdrawal Hold Lifecycle)

**Trạng thái:** Accepted<br>
**Ngày:** 2026-11-27<br>
**Cập nhật:** 2026-11-29, làm rõ thứ tự callback và thời hạn đối soát trong V12.<br>
**Phạm vi:** P1c Mock Banking (`FR-B01`, `US-10`, `BR-04`, `BR-05`, `BR-10`, `BR-11`, `D15`, `MM-10`, `MM-11`, `UI-14`, `UI-S6`)

---

## Bối cảnh

P0–P1b đã hoàn thiện ví cá nhân, demo funding instant, chuyển tiền P2P, merchant payment/refund, DB outbox, notifications/webhook có chữ ký, Console operations và CSV export. Ở P1c, người dùng cần nạp và rút tiền mô phỏng qua "ngân hàng giả lập" (simulated bank rails) bất đồng bộ:

- Nạp tiền (`MOCK_DEPOSIT`) không cộng số dư ngay khi gửi lệnh (`202 Accepted`), chỉ cộng từ `MOCK_CLEARING` vào ví `PERSONAL` khi có kết quả xác thực.
- Rút tiền (`MOCK_WITHDRAWAL`) giữ tiền ngay trong một tài khoản `WITHDRAWAL_HOLD` riêng (`D15`) khi chấp nhận lệnh (`202 Accepted`), giảm `availableBalance` ngay lập tức nhưng giữ `totalBalance = availableBalance + heldBalance` không đổi cho đến khi ngân hàng chốt `SUCCEEDED` (settle sang `MOCK_CLEARING`) hoặc `FAILED` (giải phóng hold về `PERSONAL`).
- Mọi thao tác chỉ sử dụng VND giả lập nội bộ; không kết nối ngân hàng thật hay thu thập thông tin đăng nhập/thẻ/OTP thật.

---

## Quyết định kiến trúc & Thông số vận hành

### 1. Tài khoản sổ cái & Giới hạn số dư

- Mở rộng `ledger_accounts.account_type`: thêm `'MOCK_CLEARING'` và `'WITHDRAWAL_HOLD'`.
- Flyway `V11` tạo duy nhất một tài khoản `'MOCK_CLEARING'` (`posted_balance = 0`, ràng buộc unique partial index) và gắn vào `demo_environment.clearing_account_id`. Số dư `'MOCK_CLEARING'` là `BIGINT` có dấu (có thể âm khi nạp tiền, tăng về `0` khi rút tiền). Không dùng `'DEMO_ISSUANCE'` cho luồng P1c và không backfill dữ liệu P0–P1b.
- Mỗi lệnh `MOCK_WITHDRAWAL` được chấp nhận (`202`) tạo atomically một tài khoản `'WITHDRAWAL_HOLD'` gắn qua `mock_bank_operations.hold_account_id`, ràng buộc DB `posted_balance >= 0`. Khi `SUCCEEDED` hoặc `FAILED` sau accept, số dư `'WITHDRAWAL_HOLD'` bắt buộc trở về `0`.
- Hạn mức giao dịch đơn lẻ (`D04`): `"1"` đến `"100000000"` VND; tiền tệ `"VND"`.
- Trần số dư khách hàng `1000000000000` VND áp dụng trên **`availableBalance + heldBalance`** (tổng số dư ví `PERSONAL` và các `WITHDRAWAL_HOLD` còn mở của tài khoản đó), được kiểm soát đồng thời tại ứng dụng (`FundingTransaction`, `TransferTransaction`, `RefundTransaction`, `MockBankAcceptance`, `MockBankCallbackService`, `MoneyPostingService`) và constraint trigger PostgreSQL `DEFERRABLE INITIALLY DEFERRED`.
- Nếu `MOCK_DEPOSIT` khi callback về làm `availableBalance + openHolds + amount > 1000000000000`, callback không ghi có vượt trần; lệnh chuyển sang `NEEDS_REVIEW` (`BALANCE_LIMIT_EXCEEDED`), ghi inbox/audit/notification.

### 2. Hợp đồng Command 202 vs Replay & Trạng thái ví (`MM-10`, `MM-11`)

- Bảng `money_commands` P0/P1a giữ nguyên immutable cho lệnh đồng bộ `201/422`. Lệnh P1c dùng `mock_bank_operations` với khóa duy nhất `(actor_id, operation_type, command_key)` và snapshot bất biến `acceptance_status` (`202` hoặc `422`) + `acceptance_payload`.
- `POST /api/v1/mock-bank/deposits` và `POST /api/v1/mock-bank/withdrawals` replay nguyên vẹn response chấp nhận (`202` hoặc từ chối `422`) cho cùng `Idempotency-Key` và canonical intent; tái sử dụng key khác intent trả `409 IDEMPOTENCY_CONFLICT`.
- `GET /api/v1/mock-bank/operations/{id}` và `GET /api/v1/commands/MOCK_DEPOSIT|MOCK_WITHDRAWAL/{commandKey}` trả trạng thái hiện tại (`PENDING`, `NEEDS_REVIEW`, `SUCCEEDED`, `FAILED`).
- Giao dịch P1c terminal (`SUCCEEDED`, `FAILED`) được hợp nhất vào read model lịch sử `/api/v1/transactions` (`MOCK_DEPOSIT` -> direction `FUNDING`, `MOCK_WITHDRAWAL` -> direction `OUTGOING`), CSV export `/api/v1/history/export.csv`, và Console `/api/v1/console/transactions` mà không làm đổi validator bộ lọc `SUCCEEDED|FAILED` hiện có của P0–P1b.
- Ma trận khóa ví (`Money Spec §7`): ví `LOCKED` từ chối mọi submit mới (`422 WALLET_LOCKED`), nhưng callback hoặc đối soát hoàn tất một lệnh nạp/rút đã `202 Accepted` trước khi khóa **vẫn được phép chốt ledger** để không treo giao dịch, kèm ghi chú audit `walletLockedAtCompletion=true`.

### 3. Provider Boundary, Outbox & Callback có chữ ký

- `MockBankDispatcher` xử lý `mock_bank_outbox` bằng lease `30s`. Cờ chạy worker Mock Banking độc lập với worker thông báo/webhook. `MockBankProviderClient` chạy với `Propagation.NEVER`, ngoài transaction giữ khóa tài khoản hoặc lệnh.
- Provider giả lập hỗ trợ danh mục đóng `DEMO_BANK_A`, `DEMO_BANK_B`, `DEMO_BANK_C` và không nhận thông tin thẻ/OTP/mật khẩu thật.
- Tùy chọn mô phỏng `simulationScenario` (`SUCCEED`, `FAIL_AFTER_ACCEPT`, `TIMEOUT`, `DUPLICATE_CALLBACK`) chỉ hoạt động khi `nexapay.mockbank.simulation-triggers-enabled=true` (local/test); tắt ở production (`400 VALIDATION_ERROR`).
- Callback `POST /api/v1/mock-bank/callbacks` là endpoint duy nhất ngoài `POST /api/v1/demo-webhooks/events` được miễn session/CSRF, thay bằng xác thực chữ ký HMAC-SHA256:
  - Headers: `X-MockBank-Event-Id` (UUID), `X-MockBank-Timestamp` (Unix seconds), `X-MockBank-Signature` (`v1=<64 hex>`).
  - Ký UTF-8 `timestamp + "." + rawBody` (tối đa `8192` bytes, độ lệch thời gian `<= 300s`).
  - Secret lấy qua `NEXAPAY_MOCKBANK_CALLBACK_SECRET` (tối thiểu `32` ký tự ở profile non-local/non-test).
  - `mock_bank_callback_inbox` khóa duy nhất `(provider, event_id)`: trùng byte trả `200`, sai byte trả `409 CALLBACK_CONFLICT` + audit; sai amount/currency/opType trả `422 CALLBACK_PAYLOAD_MISMATCH` + inbox/audit; callback mâu thuẫn khi lệnh đã terminal trả `409 CALLBACK_CONTRADICTION` + inbox/audit mà **không bao giờ đảo trạng thái hoặc tiền đã chốt**.
  - Payload ký có `sequence` là số nguyên dương 64 bit tăng theo từng operation và `status` là `PENDING`, `SUCCEEDED` hoặc `FAILED`. Dưới khóa operation, inbox lưu các quan sát hợp lệ. `PENDING` không làm đổi trạng thái ví/lệnh. Sequence cũ hoặc cùng sequence/cùng trạng thái trả `200` với `applied=false`. Cùng sequence khác trạng thái hoặc kết quả terminal mâu thuẫn trả `409 CALLBACK_CONTRADICTION` và ghi audit. Một kết quả terminal hợp lệ đã đưa deposit vào review vì trần số dư vẫn là bằng chứng terminal của provider.
  - V12 giữ các inbox receipt V11 với sequence trống vì không có bằng chứng số thứ tự gốc. Callback mới yêu cầu sequence. Simulated provider dùng định danh ổn định mới cho payload có sequence khi tiếp tục gửi một lệnh V11.

### 4. Timeout 15 phút & Quyền đối soát của Operator

- Lệnh `PENDING` quá `900s` (15 phút, `pending-timeout-seconds`) được quét sang `NEEDS_REVIEW` (`audit` + `IN_APP` notification `mockbank.needs_review`). **Không bao giờ tự động giải phóng `WITHDRAWAL_HOLD` khi hết hạn.**
- V12 lưu timeout trên từng lệnh khi tiếp nhận. Lệnh V11 kế thừa mặc định `900s`. Thay đổi cấu hình áp dụng cho lệnh mới. Worker và CLI dùng cùng điều kiện quá hạn tại thời điểm đạt ngưỡng, và CLI trả finding `mock_bank_overdue_pending` kèm operation ID khi lệnh vẫn `PENDING`.
- Console `/api/v1/console/mock-bank/operations` chỉ cho phép xem chi tiết và gửi `POST /api/v1/console/mock-bank/operations/{id}/reconcile` (yêu cầu `ADMIN` hiện tại, `X-CSRF-TOKEN`, `reason` hợp lệ). Operator **không được ép trạng thái tùy ý**: hệ thống chỉ truy vấn provider (`Propagation.NEVER`), áp dụng kết quả có chữ ký nếu provider đã chốt, hoặc giữ `NEEDS_REVIEW`.

---

## Hệ quả

- Yêu cầu `WalletService.own()` đọc `availableBalance`, `heldBalance`, `totalBalance` trong một `REPEATABLE READ` snapshot duy nhất.
- `reconciliation_findings()` giữ toàn bộ kiểm tra P0–P1b, các kiểm tra sổ cái/outbox P1c của V11 và kiểm tra `PENDING` quá hạn của V12. Đối soát CLI chỉ đọc.
- Khi nâng một bản V11 đang chạy, dừng ứng dụng V11 trước khi chạy migration owner V12 rồi khởi động ứng dụng mới. V12 yêu cầu sequence cho mọi inbox receipt mới. Volume PostgreSQL và dữ liệu V11 được giữ lại.
