# P1b-03 — Delivery investigation

Business /business/webhook-deliveries → owned list status/time → detail event/payment references and paged cycle/attempt/error timeline. Merchant can observe; no arbitrary target URL, body edit or retry control.

Console /console/deliveries → IN_APP/WEBHOOK/status filters → detail → retry only FAILED → reason and explicit review → authoritative existing/new cycle refetch. Loading/empty/error/401/403/404, expired role, pending/RETRY/DELIVERED/FAILED and unknown response handled without changing payment/refund receipt.

Delivery failure text: “Giao dịch đã được ghi nhận. Gửi thông báo chưa hoàn tất.” Link back to authorized payment/refund details. Attempts show safe status/error/UTC times; no secret/raw auth headers/URL credentials. Keep old cycles visible through pagination. Scoped query keys actor/workspace/merchant and cancellation/cache isolation.

Fluent v9 controls/tokens; keyboard/focus/320px/zoom/axe with full reports and documented upstream-only Tabster sentinel classification from02. UI acceptance requires real API/DB, no fake success or production fault endpoints.
