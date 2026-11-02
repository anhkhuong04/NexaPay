# P1b-02 — Console users và lock wallet

FR-AD01/02, US-11. /console/users → bounded ID/display-name/status search → user detail với personal/merchant wallets → Khóa/Mở khóa → current/target status + reason bắt buộc → confirm → authoritative status/refetch.

States loading/empty/401/403/not found, conflict409 refetch, failure giữ trạng thái cũ; không optimistic lock hoặc balance editor. Reason plain text1..500/no controls. Current ADMIN authorization phải từ server; revoke clears privileged cache/navigation. Fluent tokens, semantic list/table, accessible confirmation, keyboard/focus,320px/zoom. Không menu future pages trước khi có backend thật.

## Accessibility verification boundary

Dialog dùng per-wallet Fluent DialogTrigger, autofocus reason, Escape/Tab trap/focus return kiểm thử trong Chromium. Unit JSDOM mô phỏng geometry visible cho Tabster (offsetParent/body rect) vì JSDOM không có layout; không query hidden controls để lấy kết quả pass.

Full axe reports được lưu. Chỉ finding aria-hidden-focus trên direct-body `i[data-tabster-dummy]` focus proxies được phân loại vendor-only theo [Microsoft maintainer #288](https://github.com/microsoft/tabster/issues/288) và [repro #601](https://github.com/microsoft/tabster/issues/601); mọi application node/rule khác vẫn phải đạt. Không patch DOM aria/tabindex của thư viện, không disable toàn rule. Đây là giới hạn upstream được báo riêng, không claim certification WCAG hoặc zero findings trên toàn library DOM.
