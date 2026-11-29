# P1c-01 — Mock Banking Wireframes (`/app/deposit`, `/app/withdraw`, `/app/mock-bank/operations/:id`, `/console/mock-bank`)

**Liên kết spec:** `UI-14`, `UI-S6`, `UI Spec §3.5`, `US-10`, `FR-B01`.

## 1. Tóm tắt số dư ví (`WalletPanel`)

- Khối ví cá nhân hiển thị đầy đủ 3 chỉ số authoritative từ `/api/v1/wallets/me`:
  - **Số dư khả dụng** (`availableBalance`, VND)
  - **Đang tạm giữ rút tiền** (`heldBalance`, VND — hiển thị nổi bật hoặc nhãn `0 ₫` khi không có hold)
  - **Tổng số dư** (`totalBalance = availableBalance + heldBalance`, VND)
- Hiển thị badge trạng thái ví (`Đang hoạt động` / `Đang khóa`) và không bao giờ cập nhật số dư lạc quan trước khi server xác nhận.

## 2. `/app/deposit` — Nạp tiền ngân hàng mô phỏng

- **Lưu ý môi trường mô phỏng:** Banner rõ ràng: *"Quỹ VND mô phỏng — không nhập mật khẩu ngân hàng thật, OTP hay số thẻ thật."*
- **Form (Fluent `Select` / `Input` / `Field`):**
  - Ngân hàng mô phỏng (`DEMO_BANK_A`, `DEMO_BANK_B`, `DEMO_BANK_C`)
  - Nhãn tài khoản demo (`accountLabel`, ví dụ `Tài khoản Demo Alpha 01`)
  - Số tiền (`1` – `100,000,000` VND, chip gợi ý nhanh `100.000 ₫`, `500.000 ₫`, `1.000.000 ₫`)
  - Khối **Chế độ mô phỏng** chỉ hiển thị khi `capabilities.simulationTriggersEnabled === true`: `Thành công`, `Ngân hàng từ chối sau khi tiếp nhận`, `Timeout — giữ chờ đối soát`, `Callback trùng lặp`.
- **Trạng thái sau submit:**
  - Server trả `202 Accepted` -> chuyển sang trang chi tiết `/app/mock-bank/operations/:id` hoặc hiển thị trạng thái **Đang chờ ngân hàng mô phỏng (`PENDING`)**. Tuyệt đối không hiển thị "Nạp thành công" ở bước `202`.
  - Lưu draft `Idempotency-Key` vào `sessionStorage`; khi lỗi mạng / reload / re-auth, người dùng chỉ thấy cảnh báo *"Chưa nhận được phản hồi xác nhận"* và nút **"Kiểm tra kết quả lệnh"** (`GET /api/v1/commands/MOCK_DEPOSIT/{key}`), không tự động `POST` lại.
- **Danh sách gần đây:** Bảng/danh sách các lệnh nạp gần đây (`GET /api/v1/mock-bank/operations?type=MOCK_DEPOSIT`) để theo dõi `PENDING` / `NEEDS_REVIEW` / `SUCCEEDED` / `FAILED`.

## 3. `/app/withdraw` — Rút tiền ngân hàng mô phỏng (`WITHDRAWAL_HOLD`)

- **Hiển thị trước khi rút:** Tóm tắt `availableBalance` + `heldBalance` + `totalBalance` kèm giải thích *"Khi gửi lệnh rút, tiền sẽ chuyển vào phần tạm giữ (`WITHDRAWAL_HOLD`) cho đến khi ngân hàng hoàn tất hoặc hoàn lại."*
- **Form:** Giống `/app/deposit` cho ngân hàng mô phỏng, nhãn nhận tiền demo, số tiền `<= availableBalance` (tối đa `100,000,000`), simulation trigger khi bật cờ local/demo.
- **Kết quả `202 Accepted`:** Refetch `/api/v1/wallets/me` để người dùng thấy `availableBalance` giảm ngay và `heldBalance` tăng tương ứng (`totalBalance` giữ nguyên), sau đó theo dõi ở `/app/mock-bank/operations/:id`.
- **Lỗi `422 INSUFFICIENT_FUNDS` hoặc `WALLET_LOCKED`:** Giữ nguyên số dư, hiển thị alert lỗi rõ ràng bằng tiếng Việt.

## 4. `/app/mock-bank/operations/:id` — Chi tiết lệnh ngân hàng mô phỏng

- **Trạng thái rõ ràng:**
  - `PENDING`: Badge `Đang xử lý` + polling định kỳ có giới hạn hoặc nút `Làm mới trạng thái`; giải thích không lặp lại thao tác.
  - `NEEDS_REVIEW`: Badge `Cần đối soát (>15 phút hoặc cần kiểm tra)` + thông báo **Khoản tạm giữ rút tiền vẫn được bảo toàn, không tự động giải phóng** (nếu là rút tiền).
  - `SUCCEEDED`: Badge `Hoàn tất` + `providerRef`, `ledgerTransactionId` và số tiền cuối.
  - `FAILED`: Badge `Thất bại` + `failureCode`/`failureMessage` + giải thích hold đã được hoàn lại ví khả dụng (nếu là rút tiền sau accept).
- Hỗ trợ 401 (chuyển login và giữ đường dẫn quay lại), 404 (thao tác không tồn tại hoặc không thuộc quyền sở hữu).

## 5. `/console/mock-bank` — Đối soát Mock Bank cho Operator (`ADMIN`)

- Guard server-side qua `/api/v1/console/access` + từng endpoint `/api/v1/console/mock-bank/**`. User thường nhận màn hình 403 an toàn.
- Danh sách bộ lọc `type` (`MOCK_DEPOSIT` / `MOCK_WITHDRAWAL`), `status` (`PENDING` / `NEEDS_REVIEW` / `SUCCEEDED` / `FAILED`), `walletId`.
- Chi tiết một thao tác hiển thị: thông tin lệnh, số dư `WITHDRAWAL_HOLD` hiện tại, trạng thái `mock_bank_outbox`, danh sách `mock_bank_callback_inbox` receipts, bút toán ledger (nếu có) và lịch sử audit IDs.
- **Hành động duy nhất:** Dialog xác nhận **"Đối soát với nhà cung cấp mô phỏng"** (`POST /api/v1/console/mock-bank/operations/{id}/reconcile`) yêu cầu nhập `reason` (`1..500` ký tự); tuyệt đối **không có nút ép Thành công / Thất bại tùy ý**.

## 6. Accessibility & Responsive (320px / Zoom 200%)

- Fluent UI v9 controls với semantic tokens (`tokens.color*`), contrast `>= 4.5:1`, keyboard navigation đầy đủ, focus trap & focus return ở dialog đối soát, không overflow ngang ở 320px hoặc 200% zoom, kiểm tra `@axe-core/playwright`.
