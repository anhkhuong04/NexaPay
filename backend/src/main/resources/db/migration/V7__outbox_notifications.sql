CREATE TABLE outbox_events (
 id UUID PRIMARY KEY,
 type VARCHAR(48) NOT NULL CHECK(type IN ('funding.succeeded','transfer.succeeded','payment.succeeded','refund.succeeded')),
 aggregate_type VARCHAR(24) NOT NULL CHECK(aggregate_type IN ('FUNDING','TRANSFER','PAYMENT')),
 aggregate_id UUID NOT NULL,
 aggregate_version BIGINT NOT NULL CHECK(aggregate_version>0),
 occurred_at TIMESTAMPTZ NOT NULL,
 schema_version INTEGER NOT NULL CHECK(schema_version=1),
 merchant_id UUID REFERENCES merchants(id),
 payload TEXT NOT NULL CHECK(length(payload)<=8192),
 created_xid XID8 NOT NULL DEFAULT pg_current_xact_id(),
 UNIQUE(aggregate_type,aggregate_id,aggregate_version),
 CHECK(payload::jsonb->>'id'=id::text AND payload::jsonb->>'type'=type)
);
CREATE UNIQUE INDEX outbox_business_fact ON outbox_events(type,((payload::jsonb->'data'->>'operationId')));
CREATE TRIGGER immutable_outbox BEFORE UPDATE OR DELETE ON outbox_events FOR EACH ROW EXECUTE FUNCTION immutable_journal();
CREATE TABLE event_recipients (
 event_id UUID NOT NULL REFERENCES outbox_events(id),
 user_id UUID NOT NULL REFERENCES users(id),
 workspace VARCHAR(16) NOT NULL CHECK(workspace IN ('PERSONAL','BUSINESS')),
 scope_id UUID NOT NULL,
 PRIMARY KEY(event_id,user_id,workspace,scope_id),
 CHECK(workspace<>'PERSONAL' OR scope_id=user_id)
);
CREATE TRIGGER immutable_event_recipient BEFORE UPDATE OR DELETE ON event_recipients FOR EACH ROW EXECUTE FUNCTION immutable_journal();
CREATE TABLE outbox_dispatches (
 id UUID PRIMARY KEY,
 event_id UUID NOT NULL REFERENCES outbox_events(id),
 consumer VARCHAR(16) NOT NULL CHECK(consumer IN ('IN_APP','WEBHOOK')),
 status VARCHAR(16) NOT NULL DEFAULT 'READY' CHECK(status IN ('READY','LEASED','RETRY','COMPLETED','FAILED')),
 cycle INTEGER NOT NULL DEFAULT 1 CHECK(cycle>0),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 8),
 next_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 lease_token UUID,
 lease_until TIMESTAMPTZ,
 error_code VARCHAR(48),
 UNIQUE(event_id,consumer),
 CHECK((status='LEASED')=(lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX outbox_due ON outbox_dispatches(consumer,next_at) WHERE status IN ('READY','RETRY','LEASED');
CREATE TABLE dispatch_attempts (
 dispatch_id UUID NOT NULL REFERENCES outbox_dispatches(id),
 cycle INTEGER NOT NULL,
 attempt INTEGER NOT NULL CHECK(attempt BETWEEN 1 AND 8),
 started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 finished_at TIMESTAMPTZ,
 outcome VARCHAR(16) NOT NULL DEFAULT 'STARTED' CHECK(outcome IN ('STARTED','SUCCEEDED','FAILED','UNOBSERVED')),
 error_code VARCHAR(48),
 PRIMARY KEY(dispatch_id,cycle,attempt)
);
CREATE TABLE notifications (
 id UUID PRIMARY KEY,
 recipient_id UUID NOT NULL REFERENCES users(id),
 event_id UUID NOT NULL REFERENCES outbox_events(id),
 occurred_at TIMESTAMPTZ NOT NULL,
 read_at TIMESTAMPTZ,
 UNIQUE(recipient_id,event_id)
);
CREATE INDEX notifications_recipient ON notifications(recipient_id,occurred_at DESC,id DESC);
GRANT SELECT,INSERT ON outbox_events,event_recipients TO nexapay_app;
GRANT SELECT,INSERT ON outbox_dispatches,dispatch_attempts,notifications TO nexapay_app;
GRANT UPDATE(status,cycle,attempts,next_at,lease_token,lease_until,error_code) ON outbox_dispatches TO nexapay_app;
GRANT UPDATE(finished_at,outcome,error_code) ON dispatch_attempts TO nexapay_app;
GRANT UPDATE(read_at) ON notifications TO nexapay_app;

-- New business writes must publish in their own transaction; old rows are untouched.
CREATE FUNCTION check_business_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_type TEXT; expected_count INTEGER; actual_count INTEGER;
BEGIN
 event_type:=CASE TG_TABLE_NAME WHEN 'demo_fundings' THEN 'funding.succeeded' WHEN 'transfers' THEN 'transfer.succeeded' WHEN 'payments' THEN 'payment.succeeded' ELSE 'refund.succeeded' END;
 expected_count:=CASE WHEN TG_TABLE_NAME='payments' OR to_jsonb(NEW)->>'status'='SUCCEEDED' THEN 1 ELSE 0 END;
 SELECT count(*) INTO actual_count FROM outbox_events WHERE type=event_type AND payload::jsonb->'data'->>'operationId'=NEW.id::text AND created_xid=pg_current_xact_id();
 IF actual_count<>expected_count THEN RAISE EXCEPTION 'Business/outbox atomicity violation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER funding_outbox AFTER INSERT ON demo_fundings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_business_outbox();
CREATE CONSTRAINT TRIGGER transfer_outbox AFTER INSERT ON transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_business_outbox();
CREATE CONSTRAINT TRIGGER payment_outbox AFTER INSERT ON payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_business_outbox();
CREATE CONSTRAINT TRIGGER refund_outbox AFTER INSERT ON refunds DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_business_outbox();
