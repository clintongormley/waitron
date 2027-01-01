# A2235 · Return sales without refunding twice

## Reuse search

- `rg 'refundsOfPayments|reserveTenderRefund|overpaidBillAlertSource'` found both links, a shared reservation and keyed alerts. Extend these.
- Follow `returned_sale_bills`. Invoice marks miss refunds on existing sales. Claude suggested checking `refunds.node_id` against `readHistoryNodes`. That history includes the sender (`return-records-api.ts:190–216`, `history-nodes.test.ts:51–68`, four passed). Comparing only the current ID also blocks refunds copied on a normal takeover.

- `rg handoverActivations` found the emergency source in `handover_activations`. Use it with the refund’s node. Reuse `return-clash-evidence` to retain the signed batch and existing acceptance.

**Current design** · DESIGN.md

- One refund window §4, frames 1–8 (8 Dec 2026). Keep as tip 2, 3, 5 (20 Dec). Alerts as built.

**Pieces used**

- `bill-payments-list.ts` rows, `find-tip-sheet.ts`, `bill-refund-dialog.ts` and `give-back-result.ts` refusals (`wt-form-actions`), `alert-row.ts` with `{amount:money}`.

## Watcher clearance on 22 December at 10:48

**30 December 2026.** A2668 changes item 2 below: after an emergency switch, a refund the old box had sent before it no longer blocks once the card company has declined it, and any refund of the old box, sent or not, no longer blocks once a manager has recorded that it was not made. Either can already be in the copy. Neither covers a cancelled collection order. A2683 adds a third: a refund that failed with no send recorded, under the same limit. A declined refund also no longer has to have been sent before the switch. Limits: [backlog](../../backlog/replication-cloud.md).

1. Store each refund once, even above the original payment. Remove the split calculation and limit reporting. When both boxes have a pending refund for the same charge, leave the unique constraint error for the normal retry after settlement.
2. (1 January 2027: since A2547, what is left beside a refund the old box completed can be refunded. 30 December 2026. See [A2690](2026-12-30-i-a2690-refused-refund.md) for an outright refusal of the only send and [the current exceptions](../../backlog/replication-cloud.md).) After replay, refuse another refund on a tender if any refund on it, even a failed one, comes from the source of an emergency switch. A controlled switch alone leaves payments available. Show zero on the bill and receipt, retaining pending tenders for customer change. Keep other payments usable. Translate “This payment was partly refunded on another box and cannot be refunded here.” in all five languages.
3. When a refund failed here and completed there, allow manager acceptance of the clash. The evidence retains the other outcome. This case waits for acceptance and has no screen or excess alert. Record that limit in A1342 and the PR.
4. Count completed refunds once per ID through both links against original applied plus tip. Without a bill payment compare only receipt refunds against the tender amount left after refunds before settlement. Alert once per payment with bill or receipt number and excess, including later completions.

**Tests first** · Replay €10, hand over again, reopen and cancel. Both routes refuse, another payment works. Test mixed tips, pending, failure, €30 on €20 (one alert), €5 before settlement plus €15 after (none). Without lines on returned sales without imported refunds, the bill route (`bill-refunds.ts:612`, `mayLeaveOwing`) reserves nothing for meals. Allow tips. Leave a local sale unaffected beside a returned sale. With lines complete correction and refund without bill link.

A1342 · Missing dishes prevent meal refunds. Staff may see an incorrect tip total and cannot see who kept a tip or when if the receiving box lacks the bill history. Keep fiscal field names in `setFixtureTotals` (English guard passed). Verify payment, Keep and refund in encrypted restore and controlled takeover with the lane’s temporary probe. Preserve filing, series, hashes, golden huella and inmutabilidad. Two run-it reviews, fresh review of fixes, Lane P, owner landing.

Test the reservation with emergency, controlled, local and failed refunds. Check one bill and one receipt route and manager acceptance. Name the emergency refusal and automatic storage above gross without manager acceptance in the PR.

**Watcher update, 22 December at 12:32.** Find a bill shows the tip still held separately from the refund available. The refusal says “Another box recorded a refund of this payment, so it cannot be refunded here.” (1 January 2027: A2547 replaced this sentence; see `tender.refunded_on_another_box` in `apps/till/src/i18n/codes.ts`.) The alert distinguishes receipts from invoices and links to Orders.

Land-check:
product: 80-180
tests: 200-540
files:
- apps/server/src/alert-sources.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/screens/find-bill-row.ts
- apps/till/src/api/find-bill-types.ts
- apps/server/src/find-bill-types.ts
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
- apps/till/src/i18n/codes.test.ts
- apps/till/src/i18n/codes.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/state/bill-payment.ts
- apps/till/src/state/tender-refund.ts
- apps/till/src/widgets/bill-payments-list.ts
- apps/till/src/screens/find-tip-sheet.ts
- packages/core/src/errors.ts
- packages/fiscal/src/backend.ts
- packages/fiscal-verifactu/src/backend.ts
- packages/fiscal-verifactu/src/returned-invoices.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/testing/seed.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- apps/server/src/tender-refund-reservation.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/invoice-correction-api.test.ts
- apps/server/src/testing/order-venue.ts
- apps/server/src/alert-sources.test.ts
- apps/till/src/till-app-refund.test.ts
- apps/till/src/widgets/bill-refund-dialog.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-a2235-handover-tips.md
