# A2280-4A · Staff cancel a paid collection · `feat/d-a2280-staff-cancel`

## Reuse search

- `git grep` on #7007 (`4cb637db79`) found `giveBackOnReader`, `reserveTenderRefund` and `deliverPartialCorrective`. Extend the staff refund flow in `apps/server/src/give-back-api.ts`. Reuse `stopDepartureKitchen` in `unpaid-departure.ts`. Checkout expiry handles unpaid orders.
- `git show` on `feat/g-a2279-later` (`28d2b38466`). Keep `collection-release-job.ts:44`, `collection-release.ts:67` and the till’s `state/counter-ready.ts:91`. They already check cancellation or watch the schedule. The handover and ticketed list checks in `working-order-counter.ts` are in `cbae3f8e90` (+3 product, +15 tests, included below).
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

1. Extend `bill-payments-loop.test.ts` using its scheduledPayment fixture and use `collection-cancel.test.ts` for refund checks. Pass `cancelCollectionId` through preview and write. In `collection-cancel.ts` match the order to the settled sale and require one refund of the full tender including any tip on the original SumUp card, with one correction for the sale excluding the tip. Derive both amounts on the box and test a tipped payment. Refuse altered terms, unpaid or collected orders, reserved or refunded money and an active late refund even on another payment for this order (`packages/payments/src/store.ts:838–875`). (2026-12-25, A2338: after an earlier refund on the till, staff can now cancel; what is left is refunded.)
2. Keep person, profile, zone, reason, PIN, clock and filing checks. In `give-back-reader.ts:176–209` recheck eligibility, open the correction, reserve the refund, claim `cancelledAt` once and stop kitchen work together. A refused supervisor check commits nothing. Test both outcomes against handover, Start now and timed release. Cancellation frees the place, removes all three listings, blocks release and handover and tells the kitchen only about sent dishes.
3. Send after commit. Lose the reply and restart through `tender-refund-recovery.ts`. Return the saved result for an authorised repeat and reject a fresh attempt. Assert one refund, staff requester and approver, one correction to zero only after confirmation and one email to the collection address even with a printer. On delay or decline keep the order cancelled and show the actual refund outcome.
4. In `apps/till/src/till-app-counter-move-station.test.ts` and `widgets/give-back-dialog.test.ts` exercise all three lists, ordinary counter orders unchanged, Stop without a write, approval, refusal, pending and success. Watch each focused test fail before the change and pass after. Send lane P phone and wide pictures in both themes, in English, Spanish and Galician.

5. Extend `overpaidBillAlertSource` and the order link allowlist in `alert-format.ts:145` for `bill.collection_refund_owed`. Show one ongoing row per cancelled collection from its first failed tender refund (`failedAt`) while money remains due. Count only that sale’s tender less completed tender refunds including tips. Exclude late bill payments. Test a late payment alongside a decline, initial pending without this row and a retry or partial repayment keeping the balance visible. No dismissal or new storage.
6. The bell row states cancellation, order number and amount owed. Test the Dashboard link in `dashboard-app.test.ts`. Orders still shows Paid (`orders-list.ts:125`). Explain in the guide how staff use the number in Find on the till. Test decline → Find → ordinary full refund → emailed correction to zero and alert gone. Check a recorded manual repayment clears the same balance.

For one card refund, `tender-refund-reservation.ts` passes the cancellation flag and `invoice-correction-legs.ts` accepts its tip. `give-back-press.ts` reports both amounts on repeat. `give-back.test.ts` checks receipt delivery after repayment.

**Delivery.** Override print priority only for this cancellation, including recovery (`partial-corrective.ts:230–268`). Reuse `tender-refunds.test.ts:1607,1645` for the separate hour-old pending incident.

**Landing.** G’s `2026-12-23-g-a2280-collection.md` PR4 at `47fae4829f`, staff split recommended in Claude’s `cancel-pr4.report`, with PR6’s till action assigned here. No starting database change, guest cancellation, pause or public ordering. Estimate including review changes (product and tests) is 210 and 365 for server cancellation and delivery, 140 and 105 for till and words, 70 and 60 for the alert. After G’s Later list, lane C review and lane P pass, request owner landing through the watcher.

The watcher cleared lane P’s corrections at 02:44 on 24 December. After lane C’s fiscal review the watcher cleared the following at 03:16 in lane D’s questions.md. Refuse reopening a cancelled collection in the shared reopening check and reuse the till’s cancellation sentence. Test a handover between the initial check and reservation, and explain how to finish an open refund in each guide.

On 24 December at 03:34 the watcher cleared showing the balance after **Check again** reports a decline, with a product estimate of 280–500 added lines. Lane C took the fiscal review in place of lane L at the watcher’s request (02:40).

On 24 December the product count rose from 499 to 505 added lines. The extra six in `partial-corrective.ts` keep the correction email limited to original receipt recipients, excluding anyone who received only a copy.

<details>
<summary>Files and size</summary>

```text
Land-check:
product: 280-505
tests: 260-725
files:
- apps/server/src/bill-reopen.ts
- apps/server/src/errors.ts
- apps/server/src/till-api-errors.ts
- apps/till/src/i18n/codes.ts
- apps/till/src/i18n/codes.test.ts
- docs/superpowers/plans/2026-12-24-d-a2280-staff-cancel.md
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/closed-bill-money.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/i18n/alerts.test.ts
- packages/shared/src/errors.ts
- apps/server/src/collection-cancel.ts
- apps/server/src/collection-cancel.test.ts
- apps/server/src/give-back-api.ts
- apps/server/src/give-back-press.ts
- apps/server/src/invoice-correction-legs.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/give-back.test.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back.ts
- apps/server/src/give-back-reader.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/partial-corrective.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/api/give-back-client.test.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/screens/counter-paid-order.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/found-bill-refresh.ts
- apps/till/src/screens/till-document-delivery.ts
- apps/till/src/till-navigation.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/widgets/give-back-read.ts
- apps/till/src/till-app-counter-move-station.test.ts
- apps/till/src/widgets/give-back-dialog.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- apps/till/src/widgets/give-back-draft.ts
- apps/till/src/widgets/give-back-form.ts
- apps/till/src/widgets/give-back-steps.ts
- apps/till/src/widgets/give-back-result.ts
- apps/till/src/widgets/give-back-under-way.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/order.ts
- apps/till/src/i18n/strings/order-gl.ts
- apps/till/src/i18n/strings/order-eu.ts
- apps/till/src/i18n/strings/floor-eu.ts
```
</details>
