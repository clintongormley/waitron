# A2375 · Staff refund unavailable dishes

## Reuse search

At `3f265e4692` I traced `settleFromProviderRow`, `settleEmptyBill`, `outstandingBills` and `bill-refunds.ts:547–595`. **Removing dishes alone leaves the bill overpaid.** The exact-payment check then skips kitchen release and can issue an advance receipt (`bill-payment-settlement.ts:298,343–352,537–541`).

## Current design

**Draft (a), awaiting the owner.** Lane I `questions.md`, watcher 27 Dec 2026 04:22, supersedes the [checkout plan](2026-12-27-i-a2375-checkout.md). Keep [1B](2026-12-26-a2375-pay-first.md)’s locked bill. The deadline change is separate. [Current drawings](../../../DESIGN.md#current-drawings) cover Overpaid (2 and 20 Dec), phone payment `s3` (24 Dec) and A2375 (26 Dec). The unavailable list is proposed.

## Pieces used

As of 27 Dec, reuse Paid and `formatMoney` in `table-checkout.ts`, Pay’s `bill-payments-list.ts` and Refund in `find-tip-sheet.ts`. No schema change or automatic refund.

- [ ] When the box first confirms this payment, including recovery, use `guest-order.ts` to recheck each dish against the current menu and period. Remove unavailable dishes with their extras and incomplete sets in full. Save rejected names and quantities once per bill in `serviceCommands` (`made-here.ts:236`). Clear the pending order.
- [ ] In that transaction record the charge, then set aside the excess from `applied` in `held` (`core.sql:160–176`, `close-of-day.ts:208–219`). Send only remaining dishes at agreed prices and email one receipt. If none remain, use `settleEmptyBill` with the full meal amount held. Issue no sale, email or kitchen ticket.
- [ ] List unavailable dishes by customer name on the payer’s phone and staff name in Pay. Show “The restaurant will return €19.00.” for the outstanding amount. Keep Pay open and enable ordinary Refund with the tip visible for this settled bill (`bill-payment-results.ts:240`, `bill-payment.ts:474`). Date `bill.overpaid` from confirmation and avoid a false day-close label in Find a bill (`overpaid-bill-alert.ts:28`, `find-bill-transactions.ts:139`).

**Failing tests first.** `guest-payment.test.ts` covers a period ending during a lost reply, mixed and empty orders, and replay. `overpaid-bills.test.ts` checks €19 due immediately and cleared by staff Refund. Check both lists after reload in `customer-menu-app.test.ts` and Refund with tip in `till-app-current-bill-pay.test.ts`.

```
Land-check:
product: 250-400
tests: 300-500
files:
- apps/server/src/guest-*.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-balance.ts
- apps/server/src/online-payment.ts
- apps/server/src/customer-menu-public.ts
- apps/server/src/overpaid-bill*.ts
- apps/server/src/find-bill-transactions.ts
- apps/server/src/guide/*/table-service.md
- apps/customer-menu/src/*checkout*.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/state/bill-payment-results.ts
- apps/till/src/widgets/bill-pay*.ts
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/i18n/strings*.ts
- apps/till/src/till-app-current-bill-pay.test.ts
- packages/shared/src/i18n/guest-menu.ts
- docs/superpowers/plans/2026-12-27-i-a2375-staff-refund.md
```
