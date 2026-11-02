package vn.nexapay.administration;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ActorPrincipal;

@RestController
@RequestMapping("/api/v1/console/users")
public class ConsoleUserController {
  private final ConsoleUsers users;

  public ConsoleUserController(ConsoleUsers users) {
    this.users = users;
  }

  @GetMapping
  ConsoleUsers.Page list(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String walletStatus,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      HttpServletRequest request) {
    return users.list(
        actor.id(),
        q,
        status,
        walletStatus,
        limit,
        cursor,
        (String) request.getAttribute("correlationId"));
  }

  @GetMapping("/{id}")
  ConsoleUsers.Detail detail(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable UUID id,
      HttpServletRequest request) {
    return users.detail(actor.id(), id, (String) request.getAttribute("correlationId"));
  }
}
