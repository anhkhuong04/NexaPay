package vn.nexapay.notification.webhook;

import jakarta.annotation.PreDestroy;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import vn.nexapay.notification.OutboxStore;
import vn.nexapay.shared.SandboxMerchant;

@Service
@ConditionalOnProperty(name = "nexapay.webhook.enabled", havingValue = "true")
public class WebhookTransport {
  public record Outcome(boolean success, Integer httpStatus, String errorCode) {}

  private final WebhookPolicy policy;
  private final WebhookSigner signer;
  private final SandboxMerchant sandbox;
  private final HttpClient client =
      HttpClient.newBuilder()
          .connectTimeout(Duration.ofSeconds(5))
          .followRedirects(HttpClient.Redirect.NEVER)
          .build();

  public WebhookTransport(WebhookPolicy policy, WebhookSigner signer, SandboxMerchant sandbox) {
    this.policy = policy;
    this.signer = signer;
    this.sandbox = sandbox;
  }

  @Transactional(propagation = Propagation.NEVER)
  public Outcome send(OutboxStore.Lease lease) {
    if (!lease.consumer().equals("WEBHOOK"))
      return new Outcome(false, null, "INVALID_DELIVERY_CHANNEL");
    if (!sandbox.deliversToConfiguredMerchant(lease.merchantId()))
      return new Outcome(false, null, "DESTINATION_BLOCKED");
    java.net.URI target;
    try {
      target = policy.destination(lease.destinationKey());
    } catch (IllegalArgumentException ex) {
      return new Outcome(false, null, "DESTINATION_BLOCKED");
    }
    byte[] body = lease.payload().getBytes(StandardCharsets.UTF_8);
    String timestamp = signer.timestamp();
    var request =
        HttpRequest.newBuilder(target)
            .timeout(Duration.ofSeconds(5))
            .header("Content-Type", "application/json")
            .header("X-NexaPay-Event-Id", lease.eventId().toString())
            .header("X-NexaPay-Timestamp", timestamp)
            .header("X-NexaPay-Signature", signer.sign(timestamp, body))
            .POST(HttpRequest.BodyPublishers.ofByteArray(body))
            .build();
    CompletableFuture<HttpResponse<Void>> task =
        client.sendAsync(request, HttpResponse.BodyHandlers.discarding());
    try {
      int status = task.get(5, TimeUnit.SECONDS).statusCode();
      return new Outcome(
          status >= 200 && status < 300,
          status,
          status >= 200 && status < 300 ? null : "HTTP_" + (status / 100) + "XX");
    } catch (TimeoutException ex) {
      return new Outcome(false, null, "NETWORK_TIMEOUT");
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
      return new Outcome(false, null, "NETWORK_INTERRUPTED");
    } catch (ExecutionException ex) {
      Throwable cause = ex.getCause();
      while (cause instanceof CompletionException && cause.getCause() != null)
        cause = cause.getCause();
      return new Outcome(
          false,
          null,
          cause instanceof HttpTimeoutException ? "NETWORK_TIMEOUT" : "NETWORK_UNAVAILABLE");
    } finally {
      if (!task.isDone()) task.cancel(true);
    }
  }

  @PreDestroy
  public void close() {
    client.shutdownNow();
  }
}
