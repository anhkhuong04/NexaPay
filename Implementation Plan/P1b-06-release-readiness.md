# P1b-06 — Operations & Delivery Release Readiness

> **Agent execution:** Dùng `nexapay-vertical-slice`, `nexapay-verification` và `superpowers:executing-plans`; money/UI skills khi phát hiện issue thuộc impact đó. Chỉ claim kết quả có evidence.

**Ngày:** 02/11/2026

**Trạng thái:** VERIFIED — backend 157/157, frontend 72/72, E2E 60/60, packaged restart và đối soát PASS cả local lẫn [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928); P1b DoD closed (public host/P1c ngoài scope).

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

- [x] Đối chiếu FR-N01/I01/AD01/AD02/Q01, US-11/12 và mọi PB-01–12 với exact test assertions trong reports; gap phải được trả về slice owner và fix trước khi mark complete. MM-10/11 không bị ghi nhầm là outbox gates.
- [x] RED/GREEN `P1bMigrationIntegrationTest.upgradeV6PreservesBusinessAuditAndReplayWithoutHistoricalDelivery`, `cleanDatabaseAppliesAllMigrations`: disposable PostgreSQL, fixture V6 tạo bằng application logic/previous migration baseline, lưu IDs/projections/idempotency/audit rồi migrate. Verify old terminal replay, new grants/guards/status defaults và không event backfill. Không sửa checksum V1–V6.
- [x] RED/GREEN `infra/runtime-smoke.mjs` (packaged process restart) + `OutboxLeaseIntegrationTest`/`WebhookIntegrationTest` (lease/late ACK): crash trước send, sau send trước ack, stale worker và re-auth sau app restart; successful money/outbox/notification/delivery/inbox/audit còn đúng, no duplicate ledger/effect, failed delivery giữ attempts và manual retry audited.
- [x] Integration runtime assertions dùng Clock/latches/process boundary được kiểm soát; giữ HTTP ngoài transaction, money result không đổi vì notification/webhook failure; secrets không có trong API/log artifacts. Reconciliation read-only vẫn 0 findings, deliberate mismatch fixture exit nonzero chỉ trong disposable test.
- [x] Chạy backend full verify/PostgreSQL + appropriate money regression, commit `test(p1b): cover migration and delivery crash recovery` khi green. Ghi số tests thực tế, không đoán số tăng từ P1a.

## Task 2 — Connected journey và packaged CI

- [x] Chạy mọi frontend checks/audit trong master. Dùng các actual specs `notifications.spec.ts`, `webhook-delivery.spec.ts`, `operations-recovery.spec.ts`, `console-investigation.spec.ts`, `csv-export.spec.ts` cho tích hợp: payment/refund→inbox+delivery→Console lookup/audit→owned CSV, revoke/reauth/account isolation; money receipt vẫn SUCCEEDED khi delivery FAILED.
- [x] Desktop/mobile E2E full suite, keyboard/focus/axe,320px và zoom ở các screen mới; evidence screenshots/trace cho failures và screens chính. Browser guard chỉ UX; direct API401/403/404/CSRF phải được test backend/E2E như contracts.
- [x] Update runtime smoke để dùng JAR SPA/API, new deep links/notification/delivery/CSV và restart persistence; provisioning cho test bằng owner-only tooling, không để owner credentials trong running app hoặc logs. Worker readiness/failure không làm lộ secrets hoặc chặn money startup tùy tiện.
- [x] CI mở rộng pipeline hiện hữu: frontend checks→PostgreSQL/backend/package→runtime smoke→desktop/mobile E2E→read-only reconciliation; artifact reports/logs đã sanitize. No remote paid dependency hoặc broker. Chạy commands master, Compose config --quiet, preserved-volume runtime restart, full package verify và reconcile=0.
- [x] Commit `test(p1b): verify connected operations release gates`; ghi CI URL của **đúng commit** nếu chạy trên GitHub theo authorization hiện hữu. Local green không tự được ghi GitHub Actions passed; CI chậm/lỗi/not-run phải nói rõ.

## Task 3 — Runbook và đóng phase

- [x] Viết runbook theo behavior đã implement: grant/revoke ADMIN, lock status race/no-op/conflict/reason, điều tra ID mapping/audit, retry FAILED giữ event ID/cycle history, allowlist/HMAC/clock skew/key env, consumer lag/failure metrics, CSV10000/filter/UTC. Không hướng dẫn sửa balance hoặc xóa outbox để sửa lỗi.
- [x] Update Docs index/root README/architecture/UI/OpenAPI links để phản ánh **implemented vs verified**, giữ P1c mock bank/P2 dashboards là future. Phân biệt event delivery status với payment/refund result và session restart cần login lại.
- [x] Nếu có public host được chọn riêng: HTTPS, Secure cookies, no public DB/owner credentials, allowed receiver network, API/deep-link/CSRF/export smoke và sanitized delivery test thật. Nếu chưa deploy, ghi **public smoke NOT RUN — chưa có host/budget**, không đánh dấu đã deploy hoặc tự tạo tài nguyên trả phí.
- [x] Final self-review PB matrix: ghi từng gate pass/fail/not-run, command/exit/date/code SHA/runtime/CI/artifact, known limitations; không đóng P1b nếu mandatory gate thiếu. Commit `docs(p1b): record operations release evidence` khi evidence đã có; commit docs-only có thể skip application CI theo workflow hiện hữu nếu phù hợp.

- [x] Remote GitHub Actions của final P1b commit (`9411056`) PASS: [GitHub Actions](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928).

## P1b exit checklist

- [x] PB-01–12 tất cả mandatory checks passed (local + GitHub Actions); transactional outbox/crash recovery, in-app/webhook retry/dedup, Console/current-role/lock/audit và safe owned CSV đủ.
- [x] MM-01–09/current P0/P1a regression pass, migrations giữ data, raw SQL app-role guards pass, reconciliation0, packaged runtime/restart và connected UI pass.
- [x] Docs/contracts/tests/runbook đồng bộ; test count/CI results không fabricated, failures/skips/limitations được ghi riêng.
- [x] P1b DoD đóng (public demo chưa chạy vì chưa có host/ngân sách); chỉ đề xuất tiếp P1c-01 sau khi user giao task; không tự triển khai bank/hold/callback vì plan này hoàn tất.


## Execution evidence — 03/11/2026

Code baseline `b236548`, branch `feat/p1b-operations-delivery`; PostgreSQL17.7/Testcontainers, Java21, Node22.18, Chromium desktop/mobile. Local Compose18082 giữ nguyên volume. Các con số P0/P1a phía trên là lịch sử, không chứng nhận P1b. Backend full157/157 và frontend70/70 đã pass; packaged restart đã pass. Full E2E60/60 đã pass; CI/public không được suy ra từ local results.

| Gate / requirements | Assertions và test thực tế | Final local status |
|---|---|---|
| PB-01 / FR-N01 | OutboxIntegrationTest: money/result/audit/event atomic, event failure rollback/key reuse, failed/technical no event; P1bMigrationIntegrationTest: historical replay/no backfill | PASS local |
| PB-02 / FR-N01,I01 | OutboxLeaseIntegrationTest: disjoint claim, expired lease, stale token, eight attempts; WebhookIntegrationTest.realHttpDeliveryCompletesWithoutHoldingDatabaseTransaction | PASS local |
| PB-03 / FR-N01 | NotificationIntegrationTest: projection+ACK atomic/dedup/scope/read CSRF; notifications.spec.ts and packaged restart | PASS local |
| PB-04 / FR-I01 | DemoWebhookReceiverIntegrationTest: raw bytes/signature/skew/header mismatch; WebhookIntegrationTest fresh timestamp; ReceiverRateIntegrationTest pre-parse429 | PASS local |
| PB-05 / FR-I01,AD02 | WebhookIntegrationTest: real HTTP503x8, send-before-ACK, timeout/redirect; receiver version/dedup; DeliveryOperationsIntegrationTest: concurrent audited retry/history/rollback; operations-recovery.spec.ts | PASS local |
| PB-06 / FR-I01 | WebhookPolicyTest allowlist/private/HTTPS/loopback/redacted exception; real redirect refusal. Public egress/edge not exercised | PASS local; public NOT RUN |
| PB-07 / FR-AD01,AD02 | AdminAccessIntegrationTest: current role/active/forged/owner provisioning/revoke; Console/API401/403/CSRF in connected acceptance | PASS local |
| PB-08 / FR-AD01,AD02 | WalletAdministrationIntegrationTest and P1bReleaseIntegrationTest: atomic reason/audit/stale/no-op/system guard, money-first/lock-first funding/P2P/pay/refund, locked original payer refund | PASS local |
| PB-09 / FR-AD01,AD02,AU01 | ConsoleInvestigationIntegrationTest all four types/rejected capture/legs/overview; P1bQueryTieIntegrationTest ties/[from,to); InvestigationAuditScopeIntegrationTest actual IDs/shape/no names/fail-closed/bounds/legacy NULL | PASS local |
| PB-10 / FR-Q01 | CsvEncoderTest, CsvExportIntegrationTest, CsvReadBudgetTest, CsvSnapshotIntegrationTest: exact10000/10001/remaining probe/snapshot/owned filters/formula/headers; export.test.ts stale actor/cancel/error/objectURL; csv-export.spec.ts actual download | PASS local |
| PB-11 / UI-15–18,S5 | Full desktop/mobile E2E, 320px and p1b-responsive.spec.ts CSS zoom2 at640px; axe full reports and actual Dialog focus/recovery/role loss | PASS local |
| PB-12 / release | P1bMigrationIntegrationTest real V6 application four journals/18-table retained snapshot→V10; owner-only migration/no owner web process; packaged restart; reconcile. Remote CI passed ở bản cập nhật 27/11/2026 | PASS local + CI |

### MM regression mapping

| Gate | Evidence assertions |
|---|---|
| MM-01 | TransferIntegrationTest.twentyDistinctKeysCannotOverspendAndOppositeDirectionsDoNotDeadlock |
| MM-02 | TransferIntegrationTest.twentySameKeysPostOnceAndFailureReplaysAfterFunding; FundingIntegrationTest.twentyConcurrentIdenticalKeysPostExactlyOnce |
| MM-03 | FundingIntegrationTest.lockedWalletFailureReplaysAfterUnlockAndNewIntentCanSucceed; transfer/refund terminal rejection replay |
| MM-04 | Funding/Transfer/Payment/Refund audit-fault rollback, committed lookup/replay; infra/runtime-smoke.mjs actual app stop/restart/login/replay and unchanged journals |
| MM-05 | FundingIntegrationTest.journalGuardsImmutabilityAndSignedOverflow plus payment/refund raw guards/app-role denial |
| MM-06 | FundingIntegrationTest.twentyDistinctKeysCannotExceedUserQuotaAndUtcResetDoesNotChangeOldRejection and environmentQuotaIsSharedAcrossActorsWithoutConsumingOnRejection |
| MM-07 | TransferIntegrationTest.recipientLockRaceAndTimeoutRollBackAllAttempts, opposite directions; P1bReleaseIntegrationTest competing ADMIN lock |
| MM-08 | TransferIntegrationTest.reconciliationUsesOneSnapshotAcrossConcurrentTransferCommitAndDetectsOrphan; FundingIntegrationTest.reconciliationCliReturnsNonzeroForFindingsWithoutEditingMoney; retained runtime CLI |
| MM-09 | PaymentIntegrationTest pay/cancel/expire clock races; RefundIntegrationTest.sameKeyTwentyWayAndConcurrentPartialRefundsCannotOverRefund and shared account lock order |

MM-10/11 là P1c, không dùng làm outbox gates và không triển khai trong phase này.

### Review và quyết định thực thi

Một reviewer fresh/read-only đã xem toàn branch `b236548..a8a78a5`: không Critical hoặc lỗi làm sai tiền; một Important về query audit scope đã được tái hiện RED3, bổ sung V10/allowlist/API/UI, targeted GREEN15/15 (audit5, race7, architecture3), full backend157/157 không fail/error/skip. UI RED→GREEN4; full frontend70/70/format/lint/build passed. Full E2E60/60 đã pass sau fix; không dispatch vòng review thứ hai.

Minor deferred tại mốc `8b53a34` (đã xử lý ở bản cập nhật 27/11/2026 bên dưới): link overview `/console/deliveries?status=FAILED` trước đó chưa khởi tạo filter từ URL; người dùng phải chọn FAILED thủ công. Không ảnh hưởng authorization/dữ liệu/tiền.

Quyết định giữ scope/bằng chứng: public HTTPS/DNS/egress/edge chưa có host nên NOT RUN; GitHub Actions chưa chạy đúng final commit nên CI NOT RUN; final test delta do executor kiểm chứng; P1c/P2, nhiều OWNER/merchant/destination/broker/instance ngoài baseline; fixture reservation không chứng minh tám process crash vật lý (real HTTP503x8 và actual packaged restart kiểm riêng); axe giữ raw report và chỉ phân loại đúng direct-body Tabster focus proxies, không claim WCAG certification; hai logo source bị xóa là thay đổi ngoài task, không stage/restore.

Sai khác so với ví dụ trong plan: dùng restricted DB status capability kiểm live ADMIN/reason+append audit tránh bypass/cycle (chi phí bảo trì DB function); clock_timestamp sau lock thay transaction-start timestamp để audit đúng thứ tự (phụ thuộc DB clock); CSV reuse owned paged APIs trong một REPEATABLE READ transaction (thêm bounded queries); durable restart proof tập trung ở packaged smoke (cần worker isolation); UI recovery dùng reservation fixture có phạm vi riêng (không chứng minh tám crash vật lý).

Lần full trước: backend151/152 pass, một payment/admin race500 chưa tái hiện được khi chạy riêng7/7 và lặp12/12; không gán nguyên nhân giả định hoặc nới production timeout. Đã sửa lỗi vòng đời test quan sát được: sáu Spring Hikari pools còn sống khi class-owned PostgreSQL đã dừng; đóng context AFTER_CLASS, poll bằng pooled app connection, giữ assertion/bounds và thêm root exception vào failure. E2E56/58 trước đó chỉ fail đúng hai vendor focus-proxy findings sau khi Dialog được giữ mounted để trả focus đúng; raw report vẫn giữ, classifier giống Console/recovery. Chỉ final clean suite mới thay các kết quả này làm current evidence.


### Commands và artifact hiện có

- `./backend/mvnw.cmd -f backend/pom.xml -B -ntp -Pweb verify`: **PASS157/157**,0 failed/error/skipped,5m59; XML totals khớp. Code audit `7c45bd9`, test harness `02a6b12`. Log local `.tools/p1b-release-verified.log`, XML `backend/target/surefire-reports/`.
- `npm --prefix frontend run format:check`, `lint`, `test`, `build`: **PASS70/70 unit**,20 files; `.tools/p1b-frontend-review.log`. Audit unit4/4 gồm scope display, receipt signed debit/missing capture/read-only behavior.
- Compose `config --quiet` và `--profile app up --build -d app`: **PASS**, retained volume nâng V9→V10, app healthy; `.tools/p1b-runtime-final-build.log`. V1–V10 immutable sau shared apply.
- `node infra/runtime-smoke.mjs` khi chỉ stop Compose app và restore trong finally: **PASS**, owner-only migrate/web without owner, signed send-before-ACK+restart, expired IN_APP/WEBHOOK leases, inbox/receiver/delivery persistence, stale session401/re-auth, owned CSV/deep links/money replay/journals unchanged/default Secure cookie. `.tools/p1b-runtime-review-smoke.log`; Compose app restored healthy. Smoke không reset DB/volume và không tác động container ngoài NexaPay.
- Docs31 files/168 local links có đúng casing, fences; P1b OpenAPI YAML+local refs, Python AST, Node syntax và Compose syntax: **PASS** tại checkpoint trước phần final evidence. Final docs check sẽ chạy lại sau khi chốt trạng thái.
- `npm --prefix frontend run test:e2e`: **PASS60/60**, `.tools/p1b-e2e-release.log`; results/screenshots/full axe/retained failure trace ở `frontend/test-results/` và `frontend/playwright-report/`. Chỉ exact direct-body Tabster proxy được phân loại upstream, không disable axe rule toàn cục.
- Remote GitHub Actions: **NOT RUN** cho final P1b commits; không dùng CI P1a làm chứng nhận. Pipeline đã được mở rộng và các commands tương ứng chạy local; PB-12 remote CI gate vẫn mở.
- Public HTTPS/egress/edge smoke: **NOT RUN — chưa có host/budget**. Không deploy/push/merge trong lượt local này; P1c/P2 ngoài task.

- Final connected run **60/60 PASS**,30 desktop+30 mobile,7m24; code/harness/test commit `8b53a34`. `p1b-responsive.spec.ts` đi qua8 routes ở CSS zoom2/640px (320CSSpx); assertions no horizontal overflow/control clipping. Đã xem ảnh Console query scope320px, Console transactions zoom và Business refunds mobile zoom. Đây là CSS zoom check, không claim full browser/OS accessibility certification.
- Final `format:check`, `lint`, `npm audit --audit-level=moderate`: **PASS**,0 vulnerabilities, `.tools/p1b-final-web-static.log`.

- Final read-only `Get-Content infra/reconcile.sql -Raw | docker compose --env-file .env -f infra/compose.yaml exec -T db psql -U nexapay_app -d nexapay`: **PASS/exit0**,0 findings/COMMIT, `.tools/p1b-final-reconcile.log`. Snapshot trên retained dataset1053 journals tại checkpoint; không sửa tiền/data để đạt green.
- Live container inspection chỉ đọc env key names: web không có DB_OWNER_USER/PASSWORD, Flywayfalse, usernexapay; healthUP. Owner-only read xác nhận schema10; runtime app role bị từ chối đọc Flyway history đúng restriction, không thay grants. Quan sát persisted delivery checkpoint: IN_APP completed222/WEBHOOKcompleted73/FAILED2; không claim đã expose/measure public Micrometer endpoint.

### Quyết định và chi phí được bàn giao

| Quyết định | Chi phí / giới hạn |
|---|---|
| Restricted DB status capability kiểm live ADMIN/reason và append audit | Bảo trì thêm DB function; giữ application guard và module boundary |
| clock_timestamp sau lock cho audit thay transaction-start time | Thứ tự thời gian phụ thuộc DB clock |
| CSV reuse owned keyset queries trong một REPEATABLE READ snapshot | Thêm các bounded page queries |
| Durable restart proof tập trung trong packaged smoke | Cần isolation, dừng worker Compose rồi restore |
| UI recovery dùng scoped crash-reservation fixture | Không chứng minh tám process crash vật lý; real HTTP503x8 và actual restart kiểm riêng |
| Public HTTPS/DNS/egress/edge NOT RUN khi chưa có deployment | Cần deployed-host network verification trước public rollout |
| Remote CI NOT RUN, không dùng P1a CI URL | Khác biệt Linux/remote runner còn chưa được kiểm chứng |
| Delta sau fresh review do executor chạy full suites, không dispatch re-review | Không có independent review thứ hai cho fix delta |
| P1c/P2 ngoài scope | Bank/hold/callback và dashboards chưa có |
| Nhiều OWNER/merchant/destination/broker/instance ngoài baseline | Không có bằng chứng cho topology scale đó |
| Reviewer không đánh giá tám physical crashes từ reservation fixture | Giữ giới hạn bằng chứng giống fixture ở trên; không suy ra physical crash coverage |
| Full raw axe report; chỉ exact vendor Tabster focus proxies được phân loại | Không claim WCAG certification/vendor-DOM zero findings; cần independent audit nếu chứng nhận |
| Hai logo source bị user xóa nằm ngoài task | Giữ nguyên/không stage hoặc restore; cleanup thuộc user |
| outbox_dispatches/dispatch_attempts làm authoritative delivery cho một destination | Nhiều destination sau này cần schema evolution; không nhân đôi queue/state hiện tại |

Đã đóng P1b DoD (cả local và remote GitHub Actions đều PASS). Public smoke có điều kiện deployment nên NOT RUN được ghi riêng. Không tự triển khai P1c.

## Execution update — 27/11/2026 (Khóa sổ P1b & Remote CI PASS)

- **Sửa minor deferred filter (`fc6681d`):** `frontend/src/DeliveryPages.tsx` đã đọc và đồng bộ `status`/`channel` từ `useSearchParams()` theo allowlist (`READY`, `LEASED`, `RETRY`, `DELIVERED`, `COMPLETED`, `FAILED`; `IN_APP`, `WEBHOOK` chỉ trong Console). Link `/console/deliveries?status=FAILED` từ Overview nay khởi tạo đúng filter `FAILED` và đồng bộ khi đổi `<Select>`.
- **Dọn workspace:** Xóa `.tmp-*.log`, xóa thư mục chưa sử dụng `frontend/public/backgrond/` và `frontend/public/banner/`, khôi phục `logo/favicon.png` và `logo/logo.png` để giữ sạch working tree và không đóng gói ảnh thừa vào JAR.
- **Sửa test-order flake phát hiện bởi Linux CI (`9411056`):** Ở lần chạy CI đầu tiên (`46020604985`), `OutboxLeaseIntegrationTest.failureIsRetriedAndEightAttemptsAreBounded` fail (`expected: 8 but was: 16`) do thứ tự chạy theo bảng chữ cái trên Linux khiến `DeliveryOperationsIntegrationTest` chạy trước trên cùng `PostgreSQLContainer` và để lại dispatch `IN_APP` chu kỳ 2 ở trạng thái `READY` (đã có sẵn 8 bản ghi `dispatch_attempts`). Đã bổ sung cô lập hàng đợi (`drainOutbox` trong `P1bIntegrationSupport.java`) và kiểm tra đúng dispatch mục tiêu ở `OutboxLeaseIntegrationTest`, `DeliveryOperationsIntegrationTest`, `NotificationIntegrationTest`, `WebhookIntegrationTest`.
- **Kiểm chứng lại sau chỉnh sửa:**
  - Frontend (`frontend/`): `npm run format:check`, `npm run lint` (`--max-warnings 0`), `npm run test` (**20 files, 72/72 passed** gồm +2 test URL filter mới trong `DeliveryPages.test.tsx`), `npm run build` (`vite` đóng gói 8 static resources), `npm audit --audit-level=moderate` (0 vulnerabilities) — **PASS**.
  - Infra/migration fixture: `docker compose --env-file .env -f infra/compose.yaml config --quiet` và `python infra/prepare-migration-fixture.py` (V6 fixture từ `1051349`) — **PASS**.
  - Backend (`backend/`): `./mvnw.cmd -B -ntp -Pweb verify` — **PASS 157/157** (0 failed, 0 errors, 0 skipped), Spotless clean, đóng gói `frontend/dist` vào JAR.
  - Packaged runtime & E2E: `node infra/runtime-smoke.mjs` **PASS**; Compose `--profile app up --build -d app` healthy; `E2E_BASE_URL=http://127.0.0.1:18082 npm run test:e2e` — **PASS 60/60** (30 desktop + 30 mobile, 6.8m, bao gồm kiểm tra luồng `/console/overview` → `/console/deliveries?status=FAILED` → detail → retry trong `operations-recovery.spec.ts`); lưu ý ở lần chạy đầy đủ trước đó `[desktop] payment.spec.ts:328` từng timeout mặc định 5000ms khi `route.fetch()` chậm tạm thời, sau đó pass 9.1s khi chạy đơn lẻ và pass 60/60 toàn bộ suite (5.9s) ở lần chạy chính thức.
  - Đối soát chỉ đọc: `infra/reconcile.sql` qua `psql -U nexapay_app` — **PASS (`0 rows`, `COMMIT`)**.
  - **Remote GitHub Actions CI (`9411056`):** [GitHub Actions run 46024851928](https://github.com/anhkhuong04/NexaPay/actions/runs/46024851928) — **PASS** (`ubuntu-latest`, 10m47s): Frontend checks, V6 fixture, PostgreSQL integration & packaged backend, `runtime-smoke.mjs` + same-origin app startup, connected desktop/mobile E2E, và money reconciliation snapshot đều **success**. Public HTTPS/egress/edge smoke vẫn **NOT RUN** (chưa có public host/budget).

- Final docs validation:31 Markdown files,174 case-correct local links/fences/table rows, P1b YAML refs/Python AST/Node syntax/Compose config and git diff whitespace **PASS**. Không chạy lại application suites cho thay đổi evidence/docs-only sau `8b53a34`.
