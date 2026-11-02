# ADR-002 — P1b delivery và vận hành

**Ngày:** 02/11/2026
**Status:** Accepted for implementation theo yêu cầu triển khai các plan P1b; không phải evidence đã verified.
**Sources:** [ADR-001](ADR-001-project-baseline.md), [P1b roadmap](../../Implementation%20Plan/P1b-00-operations-delivery-roadmap.md).

## Quyết định bổ sung

1. Outbox thuộc notification; producers append event immutable trong money TX. Funding/P2P version1; payment capture/refund chia publication sequence dưới business lock. Payment cũ bắt đầu sequence khi có event mới; không backfill/sending old business data. Chỉ successful funding/transfer/payment/refund có fact; failed results giữ audit/history.
2. Poll default1000ms, batch tối đa25 theo processing capacity; DB lease30s và fenced acknowledgment. Consumer progress riêng. Retry delay sau failure trước: 10s,30s,2m,10m,30m,2h,6h; tổng8 attempts/cycle. Internal dispatch và webhook cùng policy; crash reservation vẫn tính attempt. Event/attempt history không bị xóa khi FAILED.
3. Operator retry chỉ current ADMIN, reason bắt buộc; FAILED mở cycle mới, giữ event/delivery/serialized bytes; concurrent retry pending cycle trả existing. Không retry DELIVERED, không gọi money command.
4. ADMIN chỉ cấp/thu hồi bằng offline owner tooling với target UUID/reason/operatorRef; runtime không INSERT ADMIN. Offline audit actor SYSTEM, user operations actor USER. Current DB role/activity được recheck ở privileged application entry points, không tin session authorities snapshot.
5. Wallet status mutation guard tại administration; wallet/ledger không phụ thuộc identity. Lock account row như money, status+reason/before/after audit atomic; no-op không tạo transition, stale expectedStatus409. Chỉ PERSONAL/MERCHANT, không set balance/system account status.
6. Receiver demo contract riêng trong cùng artifact: POST /api/v1/demo-webhooks/events, HMAC trước side effect; chỉ exact receiver POST miễn session/CSRF. Ký UTF-8 `timestamp.rawBody`, HMAC-SHA256 v1 hex, timestamp Unix seconds, abs skew<=300s. Event ID header/body trùng, durable inbox unique ID+hash, version không regress. No money execution tại receiver.
7. Destination cố định từ environment allowlist, không merchant URL input; no redirects,5s timeout, HTTPS trừ loopback local profile explicitly configured. Public deployment cần network restriction riêng và HTTPS, không được coi local validation là public smoke.
8. CSV từ một REPEATABLE READ snapshot,10001-row probe, max10000 data rows; UTC [from,to), reject422 khi quá limit, empty header-only. Shared filters với list; prefix apostrophe risky user text sau leading whitespace/control, RFC-style quote/escape. Không PDF/admin audit export.

## Hệ quả

At-least-once đòi durable dedup và fenced ack, không exactly-once HTTP. Cấp ADMIN cần operator có DB owner connection riêng; không seed credentials. Background delivery lỗi không rollback money đã commit. Thay đổi policy sau này phải version/change log tương ứng; tests và evidence nằm trong slice plans.

**Implementation detail02:** Narrow DB wallet-status capability cũng kiểm tra current ADMIN, reason và append audit, chặn raw runtime calls bỏ audit. Audit dùng clock_timestamp sau lock, không CURRENT_TIMESTAMP của lúc transaction bắt đầu chờ; race test yêu cầu phản ánh đúng thứ tự money/lock.

**03/11/2026 — Receiver ingress budget:** Default300 requests/phút/process (UTC fixed minute window), config `NEXAPAY_WEBHOOK_RECEIVER_REQUESTS_PER_MINUTE`1..100000; tính cả signature failures trước parse/DB effects.429 dùng automatic retry policy hiện hữu; không đổi money state hoặc receiver dedup. Một receiver demo/monolith dùng budget toàn instance, không lưu IP/PII hoặc thêm external cache. Public edge/network limits vẫn thuộc deployment riêng. URI syntax/configuration errors không giữ raw credential-bearing value trong exception chain.

**03/11/2026 — Deployment migration boundary:** Cùng artifact có owner-only `NEXAPAY_MIGRATE_ONLY=true` job, thoát trước Spring HTTP/auth/app datasource. Compose/CI runtime đặt Flyway disabled và bỏ DB owner credentials khỏi web process; không đổi schema migration/checksum hoặc application DB grants. Developer startup compatibility giữ nguyên.

**03/11/2026 — Investigation audit scope:** Additive V10 `audit_events.query_scope` JSONB nullable, immutable/bounded2048 characters. Authorized query access stores allowlisted IDs/enums/canonical UTC bounds/limit/cursor presence; user search stores NONE/ID/NAME and exact UUID only. No raw name/cursor/result snapshot. Transaction account scope becomes resource when no transaction ID; audit search records target actor/action/resource separately. One audit per successful request, fail closed if audit insert fails; historical rows remain NULL without invented backfill.
