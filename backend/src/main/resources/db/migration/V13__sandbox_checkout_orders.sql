ALTER TABLE payment_requests
  ADD CONSTRAINT uq_payment_requests_merchant_request UNIQUE (merchant_id, id);

CREATE TABLE sandbox_checkout_orders (
  merchant_id UUID NOT NULL,
  external_order_id UUID NOT NULL,
  request_id UUID NOT NULL UNIQUE,
  PRIMARY KEY (merchant_id, external_order_id),
  FOREIGN KEY (merchant_id, request_id) REFERENCES payment_requests (merchant_id, id)
);

GRANT SELECT, INSERT ON sandbox_checkout_orders TO nexapay_app;

-- Cache query plans in PL/pgSQL across row-wise reconciliation_findings() scans.
CREATE OR REPLACE FUNCTION payment_integrity(target UUID) RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM payments p
 JOIN payment_requests r ON r.id=p.request_id
 JOIN payment_attempts a ON a.id=p.attempt_id
 JOIN money_commands c ON c.id=a.command_id
 JOIN wallets src ON src.id=a.source_wallet_id
 JOIN wallets dst ON dst.id=a.destination_wallet_id
 JOIN ledger_accounts sa ON sa.id=p.source_account_id
 JOIN ledger_accounts da ON da.id=p.destination_account_id
 JOIN ledger_transactions l ON l.id=p.ledger_transaction_id
 WHERE p.id=target AND r.status='PAID' AND p.merchant_id=r.merchant_id
 AND a.request_id=r.id AND a.status='SUCCEEDED' AND a.error_code IS NULL
 AND p.amount=r.amount AND a.amount=r.amount AND p.created_at=a.created_at
 AND r.state_changed_at=p.created_at AND p.created_at<r.expires_at
 AND src.user_id=a.actor_id AND src.ledger_account_id=p.source_account_id AND sa.account_type='PERSONAL'
 AND dst.merchant_id=r.merchant_id AND dst.ledger_account_id=p.destination_account_id AND da.account_type='MERCHANT'
 AND NOT EXISTS(SELECT 1 FROM merchant_memberships mm WHERE mm.merchant_id=r.merchant_id AND mm.user_id=a.actor_id)
 AND c.actor_id=a.actor_id AND c.operation_type='PAYMENT' AND c.resource_id=a.id AND c.status='SUCCEEDED'
 AND c.created_xid=a.created_xid AND a.created_xid=p.created_xid
 AND l.operation_type='PAYMENT' AND l.operation_id=p.id AND l.currency='VND'
 AND (SELECT count(*) FROM ledger_entries e WHERE e.transaction_id=l.id)=2
 AND EXISTS(SELECT 1 FROM ledger_entries e WHERE e.transaction_id=l.id AND e.account_id=p.source_account_id AND e.amount=-p.amount)
 AND EXISTS(SELECT 1 FROM ledger_entries e WHERE e.transaction_id=l.id AND e.account_id=p.destination_account_id AND e.amount=p.amount));
END $$;

CREATE OR REPLACE FUNCTION payment_attempt_integrity(target UUID) RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM payment_attempts a JOIN money_commands c ON c.id=a.command_id
 JOIN payment_requests r ON r.id=a.request_id JOIN wallets src ON src.id=a.source_wallet_id JOIN wallets dst ON dst.id=a.destination_wallet_id
 WHERE a.id=target AND c.operation_type='PAYMENT' AND c.resource_id=a.id AND c.actor_id=a.actor_id AND c.status=a.status
 AND c.created_xid=a.created_xid AND src.user_id=a.actor_id AND dst.merchant_id=r.merchant_id
 AND ((a.status='FAILED' AND a.error_code IS NOT NULL AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.attempt_id=a.id))
   OR (a.status='SUCCEEDED' AND EXISTS(SELECT 1 FROM payments p WHERE p.attempt_id=a.id AND payment_integrity(p.id)))));
END $$;

CREATE OR REPLACE FUNCTION refund_integrity(target UUID) RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM refunds f JOIN payments p ON p.id=f.payment_id
 JOIN payment_attempts a ON a.id=p.attempt_id JOIN money_commands c ON c.id=f.command_id
 JOIN merchant_memberships mm ON mm.merchant_id=f.merchant_id AND mm.user_id=f.actor_id AND mm.role='OWNER'
 WHERE f.id=target AND f.merchant_id=p.merchant_id AND f.payer_id=a.actor_id
 AND f.source_account_id=p.destination_account_id AND f.destination_account_id=p.source_account_id
 AND f.source_wallet_id=a.destination_wallet_id AND f.destination_wallet_id=a.source_wallet_id
 AND c.actor_id=f.actor_id AND c.operation_type='REFUND' AND c.resource_id=f.id AND c.status=f.status AND c.created_xid=f.created_xid
 AND ((f.status='FAILED' AND f.ledger_transaction_id IS NULL AND NOT EXISTS(SELECT 1 FROM ledger_transactions l WHERE l.operation_type='REFUND' AND l.operation_id=f.id))
 OR (f.status='SUCCEEDED' AND
  (SELECT coalesce(sum(other.amount::numeric),0) FROM refunds other WHERE other.payment_id=p.id AND other.status='SUCCEEDED')<=p.amount
  AND EXISTS(SELECT 1 FROM ledger_transactions l WHERE l.id=f.ledger_transaction_id AND l.operation_type='REFUND' AND l.operation_id=f.id AND l.currency='VND' AND l.created_xid=f.created_xid
   AND (SELECT count(*) FROM ledger_entries e WHERE e.transaction_id=l.id)=2
   AND EXISTS(SELECT 1 FROM ledger_entries e WHERE e.transaction_id=l.id AND e.account_id=f.source_account_id AND e.amount=-f.amount)
   AND EXISTS(SELECT 1 FROM ledger_entries e WHERE e.transaction_id=l.id AND e.account_id=f.destination_account_id AND e.amount=f.amount)))));
END $$;
