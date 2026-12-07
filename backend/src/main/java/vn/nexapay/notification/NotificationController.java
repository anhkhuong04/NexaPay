package vn.nexapay.notification;

import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.identity.MobileBearerAuthenticationFilter;
import vn.nexapay.shared.ActorPrincipal;
import vn.nexapay.shared.ApiFailure;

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
      Authentication authentication,
      @RequestParam(defaultValue = "PERSONAL") String workspace,
      @RequestParam(required = false) UUID merchantId,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      @RequestParam(required = false) Boolean unread) {
    requireWorkspace(authentication, workspace);
    return queries.list(actor.id(), workspace, merchantId, limit, cursor, unread);
  }

  @GetMapping("/unread-count")
  Map<String, Long> unread(
      @AuthenticationPrincipal ActorPrincipal actor,
      Authentication authentication,
      @RequestParam(defaultValue = "PERSONAL") String workspace,
      @RequestParam(required = false) UUID merchantId) {
    requireWorkspace(authentication, workspace);
    return Map.of("count", queries.unread(actor.id(), workspace, merchantId));
  }

  @PostMapping("/{id}/read")
  ResponseEntity<Void> read(
      @AuthenticationPrincipal ActorPrincipal actor,
      Authentication authentication,
      @PathVariable UUID id) {
    queries.markRead(
        actor.id(), id, MobileBearerAuthenticationFilter.authenticatedMobile(authentication));
    return ResponseEntity.noContent().build();
  }

  private static void requireWorkspace(Authentication authentication, String workspace) {
    if (MobileBearerAuthenticationFilter.authenticatedMobile(authentication)
        && !"PERSONAL".equals(workspace))
      throw new ApiFailure(
          403, "ACCESS_DENIED", "Mobile notifications require the personal workspace.");
  }
}
