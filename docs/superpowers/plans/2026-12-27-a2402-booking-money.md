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

## One pull request · See each named check fail first, then pass

1. **Routes** · `routes.test.ts` “Place and rights”. Return drawers with payment delivery. Require drawer id or Outside only when money moves. Keep `booking.manage`, plus `sale.rectify` for corrections. Require Give cash refunds (`sale.refund`) for either refund and cash received into a drawer. Match retries including place before rechecking eligibility in the transaction. Refusals write nothing.
2. **Cash in** · `booking-advance.test.ts` “Bar €100 becomes €150 once”. Store drawer id or Outside on the tender. In `apps/server/src/booking-drawer.ts` allow one cash entry per tender. Today starts from the latest finish and opens once with an audit entry. Earlier payments never open. If that drawer finished a count on or after **Received on** in venue time, retain the earlier payment’s place without changing either count. Otherwise add it now (`packages/db/src/drawer-closes.ts` lines 34–78). Outside never touches cash. `booking-advance-take-off.test.ts` “Applying moves nothing”.
3. **Refunds** · `booking-advance-{give-back,outcome}.test.ts` “Terrace €120 becomes €70” and “Two deposits, one opening”. Whole balances only (`refuseUnlessConfirmed`). Refund one payment directly or all waiting together on Cancel or No-show. Alongside `creditToZero`, link each outcome to its tender refund via `insertRefundReservation` and `carryNewTenderRefund`. Deduct cash now, call `enqueueRefundDrawer` once, roll back together. Outside and Keep move no cash.
4. **Reports** · `cash-up.test.ts` “Dashboard money once”. Group receipts at settlement and subtract completed refunds at return under Cash or Outside Waitron. Skip bill deductions. `accountant-export.booking-payments.test.ts` “One refund” reads either method once under Refunded to the customer on the correction. Exclude linked refunds from the uncorrected list. Preserve Keep and VAT.
5. **Browser** · `booking-payment-dialog.unsaved.test.ts` “Where the money went” starts blank between amount and date. `booking-payment-actions.refund.test.ts` “Keep or Refund” checks Back, focus, changed balances and sign-in preserving step and place. “Where the money comes from” uses the last drawer only for unknown origins. Leave mixed origins blank. Clear vanished drawers with “That drawer is unavailable.” `bookings-screen.payments.test.ts` and `customer-bookings-view.test.ts` “Both places” check the two lists, older wording without a place and amber “Drawer didn’t open” only on failure. Share Orders’ job status and refresh while waiting.
6. **Shared list** · `cash-from.test.ts` “Outside last” covers zero, one and several drawers. Outside alone is plain text in Bookings. Update Orders, till and five guide languages (F, 16:53). `bill-refunds.card.test.ts` and `give-back.test.ts` “Outside survives retry” store explicit `none` as `outside_waitron` on existing cash choices, retaining assignment and float checks.

Rebuild the starting database with `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Run schema and unchanged fiscal guards. Ask the watcher for the reset turn when green after #7402. Report the design change in the PR. Lane P checks 390/1280 px, both themes, English, Spanish and Galician. File the landing request after P passes. The owner lands it.

```
Land-check:
product: 650-1050
tests: 500-900
files:
- packages/db/src/schema/sales.ts
- packages/db/src/schema/drawer-*.ts
- packages/db/src/schema/advance-outcomes.ts
- packages/db/drizzle/*
- packages/db/drizzle/meta/*
- scripts/migration-baseline-epoch.json
- packages/core/src/record-sale.ts
- packages/core/src/settle-sale.ts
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
- apps/server/src/booking-payment-delivery.ts
- apps/server/src/testing/booked-party.ts
- apps/server/src/testing/booking-payment-credit.ts
- apps/server/src/order-money-api.ts
- apps/server/src/receipt-print.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/bill-refunds*.ts
- apps/server/src/give-back*.ts
- apps/server/src/invoice-correction-cash.ts
- apps/server/src/invoice-correction-api.test.ts
- apps/server/src/accountant-export*.ts
- apps/dashboard/src/widgets/order-money.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/till/src/i18n/strings.test.ts
- apps/server/src/guide/*/modules.md
- apps/server/src/guide/*/sales.md
- apps/server/src/guide/*/table-service.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-12-27-a2402-booking-money.md
```
