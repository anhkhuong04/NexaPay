package vn.nexapay.mockbank;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ActorPrincipal;

@RestController
@RequestMapping("/api/v1/console/mock-bank")
public class MockBankConsoleController {
  @JsonIgnoreProperties(ignoreUnknown = false)
  public record ReconcileInput(String reason) {}

  private final MockBankQueries queries;
  private final MockBankReconcileService reconcileService;

  public MockBankConsoleController(
      MockBankQueries queries, MockBankReconcileService reconcileService) {
    this.queries = queries;
    this.reconcileService = reconcileService;
  }

  @GetMapping("/operations")
  MockBankQueries.Page list(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(required = false) String type,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) UUID walletId,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      HttpServletRequest request) {
    return queries.listConsole(
        actor.id(),
        type,
        status,
        walletId,
        limit,
        cursor,
        (String) request.getAttribute("correlationId"));
  }

  @GetMapping("/operations/{id}")
  MockBankQueries.ConsoleDetail detail(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable UUID id,
      HttpServletRequest request) {
    return queries.detailConsole(actor.id(), id, (String) request.getAttribute("correlationId"));
  }

  @PostMapping("/operations/{id}/reconcile")
  MockBankQueries.ConsoleDetail reconcile(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable UUID id,
      @RequestBody ReconcileInput input,
      HttpServletRequest request) {
    return reconcileService.reconcile(
        actor.id(),
        id,
        input == null ? null : input.reason(),
        (String) request.getAttribute("correlationId"));
  }
}
