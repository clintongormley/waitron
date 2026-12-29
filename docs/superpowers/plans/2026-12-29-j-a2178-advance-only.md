# A2178 · Advance payment only · Lane J · `feat/j-a2178-advance-only`

## Reuse search

- Searched `purpose|paid_mixed|has_deposit|paymentLines` in Bookings, UI and till. Reuse the advance wording and rows. Remove the choice in Record a payment. Cards come later.
- Traced `bookings.ts` → `apps/server/src/booking-advance.ts`. Only the booking link and retry check store the distinction. Keep `issueBookingAdvance` and `recordSale` unchanged.

## Current design

- Owner, Lane J `questions.md`, 29 Dec 2026 13:58. **Advance payment** / **Pago a cuenta** everywhere replaces 20 Dec’s “No default”. P updates the approved `a2178-2` frames 02, 02b, 32 and DESIGN.md.
- Retain DESIGN.md:2416 “A booking’s payments (Dashboard)” (A2402 round 3, 1–13 and 15–18, owner 28 Dec) and :3826 Bills’ booking window (A2374 `draw/till-*`, 24 Dec).

## Pieces used

- Under `packages/ui/src/components/wt-*.ts` keep `modal`, `dialog`, `price-input`, `input` (date and note), `segmented-control` (method), `invoice-recipient-fields`, `button` and `form-actions` (refusals). Keep `bill-money/{way-lines,cash-from}.ts` for methods and drawers.
- Keep `booking-payment-line.ts` for links, notes, outcomes and drawer warnings, and `packages/shared/src/{money-format,date-time}.ts` for amounts and dates. Update both shared component guides below.

## Build and prove

- [ ] Lane L reads the finished branch before push (watcher 14:17). Before removing the choice, pin the SHA-256 of the complete receipt and full invoice XML in `booking-advance.test.ts`. Use `serializeEnvio` as in `full-comp.fiscal-identity.test.ts`, without `RefExterna`. Use fresh venues with identical tax identity, time, real generated IDs, numbering and chain start. Require the same hashes with both old choices and after removal, without masking fields. Keep line, description, tax and total assertions.
- [ ] Watch `routes.test.ts`, `schema/booking-advances.test.ts` and `booking-payment-dialog.test.ts` fail for recording without a choice, absent column and absent control. Remove booking `purpose` from `dashboard/client.ts`, `routes.ts`, shared types, `bookings.ts` reads, writes and retry comparison, and `schema/booking-advances.ts` including its check. Run `pnpm --filter @waitron/server migration-baseline rebuild --set bookings`. No conversion. Verify retries and changed amounts in `bookings.test.ts`, order in `customer-bookings.test.ts` and absence in requests and till replies. Drop the field from `customer-copy.ts` and explicitly assert its absence in the downloaded JSON in `customer-copy-api.test.ts`.
- [ ] Remove the choice from drafts, validation, focus and error counts. Use advance wording for rows, Refund, No-show and Cancel. Delete `payment.purpose`, `purpose_deposit`, `paid_deposit`, `paid_mixed`, both `_left` forms and the deposit refund item and heading. In `found-booking-dialog.ts` sum the balances with `has_advance` only. Remove `has_deposit` and `has_paid`. Test €40 plus €20 left in all six locales including `eu-ES`. Preserve the separate `deposit` Keep/Refund decision, mixed payment methods, invoice kinds and unrelated purposes. Check totals and remaining balances in `booking-payment-actions` and `found-booking-dialog`, one row in `bookings-screen.payments` and the name in `booking-payment-line`.
- [ ] Cover English, Spanish, Catalan, Valencian, Galician and Basque. Fix instructions, row description and refund example in every guide’s `modules.md`. `packages/shared/src/guide-language.ts:3` lists five guides. Recheck at build time and flag a missing Basque guide to the watcher. Reword A2178 in the backlog to say advance payment and keep it open for cards.
- [ ] Rerun changed suites, `guide-content`, `schema-constraints`, `append-only-triggers`, `behavioural-triggers`, `starting-migrations` and unchanged `write-path.e2e` and `inmutabilidad`. Get P’s local pass before push (phone and wide, both themes, include Galician). Put **Venue reset required — Bookings starting database changed** first in the PR and in the landing request. Include `Design rule change:` in the PR and P’s report in the request. **Owner lands.**

Design rule change: Dashboard booking payments use Advance payment throughout. Record a payment starts with the amount.

Design rule change: Bills’ booking window shows the total remaining as an advance payment.

Estimate 20–65 product lines added, 130–220 removed. Tests 90–180 added, 250–410 removed.

Land-check:
product: 20-65
tests: 90-180
files:
- packages/bookings/src/bookings*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/schema/booking-advances*.ts
- packages/bookings/src/dashboard/booking*.ts
- packages/bookings/src/dashboard/client*.ts
- packages/bookings/src/dashboard/strings.ts
- packages/bookings/src/customer-bookings.test.ts
- packages/bookings/src/testing/customer-bookings.ts
- packages/bookings/src/dashboard/customer-bookings-view.test.ts
- packages/bookings/src/classification.test.ts
- packages/bookings/src/payments-seat.test.ts
- packages/bookings/src/personal-data*.test.ts
- packages/bookings/drizzle/*
- scripts/migration-baseline-epoch.json
- packages/module/src/booking-seats.ts
- packages/dashboard-kit/src/contract.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/screens/find-customer-screen.test.ts
- apps/dashboard/src/testing/find-customer-fixture.ts
- apps/server/src/booking-advance.test.ts
- apps/server/src/customer-copy.ts
- apps/server/src/customer-*-api.test.ts
- apps/server/src/till-booking-api.test.ts
- apps/server/src/testing/booked-party.ts
- apps/server/src/guide/*/modules.md
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill*.ts
- apps/till/src/i18n/strings/settlement-eu.ts
- apps/till/test/find-bill-fixtures.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog.md
- docs/superpowers/plans/2026-12-29-j-a2178-advance-only.md
