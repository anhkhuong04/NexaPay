package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;

class P1cMigrationIntegrationTest {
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
  void upgradeFromV6InitializesZeroMockClearingWithoutBackfillAndSupportsMockBank()
      throws Exception {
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
      var creds =
          Map.of("email", UUID.randomUUID() + "@example.test", "password", "DemoWallet2026!");
      try (var app =
          new P1bMigrationIntegrationTest.ProcessApp(
              pg, List.of("-jar", legacy.toString()), true)) {
        app.register(creds);
        app.login(creds);
        app.post(
            "/demo-fundings", Map.of("amount", "100000", "currency", "VND"), UUID.randomUUID());
      }
      assertThat(flyway(pg).info().current().getVersion().getVersion()).isEqualTo("6");
      long preAccounts = owner.queryForObject("SELECT count(*) FROM ledger_accounts", Long.class);
      long prePersonalBalance =
          owner.queryForObject(
              "SELECT posted_balance FROM ledger_accounts WHERE account_type='PERSONAL'",
              Long.class);
      assertThat(prePersonalBalance).isEqualTo(100000L);

      Flyway.configure()
          .dataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword())
          .target("11")
          .load()
          .migrate();
      assertThat(
              owner.queryForObject(
                  "SELECT count(*) FROM ledger_accounts WHERE account_type='MOCK_CLEARING' AND posted_balance=0",
                  Long.class))
          .isEqualTo(1L);
      assertThat(owner.queryForObject("SELECT count(*) FROM ledger_accounts", Long.class))
          .isEqualTo(preAccounts + 1);
      assertThat(
              owner.queryForObject(
                  "SELECT posted_balance FROM ledger_accounts WHERE account_type='PERSONAL'",
                  Long.class))
          .isEqualTo(100000L);
      assertThat(owner.queryForObject("SELECT count(*) FROM mock_bank_operations", Long.class))
          .isZero();
      assertThat(owner.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();

      UUID queued = UUID.randomUUID();
      UUID legacyEvent = UUID.randomUUID();
      createV11QueuedDeposit(owner, queued, legacyEvent);
      Flyway.configure()
          .dataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword())
          .target("13")
          .load()
          .migrate();
      assertThat(flyway(pg).info().current().getVersion().getVersion()).isEqualTo("13");
      flyway(pg).migrate();
      assertThat(flyway(pg).info().current().getVersion().getVersion()).isEqualTo("14");
      assertThat(owner.queryForObject("SELECT count(*) FROM mobile_sessions", Long.class)).isZero();
      assertThat(
              owner.queryForMap(
                  "SELECT outcome,provider_sequence FROM mock_bank_callback_inbox WHERE event_id=?",
                  legacyEvent))
          .containsEntry("outcome", "PAYLOAD_MISMATCH")
          .containsEntry("provider_sequence", null);
      assertThat(
              owner.queryForObject(
                  "SELECT pending_timeout_seconds FROM mock_bank_operations WHERE id=?",
                  Integer.class,
                  queued))
          .isEqualTo(900);
      assertThat(
              owner.queryForObject(
                  """
          SELECT EXISTS(
            SELECT 1 FROM mock_bank_operations o
            CROSS JOIN LATERAL reconciliation_findings(o.created_at + interval '900 seconds') f
            WHERE o.id=? AND f.check_name='mock_bank_overdue_pending' AND f.resource_id=o.id::text
          )
          """,
                  Boolean.class,
                  queued))
          .isTrue();
      assertThat(owner.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();

      try (var current =
          new P1bMigrationIntegrationTest.ProcessApp(
              pg,
              List.of(
                  "-cp",
                  System.getProperty("surefire.test.class.path"),
                  "vn.nexapay.NexaPayApplication",
                  "--nexapay.mockbank.worker-enabled=true"),
              false)) {
        current.login(creds);
        String queuedPath = "/mock-bank/operations/" + queued;
        JsonNode queuedOperation = current.get(queuedPath);
        for (int i = 0; i < 50 && queuedOperation.path("status").asText().equals("PENDING"); i++) {
          Thread.sleep(100);
          queuedOperation = current.get(queuedPath);
        }
        assertThat(queuedOperation.path("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(current.get("/wallets/me").path("availableBalance").asText())
            .isEqualTo("125000");
        assertThat(
                owner.queryForObject(
                    "SELECT provider_sequence FROM mock_bank_callback_inbox WHERE operation_id=? AND outcome='APPLIED'",
                    Long.class,
                    queued))
            .isEqualTo(1L);
        assertThat(
                owner.queryForObject(
                    "SELECT count(*) FROM mock_bank_callback_conflicts WHERE operation_id=?",
                    Long.class,
                    queued))
            .isZero();

        var csrf = current.get("/auth/csrf").path("token").asText();
        var depResp =
            current.raw(
                "POST",
                "/api/v1/mock-bank/deposits",
                Map.of(
                    "bankCode",
                    "DEMO_BANK_A",
                    "accountLabel",
                    "Upgrade Deposit",
                    "amount",
                    "50000",
                    "currency",
                    "VND"),
                csrf,
                UUID.randomUUID());
        assertThat(depResp.statusCode()).isEqualTo(202);
        JsonNode dep = P1bMigrationIntegrationTest.JSON.readTree(depResp.body());
        assertThat(dep.path("status").asText()).isEqualTo("PENDING");
      }
      assertThat(owner.queryForList("SELECT * FROM reconciliation_findings()")).isEmpty();
    }
  }

  private void createV11QueuedDeposit(JdbcTemplate owner, UUID operationId, UUID eventId) {
    owner.update(
        """
        WITH accepted AS (
          INSERT INTO mock_bank_operations(
            id,command_key,actor_id,wallet_id,account_id,operation_type,bank_code,account_label,
            amount,request_hash,acceptance_status,acceptance_payload,status
          )
          SELECT ?,gen_random_uuid(),w.user_id,w.id,w.ledger_account_id,'MOCK_DEPOSIT','DEMO_BANK_A',
                 'V11 queued deposit',25000,repeat('0',64),202,'{}','PENDING'
          FROM wallets w WHERE w.user_id IS NOT NULL
          RETURNING id
        )
        INSERT INTO mock_bank_outbox(id,operation_id) SELECT gen_random_uuid(),id FROM accepted
        """,
        operationId);
    owner.update(
        """
        INSERT INTO mock_provider_orders(
          provider_order_id,operation_id,operation_type,bank_code,amount,currency,simulation_scenario,
          provider_ref,provider_status,event_id,decided_at
        ) VALUES (gen_random_uuid(),?,'MOCK_DEPOSIT','DEMO_BANK_A',25000,'VND','SUCCEED',
                  'MB-V11','SUCCEEDED',?,CURRENT_TIMESTAMP)
        """,
        operationId,
        eventId);
    owner.update(
        """
        INSERT INTO mock_bank_callback_inbox(
          id,event_id,operation_id,event_status,amount,currency,body_hash,outcome
        ) VALUES (gen_random_uuid(),?,?,'SUCCEEDED',24000,'VND',repeat('a',64),'PAYLOAD_MISMATCH')
        """,
        eventId,
        operationId);
  }
}
