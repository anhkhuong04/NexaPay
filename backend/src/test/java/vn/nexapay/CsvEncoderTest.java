package vn.nexapay;

import static org.assertj.core.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;
import vn.nexapay.reporting.CsvEncoder;

class CsvEncoderTest {
  @Test
  void userTextFormulaIsNeutralizedEvenAfterWhitespaceAndControls() {
    for (String v :
        List.of("=1+1", " +SUM(A1)", "\t\r\n-2", "\u0001@SUM(A1)", "\u00a0=HYPERLINK(\"x\")"))
      assertThat(CsvEncoder.text(v)).isEqualTo("'" + v);
    assertThat(CsvEncoder.text("Café Việt Nam")).isEqualTo("Café Việt Nam");
  }

  @Test
  void quotesUnicodeMultilineAndEmptyAreEncodedWithoutChangingTrustedMoney() {
    String csv =
        new String(
            CsvEncoder.encode(
                List.of("amount", "note"),
                List.of(Arrays.asList("10000", "Café, \"A\"\nB"), Arrays.asList("0", null))),
            StandardCharsets.UTF_8);
    assertThat(csv)
        .isEqualTo("\"amount\",\"note\"\r\n\"10000\",\"Café, \"\"A\"\"\nB\"\r\n\"0\",\"\"\r\n");
  }
}
