package vn.nexapay.mockbank;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.*;
import org.springframework.stereotype.Component;
import vn.nexapay.ledger.AccountLimits;
import vn.nexapay.shared.ApiFailure;

@Component
public class MockBankPolicy {
  public static final long MIN_AMOUNT = 1L;
  public static final long MAX_AMOUNT = 100000000L;
  public static final int MAX_CALLBACK_BYTES = 8192;
  public static final String LOCAL_FALLBACK_SECRET =
      "local-mockbank-callback-secret-change-in-prod-32c";

  public record BankProfile(String code, String name) {}

  public record Capabilities(
      String minAmount,
      String maxAmount,
      String customerBalanceCap,
      long pendingTimeoutSeconds,
      boolean simulationTriggersEnabled,
      List<BankProfile> banks) {}

  public record SubmitIntent(
      String bankCode, String bankName, String accountLabel, long amount, String scenario) {}

  public static final List<BankProfile> BANKS =
      List.of(
          new BankProfile("DEMO_BANK_A", "Demo Bank Alpha (Nội địa mô phỏng)"),
          new BankProfile("DEMO_BANK_B", "Demo Bank Beta (Ngân hàng số mô phỏng)"),
          new BankProfile("DEMO_BANK_C", "Demo Bank Gamma (Thanh toán nhanh mô phỏng)"));

  private static final Map<String, String> BANK_NAMES =
      Map.of(
          "DEMO_BANK_A", "Demo Bank Alpha (Nội địa mô phỏng)",
          "DEMO_BANK_B", "Demo Bank Beta (Ngân hàng số mô phỏng)",
          "DEMO_BANK_C", "Demo Bank Gamma (Thanh toán nhanh mô phỏng)");

  private static final Set<String> SCENARIOS =
      Set.of("SUCCEED", "FAIL_AFTER_ACCEPT", "TIMEOUT", "DUPLICATE_CALLBACK");

  private final byte[] callbackKey;
  private final boolean simulationTriggersEnabled;
  private final long pendingTimeoutSeconds;
  private final boolean workerEnabled;

  public MockBankPolicy(
      Environment environment,
      @Value("${nexapay.mockbank.callback-secret:}") String callbackSecret,
      @Value("${nexapay.mockbank.simulation-triggers-enabled:false}")
          boolean simulationTriggersEnabled,
      @Value("${nexapay.mockbank.pending-timeout-seconds:900}") long pendingTimeoutSeconds,
      @Value("${nexapay.mockbank.worker-enabled:true}") boolean workerEnabled) {
    if (pendingTimeoutSeconds < 1 || pendingTimeoutSeconds > 86400)
      throw new IllegalStateException("Mock bank pending timeout must be 1..86400 seconds");
    String secret = callbackSecret == null ? "" : callbackSecret.strip();
    boolean localOrTest = environment.acceptsProfiles(Profiles.of("local", "test"));
    if (secret.isEmpty() && localOrTest) {
      secret = LOCAL_FALLBACK_SECRET;
    } else if (secret.length() < 32) {
      throw new IllegalStateException(
          "NEXAPAY_MOCKBANK_CALLBACK_SECRET must be at least 32 characters");
    }
    this.callbackKey = secret.getBytes(StandardCharsets.UTF_8);
    this.simulationTriggersEnabled = simulationTriggersEnabled;
    this.pendingTimeoutSeconds = pendingTimeoutSeconds;
    this.workerEnabled = workerEnabled;
  }

  public byte[] callbackKey() {
    return callbackKey.clone();
  }

  public boolean simulationTriggersEnabled() {
    return simulationTriggersEnabled;
  }

  public long pendingTimeoutSeconds() {
    return pendingTimeoutSeconds;
  }

  public boolean workerEnabled() {
    return workerEnabled;
  }

  public String bankName(String code) {
    return BANK_NAMES.getOrDefault(code, code);
  }

  public Capabilities capabilities() {
    return new Capabilities(
        Long.toString(MIN_AMOUNT),
        Long.toString(MAX_AMOUNT),
        Long.toString(AccountLimits.CUSTOMER_MAX),
        pendingTimeoutSeconds,
        simulationTriggersEnabled,
        BANKS);
  }

  public SubmitIntent canonicalize(
      String bankCode, String rawLabel, String rawAmount, String currency, String rawScenario) {
    if (bankCode == null || !BANK_NAMES.containsKey(bankCode))
      throw new ApiFailure(
          400,
          "VALIDATION_ERROR",
          "Ngân hàng mô phỏng không hợp lệ.",
          Map.of("bankCode", "Chọn một ngân hàng mô phỏng hợp lệ"));
    if (!"VND".equals(currency))
      throw new ApiFailure(
          400,
          "VALIDATION_ERROR",
          "Đơn vị tiền tệ chỉ hỗ trợ VND.",
          Map.of("currency", "Chỉ hỗ trợ VND"));
    long amount;
    try {
      amount = Long.parseLong(rawAmount);
    } catch (NumberFormatException ex) {
      amount = -1;
    }
    if (amount < MIN_AMOUNT || amount > MAX_AMOUNT)
      throw new ApiFailure(
          400,
          "VALIDATION_ERROR",
          "Số tiền cần từ 1 đến 100.000.000 VND.",
          Map.of("amount", "Số tiền từ 1 đến 100.000.000"));
    if (rawLabel == null || rawLabel.codePoints().anyMatch(Character::isISOControl))
      throw invalidLabel();
    String label = Normalizer.normalize(rawLabel.strip(), Normalizer.Form.NFC);
    if (label.isEmpty() || label.codePointCount(0, label.length()) > 60) throw invalidLabel();
    String scenario =
        rawScenario == null || rawScenario.isBlank() ? "SUCCEED" : rawScenario.strip();
    if (!SCENARIOS.contains(scenario))
      throw new ApiFailure(
          400,
          "VALIDATION_ERROR",
          "Kịch bản mô phỏng không hợp lệ.",
          Map.of("simulationScenario", "Kịch bản mô phỏng không hợp lệ"));
    if (!"SUCCEED".equals(scenario) && !simulationTriggersEnabled)
      throw new ApiFailure(
          400,
          "VALIDATION_ERROR",
          "Chế độ mô phỏng lỗi chỉ khả dụng ở môi trường thử nghiệm.",
          Map.of("simulationScenario", "Không được bật ở môi trường hiện tại"));
    return new SubmitIntent(bankCode, BANK_NAMES.get(bankCode), label, amount, scenario);
  }

  private static ApiFailure invalidLabel() {
    return new ApiFailure(
        400,
        "VALIDATION_ERROR",
        "Nhãn tài khoản demo cần từ 1 đến 60 ký tự, không chứa ký tự điều khiển.",
        Map.of("accountLabel", "Nhãn tài khoản demo không hợp lệ"));
  }
}
