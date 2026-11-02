package vn.nexapay.notification;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ActorPrincipal;

@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {
  private final NotificationQueries queries;

  public NotificationController(NotificationQueries queries) {
    this.queries = queries;
  }

  @GetMapping
  NotificationQueries.Page list(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(defaultValue = "PERSONAL") String workspace,
      @RequestParam(required = false) UUID merchantId,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      @RequestParam(required = false) Boolean unread) {
    return queries.list(actor.id(), workspace, merchantId, limit, cursor, unread);
  }

  @GetMapping("/unread-count")
  Map<String, Long> unread(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(defaultValue = "PERSONAL") String workspace,
      @RequestParam(required = false) UUID merchantId) {
    return Map.of("count", queries.unread(actor.id(), workspace, merchantId));
  }

  @PostMapping("/{id}/read")
  ResponseEntity<Void> read(@AuthenticationPrincipal ActorPrincipal actor, @PathVariable UUID id) {
    queries.markRead(actor.id(), id);
    return ResponseEntity.noContent().build();
  }
}
