# ADR-004 · Merchant Sandbox và WorkspaceEcommerce

**Ngày** 29/11/2026. **Trạng thái** đã chốt trong phạm vi P2 theo yêu cầu triển khai.

## Quyết định

- Một credential backend cho một merchant demo, lưu qua cấu hình server. NexaPay kiểm tra merchant và OWNER cấu hình qua use case hiện có. Sandbox mặc định tắt, API riêng và chỉ nhận bearer key. API trình duyệt tiếp tục dùng session và CSRF.
- Bản ghi liên kết V13 có khóa merchant và UUID đơn ở WorkspaceEcommerce. Tạo checkout và liên kết trong cùng transaction. Mã đơn cũng là idempotency key của hợp đồng đối tác. Request checkout và capture tiếp tục đi qua module payment và ledger hiện có.
- Giữ webhook v1 và địa chỉ cho phép trong ADR-002. Khi bật sandbox, chỉ sự kiện của merchant cấu hình được gửi đến receiver đã chọn. Backend WorkspaceEcommerce xác minh sự kiện, tra cứu capture, đối chiếu mã đơn, tổng tiền và tiền tệ trước khi ghi nhận. Receiver áp dụng capture tối đa một lần theo khóa payment transaction, sử dụng outbox vận chuyển đã có.
- Trang kết quả WorkspaceEcommerce nằm ở website gốc khi khách mở NexaPay ở tab riêng. Kết quả được đọc từ backend WorkspaceEcommerce. Token theo đơn nằm trong URL fragment và chỉ được gửi tới backend WorkspaceEcommerce.

## Phạm vi sử dụng

WorkspaceEcommerce là merchant demo. Cả hai hệ thống giữ cơ sở dữ liệu riêng và chỉ dùng VND mô phỏng. Cấu hình demo dùng một merchant cùng một địa chỉ webhook được cấp phép.
