package vn.nexapay.notification;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ActorPrincipal;

@RestController
public class DeliveryController {
  private final DeliveryQueries queries;
  private final DeliveryOperations operations;

  public DeliveryController(DeliveryQueries queries, DeliveryOperations operations) {
    this.queries = queries;
    this.operations = operations;
  }

  @GetMapping({"/api/v1/console/deliveries", "/api/v1/merchants/{merchant}/deliveries"})
  DeliveryQueries.Page list(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable(required = false) UUID merchant,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String channel,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      HttpServletRequest request) {
    return queries.list(
        actor.id(),
        merchant,
        status,
        channel,
        limit,
        cursor,
        (String) request.getAttribute("correlationId"));
  }

  @GetMapping({"/api/v1/console/deliveries/{id}", "/api/v1/merchants/{merchant}/deliveries/{id}"})
  DeliveryQueries.View detail(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable(required = false) UUID merchant,
      @PathVariable UUID id,
      HttpServletRequest request) {
    return queries.detail(actor.id(), merchant, id, (String) request.getAttribute("correlationId"));
  }

  @GetMapping({
    "/api/v1/console/deliveries/{id}/attempts",
    "/api/v1/merchants/{merchant}/deliveries/{id}/attempts"
  })
  DeliveryQueries.Attempts attempts(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable(required = false) UUID merchant,
      @PathVariable UUID id,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      HttpServletRequest request) {
    return queries.attempts(
        actor.id(), merchant, id, limit, cursor, (String) request.getAttribute("correlationId"));
  }

  public record Retry(String reason) {}

  @PostMapping("/api/v1/console/deliveries/{id}/retry")
  DeliveryQueries.View retry(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable UUID id,
      @RequestBody Retry body,
      HttpServletRequest request) {
    return operations.retry(
        actor.id(), id, body.reason(), (String) request.getAttribute("correlationId"));
  }
}
