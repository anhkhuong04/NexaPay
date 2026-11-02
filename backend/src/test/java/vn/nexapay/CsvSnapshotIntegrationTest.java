package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.support.TransactionTemplate;
import vn.nexapay.history.HistoryService;
import vn.nexapay.shared.ActorPrincipal;
import vn.nexapay.transfer.*;

@SpringBootTest(
    properties = {
      "debug=false",
      "logging.level.root=WARN",
      "logging.level.org.springframework=WARN",
      "logging.level.org.hibernate.SQL=OFF"
    })
class CsvSnapshotIntegrationTest extends P1bIntegrationSupport {
  @Autowired TransferTransaction transfers;
  @MockitoSpyBean HistoryService history;

  void rejectedIntents(ActorPrincipal a, int count) {
    var intent =
        new TransferInput(wallets.own(a.id()).id().toString(), "1", "VND", "CSV boundary")
            .canonical();
    var tx = new TransactionTemplate(manager);
    tx.setTimeout(30);
    for (int offset = 0; offset < count; offset += 100) {
      int n = Math.min(100, count - offset);
      tx.executeWithoutResult(
          s -> {
            for (int i = 0; i < n; i++)
              assertThat(
                      transfers.execute(a.id(), UUID.randomUUID(), intent, "csv-fixture").status())
                  .isEqualTo("FAILED");
          });
    }
  }

  @Test
  void exactly10000RowsSucceedAnd10001ReturnsJsonBeforeDownloadHeaders() throws Exception {
    var a = actor();
    rejectedIntents(a, 10000);
    var exact = mvc.perform(get("/api/v1/history/export.csv").with(user(a))).andReturn();
    assertThat(exact.getResponse().getStatus()).isEqualTo(200);
    assertThat(exact.getResponse().getContentAsString(StandardCharsets.UTF_8).lines().count())
        .isEqualTo(10001);
    rejectedIntents(a, 1);
    var overflow = mvc.perform(get("/api/v1/history/export.csv").with(user(a))).andReturn();
    assertThat(overflow.getResponse().getStatus()).isEqualTo(422);
    assertThat(node(overflow).path("code").asText()).isEqualTo("EXPORT_LIMIT_EXCEEDED");
    assertThat(overflow.getResponse().getHeader("Content-Disposition")).isNull();
    assertThat(overflow.getResponse().getContentType()).contains("application/json");
    assertThat(balance(a)).isZero();
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM transfers WHERE actor_id=?", Integer.class, a.id()))
        .isEqualTo(10001);
    healthy();
  }

  @Test
  void concurrentProfileChangeCannotMixNamesAcrossExportPages() throws Exception {
    var a = actor();
    fund(a);
    rejectedIntents(a, 201);
    var firstPage = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    var paused = new AtomicBoolean();
    var target =
        org.springframework.test.util.AopTestUtils.<HistoryService>getUltimateTargetObject(history);
    doAnswer(
            inv -> {
              Object result = inv.callRealMethod();
              if (inv.getArgument(2) == null && paused.compareAndSet(false, true)) {
                firstPage.countDown();
                if (!release.await(10, TimeUnit.SECONDS))
                  throw new IllegalStateException("snapshot test timeout");
              }
              return result;
            })
        .when(target)
        .list(eq(a.id()), anyInt(), any(), any(), any(), any(), any());
    try (var pool = Executors.newSingleThreadExecutor()) {
      var export =
          pool.submit(
              () -> mvc.perform(get("/api/v1/history/export.csv").with(user(a))).andReturn());
      assertThat(firstPage.await(10, TimeUnit.SECONDS)).isTrue();
      try {
        assertThat(
                mvc.perform(
                        patch("/api/v1/me")
                            .with(user(a))
                            .with(csrf())
                            .contentType("application/json")
                            .content("{\"displayName\":\"New display\"}"))
                    .andReturn()
                    .getResponse()
                    .getStatus())
            .isEqualTo(200);
      } finally {
        release.countDown();
      }
      var result = export.get(10, TimeUnit.SECONDS);
      assertThat(result.getResponse().getStatus()).isEqualTo(200);
      assertThat(result.getResponse().getContentAsString(StandardCharsets.UTF_8))
          .contains("Payment demo")
          .doesNotContain("New display");
    } finally {
      release.countDown();
      reset(target);
    }
    var later = mvc.perform(get("/api/v1/history/export.csv").with(user(a))).andReturn();
    assertThat(later.getResponse().getContentAsString(StandardCharsets.UTF_8))
        .contains("New display");
    healthy();
  }
}
