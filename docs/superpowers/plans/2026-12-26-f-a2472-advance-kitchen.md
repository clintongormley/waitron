# A2472 — Send waiting dishes when a booking payment closes the bill

## Reuse search

Lane F queue A2472. The watcher cleared building on #7380 at 20:20 on 26 December. Rebase onto main after it lands. On main `2d0fb0c882`, Lane F seated a booking with €10 paid and saved €10 of Croquettes at a pay-first table. **Take off** returned 200, settled. The dish had no kitchen ticket or `sent_at`. The box recorded `route.dish_not_sent` with `allergyUnanswered`. Replaying the response in Chromium showed **To pay €0.00** and **Taken off on A/2** without a dish warning (`~/waitron-campaign-f/receipts/a2472/{server,till}.log`).

`rg 'beforeClosing|releasePaidTableRound' apps/server/src` found the check just before settlement (`bill-payment-settlement.ts:371`) and the existing kitchen send. `git show` on #7380 (`fix/f-a2466-pay-allergy`, `cfbac65aa1`) found both helpers below.

## Current design

`DESIGN.md:3493` (booking payments, T1–T6-unsent, approved 7 December 2026, adviser advances piece 4) and `DESIGN.md:2370` (allergy window, a1–a5, approved 14 December 2026, allergy window design). `till-app.ts` renders A2466’s existing `till-party-allergy-dialog` over Take off in `widgets/booking-payments-pay.ts`. Report the placement to lane P with pictures. Update the A2466 note in `docs/backlog/till.md`. Honour the current party’s answer, including **No allergies** carried to a free table under A2462.

## Pieces used

`assertPaymentAllergyAnswered` in `bill-payment-allergy.ts` checks whether payment would send dishes. `payWholeAfterAnswer` in `state/payment-allergy.ts` uses `TableAllergy` to preview and save the answer for the party in the refusal, then retries once. Leave kitchen routing, permissions and fiscal code unchanged.

## Tests first, then the fix

- [ ] **Box — “Take off asks before closing and sends Croquettes once”.** In `booking-advance-take-off.test.ts`, repeat the €10 case with `withTablePayFirst` and the till seat route. Supply `enabledFloorAnnotators(ALL_MODULES)` in `testing/bill-venue.ts` as in `receipts/a2472/probe.patch`. Expect 409 `allergy.unanswered` with the party ID. Bill open, booking seated, advance waiting, no bill payment, meal invoice, kitchen ticket or alert. Save **No allergies**, retry and replay the same submission. Expect settlement, one application, one kitchen ticket item, `sent_at` set and no alert. Add “Keep the difference asks on close and records bill.booking_payment_difference_kept once after approval” and “A partial advance asks but leaves dishes waiting”. Check one ticket after cancelling one of two portions or discarding a draft after full payment.
- [ ] **Box change.** In `booking-advance-take-off.ts`, call `assertPaymentAllergyAnswered(tx, workingOrderId, order.partyId)` before Keep approval and `requireEconomicWrite`. The watcher cleared this order at 21:08 on 26 December so the two windows never compete. The watcher cleared partial payments at 20:43 on 26 December because the bill can close later. Leave replay and the existing draft check alone.
- [ ] **Till — “Take off resumes once after the answer” and “Cancel leaves the payment waiting”.** In `till-app-booking-payments.test.ts`, use A2466’s `allergyView`. Check the question is visible over Take off, with focus inside it. For Keep, ask for approval only after the answer. Refuse an unapproved Keep without applying the advance. Save precedes retry. Only success updates the balance. Cancel returns to Pay with the advance still listed and the confirmation closed. Cancel (including Keep), failed save, a staff change or a replaced Pay window must never retry. Refresh the table if Take off succeeded after Pay closed.
- [ ] **Till change.** In `till-pay-views.ts`, wrap `takeOffBookingPayment` with `payWholeAfterAnswer` using `this.options.tableAllergy()`. Check the same connected session, Pay window and bill. Make the submission ID once outside the retry and preserve the advance and Keep details. Skip the balance update on null. Explain when Take off and Keep ask in each `table-service.md` under `#booking-payment`.

Run each suite before and after its change, serially with `--maxWorkers=2`. Expect 200 instead of 409 and a missing question first, then both suites green. Estimated added lines follow.

Land-check:
product: 13-44
tests: 250-350
files:
- apps/server/src/booking-advance-take-off.test.ts
- apps/server/src/booking-advance-take-off.ts
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/server/src/testing/bill-venue.ts
- apps/till/src/till-app-booking-payments.test.ts
- apps/till/src/till-pay-views.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-26-f-a2472-advance-kitchen.md
