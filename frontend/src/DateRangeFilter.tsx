import { useState } from "react";
import { Button, Field, Input } from "@fluentui/react-components";
import { Notice } from "./components";
export interface DateRange {
  from: string;
  to: string;
}
export function DateRangeFilter({
  apply,
}: {
  apply: (range: DateRange) => void;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  return (
    <form
      className="card history-filters"
      onSubmit={(e) => {
        e.preventDefault();
        if (from && to && from > to) {
          setError("Ngày kết thúc cần từ ngày bắt đầu trở đi.");
          return;
        }
        setError("");
        apply({
          from: from ? new Date(`${from}T00:00:00Z`).toISOString() : "",
          to: to
            ? new Date(
                new Date(`${to}T00:00:00Z`).getTime() + 86400000,
              ).toISOString()
            : "",
        });
      }}
    >
      <Field label="Từ ngày (UTC)">
        <Input type="date" value={from} onChange={(_, d) => setFrom(d.value)} />
      </Field>
      <Field label="Đến ngày (UTC)">
        <Input type="date" value={to} onChange={(_, d) => setTo(d.value)} />
      </Field>
      <Button type="submit" appearance="primary">
        Lọc theo ngày
      </Button>
      {error && <Notice error>{error}</Notice>}
    </form>
  );
}
