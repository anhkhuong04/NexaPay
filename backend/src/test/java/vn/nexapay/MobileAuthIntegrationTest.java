package vn.nexapay;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import vn.nexapay.notification.BusinessEvents;
import vn.nexapay.notification.EventDraft;
import vn.nexapay.notification.NotificationConsumer;
import vn.nexapay.notification.NotificationTarget;
import vn.nexapay.notification.OutboxStore;
import vn.nexapay.shared.ActorPrincipal;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("local")
@Testcontainers
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class MobileAuthIntegrationTest {
  private static final String AUTH = "/api/v1/mobile/auth";
  private static final String PASSWORD = "Demo-wallet-2026!";
  private static final Instant START = Instant.parse("2026-12-03T00:00:00Z");

  @Container
  static final PostgreSQLContainer<?> pg =
      new PostgreSQLContainer<>("postgres:17.7-alpine")
          .withDatabaseName("nexapay")
          .withUsername("nexapay_owner")
          .withPassword("test-owner-only")
          .withInitScript("db/test-roles.sql");

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", pg::getJdbcUrl);
    registry.add("spring.datasource.username", () -> "nexapay_app");
    registry.add("spring.datasource.password", () -> "test-app-only");
    registry.add("spring.flyway.user", pg::getUsername);
    registry.add("spring.flyway.password", pg::getPassword);
  }

  @Autowired MockMvc mvc;
  @Autowired ObjectMapper json;
  @Autowired JdbcTemplate db;
  @Autowired BusinessEvents events;
  @Autowired TransactionTemplate transactions;
  @Autowired OutboxStore outbox;
  @Autowired NotificationConsumer notifications;
  @MockitoBean Clock clock;
  final AtomicReference<Instant> now = new AtomicReference<>();

  @BeforeEach
  void clock() {
    now.set(START);
    when(clock.instant()).thenAnswer(ignored -> now.get());
  }

  @Test
  void registrationReusesTheWebConflictContract() throws Exception {
    String email = register();
    mvc.perform(
            payload(
                AUTH + "/register",
                Map.of("email", email, "password", PASSWORD, "displayName", "Mobile demo")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ACCOUNT_CONFLICT"));
  }

  @Test
  void rotatesBothTokensAndCommitsRevocationAndAuditOnReuse() throws Exception {
    String email = register();
    JsonNode first = node(login(email));
    String actorId = first.path("session").path("userId").asText();
    assertThat(Instant.parse(first.path("accessExpiresAt").asText()))
        .isEqualTo(START.plus(Duration.ofMinutes(15)));
    assertThat(
            db.queryForObject(
                """
        SELECT count(*) FROM mobile_sessions WHERE user_id = ?
        AND length(access_token_hash) = 64 AND length(refresh_token_hash) = 64
        AND access_token_hash <> ? AND refresh_token_hash <> ?
        """,
                Integer.class,
                UUID.fromString(actorId),
                access(first),
                refreshToken(first)))
        .isEqualTo(1);
    mvc.perform(get("/api/v1/wallets/me").header("Authorization", bearer(first)))
        .andExpect(status().isOk());

    now.set(START.plus(Duration.ofMinutes(16)));
    assertUnauthenticated(first);
    JsonNode second = node(refresh(first, 200));
    assertThat(access(second)).isNotEqualTo(access(first));
    assertThat(refreshToken(second)).isNotEqualTo(refreshToken(first));
    assertThat(second.path("absoluteExpiresAt")).isEqualTo(first.path("absoluteExpiresAt"));
    assertThat(second.path("session").path("authenticatedAt"))
        .isEqualTo(first.path("session").path("authenticatedAt"));
    assertUnauthenticated(first);
    assertThat(node(refresh(first, 401)).path("code").asText()).isEqualTo("SESSION_REVOKED");
    assertUnauthenticated(second);
    assertThat(node(refresh(second, 401)).path("code").asText()).isEqualTo("SESSION_REVOKED");
    assertThat(
            db.queryForList(
                "SELECT revoke_reason FROM mobile_sessions WHERE user_id = ?",
                String.class,
                UUID.fromString(actorId)))
        .containsExactly("REUSE_DETECTED", "REUSE_DETECTED");
    assertAudit(UUID.fromString(actorId), "MOBILE_TOKEN_REUSE_DETECTED", 1);
    assertAudit(UUID.fromString(actorId), "MOBILE_TOKEN_REFRESH", 1);
  }

  @Test
  void simultaneousRefreshRecordsOneRotationAndOneCommittedRevocation() throws Exception {
    JsonNode initial = node(login(register()));
    UUID actor = UUID.fromString(initial.path("session").path("userId").asText());
    var ready = new CountDownLatch(2);
    var start = new CountDownLatch(1);
    try (var executor = Executors.newFixedThreadPool(2)) {
      java.util.concurrent.Callable<MvcResult> task =
          () -> {
            ready.countDown();
            assertThat(start.await(5, TimeUnit.SECONDS)).isTrue();
            return mvc.perform(refreshRequest(initial)).andReturn();
          };
      var a = executor.submit(task);
      var b = executor.submit(task);
      assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
      start.countDown();
      var responses = List.of(a.get(10, TimeUnit.SECONDS), b.get(10, TimeUnit.SECONDS));
      assertThat(responses.stream().map(r -> r.getResponse().getStatus()))
          .containsExactlyInAnyOrder(200, 401);
      var issued =
          responses.stream()
              .filter(r -> r.getResponse().getStatus() == 200)
              .findFirst()
              .orElseThrow();
      assertUnauthenticated(node(issued));
      assertAudit(actor, "MOBILE_TOKEN_REFRESH", 1);
      assertAudit(actor, "MOBILE_TOKEN_REUSE_DETECTED", 1);
    }
  }

  @Test
  void logoutRevokesOnlyItsFamilyAndOldAccessCannotLogout() throws Exception {
    String email = register();
    JsonNode first = node(login(email));
    JsonNode anotherDevice = node(login(email));
    JsonNode rotated = node(refresh(first, 200));
    mvc.perform(post(AUTH + "/logout").header("Authorization", bearer(first)))
        .andExpect(status().isUnauthorized());
    mvc.perform(post(AUTH + "/logout").header("Authorization", bearer(rotated)))
        .andExpect(status().isNoContent());
    assertUnauthenticated(rotated);
    assertThat(node(refresh(rotated, 401)).path("code").asText()).isEqualTo("SESSION_REVOKED");
    mvc.perform(get(AUTH + "/session").header("Authorization", bearer(anotherDevice)))
        .andExpect(status().isOk());
    assertAudit(UUID.fromString(first.path("session").path("userId").asText()), "MOBILE_LOGOUT", 1);
  }

  @Test
  void webCookieCsrfAndMobileBearerStayIndependentForDifferentActors() throws Exception {
    String webEmail = register();
    var csrf = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    var cookie = (MockHttpSession) csrf.getRequest().getSession(false);
    var web =
        mvc.perform(
                payload("/api/v1/auth/login", Map.of("email", webEmail, "password", PASSWORD))
                    .session(cookie)
                    .header("X-CSRF-TOKEN", node(csrf).path("token").asText()))
            .andExpect(status().isOk())
            .andReturn();
    String webId = node(web).path("userId").asText();

    var mobile = login(register());
    assertThat(mobile.getRequest().getSession(false)).isNull();
    var tokens = node(mobile);
    mvc.perform(get(AUTH + "/session").session(cookie)).andExpect(status().isUnauthorized());
    mvc.perform(get(AUTH + "/session").session(cookie).header("Authorization", bearer(tokens)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.userId").value(tokens.path("session").path("userId").asText()));

    var funding = Map.of("amount", "100000", "currency", "VND");
    mvc.perform(
            payload("/api/v1/demo-fundings", funding)
                .session(cookie)
                .header("Idempotency-Key", UUID.randomUUID()))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("CSRF_INVALID"));
    mvc.perform(
            payload("/api/v1/demo-fundings", funding)
                .session(cookie)
                .header("Idempotency-Key", UUID.randomUUID())
                .header("Authorization", "Bearer invalid"))
        .andExpect(status().isUnauthorized());
    mvc.perform(
            payload("/api/v1/demo-fundings", funding)
                .session(cookie)
                .header("Idempotency-Key", UUID.randomUUID())
                .header("Authorization", bearer(tokens)))
        .andExpect(status().isCreated());
    mvc.perform(get("/api/v1/auth/session").session(cookie))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.userId").value(webId));
    var csrfAfter =
        mvc.perform(get("/api/v1/auth/csrf").session(cookie))
            .andExpect(status().isOk())
            .andReturn();
    mvc.perform(
            payload("/api/v1/demo-fundings", funding)
                .session(cookie)
                .header("Idempotency-Key", UUID.randomUUID())
                .header("X-CSRF-TOKEN", node(csrfAfter).path("token").asText()))
        .andExpect(status().isCreated());
    mvc.perform(post(AUTH + "/logout").session(cookie).header("Authorization", bearer(tokens)))
        .andExpect(status().isNoContent());
    mvc.perform(get("/api/v1/auth/session").session(cookie)).andExpect(status().isOk());
  }

  @Test
  void validMobileAdminCannotAccessConsole() throws Exception {
    String email = register();
    var before = node(login(email));
    UUID actor = UUID.fromString(before.path("session").path("userId").asText());
    var owner =
        new JdbcTemplate(
            new DriverManagerDataSource(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword()));
    owner.update("INSERT INTO user_roles(user_id, role) VALUES (?, 'ADMIN')", actor);
    var admin = node(login(email));
    assertThat(admin.path("session").path("roles").toString()).contains("ADMIN");
    mvc.perform(get("/api/v1/console/access").header("Authorization", bearer(admin)))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
  }

  @Test
  void mobileBusinessKeepsMerchantOwnershipAndWebCsrfAcrossCreatePayAndRefund() throws Exception {
    String email = register();
    JsonNode ownerSession = node(login(email));
    var ownerActor =
        new ActorPrincipal(
            UUID.fromString(ownerSession.path("session").path("userId").asText()),
            email,
            "",
            List.of("INDIVIDUAL"),
            true);
    String owner = bearer(ownerSession);
    String payer = bearer(node(login(register())));
    String merchant =
        node(mvc.perform(
                    payload("/api/v1/merchants", Map.of("displayName", "M5 Test Shop"))
                        .with(user(ownerActor))
                        .with(csrf()))
                .andExpect(status().isCreated())
                .andReturn())
            .path("id")
            .asText();
    String business = "/api/v1/merchants/" + merchant;
    String requests = business + "/payment-requests";
    UUID key = UUID.randomUUID();
    var request =
        Map.of(
            "amount",
            "40000",
            "currency",
            "VND",
            "description",
            "Mobile QR order",
            "expiryMinutes",
            30);

    mvc.perform(get("/api/v1/merchants/me").header("Authorization", owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(merchant));
    mvc.perform(get("/api/v1/merchants/me").header("Authorization", payer))
        .andExpect(status().isNotFound());
    mvc.perform(post("/api/v1/merchants").header("Authorization", payer))
        .andExpect(status().isForbidden());
    mvc.perform(payload(requests, request).with(user(ownerActor)).header("Idempotency-Key", key))
        .andExpect(status().isForbidden())
        .andExpect(jsonPath("$.code").value("CSRF_INVALID"));
    mvc.perform(
            payload(requests, request)
                .header("Authorization", payer)
                .header("Idempotency-Key", key))
        .andExpect(status().isNotFound());

    var created =
        node(
            mvc.perform(
                    payload(requests, request)
                        .header("Authorization", owner)
                        .header("Idempotency-Key", key))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andReturn());
    String id = created.path("id").asText();
    mvc.perform(get(requests + "/by-key/" + key).header("Authorization", owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(id));
    for (String path :
        List.of(
            requests,
            requests + "/" + id,
            requests + "/by-key/" + key,
            business + "/wallet",
            business + "/payments/summary",
            business + "/refunds")) {
      mvc.perform(get(path).header("Authorization", payer)).andExpect(status().isNotFound());
    }
    mvc.perform(post(requests + "/" + id + "/cancel").header("Authorization", payer))
        .andExpect(status().isNotFound());
    mvc.perform(
            payload("/api/v1/demo-fundings", Map.of("amount", "100000", "currency", "VND"))
                .header("Authorization", payer)
                .header("Idempotency-Key", UUID.randomUUID()))
        .andExpect(status().isCreated());
    var capture =
        node(
            mvc.perform(
                    payload(
                            "/api/v1/checkout/" + created.path("publicRef").asText() + "/pay",
                            Map.of("amount", "40000", "currency", "VND"))
                        .header("Authorization", payer)
                        .header("Idempotency-Key", UUID.randomUUID()))
                .andExpect(status().isCreated())
                .andReturn());
    String paymentId = capture.path("result").path("paymentId").asText();
    String refundPath = business + "/payments/" + paymentId + "/refunds";
    UUID refundKey = UUID.randomUUID();
    var refund = Map.of("amount", "15000", "currency", "VND");
    mvc.perform(
            payload(refundPath, refund)
                .header("Authorization", payer)
                .header("Idempotency-Key", refundKey))
        .andExpect(status().isNotFound());
    String refundId =
        node(mvc.perform(
                    payload(refundPath, refund)
                        .header("Authorization", owner)
                        .header("Idempotency-Key", refundKey))
                .andExpect(status().isCreated())
                .andReturn())
            .path("resourceId")
            .asText();
    mvc.perform(
            payload(refundPath, refund)
                .header("Authorization", owner)
                .header("Idempotency-Key", refundKey))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.resourceId").value(refundId));
    mvc.perform(get(business + "/refunds/" + refundId).header("Authorization", owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.amount").value("15000"));
    mvc.perform(get(requests + "/" + id).header("Authorization", owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("PAID"))
        .andExpect(jsonPath("$.payment.refundableAmount").value("25000"));
  }

  @Test
  void mobileBankOperationsAreOwnedAndProviderCallbacksStaySeparate() throws Exception {
    String owner = bearer(node(login(register())));
    String other = bearer(node(login(register())));
    UUID key = UUID.randomUUID();
    String bank = "/api/v1/mock-bank";
    var input =
        Map.of(
            "bankCode",
            "DEMO_BANK_A",
            "accountLabel",
            "M4 test",
            "amount",
            "100000",
            "currency",
            "VND");

    mvc.perform(get(bank + "/capabilities").header("Authorization", owner))
        .andExpect(status().isOk());
    String id =
        node(mvc.perform(
                    payload(bank + "/deposits", input)
                        .header("Authorization", owner)
                        .header("Idempotency-Key", key))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andReturn())
            .path("operationId")
            .asText();
    String lookup = bank + "/operations/by-command/MOCK_DEPOSIT/" + key;
    mvc.perform(get(lookup).header("Authorization", owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.operationId").value(id));
    mvc.perform(get(lookup).header("Authorization", other)).andExpect(status().isNotFound());
    mvc.perform(get(bank + "/operations/" + id).header("Authorization", other))
        .andExpect(status().isNotFound());
    mvc.perform(post(bank + "/callbacks").header("Authorization", owner))
        .andExpect(status().isForbidden());
  }

  @Test
  void mobileNotificationAccessRequiresPersonalAudience() throws Exception {
    String email = register();
    String owner = bearer(node(login(email)));
    String other = bearer(node(login(register())));
    UUID actor = db.queryForObject("SELECT id FROM users WHERE email=?", UUID.class, email);
    UUID personal = publishNotification(NotificationTarget.personal(actor));
    UUID business = publishNotification(NotificationTarget.business(actor, UUID.randomUUID()));
    String inbox = "/api/v1/notifications";

    mvc.perform(get(inbox).header("Authorization", owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(personal.toString()));
    for (String path : List.of(inbox, inbox + "/unread-count")) {
      mvc.perform(get(path).param("workspace", "BUSINESS").header("Authorization", owner))
          .andExpect(status().isForbidden());
    }
    mvc.perform(post(inbox + "/" + personal + "/read").header("Authorization", other))
        .andExpect(status().isNotFound());
    mvc.perform(post(inbox + "/" + business + "/read").header("Authorization", owner))
        .andExpect(status().isNotFound());
    mvc.perform(post(inbox + "/" + personal + "/read").header("Authorization", owner))
        .andExpect(status().isNoContent());
    mvc.perform(get(inbox + "/unread-count").header("Authorization", owner))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.count").value(0));
  }

  private UUID publishNotification(NotificationTarget target) {
    UUID op = UUID.randomUUID();
    UUID event =
        transactions.execute(
            ignored ->
                events.append(
                    new EventDraft(
                        "payment.succeeded",
                        "PAYMENT",
                        op,
                        1,
                        START,
                        1,
                        Map.of("operationId", op, "amount", "1000", "currency", "VND"),
                        List.of(target),
                        null)));
    for (var delivery = outbox.claim("IN_APP");
        delivery.isPresent();
        delivery = outbox.claim("IN_APP")) {
      notifications.process(delivery.orElseThrow());
    }
    return db.queryForObject("SELECT id FROM notifications WHERE event_id=?", UUID.class, event);
  }

  @Test
  void idleDeadlineMovesOnActivityAndAbsoluteDeadlineCapsRotation() throws Exception {
    String email = register();
    JsonNode pair = node(login(email));
    now.set(START.plus(Duration.ofMinutes(14)));
    mvc.perform(get(AUTH + "/session").header("Authorization", bearer(pair)))
        .andExpect(status().isOk());
    now.set(START.plus(Duration.ofMinutes(31)));
    pair = node(refresh(pair, 200));
    now.set(START.plus(Duration.ofMinutes(61)));
    assertThat(node(refresh(pair, 401)).path("code").asText()).isEqualTo("SESSION_EXPIRED");

    now.set(START);
    pair = node(login(email));
    for (int elapsed = 20; elapsed < 480; elapsed += 20) {
      now.set(START.plus(Duration.ofMinutes(elapsed)));
      pair = node(refresh(pair, 200));
    }
    now.set(START.plus(Duration.ofMinutes(475)));
    pair = node(refresh(pair, 200));
    assertThat(Instant.parse(pair.path("accessExpiresAt").asText()))
        .isEqualTo(START.plus(Duration.ofHours(8)));
    now.set(START.plus(Duration.ofHours(8)));
    assertUnauthenticated(pair);
    assertThat(node(refresh(pair, 401)).path("code").asText()).isEqualTo("SESSION_EXPIRED");
  }

  @Test
  void sharesLoginThrottleWithWebAndLimitsRefreshSeparately() throws Exception {
    String email = register();
    for (int attempt = 0; attempt < 5; attempt++) {
      mvc.perform(
              payload(
                  AUTH + "/login",
                  Map.of(
                      "email",
                      email,
                      "password",
                      "wrong",
                      "deviceLabel",
                      "test phone",
                      "platform",
                      "ANDROID")))
          .andExpect(status().isUnauthorized());
    }
    var csrf = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
    mvc.perform(
            payload("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD))
                .session((MockHttpSession) csrf.getRequest().getSession(false))
                .header("X-CSRF-TOKEN", node(csrf).path("token").asText()))
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("LOGIN_THROTTLED"));
    var invalid = payload(AUTH + "/refresh", Map.of("refreshToken", "nxm_rt_" + "a".repeat(43)));
    for (int attempt = 0; attempt < 5; attempt++) {
      mvc.perform(invalid).andExpect(status().isUnauthorized());
    }
    mvc.perform(invalid)
        .andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
    login(register());
  }

  private String register() throws Exception {
    String email = UUID.randomUUID() + "@example.test";
    mvc.perform(
            payload(
                AUTH + "/register",
                Map.of("email", email, "password", PASSWORD, "displayName", "Mobile demo")))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.walletId").isString());
    return email;
  }

  private MvcResult login(String email) throws Exception {
    return mvc.perform(
            payload(
                AUTH + "/login",
                Map.of(
                    "email",
                    email,
                    "password",
                    PASSWORD,
                    "deviceLabel",
                    "test phone",
                    "platform",
                    "ANDROID")))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andReturn();
  }

  private MvcResult refresh(JsonNode tokens, int expected) throws Exception {
    return mvc.perform(refreshRequest(tokens)).andExpect(status().is(expected)).andReturn();
  }

  private MockHttpServletRequestBuilder refreshRequest(JsonNode tokens) throws Exception {
    return payload(AUTH + "/refresh", Map.of("refreshToken", refreshToken(tokens)));
  }

  private void assertUnauthenticated(JsonNode tokens) throws Exception {
    mvc.perform(get(AUTH + "/session").header("Authorization", bearer(tokens)))
        .andExpect(status().isUnauthorized());
  }

  private void assertAudit(UUID actor, String action, int expected) {
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM audit_events WHERE actor_id = ? AND action = ?",
                Integer.class,
                actor,
                action))
        .isEqualTo(expected);
  }

  private static String refreshToken(JsonNode tokens) {
    return tokens.path("refreshToken").asText();
  }

  private static String access(JsonNode tokens) {
    return tokens.path("accessToken").asText();
  }

  private static String bearer(JsonNode tokens) {
    return "Bearer " + access(tokens);
  }

  private JsonNode node(MvcResult result) throws Exception {
    return json.readTree(result.getResponse().getContentAsByteArray());
  }

  private MockHttpServletRequestBuilder payload(String path, Object body) throws Exception {
    return post(path).contentType("application/json").content(json.writeValueAsBytes(body));
  }
}
