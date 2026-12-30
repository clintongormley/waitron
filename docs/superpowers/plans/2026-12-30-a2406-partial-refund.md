# A2406 · A partial refund in SumUp

## Reuse search

- Searched for `lookupCompletedRefunds`, `storeFoundRefunds` and `refuseUnseenRefunds`. Extend the lookup. Reuse #7700’s refund and alert, `tender-refund-balance.ts` for the remainder and `give_back.changed` to reload.
- `git show 917c0686f2` on `closed-bill-money.ts`, `found-refunds.bill-reading.test.ts` and the [A2396 plan](2026-12-26-a2396-found-refunds.md#3-how-waitron-finds-one). Lane L’s unmerged branch lists provider and return time on bill payments. Its 29 December note leaves the pre-send check open. Keep ordinary Refund (owner, 25 December). Don’t infer §3’s correction from equal amounts. Two dishes can each cost €5.

**Current design** — [Refunds](../../../DESIGN.md#current-drawings), [§4, frame 4-refund](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks), both approved 8 December 2026. The 29 December history rule excludes the receipt window. Lane P’s red window awaits approval.

**Pieces used** — `give-back-dialog.ts` window and reload, `give-back-form.ts` choices, reasons and buttons, `bill-money/way-lines.ts` card amount, `i18n/codes.ts` “SumUp shows €5.00 already refunded.”

## What failed

Lane E ran Dishes GET, preview and POST at `b03537d2ab` with `SumUpCloudProvider` and `FakeSumUp`. After €5 of €25 went back, Chromium replay showed **Card · up to €5.00** and **Refund €5.00** in all three cases. All sent another €5. The limit was €20 when known, €25 when unread and €25 when hidden until send. The last stayed pending. An ordinary refund sent once. A full external return stopped the send. `tender-refund-sends.ts:553–599` checks for a full return. €5 still fits under €20.

## One proposed pull request, pending the decision below

1. **One check before the first send.** Extend the existing lookup in `tender-refund-sends.ts:583–599` outside the write lock. Keep replay, authority, clock and recovery checks, `refsBeforeSend` and the full-return path. Carry the event time through the two provider files. Keep older test doubles working with an optional time, requiring a valid time before storing a new return. An unavailable answer stops only this refund. Leave unrelated references and totals as today, subject to the decision below.
2. **A newly visible partial return.** In one transaction mark the attempt failed as unsent before calling `storeFoundRefunds` so it neither hides the event nor consumes the receipt before the tip. Reuse its ID and earlier-return matching. Roll back together on error. Keep sending for an already accounted, settled event. Show the existing failed-refund answer for an unavailable lookup. For a discovery, reuse the existing changed-bill refusal and refresh. No automatic correction, second lookup before reservation, drawer change, schema, Stripe or new layout.
3. **Decision before building.** A reload alone permits a second press. Propose using `waits.money` in `give-back-read.ts` while a found return leaves the receipt owing, across Dishes and Goodwill including cash and other cards. Show the existing refunded amount. Preview and write check these choices in `give-back-plan.ts:429`. Exempt verified online cancellation, which uses Goodwill. Mark handled alone would not settle money. After settlement offer only the remainder. This delays unrelated refunds too. Wait for A2396’s Pay or Reopen bill and verify an exit for each bill first. Even at `917c0686f2`, `bill-reopen-state.ts:27` refuses a Counter bill without a table. Charging again is wrong for a genuine return. Do not impose a hold without a way out.

**Checks first.** SumUp tests cover dates, empty and unavailable replies. Server tests repeat both controls and the three cases, count sends, check receipt before tip, replay and daily overlap (one row and alert), a distinct €5 after settlement, cash, a second card, Counter and online cancellation. Seek clearance on `tender-refunds.test.ts:1007–1025` before reversing its partial-return cases. Keep full, mismatched and unrelated cases. Chromium checks the reason before pressing and after refresh.

**Limit.** An empty list can hide the event through send. Expect one send and pending for the measured late case. Two matching events can leave the answer ambiguous and the daily check skips pending payments (`found-refunds.ts:53`). Record this in the backlog. Lane L reads, P checks the screen and the owner lands.

Land-check:
product: 120-210
tests: 230-390
files:
- packages/payments/src/provider.ts
- packages/payments-sumup/src/provider*.ts
- apps/server/src/found-refunds*.ts
- apps/server/src/give-back-read*.ts
- apps/server/src/give-back-press.ts
- apps/server/src/give-back-api.test.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refunds.test.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-30-a2406-partial-refund.md
