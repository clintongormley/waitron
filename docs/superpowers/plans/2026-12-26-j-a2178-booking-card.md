# A2178 · Booking deposits and advances by card

## Reuse search

Searched apps, packages and guides at `3ffdff39b2` against J’s `receipts/a2178/facts.md`.

- Extend `bill-reader-payment.ts` (collect and Stop), `insertAttempting` and `bill-payments-loop.ts`. Record assumes payment, so reuse `recordBookingAdvance`’s issue step only after capture. Reuse Prepare’s reader and account checks. Store real attempts before contacting the reader.
- Reuse A2395’s Refund window through `refundChoices` (`way-lines.ts`), A2402’s Dashboard fields and A2396’s provider checks, send, recovery and **Already refunded in SumUp** (L’s branch). Leave refunds after take-off with C.

**Current design**
- Owner, 26 Dec 13:04, “Yes, build it (Recommended)” (`desk/done/20261226-0450-j-a2178-booking-card.md`). P’s `designs/a2178/design.md` frames 1–15 and Limits replace 20 Dec drawing 2’s payment choices. Keep DESIGN.md’s 22 Dec `d4-booking-*` delivery and 24 Dec A2374 Find.
- J’s `questions.md:532` overrides 11–13’s choices (A2402, owner 26 Dec, “Standard refund window (Recommended)”). Keep the refusal. Use 8 Dec one-refund-window §4 and 24 Dec A2313 frames 03a–j, 03l–o.

**Pieces used**
- Till `found-booking-dialog.ts`, `till-manager-pin.ts`, `pay-invoice-line.ts`, `pay-device-sheet.ts`, `pay-equipment.ts`, `card-waiting.ts`, `paid-screen.ts`.
- Dashboard `booking-payment-dialog.ts`, `booking-payment-actions.ts`, `order-money.ts`. Shared `booking-payment-line.ts` (including Find a customer), `list-refusal-actions.ts`, `money-format.ts`, `date-time.ts`, `wt-*.ts` dialog/modal, segmented-control, price-input, invoice-recipient-fields, combobox, button, form-actions, row-actions and icon (P’s card, menu-retry).

**Watcher decision** (J’s `questions.md:630–631`, 26 Dec 15:15) — Take payment on the till first, add refunds to the card from Dashboard second and keep Dashboard payment last. The owner approved frames 8 to 10.

The drawing puts booking refunds on Dashboard, where staff already decide Cancel and No-show. The till takes payment but offers no booking refund. PR 1 resets test venues.

**Planning only.** Claude reviewed the earlier draft. The watcher’s clearance takes effect when lane L’s fiscal read has no open finding. Build only then and after A2395 PR 2 and A2396 are on main. Three hours per PR. Owner lands.

Run named tests failing then passing, serially with `--maxWorkers=2`. Each PR translates screens and guides in all languages, updates both shared guides, includes `Design rule change:` and files the matching section after finish-branch and P’s pass (phone/wide, both themes, include Galician). Estimates exclude generated migrations, epoch metadata and guide translations.

## PR 1 · Take €100 on the till and issue the receipt

Until PR 2 lands, a card deposit goes back as any other does after A2395 PR 2. State in PR 1 that the drawer and Outside Waitron are available and refunds to the original card come in PR 2. Disclose the test venue reset.

- [ ] **Find a bill.** Show Take only for Booked with a reader. No default between Deposit and Advance payment. No tip. Require Manage bookings or manager PIN. Check Booked and reserve by submission in one transaction before dispatch.
- [ ] **No answer yet.** Show Check again on booking and seated bill. Hide and block Take and Record. Refuse Cancel and No-show. Allow Seat and Edit. On confirmation issue one card-paid receipt or full invoice and link the charge in the same transaction. Decline releases the reservation without issuing.
- [ ] **Recovery.** Check again never resends. Alert after an hour without a charge answer, immediately on late refusal or failed issuance. Managers settle uncertain charges in Check card payments.

<details><summary>Implementation checks and landing scope</summary>

Make `payments.working_order_id` nullable and add `booking_id`. Check that exactly one is set. Validate the booking through the bookings module at reservation. Keep the owner fixed in the payment triggers. Reconciliation, personal data and Check card payments must follow booking IDs too. Extend the existing bill payments loop to recover booking attempts by submission. Keep the starting box, operator and till device even if Dashboard checks later. Issue on confirmation day, using the provider capture day in venue time for operation date and VAT. Test across midnight.

Reuse `pendingRows` in the seated bill for Check again. The till booking widget coordinates the form and reader while `booking-payment-line` displays the result. Keep C’s `bill-payment-tenders.ts` link. Check the paths again after C and L land.

- `till-booking-api.test.ts`, `found-booking-dialog.test.ts` — profile, zone, PIN, fiscal and delivery checks before dispatch, Hardware, Stop refusal, decline retains draft, Paid.
- `store.card-and-replay.test.ts`, SumUp and Stripe `provider.test.ts` — one order or booking per attempt, competing starts, changed submission refused, one charge per submission on retry, including Stripe’s key. Check order-only joins in reconciliation. Rebuild changed baselines and disclose the venue reset.
- `bill-payments-loop.test.ts`, `booking-advance.test.ts` — save booking facts, purpose, amount, operator, origin, reader, invoice recipient and print/email choice with the attempt. Race reply, Check again and restart after seating. Expect one linked sale and delivery, VAT on settlement day, neither sale nor delivery on decline. `booking-payments-pay.test.ts` — Check again without Take off.
- `bookings-screen.payments.test.ts` — amber pending line, unavailable actions show `bill_pay.earlier_pending` in red. `booking-advance-outcome.test.ts` — a confirmed card deposit follows the same refund choices as another deposit after A2395 PR 2.
- `payments-api.stuck.test.ts`, `payments-screen.bill-recovery.test.ts` — hour boundary, missing evidence after restore, manager versus restart, retry failed issuance without charging again, late success or refusal.

Land-check:
product: 440-660
tests: 250-440
files:
- docs/superpowers/plans/2026-12-26-j-a2178-booking-card.md
- packages/payments/src/schema/payments.ts
- packages/payments/src/provider.ts
- packages/payments/src/store.ts
- packages/payments/src/store.card-and-replay.test.ts
- packages/payments/src/resolutions.ts
- packages/payments/src/reconcile.ts
- packages/payments/src/reconcile.test.ts
- packages/payments/src/simulator.ts
- packages/payments/src/personal-data.ts
- packages/payments/triggers/payments.sql
- packages/payments/drizzle/0000_baseline.sql
- packages/payments/drizzle/meta/*.json
- packages/payments-stripe/src/client.ts
- packages/payments-stripe/src/provider*.ts
- packages/payments-sumup/src/provider*.ts
- scripts/migration-baseline-epoch.json
- packages/module/src/booking-seats.ts
- packages/bookings/src/schema/bookings.ts
- packages/bookings/drizzle/0000_baseline.sql
- packages/bookings/drizzle/meta/*.json
- packages/bookings/src/bookings.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/customer-bookings.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/booking-payment-actions*.ts
- packages/bookings/src/dashboard/booking-payment-row.ts
- packages/bookings/src/dashboard/bookings-screen.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/customer-bookings-view*.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
- apps/server/src/booking-reader*.ts
- apps/server/src/booking-advance.ts
- apps/server/src/booking-advance.test.ts
- apps/server/src/booking-advance-outcome*.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/booking-advance-take-off*.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/bill-reader-payment.ts
- apps/server/src/bill-payments-loop*.ts
- apps/server/src/bill-balance*.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/payments-resolution-routes.ts
- apps/server/src/payments-api.stuck.test.ts
- apps/dashboard/src/api/payments-api.ts
- apps/dashboard/src/screens/payments-screen.ts
- apps/dashboard/src/screens/payments-screen.bill-recovery.test.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/widgets/found-booking-dialog*.ts
- apps/till/src/widgets/booking-card*.ts
- apps/till/src/widgets/bill-payments-list*.ts
- apps/till/src/widgets/booking-payments-pay*.ts
- apps/till/src/widgets/paid-screen*.ts
- apps/till/src/i18n/strings/find-bill*.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md

</details>

## PR 2 · Refund to the original card from Dashboard

- [ ] **Refund window.** Cancel and No-show offer only Keep and Refund. Both Refund and a payment’s Refund… open the standard window. For one payment offer the eligible original card first, then the drawer or Outside Waitron. Require Manage bookings and Issue corrective receipts and invoices.
- [ ] **Several payments waiting.** Each card payment goes back to its own card through its own **Refund…**. The combined total offers the drawer or Outside Waitron only, even when the last four digits match. `packages/payments/src/provider.ts:71–76` gives no stable card ID.
- [ ] **Booking status.** Refusal leaves the window open and booking unchanged. Issue and deliver the correction before closing the booking. Refunding an individual payment leaves the booking status alone.
- [ ] **No answer yet.** If Cancel or No-show has an unanswered refund, free the table immediately and correct only on confirmation. Late refusal restores Refund… without reopening. Check again never resends. Alert after an hour without a refund answer, immediately on late refusal or failed issuance.

<details><summary>Implementation checks and landing scope</summary>

Share the choices behind `bill-refund-ways.ts` (C `2343aa4728`) and `order-money.ts`. Move `cardFields` to dashboard-kit if still app-only. Follow L `8e302b7668` for returns already made.

- `tender-refund-reservation.test.ts` — recheck linked charge and full remaining balance (reject unrelated charges with matching amount and last four), save refund ID and closing choice, exclude Keep, take-off and duplicate sends.
- `booking-payment-actions.refund.test.ts`, `bookings-screen.payments.test.ts` — both rights, eligible card first for one payment. With two card payments, each Refund… targets its own charge. For two cards with matching last four and for mixed payments, the combined total offers only the drawer or Outside Waitron.
- `booking-advance-outcome.test.ts` — stale balance and combined card refund refused, one correction and delivery before closure. Refuse attempts to bypass booking refunds through the ordinary sale route. Keep fiscal clock checks in place.
- `tender-refund-recovery.test.ts` — hour boundary, late success or refusal after the table is freed, retry failed issuance without refunding twice, zero sends for Already refunded.

Land-check:
product: 280-440
tests: 170-300
files:
- packages/module/src/booking-seats.ts
- packages/bookings/src/bookings.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/customer-bookings.ts
- packages/bookings/src/payments-seat*.ts
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/booking-payment-actions*.ts
- packages/bookings/src/dashboard/booking-payment-row.ts
- packages/bookings/src/dashboard/bookings-screen.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/customer-bookings-view*.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
- apps/server/src/booking-advance-outcome*.ts
- apps/server/src/booking-advance-waiting*.ts
- apps/server/src/booking-advance-take-off*.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/tender-refund-reservation*.ts
- apps/server/src/tender-refund-sends*.ts
- apps/server/src/tender-refund-recovery*.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/tender-refund-types.ts
- packages/dashboard-kit/src/refund-fields*.ts
- apps/dashboard/src/widgets/order-money*.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md

</details>

## PR 3 · Take the same payment in Dashboard

- [ ] Put Take card payment before Record a payment received. Replace Received on with this browser’s last eligible reader, otherwise select a sole reader or ask. Hide Take without one. Reuse PR 1, sharing waiting and Paid through UI. Remove A2178 on completion.

Require Manage bookings. Save the signed-in operator, `source=dashboard`, null device ID and the starting box. Only for this booking route, let that box collect on an eligible connected reader without taking its assignment. Check and reserve the reader atomically against till and Dashboard starts. Move the waiting and Paid views used by both into `booking-card-result`.

<details><summary>Named checks and landing scope</summary>

- `booking-payment-dialog.test.ts` — no default kind, reader defaults (`wt-combobox`, `search="auto"`, `preserve-order`), permission, decline and Done back to list.
- `routes.test.ts`, payments `store.test.ts` — check operator and connected account, check for active payments in the reservation transaction. A competing till keeps its assignment and only one charge starts.

Land-check:
product: 180-320
tests: 110-210
files:
- packages/bookings/src/routes*.ts
- packages/bookings/src/dashboard/booking-actions*.ts
- packages/bookings/src/dashboard/booking-payment-dialog*.ts
- packages/bookings/src/dashboard/bookings-screen.ts
- packages/bookings/src/dashboard/bookings-screen.payments.test.ts
- packages/bookings/src/dashboard/client.ts
- packages/bookings/src/dashboard/strings.ts
- packages/payments/src/device-readers*.ts
- packages/payments/src/store.ts
- packages/payments/src/store.test.ts
- packages/payments/src/provider.ts
- packages/module/src/booking-seats.ts
- apps/server/src/booking-reader*.ts
- apps/server/src/payments-reader-check-routes.ts
- apps/till/src/widgets/card-waiting*.ts
- apps/till/src/widgets/paid-screen*.ts
- packages/ui/src/booking-card-result*.ts
- packages/ui/src/i18n/booking-payment-strings.ts
- packages/ui/src/components/wt-icon*.ts
- apps/server/src/guide/*/modules.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog.md

</details>
