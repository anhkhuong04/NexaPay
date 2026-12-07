package vn.nexapay.identity;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
class MobileSessionRepository {
  record Session(
      UUID id,
      UUID userId,
      UUID family,
      String deviceLabel,
      String platform,
      Instant refreshExpiresAt,
      Instant absoluteExpiresAt,
      boolean rotated,
      boolean revoked) {}

  private static final String COLUMNS =
      """
      id, user_id, token_family_id, device_label, platform,
      refresh_expires_at, absolute_expires_at, rotated_at, revoked_at
      """;

  private static final RowMapper<Session> SESSION =
      (rs, row) ->
          new Session(
              rs.getObject("id", UUID.class),
              rs.getObject("user_id", UUID.class),
              rs.getObject("token_family_id", UUID.class),
              rs.getString("device_label"),
              rs.getString("platform"),
              rs.getTimestamp("refresh_expires_at").toInstant(),
              rs.getTimestamp("absolute_expires_at").toInstant(),
              rs.getTimestamp("rotated_at") != null,
              rs.getTimestamp("revoked_at") != null);

  private final JdbcTemplate db;

  MobileSessionRepository(JdbcTemplate db) {
    this.db = db;
  }

  void insert(
      UUID id,
      UUID user,
      UUID family,
      String accessHash,
      String refreshHash,
      String device,
      String platform,
      Instant now,
      Instant accessUntil,
      Instant refreshUntil,
      Instant absoluteUntil) {
    db.update(
        """
        INSERT INTO mobile_sessions (id, user_id, token_family_id, access_token_hash,
          refresh_token_hash, device_label, platform, created_at, last_seen_at,
          access_expires_at, refresh_expires_at, absolute_expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        id,
        user,
        family,
        accessHash,
        refreshHash,
        device,
        platform,
        Timestamp.from(now),
        Timestamp.from(now),
        Timestamp.from(accessUntil),
        Timestamp.from(refreshUntil),
        Timestamp.from(absoluteUntil));
  }

  Optional<UUID> familyByRefresh(String hash) {
    return db
        .query(
            "SELECT token_family_id FROM mobile_sessions WHERE refresh_token_hash = ?",
            (rs, row) -> rs.getObject(1, UUID.class),
            hash)
        .stream()
        .findFirst();
  }

  Instant lockFamily(UUID family) {
    return db.queryForObject(
        "SELECT created_at FROM mobile_sessions WHERE id = ? FOR UPDATE",
        (rs, row) -> rs.getTimestamp(1).toInstant(),
        family);
  }

  Session lockRefresh(String hash) {
    return db.queryForObject(
        "SELECT " + COLUMNS + " FROM mobile_sessions WHERE refresh_token_hash = ? FOR UPDATE",
        SESSION,
        hash);
  }

  Optional<Session> authenticate(String hash, Instant now, Instant idleUntil) {
    Timestamp at = Timestamp.from(now);
    return db
        .query(
            """
        UPDATE mobile_sessions s
           SET last_seen_at = greatest(s.last_seen_at, ?),
               refresh_expires_at = least(s.absolute_expires_at, greatest(s.refresh_expires_at, ?))
         WHERE s.access_token_hash = ? AND s.rotated_at IS NULL AND s.revoked_at IS NULL
           AND s.access_expires_at > ? AND s.refresh_expires_at > ?
           AND EXISTS (SELECT 1 FROM users u WHERE u.id = s.user_id AND u.status = 'ACTIVE')
         RETURNING
        """
                + COLUMNS,
            SESSION,
            at,
            Timestamp.from(idleUntil),
            hash,
            at,
            at)
        .stream()
        .findFirst();
  }

  void rotate(UUID id, Instant at) {
    db.update("UPDATE mobile_sessions SET rotated_at = ? WHERE id = ?", Timestamp.from(at), id);
  }

  int revoke(UUID family, Instant at, String reason) {
    return db.update(
        """
        UPDATE mobile_sessions SET revoked_at = ?, revoke_reason = ?
        WHERE token_family_id = ? AND revoked_at IS NULL
        """,
        Timestamp.from(at),
        reason,
        family);
  }
}
