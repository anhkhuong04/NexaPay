# P1b-06 — Operations & Delivery Release Readiness

> **Agent execution:** Dùng `nexapay-vertical-slice`, `nexapay-verification` và `superpowers:executing-plans`; money/UI skills khi phát hiện issue thuộc impact đó. Chỉ claim kết quả có evidence.

**Ngày:** 02/11/2026

**Trạng thái:** PLANNED / NOT RUN.

**Goal:** Đóng P1b DoD bằng kiểm chứng integrated behavior, recovery, security và retained data; bàn giao runbook vận hành local/CI.

**Architecture:** Giữ same-origin packaged SPA/API và existing CI pipeline; receiver/worker fault tests trong harness, không public failure-injection endpoint.

**Tech Stack:** Maven Wrapper/PostgreSQL Testcontainers, Vitest/Playwright Chromium, Docker Compose và existing reconciliation CLI.

**Spec:** [Master/PB-01–12](P1b-00-operations-delivery-roadmap.md), PRD P1b Done/US-11/12, Architecture §13; regression MM-01–09.

**Dependencies:** 01–05 đã có evidence riêng; task này không thay thế tests ở từng slice.

## Global constraints và review focus

Commands/accepted constants từ master. Không reset volume, không skip invariants để lấy green; failed/skipped/not-run ghi riêng. Public deploy chỉ nếu thực sự có host/authorization/budget, thiếu host không ngăn local/CI DoD nhưng không claim đã public.

## Files và interfaces

- Sửa `.github/workflows/ci.yml`, `infra/runtime-smoke.mjs`, `infra/reconcile.sql` chỉ khi cần read-only kiểm tra event/delivery linkage; README, Docs/README và six slice plans để ghi evidence.
- Tạo test `backend/src/test/java/vn/nexapay/P1bMigrationIntegrationTest.java`, `P1bReleaseIntegrationTest.java`; bổ sung `frontend/e2e/operations-journey.spec.ts` nếu cross-slice journey chưa được cover. Không nhân toàn bộ tests unit/integration trong một E2E khổng lồ.
- Thêm runbook `Docs/operations/P1b-operations-runbook.md` gồm bootstrap/revoke, backlog/FAILED investigation, audited retry, secret/config handling, CSV/troubleshooting và recovery boundaries; thêm scoped Docs guidance chỉ nếu cần, không tạo code directories rỗng.
- Inputs: public APIs/schema/event spec01–05 và PB evidence. Outputs: release matrix command/result/artifact/commit, CI URL, local runtime restart evidence, remaining limitations; không API tiền mới.

## Task 1 — Release matrix, migrations và recovery proof

- [ ] Đối chiếu FR-N01/I01/AD01/AD02/Q01, US-11/12 và mọi PB-01–12 với exact test assertions trong reports; gap phải được trả về slice owner và fix trước khi mark complete. MM-10/11 không bị ghi nhầm là outbox gates.
- [ ] RED/GREEN `P1bMigrationIntegrationTest.upgradeV6PreservesBusinessAndAudit`, `cleanDatabaseAppliesAllMigrations`, `upgradeDoesNotEnqueueHistoricalWebhooks`: disposable PostgreSQL, fixture V6 tạo bằng application logic/previous migration baseline, lưu IDs/projections/idempotency/audit rồi migrate. Verify old terminal replay, new grants/guards/status defaults và không event backfill. Không sửa checksum V1–V6.
- [ ] RED/GREEN `P1bReleaseIntegrationTest.persistedLeasesAndReceiverDedupSurviveRestart`: crash trước send, sau send trước ack, stale worker và re-auth sau app restart; successful money/outbox/notification/delivery/inbox/audit còn đúng, no duplicate ledger/effect, failed delivery giữ attempts và manual retry audited.
- [ ] Integration runtime assertions dùng Clock/latches/process boundary được kiểm soát; giữ HTTP ngoài transaction, money result không đổi vì notification/webhook failure; secrets không có trong API/log artifacts. Reconciliation read-only vẫn 0 findings, deliberate mismatch fixture exit nonzero chỉ trong disposable test.
- [ ] Chạy backend full verify/PostgreSQL + appropriate money regression, commit `test(p1b): cover migration and delivery crash recovery` khi green. Ghi số tests thực tế, không đoán số tăng từ P1a.

## Task 2 — Connected journey và packaged CI

- [ ] Chạy mọi frontend checks/audit trong master. Mở rộng `operations-journey.spec.ts` chỉ các assertion tích hợp còn thiếu: payment/refund→inbox+delivery→Console lookup/audit→owned CSV, revoke/reauth/account isolation; money receipt vẫn SUCCEEDED khi delivery FAILED.
- [ ] Desktop/mobile E2E full suite, keyboard/focus/axe,320px và zoom ở các screen mới; evidence screenshots/trace cho failures và screens chính. Browser guard chỉ UX; direct API401/403/404/CSRF phải được test backend/E2E như contracts.
- [ ] Update runtime smoke để dùng JAR SPA/API, new deep links/notification/delivery/CSV và restart persistence; provisioning cho test bằng owner-only tooling, không để owner credentials trong running app hoặc logs. Worker readiness/failure không làm lộ secrets hoặc chặn money startup tùy tiện.
- [ ] CI mở rộng pipeline hiện hữu: frontend checks→PostgreSQL/backend/package→runtime smoke→desktop/mobile E2E→read-only reconciliation; artifact reports/logs đã sanitize. No remote paid dependency hoặc broker. Chạy commands master, Compose config --quiet, preserved-volume runtime restart, full package verify và reconcile=0.
- [ ] Commit `test(p1b): verify connected operations release gates`; ghi CI URL của **đúng commit** nếu chạy trên GitHub theo authorization hiện hữu. Local green không tự được ghi GitHub Actions passed; CI chậm/lỗi/not-run phải nói rõ.

## Task 3 — Runbook và đóng phase

- [ ] Viết runbook theo behavior đã implement: grant/revoke ADMIN, lock status race/no-op/conflict/reason, điều tra ID mapping/audit, retry FAILED giữ event ID/cycle history, allowlist/HMAC/clock skew/key env, consumer lag/failure metrics, CSV10000/filter/UTC. Không hướng dẫn sửa balance hoặc xóa outbox để sửa lỗi.
- [ ] Update Docs index/root README/architecture/UI/OpenAPI links để phản ánh **implemented vs verified**, giữ P1c mock bank/P2 dashboards là future. Phân biệt event delivery status với payment/refund result và session restart cần login lại.
- [ ] Nếu có public host được chọn riêng: HTTPS, Secure cookies, no public DB/owner credentials, allowed receiver network, API/deep-link/CSRF/export smoke và sanitized delivery test thật. Nếu chưa deploy, ghi **public smoke NOT RUN — chưa có host/budget**, không đánh dấu đã deploy hoặc tự tạo tài nguyên trả phí.
- [ ] Final self-review PB matrix: ghi từng gate pass/fail/not-run, command/exit/date/code SHA/runtime/CI/artifact, known limitations; không đóng P1b nếu mandatory gate thiếu. Commit `docs(p1b): record operations release evidence` khi evidence đã có; commit docs-only có thể skip application CI theo workflow hiện hữu nếu phù hợp.

## P1b exit checklist

- [ ] PB-01–12 tất cả mandatory checks passed; transactional outbox/crash recovery, in-app/webhook retry/dedup, Console/current-role/lock/audit và safe owned CSV đủ.
- [ ] MM-01–09/current P0/P1a regression pass, migrations giữ data, raw SQL app-role guards pass, reconciliation0, packaged runtime/restart và connected UI pass.
- [ ] Docs/contracts/tests/runbook đồng bộ; test count/CI results không fabricated, failures/skips/limitations được ghi riêng.
- [ ] P1b DoD đóng, chỉ đề xuất tiếp P1c-01 sau khi user giao task; không tự triển khai bank/hold/callback vì plan này hoàn tất.
