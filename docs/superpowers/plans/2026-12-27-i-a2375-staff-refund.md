# A2375 · Staff refund unavailable dishes

## Reuse search

At `3f265e4692` I traced `settleFromProviderRow`, `settleEmptyBill`, `outstandingBills` and `bill-refunds.ts:547–595`. **Removing dishes alone leaves the bill overpaid.** The exact-payment check then skips kitchen release and can issue an advance receipt (`bill-payment-settlement.ts:298,343–352,537–541`).

## Current design

**Draft (a), awaiting the owner.** Lane I `questions.md`, watcher 27 Dec 2026 04:22, supersedes the [checkout plan](2026-12-27-i-a2375-checkout.md). Keep [1B](2026-12-26-a2375-pay-first.md)’s locked bill. The deadline change is separate. [Current drawings](../../../DESIGN.md#current-drawings) cover Overpaid (2 and 20 Dec), phone payment `s3` (24 Dec) and A2375 (26 Dec). The unavailable list is proposed.

## Pieces used

Reuse `table-checkout.ts`’s Paid, `unavailableDish` and `formatMoney`, Pay’s `bill-payments-list.ts` and Find a bill’s `find-tip-sheet.ts`. Use `collection-received.ts`’s `restaurantReturned` or `cardReturn` only after a confirmed refund. Ask P for both lists before building.

- [ ] At first confirmation, including recovery, recheck only the phone’s own pay-first bill before its receipt. Check the current menu and period in `guest-order.ts` and each line’s `payable` flag in `stored-order-lines.ts`. Remove unavailable dishes with their extras and incomplete sets in full. Save rejected names and quantities once per bill in `serviceCommands` (`made-here.ts:236`) for reload.
- [ ] In one transaction mark the charge received, then move the meal excess from `applied` to `held` before settlement (`core.sql:161–187`, `close-of-day.ts:208–219`). Send the remainder at agreed prices and email one receipt. If empty, call `settleEmptyBill` directly. No sale, email, ticket or end of visit. For full rejection clear the request as unavailable, avoiding the routing failure in `guest-pay-first-settlement.ts:12`.
- [ ] List unavailable dishes by customer name on the phone and staff name in Pay when open. Date `bill.overpaid` from confirmation and remove the day-close label for this case. Staff follow the alert to Find a bill → Overpaid → Refund. Keep Pay’s normal close. No automatic return or schema change.

**Owner choice.** “The restaurant will return €19.00.” refers to the meal. Even on an empty bill, this Refund sends zero tip (`find-tip-sheet.ts:346`). Where Keep as tip is available, a return depends on staff choosing Refund.

**Failing tests first.** In `guest-payment.test.ts` cover a period ending during a lost reply, deleted dishes, mixed and empty orders, replay and staff takeover. In `overpaid-bills.test.ts` check €19 due immediately and cleared by staff Refund in both cases. Check both lists and reload in `customer-menu-app.test.ts` and `till-app-current-bill-pay.test.ts`.

```
Land-check:
product: 220-360
tests: 280-460
files:
- apps/server/src/guest-*.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-balance.ts
- apps/server/src/online-payment.ts
- apps/server/src/customer-menu-public.ts
- apps/server/src/overpaid-bill*.ts
- apps/server/src/find-bill-transactions.ts
- apps/customer-menu/src/*checkout*.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/widgets/bill-pay*.ts
- apps/till/src/i18n/strings*.ts
- apps/till/src/till-app-current-bill-pay.test.ts
- packages/shared/src/i18n/guest-menu.ts
- docs/superpowers/plans/2026-12-27-i-a2375-staff-refund.md
```
