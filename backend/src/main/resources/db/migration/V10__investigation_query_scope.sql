-- Add immutable, bounded query metadata; old audit rows retain NULL (no backfill).
ALTER TABLE audit_events ADD COLUMN query_scope JSONB;
ALTER TABLE audit_events ADD CONSTRAINT audit_query_scope_shape
 CHECK (query_scope IS NULL OR (jsonb_typeof(query_scope)='object' AND length(query_scope::text)<=2048));
