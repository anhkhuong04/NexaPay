-- Preserve V11 receipts without fabricating sequence evidence.
ALTER TABLE mock_bank_callback_inbox
  ADD COLUMN provider_sequence BIGINT CHECK (provider_sequence > 0),
  ADD CONSTRAINT mock_bank_callback_sequence_required
    CHECK (provider_sequence IS NOT NULL) NOT VALID;

CREATE INDEX idx_mock_bank_callback_observed_sequence
  ON mock_bank_callback_inbox (operation_id, provider_sequence DESC)
  WHERE provider = 'MOCK_BANK'
    AND provider_sequence IS NOT NULL
    AND outcome IN ('PENDING_OBSERVED', 'APPLIED', 'LIMIT_EXCEEDED_NEEDS_REVIEW');

-- V11 operations inherit the accepted default. New operations snapshot their configured timeout.
ALTER TABLE mock_bank_operations
  ADD COLUMN pending_timeout_seconds INTEGER NOT NULL DEFAULT 900
    CHECK (pending_timeout_seconds BETWEEN 1 AND 86400);

CREATE FUNCTION mock_bank_overdue_pending(as_of TIMESTAMPTZ)
RETURNS TABLE(operation_id UUID, created_at TIMESTAMPTZ)
LANGUAGE sql STABLE AS $$
  SELECT o.id, o.created_at
  FROM mock_bank_operations o
  WHERE o.status = 'PENDING'
    AND o.created_at + make_interval(secs => o.pending_timeout_seconds) <= as_of;
$$;

ALTER FUNCTION reconciliation_findings() RENAME TO reconciliation_findings_v11;

CREATE FUNCTION reconciliation_findings(as_of TIMESTAMPTZ)
RETURNS TABLE(check_name TEXT, resource_id TEXT)
LANGUAGE sql STABLE AS $$
  SELECT check_name, resource_id FROM reconciliation_findings_v11()
  UNION ALL
  SELECT 'mock_bank_overdue_pending', operation_id::text
  FROM mock_bank_overdue_pending(as_of);
$$;

CREATE FUNCTION reconciliation_findings()
RETURNS TABLE(check_name TEXT, resource_id TEXT)
LANGUAGE sql STABLE AS $$
  SELECT check_name, resource_id FROM reconciliation_findings(CURRENT_TIMESTAMP);
$$;
