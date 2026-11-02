# P1b-05 — Owned CSV downloads

Personal /app/transactions, Business /business/transactions and /business/refunds show Xuất CSV for the currently applied filters, including empty results. Date filters apply to both the displayed list and export; history type remains direction (INCOMING/OUTGOING/FUNDING). Refund filter also supports status/paymentId. Edit then apply dates before exporting. UTC dates include the selected end day; API range is [from,to).

Button → downloading disabled state → browser attachment. No optimistic money success.422 explains narrowing dates/filters; other auth/network/content errors stay visible, never downloaded as CSV. Switching actor/workspace/filter aborts obsolete fetch; stale actor response cannot trigger a download. Generated object URLs are revoked. No PDF or operator/audit export.

CSV is UTF8, quoted values with doubled quotes and CRLF rows; timestamps UTC ISO. Up to10000 data rows, empty header-only file, no silent truncation. User names/notes protect formula prefixes even after whitespace/control characters. Money columns are integer VND strings. API contract documents exact ownership/headers/errors.
