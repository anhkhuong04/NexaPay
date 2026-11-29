package vn.nexapay.ledger;

import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import vn.nexapay.shared.ApiFailure;

@Service
public class LedgerAccounts {
  private final LedgerAccountRepository repository;
  private final org.springframework.jdbc.core.JdbcTemplate db;

  public LedgerAccounts(
      LedgerAccountRepository repository, org.springframework.jdbc.core.JdbcTemplate db) {
    this.repository = repository;
    this.db = db;
  }

  public record StatusResult(String status, boolean changed) {}

  @Transactional(propagation = Propagation.MANDATORY)
  public StatusResult changeStatus(
      UUID actor, UUID wallet, String expected, String target, String reason, String correlation) {
    var rows =
        db.query(
            "SELECT * FROM change_customer_wallet_status(?,?,?,?,?,?)",
            (r, n) -> {
              if (r.getBoolean("conflict"))
                throw new ApiFailure(
                    409, "WALLET_STATUS_CONFLICT", "Trạng thái ví đã thay đổi. Hãy tải lại.");
              return new StatusResult(r.getString("status"), r.getBoolean("changed"));
            },
            wallet,
            expected,
            target,
            actor,
            reason,
            correlation);
    if (rows.isEmpty()) throw new ApiFailure(404, "WALLET_NOT_FOUND", "Không tìm thấy ví.");
    return rows.getFirst();
  }

  public record Snapshot(String status, long balance) {}

  @Transactional(propagation = Propagation.MANDATORY)
  public UUID openPersonal() {
    UUID id = UUID.randomUUID();
    repository.save(new LedgerAccount(id));
    return id;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public UUID openMerchant() {
    UUID id = UUID.randomUUID();
    repository.save(new LedgerAccount(id, "MERCHANT"));
    return id;
  }

  @Transactional(readOnly = true)
  public Snapshot snapshot(UUID id) {
    LedgerAccount a =
        repository
            .findById(id)
            .orElseThrow(() -> new ApiFailure(404, "WALLET_NOT_FOUND", "Không tìm thấy ví."));
    return new Snapshot(a.status(), a.balance());
  }

  public long heldBalance(UUID personalAccountId) {
    return AccountLimits.heldBalance(db, personalAccountId);
  }

  public UUID clearingAccountId() {
    return db.queryForObject("SELECT clearing_account_id FROM demo_environment", UUID.class);
  }

  public UUID createWithdrawalHoldAccount() {
    UUID id = UUID.randomUUID();
    db.update(
        "INSERT INTO ledger_accounts(id,account_type,currency,status) VALUES (?,'WITHDRAWAL_HOLD','VND','ACTIVE')",
        id);
    return id;
  }
}
