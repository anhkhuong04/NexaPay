-- P1c Mock Banking: clearing & hold ledger accounts, async mock bank operations,
-- leased provider outbox, signed callback inbox, customer total balance guards,
-- and extended DB reconciliation checks.

ALTER TABLE ledger_accounts DROP CONSTRAINT ledger_account_types;
ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_account_types
  CHECK (account_type IN ('PERSONAL','MERCHANT','DEMO_ISSUANCE','MOCK_CLEARING','WITHDRAWAL_HOLD'));

ALTER TABLE ledger_accounts DROP CONSTRAINT customer_balance_limit;
ALTER TABLE ledger_accounts ADD CONSTRAINT customer_balance_limit CHECK (
  account_type NOT IN ('PERSONAL','MERCHANT','WITHDRAWAL_HOLD')
  OR (account_type IN ('PERSONAL','MERCHANT') AND posted_balance BETWEEN 0 AND 1000000000000)
  OR (account_type = 'WITHDRAWAL_HOLD' AND posted_balance >= 0)
);

CREATE UNIQUE INDEX uq_ledger_mock_clearing
  ON ledger_accounts ((1)) WHERE account_type = 'MOCK_CLEARING';

ALTER TABLE demo_environment
  ADD COLUMN clearing_account_id UUID REFERENCES ledger_accounts(id);

DO $$
DECLARE cid UUID;
BEGIN
  SELECT id INTO cid FROM ledger_accounts WHERE account_type = 'MOCK_CLEARING';
  IF cid IS NULL THEN
    cid := gen_random_uuid();
    INSERT INTO ledger_accounts(id, account_type, currency, posted_balance, status)
    VALUES (cid, 'MOCK_CLEARING', 'VND', 0, 'ACTIVE');
  END IF;
  UPDATE demo_environment SET clearing_account_id = cid;
END $$;

ALTER TABLE demo_environment
  ALTER COLUMN clearing_account_id SET NOT NULL;

CREATE TABLE mock_bank_operations (
  id UUID PRIMARY KEY,
  command_key UUID NOT NULL,
  actor_id UUID NOT NULL REFERENCES users(id),
  wallet_id UUID NOT NULL REFERENCES wallets(id),
  account_id UUID NOT NULL REFERENCES ledger_accounts(id),
  operation_type VARCHAR(24) NOT NULL CHECK (operation_type IN ('MOCK_DEPOSIT','MOCK_WITHDRAWAL')),
  bank_code VARCHAR(32) NOT NULL CHECK (bank_code IN ('DEMO_BANK_A','DEMO_BANK_B','DEMO_BANK_C')),
  account_label VARCHAR(80) NOT NULL CHECK (length(btrim(account_label)) BETWEEN 1 AND 80),
  amount BIGINT NOT NULL CHECK (amount BETWEEN 1 AND 100000000),
  currency VARCHAR(3) NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  acceptance_status INTEGER NOT NULL CHECK (acceptance_status IN (202, 422)),
  acceptance_payload TEXT NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('PENDING','NEEDS_REVIEW','SUCCEEDED','FAILED')),
  hold_account_id UUID REFERENCES ledger_accounts(id),
  hold_tx_id UUID REFERENCES ledger_transactions(id),
  ledger_transaction_id UUID REFERENCES ledger_transactions(id),
  provider_ref VARCHAR(80),
  simulation_scenario VARCHAR(32) NOT NULL DEFAULT 'SUCCEED'
    CHECK (simulation_scenario IN ('SUCCEED','FAIL_AFTER_ACCEPT','TIMEOUT','DUPLICATE_CALLBACK')),
  failure_code VARCHAR(48),
  failure_message VARCHAR(240),
  correlation_id VARCHAR(80),
  created_xid XID8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TIMESTAMPTZ,
  UNIQUE (actor_id, operation_type, command_key),
  UNIQUE (hold_account_id),
  CHECK (
    (acceptance_status = 422 AND status = 'FAILED' AND hold_account_id IS NULL AND hold_tx_id IS NULL AND ledger_transaction_id IS NULL AND failure_code IS NOT NULL AND decided_at IS NOT NULL)
    OR (acceptance_status = 202 AND (
      (operation_type = 'MOCK_DEPOSIT' AND hold_account_id IS NULL AND hold_tx_id IS NULL)
      OR (operation_type = 'MOCK_WITHDRAWAL' AND hold_account_id IS NOT NULL AND hold_tx_id IS NOT NULL)
    ))
  ),
  CHECK (
    (status IN ('PENDING','NEEDS_REVIEW') AND ledger_transaction_id IS NULL AND decided_at IS NULL)
    OR (status = 'SUCCEEDED' AND ledger_transaction_id IS NOT NULL AND decided_at IS NOT NULL)
    OR (status = 'FAILED' AND decided_at IS NOT NULL AND failure_code IS NOT NULL)
  ),
  CHECK (operation_type <> 'MOCK_DEPOSIT' OR status <> 'FAILED' OR ledger_transaction_id IS NULL),
  CHECK (operation_type <> 'MOCK_WITHDRAWAL' OR acceptance_status = 422 OR status IN ('PENDING','NEEDS_REVIEW') OR ledger_transaction_id IS NOT NULL)
);

CREATE INDEX idx_mock_bank_actor_created
  ON mock_bank_operations (actor_id, created_at DESC, id DESC);
CREATE INDEX idx_mock_bank_status_created
  ON mock_bank_operations (status, created_at ASC, id ASC);
CREATE INDEX idx_mock_bank_account_open_hold
  ON mock_bank_operations (account_id) WHERE operation_type = 'MOCK_WITHDRAWAL' AND status IN ('PENDING','NEEDS_REVIEW');

CREATE FUNCTION protect_mock_bank_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Mock bank operations cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF OLD.id <> NEW.id
     OR OLD.command_key <> NEW.command_key
     OR OLD.actor_id <> NEW.actor_id
     OR OLD.wallet_id <> NEW.wallet_id
     OR OLD.account_id <> NEW.account_id
     OR OLD.operation_type <> NEW.operation_type
     OR OLD.bank_code <> NEW.bank_code
     OR OLD.account_label <> NEW.account_label
     OR OLD.amount <> NEW.amount
     OR OLD.currency <> NEW.currency
     OR OLD.request_hash <> NEW.request_hash
     OR OLD.acceptance_status <> NEW.acceptance_status
     OR OLD.acceptance_payload <> NEW.acceptance_payload
     OR OLD.hold_account_id IS DISTINCT FROM NEW.hold_account_id
     OR OLD.hold_tx_id IS DISTINCT FROM NEW.hold_tx_id
     OR OLD.simulation_scenario <> NEW.simulation_scenario
     OR OLD.created_xid <> NEW.created_xid
     OR OLD.created_at <> NEW.created_at THEN
    RAISE EXCEPTION 'Immutable mock bank acceptance attributes cannot change' USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('SUCCEEDED','FAILED') THEN
    RAISE EXCEPTION 'Terminal mock bank operation cannot transition' USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'NEEDS_REVIEW' AND NEW.status = 'PENDING' THEN
    RAISE EXCEPTION 'NEEDS_REVIEW cannot revert to PENDING' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_protect_mock_bank_operation
  BEFORE UPDATE OR DELETE ON mock_bank_operations
  FOR EACH ROW EXECUTE FUNCTION protect_mock_bank_operation();

CREATE FUNCTION enforce_customer_total_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  personal_id UUID;
  personal_bal NUMERIC;
  open_holds NUMERIC;
BEGIN
  IF NEW.account_type = 'PERSONAL' THEN
    personal_id := NEW.id;
  ELSIF NEW.account_type = 'WITHDRAWAL_HOLD' THEN
    SELECT o.account_id INTO personal_id
    FROM public.mock_bank_operations o
    WHERE o.hold_account_id = NEW.id;
    IF personal_id IS NULL THEN
      RETURN NEW;
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  SELECT a.posted_balance::numeric INTO personal_bal
  FROM public.ledger_accounts a
  WHERE a.id = personal_id;

  SELECT COALESCE(SUM(h.posted_balance::numeric), 0) INTO open_holds
  FROM public.mock_bank_operations o
  JOIN public.ledger_accounts h ON h.id = o.hold_account_id
  WHERE o.account_id = personal_id
    AND o.operation_type = 'MOCK_WITHDRAWAL'
    AND o.status IN ('PENDING','NEEDS_REVIEW');

  IF personal_bal + open_holds < 0 OR personal_bal + open_holds > 1000000000000 THEN
    RAISE EXCEPTION 'Customer available + held balance exceeds limit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE CONSTRAINT TRIGGER trg_customer_total_limit
  AFTER UPDATE OF posted_balance ON ledger_accounts
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION enforce_customer_total_limit();

CREATE FUNCTION check_mock_bank_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  op public.mock_bank_operations%ROWTYPE;
  clearing UUID;
BEGIN
  SELECT clearing_account_id INTO clearing FROM public.demo_environment;

  IF TG_TABLE_NAME = 'ledger_transactions' THEN
    IF NEW.operation_type = 'MOCK_DEPOSIT_CREDIT' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.mock_bank_operations o
        WHERE o.id = NEW.operation_id AND o.operation_type = 'MOCK_DEPOSIT'
          AND o.status = 'SUCCEEDED' AND o.ledger_transaction_id = NEW.id
      ) THEN
        RAISE EXCEPTION 'Orphan or mismatched MOCK_DEPOSIT_CREDIT journal' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.operation_type = 'WITHDRAWAL_HOLD' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.mock_bank_operations o
        WHERE o.id = NEW.operation_id AND o.operation_type = 'MOCK_WITHDRAWAL'
          AND o.acceptance_status = 202 AND o.hold_tx_id = NEW.id
      ) THEN
        RAISE EXCEPTION 'Orphan or mismatched WITHDRAWAL_HOLD journal' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.operation_type = 'WITHDRAWAL_SETTLE' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.mock_bank_operations o
        WHERE o.id = NEW.operation_id AND o.operation_type = 'MOCK_WITHDRAWAL'
          AND o.status = 'SUCCEEDED' AND o.ledger_transaction_id = NEW.id
      ) THEN
        RAISE EXCEPTION 'Orphan or mismatched WITHDRAWAL_SETTLE journal' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.operation_type = 'WITHDRAWAL_RELEASE' THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.mock_bank_operations o
        WHERE o.id = NEW.operation_id AND o.operation_type = 'MOCK_WITHDRAWAL'
          AND o.acceptance_status = 202 AND o.status = 'FAILED' AND o.ledger_transaction_id = NEW.id
      ) THEN
        RAISE EXCEPTION 'Orphan or mismatched WITHDRAWAL_RELEASE journal' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  op := NEW;
  IF op.operation_type = 'MOCK_WITHDRAWAL' AND op.acceptance_status = 202 THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.ledger_accounts h WHERE h.id = op.hold_account_id AND h.account_type = 'WITHDRAWAL_HOLD'
    ) OR NOT EXISTS (
      SELECT 1 FROM public.ledger_transactions l
      WHERE l.id = op.hold_tx_id AND l.operation_type = 'WITHDRAWAL_HOLD' AND l.operation_id = op.id AND l.currency = 'VND'
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = op.account_id AND e.amount = -op.amount)
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = op.hold_account_id AND e.amount = op.amount)
    ) THEN
      RAISE EXCEPTION 'Accepted withdrawal requires matching WITHDRAWAL_HOLD journal' USING ERRCODE = '23514';
    END IF;
    IF op.status = 'SUCCEEDED' AND NOT EXISTS (
      SELECT 1 FROM public.ledger_transactions l
      WHERE l.id = op.ledger_transaction_id AND l.operation_type = 'WITHDRAWAL_SETTLE' AND l.operation_id = op.id AND l.currency = 'VND'
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = op.hold_account_id AND e.amount = -op.amount)
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = clearing AND e.amount = op.amount)
    ) THEN
      RAISE EXCEPTION 'Settled withdrawal requires matching WITHDRAWAL_SETTLE journal' USING ERRCODE = '23514';
    END IF;
    IF op.status = 'FAILED' AND NOT EXISTS (
      SELECT 1 FROM public.ledger_transactions l
      WHERE l.id = op.ledger_transaction_id AND l.operation_type = 'WITHDRAWAL_RELEASE' AND l.operation_id = op.id AND l.currency = 'VND'
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = op.hold_account_id AND e.amount = -op.amount)
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = op.account_id AND e.amount = op.amount)
    ) THEN
      RAISE EXCEPTION 'Failed accepted withdrawal requires matching WITHDRAWAL_RELEASE journal' USING ERRCODE = '23514';
    END IF;
  ELSIF op.operation_type = 'MOCK_DEPOSIT' AND op.status = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.ledger_transactions l
      WHERE l.id = op.ledger_transaction_id AND l.operation_type = 'MOCK_DEPOSIT_CREDIT' AND l.operation_id = op.id AND l.currency = 'VND'
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = clearing AND e.amount = -op.amount)
        AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.transaction_id = l.id AND e.account_id = op.account_id AND e.amount = op.amount)
    ) THEN
      RAISE EXCEPTION 'Succeeded deposit requires matching MOCK_DEPOSIT_CREDIT journal' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE CONSTRAINT TRIGGER trg_mock_bank_op_consistency
  AFTER INSERT OR UPDATE ON mock_bank_operations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_mock_bank_consistency();

CREATE CONSTRAINT TRIGGER trg_mock_bank_journal_consistency
  AFTER INSERT ON ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_mock_bank_consistency();

CREATE TABLE mock_bank_outbox (
  id UUID PRIMARY KEY,
  operation_id UUID NOT NULL UNIQUE REFERENCES mock_bank_operations(id),
  status VARCHAR(16) NOT NULL DEFAULT 'READY' CHECK (status IN ('READY','LEASED','RETRY','COMPLETED','FAILED')),
  cycle INTEGER NOT NULL DEFAULT 1 CHECK (cycle > 0),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  next_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  error_code VARCHAR(48),
  created_xid XID8 NOT NULL DEFAULT pg_current_xact_id(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((status = 'LEASED') = (lease_token IS NOT NULL AND lease_until IS NOT NULL))
);

CREATE INDEX idx_mock_bank_outbox_due
  ON mock_bank_outbox (status, next_at, id) WHERE status IN ('READY','RETRY','LEASED');

CREATE TABLE mock_bank_outbox_attempts (
  dispatch_id UUID NOT NULL REFERENCES mock_bank_outbox(id),
  cycle INTEGER NOT NULL CHECK (cycle > 0),
  attempt INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND 8),
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  outcome VARCHAR(16) NOT NULL DEFAULT 'STARTED' CHECK (outcome IN ('STARTED','SUCCEEDED','FAILED','UNOBSERVED')),
  http_status INTEGER CHECK (http_status BETWEEN 100 AND 599),
  error_code VARCHAR(48),
  PRIMARY KEY (dispatch_id, cycle, attempt)
);

CREATE FUNCTION check_mock_bank_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected_count INTEGER; actual_count INTEGER;
BEGIN
  expected_count := CASE WHEN NEW.acceptance_status = 202 THEN 1 ELSE 0 END;
  SELECT count(*) INTO actual_count
  FROM public.mock_bank_outbox o
  WHERE o.operation_id = NEW.id AND o.created_xid = NEW.created_xid;
  IF actual_count <> expected_count THEN
    RAISE EXCEPTION 'Mock bank operation/outbox atomicity violation' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE CONSTRAINT TRIGGER trg_mock_bank_outbox_atomicity
  AFTER INSERT ON mock_bank_operations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_mock_bank_outbox();

CREATE TABLE mock_bank_callback_inbox (
  id UUID PRIMARY KEY,
  provider VARCHAR(40) NOT NULL DEFAULT 'MOCK_BANK',
  event_id UUID NOT NULL,
  operation_id UUID NOT NULL,
  event_status VARCHAR(24) NOT NULL,
  amount BIGINT NOT NULL,
  currency VARCHAR(8) NOT NULL,
  body_hash CHAR(64) NOT NULL CHECK (body_hash ~ '^[0-9a-f]{64}$'),
  outcome VARCHAR(40) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (provider, event_id)
);
CREATE INDEX idx_mock_bank_inbox_op ON mock_bank_callback_inbox (operation_id, received_at DESC);
CREATE TRIGGER immutable_mock_bank_callback_inbox
  BEFORE UPDATE OR DELETE ON mock_bank_callback_inbox
  FOR EACH ROW EXECUTE FUNCTION immutable_journal();

CREATE TABLE mock_bank_callback_conflicts (
  id UUID PRIMARY KEY,
  provider VARCHAR(40) NOT NULL DEFAULT 'MOCK_BANK',
  event_id UUID NOT NULL,
  operation_id UUID NOT NULL,
  body_hash CHAR(64) NOT NULL CHECK (body_hash ~ '^[0-9a-f]{64}$'),
  received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_mock_bank_conflicts_event ON mock_bank_callback_conflicts (provider, event_id, received_at DESC);
CREATE TRIGGER immutable_mock_bank_callback_conflicts
  BEFORE UPDATE OR DELETE ON mock_bank_callback_conflicts
  FOR EACH ROW EXECUTE FUNCTION immutable_journal();

CREATE TABLE mock_provider_orders (
  provider_order_id UUID PRIMARY KEY,
  operation_id UUID NOT NULL UNIQUE REFERENCES mock_bank_operations(id),
  operation_type VARCHAR(24) NOT NULL CHECK (operation_type IN ('MOCK_DEPOSIT','MOCK_WITHDRAWAL')),
  bank_code VARCHAR(32) NOT NULL,
  amount BIGINT NOT NULL CHECK (amount BETWEEN 1 AND 100000000),
  currency VARCHAR(3) NOT NULL CHECK (currency = 'VND'),
  simulation_scenario VARCHAR(32) NOT NULL,
  provider_ref VARCHAR(80) NOT NULL,
  provider_status VARCHAR(24) NOT NULL CHECK (provider_status IN ('PENDING','SUCCEEDED','FAILED')),
  failure_code VARCHAR(48),
  failure_message VARCHAR(240),
  event_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TIMESTAMPTZ
);

ALTER TABLE outbox_events DROP CONSTRAINT outbox_events_type_check;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_type_check
  CHECK (type IN (
    'funding.succeeded','transfer.succeeded','payment.succeeded','refund.succeeded',
    'deposit.succeeded','deposit.failed','withdrawal.succeeded','withdrawal.failed','mockbank.needs_review'
  ));

ALTER TABLE outbox_events DROP CONSTRAINT outbox_events_aggregate_type_check;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN ('FUNDING','TRANSFER','PAYMENT','MOCK_BANK'));

GRANT SELECT, INSERT ON mock_bank_operations, mock_bank_outbox, mock_bank_outbox_attempts,
  mock_bank_callback_inbox, mock_bank_callback_conflicts, mock_provider_orders TO nexapay_app;
GRANT UPDATE (status, ledger_transaction_id, provider_ref, failure_code, failure_message, updated_at, decided_at)
  ON mock_bank_operations TO nexapay_app;
GRANT UPDATE (status, cycle, attempts, next_at, lease_token, lease_until, error_code, updated_at)
  ON mock_bank_outbox TO nexapay_app;
GRANT UPDATE (finished_at, outcome, error_code, http_status)
  ON mock_bank_outbox_attempts TO nexapay_app;
GRANT UPDATE (provider_status, failure_code, failure_message, decided_at)
  ON mock_provider_orders TO nexapay_app;

ALTER FUNCTION reconciliation_findings() RENAME TO reconciliation_findings_v6;

CREATE FUNCTION reconciliation_findings() RETURNS TABLE(check_name TEXT, resource_id TEXT)
LANGUAGE sql STABLE AS $$
  SELECT check_name, resource_id FROM reconciliation_findings_v6()
  UNION ALL
  SELECT 'clearing_count', 'MOCK_CLEARING'
  WHERE (SELECT count(*) FROM ledger_accounts WHERE account_type = 'MOCK_CLEARING') <> 1
  UNION ALL
  SELECT 'system_balance', 'LEDGER_ZERO_SUM'
  WHERE (SELECT COALESCE(SUM(posted_balance::numeric), 0) FROM ledger_accounts) <> 0
  UNION ALL
  SELECT 'customer_total_limit', a.id::text
  FROM ledger_accounts a
  LEFT JOIN (
    SELECT o.account_id, COALESCE(SUM(h.posted_balance::numeric), 0) AS held
    FROM mock_bank_operations o
    JOIN ledger_accounts h ON h.id = o.hold_account_id
    WHERE o.operation_type = 'MOCK_WITHDRAWAL' AND o.status IN ('PENDING','NEEDS_REVIEW')
    GROUP BY o.account_id
  ) ho ON ho.account_id = a.id
  WHERE a.account_type = 'PERSONAL'
    AND (a.posted_balance::numeric + COALESCE(ho.held, 0)) NOT BETWEEN 0 AND 1000000000000
  UNION ALL
  SELECT 'hold_balance', o.id::text
  FROM mock_bank_operations o
  LEFT JOIN ledger_accounts h ON h.id = o.hold_account_id
  WHERE o.operation_type = 'MOCK_WITHDRAWAL' AND o.acceptance_status = 202
    AND (
      h.id IS NULL
      OR h.account_type <> 'WITHDRAWAL_HOLD'
      OR (o.status IN ('PENDING','NEEDS_REVIEW') AND h.posted_balance <> o.amount)
      OR (o.status IN ('SUCCEEDED','FAILED') AND h.posted_balance <> 0)
    )
  UNION ALL
  SELECT 'mock_op_link', o.id::text
  FROM mock_bank_operations o
  CROSS JOIN demo_environment e
  WHERE (
    o.operation_type = 'MOCK_DEPOSIT' AND o.status = 'SUCCEEDED' AND NOT EXISTS (
      SELECT 1 FROM ledger_transactions l
      WHERE l.id = o.ledger_transaction_id AND l.operation_type = 'MOCK_DEPOSIT_CREDIT' AND l.operation_id = o.id
        AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = e.clearing_account_id AND x.amount = -o.amount)
        AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = o.account_id AND x.amount = o.amount)
    )
  ) OR (
    o.operation_type = 'MOCK_WITHDRAWAL' AND o.acceptance_status = 202 AND (
      NOT EXISTS (
        SELECT 1 FROM ledger_transactions l
        WHERE l.id = o.hold_tx_id AND l.operation_type = 'WITHDRAWAL_HOLD' AND l.operation_id = o.id
          AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = o.account_id AND x.amount = -o.amount)
          AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = o.hold_account_id AND x.amount = o.amount)
      )
      OR (o.status = 'SUCCEEDED' AND NOT EXISTS (
        SELECT 1 FROM ledger_transactions l
        WHERE l.id = o.ledger_transaction_id AND l.operation_type = 'WITHDRAWAL_SETTLE' AND l.operation_id = o.id
          AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = o.hold_account_id AND x.amount = -o.amount)
          AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = e.clearing_account_id AND x.amount = o.amount)
      ))
      OR (o.status = 'FAILED' AND NOT EXISTS (
        SELECT 1 FROM ledger_transactions l
        WHERE l.id = o.ledger_transaction_id AND l.operation_type = 'WITHDRAWAL_RELEASE' AND l.operation_id = o.id
          AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = o.hold_account_id AND x.amount = -o.amount)
          AND EXISTS (SELECT 1 FROM ledger_entries x WHERE x.transaction_id = l.id AND x.account_id = o.account_id AND x.amount = o.amount)
      ))
    )
  )
  UNION ALL
  SELECT 'orphan_mock_posting', l.id::text
  FROM ledger_transactions l
  WHERE (l.operation_type = 'MOCK_DEPOSIT_CREDIT' AND NOT EXISTS (
      SELECT 1 FROM mock_bank_operations o WHERE o.id = l.operation_id AND o.operation_type = 'MOCK_DEPOSIT' AND o.status = 'SUCCEEDED' AND o.ledger_transaction_id = l.id
    ))
    OR (l.operation_type = 'WITHDRAWAL_HOLD' AND NOT EXISTS (
      SELECT 1 FROM mock_bank_operations o WHERE o.id = l.operation_id AND o.operation_type = 'MOCK_WITHDRAWAL' AND o.acceptance_status = 202 AND o.hold_tx_id = l.id
    ))
    OR (l.operation_type = 'WITHDRAWAL_SETTLE' AND NOT EXISTS (
      SELECT 1 FROM mock_bank_operations o WHERE o.id = l.operation_id AND o.operation_type = 'MOCK_WITHDRAWAL' AND o.status = 'SUCCEEDED' AND o.ledger_transaction_id = l.id
    ))
    OR (l.operation_type = 'WITHDRAWAL_RELEASE' AND NOT EXISTS (
      SELECT 1 FROM mock_bank_operations o WHERE o.id = l.operation_id AND o.operation_type = 'MOCK_WITHDRAWAL' AND o.acceptance_status = 202 AND o.status = 'FAILED' AND o.ledger_transaction_id = l.id
    ))
  UNION ALL
  SELECT 'mock_outbox', o.id::text
  FROM mock_bank_operations o
  WHERE o.acceptance_status = 202 AND NOT EXISTS (SELECT 1 FROM mock_bank_outbox b WHERE b.operation_id = o.id);
$$;
