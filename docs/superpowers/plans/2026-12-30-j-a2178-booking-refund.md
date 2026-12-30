# A2178 · Cancel a paid booking on the till and refund the original card

## Reuse search

`git grep` and `git show` at `70853fc84f` on `cancelBooking`, `recordGivenBackOnBill`, `storedActingConfig` and `refundChoices`. Replaces only PR 2 of `2026-12-26-j-a2178-booking-card.md` at `680f3adea5`.

- Staff can refund from the receipt. Reuse its balance and history (`till-booking-api.test.ts:598–668`), refund recording and delivery (`invoice-corrections.ts:736–748`) and Dashboard recovery (`invoice-correction-alerts.ts:186–189`).
- Staff cannot cancel on the till with an unused advance (`customer-bookings.ts:50–58`) or refund to card from Dashboard Cancel, No-show or Refund… (`booking-payment-actions.ts:364–419`). Dashboard charging stays in PR 3. No new fiscal mechanism, table or stored closing choice.

## Current design

- **Till** · P’s `a2178-2` 07b–07d, **Advance payment** only (owner, 29 Dec 13:58, J’s `questions.md:551–556`). Watcher added Cancel to PR 2 on 30 Dec at 01:16.
- **Dashboard** · `DESIGN.md` §A booking’s payments, drawing 2 (owner, 20 Dec), updated by A2178 frames 11–13 and A2402’s standard Refund window (26 Dec) and methods (28 Dec).

## Pieces used

- Share `booking-payment-actions.ts` choices through UI’s `booking-refund.ts`. Use `wayLines` and `refundMethodName` in `way-lines.ts`, `cash-from.ts` and `outside-note.ts`. Omit “up to” because the whole balance goes back.
- Keep `booking-payment-line.ts` for dates, amounts and outcomes, `wt-dialog.ts` on till, `wt-modal.ts` on Dashboard and `wt-button.ts` with `wt-form-actions.ts` for actions and refusals.

## PR 2 · Make each named test fail first, then pass

- [ ] **Till** · `found-booking-dialog.test.ts` “Cancel asks about €60 left”. Open `booking-cancel.ts` from `found-booking-dialog.ts`. Stack Keep and Refund… above Back. Back changes nothing. Reuse `supervisor-override-dialog.ts` and `find-bill-api.ts`. Unanswered charges still block Cancel.
- [ ] **Dashboard** · `booking-payment-actions.refund.test.ts` “Two cards ending 1234”. Both screens preselect an eligible original card. Display last four digits when known. Match by provider and charge reference. Refund cards separately. Combined totals allow only Cash or Outside Waitron. Refund… preserves status and in-place sign-in.
- [ ] **Box** · `till-booking-api.test.ts` “Paid Cancel checks rights and zone”. Share `bookings.ts` checks through `customer-bookings.ts` and `routes.ts`. Check Manage bookings and, for refunds, corrective document and method rights when listing and accepting approvers. Keep profile, drawer and clock checks. Pass the real origin, requester and PIN approver through `booking-seats.ts` and `creditBookingAdvances`. Assert all three for Keep, Cash and Outside.
- [ ] **Card** · Extend the receipt’s `giveBackOnReader` (`give-back-reader.ts:91–257`) to Dashboard. Reuse its reservation, send, filing and replay. Carry one submission ID per action through both clients. Replay before checking status. In the reservation transaction check booking, payments, document, balance and charge. Reject omitted, stale, unrelated or combined card requests. In `booking-advance-give-back.test.ts` cover “€4 returned leaves €6”, “lost reply after close” and “Seat and take-off refused during refund”. Check the advance’s open correction even on plain take-off. Block Keep and further payouts too.
- [ ] **Close** · Immediate decline leaves booking and window open. Success records and queues delivery once before closing. With multiple cards let staff refund each in turn in Cancel, closing only after the last is settled or pending. No separate till No-show or Refund action. If unanswered, free the table on Cancel or No-show. **Check again** uses `recoverCardRefund`, then `fileAfterRefund` on success under the filing hold (`order-money-api.ts:163–173`). In `tender-refund-recovery.test.ts` cover “Two checks, one payout”, filing retry under the original origin and late decline. Discard only this request’s empty correction on decline (`tender-refund-sends.ts:342–354`). Restore Keep and Refund… without reopening. Reuse the hour alert.
- [ ] **Already returned** · Prove “Cash after provider return pays nothing” before and after `storeFoundRefunds` in `booking-advance-give-back.test.ts`. It records money only. Before Cash, Outside, Keep or bill use, check both `returnedElsewhere` and that `readRefundableTenders` covers each waiting balance. Include combined totals. Proposed for L to confirm · Cancel and No-show free the table with the payment unsettled until A2396 PR 2 corrects it. Zero sends has coverage (`tender-refunds.test.ts:969`). Only `look-before-refund.test.ts` checking discovery on pressing Refund waits for A2396 1b (watcher 29 Dec 18:36).

**Cases for the same tests** · Refuse Seat only during the live call (`tenderRefundIsLive`), take-off until answered. After a restart between payout and close, replay finishes closing without a second send. If card one waits and card two declines, show Check again for one and the decline for two. Keep combined payouts blocked. For L to confirm, use `checkCorrectionOpenable` and `insertCorrection` with the advance’s invoice number as reason, as in `booking-advance-outcome.ts:116` for refund text. Match correction and refund submission IDs only for this booking operation inside the box. Keep the receipt’s distinct client IDs.

Include screen translations in product counts. Update all guide languages. Ask P to update the two Cancel and card rules in `DESIGN.md` via the PR. Get L’s plan review and watcher clearance before building, L’s fiscal review and P’s phone and wide review in both themes including Galician before push. Owner lands with 1a and 1b. Flag 1a’s venue reset.

<details><summary>Estimated additions · 480–680 product lines and 360–540 test lines</summary>

```
Land-check:
product: 480-680
tests: 360-540
files:
- apps/server/src/boot.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/give-back-*.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-recovery.test.ts
- apps/server/src/look-before-refund.test.ts
- packages/module/src/booking-seats.ts
- packages/dashboard-kit/src/contract.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/customer-bookings*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking*.ts
- packages/bookings/src/dashboard/customer-bookings-view*.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
- apps/till/src/api/find-bill-*.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/booking-cancel*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/*.ts
- packages/ui/src/booking-*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-30-j-a2178-booking-refund.md
```

</details>
