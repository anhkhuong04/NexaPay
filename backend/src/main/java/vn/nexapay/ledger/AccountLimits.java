package vn.nexapay.ledger;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Accepted ADR-001/003 customer cap and hold rules. Signed system accounts retain BIGINT checks.
 */
public final class AccountLimits {
  public static final long CUSTOMER_MAX = 1000000000000L;

  private AccountLimits() {}

  public static boolean customer(String type) {
    return type.equals("PERSONAL") || type.equals("MERCHANT");
  }

  public static boolean nonNegativeHold(String type) {
    return type.equals("WITHDRAWAL_HOLD");
  }

  public static long heldBalance(JdbcTemplate db, UUID personalAccountId) {
    Long total =
        db.queryForObject(
            "SELECT coalesce(sum(a.posted_balance::numeric),0)::bigint FROM mock_bank_operations o JOIN ledger_accounts a ON a.id=o.hold_account_id WHERE o.account_id=? AND o.operation_type='MOCK_WITHDRAWAL' AND o.status IN ('PENDING','NEEDS_REVIEW')",
            Long.class,
            personalAccountId);
    return total == null ? 0L : total;
  }
}
