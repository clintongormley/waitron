# A2178 · Cancel a paid booking on the till and refund the original card

## Reuse search

`git grep` and `git show` at `70853fc84f` on `cancelBooking`, `recordGivenBackOnBill`, `storedActingConfig` and `refundChoices`. Replaces only PR 2 of `2026-12-26-j-a2178-booking-card.md` at `680f3adea5`.

- Staff can refund from the receipt. Reuse its balance and history (`till-booking-api.test.ts:598–668`), refund recording and delivery (`invoice-corrections.ts:736–748`) and Dashboard recovery (`invoice-correction-alerts.ts:186–189`).
- Staff cannot cancel on the till with an unused advance (`customer-bookings.ts:50–58`) or refund to card from Dashboard Cancel, No-show or Refund… (`booking-payment-actions.ts:364–419`). Dashboard charging stays in PR 3. No new fiscal mechanism, table or stored closing choice.

**Order** · Start from 1b at `9351445cd6`. Build 2a after A2617 PR 1 lands or on its branch (watcher 02:05). J now owns [A2633](2026-12-30-a2633-booking-refund.md) as the first product commit of 2a (watcher 02:53). Build 2b on 2a.

## Current design

- **Till** · P’s `designs/a2178-2` frames 07b–07d, **Advance payment** only (owner, 29 Dec 13:58, J’s `questions.md:551–556`). Watcher added Cancel to PR 2 on 30 Dec at 01:16.
- **Dashboard** · `designs/a2178-2` frames 30, 33–38b. Keep `DESIGN.md` §A booking’s payments, drawing 2 (owner, 20 Dec), with A2402’s standard Refund window (26 Dec) and methods (28 Dec).

## Pieces used

- Share `booking-payment-actions.ts` choices through UI’s `booking-refund.ts`. Use `wayLines` and `refundMethodName` in `way-lines.ts`, `cash-from.ts` and `outside-note.ts`. Omit “up to” because the whole balance goes back.
- Keep `booking-payment-line.ts` for dates, amounts and outcomes, `wt-dialog.ts` on till, `wt-modal.ts` on Dashboard and `wt-button.ts` with `wt-form-actions.ts` for actions and refusals.

Both screens preselect an eligible original card between Cash and Outside Waitron. Show the last four digits when known. Match by provider and charge reference. Combined totals allow only Cash or Outside Waitron. For several cards use each payment’s **Refund…** on the Dashboard.

## PR 2a split cleared by the watcher on 30 December at 04:15

The watcher cleared up to 1,170 product lines and 1,050 test lines for 2a-1 at 05:34 on 30 December. At 06:10 the watcher cleared 1,190 product and 1,090 test lines for P’s drawer loading and failure states. Keep the Dashboard’s words, the till’s RefundDrawer and its refund result. When the whole payment already went back, Cancel files the stored return and closes the booking in one press. A filing refusal leaves it open.

The size includes 46 translation lines moved from Dashboard to UI and the booking draft helpers moved out of the dialog (24 lines removed, 30 added with imports, exports and formatting). The PIN window uses the till’s existing approver lookup for all the permissions the box checks.

The completed booking’s **Issue corrected receipt…** or **Issue corrected invoice…** uses Manage bookings (`booking.manage`) and `sale.rectify`. The return is already stored. No money moves, so this action needs no `sale.refund`. Use P’s 03:21 wording.

**2a-1** lets staff cancel on the till with Keep, Cash or Outside Waitron and see what already went back. Use the receipt for the original card. Send this part to P for the screens and L for the money before push.

**2a-2** adds the original card and Check again. Start on F’s branch once A2617 PR 1 is pushed. Use its not-confirmed window and pass the result of `checkBeforeRefund` to `giveBackOnReader` as `recheckCard`. Reuse reservation, retry and recovery. The watcher moved the completed booking action to the start of 2b on 30 December at 04:40. Build it on 2a-1 while F prepares its push. No part lands without this action. All parts stay together for the owner.

## PR 2a · Box and till Cancel

For both PRs, make each named test fail first, then pass.

- [ ] **Till** · `found-booking-dialog.test.ts` “Cancel asks about €60 left”. Open `booking-cancel.ts` from `found-booking-dialog.ts`. Stack Keep and Refund… above Back. Back changes nothing. Reuse `supervisor-override-dialog.ts` and `find-bill-api.ts`. With several cards offer only Cash or Outside Waitron in Cancel. No separate till No-show or Refund action. Reuse `give-back-result.ts` for **Refunded**, **Booking cancelled** under the amount and **Bills** as the only button, or **Refund waiting** with **Booking cancelled**, **Check again** and **Bills**.
- [ ] **Box** · `till-booking-api.test.ts` “Paid Cancel checks rights and zone”. Share `bookings.ts` checks through `customer-bookings.ts` and `routes.ts`. Check Manage bookings and, for refunds, corrective document and method rights when listing and accepting approvers. Keep profile, drawer and clock checks. Pass the real origin, requester and PIN approver through `booking-seats.ts` and `creditBookingAdvances`. Assert all three for Keep, Cash and Outside.
- [ ] **Already returned** · Card, Cash and Outside Waitron use F’s shared “ask first” step. If SumUp gives no answer about an earlier refund, Cash can proceed only after staff marked it **Not refunded** or the provider confirmed failure. In `booking-advance-give-back.test.ts` prove “Cash after provider return pays nothing” before and after `storeFoundRefunds`. For a mark alone, follow the [03:15 decision](2026-12-30-a2633-booking-refund.md). Use A2633 to file against stored refunds. For €40 of €40, send nothing, file once and close. For €10 back, file −€10 and leave only €30 to refund or keep. Test the till’s remaining amount against the stored returns, including combined totals. Reuse the A2633 checks for Keep and existing bill checks. Keep the zero-send check (`tender-refunds.test.ts:969`). Discovery on pressing Refund (`look-before-refund.test.ts`) waits for A2396 1b.
- [ ] **Card** · Share the receipt’s `giveBackOnReader` (`give-back-reader.ts:91–257`) reservation, send, filing and replay with both clients. Replay before checking status. In the reservation transaction check booking, payments, document, balance and charge. Reject omitted, stale, unrelated or combined card requests. In `booking-advance-give-back.test.ts` cover “€4 returned leaves €6”, “lost reply after close” and “Seat refused during refund”. Refuse Seat only during the live call (`tenderRefundIsLive`). Check against #7871, which removes Take off. Block Keep and further payouts on that payment until answered. Restart between payout and close, then replay to finish closing without a second send.
- [ ] **Filing** · Reuse `checkCorrectionOpenable` and `insertCorrection`. The advance’s invoice number is only a note (`booking-advance-outcome.ts:116`). Share one submission ID per action between correction and refund only for bookings, from either client. Keep the receipt’s two IDs. For Cash and card assert one −€40 correction naming the advance (receipt R5 by differences, full invoice R1), one €40 “given back” entry and nothing waiting (L, 02:33, R1–R4 on `d7888bd720`, test reader).
- [ ] **Close** · In `till-booking-api.test.ts` and the screen tests, an unanswered charge blocks closing. Immediate refund refusal leaves booking and window open. Success records the refund and queues delivery once before closing. When every waiting payment has a refund under way, Cancel on either screen and No-show on Dashboard free the table immediately without another payout. Test both a new and an existing pending refund. Let success arrive after Cancel and assert one correction against that payment’s receipt.
- [ ] **Recovery** · **Check again** uses `resumeTenderRefund` without resending. In `tender-refund-recovery.test.ts` cover “Two checks, one payout”, filing retry under the original origin and filing hold (`order-money-api.ts:163–173`), and late refusal. Discard only this request’s empty correction (`tender-refund-sends.ts:342–354`). Restore Keep and Refund… without reopening the booking. Alert managers after an hour without an answer and **at once when a refund is refused later**.

<details><summary>2a-1 · Estimated additions</summary>

```
Land-check:
product: 430-1190
tests: 380-1090
files:
- apps/server/src/testing/booking-payment-credit.ts
- apps/server/src/testing/booked-party.ts
- apps/server/src/testing/customer-copy.ts
- apps/server/src/booking-payment-delivery.test.ts
- apps/server/src/customer-find-api.test.ts
- apps/server/src/finish-party-advances.test.ts
- apps/server/src/orders-sale-without-order.test.ts
- apps/server/scripts/a1308/time-today-wake.ts
- packages/bookings/src/dashboard/booking-payment-actions*.ts
- docs/superpowers/plans/2026-12-30-a2633-booking-refund.md
- apps/server/src/boot.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/give-back-*.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-recovery*.ts
- apps/server/src/look-before-refund.test.ts
- packages/module/src/booking-seats.ts
- packages/dashboard-kit/src/contract.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/customer-bookings*.ts
- packages/bookings/src/routes*.ts
- apps/till/test/find-bill-fixtures.ts
- apps/till/src/api/find-bill-*.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/booking-cancel*.ts
- apps/till/src/widgets/refund-payout.ts
- apps/till/src/widgets/give-back-steps.ts
- apps/till/src/widgets/give-back-result.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/*.ts
- packages/ui/src/booking-*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-30-j-a2178-booking-refund.md
```

</details>

### 2a-2 · Original card and Check again

On 30 December the watcher cleared 570 product and 490 test lines for 2a-2 at 07:56 and 635 and 590 for 2b at 08:26. Lane J’s questions record another 60 and 120 across both at 09:39, 60 and 100 for the till findings at 09:45 and 40 and 100 across both at 10:04. At 13:27 the watcher cleared 1,450 product and 1,560 test additions including support across both parts. In 2b, count a late card return even after a retry discarded its correction. File it once and leave only the balance to refund or keep. Test both till permission checks and show failed invoice printing on the first answer and on Check again.

Check earlier refunds in parallel on both screens. Correct a known partial return before sending the rest, even if the second refund fails. Check the device can take cash and show a print failure for a corrected full invoice as well as a receipt.

```
Land-check:
product: 200-630
tests: 150-670
files:
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/server/src/counted-refunds*.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/testing/advance-bills.ts
- packages/bookings/src/index.ts
- packages/bookings/src/routes.ts
- packages/module/src/booking-seats.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/give-back-*.ts
- apps/server/src/tender-refund-recovery*.ts
- apps/till/src/api/find-bill-*.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/booking-cancel*.ts
- apps/till/src/widgets/give-back-result.ts
- apps/till/src/i18n/strings*.ts
- apps/till/src/i18n/strings/*.ts
- packages/ui/src/booking-*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-30-j-a2178-booking-refund.md
```

## PR 2b · Dashboard

Check only this booking’s receipts before Cash or Outside Waitron. Check rights again before sending money. **Check again** attempts the correction immediately on a confirmed return. A return confirmed by the provider must not show as failed. Offer the same correction after Cancel and No-show as after completion.

- [x] **Completed bookings** · For a full stored return, offer the correction in the wide row and the phone menu. Show the dates and amount, ask for sign-in when needed, and refresh after another person issues it. The watcher added 145 product and 80 test lines for this action at 04:40. No part lands without it.

- [ ] **Cancel, No-show and Refund…** · In `booking-payment-actions.refund.test.ts` “Two cards ending 1234”, check the original card choice and one independent receipt and correction per payment. Refund… preserves booking status and in-place sign-in. If one refund waits and the other fails, show amber **No answer yet** with **Check again** on the first and red **Did not go through** with **Refund…** on the second. Block combined payouts while either waits.
- [ ] **Free the table** · Test both Cancel and No-show with every waiting payment already being refunded. Each closes immediately without another payout. Repeat the unanswered charge and immediate refusal checks from 2a.

On 30 December at 08:06 the watcher cleared 620 product and 575 test lines for 2b. Use the existing sign-in to resume Check again and the Orders sentence when the provider reports an unavailable balance. Share the reader call between the till and Dashboard. Each checks its own permissions. Exercise separate receipts, lost replies, refusals and pending results through the Dashboard routes in `till-booking-api.test.ts`.

<details><summary>2b · Estimated additions</summary>

```
Land-check:
product: 140-820
tests: 100-890
files:
- packages/bookings/src/bookings.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/widgets/found-booking-dialog.ts
- apps/server/src/errors.ts
- apps/server/src/payments-refunds-routes.ts
- apps/server/src/tender-refund-management.test.ts
- apps/till/src/i18n/t.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections.ts
- apps/till/src/i18n/strings/find-bill-gl.ts
- apps/till/src/i18n/strings/pay-eu.ts
- packages/ui/src/i18n/bill-money-strings.ts
- apps/server/src/booking-advance.ts
- apps/server/src/booking-advance-card.ts
- apps/server/src/booking-advance-outcome.ts
- apps/server/src/boot.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back-press.ts
- apps/server/src/give-back-reader.ts
- apps/server/src/till-booking-api.ts
- apps/server/src/testing/booking-payment-credit.ts
- apps/till/src/widgets/booking-cancel.ts
- apps/till/src/widgets/found-booking-dialog.test.ts
- packages/module/src/testing/booking-advances.ts
- packages/bookings/src/testing/fake-core.ts
- packages/bookings/src/routes.ts
- apps/server/src/till-booking-api.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/sign-in-shell*.ts
- packages/module/src/booking-seats.ts
- packages/dashboard-kit/src/contract.ts
- packages/bookings/src/dashboard/booking*.ts
- packages/bookings/src/dashboard/customer-bookings-view*.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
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

**Review and landing** · Watcher clearance at 02:05, L’s filing review at 02:33 and watcher’s transfer at 02:53 (J’s `questions.md`). The 2a-1 figures include A2633. Update all guide languages. Ask P to update the Cancel and card rules in `DESIGN.md` via the PR. Send L 2a’s code for fiscal review before push. P reviews phone and wide screens in both themes including Galician before each push. Present 1a, 1b, 2a and 2b to the owner together for landing. Flag 1a’s venue reset.
