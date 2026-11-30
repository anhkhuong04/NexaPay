package vn.nexapay.payment;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ApiFailure;
import vn.nexapay.shared.SandboxMerchant;

@RestController
@RequestMapping("/api/v1/sandbox")
public class SandboxCheckoutController {
  record CheckoutInput(
      @NotNull UUID externalOrderId,
      @NotNull @Pattern(regexp = "[1-9][0-9]{0,8}") String amount,
      @NotNull @Pattern(regexp = "VND") String currency,
      @NotNull @Size(max = 560) String description) {}

  private final SandboxMerchant merchant;
  private final SandboxCheckout checkout;

  public SandboxCheckoutController(SandboxMerchant merchant, SandboxCheckout checkout) {
    this.merchant = merchant;
    this.checkout = checkout;
  }

  @PostMapping("/checkouts")
  SandboxCheckout.Session create(
      @RequestHeader(value = "Authorization", required = false) String authorization,
      @RequestHeader("Idempotency-Key") String key,
      @Valid @RequestBody CheckoutInput input,
      HttpServletRequest request) {
    merchant.authenticate(authorization);
    if (!PaymentInput.key(key).equals(input.externalOrderId()))
      throw new ApiFailure(400, "INVALID_ORDER_KEY", "Idempotency-Key phải khớp mã đơn.");
    var intent =
        new PaymentInput.Create(input.amount(), input.currency(), input.description(), null);
    return checkout.create(input.externalOrderId(), intent.canonical(), correlation(request));
  }

  @GetMapping("/checkouts/{orderId}")
  SandboxCheckout.Session read(
      @RequestHeader(value = "Authorization", required = false) String authorization,
      @PathVariable UUID orderId,
      HttpServletRequest request) {
    merchant.authenticate(authorization);
    return checkout.read(orderId, correlation(request));
  }

  @GetMapping("/payments/{paymentId}")
  SandboxCheckout.Capture capture(
      @RequestHeader(value = "Authorization", required = false) String authorization,
      @PathVariable UUID paymentId) {
    merchant.authenticate(authorization);
    return checkout.capture(paymentId);
  }

  private static String correlation(HttpServletRequest request) {
    return (String) request.getAttribute("correlationId");
  }
}
