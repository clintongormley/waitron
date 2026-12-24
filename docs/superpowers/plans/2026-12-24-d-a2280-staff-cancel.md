# A2280-4A · Staff cancel a paid collection · `feat/d-a2280-staff-cancel`

## Reuse search

- `git grep` on #7007 (`4cb637db79`) found `giveBackOnReader`, `reserveTenderRefund` and `deliverPartialCorrective`. Extend the staff refund flow in `apps/server/src/give-back-api.ts`. Reuse `stopDepartureKitchen` in `unpaid-departure.ts`. Checkout expiry handles unpaid orders.
- `git show` on `feat/g-a2279-later` (`28d2b38466`). Keep `collection-release-job.ts:44`, `collection-release.ts:67` and the till’s `state/counter-ready.ts:91`. They already check cancellation or watch the schedule. Fix `working-order-counter.ts:486,599` where handover and the list of ticketed orders miss it.
- `rg "bill.excess_refund|tender_refund_unresolved"` found the ongoing bills source in `overpaid-bill-alert.ts` and the Orders link in `widgets/alert-format.ts`. Extend both. Keep the hour-old pending incident separate because staff can mark incidents handled.

## Current design

- [Online ordering §5](../specs/2026-12-22-online-ordering-design.md#5-collection), `c3` frames 1 and 3, owner approved 22 Dec 2026. Add **Cancel and refund** to the paid order’s ⋮ in Later, Preparing and Ready, including Now. §12.5’s preparation cutoff applies only to guests.
- Keep the existing Dashboard Alerts row and Orders detail on main (no separate alert drawing found in DESIGN.md). The watcher specified the destination on 24 Dec at 01:11. Dashboard refunds belong to A2313.
- [Current drawings](../../../DESIGN.md#current-drawings) and [One refund window §4](../specs/2026-12-08-one-refund-window-design.md), `4-refund`, owner approved 8 Dec 2026. Use today’s Refund method and result wording over `2-refund`. Only the full amount and original card apply.

## Pieces used

- Under `apps/till/src/`, keep `screens/counter-paid-order.ts`’s time and total, `screens/order-bill-sheet.ts`’s `billActionRow` and `screens/found-bill-opening.ts`’s receipt and refund session. Resolve the sale independently of the Full invoice button. Keep the result open when the order disappears.
- In `widgets/`, extend `give-back-dialog.ts` using `give-back-form.ts`’s `refundPanel`, `reason-picker.ts`, `packages/ui/src/bill-money/way-lines.ts` for the one card, `supervisor-override-dialog.ts` for approval and `give-back-result.ts` for Stop, refusals, waiting and Done. Update all staff languages and guides.
- Dashboard uses `screens/alerts-screen.ts`, `widgets/alert-format.ts` and `i18n/alert-messages.ts` with the existing money placeholder and order link.

## Build and tests

1. Extend `bill-payments-loop.test.ts` using its scheduledPayment fixture and use `collection-cancel.test.ts` for refund checks. Pass `cancelCollectionId` through preview and write. In `collection-cancel.ts` match the order to the settled sale and require one correction for the full amount on the original SumUp card, both derived on the box. Refuse altered terms, unpaid or collected orders, reserved or refunded money and an active late refund even on another payment for this order (`packages/payments/src/store.ts:838–875`).
2. Keep person, profile, zone, reason, PIN, clock and filing checks. In `give-back-reader.ts:176–209` recheck eligibility, open the correction, reserve the refund, claim `cancelledAt` once and stop kitchen work together. Denial rolls everything back. Test both outcomes against handover, Start now and timed release. Cancellation frees the place, removes all three listings, blocks release and handover and tells the kitchen only about sent dishes.
3. Send after commit. Lose the reply and restart through `tender-refund-recovery.ts`. Return the saved result for an authorised repeat and reject a fresh attempt. Assert one refund, staff requester and approver, one correction to zero only after confirmation and one email to the collection address even with a printer. On delay or decline keep the order cancelled and show the actual refund outcome.
4. In `apps/till/src/screens/till-counter-floor.test.ts` and `widgets/give-back-dialog.test.ts` exercise all three lists, ordinary counter orders unchanged, Stop without a write, approval, refusal, pending and success. Watch each focused test fail before the change and pass after. Send lane P phone and wide pictures in both themes, in English, Spanish and Galician.

5. After a declined refund, show managers the cancelled collection number and amount still owed in the bell. In the existing bills source, read the original tender less completed refunds, including tips. Keep the row through retries and partial repayment until settled. Test these balances and exclusion of unrelated orders in the server suite. Check the link to the matching Dashboard order in `dashboard-app.test.ts`. No dismissal, new storage or link to the till.

**Delivery.** Override print priority only for this cancellation, including recovery (`partial-corrective.ts:230–268`). Test `payment.tender_refund_unresolved` after more than an hour pending.

**Landing.** G’s `2026-12-23-g-a2280-collection.md` PR4 at `47fae4829f`, staff split recommended in Claude’s `cancel-pr4.report`, with PR6’s till action assigned here. No starting database change, guest cancellation, pause or public ordering. About 420 product and 450 test lines. After G’s Later list, lane L review and lane P pass, request owner landing through the watcher.

<details>
<summary>Files and size</summary>

```text
Land-check:
product: 280-420
tests: 260-450
files:
- docs/superpowers/plans/2026-12-24-d-a2280-staff-cancel.md
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/closed-bill-money.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/server/src/collection-cancel.ts
- apps/server/src/collection-cancel.test.ts
- apps/server/src/give-back-api.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back.ts
- apps/server/src/give-back-reader.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/partial-corrective.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/screens/counter-paid-order.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/till-counter-floor.test.ts
- apps/till/src/widgets/give-back-dialog.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- apps/till/src/widgets/give-back-draft.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order.ts
- apps/till/src/i18n/strings/order-gl.ts
- apps/till/src/i18n/strings/floor-eu.ts
```
</details>
