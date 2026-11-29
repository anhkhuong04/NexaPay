package vn.nexapay.mockbank;

import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ApiErrors;

@RestController
@RequestMapping("/api/v1/mock-bank")
public class MockBankCallbackController {
  private final MockBankCallbackService service;
  private final ApiErrors errors;

  public MockBankCallbackController(MockBankCallbackService service, ApiErrors errors) {
    this.service = service;
    this.errors = errors;
  }

  @PostMapping("/callbacks")
  ResponseEntity<?> receive(
      @RequestHeader(value = "X-MockBank-Event-Id", required = false) String eventId,
      @RequestHeader(value = "X-MockBank-Timestamp", required = false) String timestamp,
      @RequestHeader(value = "X-MockBank-Signature", required = false) String signature,
      @RequestBody(required = false) byte[] rawBody,
      HttpServletRequest request) {
    String correlationId = (String) request.getAttribute("correlationId");
    var result = service.receiveHttp(eventId, timestamp, signature, rawBody, correlationId);
    if (result.httpStatus() >= 400) {
      return errors.response(
          request, result.httpStatus(), result.errorCode(), result.errorMessage(), Map.of());
    }
    var body = new LinkedHashMap<String, Object>();
    body.put("accepted", result.accepted());
    body.put("applied", result.applied());
    body.put("duplicate", result.duplicate());
    body.put("status", result.status());
    return ResponseEntity.status(result.httpStatus()).body(body);
  }
}
