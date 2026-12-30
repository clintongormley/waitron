# A2406 · A partial refund in SumUp

## Reuse search

- Searched for `lookupCompletedRefunds`, `storeFoundRefunds` and `refuseUnseenRefunds`. Extend the lookup. Reuse #7700’s refund and alert, `tender-refund-balance.ts` for the remainder and `give_back.changed` to reload.
- `git show 917c0686f2` on `closed-bill-money.ts`, `found-refunds.bill-reading.test.ts` and the [A2396 plan](2026-12-26-a2396-found-refunds.md#3-how-waitron-finds-one). Lane L lists provider and return time on bill payments. Its 29 December note leaves the pre-send check open. Keep ordinary Refund (owner, 25 December). Don’t infer §3’s correction from equal amounts. Two dishes can each cost €5.

**Current design** — [Refunds](../../../DESIGN.md#current-drawings), [§4, frame 4-refund](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks), both approved 8 December 2026. The 29 December history rule excludes the receipt window. Lane P’s red window awaits approval.

**Pieces used** — `give-back-dialog.ts` window and reload, `give-back-form.ts` choices and buttons, `bill-money/way-lines.ts` card amount and reason, `i18n/codes.ts` “SumUp shows €5.00 already refunded.”

## What failed

Lane E ran Dishes GET, preview and POST at `b03537d2ab` with `SumUpCloudProvider` and `FakeSumUp`. After €5 of €25 went back, Chromium replay showed **Card · up to €5.00** and **Refund €5.00** in all three cases. All sent another €5. The limit was €20 when known, €25 when unread and €25 when hidden until send. The last stayed pending. An ordinary refund sent once. A full external return stopped the send. `tender-refund-sends.ts:553–599` checks for a full return. €5 still fits under €20.

## One pull request · proposed checks first

1. **Provider** — Carry event time through both `provider.ts` files. In SumUp’s `provider.test.ts` distinguish a dated partial return, an empty list and an unavailable answer.
2. **Box** — After checking for a repeat press, check the selected payment before reservation in `give-back-reader.ts`. Wait outside the write lock so sales continue. Verify payment reference and total. Recheck permission and clock, save new returns through `found-refunds.ts`, then refuse and reload. At first send in `tender-refund-sends.ts` recheck receipts, cancellations, bills and tips. Preserve `refsBeforeSend`. Compare IDs against both refund tables. Exclude only the current unsent reservation from the pending check. If a return just appeared, mark this attempt unsent and store the return once. No clear answer means no send.
3. **Watcher and owner to decide before building** — For a known return, should Dishes hold that card while the bill still owes that money? I propose showing the existing reason in `give-back-read.ts`, enforcing it in `give-back-plan.ts` and allowing the remaining €20 after Pay or Reopen bill settles it. This delays a different dish too. A successful but stale list hiding the return through send looks identical to an ordinary payment. The duplicate risk remains even after another read.

**Checks** — Repeat all three runs and both controls. Count sends even when pending. Expect zero for known, newly visible (including after preview) and unavailable. Run the daily check concurrently and repeat the press. Expect one stored return and alert, no drawer or automatic correction. A different €5 sends once after settlement. Check the reason in Chromium before pressing and after reload.

No new switch, schema, cash, Stripe, filing or layout changes. Lane L reads, lane P checks the screen, the watcher routes to the owner for landing.

Land-check:
product: 100-190
tests: 180-340
files:
- packages/payments/src/provider.ts
- packages/payments-sumup/src/provider*.ts
- apps/server/src/found-refunds*.ts
- apps/server/src/give-back-read*.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back-api.test.ts
- apps/server/src/tender-refund-sends*.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-30-a2406-partial-refund.md
