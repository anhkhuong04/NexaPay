ALTER TABLE outbox_dispatches ADD COLUMN destination_key VARCHAR(32);
UPDATE outbox_dispatches SET destination_key='DEMO_MERCHANT' WHERE consumer='WEBHOOK';
ALTER TABLE outbox_dispatches ADD CONSTRAINT dispatch_destination CHECK((consumer='IN_APP' AND destination_key IS NULL) OR (consumer='WEBHOOK' AND destination_key='DEMO_MERCHANT'));
ALTER TABLE dispatch_attempts ADD COLUMN http_status INTEGER CHECK(http_status BETWEEN 100 AND 599);
GRANT UPDATE(http_status) ON dispatch_attempts TO nexapay_app;
CREATE FUNCTION preserve_attempt_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Attempt history is immutable' USING ERRCODE='23514';END IF;
 IF OLD.outcome<>'STARTED' OR NEW.outcome='STARTED' OR NEW.finished_at IS NULL OR ROW(OLD.dispatch_id,OLD.cycle,OLD.attempt,OLD.started_at) IS DISTINCT FROM ROW(NEW.dispatch_id,NEW.cycle,NEW.attempt,NEW.started_at) THEN RAISE EXCEPTION 'Only finalize an unobserved attempt once' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attempt_history BEFORE UPDATE OR DELETE ON dispatch_attempts FOR EACH ROW EXECUTE FUNCTION preserve_attempt_history();
CREATE TABLE demo_receiver_inbox (
 event_id UUID PRIMARY KEY,
 merchant_id UUID NOT NULL REFERENCES merchants(id),
 aggregate_id UUID NOT NULL,
 aggregate_version BIGINT NOT NULL CHECK(aggregate_version>0),
 body_hash CHAR(64) NOT NULL CHECK(body_hash~'^[0-9a-f]{64}$'),
 received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE demo_receiver_projection (
 merchant_id UUID NOT NULL REFERENCES merchants(id),
 aggregate_id UUID NOT NULL,
 aggregate_version BIGINT NOT NULL CHECK(aggregate_version>0),
 payload TEXT NOT NULL CHECK(octet_length(payload)<=8192),
 PRIMARY KEY(merchant_id,aggregate_id),
 CHECK(payload::jsonb->>'aggregateId'=aggregate_id::text AND (payload::jsonb->>'aggregateVersion')::bigint=aggregate_version)
);
CREATE TABLE demo_receiver_conflicts (
 id UUID PRIMARY KEY,
 event_id UUID NOT NULL REFERENCES demo_receiver_inbox(event_id),
 body_hash CHAR(64) NOT NULL,
 rejection_code VARCHAR(48) NOT NULL DEFAULT 'EVENT_BODY_CONFLICT',
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_receiver_inbox BEFORE UPDATE OR DELETE ON demo_receiver_inbox FOR EACH ROW EXECUTE FUNCTION immutable_journal();
CREATE TRIGGER immutable_receiver_conflict BEFORE UPDATE OR DELETE ON demo_receiver_conflicts FOR EACH ROW EXECUTE FUNCTION immutable_journal();
GRANT SELECT,INSERT ON demo_receiver_inbox,demo_receiver_projection,demo_receiver_conflicts TO nexapay_app;
GRANT UPDATE(aggregate_version,payload) ON demo_receiver_projection TO nexapay_app;
