# A2468 · Bring back the money on a printed bill after an emergency switch

## Reuse search

- `rg --files | rg 'a2443|handover-return|batch-sender'` and [A1342](../../backlog/replication-cloud.md#a1342-return-a-stopped-boxs-records-before-reset). `handover-return.ts:128–159,881–985` selects and packs by sale ID. Part payments can lack it. Extend [A2443’s](2026-12-26-i-a2443-return-lines.md) way of carrying rows on a sale.
- `rg -n 'makeReturnedBatches|sendBatches' packages/fiscal-verifactu/src/handover*.ts apps/server/src/return-records.ts`. Keep both signed returns. Account for each bill at the receiver so the sender never skips a whole batch.
- Reuse `overpaid-bill-alert.ts` and `returned-refund-alert.ts` (A2467). Keep Payment differences for disputes. Its alert names no bill (`alert-messages.ts:274`).

**Current design** · [Alerts, List rows](../../../DESIGN.md#list-rows), owner 13 Dec 2026, wide table 14 Dec (watcher). Keep the bell row and A2467’s Orders link. [Current drawings](../../../DESIGN.md#current-drawings) gives Payment differences its own button (22 Dec). Keep Overpaid frames `01/01c/01e` (23 Dec) and [closed bill Refund](../../../DESIGN.md#a-closed-bills-money-dashboard) (24 Dec).

**Pieces used** · Dashboard `widgets/alerts-bell.ts` and `screens/alerts-screen.ts` share `widgets/alert-row.ts` for words, severity and time. The wide list uses `wt-data-table`. Keep Mark handled and Go to Orders in `widgets/alert-format.ts` and refunds in `widgets/order-money.ts`.

## One pull request on #7443

Lane I queue and watcher, 27 Dec 06:28, 06:41 and 06:48. Lane L reads before watcher clearance. Owner lands. Start each case red in `return-waiting-refund.test.ts` unless named otherwise.

- [ ] **101 cash payments, both invoices arrive.** In `handover-return.test.ts:1438` change the sender’s throw to a round trip. Keep the receiver’s raw oversized refusal. In `makeReturnedBatches` pack tenders and bill money together as JSON text on each sale, one format. Validate links and unpack once after checking 100 outer rows and 256 KiB. If still too big without optional dishes, send the invoice with a missing-money marker. Both boxes need the change to recover this money. Add no version check. Keep accepting ordinary tender rows when the sale carries no money field.
- [ ] **€37 printed, €30 paid, €5 returned.** In new `returned-money.ts` follow the sale’s bill ID to the order, received payments, charges, pending and completed refunds, staff and devices. Preserve existing bills and sale links. Only for a missing part-paid bill insert it placed and link its new receipt for `readBillFigures`. Check one linked receipt, with and without a copy. Lose the reply, run `recoverTenderRefunds`, retry. Expect €25 kept, €12 due, one refund and no new invoice. Try €13 cash alone too.
- [ ] **€50 paid on €40, day closed before copying.** Return the old box’s €10 refund or Keep as tip even for an already copied sale. Follow `bill-overpaid.ts:145–167` for `bill_kept_tips` and the matching held, applied and tip amounts. Apply once to an unchanged payment. If both boxes independently refunded or kept the same excess, preserve the local result and test the named alert below. After two returns check Overpaid is clear, another refund and Keep both fail and cash is unchanged by retry.
- [ ] **Both took €37, all 26 invoices arrive twice without duplicates.** Replace the stop at line 431. For the emergency transfer keep the local €37 settlement and count shared IDs once. Hold the extra payment on the closed bill. Move its staff refund to that payment alone, retaining ID and provider reference. Compare the transformed rows on retry, preserving recovery progress. Check the existing `refuseRefundInProgress` blocks a second payout while €12 waits. On success €62 remains against the unchanged €37 receipt, so give back €25 through Overpaid (€37 if refused). No stop or Payment difference. Pending watcher decision, keep a named uncorrected refund alert for the removed salad so staff see the €12 discrepancy. Check A2473 counts any money already returned. Keep A2467 for refunds still on tenders. No automatic change to dishes or invoice.
- [ ] **One unmatched bill, later invoices arrive.** For missing money, conflicting payment evidence or a customer refund requiring a displaced sale tender, set aside just that bill’s money atomically. Exempt only its money from comparison. Keep fiscal and storage refusals. Save “This box could not bring back the payments for A/1.” before confirming. Reuse `returned-refund-alert.ts:26–34` including the handled incident check. Verify restart, Mark handled then retry, all five languages, Orders link and Lane P read.

**Limits** · No unprinted orders, schema, chain, numbering, builders or filing changes. Update both A1342 entries. Stop for watcher review before changing balance or refund actions or exceeding 435 product or 540 test lines (1.5 times this plan’s upper estimates).

```text
Land-check:
product: 190-290
tests: 260-360
files:
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/returned-money.ts
- packages/fiscal-verifactu/src/returned-refund-alert.ts
- packages/fiscal-verifactu/src/errors.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/db/src/alerts.ts
- packages/db/src/alerts.test.ts
- apps/server/src/return-waiting-refund.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/dashboard-app.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2468-return-money.md
```
