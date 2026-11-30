package vn.nexapay.payment;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.shared.ApiFailure;
import vn.nexapay.shared.SandboxMerchant;

@Service
public class SandboxCheckout {
  public record Session(
      UUID externalOrderId,
      UUID requestId,
      String checkoutUrl,
      String status,
      String amount,
      String currency,
      UUID paymentId) {}

  public record Capture(UUID externalOrderId, UUID paymentId, String amount, String currency) {}

  private final JdbcTemplate db;
  private final PaymentRequests requests;
  private final SandboxMerchant merchant;

  public SandboxCheckout(JdbcTemplate db, PaymentRequests requests, SandboxMerchant merchant) {
    this.db = db;
    this.requests = requests;
    this.merchant = merchant;
  }

  @Transactional(timeout = 6)
  public Session create(UUID order, PaymentInput.Intent intent, String correlation) {
    UUID key =
        UUID.nameUUIDFromBytes(("sandbox-checkout:" + order).getBytes(StandardCharsets.UTF_8));
    var request =
        requests.create(merchant.ownerId(), merchant.merchantId(), key, intent, correlation);
    db.update(
        "INSERT INTO sandbox_checkout_orders(merchant_id,external_order_id,request_id) VALUES(?,?,?) ON CONFLICT(merchant_id,external_order_id) DO NOTHING",
        merchant.merchantId(),
        order,
        request.id());
    return session(order, request);
  }

  @Transactional(timeout = 6)
  public Session read(UUID order, String correlation) {
    var ids =
        db.queryForList(
            "SELECT request_id FROM sandbox_checkout_orders WHERE merchant_id=? AND external_order_id=?",
            UUID.class,
            merchant.merchantId(),
            order);
    if (ids.isEmpty()) throw notObserved();
    return session(
        order,
        requests.owned(merchant.ownerId(), merchant.merchantId(), ids.getFirst(), correlation));
  }

  @Transactional(readOnly = true)
  public Capture capture(UUID payment) {
    var orders =
        db.queryForList(
            """
        SELECT s.external_order_id
        FROM sandbox_checkout_orders s JOIN payments p ON p.request_id=s.request_id
        WHERE s.merchant_id=? AND p.id=?
        """,
            UUID.class,
            merchant.merchantId(),
            payment);
    if (orders.isEmpty()) throw notObserved();
    var posted = requests.paymentDetail(merchant.ownerId(), merchant.merchantId(), payment);
    return new Capture(orders.getFirst(), posted.id(), posted.amount(), posted.currency());
  }

  private Session session(UUID order, PaymentRequests.Detail request) {
    return new Session(
        order,
        request.id(),
        merchant.checkoutUrl(request.publicRef()),
        request.status(),
        request.amount(),
        request.currency(),
        request.payment() == null ? null : request.payment().id());
  }

  private static ApiFailure notObserved() {
    return new ApiFailure(404, "SANDBOX_NOT_OBSERVED", "Chưa quan sát được giao dịch sandbox.");
  }
}
