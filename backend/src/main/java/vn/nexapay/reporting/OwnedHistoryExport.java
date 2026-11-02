package vn.nexapay.reporting;

import java.util.*;
import java.util.function.BiFunction;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import vn.nexapay.history.HistoryService;
import vn.nexapay.payment.PaymentRequests;
import vn.nexapay.refund.RefundQueries;
import vn.nexapay.shared.ApiFailure;

@Service
public class OwnedHistoryExport {
  private final HistoryService history;
  private final PaymentRequests payments;
  private final RefundQueries refunds;

  public OwnedHistoryExport(
      HistoryService history, PaymentRequests payments, RefundQueries refunds) {
    this.history = history;
    this.payments = payments;
    this.refunds = refunds;
  }

  public record CsvDocument(String filename, byte[] content) {}

  private record Slice<T>(List<T> items, String next) {}

  private static <T> List<T> collect(BiFunction<String, Integer, Slice<T>> query) {
    var result = new ArrayList<T>();
    String cursor = null;
    do {
      var page = query.apply(cursor, Math.min(100, 10001 - result.size()));
      result.addAll(page.items());
      if (result.size() > 10000)
        throw new ApiFailure(
            422,
            "EXPORT_LIMIT_EXCEEDED",
            "Có hơn 10.000 giao dịch. Hãy thu hẹp khoảng ngày hoặc bộ lọc rồi xuất lại.");
      cursor = page.next();
    } while (cursor != null);
    return result;
  }

  private static List<String> row(Object... values) {
    return Arrays.stream(values).map(v -> v == null ? "" : v.toString()).toList();
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 30)
  public CsvDocument personal(UUID actor, String type, String status, String from, String to) {
    var items =
        collect(
            (cursor, limit) -> {
              var p = history.list(actor, limit, cursor, type, status, from, to);
              return new Slice<>(p.items(), p.nextCursor());
            });
    var rows =
        items.stream()
            .map(
                t ->
                    row(
                        t.id(),
                        t.operationType(),
                        t.direction(),
                        t.status(),
                        t.amount(),
                        t.currency(),
                        t.fee(),
                        t.createdAt(),
                        t.sourceWalletId(),
                        t.destinationWalletId(),
                        CsvEncoder.text(t.senderName()),
                        CsvEncoder.text(t.recipientName()),
                        CsvEncoder.text(t.note()),
                        t.paymentId(),
                        t.ledgerTransactionId(),
                        t.errorCode()))
            .toList();
    return new CsvDocument(
        "nexapay-personal.csv",
        CsvEncoder.encode(
            List.of(
                "operation_id",
                "operation_type",
                "direction",
                "status",
                "amount",
                "currency",
                "fee",
                "created_at",
                "source_wallet_id",
                "destination_wallet_id",
                "sender_name",
                "recipient_name",
                "note",
                "payment_id",
                "journal_id",
                "error_code"),
            rows));
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 30)
  public CsvDocument payments(UUID actor, UUID merchant, String from, String to) {
    var items =
        collect(
            (cursor, limit) -> {
              var p = payments.payments(actor, merchant, limit, cursor, from, to);
              return new Slice<>(p.items(), p.nextCursor());
            });
    var rows =
        items.stream()
            .map(
                p ->
                    row(
                        p.id(),
                        p.requestId(),
                        p.amount(),
                        p.currency(),
                        p.paidAt(),
                        CsvEncoder.text(p.payerName()),
                        p.refundedAmount(),
                        p.refundableAmount(),
                        p.refundStatus(),
                        p.ledgerTransactionId()))
            .toList();
    return new CsvDocument(
        "nexapay-payments.csv",
        CsvEncoder.encode(
            List.of(
                "payment_id",
                "request_id",
                "amount",
                "currency",
                "paid_at",
                "payer_name",
                "refunded_amount",
                "refundable_amount",
                "refund_status",
                "journal_id"),
            rows));
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 30)
  public CsvDocument refunds(
      UUID actor, UUID merchant, String status, UUID payment, String from, String to) {
    var items =
        collect(
            (cursor, limit) -> {
              var p = refunds.list(actor, merchant, limit, cursor, status, payment, from, to);
              return new Slice<>(p.items(), p.nextCursor());
            });
    var rows =
        items.stream()
            .map(
                r ->
                    row(
                        r.id(),
                        r.paymentId(),
                        r.amount(),
                        r.currency(),
                        r.status(),
                        r.createdAt(),
                        CsvEncoder.text(r.payerName()),
                        CsvEncoder.text(r.note()),
                        r.ledgerTransactionId(),
                        r.errorCode()))
            .toList();
    return new CsvDocument(
        "nexapay-refunds.csv",
        CsvEncoder.encode(
            List.of(
                "refund_id",
                "payment_id",
                "amount",
                "currency",
                "status",
                "created_at",
                "payer_name",
                "note",
                "journal_id",
                "error_code"),
            rows));
  }
}
