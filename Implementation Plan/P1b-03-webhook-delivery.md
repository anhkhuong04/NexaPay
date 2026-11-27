# P1b-03 — Signed Demo Webhook & Delivery Recovery

> **Agent execution:** Dùng `nexapay-vertical-slice` và `superpowers:executing-plans`; nạp money/UI/verification skills theo impact. Mọi retry delivery giữ nguyên business event.

**Ngày:** 02/11/2026

**Trạng thái:** VERIFIED — final backend 157/157, frontend 72/72, connected desktop/mobile 60/60, packaged restart PASS; [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928) PASS và đóng P1b DoD ở 06.

**Goal:** Merchant quan sát được delivery, receiver xác thực/dedup, operator phục hồi FAILED delivery mà không tạo thêm payment/refund.

**Architecture:** Producer ghi event và WEBHOOK dispatch atomic; dispatch row là delivery của một receiver demo cố định, worker gửi HTTP sau claim transaction và lưu attempts/ack bằng lease token. Demo receiver có durable inbox riêng, chỉ xử lý notification/projection, không post money.

**Tech Stack:** Existing Java HTTP/crypto/DB stack; không broker/service replacement, secret environment không ở frontend.

**Spec:** [Master](P1b-00-operations-delivery-roadmap.md), FR-I01/FR-N01/FR-AD02/FR-A04, US-12, BR-19/20/22/23; Architecture §8 và ADR retry defaults.

**Dependencies:** 01 outbox/serialized events; 02 AdminAccess/audit/Console shell.

## Global constraints và review focus

Lease30s, HTTP5s, HMAC-SHA256, tolerance5m, 8 attempts baseline; chốt anchor như master. No arbitrary target URL/redirect; publicHTTPS. Ưu tiên send-before-ack crash, raw bytes/clock skew, stale worker, duplicate/out-of-order và concurrent operator retry.

## File map và interfaces

- Tạo backend `notification/webhook/WebhookTransport.java`, `WebhookDispatcher.java`, `notification/OutboxStore.java`, `WebhookSigner.java`, `WebhookPolicy.java`, `DeliveryController.java` cùng DTOs; public façades `notification/DeliveryQueries.java`, `notification/DeliveryOperations.java` cho03/04, implementation/store nằm trong webhook nội bộ.
- Tạo `notification/webhook/receiver/DemoWebhookController.java`, `DemoWebhookReceiver.java`; receiver durable inbox/projection migration, tests `WebhookIntegrationTest.java`, `DemoWebhookReceiverIntegrationTest.java`; update outbox/architecture tests.
- Sửa SecurityConfiguration cho **duy nhất signed receiver POST** nếu chọn same-artifact contract; receiver rate/body limits và generic invalid-signature response. Không miễn session/CSRF cho deliveries/retry/money routes.
- Tạo frontend `delivery.ts`, `DeliveryPages.tsx`, `DeliveryPages.test.tsx`, `e2e/webhook-delivery.spec.ts`; sửa App/session/SPA fallback. Tạo `Docs/api/p1b-03.openapi.yaml`, `Docs/api/p1b-webhook-events.md`, `Docs/ui/P1b-03-delivery-wireframes.md`.
- Sửa environment example/Compose/README/CI theo receiver allowlist config thật, không commit keys thật. Metrics lag/attempt/retry/failed, bounded labels.

**Consumes:** immutable envelope/raw bytes từ01; `AdminAccess.requireCurrentAdmin` và sensitive audit từ02. Chỉ payment/refund success có merchant webhook; funding/P2P chỉ in-app trong baseline plan.

**Produces:**

- Stable payload envelope như01; headers `X-NexaPay-Event-Id`, `X-NexaPay-Timestamp` Unix seconds, `X-NexaPay-Signature` dạng `v1=<hex>`. Ký UTF-8 bytes `timestamp + "." + rawBody`; envelope.id phải trùng header. Spec ghi rõ exact bytes, UTC, schema version, không serialize lại trước verify.
- Proposed signed receiver POST `/api/v1/demo-webhooks/events`, chỉ configured demo target, durable unique event ID + body hash; duplicate cùng bytes trả2xx không thêm effect, same ID khác body rejected/audited. Receiver không gọi MoneyPostingService, không xử lý bank callbacks.
- `DeliveryOperations.retry(UUID actorId, UUID deliveryId, String reason, String correlationId): DeliveryView`; FAILED→new retry cycle, same delivery/event/payload, audit atomic; concurrent request trả existing pending cycle, DELIVERED/never-failed pending không mở cycle mới. Internal dispatch failure dùng cùng operator API với channel discriminator.
- GET `/api/v1/merchants/{merchant}/deliveries`, `/{delivery}`: OWNER current membership, safe status/attempt/cycle/error codes, không secret/raw auth headers hoặc URL credentials. GET `/api/v1/console/deliveries`, `/{delivery}` và POST `/{delivery}/retry`: current ADMIN + CSRF/reason. Prefix `/api/v1` và console/merchant base áp dụng cho các suffix.
- Routes `/business/webhook-deliveries`, `/:id`; `/console/deliveries`, `/:id`. Merchant chỉ query, operator retry chỉ Console; không merchant config arbitrary URL hoặc chỉnh event body.

## Task 1 — Delivery contract/store và signing boundary

- [x] Ghi exact signature/byte encoding/error semantics, destination ID→allowlisted URL/config, secret env và local-only HTTP exception vào event spec/Architecture. Chốt retry anchor và cycle counts/defaults vào ADR/config; 8 attempts kể cả network timeout/non2xx, attempt reservation durable trước send. Crash sau reservation có thể mất một attempt nhưng không mất event/history.
- [x] RED `WebhookIntegrationTest.eventToDeliveryFanoutIsAtomicAndUnique`, `newConsumerDoesNotReplayHistoricalEvents`, `disallowedDestinationAndRedirectAreBlocked`; `DemoWebhookReceiverIntegrationTest.signatureUsesRawBytes`, `expiredFutureAndMalformedSignatureRejected`, `eventIdBodyMismatchRejected`.
- [x] Implement authoritative per-channel delivery trong outbox_dispatches unique(event,consumer), fixed destination key, append-only attempts/cycles, FK/lease/due indexes và restricted grants. WEBHOOK dispatch tạo atomic cùng fact mới khi enable; IN_APP có ACK riêng, không phụ thuộc receiver availability. Không tạo hop fan-out thứ hai, theo execution ruling bên dưới.
- [x] Implement signed receiver verify trước mutation, constant-time compare, body/header length caps, abs clock skew<=5m, durable inbox insert + receiver effect cùng TX. No secret/payload PII logs; allowlist validation tại startup/send; public egress/network policy cần deployed-host verification riêng (NOT RUN ở local), disable redirects, timeout5s. Production HTTP target rejected.
- [x] GREEN targeted `WebhookIntegrationTest,DemoWebhookReceiverIntegrationTest,OutboxIntegrationTest,ArchitectureTest`; missing/invalid HMAC không tạo inbox/effect. Commit `feat(webhook): add signed demo delivery contracts and receiver`.

## Task 2 — Dispatcher, retry và operator recovery

- [x] RED `WebhookIntegrationTest.sendBeforeAckCrashProducesOneReceiverEffect`, `restartRecoversExpiredLease`, `lateAckCannotOverwriteNewLease`, `httpDoesNotHoldDatabaseRowLock`, `eightFailuresEndFailed`, `newTimestampStableEventAndBodyOnRetry`, `outOfOrderVersionCannotRegressReceiverProjection`, `manualRetryIsAuditedAndConcurrentSafe`.
- [x] Implement HTTP ngoài transaction, claim/renew/fenced ack cùng pattern01. 2xx→DELIVERED; timeout/non2xx→retry theo config đã chốt; response body lưu bounded/sanitized error code, không lưu bearer/cookie/secret. FAILED giữ payload/attempt history; không đổi money status.
- [x] Receiver projection áp dụng version lớn hơn hiện tại; older event vẫn được ack/dedup nhưng không regress. Nếu event đến trước capture hoặc thiếu version, không suy đoán balance: ghi delivery receipt/projection tối thiểu và dùng status lookup được phép khi cần, không yêu cầu contiguous event stream.
- [x] Implement owner/ADMIN delivery queries, operator retry cả FAILED webhook và internal consumer dispatch từ01; current role/reason/CSRF và retry-cycle+audit same commit. Không reset attempt history, không sửa payload/event ID hoặc retry money command.
- [x] GREEN toàn targeted tests; dùng fake Clock/scheduler control cho 6h delay, không sleep test nhiều giờ. Money payment/refund regression và reconciliation giữ nguyên. Commit `feat(webhook): add leased retries and audited recovery`.

## Task 3 — Business/Console delivery UI và evidence

- [x] Wireframes: PENDING/RETRY/DELIVERED/FAILED + attempt timeline, owner privacy, unknown retry response/reload, stale permission; failed delivery banner giải thích payment vẫn thành công và có link authoritative payment.
- [x] RED `DeliveryPages.test.tsx`: owner không có retry control, status lỗi không đổi receipt, ADMIN reason dialog, duplicate click/refetch existing cycle; implement typed scoped queries/pages/access guard và safe errors.
- [x] E2E `webhook-delivery.spec.ts`: payment/refund thật→receiver acknowledgment, failed delivery→ADMIN retry, merchant khác404, user403, audit visible; keyboard/axe/mobile/320px. Failure injection chỉ trong integration harness/local controlled receiver fixture, không production fault API.
- [x] Chạy frontend checks/targeted E2E/backend verify; record PB-02/04/05/06/11 evidence, metrics observations/runbook/how to inspect FAILED without replay money. Commit `feat(web): expose webhook status and operator recovery`.

## Exit / handoff

- [x] PB-02/04/05/06 đạt, cả automatic và manual retry không thêm payment/refund/ledger, internal failed dispatch cũng phục hồi được.
- [x] Delivery history/metrics quan sát thật; receiver dedup survive restart; no arbitrary URL/secret leakage; current ADMIN enforcement verified.
- [x] 04 tái dùng DeliveryOperations cho retry, không tạo control riêng; P1c bank callback/inbox vẫn ngoài scope.

## Execution ruling — delivery storage

Tái dùng `outbox_dispatches`/`dispatch_attempts` làm authoritative delivery cho receiver demo duy nhất; không thêm hop fan-out và bảng delivery trùng state. WEBHOOK COMPLETED chỉ sau quan sát HTTP2xx và fenced ACK, DTO gọi DELIVERED; IN_APP COMPLETED chỉ xác nhận projection notification. Giữ channel progress riêng, destination key cấu hình, stable event bytes/cycles và audited retry. Thay đổi này giảm một transaction trung gian, không đổi money transaction, HMAC/retry/ownership hoặc baseline D16.

## Receiver evidence — 02/11/2026

V9 migration + signature-first receiver: RED5→GREEN15 (receiver5/outbox4/lease3/architecture3). Schema overflow regression schemaVersion4294967297 produced400-vs200 RED; canConvertToInt validation fixes it. Latest targeted verify **16 passed,0 failed/errors/skips**, including numeric coercion/8192 byte cap. Incoming signed receipt/dedup/conflict log/version projection changes no ledger; exact POST session/CSRF exception only. Runtime V9 applied with webhook disabled; migration immutable from this point. Dispatch/retry/owner Console views remain next tasks; no claim P1b-03 Done.

## Delivery evidence — 03/11/2026

- HTTP transport checkpoint20/20 passed (Webhook4, receiver6, outbox4, lease3, architecture3). Real deadline5s, redirect not followed,8 failures, stable bytes/new timestamp and receiver dedup after missing ACK.
- Delivery API RED4→GREEN17 including transport/receiver/architecture; expanded real PostgreSQL delivery6/policy2/architecture3 **11/11 passed**, no skips. Concurrent manual recovery creates one cycle/audit, audit failure rolls back, CSRF/live role/merchant isolation and paginated attempts enforced. An expanded fixture assertion initially used paymentId at wrong response level; corrected to existing result.paymentId, no production behavior changed.
- Frontend RED2→GREEN2; lint and production build passed. Real Compose signed receiver enabled explicitly by environment, existing volume retained. Connected `webhook-delivery.spec.ts`: **2/2 desktop/mobile passed**, payment and refund DELIVERED, owned404, Console current role/revoke, refresh,320px screenshot visually inspected and full axe zero findings on these non-modal screens. First run failed only because it expected service-specific403 wording instead of the global security error; corrected assertion to actual denied alert.
- Existing schema V9 unchanged. No historical webhook backfill and no new money on recovery. API and local config committed with frontend milestone. Full P1b backend/frontend regression, process restart and manual recovery UI journey remain release06 gates; no public-host verification claimed.


## Final local verification — 03/11/2026

Toàn bộ code/harness ở `8b53a34`: backend157/157, frontend70/70, full desktop/mobile60/60, packaged restart PASS; xem [release matrix và giới hạn](P1b-06-release-readiness.md) cho command/artifact/MM-01–09. Remote GitHub Actions/public host NOT RUN; không đồng nghĩa toàn P1b đã đóng DoD. Tên file/method trong task là thiết kế ban đầu; assertions đã thực thi được map sang actual classes/process/E2E ở06, không claim đã chạy một method chỉ vì tên xuất hiện trong plan.
