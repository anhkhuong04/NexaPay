import { useEffect, useState, type FormEvent } from "react";
import { newOperationKey } from "./operationKey";
import {
  Badge,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
  Field,
  Input,
  Select,
  Textarea,
} from "@fluentui/react-components";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, errorMessage, type Session, type Wallet } from "./api";
import { FetchError, Loading, Notice } from "./components";
import {
  clearMockBankRecovery,
  invalidateMockBankViews,
  mockBankApi,
  mockBankStatusLabel,
  mockBankTypeLabel,
  readMockBankRecovery,
  saveMockBankRecovery,
  type MockBankCapabilities,
  type MockBankOperationType,
  type MockBankOperationView,
  type MockBankRecovery,
  type SimulationScenario,
} from "./mockbank";
import { localTime, parseVndInput } from "./transfer";
import { formatMoney } from "./validation";

function statusAppearance(
  status: string,
): "success" | "warning" | "danger" | "informative" {
  switch (status) {
    case "SUCCEEDED":
      return "success";
    case "NEEDS_REVIEW":
      return "warning";
    case "FAILED":
      return "danger";
    default:
      return "informative";
  }
}

function WalletBalanceSummary({ wallet }: { wallet: Wallet }) {
  return (
    <section
      className="card mockbank-wallet-summary"
      aria-label="Số dư ví hiện tại"
    >
      <div className="mockbank-balance-grid">
        <div>
          <span className="helper">Số dư khả dụng</span>
          <strong data-testid="summary-available">
            {formatMoney(wallet.availableBalance)}
          </strong>
        </div>
        <div>
          <span className="helper">Đang tạm giữ rút tiền</span>
          <strong data-testid="summary-held">
            {formatMoney(wallet.heldBalance)}
          </strong>
        </div>
        <div>
          <span className="helper">Tổng số dư</span>
          <strong data-testid="summary-total">
            {formatMoney(wallet.totalBalance)}
          </strong>
        </div>
      </div>
    </section>
  );
}

function MockBankFormPage({ type }: { type: MockBankOperationType }) {
  const session = useOutletContext<Session>();
  const navigate = useNavigate();
  const client = useQueryClient();
  const isDeposit = type === "MOCK_DEPOSIT";

  const caps = useQuery({
    queryKey: ["mock-bank-capabilities", session.userId],
    queryFn: ({ signal }) => mockBankApi.capabilities(signal),
  });
  const wallet = useQuery({
    queryKey: ["wallet", session.userId, "personal"],
    queryFn: ({ signal }) => api.wallet(signal),
  });
  const recent = useQuery({
    queryKey: ["mock-bank-operations", session.userId, type],
    queryFn: ({ signal }) => mockBankApi.listOwned({ type }, undefined, signal),
  });

  if (caps.isPending || wallet.isPending) return <Loading />;
  if (caps.isError || wallet.isError)
    return (
      <FetchError
        error={caps.error ?? wallet.error}
        retry={() => {
          void caps.refetch();
          void wallet.refetch();
        }}
      />
    );

  return (
    <MockBankSubmitPanel
      key={`${session.userId}:${type}`}
      session={session}
      type={type}
      isDeposit={isDeposit}
      capabilities={caps.data}
      wallet={wallet.data}
      recentItems={recent.data?.items ?? []}
      onNavigate={(id) => navigate(`/app/mock-bank/operations/${id}`)}
      onInvalidate={() => invalidateMockBankViews(client, session.userId)}
    />
  );
}

function MockBankSubmitPanel({
  session,
  type,
  isDeposit,
  capabilities,
  wallet,
  recentItems,
  onNavigate,
  onInvalidate,
}: {
  session: Session;
  type: MockBankOperationType;
  isDeposit: boolean;
  capabilities: MockBankCapabilities;
  wallet: Wallet;
  recentItems: MockBankOperationView[];
  onNavigate: (id: string) => void;
  onInvalidate: () => void;
}) {
  const [bankCode, setBankCode] = useState(
    capabilities.banks[0]?.code ?? "DEMO_BANK_A",
  );
  const [accountLabel, setAccountLabel] = useState(
    isDeposit ? "Tài khoản Demo Alpha 01" : "Tài khoản nhận Demo Beta",
  );
  const [amountInput, setAmountInput] = useState("100000");
  const [scenario, setScenario] = useState<SimulationScenario>("SUCCEED");
  const [formError, setFormError] = useState("");
  const [recovery, setRecovery] = useState<MockBankRecovery | null>(() =>
    readMockBankRecovery(session.userId, type),
  );
  const [recoveryStatus, setRecoveryStatus] = useState("");

  const submitMutation = useMutation({
    mutationFn: ({ key, amount }: { key: string; amount: string }) =>
      mockBankApi.submit(type, key, {
        bankCode,
        accountLabel: accountLabel.trim(),
        amount,
        currency: "VND",
        ...(capabilities.simulationTriggersEnabled
          ? { simulationScenario: scenario }
          : {}),
      }),
    onSuccess: (res) => {
      clearMockBankRecovery();
      setRecovery(null);
      onInvalidate();
      if (res.status === "FAILED" && res.originalHttpStatus === 422) {
        setFormError(
          res.errorMessage ?? "Ngân hàng mô phỏng hoặc ví đã từ chối thao tác.",
        );
        return;
      }
      onNavigate(res.operationId);
    },
    onError: (err) => {
      setFormError(errorMessage(err));
    },
  });

  const checkRecovery = useMutation({
    mutationFn: (rec: MockBankRecovery) =>
      mockBankApi.byCommand(rec.operationType, rec.key),
    onSuccess: (op) => {
      clearMockBankRecovery();
      setRecovery(null);
      setRecoveryStatus("");
      onInvalidate();
      onNavigate(op.operationId);
    },
    onError: (err) => {
      setRecoveryStatus(errorMessage(err));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    if (wallet.status === "LOCKED") {
      setFormError("Ví cá nhân đang bị khóa.");
      return;
    }
    const label = accountLabel.trim();
    if (!label || [...label].length > 60) {
      setFormError("Nhãn tài khoản demo cần từ 1 đến 60 ký tự.");
      return;
    }
    let canonicalAmount: string;
    try {
      canonicalAmount = parseVndInput(
        amountInput,
        capabilities.minAmount,
        capabilities.maxAmount,
      );
    } catch (err) {
      setFormError(errorMessage(err));
      return;
    }
    if (
      !isDeposit &&
      BigInt(canonicalAmount) > BigInt(wallet.availableBalance)
    ) {
      setFormError("Số dư khả dụng không đủ để thực hiện rút tiền.");
      return;
    }
    const key = newOperationKey();
    const rec: MockBankRecovery = {
      actorId: session.userId,
      operationType: type,
      key,
    };
    saveMockBankRecovery(rec);
    setRecovery(rec);
    submitMutation.mutate({ key, amount: canonicalAmount });
  }

  return (
    <div className="mockbank-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">NGÂN HÀNG MÔ PHỎNG</span>
          <h1>
            {isDeposit
              ? "Nạp tiền qua ngân hàng mô phỏng"
              : "Rút tiền qua ngân hàng mô phỏng"}
          </h1>
          <p>
            {isDeposit
              ? "Lệnh nạp được tiếp nhận (202 Pending) và chỉ cộng vào ví khả dụng sau khi nhận callback hợp lệ."
              : "Khi tiếp nhận (202 Pending), tiền được chuyển sang khoản tạm giữ rút tiền cho đến khi ngân hàng chốt kết quả."}
          </p>
        </div>
      </div>

      <Notice>
        Quỹ VND mô phỏng — tuyệt đối không nhập mật khẩu ngân hàng, mã OTP hay
        số thẻ thật.
      </Notice>

      <WalletBalanceSummary wallet={wallet} />

      {wallet.status === "LOCKED" && (
        <Notice error>
          Ví đang bị khóa. Không thể gửi lệnh mới, nhưng các lệnh đã tiếp nhận
          trước đó vẫn sẽ hoàn tất bình thường.
        </Notice>
      )}

      {recovery && !submitMutation.isPending && (
        <section
          className="card mockbank-recovery"
          aria-label="Khôi phục lệnh chưa xác nhận"
        >
          <Notice error>
            Chưa nhận được phản hồi xác nhận cho lệnh gần nhất. Không tự động
            gửi lại — hãy kiểm tra kết quả thao tác đã lưu.
          </Notice>
          {recoveryStatus && <p className="helper">{recoveryStatus}</p>}
          <div className="funding-actions">
            <Button
              appearance="primary"
              disabled={checkRecovery.isPending}
              onClick={() => checkRecovery.mutate(recovery)}
            >
              {checkRecovery.isPending
                ? "Đang kiểm tra…"
                : "Kiểm tra kết quả lệnh"}
            </Button>
            <Button
              appearance="subtle"
              onClick={() => {
                clearMockBankRecovery();
                setRecovery(null);
                setRecoveryStatus("");
              }}
            >
              Bỏ qua bản nháp
            </Button>
          </div>
        </section>
      )}

      <section className="card" aria-label="Biểu mẫu ngân hàng mô phỏng">
        <form onSubmit={handleSubmit} className="account-form" noValidate>
          <Field label="Ngân hàng mô phỏng" required>
            <Select
              value={bankCode}
              onChange={(_, d) => setBankCode(d.value)}
              disabled={submitMutation.isPending || wallet.status === "LOCKED"}
            >
              {capabilities.banks.map((b) => (
                <option key={b.code} value={b.code}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Nhãn tài khoản demo (không nhập thông tin thật)"
            required
          >
            <Input
              value={accountLabel}
              maxLength={60}
              onChange={(_, d) => setAccountLabel(d.value)}
              disabled={submitMutation.isPending || wallet.status === "LOCKED"}
            />
          </Field>

          <Field
            label="Số tiền (VND)"
            hint={`Từ ${formatMoney(capabilities.minAmount)} đến ${formatMoney(capabilities.maxAmount)}`}
            required
          >
            <Input
              value={amountInput}
              inputMode="numeric"
              onChange={(_, d) => setAmountInput(d.value)}
              disabled={submitMutation.isPending || wallet.status === "LOCKED"}
            />
          </Field>

          <div className="preset-row" aria-label="Gợi ý số tiền nhanh">
            {["50000", "100000", "500000"].map((preset) => (
              <Button
                key={preset}
                type="button"
                size="small"
                appearance="outline"
                disabled={
                  submitMutation.isPending || wallet.status === "LOCKED"
                }
                onClick={() => setAmountInput(preset)}
              >
                {formatMoney(preset)}
              </Button>
            ))}
          </div>

          {capabilities.simulationTriggersEnabled && (
            <Field
              label="Kịch bản mô phỏng (chỉ hiển thị trong demo/local)"
              hint="Không áp dụng cho môi trường production."
            >
              <Select
                value={scenario}
                onChange={(_, d) => setScenario(d.value as SimulationScenario)}
                disabled={
                  submitMutation.isPending || wallet.status === "LOCKED"
                }
              >
                <option value="SUCCEED">Thành công sau khi tiếp nhận</option>
                <option value="FAIL_AFTER_ACCEPT">
                  Ngân hàng từ chối sau khi tiếp nhận
                </option>
                <option value="TIMEOUT">
                  Timeout — giữ trạng thái chờ đối soát (&gt;15 phút)
                </option>
                <option value="DUPLICATE_CALLBACK">
                  Gửi callback trùng lặp (kiểm tra idempotency)
                </option>
              </Select>
            </Field>
          )}

          {formError && <Notice error>{formError}</Notice>}

          <div className="funding-actions">
            <Button
              type="submit"
              appearance="primary"
              size="large"
              disabled={submitMutation.isPending || wallet.status === "LOCKED"}
            >
              {submitMutation.isPending
                ? "Đang gửi yêu cầu…"
                : isDeposit
                  ? "Gửi yêu cầu nạp tiền"
                  : "Gửi yêu cầu rút tiền"}
            </Button>
            <Link to="/app/overview">Về tổng quan</Link>
          </div>
        </form>
      </section>

      <section className="card" aria-label="Lệnh ngân hàng mô phỏng gần đây">
        <div className="section-heading">
          <h2>Lệnh gần đây</h2>
        </div>
        {recentItems.length === 0 ? (
          <p className="helper">Chưa có lệnh ngân hàng mô phỏng nào.</p>
        ) : (
          <ul className="command-list">
            {recentItems.map((op) => (
              <li className="command-row" key={op.operationId}>
                <div>
                  <strong>
                    {formatMoney(op.amount)} · {op.bankName}
                  </strong>
                  <p>{localTime(op.acceptedAt)}</p>
                  <Badge appearance="tint" color={statusAppearance(op.status)}>
                    {mockBankStatusLabel(op.status)}
                  </Badge>
                </div>
                <Link to={`/app/mock-bank/operations/${op.operationId}`}>
                  Chi tiết
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function MockDepositPage() {
  return <MockBankFormPage type="MOCK_DEPOSIT" />;
}

export function MockWithdrawalPage() {
  return <MockBankFormPage type="MOCK_WITHDRAWAL" />;
}

export function MockBankOperationDetailPage() {
  const { id } = useParams();
  const session = useOutletContext<Session>();
  const client = useQueryClient();

  const detail = useQuery({
    queryKey: ["mock-bank-operation", session.userId, id],
    queryFn: ({ signal }) => mockBankApi.getOwned(id!, signal),
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.status === "PENDING" ? 2500 : false,
  });

  useEffect(() => {
    if (detail.data && detail.data.status !== "PENDING") {
      invalidateMockBankViews(client, session.userId);
    }
  }, [detail.data?.status, client, session.userId, detail.data]);

  if (detail.isPending) return <Loading text="Đang tải chi tiết lệnh…" />;
  if (detail.isError)
    return (
      <FetchError error={detail.error} retry={() => void detail.refetch()} />
    );

  const op = detail.data;
  return (
    <div className="mockbank-detail-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">NGÂN HÀNG MÔ PHỎNG</span>
          <h1>{mockBankTypeLabel(op.operationType)}</h1>
          <p>Mã lệnh: {op.operationId}</p>
        </div>
        <Button onClick={() => void detail.refetch()}>
          Làm mới trạng thái
        </Button>
      </div>

      <section className="card" aria-label="Trạng thái thao tác ngân hàng">
        <div className="mockbank-status-header">
          <Badge appearance="filled" color={statusAppearance(op.status)}>
            {mockBankStatusLabel(op.status)}
          </Badge>
          <strong>{formatMoney(op.amount)}</strong>
        </div>

        {op.status === "PENDING" && (
          <Notice>
            Yêu cầu đã được tiếp nhận (202 Accepted) và đang chờ phản hồi từ
            ngân hàng mô phỏng.{" "}
            {op.operationType === "MOCK_WITHDRAWAL"
              ? "Số tiền đang được giữ trong tài khoản tạm giữ rút tiền."
              : "Số dư khả dụng chỉ tăng khi nhận callback thành công."}
          </Notice>
        )}

        {op.status === "NEEDS_REVIEW" && (
          <Notice error>
            Giao dịch cần đối soát (quá thời gian chờ 15 phút hoặc cần kiểm
            tra).{" "}
            {op.operationType === "MOCK_WITHDRAWAL"
              ? "Khoản tạm giữ rút tiền (WITHDRAWAL_HOLD) vẫn được giữ nguyên — không tự động giải phóng."
              : "Chưa ghi có vào ví cho đến khi có kết quả xác thực."}
          </Notice>
        )}

        {op.status === "SUCCEEDED" && (
          <Notice>
            {op.operationType === "MOCK_DEPOSIT"
              ? "Giao dịch nạp tiền đã hoàn tất và ghi có vào số dư khả dụng."
              : "Giao dịch rút tiền đã hoàn tất; khoản tạm giữ đã được quyết toán."}
          </Notice>
        )}

        {op.status === "FAILED" && (
          <Notice error>
            {op.failureMessage ?? "Giao dịch ngân hàng mô phỏng thất bại."}
            {op.operationType === "MOCK_WITHDRAWAL" && op.holdAccountId
              ? " Khoản tạm giữ đã được hoàn lại về số dư khả dụng."
              : ""}
          </Notice>
        )}

        <dl className="detail-grid">
          <dt>Ngân hàng mô phỏng</dt>
          <dd>{op.bankName}</dd>
          <dt>Tài khoản demo</dt>
          <dd>{op.accountLabel}</dd>
          <dt>Số tiền</dt>
          <dd>{formatMoney(op.amount)}</dd>
          <dt>Mã command</dt>
          <dd>
            <code>{op.commandKey}</code>
          </dd>
          <dt>Thời điểm tiếp nhận</dt>
          <dd>{localTime(op.acceptedAt)}</dd>
          {op.decidedAt && (
            <>
              <dt>Thời điểm chốt</dt>
              <dd>{localTime(op.decidedAt)}</dd>
            </>
          )}
          {op.providerRef && (
            <>
              <dt>Mã tham chiếu ngân hàng</dt>
              <dd>
                <code>{op.providerRef}</code>
              </dd>
            </>
          )}
          {op.holdAccountId && (
            <>
              <dt>Tài khoản tạm giữ rút tiền</dt>
              <dd>
                <code>{op.holdAccountId}</code>
              </dd>
            </>
          )}
          {op.ledgerTransactionId && (
            <>
              <dt>Bút toán sổ cái</dt>
              <dd>
                <code>{op.ledgerTransactionId}</code>
              </dd>
            </>
          )}
          {op.failureCode && (
            <>
              <dt>Mã lý do</dt>
              <dd>
                <code>{op.failureCode}</code>
              </dd>
            </>
          )}
        </dl>

        <div className="funding-actions">
          <Link to="/app/overview">Về tổng quan ví</Link>
          <Link
            to={
              op.operationType === "MOCK_DEPOSIT"
                ? "/app/deposit"
                : "/app/withdraw"
            }
          >
            Quay lại màn hình thao tác
          </Link>
        </div>
      </section>
    </div>
  );
}

export function ConsoleMockBankPage() {
  const session = useOutletContext<Session>();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const filter = Object.fromEntries(params);
  const [typeDraft, setTypeDraft] = useState(filter.type ?? "");
  const [statusDraft, setStatusDraft] = useState(filter.status ?? "");
  const [walletDraft, setWalletDraft] = useState(filter.walletId ?? "");

  const [reason, setReason] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [reconcileError, setReconcileError] = useState("");

  const client = useQueryClient();

  const list = useInfiniteQuery({
    queryKey: ["console", session.userId, "mock-bank", filter],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      mockBankApi.listConsole(filter, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    enabled: !id,
  });

  const detail = useQuery({
    queryKey: ["console", session.userId, "mock-bank-detail", id],
    queryFn: ({ signal }) => mockBankApi.detailConsole(id!, signal),
    enabled: !!id,
  });

  const reconcile = useMutation({
    mutationFn: () => mockBankApi.reconcileConsole(id!, reason.trim()),
    onSuccess: (updated) => {
      client.setQueryData(
        ["console", session.userId, "mock-bank-detail", id],
        updated,
      );
      void client.invalidateQueries({
        queryKey: ["console", session.userId, "mock-bank"],
      });
      setReason("");
      setReconcileError("");
      setDialogOpen(false);
    },
    onError: (err) => {
      setReconcileError(errorMessage(err));
    },
  });

  function applyFilter(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (typeDraft) next.type = typeDraft;
    if (statusDraft) next.status = statusDraft;
    if (walletDraft.trim()) next.walletId = walletDraft.trim();
    setParams(next);
  }

  if (id) {
    if (detail.isPending) return <Loading text="Đang tải đối soát…" />;
    if (detail.isError)
      return (
        <FetchError error={detail.error} retry={() => void detail.refetch()} />
      );

    const d = detail.data;
    const op = d.operation;
    return (
      <div className="console-mockbank-detail">
        <div className="page-heading">
          <div>
            <span className="eyebrow">CONSOLE ĐỐI SOÁT NGÂN HÀNG</span>
            <h1>{mockBankTypeLabel(op.operationType)}</h1>
            <p>
              <code>{op.operationId}</code>
            </p>
          </div>
          <Link to="/console/mock-bank">Quay lại danh sách</Link>
        </div>

        <section className="card" aria-label="Thông tin đối soát giao dịch">
          <div className="mockbank-status-header">
            <Badge appearance="filled" color={statusAppearance(op.status)}>
              {mockBankStatusLabel(op.status)}
            </Badge>
            <strong>{formatMoney(op.amount)}</strong>
          </div>

          <p className="helper">
            Operator chỉ có thể truy vấn và đồng bộ kết quả từ nhà cung cấp mô
            phỏng, không thể ép kết quả Thành công hoặc Thất bại tùy ý.
          </p>

          <dl className="detail-grid">
            <dt>Ngân hàng</dt>
            <dd>
              {op.bankCode} · {op.accountLabel}
            </dd>
            <dt>Mã ví cá nhân</dt>
            <dd>
              <code>{op.walletId}</code>
            </dd>
            <dt>Outbox provider</dt>
            <dd>{op.outboxStatus}</dd>
            {d.holdBalance !== null && (
              <>
                <dt>Số dư tài khoản tạm giữ (WITHDRAWAL_HOLD)</dt>
                <dd>
                  <strong>{formatMoney(d.holdBalance)}</strong> (
                  <code>{op.holdAccountId}</code>)
                </dd>
              </>
            )}
            {op.failureCode && (
              <>
                <dt>Mã ngoại lệ</dt>
                <dd>
                  <code>{op.failureCode}</code> — {op.failureMessage}
                </dd>
              </>
            )}
          </dl>

          <Dialog
            open={dialogOpen}
            onOpenChange={(_, data) => {
              setDialogOpen(data.open);
              if (!data.open) setReconcileError("");
            }}
          >
            <DialogTrigger disableButtonEnhancement>
              <Button appearance="primary">
                Đối soát với nhà cung cấp mô phỏng
              </Button>
            </DialogTrigger>
            <DialogSurface>
              <DialogBody>
                <DialogTitle>Đối soát giao dịch với nhà cung cấp</DialogTitle>
                <DialogContent>
                  <p>
                    Hệ thống sẽ truy vấn trạng thái thực tế từ mock bank ngoài
                    transaction tiền và áp dụng kết quả có chữ ký nếu ngân hàng
                    đã chốt.
                  </p>
                  <Field
                    label="Lý do đối soát"
                    required
                    validationMessage={reconcileError || undefined}
                    validationState={reconcileError ? "error" : undefined}
                  >
                    <Textarea
                      value={reason}
                      maxLength={500}
                      onChange={(_, data) => setReason(data.value)}
                      placeholder="Nhập lý do kiểm tra đối soát (1–500 ký tự)…"
                    />
                  </Field>
                </DialogContent>
                <DialogActions>
                  <DialogTrigger disableButtonEnhancement>
                    <Button appearance="secondary">Hủy</Button>
                  </DialogTrigger>
                  <Button
                    appearance="primary"
                    disabled={reconcile.isPending || !reason.trim()}
                    onClick={() => reconcile.mutate()}
                  >
                    {reconcile.isPending
                      ? "Đang đối soát…"
                      : "Xác nhận đối soát"}
                  </Button>
                </DialogActions>
              </DialogBody>
            </DialogSurface>
          </Dialog>
        </section>

        <section className="card" aria-label="Lịch sử callback từ nhà cung cấp">
          <h2>Callback Inbox ({d.callbacks.length})</h2>
          {d.callbacks.length === 0 ? (
            <p className="helper">
              Chưa nhận callback nào từ ngân hàng mô phỏng.
            </p>
          ) : (
            <ul className="command-list">
              {d.callbacks.map((c) => (
                <li key={c.id} className="command-row">
                  <div>
                    <strong>
                      {c.eventStatus} · {c.outcome}
                    </strong>
                    <p>{localTime(c.receivedAt)}</p>
                    <code>Event: {c.eventId}</code>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="console-mockbank-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">CONSOLE VẬN HÀNH</span>
          <h1>Đối soát ngân hàng mô phỏng</h1>
          <p>
            Theo dõi các lệnh nạp/rút PENDING, NEEDS_REVIEW (&gt;15 phút) và kết
            quả callback có chữ ký.
          </p>
        </div>
      </div>

      <section className="card" aria-label="Bộ lọc giao dịch ngân hàng">
        <form onSubmit={applyFilter} className="filter-bar">
          <Field label="Loại thao tác">
            <Select
              value={typeDraft}
              onChange={(_, d) => setTypeDraft(d.value)}
            >
              <option value="">Tất cả</option>
              <option value="MOCK_DEPOSIT">Nạp tiền (MOCK_DEPOSIT)</option>
              <option value="MOCK_WITHDRAWAL">
                Rút tiền (MOCK_WITHDRAWAL)
              </option>
            </Select>
          </Field>
          <Field label="Trạng thái">
            <Select
              value={statusDraft}
              onChange={(_, d) => setStatusDraft(d.value)}
            >
              <option value="">Tất cả</option>
              <option value="PENDING">PENDING</option>
              <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
              <option value="SUCCEEDED">SUCCEEDED</option>
              <option value="FAILED">FAILED</option>
            </Select>
          </Field>
          <Field label="Wallet UUID">
            <Input
              value={walletDraft}
              onChange={(_, d) => setWalletDraft(d.value)}
              placeholder="UUID ví cá nhân (tùy chọn)"
            />
          </Field>
          <Button type="submit" appearance="primary">
            Lọc
          </Button>
        </form>
      </section>

      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <FetchError error={list.error} retry={() => void list.refetch()} />
      ) : (
        <section
          className="card"
          aria-label="Danh sách lệnh ngân hàng mô phỏng"
        >
          {list.data.pages.flatMap((p) => p.items).length === 0 ? (
            <p>Không có giao dịch ngân hàng mô phỏng phù hợp bộ lọc.</p>
          ) : (
            <ul className="command-list">
              {list.data.pages
                .flatMap((p) => p.items)
                .map((op) => (
                  <li key={op.operationId} className="command-row">
                    <div>
                      <strong>
                        {mockBankTypeLabel(op.operationType)} ·{" "}
                        {formatMoney(op.amount)}
                      </strong>
                      <p>
                        {op.bankCode} · {localTime(op.acceptedAt)}
                      </p>
                      <Badge
                        appearance="tint"
                        color={statusAppearance(op.status)}
                      >
                        {mockBankStatusLabel(op.status)}
                      </Badge>{" "}
                      <code>{op.operationId}</code>
                    </div>
                    <Link to={`/console/mock-bank/${op.operationId}`}>
                      Kiểm tra &amp; đối soát
                    </Link>
                  </li>
                ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Button
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              Xem thêm
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
