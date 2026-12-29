# A2591 · Count the booking payment once

## Reuse search

- Compared `git diff origin/main...fix/c-a2395-pay-after-keep` with A2395 on main (#7242, #7387, #7439). Share ordinary Take off (`booking-advance-take-off.ts`, `linkBookingAdvance`, `usedOnBill`, settlement). Leave sign-in, Keep and Refund on the till. Lane C’s `closePayAfterBookingPayment` closes Pay. `FinishTable.onFinishTable` closes the table.
- Traced `linkSeatedBooking` in `packages/bookings/src/{floor,bookings}.ts`. Resolve each waiting sale through `CustomerBookings.find` to its seated `tabId`. Follow `partyRevisionOfOrder` with `survivingParty` in `party-revision.ts`. Keep `atThisTable` for staff suggestions only since another booking can share the table.

## If the owner chooses option 1

**Owner decision pending.** Watcher 29 Dec 05:13 allowed a draft only (lane I `queue.md` 59–61, lane B walk 6 fault 25, desk `20261229-0513-i-a2591-booking-payment-on-phone.md`). Resolve before opening table ordering. Mia sees “Paid with your booking €10.00” and pays €7.50 on €17.50. If linked payments together exceed what remains after received and reserved money, the phone asks for nothing and staff settle the difference on the till.

**Decide before building.** Option 2 lets staff use Take off first. The guest cannot commit Take off by starting a card payment. For option 1, confirm whether pressing Pay commits Take off even if the card fails or the guest cancels. I recommend that it does, with the remaining balance still payable. For exact cover, ask the guest to confirm applying the payment without a card. For separate bills, printed bills or several payments that together exceed the balance, pause phone payment for staff to resolve. None of these choices is settled.

## Current design

- [DESIGN.md](../../../DESIGN.md#current-drawings) and [online ordering §§6–7](../specs/2026-12-22-online-ordering-design.md). Our order (`s2` 1), Pay and dishes (`s3` 1–4), shares (`s7`) approved 22 Dec 2026. Built pages approved 24 Dec, dish changes 26 Dec.
- Booking payments `T1–T6-unsent` approved 7 Dec, A2395 update 27 Dec. Finish table uses `2026-12-09-phone-order-screen-quieter-design.md` §§3,10, `b2` 5 approved 9 Dec. Get owner approval for drawings of the phone row, nothing due and the unused-payment question before changing the look.

## Pieces used

Keep `guest-table.ts`’s summary row, `packages/shared/src/money-format.ts` and `packages/ui/src/bill-money/{balance,history}.ts` for totals and applied payments. Keep `table-checkout.ts`’s Pay bar. Follow `different-people-ask.ts` with `packages/ui-core/src/components/wt-{dialog,form-actions,button}.ts` and existing waiting amount, Stop and Finish table words.

## One PR · Red then green

Watch each named Vitest case fail first. Make it pass and rerun its file. Server files are under `apps/server/src/`.

- [ ] **Quote.** In `guest-table-bill.test.ts` test “only the seated party sees €7.50” against a second party at the same table and after merging a bill then joining parties. Pass enabled services through `boot.ts`, `table-payment.ts` and `bill-payment-types.ts`. Filter and sum `waitingBookingAdvances` for the phone in `booking-advance-waiting.ts`. In `guest-visit.ts` and `guest-table.ts` preview only the amount without applying it. Test “two shares of €3.75” in `guest-split.test.ts`. Divide the remainder for till and phone in `guest-split.ts`. Use the real balance for dish status. For pay-first, quote against the approved party before a bill exists in `guest-send.ts`. Test €7.50 in `guest-send.test.ts` and through `table-checkout.ts` in the phone suite.
- [ ] **Charge.** In `guest-payment.test.ts` test “one deduction across two phones and a retry”. In `online-payment.ts`’s `reserveOnlinePayment`, after retry and visit checks, apply once before moving dishes or reserving money. Share Take off from the open-bill check through insertion and linking, keeping reopening, pending payment, correction and allergy checks. Use customer origin, no staff id and a separate submission id per deduction. Test a €10 dish against €7.50 remaining in `guest-payment-items.test.ts`. Recalculate and roll back previews in `quoteDishes`. Assert no SumUp call for stale €17.50 or excess. Otherwise check €7.50 plus tip at SumUp, one link, nothing waiting and €17.50 filed across both receipts (`booking-advance-take-off.test.ts` E2). Repeat with staff applying first. Test cancellation, exact cover and the agreed exceptions before enabling them. No fiscal builder changes.
- [ ] **Phone.** In `apps/customer-menu/src/customer-menu-app.test.ts` test “one booking row before and after Take off”. Extend `guest-table.ts` and `packages/shared/src/i18n/guest-menu.ts`. Replace the preview with history once applied. Offer no charge at zero. Check printed and separate bills never promise the same payment twice.
- [ ] **Till.** `booking-advance-waiting.test.ts` “unused after the last bill settles” and `apps/till/src/till-app-finish-paid-bills.test.ts` “Stop keeps the party seated”. Keep the paid-bill assertion at `booking-advance-waiting.test.ts:471`. Return the linked waiting amount separately through `till-party-bills.ts` and `api/floor-api.ts` even on settled bills. In `screens/finish-table.ts` refresh `getPartyBills` before closing. Ask in `screens/finish-booking-payment.ts`. Confirm resumes Finish table. Used or unrelated payments skip it. Update every table-service guide. Check both themes at phone and till widths.

Land-check:
product: 260-390
tests: 350-530
files:
- docs/superpowers/plans/2026-12-29-i-a2591-booking-payment.md
- apps/server/src/boot.ts
- apps/server/src/table-payment.ts
- apps/server/src/bill-payment-types.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/booking-advance-take-off.ts
- apps/server/src/guest-send*.ts
- apps/server/src/guest-payment-items.test.ts
- apps/server/src/guest-visit.ts
- apps/server/src/guest-table.ts
- apps/server/src/guest-table-bill.test.ts
- apps/server/src/guest-split*.ts
- apps/server/src/online-payment.ts
- apps/server/src/guest-payment.test.ts
- apps/server/src/till-party-bills.ts
- apps/server/src/guide/*/table-service.md
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/guest-table.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- packages/shared/src/i18n/guest-menu.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/screens/finish-booking-payment.ts
- apps/till/src/till-app-finish-paid-bills.test.ts
