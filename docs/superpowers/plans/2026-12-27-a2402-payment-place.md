# A2402 · PR 2 · Where a booking payment went

## Reuse search

`rg 'cashFrom|readRefundDrawers|advanceOutcomes|cash_payment'` in apps/server/src and packages. Reuse [PR 1](2026-12-27-a2402-booking-money.md)’s drawers and `appendDrawerEntry`. Extend `cashFrom` and `refund-drawers.ts`’s opening check. Preserve `other`. Exclude `record-sale.ts`, `settle-sale.ts`, till and Orders.

## Current design

[Booking payments](../../../DESIGN.md#a-bookings-payments-dashboard), drawing 2 and `d4-booking-*` (owner, 20–22 Dec). P’s `designs/a2402/` 1, 2, 6 and `round-2/` 1–11 with both builder notes supersede drawer buttons (owner, F’s `archive/questions-to-2026-12-26.md`, 13:01–13:55).

## Pieces used

`booking-payment-dialog.ts` adds **Where the money went** between Amount and Received on. Use `cash-from.ts`’s required combobox, initially blank, Outside Waitron last, plain text when alone. Keep `booking-payment-actions.ts`’s buttons and sign-in and `booking-payment-line.ts`’s links, money and dates.

## Fail first, then pass

- `routes.test.ts`, `bookings.test.ts` **“Retry matches drawer ID or outside_waitron before checking availability”**. Manage bookings suffices to receive money. Refunds also require `sale.refund` and `sale.rectify`.
- `booking-advance.test.ts` **“Bar €100 becomes €150 once”**. After `recordSale`, `booking-advance.ts` writes one immutable `advance_places` row per tender in the same transaction (printer ID for cash, null for Outside, no row for unknown). New `booking-drawer.ts` adds cash now unless an earlier receipt falls on or before that drawer’s last finished business day (`businessDayAt`, 01:30 before cutover covers yesterday, lunch covers that day). Link `cash_payment` to either a bill payment or a unique advance tender. Only cash received today at the venue queues an audited `cash_sale` opening by printer and sale without a device. Outside leaves drawers untouched.
- `cash-up.test.ts`, `accountant-export.booking-payments.test.ts` **“Monday receipt, Tuesday entry, Wednesday refund”**. Takings include Cash or Outside once on the settlement business day, even after a closed count. Deduct once by refund method at completion. Workbook retains Monday’s supply period, Tuesday’s issue date and Wednesday’s correction without new columns. `booking-advance-take-off.test.ts` **“Applying changes neither cash nor takings”**.
- `booking-payment-actions.refund.test.ts` **“Mixed sources start blank”**. Default to the payment’s source or Cancel/No-show’s common waiting source. Remembered drawer only if all unknown. One place per whole refund. `booking-payment-dialog.delivery.test.ts` **“Lost drawer clears with inline error”**. `bookings-screen.payments.test.ts`, `customer-bookings-view.test.ts` **“Show source before refund”** check unchanged unknowns and amber only on confirmed failure.

Request core rebuild after A2549. Run [schema checks](../../../.claude/rules/data.md). Flag reset, whole refunds and design rule change. Lane P reviews before owner landing. Estimates include generated files.

```
Land-check:
product: 400-650
tests: 320-520
files:
- packages/db/src/schema/advance-places.ts
- packages/db/src/schema/drawer-entries.ts
- packages/db/src/schema/drawer-entries.test.ts
- packages/db/src/schema/drawer-opens.ts
- packages/db/src/schema/drawer-opens.test.ts
- packages/db/src/schema/index.ts
- packages/db/src/index.ts
- packages/db/src/classification.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- packages/migrations/migrations.manifest.json
- scripts/migration-baseline-epoch.json
- scripts/append-only-triggers.test.ts
- packages/module/src/booking-seats.ts
- packages/module/src/testing/booking-advances.test.ts
- packages/dashboard-kit/src/contract.ts
- packages/bookings/src/routes.ts
- packages/bookings/src/routes.test.ts
- packages/bookings/src/bookings.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/client.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog.ts
- packages/bookings/src/dashboard/booking-payment-dialog.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog.delivery.test.ts
- packages/bookings/src/dashboard/booking-payment-dialog.unsaved.test.ts
- packages/bookings/src/dashboard/booking-payment-actions.ts
- packages/bookings/src/dashboard/booking-payment-actions.refund.test.ts
- packages/bookings/src/dashboard/booking-payment-actions.test.ts
- packages/bookings/src/dashboard/booking-payment-row.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/customer-bookings-view.test.ts
- packages/ui/src/bill-money/cash-from.ts
- packages/ui/src/bill-money/cash-from.test.ts
- packages/ui/src/i18n/bill-money-strings.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- packages/ui/src/booking-payment-line.ts
- packages/ui/src/booking-payment-line.test.ts
- apps/server/src/booking-advance.ts
- apps/server/src/booking-drawer.ts
- apps/server/src/refund-drawers.ts
- apps/server/src/booking-advance.test.ts
- apps/server/src/booking-advance-take-off.test.ts
- apps/server/src/booking-payment-delivery.test.ts
- apps/server/src/testing/booked-party.ts
- packages/reporting/src/cash-up.ts
- packages/reporting/src/cash-up.test.ts
- apps/server/src/accountant-export.booking-payments.test.ts
- apps/server/src/guide/*/modules.md
- docs/backlog/fiscal.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-27-a2402-payment-place.md
```
