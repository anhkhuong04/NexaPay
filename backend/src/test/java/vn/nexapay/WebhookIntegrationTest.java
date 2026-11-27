package vn.nexapay;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.sun.net.httpserver.HttpServer;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.*;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import vn.nexapay.notification.OutboxStore;
import vn.nexapay.notification.webhook.*;

@SpringBootTest(
    properties = {
      "nexapay.webhook.enabled=true",
      "nexapay.webhook.secret=test-only-nexapay-hmac-key-with-32-bytes"
    })
@Import(WebhookIntegrationTest.TimeConfig.class)
class WebhookIntegrationTest extends P1bIntegrationSupport {
  static final HttpServer server;
  static final ExecutorService executor =
      Executors.newFixedThreadPool(
          2,
          r -> {
            var t = new Thread(r, "webhook-test-receiver");
            t.setDaemon(true);
            return t;
          });
  static final AtomicReference<MockMvc> receiver = new AtomicReference<>();
  static final AtomicInteger forcedStatus = new AtomicInteger(200),
      redirectHits = new AtomicInteger();

  record Seen(String body, String timestamp, String signature, String eventId) {}

  static final List<Seen> seen = new CopyOnWriteArrayList<>();
  static final AtomicReference<CountDownLatch> stall = new AtomicReference<>();

  static {
    try {
      server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
      server.setExecutor(executor);
      server.createContext(
          "/forbidden",
          exchange -> {
            redirectHits.incrementAndGet();
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
          });
      server.createContext(
          "/api/v1/demo-webhooks/events",
          exchange -> {
            try {
              String
                  body =
                      new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                  stamp = exchange.getRequestHeaders().getFirst("X-NexaPay-Timestamp"),
                  signature = exchange.getRequestHeaders().getFirst("X-NexaPay-Signature"),
                  id = exchange.getRequestHeaders().getFirst("X-NexaPay-Event-Id");
              seen.add(new Seen(body, stamp, signature, id));
              var latch = stall.get();
              if (latch != null) latch.await(10, TimeUnit.SECONDS);
              int status = forcedStatus.get();
              if (status == 303)
                exchange
                    .getResponseHeaders()
                    .set(
                        "Location",
                        "http://127.0.0.1:" + server.getAddress().getPort() + "/forbidden");
              if (status == 200)
                status =
                    receiver
                        .get()
                        .perform(
                            post("/api/v1/demo-webhooks/events")
                                .contentType("application/json")
                                .header("X-NexaPay-Timestamp", stamp)
                                .header("X-NexaPay-Signature", signature)
                                .header("X-NexaPay-Event-Id", id)
                                .content(body.getBytes(StandardCharsets.UTF_8)))
                        .andReturn()
                        .getResponse()
                        .getStatus();
              exchange.sendResponseHeaders(status, -1);
            } catch (Exception ex) {
              try {
                exchange.sendResponseHeaders(500, -1);
              } catch (Exception ignored) {
              }
            } finally {
              exchange.close();
            }
          });
      server.start();
    } catch (Exception ex) {
      throw new ExceptionInInitializerError(ex);
    }
  }

  @DynamicPropertySource
  static void webhook(DynamicPropertyRegistry registry) {
    String target =
        "http://127.0.0.1:" + server.getAddress().getPort() + "/api/v1/demo-webhooks/events";
    registry.add("nexapay.webhook.target", () -> target);
    registry.add("nexapay.webhook.allowed-targets", () -> target);
  }

  static class TestClock extends Clock {
    private final AtomicReference<Instant> now = new AtomicReference<>(Instant.now());

    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    public Clock withZone(ZoneId zone) {
      return Clock.fixed(instant(), zone);
    }

    public Instant instant() {
      return now.get();
    }

    void reset() {
      now.set(Instant.now());
    }

    void advance() {
      now.updateAndGet(v -> v.plusSeconds(10));
    }
  }

  @TestConfiguration(proxyBeanMethods = false)
  static class TimeConfig {
    @Bean
    @Primary
    TestClock webhookTestClock() {
      return new TestClock();
    }
  }

  @Autowired OutboxStore store;
  @Autowired WebhookTransport transport;
  @Autowired WebhookDispatcher dispatcher;
  @Autowired TestClock clock;

  @BeforeEach
  void setupReceiver() {
    drainOutbox(store, "WEBHOOK");
    receiver.set(mvc);
    forcedStatus.set(200);
    seen.clear();
    redirectHits.set(0);
    clock.reset();
  }

  @AfterEach
  void releaseStall() {
    var latch = stall.getAndSet(null);
    if (latch != null) latch.countDown();
  }

  @AfterAll
  static void stopReceiver() {
    server.stop(0);
    executor.shutdownNow();
  }

  record Fixture(
      vn.nexapay.shared.ActorPrincipal owner,
      UUID merchant,
      UUID payment,
      UUID event,
      UUID delivery) {}

  Fixture fixture() throws Exception {
    var o = actor();
    var m = merchant(o);
    var payer = actor();
    fund(payer);
    var request = create(o, m, "10000");
    var result = pay(payer, request, UUID.randomUUID(), "10000");
    assertThat(result.get("status").asText()).isEqualTo("SUCCEEDED");
    var p = UUID.fromString(result.get("result").get("paymentId").asText());
    var ids =
        db.queryForMap(
            "SELECT e.id AS event,d.id AS delivery FROM outbox_events e JOIN outbox_dispatches d ON d.event_id=e.id WHERE e.aggregate_id=? AND e.type='payment.succeeded' AND d.consumer='WEBHOOK'",
            p);
    return new Fixture(o, m, p, (UUID) ids.get("event"), (UUID) ids.get("delivery"));
  }

  OutboxStore.Lease claim(UUID expected) {
    for (int n = 0; n < 100; n++) {
      var next = store.claim("WEBHOOK");
      assertThat(next).isPresent();
      if (next.orElseThrow().id().equals(expected)) return next.orElseThrow();
      dispatcher.deliver(next.orElseThrow());
    }
    throw new AssertionError("Target delivery not claimed");
  }

  void due(UUID id) {
    owner()
        .update(
            "UPDATE outbox_dispatches SET next_at=clock_timestamp()-interval '1 day' WHERE id=?",
            id);
  }

  @Test
  void realHttpDeliveryCompletesWithoutHoldingDatabaseTransaction() throws Exception {
    var f = fixture();
    var lease = claim(f.delivery());
    dispatcher.deliver(lease);
    assertThat(
            db.queryForObject(
                "SELECT status FROM outbox_dispatches WHERE id=?", String.class, f.delivery()))
        .isEqualTo("COMPLETED");
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM demo_receiver_inbox WHERE event_id=?",
                Integer.class,
                f.event()))
        .isEqualTo(1);
    var tx = new org.springframework.transaction.support.TransactionTemplate(manager);
    assertThatThrownBy(() -> tx.execute(status -> transport.send(lease)))
        .isInstanceOf(org.springframework.transaction.IllegalTransactionStateException.class);
    healthy();
  }

  @Test
  void sendBeforeAckCrashProducesOneReceiverEffectAndFreshTimestamp() throws Exception {
    var f = fixture();
    var first = claim(f.delivery());
    long journals = db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class);
    assertThat(transport.send(first).success()).isTrue();
    var firstRequest = seen.get(seen.size() - 1);
    owner()
        .update(
            "UPDATE outbox_dispatches SET lease_until=clock_timestamp()-interval '1 second' WHERE id=?",
            f.delivery());
    clock.advance();
    var next = claim(f.delivery());
    assertThat(store.complete(first)).isFalse();
    assertThat(transport.send(next).success()).isTrue();
    assertThat(store.complete(next)).isTrue();
    var last = seen.get(seen.size() - 1);
    assertThat(last.body()).isEqualTo(firstRequest.body()).isEqualTo(first.payload());
    assertThat(last.eventId()).isEqualTo(f.event().toString());
    assertThat(last.timestamp()).isNotEqualTo(firstRequest.timestamp());
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM demo_receiver_inbox WHERE event_id=?",
                Integer.class,
                f.event()))
        .isEqualTo(1);
    assertThat(db.queryForObject("SELECT count(*) FROM ledger_transactions", Long.class))
        .isEqualTo(journals);
    healthy();
  }

  @Test
  void eightFailuresEndFailedAndRetainAttempts() throws Exception {
    var f = fixture();
    var lease = claim(f.delivery());
    forcedStatus.set(503);
    dispatcher.deliver(lease);
    assertThat(
            db.queryForObject(
                "SELECT status FROM outbox_dispatches WHERE id=?", String.class, f.delivery()))
        .isEqualTo("RETRY");
    for (int n = 2; n <= 8; n++) {
      due(f.delivery());
      dispatcher.deliver(claim(f.delivery()));
    }
    assertThat(
            db.queryForObject(
                "SELECT status FROM outbox_dispatches WHERE id=?", String.class, f.delivery()))
        .isEqualTo("FAILED");
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM dispatch_attempts WHERE dispatch_id=? AND http_status=503",
                Integer.class,
                f.delivery()))
        .isEqualTo(8);
    assertThat(
            db.queryForObject(
                "SELECT count(*) FROM payments WHERE id=?", Integer.class, f.payment()))
        .isEqualTo(1);
    healthy();
  }

  @Test
  void redirectsAreNotFollowedAndTimeoutIsBounded() throws Exception {
    var f = fixture();
    var lease = claim(f.delivery());
    forcedStatus.set(303);
    var redirect = transport.send(lease);
    assertThat(seen).isNotEmpty();
    assertThat(redirect.success()).isFalse();
    assertThat(redirect.httpStatus()).isEqualTo(303);
    assertThat(redirectHits).hasValue(0);
    forcedStatus.set(200);
    stall.set(new CountDownLatch(1));
    long start = System.nanoTime();
    var timeout = transport.send(lease);
    long millis = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
    assertThat(timeout.success()).isFalse();
    assertThat(timeout.errorCode()).isEqualTo("NETWORK_TIMEOUT");
    assertThat(millis).isBetween(4500L, 7000L);
  }
}
