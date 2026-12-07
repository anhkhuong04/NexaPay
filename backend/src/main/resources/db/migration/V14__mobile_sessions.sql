CREATE TABLE mobile_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    token_family_id UUID NOT NULL REFERENCES mobile_sessions(id),
    access_token_hash CHAR(64) NOT NULL UNIQUE CHECK (access_token_hash ~ '^[0-9a-f]{64}$'),
    refresh_token_hash CHAR(64) NOT NULL UNIQUE CHECK (refresh_token_hash ~ '^[0-9a-f]{64}$'),
    device_label VARCHAR(120) NOT NULL CHECK (length(btrim(device_label)) > 0),
    platform VARCHAR(16) NOT NULL CHECK (platform IN ('ANDROID', 'IOS')),
    created_at TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL,
    access_expires_at TIMESTAMPTZ NOT NULL,
    refresh_expires_at TIMESTAMPTZ NOT NULL,
    absolute_expires_at TIMESTAMPTZ NOT NULL,
    rotated_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoke_reason VARCHAR(64),
    CHECK (created_at <= last_seen_at AND last_seen_at < absolute_expires_at),
    CHECK (created_at < access_expires_at AND access_expires_at <= absolute_expires_at),
    CHECK (last_seen_at < refresh_expires_at AND refresh_expires_at <= absolute_expires_at),
    CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);

CREATE INDEX idx_mobile_sessions_family ON mobile_sessions (token_family_id);
CREATE UNIQUE INDEX uq_mobile_sessions_current ON mobile_sessions (token_family_id)
    WHERE rotated_at IS NULL AND revoked_at IS NULL;

GRANT SELECT, INSERT ON mobile_sessions TO nexapay_app;
GRANT UPDATE (last_seen_at, refresh_expires_at, rotated_at, revoked_at, revoke_reason)
    ON mobile_sessions TO nexapay_app;
