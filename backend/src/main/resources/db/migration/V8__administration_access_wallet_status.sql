ALTER TABLE audit_events ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE audit_events ADD COLUMN actor_kind VARCHAR(8) NOT NULL DEFAULT 'USER' CHECK(actor_kind IN ('USER','SYSTEM'));
ALTER TABLE audit_events ADD COLUMN reason VARCHAR(500);
ALTER TABLE audit_events ADD COLUMN before_state VARCHAR(32);
ALTER TABLE audit_events ADD COLUMN after_state VARCHAR(32);
ALTER TABLE audit_events ADD COLUMN operator_ref VARCHAR(80);
ALTER TABLE audit_events ADD CONSTRAINT audit_actor_kind CHECK((actor_kind='USER' AND actor_id IS NOT NULL AND operator_ref IS NULL) OR (actor_kind='SYSTEM' AND actor_id IS NULL AND length(btrim(operator_ref))>0));
CREATE INDEX audit_resource_recent ON audit_events(resource_id,occurred_at DESC,id DESC);
CREATE FUNCTION guard_runtime_admin_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.role='ADMIN' AND NOT pg_has_role(session_user,(SELECT relowner FROM pg_class WHERE oid=TG_RELID),'MEMBER') THEN RAISE EXCEPTION 'ADMIN provisioning requires owner' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER owner_admin_role BEFORE INSERT OR UPDATE ON user_roles FOR EACH ROW EXECUTE FUNCTION guard_runtime_admin_role();
CREATE FUNCTION guard_system_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.actor_kind='SYSTEM' AND NOT pg_has_role(session_user,(SELECT relowner FROM pg_class WHERE oid=TG_RELID),'MEMBER') THEN RAISE EXCEPTION 'SYSTEM audit requires owner' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER owner_system_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION guard_system_audit();

CREATE FUNCTION provision_admin(target UUID,operation TEXT,why TEXT,operator_reference TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE changed BOOLEAN; before_role TEXT;
BEGIN
 IF NOT pg_has_role(session_user,(SELECT relowner FROM pg_class WHERE oid='public.user_roles'::regclass),'MEMBER') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 IF operation NOT IN ('GRANT','REVOKE') OR operation IS NULL OR why IS NULL OR length(btrim(why)) NOT BETWEEN 1 AND 500 OR why~'[[:cntrl:]]' OR operator_reference IS NULL OR operator_reference!~'^[A-Za-z0-9._:@-]{1,80}$' THEN RAISE EXCEPTION 'Explicit valid action/reason/operator required' USING ERRCODE='22023'; END IF;
 PERFORM id FROM users WHERE id=target AND status='ACTIVE' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active target required' USING ERRCODE='22023'; END IF;
 before_role:=CASE WHEN EXISTS(SELECT 1 FROM user_roles WHERE user_id=target AND role='ADMIN') THEN 'ADMIN' ELSE 'NO_ADMIN' END;
 IF operation='GRANT' THEN INSERT INTO user_roles(user_id,role) VALUES(target,'ADMIN') ON CONFLICT DO NOTHING;changed:=FOUND;
 ELSE DELETE FROM user_roles WHERE user_id=target AND role='ADMIN';changed:=FOUND; END IF;
 INSERT INTO audit_events(id,actor_id,actor_kind,operator_ref,action,resource_id,outcome,correlation_id,reason,before_state,after_state,occurred_at)
 VALUES(gen_random_uuid(),NULL,'SYSTEM',operator_reference,CASE WHEN changed THEN CASE WHEN operation='GRANT' THEN 'ADMIN_GRANTED' ELSE 'ADMIN_REVOKED' END ELSE 'ADMIN_'||operation||'_NOOP' END,target,'SUCCEEDED',gen_random_uuid()::text,btrim(why),before_role,CASE WHEN operation='GRANT' THEN 'ADMIN' ELSE 'NO_ADMIN' END,clock_timestamp());
 RETURN changed;
END $$;
REVOKE ALL ON FUNCTION provision_admin(UUID,TEXT,TEXT,TEXT) FROM PUBLIC,nexapay_app;

-- Narrow status capability also checks the live ADMIN and appends audit; callers cannot bypass reason/audit with raw SQL.
CREATE FUNCTION change_customer_wallet_status(target UUID,expected TEXT,new_status TEXT,actor UUID,why TEXT,correlation TEXT)
RETURNS TABLE(status TEXT,changed BOOLEAN,conflict BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE old_status TEXT; account UUID;
BEGIN
 PERFORM u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.id=actor AND u.status='ACTIVE' AND r.role='ADMIN' FOR SHARE OF u,r;
 IF NOT FOUND THEN RAISE EXCEPTION 'Current ADMIN required' USING ERRCODE='42501'; END IF;
 IF expected NOT IN ('ACTIVE','LOCKED') OR new_status NOT IN ('ACTIVE','LOCKED') OR expected IS NULL OR new_status IS NULL OR why IS NULL OR length(btrim(why)) NOT BETWEEN 1 AND 500 OR why~'[[:cntrl:]]' OR correlation IS NULL OR length(correlation)>36 THEN RAISE EXCEPTION 'Invalid status intent' USING ERRCODE='22023'; END IF;
 SELECT a.status,a.id INTO old_status,account FROM ledger_accounts a JOIN wallets w ON w.ledger_account_id=a.id WHERE w.id=target AND a.account_type IN ('PERSONAL','MERCHANT') FOR UPDATE OF a;
 IF NOT FOUND THEN RETURN; END IF;
 IF old_status<>expected THEN RETURN QUERY SELECT old_status,FALSE,TRUE;RETURN;END IF;
 IF old_status=new_status THEN RETURN QUERY SELECT old_status,FALSE,FALSE;RETURN;END IF;
 UPDATE ledger_accounts SET status=new_status WHERE id=account;
 INSERT INTO audit_events(id,actor_id,action,resource_id,outcome,correlation_id,reason,before_state,after_state,occurred_at)
 VALUES(gen_random_uuid(),actor,'WALLET_STATUS_CHANGED',target,'SUCCEEDED',correlation,btrim(why),old_status,new_status,clock_timestamp());
 RETURN QUERY SELECT new_status,TRUE,FALSE;
END $$;
REVOKE ALL ON FUNCTION change_customer_wallet_status(UUID,TEXT,TEXT,UUID,TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION change_customer_wallet_status(UUID,TEXT,TEXT,UUID,TEXT,TEXT) TO nexapay_app;
