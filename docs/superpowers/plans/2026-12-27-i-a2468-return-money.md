# A2468 · Bring back the money on a printed bill after an emergency switch

## Reuse search

- `rg --files | rg 'a2443|handover-return|batch-sender'` and [A1342](../../backlog/replication-cloud.md#a1342-return-a-stopped-boxs-records-before-reset). `handover-return.ts:128–159,881–985` selects and packs by sale ID. Part payments can lack it. Extend [A2443’s](2026-12-26-i-a2443-return-lines.md) way of carrying rows on a sale.
- `rg -n 'makeReturnedBatches|sendBatches' packages/fiscal-verifactu/src/handover*.ts apps/server/src/return-records.ts`. Keep both signed returns. Account for each bill at the receiver so the sender never skips a whole batch.
- Reuse `overpaid-bill-alert.ts` and `returned-refund-alert.ts` (A2467). Keep Payment differences for disputes. Its alert names no bill (`alert-messages.ts:274`).

**Current design** · [Alerts, List rows](../../../DESIGN.md#list-rows), owner 13 Dec 2026, wide table 14 Dec (watcher). Keep the bell row and A2467’s Orders link. [Current drawings](../../../DESIGN.md#current-drawings) gives Payment differences its own button (22 Dec). Keep Overpaid frames `01/01c/01e` (23 Dec) and [closed bill Refund](../../../DESIGN.md#a-closed-bills-money-dashboard) (24 Dec).

**Pieces used** · Dashboard `widgets/alerts-bell.ts` and `screens/alerts-screen.ts` share `widgets/alert-row.ts` for words, severity and time. The wide list uses `wt-data-table`. Keep Mark handled and Go to Orders in `widgets/alert-format.ts` and refunds in `widgets/order-money.ts`.

Lane I queue and watcher, 27 Dec 06:28–07:00. Stack on #7443. Lane L reviewed the split at 07:28. The watcher cleared part 1 with these changes at 07:38. Lane L reads each PR. The owner lands both. Watch each case fail first in `return-waiting-refund.test.ts` unless named otherwise.

**Both PRs together** · At most **340 product and 430 test lines**. Take any growth beyond these limits or changes to balance or refund actions to the watcher first. No unprinted orders, schema, chain, numbering, builder or filing changes. Update both A1342 entries. PR 2 covers new returns. Do not rely on a resend for payments set aside by PR 1 ([confirmation](../../backlog/replication-cloud.md#a1342-return-a-stopped-boxs-records-before-reset)).

## PR 1 · One bill cannot hold up later invoices

**27 December, watcher 09:52 and 09:55.** These per-PR limits replace the combined estimate. Keep retrying a waiting payment even when working hours are refused. After the invoice batches arrive, name the first known reopened bill using Lane P’s six translations. Keep the general alert until then and for an unknown cause. Pass the number locally beside the skipped-lines callback.

- [ ] **101 cash payments, both invoices arrive.** Replace the sender error in `handover-return.test.ts:1438` with a round trip. Only when a sale exceeds the row limit, use `returned-money.ts` to pack its payments as JSON text. Keep the refusal if even dropping optional dishes cannot fit it. Refuse batches over 100 outer rows or 256 KiB before checking links and unpacking once. Accept ordinary tender rows when the field is absent. Upgrade both boxes for packed payments. No version check.
- [ ] **Both took €37 with a refund pending.** Replace the expected stop at line 431. Keep the local €37, set aside the old box’s payment and refund and name the bill in one alert. Return twice. Expect all 26 invoices once each, including the last eight.
- [ ] **Emergency switches only.** Set aside conflicting payments with a pending refund, including its card charge. Watcher 27 December 09:24 supersedes the earlier direction on reopened bills. When the bill is only open here, keep the return unfinished and retry after 30 seconds. After a signed answer leaves money unresolved, send the remaining batches from that box and keep the alert until a complete pass. Keep earlier boxes on their current path. Keep ordinary returns strict. Skip only its money in the comparison. Keep fiscal and storage refusals. Before confirming, save “A/1: the other box took €37 and was giving back €12” with the amounts in the alert. Reuse `returned-refund-alert.ts:26–34` including the handled check. Verify restart, Mark handled then retry, all five languages and Go to Orders. Lane P reads the wording. The watcher at 08:08 cleared the retry after a credit, showing €5 finished beside €7 still waiting, and keeping set-aside payments out on resend even after Mark handled. Check all three figures in the alert. The watcher at 08:24 cleared Lane P’s second wording and the new part 1 limits. Exclude payments and completed refunds already held here. Name the receipt or invoice and show only the refund when the payment is already here.

```text
Land-check:
product: 70-265
tests: 100-285
files:
- apps/server/src/return-records-api.ts
- packages/module/src/handover.ts
- apps/server/src/return-records.ts
- apps/server/src/return-stop-alert.ts
- apps/server/src/return-records.test.ts
- apps/server/src/return-records.real.test.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/returned-money.ts
- packages/fiscal-verifactu/src/returned-refund-alert.ts
- packages/fiscal-verifactu/src/errors.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/db/src/index.ts
- packages/db/src/alerts.ts
- packages/db/src/alerts.test.ts
- apps/server/src/guide/*/servers.md
- apps/server/src/return-waiting-refund.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/dashboard-app.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2468-return-money.md
```

## PR 2 · Bring back the money without paying a refund twice

- [ ] **€37 printed, €30 by card, €5 refund pending.** In `returned-money.ts` extend PR 1’s field. Follow the bill ID to the order, received payments, charges, pending and completed refunds, staff and devices. Preserve bills and sale links. Only insert a missing part-paid bill as placed, linking its new receipt for `readBillFigures`. Check one linked receipt with and without a copy. Lose the reply, run `recoverTenderRefunds`, retry. Expect €25 kept, €12 due, one refund, no new invoice. Try €13 cash alone too.
- [ ] **€50 on €40, day closed before copying.** Apply the €10 refund or Keep as tip once to an unchanged payment, even on a copied sale. Match `bill_kept_tips` and held, applied and tip amounts (`bill-overpaid.ts:145–167`). After two returns check Overpaid is clear, Refund and Keep fail and cash is unchanged by retry. If both boxes independently refunded or kept the excess, preserve the local result and raise PR 1’s alert.
- [ ] **Send again.** Confirmation ends timed retries but a restart can send everything again. After returning €25, send again and check Overpaid stays empty. Part 1 covers bills already set aside. A second switch can still miss a refund on a receipt from two boxes ago.
- [ ] **Both took €37.** On a new return, keep the local settlement and hold the extra payment on the closed bill. Count shared IDs once. Move the staff refund to that extra payment alone, keeping ID and provider reference. Compare the moved rows on retry without undoing recovery. Keep A2467 for refunds still on tenders. Check `refuseRefundInProgress` blocks another payout while €12 waits.
- [ ] **Removed salad.** On success, show €62 kept against the unchanged €37 filed receipt. Alert staff by bill number that the old box’s €12 correction is missing. Give back **€25** through Overpaid (€37 if refused). Check zero excess and no Payment difference. Leave dishes to A2473, which must count money already returned.

```text
Land-check:
product: 120-180
tests: 160-220
files:
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/returned-money.ts
- packages/fiscal-verifactu/src/returned-refund-alert.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- apps/server/src/return-waiting-refund.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/dashboard-app.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2468-return-money.md
```
