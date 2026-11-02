package vn.nexapay.administration;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.shared.*;
import vn.nexapay.wallet.WalletAdministration;

@Service
public class WalletOperations {
  private final AdminAccess access;
  private final WalletAdministration wallets;
  private final JdbcTemplate db;

  public WalletOperations(AdminAccess access, WalletAdministration wallets, JdbcTemplate db) {
    this.access = access;
    this.wallets = wallets;
    this.db = db;
  }

  public record WalletStatusResult(UUID walletId, String status, boolean changed) {}

  @Transactional(timeout = 6)
  public WalletStatusResult changeStatus(
      UUID actor, UUID wallet, String expected, String target, String reason, String correlation) {
    access.requireCurrentAdmin(actor);
    String why = Reason.normalize(reason);
    if (!Set.of("ACTIVE", "LOCKED").contains(expected)
        || !Set.of("ACTIVE", "LOCKED").contains(target))
      throw new ApiFailure(400, "VALIDATION_ERROR", "Trạng thái ví không hợp lệ.");
    db.execute("SET LOCAL lock_timeout='2s'");
    db.execute("SET LOCAL statement_timeout='5s'");
    var result = wallets.applyStatus(actor, wallet, expected, target, why, correlation);
    return new WalletStatusResult(wallet, result.status(), result.changed());
  }
}
