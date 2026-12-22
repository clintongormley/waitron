# A2235 · Return sales without refunding twice

## Reuse search

- `rg 'refundsOfPayments|reserveTenderRefund|overpaidBillAlertSource'` found both links, a shared reservation and keyed alerts. Extend these.
- Follow `returned_sale_bills`. Invoice marks miss refunds on existing sales. Claude suggested checking `refunds.node_id` against `readHistoryNodes`. That history includes the sender (`return-records-api.ts:190–216`, `history-nodes.test.ts:51–68`, four passed). Comparing only the current ID also blocks refunds copied on a normal takeover.

**Current design** · DESIGN.md

- One refund window §4, frames 1–8 (8 Dec 2026). Keep as tip 2, 3, 5 (20 Dec). Alerts as built.

**Pieces used**

- `bill-payments-list.ts` rows, `find-tip-sheet.ts`, `bill-refund-dialog.ts` and `give-back-result.ts` refusals (`wt-form-actions`), `alert-row.ts` with `{amount:money}`.

## Watcher · 22 Dec 10:28

1. Remove `refundLimit`, its reporting and split workaround. Complete returns even above gross. Proposed for watcher review: mark the first import of each refund in an append-only `returned_refunds` ledger, with a foreign key to the tender and the original bill payment ID where known. Rebuild core. Copies retain marks. For onward returns restore the existing tender link and mark new imports again.
2. After replay checks block marked payments inside reservation. Show zero refundable on bill, receipt and kept tips using server figures. Show “This box cannot refund this payment because another box has already returned money on it.” beside usable choices. Update all five languages and guides.
3. Count completed refunds once per ID through both links against original applied plus tip. Without a bill payment compare only receipt refunds against the tender amount left after refunds before settlement. Alert once per payment with bill or receipt number and excess, including later completions.

**Tests first** · Replay €10, hand over again, reopen and cancel. Both routes refuse, another payment works. Test mixed tips, pending, failure, €30 on €20 (one alert), €5 before settlement plus €15 after (none). Without lines on returned sales without imported refunds, the bill route (`bill-refunds.ts:612`, `mayLeaveOwing`) reserves nothing for meals. Allow tips. Leave a local sale unaffected beside a returned sale. With lines complete correction and refund without bill link.

A1342 · Missing dishes prevent meal refunds. Staff may see an incorrect tip total and cannot see who kept a tip or when if the receiving box lacks the bill history. Keep fiscal field names in `setFixtureTotals` (English guard passed). Verify payment, Keep and refund in encrypted restore and controlled takeover with the lane’s temporary probe. Preserve filing, series, hashes, golden huella and inmutabilidad. Two run-it reviews, fresh review of fixes, Lane P, owner landing.

**Watcher decision needed** · A second pending refund on a charge fails uniqueness (`handover-return.test.ts:1814–1818`). A local failure cannot be overwritten by a completed return (`packages/db/triggers/core.sql:439`). Proposed exception: keep the conflicting refund as evidence on the mark, block payment and count completed money once. Never schedule a second payout. Confirm whether evidence alone meets the return rule before building.

Land-check:
product: 180-360
tests: 300-420
files:
- scripts/write-path-tables.json
- packages/db/triggers/core.sql
- apps/server/src/alert-sources.ts
- apps/server/src/returned-refunds.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/kept-tip-shares.ts
- apps/server/src/find-bill-transactions.ts
- apps/server/src/tender-refund-balance.ts
- apps/server/src/tender-refund-types.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/errors.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/tender-refund-api.ts
- apps/server/src/give-back-api.ts
- apps/server/src/give-back-read.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/invoice-correction-api.ts
- apps/server/src/guide/*/table-service.md
- apps/dashboard/src/i18n/alert-messages.ts
- apps/till/src/i18n/codes.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/state/bill-payment.ts
- apps/till/src/state/tender-refund.ts
- apps/till/src/widgets/bill-payments-list.ts
- apps/till/src/screens/find-tip-sheet.ts
- packages/db/src/schema/returned-sale-bills.ts
- packages/db/src/index.ts
- packages/db/src/classification.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- packages/migrations/migrations.manifest.json
- packages/core/src/errors.ts
- packages/fiscal/src/backend.ts
- packages/fiscal-verifactu/src/backend.ts
- packages/fiscal-verifactu/src/returned-invoices.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/testing/seed.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/invoice-correction-api.test.ts
- apps/server/src/alert-sources.test.ts
- apps/till/src/till-app-refund.test.ts
- apps/till/src/widgets/bill-refund-dialog.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-a2235-handover-tips.md
