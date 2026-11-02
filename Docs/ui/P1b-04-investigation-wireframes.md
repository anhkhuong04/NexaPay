# P1b-04 — Console investigation

Current ADMIN guard wraps all screens and clears privileged actor cache on role loss. Routes: /console/overview, /console/transactions, /console/transactions/:type/:id, /console/audit. Lists support loading/empty/error, bounded filters, stable cursor/load more and reset. UTC filters use [from,to); URL contains IDs/types, no personal search payload.

Transactions: operation type/result/time/account/operation-command-payment-journal ID → persisted result → separate operation/attempt, command, capture and journal references → signed debit/credit legs (read-only) → event references → audit resource link / delivery list. Failed payment attempt has no capture/journal. Delivery failure does not alter successful money result. No force-success or ledger editing.

Audit: actor/action/resource/time filters → immutable actor kind, outcome, time, correlation, explicit operator reason and before/after. Audit query appends one access event after reading result; newest access appears on later request. Query scope shows allowlisted IDs, filters, UTC bounds, page size/cursor presence; raw names/cursors/results are never stored. Old audit has no scope metadata. No edit/delete/export controls. Overview labels windowed cohort counts separately from current global delivery backlog; no total payment+refund volume.

Fluent v9 fields/select/buttons, semantic headings/lists/statuses, keyboard,320px/zoom and full axe checks. Reload/deep links recover authoritative query data; no optimistic money mutations.
