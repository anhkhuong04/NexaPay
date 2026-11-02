package vn.nexapay.reporting;

import java.util.UUID;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ActorPrincipal;

@RestController
@RequestMapping("/api/v1")
public class HistoryExportController {
  private final OwnedHistoryExport exports;

  public HistoryExportController(OwnedHistoryExport exports) {
    this.exports = exports;
  }

  @GetMapping("/history/export.csv")
  ResponseEntity<byte[]> personal(
      @AuthenticationPrincipal ActorPrincipal actor,
      @RequestParam(required = false) String type,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to) {
    return response(exports.personal(actor.id(), type, status, from, to));
  }

  @GetMapping("/merchants/{merchant}/payments/export.csv")
  ResponseEntity<byte[]> payments(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable UUID merchant,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to) {
    return response(exports.payments(actor.id(), merchant, from, to));
  }

  @GetMapping("/merchants/{merchant}/refunds/export.csv")
  ResponseEntity<byte[]> refunds(
      @AuthenticationPrincipal ActorPrincipal actor,
      @PathVariable UUID merchant,
      @RequestParam(required = false) String status,
      @RequestParam(required = false) UUID paymentId,
      @RequestParam(required = false) String from,
      @RequestParam(required = false) String to) {
    return response(exports.refunds(actor.id(), merchant, status, paymentId, from, to));
  }

  private static ResponseEntity<byte[]> response(OwnedHistoryExport.CsvDocument doc) {
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + doc.filename() + "\"")
        .cacheControl(CacheControl.noStore())
        .body(doc.content());
  }
}
