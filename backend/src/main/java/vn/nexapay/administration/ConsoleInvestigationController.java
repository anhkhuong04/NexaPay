package vn.nexapay.administration;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.audit.AuditQueries;
import vn.nexapay.shared.ActorPrincipal;

@RestController
@RequestMapping("/api/v1/console")
public class ConsoleInvestigationController {
  private final InvestigationService service;
  private final ConsoleReconciliation reconciliation;

  public ConsoleInvestigationController(
      InvestigationService service, ConsoleReconciliation reconciliation) {
    this.service = service;
    this.reconciliation = reconciliation;
  }

  @GetMapping("/reconciliation")
  ConsoleReconciliation.Snapshot reconcile(@AuthenticationPrincipal ActorPrincipal actor) {
    return reconciliation.snapshot(actor.id());
  }

  @GetMapping("/transactions")
  InvestigationService.Page list(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(required = false) String operationType,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to,
      @RequestParam(required = false) UUID accountId,
      @RequestParam(required = false) UUID transactionId,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      HttpServletRequest req) {
    return service.list(
        actor.id(),
        operationType,
        status,
        from,
        to,
        accountId,
        transactionId,
        limit,
        cursor,
        (String) req.getAttribute("correlationId"));
  }

  @GetMapping("/transactions/{type}/{id}")
  InvestigationService.Detail detail(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable String type,
      @PathVariable UUID id,
      HttpServletRequest req) {
    return service.detail(actor.id(), type, id, (String) req.getAttribute("correlationId"));
  }

  @GetMapping("/overview")
  InvestigationService.Overview overview(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to,
      HttpServletRequest req) {
    return service.overview(actor.id(), from, to, (String) req.getAttribute("correlationId"));
  }

  @GetMapping("/audit")
  AuditQueries.Page audit(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(required = false) UUID actorId,
      @RequestParam(required = false) String action,
      @RequestParam(required = false) UUID resourceId,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor,
      HttpServletRequest req) {
    return service.audit(
        actor.id(),
        actorId,
        action,
        resourceId,
        from,
        to,
        limit,
        cursor,
        (String) req.getAttribute("correlationId"));
  }
}
