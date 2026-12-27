# A2468 · Bring back the money on a printed bill after an emergency switch

## Reuse search

- `rg --files | rg 'a2443|handover-return|batch-sender'` and [A1342](../../backlog/replication-cloud.md#L325-L368). `handover-return.ts:128–159,881–985` selects and packs by sale ID. Part payments can lack it. Extend [A2443’s](2026-12-26-i-a2443-return-lines.md) way of carrying rows on a sale.
- `rg -n 'makeReturnedBatches|sendBatches' packages/fiscal-verifactu/src/handover*.ts apps/server/src/return-records.ts`. Keep both signed returns. Account for each bill at the receiver so the sender never skips a whole batch.
- Reuse `overpaid-bill-alert.ts` and `returned-refund-alert.ts` (A2467). Keep Payment differences for disputes. Its alert names no bill (`alert-messages.ts:274`).

**Current design** · [Alerts, List rows](../../../DESIGN.md#list-rows), owner 13 Dec 2026, wide table 14 Dec (watcher). Keep the bell row and A2467’s Orders link. [Current drawings](../../../DESIGN.md#current-drawings) gives Payment differences its own button (22 Dec). Keep Overpaid frames `01/01c/01e` (23 Dec) and [closed bill Refund](../../../DESIGN.md#a-closed-bills-money-dashboard) (24 Dec).

**Pieces used** · Dashboard `widgets/alerts-bell.ts` and `screens/alerts-screen.ts` share `widgets/alert-row.ts` for words, severity and time. The wide list uses `wt-data-table`. Keep Mark handled and Go to Orders in `widgets/alert-format.ts` and refunds in `widgets/order-money.ts`.

## One pull request on #7443

Lane I queue, watcher 27 Dec 06:28 and 06:41. Lane L and the watcher must clear this draft before building. The owner lands it. Watch each test fail first, then make it pass.

- [ ] **“A €37 bill keeps €30 and finishes one €5 refund”** in `return-waiting-refund.test.ts`. Try copies with and without the bill. In new `returned-money.ts`, follow the printed sale to its order, received bill payments, card charges and pending or completed refunds by payment ID. Include staff and devices. Preserve a local bill. Import a missing part-paid bill as placed and link its receipt on insertion. Lose the reply, run `recoverTenderRefunds`, retry. Expect €25 kept, €12 due, one refund. Also try €13 cash alone.
- [ ] **“Both boxes took €37 and all 26 invoices arrive”** replaces the expected stop in “names the bill’s differing records…” in that suite. For a matching emergency return (`return-records-api.ts:89–99`), count shared IDs once. Keep the local settlement. Put distinct extra money in `bill_payments.held` on a closed bill. Attach the displaced tender’s refund to its own bill payment, preserving refund ID and provider reference. After €12 succeeds, give back €25 through Overpaid. Retry and check zero remains.
- [ ] **“101 cash payments and both invoices arrive”** in `handover-return.test.ts`. Replace the sender’s expected throw, keep the receiver’s oversized-input refusal. In `makeReturnedBatches` use JSON text on the sale for bill money and, on overflow, its tenders. Validate links and unpack before comparison or insertion. Keep 100 top-level rows and 256 KiB. If money still exceeds the limit after dropping optional dishes, mark that sale’s money missing.
- [ ] **“One unmatched bill leaves one named alert and later invoices arrive”** in the server suite. For that marker or a conflicting charge reference, roll back only that bill’s money. Exempt only those rows from the final comparison. Before confirming, save “This box could not bring back the payments for A/1.” once per sale with `recordIncidentOnce` and `formatInvoiceNumber`. Check restart, retry and Mark handled. Test all languages in `alerts.test.ts` and the Orders link in `dashboard-app.test.ts`. Lane P reads the wording. Preserve fiscal and storage refusals.

**Open checks** · Prove the usual balance and refund paths work without local dishes and after a card refund fails (€37 extra). Bring any required change to those paths back to the watcher. Leave dish reconstruction to A2473. No schema, tip history, chain, numbering, fiscal builder or filing changes. Update both A1342 entries with the measured limits.

```text
Land-check:
product: 150-230
tests: 220-300
files:
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/returned-money.ts
- packages/fiscal-verifactu/src/returned-refund-alert.ts
- packages/fiscal-verifactu/src/errors.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/db/src/alerts.ts
- apps/server/src/return-waiting-refund.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/dashboard-app.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2468-return-money.md
```
