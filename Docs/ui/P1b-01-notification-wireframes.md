# P1b-01 — Notification inbox states

FR-N01/US-12. Routes /app/notifications và /business/notifications.

Sidebar link/badge → heading Thông báo → filter Tất cả/Chưa đọc → list event type, UTC time, Đã đọc/Chưa đọc, owned detail link, Đánh dấu đã đọc → cursor Thêm thông báo.

States: loading; empty; fetch error với retry; 401 re-auth; business membership denied; failed mark-read giữ unread và hiện error. Không optimistic money status. In-app hoặc webhook lỗi không làm payment SUCCEEDED thành FAILED.

Fluent v9 controls/tokens, semantic list, visible labels, keyboard focus, aria-label unread badge. Query scope actor/workspace/merchant; logout cancels/clears, obsolete result không qua actor mới. Poll khi visible, không background polling sau logout. 320px/zoom/mobile/axe kiểm tra khi connect; chưa có evidence UI ở tài liệu thiết kế này.
