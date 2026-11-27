# P1b-04 — Console Investigation, Audit & Overview

> **Agent execution:** Dùng `nexapay-vertical-slice` và `superpowers:executing-plans`; UI/verification skills theo impact. Chỉ tái dùng operator capabilities đã có, không thêm quyền sửa tiền.

**Ngày:** 02/11/2026

**Trạng thái:** VERIFIED — final backend 157/157, frontend 72/72, connected desktop/mobile 60/60, packaged restart PASS; [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928) PASS và đóng P1b DoD ở 06.

**Goal:** ADMIN tra cứu được user/wallet/transaction, lần theo journal/audit/delivery và thấy overview dựa trên dữ liệu thật.

**Architecture:** `administration` có read models/DTOs riêng và application-level guard; query joins được phép, không cross-module repository access. Sensitive investigation reads ghi audit với actor/scope/resource, không lặp vô hạn vì audit UI đọc chính audit.

**Tech Stack:** Existing PostgreSQL/Spring APIs và React/Fluent UI/TanStack Query.

**Spec:** [Master](P1b-00-operations-delivery-roadmap.md), FR-AD01/FR-AD02/FR-AU01/FR-A04, US-11/J-06, BR-20–23; UI-15/17/18/UI-S5.

**Dependencies:** 01–03 verified; AdminAccess, wallet operation và DeliveryOperations dùng chung.

## Global constraints và review focus

Áp dụng master. Không editable ledger/balance, force-success, account ban, bank callback review hoặc audit export. Review priority: failed attempts thiếu paymentId, ambiguous operation IDs, pagination ties, revoked role và audit đọc điều tra.

## File map và interfaces

- Tạo backend `administration/InvestigationQueries.java`, `InvestigationService.java`, `ConsoleTransactionsController.java`, `ConsoleOverviewController.java`; module `audit/AuditQueries.java` với immutable DTO/page API, `administration/ConsoleAuditController.java`.
- Nếu thiếu, thêm public read façades/query DTO cho `ledger`, `payment`, `refund`, `history`, `notification`; không expose entities hoặc repositories. SQL joins cho read model giữ trong administration; không gọi money execution từ read path.
- Tạo tests `ConsoleInvestigationIntegrationTest.java`, `ConsoleAuditIntegrationTest.java`; update ArchitectureTest, additive indexes migration chỉ khi query cần, không tạo materialized totals không có refresh policy.
- Tạo frontend `ConsoleTransactionsPage.tsx`, `ConsoleTransactionDetailPage.tsx`, `ConsoleAuditPage.tsx`, `ConsoleOverviewPage.tsx`, `ConsoleInvestigation.test.tsx`, `e2e/console-investigation.spec.ts`; mở rộng `console.ts`, App/session/SPA fallback.
- Tạo `Docs/api/p1b-04.openapi.yaml`, `Docs/ui/P1b-04-investigation-wireframes.md`; update UI/README/index/plan evidence.

**Consumes:** `AdminAccess.requireCurrentAdmin(actorId)`; `DeliveryOperations.retry` chỉ để delegate; WalletOperations từ02; public read APIs không thay permission boundaries của customer APIs.

**Produces:**

- GET `/api/v1/console/overview?from&to`: real counts users/wallets/status, terminal money results và delivery failures/backlog; UTC window ghi rõ. Không KPI pending bank callbacks (P1c) hoặc reconciliation dashboard (P2), không cộng amount giữa loại làm volume bị double-count refund.
- GET `/api/v1/console/transactions?operationType&status&from&to&accountId&transactionId&limit&cursor`; default20/max100, stable createdAt/id/type ordering; types FUNDING/TRANSFER/PAYMENT/REFUND chuẩn hóa tương ứng stored DEMO_FUNDING khi cần. Failed payment attempt là một dòng investigation có attemptId dù chưa có paymentId; phân biệt operationId/commandId/paymentId/journalId trong DTO.
- GET `/api/v1/console/transactions/{operationType}/{id}`: state/result và source references, journal legs read-only, sanitized error, audit/event/attempt links; state timeline chỉ từ persisted facts, không tạo trạng thái PROCESSING quá khứ khi không có evidence.
- GET `/api/v1/console/audit?actorId&action&resourceId&from&to&limit&cursor`; immutable action/actor/time/outcome/reason/before/after/correlation tối thiểu. AuditQueries không tự kiểm ADMIN để tránh audit→identity→audit cycle; administration entry point guard + audit access record.
- UI `/console/overview`, `/console/transactions`, `/console/transactions/:type/:id`, `/console/audit`; user/wallet detail link sang02, deliveries sang03. Deep-link chỉ ID/type, không nhét PII/secrets vào URL.

## Task 1 — Query contracts, authorization và audit access

- [x] Chốt OpenAPI filters/error/cursor semantics, UTC [from,to), canonical operation/attempt ID mapping; query input bound và indexed scope. Overview là số đo theo window, không hứa real-time snapshot giữa nhiều requests.
- [x] RED `ConsoleInvestigationIntegrationTest.filtersFindFundingTransferPaymentAttemptAndRefund`, `failedAttemptHasNoInventedCapture`, `journalEventAuditLinksMatchSource`, `stableCursorWithEqualTimes`, `revokedAdminAndForgedScopeDenied`; seed bằng application commands, không seed balances.
- [x] RED `ConsoleAuditIntegrationTest.investigationReadsProduceScopedAudit`, `auditSearchIsImmutableAndPaged`, `auditAccessDoesNotSelfLoop`, `sensitiveFieldsNeverAppear`; assert không password/hash/cookie/raw idempotency key/HMAC secret/raw unsafe payload. Record authorized query access một lần/request bằng query shape/IDs tối thiểu, không full user search text hoặc results snapshot.
- [x] Implement service guard trước query và explicit audit-write transaction boundary. Audit list lấy snapshot kết quả rồi append access event; không recursively gọi audit search để ghi chính nó, không dùng readOnly transaction chứa write. Unauthorized reads không chạy privileged query.
- [x] Implement DTO/read model joins/overview, indexes cần thiết; journal read-only, không expose MoneyPostingService vào Console. GREEN targeted classes + ArchitectureTest/current security tests; backend verify. Commit `feat(administration): add audited transaction investigation queries`.

## Task 2 — Console screens và integration

- [x] Wireframes loading/empty/error/403/404, filter validation/reset/pagination, masked user info; detail phân biệt business rejection, technical error logs và delivery failure. UI không ghi tiền failed chỉ vì webhook failed.
- [x] RED `ConsoleInvestigation.test.tsx`: filter/query key sync, cursor reset khi filter đổi, safe missing capture detail, role loss clears data, read-only journal và links hợp lệ. Implement Fluent tables/detail/timeline/forms/overview, semantic status/text labels, loading focus không nhảy tùy tiện.
- [x] Dùng components02/03 cho lock và retry; Console detail không bypass reason/current-role checks hoặc tạo backend mutation mới. Audit view không edit/delete/export controls ngoài baseline.
- [x] E2E `console-investigation.spec.ts`: tạo funding→transfer→payment→partial refund và failed attempt; ADMIN tìm theo ID/time/account, xem đúng journal/audit/event, follow delivery retry audit; ordinary user/merchant403. Keyboard/axe/320px/zoom/desktop/mobile; stale role/back/refresh không lộ cache.
- [x] Chạy frontend checks/targeted E2E/backend verify; record PB-07/09/11 evidence, exact fields/limits/UI states và commit `feat(web): add operations investigation and audit console`.

## Exit / handoff

- [x] FR-AD01/02 và US-11 đủ search/filter/detail/audit/lock từ02, delivery investigation từ03, permission hiện tại.
- [x] Overview có dữ liệu thật, audit query bounded/immutable, không thêm advanced analytics hoặc admin export; P1b chưa đóng trước CSV/release gates.

## Execution evidence — 03/11/2026

Backend RED3→GREEN13 (investigation3/current-admin7/architecture3); expanded all-four-operation source linkage4 + architecture3 **7/7 passed**, no skipped tests. Rejected payment has attempt ID with no capture/journal, success journal2 legs/event/audit refs match, filters/cursor/current role/privacy and one audit-access event verified. Query detail retains latest100 audit references with moreAudit flag; full resource history uses paginated audit endpoint. Controller/service kept together per feature without redundant pass-through layers; no new money capability.

UI initial RED2. Signed journal debit regression produced Invalid canonical VND; scoped signed-leg formatting fixed it while wallet amount validation remains unchanged. **3/3 focused UI passed**, lint/build passed; real Console E2E **2/2 desktop/mobile passed**, funding→P2P→payment/refund, rejected attempt, search/capture lookup/journal/event/audit, overview and refresh.320px screenshot visually inspected, full axe reports zero findings on these screens. Existing Console guard tests retain role-loss/cache guarantees. Further equal-time cursor, audit rollback/security matrix and full suites remain release06 checks.


## Final local verification — 03/11/2026

Toàn bộ code/harness ở `8b53a34`: backend157/157, frontend70/70, full desktop/mobile60/60, packaged restart PASS; xem [release matrix và giới hạn](P1b-06-release-readiness.md) cho command/artifact/MM-01–09. Remote GitHub Actions/public host NOT RUN; không đồng nghĩa toàn P1b đã đóng DoD. Tên file/method trong task là thiết kế ban đầu; assertions đã thực thi được map sang actual classes/process/E2E ở06, không claim đã chạy một method chỉ vì tên xuất hiện trong plan.
