# P1c-01 — Mock Banking (Deposit & Withdrawal Hold Lifecycle)

**Ngày:** 2026-11-27<br>
**Trạng thái:** V12 đạt nghiệm thu theo `MM-10` và `MM-11` ở local và GitHub Actions.<br>
**Spec:** [Context](../Docs/NexaPay_Context.md), [PRD](../Docs/NexaPay_PRD_v0.1.md) (`J-05`, `FR-B01`, `US-10`, `BR-04/05/10/11`), [ADR-001](../Docs/adr/ADR-001-project-baseline.md) (`D04`, `D15`), [ADR-003](../Docs/adr/ADR-003-p1c-mock-banking.md), [Architecture](../Docs/NexaPay_SYSTEM_ARCHITECTURE_v0.1.md) (`§4`, `§5`, `§9`), [Money Spec](../Docs/NexaPay_MONEY_MOVEMENT_SPEC_v0.2.md) (`§1`, `§4`, `§6`, `§7`, `§8`, `MM-10`, `MM-11`), [UI Spec](../Docs/NexaPay_UIUX_DESIGN_SPEC_v0.1.md) (`§3.5`, `UI-14`, `UI-S6`), [OpenAPI](../Docs/api/p1c-01.openapi.yaml), [Wireframes](../Docs/ui/P1c-01-mock-bank-wireframes.md).

## 1. Mục tiêu & Kiến trúc

Xây dựng luồng nạp tiền (`MOCK_DEPOSIT`) và rút tiền (`MOCK_WITHDRAWAL`) mô phỏng VND có vòng đời bất đồng bộ chuẩn xác:
1. `MOCK_DEPOSIT`: `POST /mock-bank/deposits` -> `202 PENDING` (chưa ghi sổ cái), `MockBankDispatcher` gửi provider ngoài DB transaction (`Propagation.NEVER`), callback HMAC `POST /mock-bank/callbacks` chốt `MOCK_CLEARING -> PERSONAL` (`SUCCEEDED`) hoặc `FAILED`.
2. `MOCK_WITHDRAWAL`: `POST /mock-bank/withdrawals` -> lock ví `PERSONAL`, trừ sang tài khoản `WITHDRAWAL_HOLD` riêng (`202 PENDING`), `WalletService` đọc `availableBalance / heldBalance / totalBalance` từ cùng `REPEATABLE READ` snapshot; callback/reconcile chốt `WITHDRAWAL_HOLD -> MOCK_CLEARING` (`SUCCEEDED`) hoặc `WITHDRAWAL_HOLD -> PERSONAL` (`FAILED`).
3. Không bao giờ tự động giải phóng hold khi timeout; lệnh `PENDING > 15 phút` chuyển sang `NEEDS_REVIEW` (`audit` + `IN_APP` notification `mockbank.needs_review`).
4. Giới hạn tổng `10^12` áp trên `availableBalance + heldBalance` ở tất cả dòng tiền vào ví cá nhân (`FUNDING`, `TRANSFER`, `REFUND`, `MOCK_DEPOSIT`, `MoneyPostingService` + DB constraint trigger).
5. Console cho phép xem chi tiết và kích hoạt đối soát với provider (`POST /console/mock-bank/operations/{id}/reconcile`) có kiểm tra live `ADMIN`, `X-CSRF-TOKEN` và `reason`; không cho ép kết quả tùy ý.

## 2. File Map

- **Database:** `backend/src/main/resources/db/migration/V11__mock_banking.sql` (`MOCK_CLEARING`, `WITHDRAWAL_HOLD`, `mock_bank_operations`, `mock_bank_outbox`, `mock_bank_outbox_attempts`, `mock_bank_callback_inbox`, `mock_provider_orders`, constraint triggers `customer_total_balance_limit`, cập nhật `reconciliation_findings()`, grants tối thiểu cho `nexapay_app`).
- **Backend (`vn.nexapay.mockbank` & tích hợp):**
  - Sửa `ledger/` (`AccountLimits`, `LedgerAccounts`, `MoneyPostingService`), `wallet/WalletService`, `funding/FundingTransaction`, `transfer/TransferTransaction`, `refund/RefundTransaction`.
  - Tạo `mockbank/`: `MockBankPolicy`, `MockBankSigner`, `MockBankAcceptance`, `MockBankCallbackRateLimit`, `MockBankCallbackService`, `MockBankCallbackController`, `MockBankProviderClient`, `MockBankDispatcher`, `MockBankQueries`, `MockBankController`, `MockBankConsoleController`, `MockBankReconcileService`.
  - Sửa `identity/SecurityConfiguration`, `command/CommandStore`, `history/HistoryService`, `audit/AuditService`, `administration/InvestigationService`, `notification/NotificationQueries`, `shared/SpaController`.
  - Cấu hình `application.yaml`, `application-local.yaml`, `.env.example`, `infra/compose.yaml`.
- **Frontend:**
  - Sửa `components.tsx` (`WalletPanel` 3 chỉ số), `OverviewActions.tsx`, `App.tsx`, `funding.ts`, `FundingPages.tsx`, `moneyDrafts.ts`, `NotificationPages.tsx`, `ConsoleInvestigation.tsx`, `RecentActivity.tsx`.
  - Tạo `mockbank.ts`, `MockBankPages.tsx`, `MockBankPages.test.tsx`, `e2e/mock-bank.spec.ts`.
- **Tests & Ops:** `MockBankIntegrationTest`, `MockBankCallbackIntegrationTest`, `P1cMigrationIntegrationTest`, cập nhật `P1bMigrationIntegrationTest` (bỏ qua dòng hệ thống mới `MOCK_CLEARING` khi đối chiếu nâng cấp từ V6), `infra/runtime-smoke.mjs`, `infra/reconcile.sql`.

## 3. Tasks

- [x] **Task 1 — Schema `V11` & Customer Total Cap (`MM-10`, `MM-11`)**
- [x] **Task 2 — Mock Bank Acceptance, Ledger Holds & Queries**
- [x] **Task 3 — Outbox Dispatcher (`Propagation.NEVER`), Signed Callback Inbox & Timeout Review (`15m`)**
- [x] **Task 4 — Cross-module Integration (`wallet`, `funding`, `transfer`, `refund`, `command`, `history`, `audit`, `notification`, `console`, `security`)**
- [x] **Task 5 — PostgreSQL Integration, Concurrency, Callback Security & Migration Tests (`MM-10`, `MM-11`)**
- [x] **Task 6 — Fluent UI (`WalletPanel`, `/app/deposit`, `/app/withdraw`, `/app/mock-bank/operations/:id`, `/console/mock-bank`) + Vitest + E2E (`axe`, `320px`, reload/re-auth)**
- [x] **Task 7 — Full Release Verification (`frontend` checks, `./backend/mvnw.cmd ... verify`, `runtime-smoke.mjs`, `compose`, `test:e2e`, `reconcile.sql`)**

## 4. Verification Evidence (2026-11-27 local)

- **Backend & Packaging (`./backend/mvnw.cmd -f backend/pom.xml -B -ntp -Pweb verify`):** `165 passed, 0 failed, 0 errors, 0 skipped` (PostgreSQL 17.7 Testcontainers + ArchUnit + V6->V11 Flyway migration `P1cMigrationIntegrationTest` + `MockBankIntegrationTest` + `MockBankCallbackIntegrationTest` + `MockBankTimeoutIntegrationTest`) + `spotless:check` (`139 files clean`).
- **Frontend (`npm run format:check && npm run lint && npm run test && npm run build && npm audit --audit-level=moderate`):** Prettier PASS, ESLint 0 warnings, Vitest `21 files / 76 passed`, Vite build PASS (`built in 1.96s`), `npm audit` 0 vulnerabilities.
- **Packaged Runtime Smoke (`node infra/runtime-smoke.mjs`):** PASS (including P1c deposit settlement, `30.000` hold leaving `27.000 / 30.000 / 57.000`, SPA routes 200, non-admin `/console/mock-bank/operations` 403, `MOCK_DEPOSIT_CREDIT` journal).
- **Connected Desktop & Mobile E2E (`E2E_BASE_URL=http://127.0.0.1:18082 npm run test:e2e`):** `62 passed, 0 failed, 0 skipped` (bao gồm `e2e/mock-bank.spec.ts` desktop + mobile, WCAG 2.2 AA `axe-core`, 320px responsive check).
- **Reconciliation (`infra/reconcile.sql` via `nexapay_app`):** `0 rows` (`PASS`).
- **Giới hạn chưa chạy:** Remote GitHub Actions CI & public host chưa chạy do chưa push lên remote.

## 5. Chốt MM-11 với V12 (2026-11-29)

- Callback ký bắt buộc có `sequence`. Ca hồi quy bao phủ payload thiếu hoặc sai kiểu, sequence cũ, xung đột cùng sequence, trạng thái terminal, và hai callback đồng thời chỉ ghi một bút toán tất toán.
- Worker và CLI dùng cùng quy tắc quá hạn theo timeout lưu khi tiếp nhận. Ca hồi quy kiểm tra trước ngưỡng, đúng ngưỡng, mã thoát CLI và số dư giữ sau khi worker xử lý.
- Migration V6 → V11 → V12 giữ ledger, callback receipt và lệnh chờ từ V11. Timeout lịch sử dùng mặc định 900 giây. Simulated provider phát lại lệnh chờ bằng event ID ổn định cho payload có sequence.
- Sửa cấu hình lịch chạy để worker Mock Banking tiếp tục xử lý lệnh khi worker thông báo tắt. Ca nâng cấp xác nhận lệnh V11 được tất toán đúng một lần với cấu hình này.

### Kết quả local V12

- `mvnw.cmd -B -ntp -Pweb verify` từ `backend/` đạt **166/166** ca với PostgreSQL 17.7 Testcontainers và ArchUnit. Đóng gói JAR và Spotless đều đạt. Ca nâng cấp V6 → V11 → V12 kiểm tra sổ cái, lịch sử callback và xử lý lệnh chờ khi worker thông báo tắt.
- `npm run build` từ `frontend/` đạt. Kết quả 76 unit ở mục 4 thuộc lượt V11.
- `node infra/runtime-smoke.mjs` đạt trên bản JAR V12 và PostgreSQL cô lập. Playwright chạy đủ **62/62** ca Chromium desktop/mobile.
- `infra/reconcile.sql` chạy bằng `nexapay_app` sau E2E trả **0 findings**. Ca PostgreSQL có lệnh quá hạn xác nhận CLI trả mã khác 0 và in operation ID trước khi worker xử lý. Sau khi lệnh chuyển sang `NEEDS_REVIEW`, CLI trả 0 và khoản giữ vẫn đầy đủ.
- OpenAPI callback, 120 liên kết Markdown và `git diff --check` đạt.
- GitHub Actions đạt tại commit `a1af75e` trên nhánh `codex/p1c-mock-banking`. [Run 46268800958](https://github.com/anhkhuong04/NexaPay/actions/runs/46268800958)
