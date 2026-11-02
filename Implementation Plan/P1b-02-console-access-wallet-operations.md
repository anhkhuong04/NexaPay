# P1b-02 — Console Access & Wallet Operations

> **Agent execution:** Dùng `nexapay-vertical-slice` và `superpowers:executing-plans`; nạp money/UI/verification skills cho phần tương ứng. Kiểm chứng từng milestone trước commit.

**Ngày:** 02/11/2026

**Trạng thái:** PLANNED / NOT IMPLEMENTED.

**Goal:** ADMIN có quyền hiện tại được tra cứu user/wallet và khóa/mở ví có reason/audit; user thông thường không truy cập Console.

**Architecture:** `identity` sở hữu current-role guard; `administration` tổ chức use cases/query; `wallet`/`ledger` cung cấp narrow status capability. Dùng cùng account row lock như money, không cập nhật trực tiếp balance.

**Tech Stack:** Baseline hiện tại, không thay auth stack.

**Spec:** [Master](P1b-00-operations-delivery-roadmap.md), FR-A04/FR-W03/FR-AD01/FR-AD02/FR-AU01, US-11, BR-05/18/20–23; Architecture §10, UI-16/UI-S5.

**Dependencies:** P1b-01 tích hợp; cung cấp guard và audit semantics cho03/04.

## Global constraints và review focus

Constraints/commands từ master. Không tự cấp ADMIN qua signup/env email match/web request. Revoke phải chặn session cũ trên server; wallet LOCKED không khóa login/history. Chú ý lock-race, stale status, audit rollback và system accounts.

## File map và interfaces

- Tạo backend `identity/AdminAccess.java`; sửa `IdentityService.java`, `AuthController.java`, `SecurityConfiguration.java` và session filter nếu cần refresh effective roles (không nới auth); tests `AdminAccessIntegrationTest.java`.
- Tạo `administration/ConsoleUsers.java`, `ConsoleUserController.java`, `WalletStatusController.java`, `WalletOperations.java`; `wallet/WalletAdministration.java`; sửa `ledger/LedgerAccounts.java`, `wallet/WalletService.java`, `audit/AuditService.java`, `AuditEvent.java`; tests `WalletAdministrationIntegrationTest.java`.
- Migration kế tiếp: audit metadata/reason/before/after, explicit SYSTEM actor cho offline provisioning nếu chọn proposal; restricted status function + app grants. Tạo `infra/admin-access.sql` và runbook trong README; không nhét provisioning vào Flyway seed hoặc app startup.
- Tạo `frontend/src/console.ts`, `ConsoleLayout.tsx`, `ConsoleUsersPage.tsx`, `ConsoleUsersPage.test.tsx`, `frontend/e2e/console-access.spec.ts`; sửa App/session/SPA fallback/API.
- Tạo `Docs/api/p1b-02.openapi.yaml`, `Docs/ui/P1b-02-console-wallet-wireframes.md`; record security decision/ADR và đồng bộ Architecture/UI trước implementation.

**Consumes:** session actor UUID; ledger account status; audit append API; outbox/money lock order từ01/baseline.

**Produces:**

- `AdminAccess.requireCurrentAdmin(UUID actorId): void`: kiểm tra user ACTIVE và role ADMIN hiện tại từ DB; không chỉ principal snapshot. Tất cả Console/controller application entry points và operator APIs dùng guard này; session summary cũng phản ánh quyền hiện tại.
- `WalletOperations.changeStatus(UUID actorId, UUID walletId, String expectedStatus, String targetStatus, String reason, String correlationId): WalletStatusResult`: validate reason NFC/trim1..500 code points/no controls, target ACTIVE|LOCKED; expectedStatus stale→409 `WALLET_STATUS_CONFLICT`, cùng status→200 no-op, không ghi giả transition. Recheck guard ở administration entry point trong transaction; gọi `WalletAdministration.applyStatus` với cùng arguments/result sau authorization. Wallet/ledger không import identity (identity đã dùng wallet khi signup), tránh module cycle; thêm architecture assertion cho controller chỉ gọi guarded entry point. Status + audit atomic. `WalletStatusResult(UUID walletId, String status, boolean changed)` không chứa balance snapshot cũ.
- GET `/api/v1/console/users` cursor default20/max100, exact user/wallet ID hoặc bounded display-name filter, status; GET `/api/v1/console/users/{id}`. POST `/api/v1/console/wallets/{id}/status` body `{expectedStatus,status,reason}` + CSRF.
- UI `/console/users`, user/wallet detail cùng route có ID; navigation Console chỉ khi current ADMIN; 03/04 tái dùng ConsoleLayout. Không hiển thị các menu chưa implement như trang có thể dùng.

## Task 1 — Provisioning và current-role authorization

- [ ] Chốt offline security contract/decision: owner-only script chạy bằng owner connection riêng, target UUID/action GRANT|REVOKE/reason/operatorRef tường minh; default disabled, không credential mặc định hoặc role setter web API. Tạo ADMIN không cấp tiền, không bỏ checks ownership. Runtime DB user không được chạy provisioning capability.
- [ ] Audit offline operation có SYSTEM actor + operatorRef từ trusted runbook; user HTTP mutations dùng USER/actor_id thật. Migration giữ old audit rows hợp lệ USER, chỉ cho null actor_id khi SYSTEM, không update/delete audit. Không lấy actor từ browser body.
- [ ] RED `AdminAccessIntegrationTest.anonymousUserMerchantDenied`, `signupCannotSupplyAdminRole`, `revokedAdminSessionIsDenied`, `inactiveAdminIsDenied`, `bootstrapRequiresOwnerAndExplicitTarget`, `grantRevokeAndAuditCommitTogether` trên PostgreSQL/app-role; test forged role/body/query không đổi quyền.
- [ ] Implement current-role guard, API403 JSON, session summary và offline script transactional/audited; protect owner credentials không đưa vào application runtime/profile/SPA/CI log. Script validate action/UUID trước mutation, chạy lại không nhân role, ghi outcome/no-op rõ. Baseline app role đang có INSERT user_roles cho signup: migration phải chặn runtime INSERT ADMIN bằng DB guard/capability owner-only mà vẫn cho registration INDIVIDUAL và merchant membership hiện hữu; không chỉ ẩn endpoint rồi claim raw SQL bị chặn.
- [ ] GREEN targeted `AdminAccessIntegrationTest,IdentityWalletIntegrationTest,IdentityPolicyTest,ArchitectureTest`; xác nhận app role bị DB từ chối role-management path. Commit `feat(identity): enforce current admin access with audited provisioning`.

## Task 2 — Narrow wallet status operation

- [ ] RED `WalletAdministrationIntegrationTest.lockAndAuditAreAtomic`, `appCannotEditBalanceOrSystemStatus`, `staleStatusAndBlankReasonRejected`, `noOpDoesNotInventTransition`; assert ledger entries/balance/quota không đổi vì lock/unlock, audit có before/after/reason/correlation.
- [ ] RED concurrency: `lockVersusFundingTransferPaymentRefundSerializes`, dùng latches/DB locks deterministic; command đã giữ account lock được commit trước, admin chờ rồi lock; admin giữ lock trước thì command mới thấy LOCKED. Test payer LOCKED vẫn nhận refund gốc, merchant LOCKED không refund mới; incoming P2P/payment vào ví LOCKED theo BR-05 bị từ chối, không trộn với refund exception.
- [ ] Implement account status capability chỉ PERSONAL/MERCHANT, safe definer/search_path/revoke PUBLIC nếu dùng DB function; chỉ được đổi status dưới row lock, không grant general UPDATE ledger_accounts. Wallet API resolve wallet/account, sorted account rule nếu hơn một account, status+audit cùng transaction.
- [ ] Implement users/wallet search/detail read model, bounded input/page, minimal/masked identity fields; guard application API. Audit authorized sensitive detail/investigation reads; failed read không làm lộ existence cho user không quyền.
- [ ] GREEN targeted `WalletAdministrationIntegrationTest` + money integration/MM regression và `ArchitectureTest`, raw SQL permission assertions trên app role. Commit `feat(administration): add audited wallet lock operations`.

## Task 3 — Console users/wallet UI

- [ ] Wireframe states: forbidden/401/loading/empty/not-found/stale409/locked; lock/unlock dialog hiển thị wallet/current status và reason bắt buộc, explicit confirm. Không có edit balance hoặc account-disable feature.
- [ ] RED `ConsoleUsersPage.test.tsx`: role transition removes Console/cache, required reason, failed mutation không đổi badge, stale status refetch, request body không chứa actor/role; implement typed Console APIs/layout/routes.
- [ ] E2E `console-access.spec.ts`: provisioning fixture bằng owner tooling riêng trong disposable test data, user403 vs ADMIN access, missing CSRF403, revoke active session, lock/re-auth/history, two admins stale expectedStatus. Không thêm test-only production role endpoint.
- [ ] Chạy frontend checks/targeted E2E + backend verify; PB-07/08/11 evidence, cập nhật security/runbook/API/UI/plan. Commit `feat(web): add admin wallet operations console`.

## Exit / handoff

- [ ] Role/bootstrap decision đã record đúng source; Console guard tái dùng được cho03/04, không dựa frontend hoặc cached authorities.
- [ ] PB-07/08 đạt, lock đúng money policy và DB guards; MM-01–09 vẫn đúng.
- [ ] UI/README không claim transaction/audit full Console đã có; phạm vi đó ở04. Ghi evidence/commit và các checks chưa chạy.
