# P1b-05 — Owned History CSV Export

> **Agent execution:** Dùng `nexapay-vertical-slice` và `superpowers:executing-plans`; UI/verification skills theo impact. Chỉ export dữ liệu đúng workspace đã được server cho phép.

**Ngày:** 02/11/2026

**Trạng thái:** VERIFIED — final backend 157/157, frontend 72/72, connected desktop/mobile 60/60, packaged restart PASS; [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928) PASS và đóng P1b DoD ở 06.

**Goal:** Individual/Merchant tải lịch sử CSV với filters tương ứng, tối đa10000 dòng và chống spreadsheet formula injection.

**Architecture:** `reporting` xử lý CSV/download; query semantics thuộc `history` hoặc merchant payment/refund application read APIs. Một read-only REPEATABLE READ snapshot đếm/đọc bounded result trước khi commit HTTP headers, không async job/object storage.

**Tech Stack:** Current Spring/Java/React/browser fetch; ưu tiên JDK encoder, không thêm dependency chỉ để join CSV.

**Spec:** [Master](P1b-00-operations-delivery-roadmap.md), FR-Q01/FR-H01/FR-A04, BR-20/23; Architecture §8 và UI-S5. PRD chưa có US riêng cho CSV; không tự đặt một US như requirement đã Accepted.

**Dependencies:** P1a owned read models. Tích hợp sau04 để giảm conflict shell/API; nghiệp vụ CSV không phụ thuộc webhook thành công.

## Global constraints và review focus

Master constraints. Max10000 data rows không tính header; 10001→explicit error, không truncate. UTC [from,to), UTF-8 CSV, deterministic ordering, same filters/status semantics như list. Review: whitespace/control trước công thức, CSV quoted multiline/Unicode, owner switching và snapshot khi có concurrent money writes.

## File map và interfaces

- Tạo backend `reporting/CsvEncoder.java`, `OwnedHistoryExport.java`, `HistoryExportController.java`, `MerchantExportController.java` và DTO responses nội bộ.
- Refactor tối thiểu `history/HistoryService.java` → shared `HistoryQueries.java`/typed filter nếu cần; payment/refund owned queries mở bounded snapshot APIs. Giữ endpoints/history cursor semantics hiện hữu, không duplicate query với ownership khác.
- Tạo tests `CsvEncoderTest.java`, `CsvExportIntegrationTest.java`; không thêm schema/job table nếu không cần. `ArchitectureTest` đảm bảo không cycle/cross repo dependency.
- Tạo frontend `export.ts`, `HistoryExportButton.tsx`, `HistoryExportButton.test.tsx`, `e2e/csv-export.spec.ts`; sửa Wallet history trong App và PaymentBusinessPages/RefundPages, `api.ts` nếu dùng shared error parsing.
- Tạo `Docs/api/p1b-05.openapi.yaml`, `Docs/ui/P1b-05-export-wireframes.md`; README ghi CSV columns/timezone/limit/empty/error behavior.

**Consumes:** current actor/membership, list-screen typed filters; query APIs nhận actor explicit từ trusted service, không recipient/userId client chọn. Hiện `PaymentRequests.payments` mới có cursor, `RefundQueries.list` có status/paymentId nhưng chưa có date range. Slice này bổ sung from/to cho cả list và export tương ứng, để UI có cách thu hẹp khi vượt10000; không thêm filter chỉ hoạt động ở export.

**Produces:**

- GET `/api/v1/history/export.csv?type&status&from&to`: personal scope theo session. `type` của history hiện là direction INCOMING|OUTGOING|FUNDING, không tự đổi nghĩa thành operationType. Chứa same owned funding/P2P/payment attempts/successful incoming refund như history.
- GET `/api/v1/merchants/{merchant}/payments/export.csv?from&to` và `/api/v1/merchants/{merchant}/refunds/export.csv?status&paymentId&from&to`: current OWNER, same filters của tương ứng list screen; request/pending checkout không được gọi là paid transaction. Không xuất merged merchant ledger statement mới.
- `OwnedHistoryExport.personal(UUID actor, HistoryFilter filter): CsvDocument`, `payments(UUID actor, UUID merchant, PaymentFilter filter): CsvDocument`, `refunds(UUID actor, UUID merchant, RefundFilter filter): CsvDocument`; filter records thuộc query owner: `HistoryFilter(String direction, String status, Instant from, Instant to)`, `PaymentFilter(Instant from, Instant to)`, `RefundFilter(String status, UUID paymentId, Instant from, Instant to)`; validate/default giống list, client param history type ánh xạ direction. `CsvDocument(String filename, byte[] content)`. Snapshot query nhận bound10001; read hết bounded rows trong một transaction rồi encode trước response để lỗi không tạo partial download.
- Response `Content-Type: text/csv; charset=UTF-8`, `Content-Disposition: attachment` filename server-generated ASCII, `Cache-Control: no-store`; money giữ decimal integer text, timestamp ISO-8601 UTC. Cột rõ ID/type/direction/status/amount/currency/occurredAt và text như màn hình; không private account IDs không hiển thị, keys/email/auth data.
- Empty result trả200 header-only CSV. 10001 trả422 `EXPORT_LIMIT_EXCEEDED` JSON với hint thu hẹp thời gian; invalid filters400, unauth401, workspace403/unownedmerchant404 theo existing contract; không stream header CSV trước validation.

## Task 1 — Shared queries, CSV safety và API

- [x] Chốt columns/ordering/filter/timezone trong OpenAPI/UI spec, khớp list APIs thật. Personal rows sort cùng history; business rows sort cùng payment/refund list. Giữ các failed attempts đúng visibility hiện hữu, không cho payer thấy failed merchant refund. Add from/to cùng validation/query dùng chung vào list/payment/refund APIs và controls UI; payment captures luôn PAID, không bịa FAILED capture filter.
- [x] RED `CsvEncoderTest.quotesCommaQuoteCrLfAndUnicode`, `neutralizesFormulaAfterLeadingWhitespaceAndControls`, `preservesSafeMoneyAndUtcTimestamps`: user text bắt đầu =,+,-,@ hoặc whitespace/control dẫn tới các ký tự đó phải thành literal text; quote đôi chỉ escape CSV, chưa đủ ngăn formula. Chốt prefix apostrophe cho risky text, sanitize leading tab/CR/LF khi cần; không áp dụng conversion số cho note/IDs hoặc đổi money semantics.
- [x] RED `CsvExportIntegrationTest.ownScopeAndMerchantMembershipOnly`, `sameFiltersAsHistoryAndBusinessLists`, `emptyTenThousandAndTenThousandOne`, `utcRangeAndDeterministicOrder`, `concurrentWritesCannotSplitCountAndRows`, `errorsNeverReturnPartialCsv`. Fixtures lớn dùng disposable DB/application records, không tạo giả successful rows không ledger.
- [x] Extract shared query/filter minimal, bounded10001 result trong REPEATABLE READ read-only, no locks/account mutation; encode trusted scalar fields và user text tách rõ policy. Không load cả DB để count hoặc paginate lặp qua nhiều snapshots, không giữ DB transaction suốt client download.
- [x] Implement owned export APIs + errors/headers/filename, prevent header injection/query actor spoofing; tests unknown/forged scope và CSV adversarial text qua API thật. GREEN targeted tests + History/payment/refund regressions/ArchitectureTest, backend verify. Commit `feat(reporting): add bounded safe owned csv exports`.

## Task 2 — Download UI và connected export acceptance

- [x] Wireframes export current filters/timezone/10000 cap, loading/empty/error422/401; khi lỗi hiện hint hẹp filter, không tự truncate hoặc báo thành công. Một button mỗi đúng list/workspace, không thêm PDF/audit CSV menu.
- [x] RED `HistoryExportButton.test.tsx`: request dùng filter hiện tại, actor/workspace switch hủy kết quả muộn, JSON error không thành file, revoke object URL, disable duplicate download và nhận filename an toàn.
- [x] Implement authenticated same-origin fetch trả Blob, kiểm tra HTTP/content type trước save; session expiry chuyển re-auth theo flow hiện hữu, không auto retry money. Không dùng JSON API helper đọc binary, không lưu Blob/server state vào global stores.
- [x] E2E `csv-export.spec.ts`: export own Wallet và owned business payment/refund, compare rows với screen/API filter, downloaded CSV chứa safe quoted formula note, không chứa dòng của tài khoản khác; unauthorized direct URL bị chặn, empty export và overlimit error không có download. Case10000/10001 nặng ở integration, không nhân fixture lớn trên mọi viewport.
- [x] Chạy frontend checks/targeted E2E/backend verify; record PB-10/11, columns/filter/UTC/limit runbook; commit `feat(web): add scoped history csv downloads`.

## Exit / handoff

- [x] FR-Q01 đạt cho Individual và Merchant, same filters/timezone, 10000/10001 boundary, privacy/formula/snapshot assertions đạt.
- [x] Không generic admin export/PDF/async report jobs; readiness06 sẽ chạy cross-slice regression và xác nhận packaged download.

## Execution evidence — 03/11/2026

- CSV encoder/API RED5→GREEN33 with payment/refund/architecture regressions. Formula-prefix checks cover whitespace/control/NBSP before =,+,-,@, quotes/multiline/Unicode and canonical money strings.
- Read budget regression RED10001-vs10100→GREEN9 by bounding the final page to the remaining10001-row budget. Export reuses existing owned keyset list queries inside one read-only REPEATABLE READ transaction, including encode before headers; no duplicated ownership SQL.
- Real PostgreSQL fixture uses **10001 valid application SELF_TRANSFER rejections**, no balance seeds or manual money records. Snapshot+budget+architecture verify **6/6 passed**, no skips; exactly10000 data rows200,10001→422 JSON/no attachment, balances unchanged/reconciliation0. Concurrent profile rename after first page cannot mix names in the same export; a later request sees the new name.
- UI RED2→GREEN3, lint/build passed, including error JSON and late actor replacement causing no download. Same date filters added to merchant list and export; personal type remains direction. Actual browser CSV downloads **2/2 desktop/mobile passed** for personal/merchant payments/refunds, safe formula fields, exact refund amounts, applied filters/header-only empty file and unrelated404.320px screenshot visually inspected; axe zero findings on the tested export page.
- Backend milestone98ef522. Full suites/restart/retained migration evidence remains06; no public deployment claim.


## Final local verification — 03/11/2026

Toàn bộ code/harness ở `8b53a34`: backend157/157, frontend70/70, full desktop/mobile60/60, packaged restart PASS; xem [release matrix và giới hạn](P1b-06-release-readiness.md) cho command/artifact/MM-01–09. Remote GitHub Actions/public host NOT RUN; không đồng nghĩa toàn P1b đã đóng DoD. Tên file/method trong task là thiết kế ban đầu; assertions đã thực thi được map sang actual classes/process/E2E ở06, không claim đã chạy một method chỉ vì tên xuất hiện trong plan.
