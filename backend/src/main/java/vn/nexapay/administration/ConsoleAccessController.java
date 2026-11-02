package vn.nexapay.administration;

import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.identity.AdminAccess;
import vn.nexapay.shared.ActorPrincipal;

@RestController
@RequestMapping("/api/v1/console/access")
public class ConsoleAccessController {
  private final AdminAccess access;

  public ConsoleAccessController(AdminAccess access) {
    this.access = access;
  }

  @GetMapping
  Map<String, Boolean> access(@AuthenticationPrincipal ActorPrincipal actor) {
    access.requireCurrentAdmin(actor.id());
    return Map.of("authorized", true);
  }
}
