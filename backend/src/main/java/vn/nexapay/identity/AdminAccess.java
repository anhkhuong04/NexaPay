package vn.nexapay.identity;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.shared.ApiFailure;

@Service
public class AdminAccess {
  private final JdbcTemplate db;

  public AdminAccess(JdbcTemplate db) {
    this.db = db;
  }

  @Transactional(readOnly = true)
  public void requireCurrentAdmin(UUID actor) {
    if (!db.queryForObject(
        "SELECT EXISTS(SELECT 1 FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.id=? AND u.status='ACTIVE' AND r.role='ADMIN')",
        Boolean.class,
        actor)) throw new ApiFailure(403, "ADMIN_REQUIRED", "Bạn không có quyền truy cập Console.");
  }
}
