package vn.nexapay.wallet;

import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import vn.nexapay.ledger.LedgerAccounts;

@Service
public class WalletAdministration {
  private final LedgerAccounts accounts;

  public WalletAdministration(LedgerAccounts accounts) {
    this.accounts = accounts;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public LedgerAccounts.StatusResult applyStatus(
      UUID actor, UUID wallet, String expected, String target, String reason, String correlation) {
    return accounts.changeStatus(actor, wallet, expected, target, reason, correlation);
  }
}
