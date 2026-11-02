package vn.nexapay.reporting;

import java.nio.charset.StandardCharsets;
import java.util.List;

public final class CsvEncoder {
  private CsvEncoder() {}

  public static String text(String value) {
    if (value == null) return "";
    int first =
        value
            .codePoints()
            .filter(
                c ->
                    !Character.isWhitespace(c)
                        && !Character.isSpaceChar(c)
                        && !Character.isISOControl(c))
            .findFirst()
            .orElse(-1);
    return first == '=' || first == '+' || first == '-' || first == '@' ? "'" + value : value;
  }

  public static byte[] encode(List<String> header, List<List<String>> rows) {
    var csv = new StringBuilder();
    append(csv, header);
    for (var row : rows) {
      if (row.size() != header.size()) throw new IllegalArgumentException("CSV column mismatch");
      append(csv, row);
    }
    return csv.toString().getBytes(StandardCharsets.UTF_8);
  }

  private static void append(StringBuilder out, List<String> row) {
    for (int i = 0; i < row.size(); i++) {
      if (i > 0) out.append(',');
      out.append('"')
          .append((row.get(i) == null ? "" : row.get(i)).replace("\"", "\"\""))
          .append('"');
    }
    out.append("\r\n");
  }
}
