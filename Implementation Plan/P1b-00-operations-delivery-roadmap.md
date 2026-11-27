# P1b — Operations & Delivery: roadmap và kế hoạch toàn phase

**Ngày:** 02/11/2026

**Trạng thái:** VERIFIED — tất cả 6 slice đã implement, backend 157/157, frontend 72/72, E2E 60/60, packaged restart và đối soát PASS cả local lẫn [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928); P1b DoD closed.

**Goal:** Hoàn thiện delivery bất đồng bộ, vận hành có phân quyền và xuất lịch sử an toàn trên nền P1a đã verified.

**Architecture:** Giữ modular monolith, một PostgreSQL và một artifact phục vụ SPA/API cùng origin. Money transaction chỉ ghi event bền vững; polling worker xử lý notification/webhook sau commit. Console gọi application APIs, không sửa ledger/projection; reporting dùng owned read models.

**Tech Stack:** Java 21/Spring Boot/PostgreSQL/Flyway; React/TypeScript strict/Vite/Fluent UI React v9, Fluent 2 và TanStack Query; các phiên bản đang pin trong manifests.

**Spec:** [PRD](../Docs/NexaPay_PRD_v0.1.md) §§6–9/13, [ADR-001](../Docs/adr/ADR-001-project-baseline.md) D09–10/12–13/16/18, [Architecture](../Docs/NexaPay_SYSTEM_ARCHITECTURE_v0.1.md) §§8/10–13, [Money Spec](../Docs/NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md) §§2–4, [UI Spec](../Docs/NexaPay_UIUX_DESIGN_SPEC_v0.1.md) UI-15–18/UI-S5.

## 1. Đánh giá điểm xuất phát (baseline trước triển khai P1b)

- P0 và P1a đã có identity/session/CSRF, wallet/ledger/funding/P2P/history, merchant, payment và full/partial refund; MM-01–09 là regression bắt buộc.
- Baseline evidence có trước lượt lập plan: code `1051349`, docs `ae435e5`, [CI P1a passed](https://github.com/anhkhuong04/NexaPay/actions/runs/41441983900): 85 backend, 51 frontend unit, 44 E2E. Đây không phải kết quả chạy P1b hoặc kiểm thử lại trong lượt này.
- Code chưa có module outbox/notification/webhook/administration/reporting. `ADMIN` được schema cho phép nhưng signup không cấp; `SecurityConfiguration` hiện chỉ yêu cầu authenticated cho các API còn lại. Không được coi đó là Console RBAC đã hoàn thiện.
- Money transaction và audit đã commit cùng nhau; đây là điểm gắn outbox. `audit_events` hiện thiếu reason/before/after; `LedgerAccounts` chưa có capability đổi status. `ledger_accounts.status` là nguồn trạng thái ví.
- `HistoryService` đã có owned read model/filter/keyset; Business có payment/refund queries riêng. CSV phải dùng chung query semantics, không xuất toàn DB rồi lọc bằng frontend.
- App shell hiện có Wallet/Business; `App.tsx`, `session.ts`, `SpaController` đều cần mở rộng có kiểm soát. API helper hiện đọc JSON, chưa phù hợp tải CSV.
- Flyway hiện V1–V6. Migrations mới dùng số tiếp theo khi thực thi; không sửa migration đã áp dụng hoặc reset volume để vượt lỗi.

## 2. Lựa chọn cách triển khai

Chọn các vertical slice có UI/API/test riêng. Nếu làm toàn bộ backend rồi mới UI, lỗi permission và recovery sẽ lộ muộn. Nếu gộp Console và webhook vào một slice, phạm vi review quá lớn và khó xác định gate nào chặn release. Chia sáu slice bên dưới giúp nghiệm thu riêng nhưng giữ một hợp đồng event và một cơ chế retry.

Không cần Kafka, Redis, microservices, OIDC, WebSocket/SSE hoặc một thư viện UI khác. Notification polling/refetch đủ cho mục tiêu demo. P1b không thay synchronous money results thành 202/PENDING.

## 3. Global constraints

- Simulated funds only; money là integer VND, JSON string; chỉ MoneyPostingService ghi ledger/balance projection.
- Business result + money + command result + audit + outbox fact commit atomic; technical rollback không phát event; terminal replay không tạo event mới.
- Không HTTP trong money transaction hoặc khi đang giữ DB row lock của dispatcher. At-least-once, không tuyên bố exactly-once delivery.
- Lease **30s**, outbound timeout **5s**, HMAC-SHA256 timestamp + raw payload, timestamp tolerance **5m**, timestamp mới mỗi attempt; stable event ID và receiver dedup bền vững.
- Webhook tối đa **8 attempts**: ngay, +10s, +30s, +2m, +10m, +30m, +2h, +6h; FAILED sau attempt 8. Target allowlist từ environment, redirects tắt, HTTPS khi public, không nhận URL tùy ý từ merchant.
- Notification unique **(recipient,eventId)**. Một recipient có nhiều vai trò không nhận bản ghi trùng; workspace chỉ điều khiển phạm vi hiển thị/link hợp lệ.
- Session cùng origin, CSRF cho browser mutations; 401 chưa login, 403 thiếu workspace permission, 404 unrelated owned resource. ADMIN không được bỏ qua ownership tại API Wallet/Business thông thường.
- Lock/unlock cần reason và audit cùng transaction, serialize trên account row như money commands; không khóa login/history, không sửa balance, không khóa system account. Refund về payer gốc LOCKED vẫn hợp lệ.
- CSV owned history tối đa **10000 rows**, cùng filters/timezone, reject khi vượt giới hạn, quote/escape và chống formula injection. Không PDF hoặc admin bulk export.
- Giữ MM-01–09; MM-10–11 thuộc P1c. Không thêm mock bank/hold/callback vào P1b.

## 4. Roadmap, dependencies và điểm commit

| Slice | Kết quả có thể nghiệm thu | Phụ thuộc | Mức công việc tương đối |
|---|---|---|---|
| [P1b-01 — Outbox & Notifications](P1b-01-outbox-notifications.md) | Event atomic, fan-out/lease/retry, inbox Wallet/Business | P1a verified | Lớn; ưu tiên đầu tiên vì chạm mọi money transaction |
| [P1b-02 — Console Access & Wallet Operations](P1b-02-console-access-wallet-operations.md) | Cấp/thu hồi ADMIN có kiểm soát, Console users/wallet, lock/unlock + reason/audit | P1b-01 để giữ một baseline migration/contract thống nhất | Lớn; rủi ro quyền và race với money |
| [P1b-03 — Webhook & Delivery Recovery](P1b-03-webhook-delivery.md) | Signed delivery, demo receiver, retry/dedup, owner status và operator retry | P1b-01, P1b-02 | Lớn; nhiều failure modes |
| [P1b-04 — Console Investigation & Audit](P1b-04-console-investigation.md) | Tra cứu transaction/audit, timeline và overview thật | P1b-01–03 | Vừa; chủ yếu read model/permission |
| [P1b-05 — Owned CSV Export](P1b-05-owned-csv-export.md) | Export Wallet/Business cùng filter, bounded/safe CSV | P1a read models; tích hợp sau P1b-04 để tránh sửa shell/contract đồng thời | Vừa; security/data consistency |
| [P1b-06 — Release Readiness](P1b-06-release-readiness.md) | Đóng toàn bộ PB gates, CI/runtime/restart/migration evidence | P1b-01–05 | Vừa; không phải task bù tất cả tests còn thiếu |

Thứ tự mặc định: **01 → 02 → 03 → 04 → 05 → 06**. 02 và 05 độc lập về nghiệp vụ với một số slice khác nhưng không cần chạy nhiều agent; các file shell/API/migration dùng chung nên thực hiện tuần tự. Mỗi plan có milestone backend/UI/evidence và commit cụ thể; không dồn toàn phase vào một commit. Chưa có giờ/tuần, deadline hoặc ngân sách nên không gán ngày hoàn thành hay hứa public deployment.

## 5. Những chi tiết cần chốt trong task contract

Baseline đã Accepted; các dòng dưới là **khuyến nghị triển khai**, chưa phải behavior được implement/verified hoặc quyết định Accepted mới. Trước code, slice sở hữu phải ghi rõ lựa chọn vào contract/spec; thay đổi quyền, tiền hoặc recovery đã Accepted phải có ADR tiếp theo và đồng bộ tài liệu liên quan. Không cần hỏi lại stack/phạm vi baseline.

| Điểm còn thiếu chi tiết | Khuyến nghị và nơi chốt |
|---|---|
| Event catalog/aggregate version | 01: chỉ SUCCEEDED funding/P2P/payment/refund phát fact ở P1b; failed vẫn có audit/Console. Payment capture và refund dùng cùng payment aggregate version tăng dưới payment lock; không dùng timestamp làm version. Không phát lại lịch sử trước migration. |
| Outbox ownership/fan-out | 01: `notification` sở hữu immutable event, dispatch theo consumer và in-app projection; webhook là consumer cùng module. Tách consumer progress để lỗi notification không chặn webhook. Producers chỉ phụ thuộc API append, notification không gọi lại money services. |
| Retry anchor | 01/03: đề xuất các mốc +10s…+6h là **delay sau lần thất bại trước**, không phải tất cả tính từ lúc tạo event. Ghi rõ trong ADR/config trước triển khai vì baseline chưa nói anchor. Worker muộn không gửi một loạt catch-up attempts. |
| Worker tuning/internal retry | 01: đề xuất poll 1s/batch 25, bounded config; dispatch nội bộ dùng cùng lịch 8 attempts, FAILED vẫn giữ fact và retry thủ công có audit ở 03. Các số mới là đề xuất config, không phải thành tích tải hoặc mặc định Accepted hiện hữu. |
| ADMIN bootstrap/revocation | 02: công cụ offline owner-only, target UUID/action/reason/operator reference tường minh; không web role-management API, default admin/password hoặc signup role field. Audit phân biệt SYSTEM/USER cho offline operator, runtime check role hiện tại để revoke có hiệu lực với session cũ. Ghi decision trước implementation. |
| Receiver và auth boundary | 03: receiver demo trong artifact hiện tại, contract machine-to-machine riêng có HMAC + durable inbox; browser không được dùng nó như API money. Chỉ endpoint receiver được miễn session/CSRF và phải verify chữ ký trước side effect. Đây là đề xuất contract cần review security, không tắt CSRF toàn API. |
| Operator retry | 03: chỉ ADMIN, reason bắt buộc, cycle mới tối đa 8 attempts trên cùng event/delivery; giữ cycle/attempt history. Chỉ retry FAILED, concurrent retry serialize và trả existing pending cycle; không retry DELIVERED hoặc sửa payload. |
| CSV/timezone | 05: một export cho một workspace: personal history hoặc merchant payments/refunds; timestamp UTC ISO-8601, UI ghi rõ UTC. Khoảng [from,to), ordering và status semantics giống màn hình tương ứng; không tạo ledger statement tổng hợp hay generic audit export. |

## 6. Hợp đồng giữa các slice

Tên dưới là **đích thiết kế**; endpoint mới chưa tồn tại. DTO/schema chi tiết nằm trong OpenAPI từng slice trước code.

- `notification.BusinessEvents.append(EventDraft): UUID`: MANDATORY transaction; envelope `{id,type,aggregateType,aggregateId,aggregateVersion,occurredAt,schemaVersion,data}`. Data chỉ IDs/money strings/status cần thiết; recipient routing nội bộ không nằm trong external payload. Unique business fact và aggregate/version; replay không gọi append.
- `notification.NotificationQueries.list(actor, workspace, merchantId?, filters): NotificationPage`; mark-read idempotent, ownership server-side. Một record `(recipient,eventId)`, hợp nhất audience khi một user là cả payer/owner.
- `identity.AdminAccess.requireCurrentAdmin(actorId): void`: 02 cung cấp, 03/04 dùng, không tin cached principal role hoặc client roles.
- `administration.WalletOperations.changeStatus(actorId, walletId, expectedStatus, targetStatus, reason, correlationId): WalletStatusResult`: 02 cung cấp; recheck ADMIN rồi gọi `wallet.WalletAdministration.applyStatus` trong cùng transaction, lock account, status + audit atomic. Không trả API trực tiếp từ ledger; không dùng hàm này để post tiền.
- `notification.DeliveryOperations.retry(actorId, deliveryId, reason, correlationId): DeliveryView`: 03 cung cấp; dùng AdminAccess, giữ stable event ID/bytes và audit. 04 chỉ hiển thị/delegate, không tạo đường retry khác.
- `history.HistoryQueries`/merchant payment-refund read APIs: 05 tách shared filters/query logic từ implementation hiện tại khi cần; reporting không import repositories của module khác.
- `wallet`/`ledger` không import `identity.AdminAccess` vì identity đã phụ thuộc wallet khi signup; guard thuộc entry point `administration`, capability nội bộ chỉ được gọi sau authorization. `administration` gọi public application/query APIs; có thể có SQL read model join các bảng cho investigation như HistoryService, không ghi trực tiếp bảng của module khác. `ArchitectureTest` phải tiếp tục không cycle.

## 7. Review focus và acceptance toàn phase

Các PB IDs chỉ là **ID kiểm chứng trong plan**, không thay FR/BR/MM trong baseline. Tất cả đều NOT RUN ở thời điểm lập kế hoạch.

| Gate | Assertions phải có | Slice sở hữu |
|---|---|---|
| PB-01 Atomic event | Money+result+audit+event cùng commit; insert event lỗi rollback tất cả; replay/commit-loss không nhân event hoặc ledger; old data không bị gửi lại | 01 |
| PB-02 Worker recovery | Hai worker claim không cùng owner; crash sau claim/lease expiry được phục hồi; stale ack bị từ chối; không giữ row lock trong HTTP | 01,03 |
| PB-03 In-app | Failure/restart retry, unique recipient/event, owner privacy/mark-read/CSRF, account/workspace cache isolation | 01 |
| PB-04 Webhook authenticity | Raw-byte HMAC, timestamp cũ/tương lai >5m bị từ chối, malformed signature, new timestamp retry, constant-time verify | 03 |
| PB-05 Delivery correctness | Send-before-ack crash → duplicate receiver receipt nhưng một effect; out-of-order version không làm lùi projection; 8 failures → FAILED; audited concurrent manual retry giữ event/attempt history | 03 |
| PB-06 Destination safety | URL ngoài allowlist/redirect/private target không được cấu hình rõ bị chặn; HTTP chỉ local receiver explicit, public bắt buộc HTTPS; secret không ra log/API | 03 |
| PB-07 Console permission | Anonymous/user/owner không thành ADMIN; forged role/actor và stale ADMIN session bị chặn; bootstrap/revoke audited; 401/403/404 theo contract | 02,04 |
| PB-08 Wallet operation | Blank reason/stale expectedStatus rejected; status+audit rollback atomic; race lock với funding/P2P/pay/refund đúng row order; refund về locked payer vẫn thành công; balance/ledger không đổi bởi lock | 02 |
| PB-09 Investigation | Search/detail/timeline đúng IDs/status/time/account, failed attempts không bị mất, audit đọc điều tra có phân quyền/record, không PII/secret thừa | 04 |
| PB-10 CSV | Own scope, exact filter/time/order, empty/boundary 10000/10001, formula/control/quote/newline/Unicode, concurrent writes snapshot, download errors không thành file giả | 05 |
| PB-11 Connected UI | Desktop/mobile, keyboard/focus/axe/320px/zoom; nav/login/re-auth/cache isolation; notification/delivery lỗi không biến payment SUCCEEDED thành FAILED | 01–05, tích hợp 06 |
| PB-12 Release | V6→migrations mới giữ dữ liệu, clean Flyway, same-origin packaged runtime restart, reconcile=0, MM-01–09 regression, CI evidence; public smoke chỉ khi thật sự deploy | 06 |

Năm failure modes ưu tiên review: stale lease/late ack (01/03), stale ADMIN session (02), payload raw bytes và clock skew (03), CSV công thức sau whitespace/control (05), export trong lúc ghi tiền (05). Mỗi trường hợp đã có gate/test owner bên trên.

## 8. Verification commands dùng chung

Các commands dưới lấy từ manifests/wrappers/CI hiện có; **là hướng dẫn sẽ chạy khi implement**, chưa chạy trong lượt docs-only này. Test classes/specs mới được nêu trong từng slice là file dự kiến, chưa có ở baseline.

**Backend — từ `backend/`, Docker chạy cho PostgreSQL Testcontainers:**

```powershell
./mvnw.cmd -B -ntp verify
./mvnw.cmd -B -ntp -Pweb verify
```

Lệnh đầu cho slice/backend; lệnh thứ hai cho packaged integration/release. Linux CI dùng `./mvnw`. Expected: BUILD SUCCESS, không skip PostgreSQL/invariant tests. Targeted RED/GREEN: thêm `'-Dtest=TestClassA,TestClassB'` sau `verify`, dùng đúng class trong plan; RED vì assertion behavior thiếu, không coi thiếu test/compiler lỗi là bằng chứng nghiệp vụ.

**Frontend — từ `frontend/`:**

```powershell
npm run format:check
npm run lint
npm run test
npm run build
npm audit --audit-level=moderate
npm run test:e2e -- e2e/notifications.spec.ts
```

E2E filename thay bằng spec slice; release chạy `npm run test:e2e` toàn bộ. Expected: exit 0, assertion thật trên API/DB, desktop/mobile đều đạt. Dùng runtime thật, `E2E_BASE_URL` khi khác default8080; không mock tiền hoặc bật production fault API.

**Root — runtime/migration/reconciliation:**

```powershell
docker compose --env-file .env -f infra/compose.yaml config --quiet
node infra/runtime-smoke.mjs
Get-Content infra/reconcile.sql -Raw | docker compose --env-file .env -f infra/compose.yaml exec -T db psql -U nexapay_app -d nexapay
```

Smoke script tự quản lý JAR ở18081, DB theo `.env`; tránh xung đột app đang chạy, giữ volume. Expected: smoke exit0 và reconciliation 0 findings. Migration tests dùng disposable Testcontainers/DB riêng, không dùng `down -v`/reset dữ liệu user. Không in `.env`/secrets.

## 9. Execution và tiến độ

> Khi được yêu cầu implement, dùng `nexapay-vertical-slice` cùng `superpowers:executing-plans`, thêm money/UI/verification skills theo impact. Đọc scoped AGENTS, spec và slice plan; thực hiện từng milestone, kiểm chứng trước commit. Không tự bắt đầu toàn P1b khi user chỉ giao một slice.

- [x] Đọc baseline và đối chiếu actual code/manifests/migrations/tests.
- [x] Phân tích dependencies, technical gaps, FR/BR/US và PB acceptance.
- [x] Tạo sáu slice plans, cập nhật documentation index, self-review coverage/type/link consistency.
- [x] P1b-01 implemented + local evidence (97 backend/53 unit/4 E2E); release closure/restart ở06.
- [x] P1b-02 implemented + local evidence (110 backend/57 unit/2 Console E2E); expanded race/release closure ở06.
- [x] P1b-03 implemented + local evidence; local release evidence ở06; remote CI pending.
- [x] P1b-04 implemented + local evidence; local release evidence ở06; remote CI pending.
- [x] P1b-05 implemented + local evidence; local release evidence ở06; remote CI pending.
- [x] P1b-06 local verification complete; actual evidence/matrix/runbook ở06.
- [x] Remote CI PASS cho final P1b commit (`9411056`): [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928); P1b DoD closed.

Chỉ đánh dấu slice/gate VERIFIED khi có command, exit/result, commit/runtime và hạn chế thực tế. Không dùng các số test P1a làm evidence P1b. Toàn bộ local + CI verification cho P1b đã hoàn tất và đóng DoD; public deployment có điều kiện host/ngân sách (chưa chạy) và P1c ngoài scope.

Execution 03/11/2026: P1b-03 receiver/transport/scoped delivery APIs/audited recovery/UI implemented locally; transport20, expanded delivery11 and connected desktop/mobile2 passed. P1b-04/05 complete locally, Important audit scope fixed by additive V10; backend157/157/frontend70/70/runtime restart passed; E2E60/60 passed; remote CI tracked in06.
