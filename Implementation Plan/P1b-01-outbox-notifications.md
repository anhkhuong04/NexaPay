# P1b-01 — Transactional Outbox & In-app Notifications

> **Agent execution:** Khi được giao implement, dùng `nexapay-vertical-slice` và `superpowers:executing-plans`; money/UI/verification skills theo impact. Thực hiện checkbox theo thứ tự, kiểm chứng trước commit.

**Ngày:** 02/11/2026

**Trạng thái:** VERIFIED — final backend 157/157, frontend 72/72, connected desktop/mobile 60/60, packaged restart PASS; [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928) PASS và đóng P1b DoD ở 06.

**Goal:** Successful money commands tạo fact atomic và notification bền vững cho đúng người, không phụ thuộc thành công của delivery.

**Architecture:** `notification` sở hữu immutable outbox event, consumer dispatch/lease và inbox projection; producers chỉ gọi append API trong transaction hiện có. Dispatcher claim bằng transaction ngắn, xử lý sau commit, ack có lease token.

**Tech Stack:** Stack/manifests hiện hữu; không broker, event registry khác hoặc UI kit mới.

**Spec:** [Master plan](P1b-00-operations-delivery-roadmap.md), FR-N01/FR-T04/FR-L01/FR-AU01/FR-A04, US-12, BR-19/20/23; Architecture §8 và Money Spec §§3–4.

**Dependencies:** P1a verified; cung cấp nền cho 02–04.

## Global constraints và review focus

Áp dụng toàn bộ constraints/commands/PB gates từ master. Lease30s; internal retry config/anchor phải ghi vào contract trước code. Không backfill event từ dữ liệu P0/P1a cũ. Ưu tiên review: atomic rollback, hai worker/restart/stale ack, một recipient nhiều workspace và terminal replay sau wallet status thay đổi.

## File map và interfaces

Paths Java main/test dưới `backend/src/main/java/vn/nexapay/` và `backend/src/test/java/vn/nexapay/`.

- Tạo `notification/BusinessEvents.java`, `EventDraft.java`, `NotificationTarget.java`, `OutboxStore.java`, `OutboxDispatcher.java`, `NotificationConsumer.java`, `NotificationQueries.java`, `NotificationController.java`, `NotificationPolicy.java` và các DTO/row mapper nội bộ tập trung đúng trách nhiệm.
- Sửa `funding/FundingTransaction.java`, `transfer/TransferTransaction.java`, `payment/PaymentTransaction.java`, `refund/RefundTransaction.java`; migration additive kế tiếp trong `backend/src/main/resources/db/migration/`; config worker trong `application*.yml` hiện có.
- Tạo tests `OutboxIntegrationTest.java`, `NotificationIntegrationTest.java`; mở rộng money integration tests hiện hữu và `ArchitectureTest.java`.
- Tạo `frontend/src/notification.ts`, `NotificationPages.tsx`, `NotificationPages.test.tsx`, `frontend/e2e/notifications.spec.ts`; sửa `App.tsx`, `api.ts`, `session.ts`, backend `shared/SpaController.java`.
- Tạo `Docs/api/p1b-01.openapi.yaml`, `Docs/ui/P1b-01-notification-wireframes.md`; cập nhật Architecture/ADR defaults khi chốt technical proposals ở master.

**Consumes:** producer-owned IDs/money result/recipients, existing command claim/replay/audit boundaries. Không gọi HTTP hoặc consumer trong append.

**Produces:**

- `EventDraft(String type, String aggregateType, UUID aggregateId, long aggregateVersion, Instant occurredAt, int schemaVersion, Map<String,Object> data, List<NotificationTarget> recipients, UUID merchantId)`; `NotificationTarget(UUID userId, String workspace, UUID merchantId)`; nullable merchantId chỉ khi không có merchant. Validate payload theo event type, không nhận map từ HTTP client.
- `BusinessEvents.append(EventDraft): UUID` MANDATORY; server sinh stable event ID, unique aggregate/type/version fact và `(aggregateType,aggregateId,aggregateVersion)`. Data money dùng string, không note/email/tokens; envelope serialize lưu byte UTF-8 một lần để webhook dùng lại.
- `NotificationQueries.list(UUID actor, String workspace, UUID merchantId, int limit, String cursor, Boolean unread): NotificationPage`; page default20/max100, order occurredAt/id giảm dần. `markRead(UUID actor, UUID notificationId): void`, idempotent, unrelated404. Hợp nhất target cùng user/event, giữ audiences để lọc workspace hợp lệ.
- GET `/api/v1/notifications?workspace=PERSONAL|BUSINESS&merchantId=...&unread=...&limit=...&cursor=...`; GET `/api/v1/notifications/unread-count` cùng scope; POST `/{id}/read` + CSRF. Personal scope từ actor; business kiểm tra membership hiện tại. Count/list cùng scope, không có endpoint chọn recipient khác.
- UI `/app/notifications`, `/business/notifications`; badge accessible; chỉ link tới owned detail routes, lấy money state từ query nguồn.

## Task 1 — Contract, schema và producer atomicity

- [x] Chốt catalog: `funding.succeeded`, `transfer.succeeded`, `payment.succeeded`, `refund.succeeded`; funding→actor, transfer→sender/recipient, payment/refund→payer/merchant OWNER. Failed commands vẫn có audit/history, không tạo success notification. Không gửi event request create/cancel/expire trong slice này.
- [x] Chốt payment aggregate publication version: capture version1; mỗi successful refund tăng version dưới cùng payment lock; refund event mang refundId và paymentId, amount/currency, cumulative refundedAmount/refundStatus. Payment trước P1b chưa có event bắt đầu publication sequence ở refund đầu tiên; receiver không giả định đã nhận capture. Funding/transfer mỗi aggregate một version1. Không dùng thứ tự event để suy ra wallet balance.
- [x] Viết OpenAPI/DDL contract: immutable `outbox_events`; `outbox_dispatches` unique(event,consumer), state READY/LEASED/RETRY/COMPLETED/FAILED, lease token/expiry/attempt/nextAt/error code; `notifications` unique(recipient,event), readAt và audiences. Không dùng IN_APP completion để suy ra webhook delivered;03 WEBHOOK dispatch chỉ COMPLETED khi HTTP2xx đã được ACK. App-role grants hẹp, constraints payload/version/linkage, indexes due work/recipient cursor; migrations giữ V1–V6.
- [x] RED `OutboxIntegrationTest.moneyAuditCommandAndEventCommitTogether`, `eventInsertFailureRollsBackMoneyAndKey`, `sameKeyAndCommitLossCreateOneFact`, `failedAndTechnicalRollbackPublishNoSuccess`, `existingDataIsNotBackfilled`; assertions: đúng số journals/commands/audit/events, rollback không tiêu quota/balance. Chạy targeted backend verify theo master và xác nhận assertion fail trước behavior mới.
- [x] Implement append và hooks **sau replay branch**, trong transaction money hiện hữu; tăng publication version cùng commit. Không biến lỗi serialize/outbox insert thành delivery warning rồi cho money commit.
- [x] GREEN targeted classes mới + `FundingIntegrationTest,TransferIntegrationTest,PaymentIntegrationTest,RefundIntegrationTest,ArchitectureTest`; BUILD SUCCESS, MM-01–09 regression phù hợp. Commit `feat(notification): persist atomic money events`.

## Task 2 — Lease dispatcher và notification API

- [x] RED `OutboxIntegrationTest.twoWorkersClaimDisjointLeases`, `expiredLeaseRecoversAfterRestart`, `staleTokenCannotAcknowledge`, `consumerFailureDoesNotStarveOtherConsumer`; `NotificationIntegrationTest.duplicateEventCreatesOneRecipientNotification`, `projectionAndAckCommitTogether`, `ownedScopeAndReadCsrf`, `selfPayerOwnerGetsOneRecordWithValidAudiences`.
- [x] Implement claim/renew/ack conditional lease token, DB time cho expiry, transaction ngắn; SKIP LOCKED hoặc atomic claim tương đương qua runtime grants hẹp. Mỗi consumer có progress riêng; reserve attempt bền vững, retry finite theo config đã chốt. Batch là upper bound, chỉ claim work khi có processing capacity; không để hàng đợi HTTP cục bộ dài hơn lease30s hoặc claim25 requests rồi gửi tuần tự tới quá hạn. Ack lỗi/crash chỉ retry delivery, không gọi lại money command. Consumer chưa được enable không được tạo work rồi mark fake COMPLETED.
- [x] Projection insert dedup + ack cùng transaction; notification state không là money truth. Đăng ký consumer webhook trong 03 và chỉ nhận event mới khi enable; không tự phát lại outbox cũ hoặc tự gửi lịch sử merchant.
- [x] Implement paginated APIs/count/mark-read, actor/membership recheck, fields tối thiểu, count/read concurrency đúng; tests request invalid/401/404/403 và duplicate read không tạo notification mới. Structured metrics lag/retry/failure, labels bounded, không user/event IDs làm metric labels.
- [x] GREEN `OutboxIntegrationTest,NotificationIntegrationTest,ArchitectureTest`; chạy backend verify. Commit `feat(notification): dispatch durable in-app notifications`.

## Task 3 — Inbox UI và connected acceptance

- [x] Vẽ states trước connect: loading/empty/error/unread/read/401/workspace-denied; không dựng notification fake. RED `NotificationPages.test.tsx` cho scoped query keys, failed mark-read/refetch, actor/workspace switch và badge label.
- [x] Implement typed API/routes/inbox/badge với Fluent tokens, paginated list, mark-read authoritative; polling/refetch có giới hạn khi visible/authenticated, dừng ở logout. Cache key gồm actor/workspace/merchant, clear/cancel theo session epoch; role thay đổi không giữ data workspace cũ.
- [x] E2E real API hai actors: payment/refund → đúng inbox/link, unauthorized ID404, retry/restart không trùng; notification lỗi không làm thay receipt money success; keyboard/axe/mobile/320px/zoom. Không đợi worker bằng sleep cố định hoặc sửa balance fixture.
- [x] Chạy frontend format/lint/unit/build, targeted `notifications.spec.ts`, backend verify và money regression; ghi PB-01/02/03/11 evidence, cập nhật index/API/UI/plan. Commit `feat(web): add scoped notification inboxes` và commit evidence nếu tách riêng.

## Exit / handoff

- [x] PB-01/02/03 đạt, money regressions không bị yếu đi; DB clean/migrate giữ dữ liệu, không dependency cycle.
- [x] Đã ghi exact retry/lease defaults, event schema/catalog/version và API semantics vào tài liệu sở hữu; còn FAILED delivery có thể quan sát, retry Console sẽ thêm ở03.
- [x] Ghi command/exit/test count/commit và giới hạn. Chưa có webhook/Console/CSV không được ghi P1b Done.

## Execution evidence — 02/11/2026

- `705d9d1`: producer event atomic, V7, ADR-002, recipient routing. RED4→GREEN targeted56, no errors/skips.
- `c4ea61c`: lease/attempts/fenced ACK, notification APIs. Full `verify` **97 passed,0 failed,0 skipped**; `-Pweb verify` cũng97 passed. Test JVM tắt background scheduling để cached Spring contexts không poll database Testcontainers đã đóng; lease/consumer logic được gọi thật trên PostgreSQL và E2E chạy scheduler thật.
- Frontend format/lint/unit/build passed, **53 unit tests**. Connected `notifications.spec.ts` **4/4 desktop/mobile** trên Compose18082, retained volume nâng V6→V7 thành công; funding/payment/full refund/replay, two-actor ownership/read-CSRF, axe,320px,zoom và keyboard link navigation.
- Atomic projection và malformed cursor tests RED2→GREEN: mất lease khi ack rollback notification projection; invalid timestamp cursor400. Shared test-container lifetime khớp cached datasource để loại false failures do harness.
- Còn release proof06: explicit old-data migration fixture/no historical backfill, process crash/restart toàn journey, complete PB matrix. Không claim P1b DoD hoặc public deployment. Baseline backend đầu tiên bị invalid vì overlapping Maven target (24 context errors); full97 tuần tự nêu trên là evidence thay thế.


## Final local verification — 03/11/2026

Toàn bộ code/harness ở `8b53a34`: backend157/157, frontend70/70, full desktop/mobile60/60, packaged restart PASS; xem [release matrix và giới hạn](P1b-06-release-readiness.md) cho command/artifact/MM-01–09. Remote GitHub Actions/public host NOT RUN; không đồng nghĩa toàn P1b đã đóng DoD. Tên file/method trong task là thiết kế ban đầu; assertions đã thực thi được map sang actual classes/process/E2E ở06, không claim đã chạy một method chỉ vì tên xuất hiện trong plan.
