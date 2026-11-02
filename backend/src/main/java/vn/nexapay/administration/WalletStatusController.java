package vn.nexapay.administration;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ActorPrincipal;

@RestController
@RequestMapping("/api/v1/console/wallets")
public class WalletStatusController {
  private final WalletOperations wallets;

  public WalletStatusController(WalletOperations wallets) {
    this.wallets = wallets;
  }

  public record Change(
      @NotBlank @Pattern(regexp = "ACTIVE|LOCKED") String expectedStatus,
      @NotBlank @Pattern(regexp = "ACTIVE|LOCKED") String status,
      @NotBlank String reason) {}

  @PostMapping("/{id}/status")
  WalletOperations.WalletStatusResult change(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable UUID id,
      @Valid @RequestBody Change change,
      HttpServletRequest request) {
    return wallets.changeStatus(
        actor.id(),
        id,
        change.expectedStatus(),
        change.status(),
        change.reason(),
        (String) request.getAttribute("correlationId"));
  }
}
