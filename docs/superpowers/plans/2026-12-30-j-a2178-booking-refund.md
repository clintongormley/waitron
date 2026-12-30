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
- [ ] **Box** · `till-booking-api.test.ts` “Paid Cancel checks rights and zone”. Share `bookings.ts` checks through `customer-bookings.ts` and `routes.ts`. Require Manage bookings, Issue corrective receipts and invoices and the refund method’s permission. Keep profile, drawer and clock checks. Reuse `creditBookingAdvances` for Keep, Cash and Outside.
- [ ] **Card** · `booking-advance-give-back.test.ts` “€4 returned leaves €6”. In `booking-card-refund.ts` recheck status, payments, document, balance and charge. Reject omissions on close and stale, unrelated or combined card requests. Save the correction and refund reservation together (`reserveTenderRefund`) before sending. Retry with the same ID. Immediate refusal keeps booking and window open. On success record the refund and queue delivery once before closing.
- [ ] **Recovery** · `tender-refund-recovery.test.ts` “Two checks, one payout”. Without an answer, Cancel and No-show free the table immediately. Show **No answer yet** and **Check again** via `recoverCardRefund` without resending (`tender-refund-sends.ts:685–701,727–731`). Block Keep, bill use and repeat payouts while pending. Retry filing alone under the original till or Dashboard. Late refusal discards only an empty correction and restores Keep and Refund… without reopening. Alert immediately on late refusal or failed filing and after an hour unanswered.
- [ ] **Only this check waits for A2396 1b** · `look-before-refund.test.ts` “Already returned at provider, zero sends”.

Translate screens and guides in all languages. Get L’s plan review and watcher clearance before building. Before push get L’s fiscal review and P’s phone and wide review in both themes including Galician. Owner lands with 1a and 1b. Flag 1a’s venue reset.

<details><summary>Estimated additions · 480–680 product lines and 360–540 test lines</summary>

```
Land-check:
product: 480-680
tests: 360-540
files:
- apps/server/src/boot.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/booking-card-refund*.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-recovery.test.ts
- apps/server/src/overpaid-bill-alert*.ts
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
