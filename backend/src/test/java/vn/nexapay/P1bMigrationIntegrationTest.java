package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.sql.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;

class P1bMigrationIntegrationTest {
  static final ObjectMapper JSON = new ObjectMapper();

  PostgreSQLContainer<?> database() {
    return new PostgreSQLContainer<>("postgres:17.7-alpine")
        .withDatabaseName("nexapay")
        .withUsername("nexapay_owner")
        .withPassword("test-owner-only")
        .withInitScript("db/test-roles.sql");
  }

  Flyway flyway(PostgreSQLContainer<?> pg) {
    return Flyway.configure()
        .dataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword())
        .load();
  }

  JdbcTemplate db(PostgreSQLContainer<?> pg) {
    return new JdbcTemplate(
        new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
  }

  @Test
  void cleanDatabaseAppliesAllMigrations() {
    try (var pg = database()) {
      pg.start();
      var f = flyway(pg);
      assertThat(
              NexaPayApplication.migrateOnly(
                  Map.of(
                      "NEXAPAY_MIGRATE_ONLY",
                      "true",
                      "DB_URL",
                      pg.getJdbcUrl(),
                      "DB_OWNER_USER",
                      pg.getUsername(),
                      "DB_OWNER_PASSWORD",
                      pg.getPassword())))
          .isTrue();
      assertThat(f.info().pending()).isEmpty();
      assertThat(db(pg).queryForObject("SELECT count(*) FROM outbox_events", Long.class)).isZero();
      assertThat(db(pg).queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();
    }
  }

  Map<String, List<String>> snapshot(JdbcTemplate db) {
    var result = new TreeMap<String, List<String>>();
    for (String table :
        List.of(
            "users",
            "user_roles",
            "profiles",
            "wallets",
            "ledger_accounts",
            "ledger_transactions",
            "ledger_entries",
            "money_commands",
            "demo_fundings",
            "funding_quotas",
            "transfers",
            "merchants",
            "merchant_memberships",
            "payment_requests",
            "payment_attempts",
            "payments",
            "refunds",
            "audit_events")) {
      String value =
          table.equals("audit_events")
              ? "(to_jsonb(t)-ARRAY['actor_kind','reason','before_state','after_state','operator_ref','query_scope'])"
              : "to_jsonb(t)";
      String filter = table.equals("ledger_accounts") ? " WHERE account_type<>'MOCK_CLEARING'" : "";
      result.put(
          table,
          db.queryForList(
              "SELECT "
                  + value
                  + "::text FROM "
                  + table
                  + " t"
                  + filter
                  + " ORDER BY "
                  + value
                  + "::text",
              String.class));
    }
    return result;
  }

  @Test
  void upgradeV6PreservesBusinessAuditAndReplayWithoutHistoricalDelivery() throws Exception {
    Path legacy =
        Path.of(
                "..",
                ".tools",
                "migration-fixture-1051349",
                "backend",
                "target",
                "nexapay-0.1.0-SNAPSHOT.jar")
            .toAbsolutePath()
            .normalize();
    assertThat(legacy)
        .as("Run python infra/prepare-migration-fixture.py before backend verify")
        .isRegularFile();
    try (var pg = database()) {
      pg.start();
      var owner = db(pg);
      JsonNode transfer, payment, refund;
      UUID transferKey = UUID.randomUUID(),
          paymentKey = UUID.randomUUID(),
          refundKey = UUID.randomUUID();
      var credentials =
          Map.of("email", UUID.randomUUID() + "@example.test", "password", "DemoWallet2026!");
      var payerCredentials =
          Map.of("email", UUID.randomUUID() + "@example.test", "password", "DemoWallet2026!");
      JsonNode merchant, request;
      Map<String, Object> transferBody,
          payBody = Map.of("amount", "5000", "currency", "VND"),
          refundBody = Map.of("amount", "2000", "currency", "VND", "note", "Legacy refund");
      try (var app = new ProcessApp(pg, List.of("-jar", legacy.toString()), true)) {
        app.register(credentials);
        app.register(payerCredentials);
        app.login(payerCredentials);
        var destination = app.get("/wallets/me");
        app.login(credentials);
        assertThat(
                app.post(
                        "/demo-fundings",
                        Map.of("amount", "100000", "currency", "VND"),
                        UUID.randomUUID())
                    .path("status")
                    .asText())
            .isEqualTo("SUCCEEDED");
        transferBody =
            Map.of(
                "destinationWalletId",
                destination.path("id").asText(),
                "amount",
                "10000",
                "currency",
                "VND",
                "note",
                "Legacy transfer");
        transfer = app.post("/transfers", transferBody, transferKey);
        merchant = app.post("/merchants", Map.of("displayName", "Legacy merchant"), null);
        request =
            app.post(
                "/merchants/" + merchant.path("id").asText() + "/payment-requests",
                Map.of(
                    "amount",
                    "5000",
                    "currency",
                    "VND",
                    "description",
                    "Legacy capture",
                    "expiryMinutes",
                    30),
                UUID.randomUUID());
        app.login(payerCredentials);
        payment =
            app.post(
                "/checkout/" + request.path("publicRef").asText() + "/pay", payBody, paymentKey);
        app.login(credentials);
        refund =
            app.post(
                "/merchants/"
                    + merchant.path("id").asText()
                    + "/payments/"
                    + payment.path("result").path("paymentId").asText()
                    + "/refunds",
                refundBody,
                refundKey);
        for (var result : List.of(transfer, payment, refund))
          assertThat(result.path("status").asText()).isEqualTo("SUCCEEDED");
      }
      assertThat(flyway(pg).info().current().getVersion().getVersion()).isEqualTo("6");
      var before = snapshot(owner);
      assertThat(before.get("ledger_transactions")).hasSize(4);
      flyway(pg).migrate();
      assertThat(snapshot(owner)).isEqualTo(before);
      assertThat(flyway(pg).info().pending()).isEmpty();
      for (String table :
          List.of(
              "outbox_events",
              "outbox_dispatches",
              "dispatch_attempts",
              "notifications",
              "demo_receiver_inbox"))
        assertThat(owner.queryForObject("SELECT count(*) FROM " + table, Long.class)).isZero();
      assertThat(owner.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();
      try (var current =
          new ProcessApp(
              pg,
              List.of(
                  "-cp",
                  System.getProperty("surefire.test.class.path"),
                  "vn.nexapay.NexaPayApplication"),
              false)) {
        current.login(credentials);
        assertThat(current.get("/commands/TRANSFER/" + transferKey)).isEqualTo(transfer);
        assertThat(current.post("/transfers", transferBody, transferKey)).isEqualTo(transfer);
        String refundPath =
            "/merchants/"
                + merchant.path("id").asText()
                + "/payments/"
                + payment.path("result").path("paymentId").asText()
                + "/refunds";
        assertThat(current.post(refundPath, refundBody, refundKey)).isEqualTo(refund);
        current.login(payerCredentials);
        assertThat(
                current.post(
                    "/checkout/" + request.path("publicRef").asText() + "/pay",
                    payBody,
                    paymentKey))
            .isEqualTo(payment);
        assertThat(owner.queryForObject("SELECT count(*) FROM outbox_events", Long.class)).isZero();
        current.login(credentials);
        current.post(
            "/demo-fundings", Map.of("amount", "100000", "currency", "VND"), UUID.randomUUID());
        assertThat(owner.queryForObject("SELECT count(*) FROM outbox_events", Long.class))
            .isEqualTo(1);
      }
      assertThat(owner.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();
    }
  }

  static class ProcessApp implements AutoCloseable {
    final Process child;
    final String base;
    final HttpClient http;
    final Path log;

    ProcessApp(PostgreSQLContainer<?> pg, List<String> launch, boolean legacy) throws Exception {
      int port;
      try (var socket = new java.net.ServerSocket(0)) {
        port = socket.getLocalPort();
      }
      base = "http://127.0.0.1:" + port;
      http =
          HttpClient.newBuilder()
              .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
              .connectTimeout(Duration.ofSeconds(2))
              .build();
      var command = new ArrayList<String>();
      command.add(Path.of(System.getProperty("java.home"), "bin", "java").toString());
      command.addAll(launch);
      command.addAll(
          List.of(
              "--server.port=" + port,
              "--server.address=127.0.0.1",
              "--spring.profiles.active=local",
              "--spring.flyway.enabled=" + legacy,
              "--nexapay.delivery.worker-enabled=false",
              "--nexapay.webhook.enabled=false",
              "--debug=false"));
      log = Path.of("target", "migration-" + (legacy ? "legacy" : "current") + "-" + port + ".log");
      var builder =
          new ProcessBuilder(command).redirectErrorStream(true).redirectOutput(log.toFile());
      var env = builder.environment();
      env.remove("SPRING_APPLICATION_JSON");
      env.remove("DB_OWNER_USER");
      env.remove("DB_OWNER_PASSWORD");
      env.remove("NEXAPAY_MIGRATE_ONLY");
      env.put("DB_URL", pg.getJdbcUrl());
      env.put("DB_APP_USER", "nexapay_app");
      env.put("DB_APP_PASSWORD", "test-app-only");
      env.put("DEBUG", "false");
      if (legacy) {
        env.put("DB_OWNER_USER", pg.getUsername());
        env.put("DB_OWNER_PASSWORD", pg.getPassword());
      }
      child = builder.start();
      boolean ready = false;
      try {
        for (int i = 0; i < 300; i++) {
          if (!child.isAlive()) throw new IllegalStateException("Fixture app exited; see " + log);
          try {
            if (raw("GET", "/actuator/health", null, null, null).statusCode() == 200) {
              ready = true;
              break;
            }
          } catch (Exception ignored) {
          }
          Thread.sleep(100);
        }
        if (!ready) throw new IllegalStateException("Fixture readiness timeout; see " + log);
      } catch (Exception ex) {
        close();
        throw ex;
      }
    }

    HttpResponse<String> raw(String method, String path, Object body, String token, UUID key)
        throws Exception {
      var b =
          HttpRequest.newBuilder(URI.create(base + path))
              .timeout(Duration.ofSeconds(10))
              .header("Accept", "application/json");
      if (token != null) b.header("X-CSRF-TOKEN", token);
      if (key != null) b.header("Idempotency-Key", key.toString());
      if (body != null) b.header("Content-Type", "application/json");
      return http.send(
          b.method(
                  method,
                  body == null
                      ? HttpRequest.BodyPublishers.noBody()
                      : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)))
              .build(),
          HttpResponse.BodyHandlers.ofString());
    }

    JsonNode get(String path) throws Exception {
      var r = raw("GET", "/api/v1" + path, null, null, null);
      assertThat(r.statusCode()).isEqualTo(200);
      return JSON.readTree(r.body());
    }

    JsonNode post(String path, Object body, UUID key) throws Exception {
      var csrf = get("/auth/csrf");
      var r = raw("POST", "/api/v1" + path, body, csrf.path("token").asText(), key);
      assertThat(r.statusCode()).as(path).isIn(200, 201);
      return JSON.readTree(r.body());
    }

    void register(Map<String, String> c) throws Exception {
      post(
          "/auth/register",
          Map.of(
              "email", c.get("email"), "password", c.get("password"), "displayName", "Legacy demo"),
          null);
    }

    void login(Map<String, String> c) throws Exception {
      post("/auth/login", c, null);
    }

    @Override
    public void close() throws Exception {
      if (child.isAlive()) {
        child.destroy();
        if (!child.waitFor(10, TimeUnit.SECONDS)) {
          child.destroyForcibly();
          child.waitFor(10, TimeUnit.SECONDS);
        }
      }
      http.shutdownNow();
    }
  }
}
