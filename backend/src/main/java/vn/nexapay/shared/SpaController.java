package vn.nexapay.shared;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class SpaController {
  @GetMapping({
    "/",
    "/auth/sign-in",
    "/auth/sign-up",
    "/pay/{ref}",
    "/business/payment-requests",
    "/business/payment-requests/new",
    "/business/payment-requests/{id}",
    "/business/transactions",
    "/business/payments/{id}/refund",
    "/business/refunds",
    "/business/refunds/{id}",
    "/business/onboarding",
    "/business/overview",
    "/business/settings",
    "/console/users",
    "/console/deliveries",
    "/console/overview",
    "/console/reconciliation",
    "/console/transactions",
    "/console/transactions/{type}/{id}",
    "/console/audit",
    "/console/deliveries/{id}",
    "/console/mock-bank",
    "/console/mock-bank/{id}",
    "/business/webhook-deliveries",
    "/business/webhook-deliveries/{id}",
    "/console/users/{id}",
    "/app/notifications",
    "/business/notifications",
    "/app/overview",
    "/app/profile",
    "/app/add-demo-funds",
    "/app/deposit",
    "/app/withdraw",
    "/app/mock-bank/operations/{id}",
    "/app/commands",
    "/app/send",
    "/app/transactions",
    "/app/transactions/{type}/{id}"
  })
  String shell() {
    return "forward:/index.html";
  }
}
