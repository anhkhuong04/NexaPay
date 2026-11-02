package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;
import vn.nexapay.shared.ActorPrincipal;

class CsvExportIntegrationTest extends P1bIntegrationSupport {
  org.springframework.test.web.servlet.MvcResult csv(ActorPrincipal a, String path, int status)
      throws Exception {
    var req = get("/api/v1" + path);
    if (a != null) req.with(user(a));
    var r = mvc.perform(req).andReturn();
    assertThat(r.getResponse().getStatus()).isEqualTo(status);
    return r;
  }

  @Test
  void emptyOwnedHistoryHasOneHeaderAndDownloadSecurityHeaders() throws Exception {
    var r = csv(actor(), "/history/export.csv", 200);
    assertThat(r.getResponse().getContentType()).contains("text/csv", "UTF-8");
    assertThat(r.getResponse().getHeader("Content-Disposition"))
        .contains("attachment", "nexapay-personal.csv");
    assertThat(r.getResponse().getHeader("Cache-Control")).contains("no-store");
    assertThat(r.getResponse().getContentAsString(StandardCharsets.UTF_8).lines().count())
        .isEqualTo(1);
    csv(null, "/history/export.csv", 401);
  }

  @Test
  void personalFiltersAndFormulaEscapingMatchOwnedList() throws Exception {
    var a = actor();
    var b = actor();
    fund(a);
    var r =
        postJson(
            a,
            "/transfers",
            UUID.randomUUID(),
            Map.of(
                "destinationWalletId",
                wallets.own(b.id()).id().toString(),
                "amount",
                "1000",
                "currency",
                "VND",
                "note",
                "=1+1"));
    assertThat(r.getResponse().getStatus()).isEqualTo(201);
    var all =
        csv(a, "/history/export.csv", 200).getResponse().getContentAsString(StandardCharsets.UTF_8);
    assertThat(all).contains("\"'=1+1\"");
    assertThat(all.lines().count()).isEqualTo(3);
    var filtered =
        csv(a, "/history/export.csv?type=FUNDING&status=SUCCEEDED", 200)
            .getResponse()
            .getContentAsString(StandardCharsets.UTF_8);
    assertThat(filtered).contains("DEMO_FUNDING").doesNotContain("TRANSFER");
    assertThat(filtered.lines().count()).isEqualTo(2);
    csv(a, "/history/export.csv?type=TRANSFER", 400);
    csv(a, "/history/export.csv?from=2026-11-04T00:00:00Z&to=2026-11-03T00:00:00Z", 400);
    healthy();
  }

  @Test
  void merchantPaymentsAndRefundsHaveMatchingDateFiltersAndOwnership() throws Exception {
    var a = actor();
    var merchant = merchant(a);
    var payer = actor();
    fund(payer);
    var paid = pay(payer, create(a, merchant, "10000"), UUID.randomUUID(), "10000");
    var payment = paid.path("result").path("paymentId").asText();
    assertThat(
            postJson(
                    a,
                    "/merchants/" + merchant + "/payments/" + payment + "/refunds",
                    UUID.randomUUID(),
                    Map.of("amount", "1000", "currency", "VND", "note", "=Refund"))
                .getResponse()
                .getStatus())
        .isEqualTo(201);
    var payments =
        csv(a, "/merchants/" + merchant + "/payments/export.csv", 200)
            .getResponse()
            .getContentAsString(StandardCharsets.UTF_8);
    assertThat(payments).contains(payment, "\"1000\"", "\"9000\"");
    var refunds =
        csv(
                a,
                "/merchants/"
                    + merchant
                    + "/refunds/export.csv?status=SUCCEEDED&paymentId="
                    + payment,
                200)
            .getResponse()
            .getContentAsString(StandardCharsets.UTF_8);
    assertThat(refunds).contains("'=Refund");
    String future = "?from=9998-01-01T00:00:00Z";
    assertThat(
            csv(a, "/merchants/" + merchant + "/payments/export.csv" + future, 200)
                .getResponse()
                .getContentAsString(StandardCharsets.UTF_8)
                .lines()
                .count())
        .isEqualTo(1);
    assertThat(
            getNode(a, "/merchants/" + merchant + "/payments" + future, 200).path("items").size())
        .isZero();
    assertThat(getNode(a, "/merchants/" + merchant + "/refunds" + future, 200).path("items").size())
        .isZero();
    csv(payer, "/merchants/" + merchant + "/payments/export.csv", 404);
    healthy();
  }
}
