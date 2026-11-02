\set ON_ERROR_STOP on
-- Owner connection only. Supply every variable with psql -v; no passwords in arguments.
-- psql -v target=<UUID> -v action=GRANT|REVOKE -v reason=<reason> -v operator=<operatorRef> -f infra/admin-access.sql
BEGIN;
SELECT provision_admin(:'target'::uuid,:'action',:'reason',:'operator');
COMMIT;
