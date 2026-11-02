package vn.nexapay.administration;

import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.audit.AuditService;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.shared.*;

@Service
public class ConsoleUsers {
  private final JdbcTemplate db;
  private final AdminAccess access;
  private final AuditService audit;

  public ConsoleUsers(JdbcTemplate db, AdminAccess access, AuditService audit) {
    this.db = db;
    this.access = access;
    this.audit = audit;
  }

  public record User(UUID id, String displayName, String status, Instant createdAt) {}

  public record Page(List<User> items, String nextCursor) {}

  public record Wallet(
      UUID id, UUID merchantId, String currency, String status, String availableBalance) {}

  public record Detail(
      UUID id, String displayName, String status, Instant createdAt, List<Wallet> wallets) {}

  private static final String OWNED_WALLET =
      "SELECT 1 FROM wallets w LEFT JOIN merchant_memberships mm ON mm.merchant_id=w.merchant_id AND mm.role='OWNER' JOIN ledger_accounts a ON a.id=w.ledger_account_id WHERE (w.user_id=u.id OR mm.user_id=u.id)";

  @Transactional
  public Page list(
      UUID actor,
      String query,
      String status,
      String walletStatus,
      int limit,
      String cursor,
      String correlation) {
    access.requireCurrentAdmin(actor);
    PageWindow.limit(limit);
    var window = PageWindow.parse(cursor);
    String q =
        java.text.Normalizer.normalize(
            query == null ? "" : query.strip(), java.text.Normalizer.Form.NFC);
    String state = status == null ? "" : status;
    String ws = walletStatus == null ? "" : walletStatus;
    if (q.codePointCount(0, q.length()) > 80
        || q.codePoints().anyMatch(Character::isISOControl)
        || !Set.of("", "ACTIVE", "DISABLED").contains(state)
        || !Set.of("", "ACTIVE", "LOCKED").contains(ws))
      throw new ApiFailure(400, "INVALID_FILTER", "Bộ lọc người dùng không hợp lệ.");
    var rows =
        db.query(
            "SELECT u.id,p.display_name,u.status,u.created_at FROM users u JOIN profiles p ON p.user_id=u.id WHERE (?='' OR u.status=?) AND (?='' OR position(lower(?) in lower(p.display_name))>0 OR u.id::text=? OR EXISTS("
                + OWNED_WALLET
                + " AND w.id::text=?)) AND (?='' OR EXISTS("
                + OWNED_WALLET
                + " AND a.status=?)) AND (u.created_at,u.id)<(?,?) ORDER BY u.created_at DESC,u.id DESC LIMIT ?",
            (r, n) ->
                new User(
                    r.getObject("id", UUID.class),
                    r.getString("display_name"),
                    r.getString("status"),
                    r.getTimestamp("created_at").toInstant()),
            state,
            state,
            q,
            q,
            q,
            q,
            ws,
            ws,
            java.sql.Timestamp.from(window.at()),
            window.id(),
            limit + 1);
    var items = List.copyOf(rows.subList(0, Math.min(rows.size(), limit)));
    String next = null;
    if (rows.size() > limit) {
      var last = items.getLast();
      next = PageWindow.encode(last.createdAt(), last.id());
    }
    var scope = new LinkedHashMap<String, Object>();
    UUID searchId =
        q.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
            ? UUID.fromString(q)
            : null;
    scope.put("searchKind", q.isEmpty() ? "NONE" : searchId == null ? "NAME" : "ID");
    scope.put("searchId", searchId);
    scope.put("status", state);
    scope.put("walletStatus", ws);
    scope.put("limit", limit);
    scope.put("cursorProvided", cursor != null);
    audit.query(
        actor, "CONSOLE_USERS_QUERIED", searchId == null ? actor : searchId, scope, correlation);
    return new Page(items, next);
  }

  @Transactional
  public Detail detail(UUID actor, UUID id, String correlation) {
    access.requireCurrentAdmin(actor);
    var rows =
        db.query(
            "SELECT u.id,p.display_name,u.status,u.created_at FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=?",
            (r, n) ->
                new User(
                    id,
                    r.getString("display_name"),
                    r.getString("status"),
                    r.getTimestamp("created_at").toInstant()),
            id);
    if (rows.isEmpty()) throw new ApiFailure(404, "USER_NOT_FOUND", "Không tìm thấy người dùng.");
    var user = rows.getFirst();
    var wallets =
        db.query(
            "SELECT w.id,w.merchant_id,w.currency,a.status,a.posted_balance FROM wallets w JOIN ledger_accounts a ON a.id=w.ledger_account_id LEFT JOIN merchant_memberships mm ON mm.merchant_id=w.merchant_id AND mm.role='OWNER' WHERE w.user_id=? OR mm.user_id=? ORDER BY w.id",
            (r, n) ->
                new Wallet(
                    r.getObject("id", UUID.class),
                    r.getObject("merchant_id", UUID.class),
                    r.getString("currency"),
                    r.getString("status"),
                    Long.toString(r.getLong("posted_balance"))),
            id,
            id);
    audit.record(actor, "CONSOLE_USER_VIEWED", id, correlation);
    return new Detail(id, user.displayName(), user.status(), user.createdAt(), wallets);
  }
}
