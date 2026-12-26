# Lane I · A2416 · Restore collection cancellations after an emergency switch · Filing and starting database unchanged

## Reuse search

- `rg 'stopCollection|reserveGuestCancellation|releaseCollection' apps/server/src` found the guest and staff writes to `collection_schedule.cancelled_at`. Use that time. A refund alone can leave an order live. Cancelling after full repayment adds no correction (`collection-cancel-guest.ts:28–35`, `collection-cancel.ts:49–87`).
- `rg 'returnRecords|readReturnInventory' apps/server/src packages` led to `fiscal-verifactu/src/handover-summary.ts:99–125`. The path from `readReturnedOriginals` and `makeReturnedBatches` to `readReturnedBatch` and `receiveReturnedOriginals` carries sales and refunds but omits schedules. Keep it intact. Follow `workforce/src/handover-return.ts:334` with separate batches in the same signed return (`return-records.ts:172–188`).

## Finish line

Until the cancellation arrives, the spare knows only its copy and may send the order. The guest may still see the old box’s answer. Their link identifies the order, so reopening it reads the spare’s copy (`collection-key.ts:45–64`, `collection-view.ts:97`). Once saved, the cancellation blocks timed release and **Start now** through `releaseCollection` (`collection-release.ts:87–95`). Work already sent gets the usual kitchen cancellation.

**Current design** · [Current drawings](../../../DESIGN.md#current-drawings)

- [Collection §5](../specs/2026-12-22-online-ordering-design.md#5-collection), c3/1, c1/1 and c2/5 (owner, 22 Dec 2026).
- [Kitchen §3](../specs/2026-12-11-a2008-kitchen-boards-design.md#3-how-it-looks), k1–k9 (owner, 11 Dec 2026).

**Pieces used** · No new screen, wording or format.

- Counter row (`widgets/counter-floor-row.ts`) and guest page (`collection-received.ts`).
- Station notice and Started label (`widgets/station-queue.ts`) and slip (`kitchen-ticket-corrections.ts`).

**26 December, 01:56 and 01:57** · The watcher split the work in Lane I questions.md.
The kitchen change below also covers a reopened order with the original settlement and sends
cancellations after staff hours. It covers the direct emergency switch only. A second change
after A2409 PR 1 must bring back failed refunds before online ordering opens.

## Kitchen cancellation · feat/i-a2416-restore-cancellation

- [ ] In `return-records.real.test.ts`, extend `activatedTakeover` to copy a paid Later order **before** cancellation. Run `runReturnRecordsPass` through the real route with filing and venue service enabled. Watch `collectionReleaseJob.pass` wrongly queue a ticket at preparation time. Cover guest and staff cancellations, including after full repayment. Keep a fully refunded, uncancelled order as the control that sends.
- [ ] Register `venue-service`’s `returnRecords` in composition. Send all cancelled, paid, uncollected orders sorted by order ID, up to 100 per batch. Validate order ID, original sale ID and cancellation time. After `checkedReturn`, supply `own.stopCollection` alongside `recordDifference` only for the former main’s emergency return (`return-records-api.ts:56–99`). Match both IDs to a settled, uncollected order. Save the original time and stop kitchen work together only if cancellation was unset. Preserve release time. No refund or new correction.
- [ ] Start a dish on the spare first. Expect one void notice marked started, one slip at the configured printer, no live ticket, no row in `listCounterWaiting` (its final filter at `working-order-counter.ts:656` excludes cancellations before counts), refused handover, and no duplicates on replay. Share `stopDepartureKitchen`’s unserved-dish handling using `TradingContext`. Separate ticket updates from the staff insert in `writeServiceCancellations`. Only local staff actions supply the required person (`line-service-cancellations.ts:14–26`).
- [ ] Refuse `others` like workforce. Acknowledge without applying on planned or unrelated returns. Skip collected orders. Keep invoice batches first (check the real inventory). A changed inventory resends once confirmed against the earlier list. Both boxes need the new handler for cancellation batches. An older receiver refuses an unknown module (`return-records-check.ts:55–56`).
- [ ] Keep cancellation and kitchen changes atomic. A failed write must retry the batch to avoid acknowledging a lost kitchen stop. Earlier invoice batches commit separately (`return-records-api.ts:56,128`). Check rollback and replay. Do not cut off by guest link age, which says nothing about outstanding kitchen work.
- [ ] Run the server and composition tests below red then green with `pnpm --filter @waitron/<package> exec vitest run --maxWorkers=2 src/<file>`. Check registration, stale **Start now**, unmatched and collected orders, and unchanged refund and correction counts. Request watcher landing. Keep the opening condition in `docs/backlog/till.md` in this change. Update the shared A509 summary in `docs/backlog.md` separately after landing.

```text
Land-check:
product: 80-180
tests: 140-300
files:
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/errors.ts
- packages/module/src/errors.ts
- apps/server/src/return-records.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-26-i-a2416-restore-cancellation.md
- packages/composition/src/modules.ts
- packages/composition/src/composition.test.ts
- packages/venue-service/src/index.ts
- packages/venue-service/src/collection-return.ts
- packages/module/src/handover.ts
- apps/server/src/return-records-api.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/collection-cancel.ts
- apps/server/src/unpaid-departure.ts
- apps/server/src/line-service-cancel.ts
```
