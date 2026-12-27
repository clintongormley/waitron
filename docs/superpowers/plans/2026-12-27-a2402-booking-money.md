# A2402 · Where a booking’s money went and came from

## Reuse search

- At `5949e50401`, `rg 'cashFrom|readRefundDrawers|Not from a drawer' apps packages` found Orders and the till sharing `packages/ui/src/bill-money/cash-from.ts`. Extend it for Bookings and A2456. Use `apps/server/src/drawer-close-reminders.ts`’s ordered list once per drawer, even across tills.
- `rg 'advanceOutcomes|outside_waitron|cash_payment' apps/server/src packages` found #7387’s refund method. Keep the original tender (payment record) as `other` so `tender-refund-balance.ts` lines 244–249 still restrict bill refunds. Leave bank details, card returns and new Orders offers out.

## Current design

- [Booking payments](../../../DESIGN.md#a-bookings-payments-dashboard) drawing 2 R1, P1–15, M1–3/A1 and `d4-booking-*` (owner, 20–22 Dec 2026), Orders 03a/b/d (24 Dec), till Cash from (26 Dec).
- `~/waitron-campaign-p/designs/a2402/` frames 1, 2, 6 and `round-2/` 1–11 with both builder notes. Owner, 26 Dec, `~/waitron-campaign-f/questions.md` 13:01, 13:02 and 13:55. One list replaces drawer buttons. Start at the original place. Drop grey correction lines. Keep delivery and failed email notices.

## Pieces used

- In `packages/bookings/src/dashboard/` keep `booking-payment-dialog.ts`’s modal, kind, price, date and delivery fields and `booking-payment-actions.ts`’s buttons, refusal footer and sign-in. Use `packages/ui/src/components/wt-combobox.ts` with automatic search and preserved order.
- Keep `booking-payment-row.ts` and `packages/ui/src/booking-payment-line.ts` for linked documents and outcomes with `packages/shared/src/{money-format,date-time}.ts`’s money and date formats.

## PR 1 · Whole refunds

The watcher split the work on 27 Dec at 03:25 (Lane G, questions.md). Use the 13:55 booking dialog for the fixed whole amount and Orders’ shared list. Write all staff words in five languages. The original place is unknown until PR 2, so start on the last drawer used. Lane C owns the till, Orders and guide changes in A2456.

1. **Routes** · `routes.test.ts` “Place and rights”. Supply drawers with delivery. Require drawer or Outside when money moves. Keep Manage bookings for receipts and existing correction rights. Add Give cash refunds (`sale.refund`) for either refund. Check drawer availability in the transaction. A second refund of the same payment stays refused. Refusals write nothing.
2. **Refunds** · `booking-advance-{give-back,outcome}.test.ts` “Terrace €120 becomes €70” and “Two deposits, one opening”. Whole balances only (`refuseUnlessConfirmed`). Refund one or all waiting on Cancel or No-show from one place. Pair each `creditToZero` with `insertRefundReservation` and `carryNewTenderRefund` for give-back. Deduct each cash return, call `enqueueRefundDrawer` once per action, roll back together. Keep and Outside move no cash.
3. **Reports** · `cash-up.test.ts` “Dashboard money once”. Keep completed refunds at return and skip bill deductions. `accountant-export.booking-payments.test.ts` “One refund” keeps the original invoice unchanged and the correction’s Refunded to the customer amount once, without a method column. Exclude linked refunds from uncorrected returns. Preserve Keep and VAT.
4. **Browser** · `booking-payment-actions.refund.test.ts` “Keep or Refund” checks Back, focus, changed balances and sign-in preserving step and place. Clear lost drawers with “That drawer is unavailable.” `bookings-screen.payments.test.ts` and `customer-bookings-view.test.ts` “Both places” check both lists, older wording and amber “Drawer didn’t open” only on confirmed failure. Reuse Orders’ job refresh.
5. **Shared list** · `cash-from.test.ts` “Outside last” covers zero, one and several drawers. Outside alone is plain text in Bookings.

**PR 2** · Plan separately before building. Record the incoming place beside the payment in booking code, default refunds to that place and include receipts in reports. Leave invoice writers alone.

**Core reset** · Link each returned advance outcome to its refund. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`, schema guards and unchanged fiscal checks. Ask for the turn after #7402 when green. Lane P owns DESIGN.md and checks 390/1280 px in both themes, English, Spanish and Galician. Include Design rule change in the PR and file after P passes. Owner lands.

```
Land-check:
product: 325-550
tests: 250-550
files:
- packages/db/src/schema/advance-outcomes.ts
- packages/db/drizzle/*
- packages/db/drizzle/meta/*
- scripts/migration-baseline-epoch.json
- packages/module/src/booking-seats.ts
- packages/module/src/testing/booking-advances.ts
- packages/dashboard-kit/src/contract.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/bookings*.ts
- packages/bookings/src/testing/fake-core.ts
- packages/bookings/src/dashboard/booking*.ts
- packages/bookings/src/dashboard/customer-bookings-view*.ts
- packages/bookings/src/dashboard/client*.ts
- packages/bookings/src/dashboard/live-queries.ts
- packages/bookings/src/dashboard/strings.ts
- packages/ui/src/bill-money/cash-from*.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/bill-money-strings.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- packages/reporting/src/cash-up*.ts
- apps/server/src/booking-advance*.ts
- apps/server/src/booking-drawer.ts
- apps/server/src/booking-payment-delivery*.ts
- apps/server/src/testing/booked-party.ts
- apps/server/src/testing/booking-payment-credit.ts
- apps/server/src/order-money-api.ts
- apps/server/src/receipt-print.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/accountant-export*.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-12-27-a2402-booking-money.md
```
