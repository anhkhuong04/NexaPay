package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import vn.nexapay.history.HistoryService;
import vn.nexapay.payment.PaymentRequests;
import vn.nexapay.refund.RefundQueries;
import vn.nexapay.reporting.OwnedHistoryExport;

class CsvReadBudgetTest {
  @Test
  void rejectedExportReadsAtMost10001RowsEvenWhenMoreAreAvailable() {
    var history = mock(HistoryService.class);
    var fetched = new AtomicInteger();
    var actor = UUID.randomUUID();
    var item =
        new HistoryService.Transaction(
            UUID.randomUUID(),
            "TRANSFER",
            "OUTGOING",
            "FAILED",
            "1",
            "VND",
            "0",
            null,
            null,
            "",
            "",
            "",
            null,
            "SELF_TRANSFER",
            Instant.now(),
            null);
    when(history.list(eq(actor), anyInt(), any(), any(), any(), any(), any()))
        .thenAnswer(
            inv -> {
              int limit = inv.getArgument(1);
              int count = fetched.addAndGet(limit);
              return new HistoryService.Page(
                  Collections.nCopies(limit, item), Integer.toString(count));
            });
    var export =
        new OwnedHistoryExport(history, mock(PaymentRequests.class), mock(RefundQueries.class));
    assertThatThrownBy(() -> export.personal(actor, null, null, null, null))
        .isInstanceOf(vn.nexapay.shared.ApiFailure.class);
    assertThat(fetched.get()).isEqualTo(10001);
  }
}
