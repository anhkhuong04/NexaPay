package vn.nexapay.mockbank;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.*;

@RestController
@RequestMapping("/api/v1/mock-bank")
public class MockBankController {
  @JsonIgnoreProperties(ignoreUnknown = false)
  public record SubmitInput(
      @NotNull String bankCode,
      @NotNull @Size(max = 240) String accountLabel,
      @NotNull @Pattern(regexp = "[1-9][0-9]{0,8}") String amount,
      @NotNull @Pattern(regexp = "VND") String currency,
      @Size(max = 40) String simulationScenario) {}

  private final MockBankPolicy policy;
  private final MockBankAcceptance acceptance;
  private final MockBankQueries queries;

  public MockBankController(
      MockBankPolicy policy, MockBankAcceptance acceptance, MockBankQueries queries) {
    this.policy = policy;
    this.acceptance = acceptance;
    this.queries = queries;
  }

  @GetMapping("/capabilities")
  MockBankPolicy.Capabilities capabilities(@AuthenticationPrincipal ActorPrincipal actor) {
    return policy.capabilities();
  }

  @PostMapping("/deposits")
  ResponseEntity<MockBankAcceptance.Acceptance> deposit(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestHeader("Idempotency-Key") String rawKey,
      @Valid @RequestBody SubmitInput input,
      HttpServletRequest request) {
    UUID key = parseCommandKey(rawKey);
    var intent =
        policy.canonicalize(
            input.bankCode(),
            input.accountLabel(),
            input.amount(),
            input.currency(),
            input.simulationScenario());
    var result =
        acceptance.submitDeposit(
            actor.id(), key, intent, (String) request.getAttribute("correlationId"));
    return ResponseEntity.status(result.originalHttpStatus()).body(result);
  }

  @PostMapping("/withdrawals")
  ResponseEntity<MockBankAcceptance.Acceptance> withdraw(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestHeader("Idempotency-Key") String rawKey,
      @Valid @RequestBody SubmitInput input,
      HttpServletRequest request) {
    UUID key = parseCommandKey(rawKey);
    var intent =
        policy.canonicalize(
            input.bankCode(),
            input.accountLabel(),
            input.amount(),
            input.currency(),
            input.simulationScenario());
    var result =
        acceptance.submitWithdrawal(
            actor.id(), key, intent, (String) request.getAttribute("correlationId"));
    return ResponseEntity.status(result.originalHttpStatus()).body(result);
  }

  @GetMapping("/operations")
  MockBankQueries.Page list(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(required = false) String type,
      @RequestParam(required = false) String status,
      @RequestParam(defaultValue = "20") int limit,
      @RequestParam(required = false) String cursor) {
    return queries.listOwned(actor.id(), type, status, limit, cursor);
  }

  @GetMapping("/operations/{id}")
  MockBankQueries.OperationView detail(
      @AuthenticationPrincipal ActorPrincipal actor, @PathVariable UUID id) {
    return queries.getOwned(actor.id(), id);
  }

  @GetMapping("/operations/by-command/{type}/{commandKey}")
  MockBankQueries.OperationView byCommand(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable String type,
      @PathVariable UUID commandKey) {
    return queries.getOwnedByCommand(actor.id(), type, commandKey);
  }

  private static UUID parseCommandKey(String raw) {
    try {
      UUID key = UUID.fromString(raw);
      if (!key.toString().equalsIgnoreCase(raw)) throw new IllegalArgumentException();
      return key;
    } catch (IllegalArgumentException e) {
      throw new ApiFailure(400, "INVALID_IDEMPOTENCY_KEY", "Mã thao tác cần đúng định dạng UUID.");
    }
  }
}
