# ADVISER-ADVANCES piece 4: a company's payment before the day, on its booking — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

**Status:** for the watcher (lane L, 2026-12-05). Fiscal, a migration and a contract between packages:
the owner lands it, with the full review. Nothing is built. Supersedes "Piece 4 (PR 4)" of
[the advances plan](2026-11-19-adviser-advances.md), which was written against main of 19 November.

**Goal:** A manager records a company's bank transfer against its booking in the dashboard; Waitron
issues the company a full invoice or a ticket for it at once; on the night, staff take that payment
off the table's bill in **Pay**, and the bill's own invoice covers only the rest.

**Architecture:** The transfer is an ordinary advance sale (`recordSale`, unchanged) with origin
`dashboard`, linked to its booking by a new bookings-module table. It touches no bill until staff take
it off; taking it off writes one `bill_advances` row with no bill payment, after which the bill's
invoice takes it off through the existing deduction (`apps/server/src/advance-deduction.ts:79-153`,
READ), exactly as for an advance taken at the till. The readers that today find a bill's advances
only through `bill_payments` learn the row with no payment.

**Tech Stack:** TypeScript, drizzle (core, payments, fiscal-verifactu and bookings starting
migrations, rebuilt), Hono routes, Lit screens, Vitest.

**Spec:** the owner's answers D4, D5 and D6 in the advances plan's "Decisions as answered"
(`2026-11-19-adviser-advances.md:116-118`, READ), and the item's words on the adviser sheet.

**Code read at:** main `8ebe2dd15f`. **READ** = I opened that line; **RUN** = I ran a command
(`rg`, `wc`, `git log`) and read its output.

---

## 1. Outcome

- In the dashboard's **Bookings**, a manager opens a booking that has a table and chooses **Record a
  payment**: amount, the day the transfer arrived, **Ticket** or **Full invoice** (with the company's
  name, tax number, address and country), and an optional email address. Waitron issues the invoice
  at once, one line «Pago a cuenta — reserva del 14/12/2026, 40 comensales» at the dine-in rate of
  the day the money arrived, emails it if an address was given, and lists it on the booking.
- On the night, however the party was seated (the dashboard's **Seat** or opening the table at the
  till), **Pay** on the table's bill lists the booking payments still waiting. **Take off** puts
  one on this bill: **Still to pay** drops by its amount, and the bill's invoice lists the dishes,
  «Pago a cuenta n.º F/3, 07/12/2026» −1.000,00, and what is left, as it does for a till advance.
- If the meal comes to less than the payment, **Take off** is refused, and a manager can choose
  **Keep the difference** (the agreed price, D4): the bill's invoice takes off only the meal and
  comes to €0.00; the difference stays declared on the company's invoice (Q1).

## 2. What changes

**AEAT.** No builder changes: `recordSale` is called as `issueAdvance` calls it
(`apps/server/src/bill-advances.ts:172-199`, READ); `recordCorrection` is not called. New records:
each booking payment, an F1 or F2 shaped like a till advance's (one line at the dine-in rate,
`bill-advances.ts:141-170`, READ) with the booking words as its description and, when recorded after
the day the money arrived, that day as its operation date, which `recordSale` already files only when
earlier than the issue day (`packages/core/src/record-sale.ts:294-300`, READ). The bill's record is
today's rest-of-bill record (`advance-deduction.ts:79-153`, unchanged). Under **Keep the
difference** the payment is taken off only up to the meal, its base and VAT worked out from that
amount (`splitGross`, as the deduction's own fallback does, `advance-deduction.ts:111-121`, READ), so
the bill's record is 0.00 and the difference stays on the payment's own record. Since #4133 ("VAT
rates: everything eaten here files at the one dine-in rate", RUN `git log -1 306194dccd`) a table's
meal has one rate, so no mixed-rate case arises. The origin `dashboard` is stored beside the sale
and record, not sent, and not in the fingerprint ("the source and device are inert to the huella",
`packages/fiscal-verifactu/src/write-path.e2e.test.ts:502`, RUN `rg`).

**Migration: yes; test venues are reset.** The PR's first line: "Resets test venues: a booking's
payment before the day, and the sale origin 'dashboard' (starting migrations rebuilt)." Rebuild each
set with `pnpm --filter @waitron/server migration-baseline rebuild --set <set>`
(`packages/db/package.json:31`, READ), never by hand:

| Set | Change | Why |
| --- | --- | --- |
| core, payments, fiscal-verifactu | `dashboard` joins `SALE_SOURCES` | Every sale names its origin; today a sale with no device is one of four jobs (`packages/shared/src/origin.ts:24-30`, READ), none of them a manager in the dashboard; the owner chose "Add dashboard" (D5). The one column type (`packages/db/src/schema/origin.ts:8`, READ) puts the list in CHECKs in the core baseline (4 tables), payments (1) and fiscal-verifactu (1) (RUN `rg` over the baselines). |
| core | `bill_advances.bill_payment_id` nullable; new `taken_off` (money, nullable), CHECK `taken_off is null or (bill_payment_id is null and taken_off > 0)` | A booking payment has no bill payment (`packages/db/src/schema/bill-advances.ts:18`, READ, is `notNull`); `taken_off` holds a kept difference's cap (Task 6; drop it if Q1 is (c)). |
| bookings | new `booking_advances` (`id`, `booking_id` FK `bookings`, `advance_sale_id` FK `sales` unique, `recorded_by` FK `persons`, `created_at`), `appendOnly()`, `ledger` | The booking lists its payments; piece 5 finds a no-show's. |

**Per file** (new files keep the 1,000-line rule: `parties.ts` is at 989 lines, `module.ts` at 1,749
of its recorded 1,750 and `bill-pay-dialog.ts` at 2,410 of 2,500, RUN `wc -l` and
`scripts/product-file-size-limits.json:37`, `:48`):

| File | Change |
| --- | --- |
| `packages/shared/src/origin.ts` | `"dashboard"` in `SALE_SOURCES` |
| `packages/db/src/schema/bill-advances.ts`, `packages/bookings/src/schema/booking-advances.ts` (new), classifications, `scripts/write-path-tables.json` | the schema above |
| `packages/module/src/booking-advance-services.ts` (new); `module.ts` | `CoreServices extends BookingAdvanceServices`, at most one line added to `module.ts` |
| `apps/server/src/booking-advance.ts` (new) | `issueBookingAdvance`, `describeAdvances`, `readWaitingBookingAdvances`, `takeOffBookingAdvance` |
| `apps/server/src/parties.ts` | `moduleCoreServices` spreads the new verbs (needs backend, clock, log, admission from `boot.ts:3416`, RUN `rg`) |
| `packages/bookings/src/bookings.ts`, `routes.ts`, `dashboard/*` | record a payment; list a booking's payments |
| `apps/server/src/bill-advances.ts`, `bill-payment-rows.ts`, `bill-balance.ts`, `invoice-corrections.ts`, `find-bill-transactions.ts`, `accountant-export.ts`, `split-after-print.ts` | readers (Task 4) |
| `apps/server/src/bill-payments-api.ts`; `apps/till/src/widgets/booking-payments-pay.ts` (new) | the take-off route and Pay's list |
| receipt labels (`packages/country/src/country.ts:162-164`, `packages/country-es/src/receipt-labels.ts`, RUN `rg`) | `paymentOnAccountForBooking` in all five label languages |

## 3. What was cut from the old piece 4, and why

- **Attaching the payment when the booking is seated (old 4.1b), and with it every "counts only when
  the meal ends" rule.** `seatBooking` is reached only from the dashboard's Bookings screen
  (`packages/bookings/src/dashboard/bookings-screen.ts:343` → `client.ts:84` → `routes.ts:181`, RUN
  `rg`); a party seated at the till never reaches it, so its payment would never be taken off and the
  company would pay twice. Attached at seating, a €1,000 payment on a €0 bill would also, as read and not run, be refused
  by the first round sent (`refuseBelowAdvances`, `apps/server/src/working-order-open.ts:578`, RUN `rg`;
  the check, `bill-advances.ts:413-428`, READ), which is why the old plan needed special rules for
  the invariant, **Paid so far** and removing dishes. Taking it off in Pay needs none of them and works
  however the party was seated.
- **Writing a bill payment for it.** `bill_payments.method` holds cash or card only
  (`packages/db/src/schema/bill-payments.ts:25`, READ), and the cash count counts a received bill
  payment on its own day as well as the sale's tender with no bill payment
  (`packages/reporting/src/cash-up.ts:104-116`, READ): as read, not run, the transfer would be counted
  twice.
- **Give back the difference (old 4.3 (a)), `correctAdvance` and `advance_outcomes` (old 4.1c): move
  to piece 5**, which needs the same no-money corrective for kept deposits. No existing path gives
  back a transfer: a corrective's refund skips every tender that is not cash or card
  (`apps/server/src/tender-refund-balance.ts:199`, READ). See Q1.
- **The "(1.000,00 €)" caption on a kept payment's line (old `TillSaleLine.advance.fullAmount`)**:
  the line prints −800.00 like any deduction (Q5).
- **Print and PDF on the booking**: email only, through `requestEmailDelivery`, as the Orders screen's
  Email does (`apps/server/src/orders-api.ts:310-311`, READ); `reserveInvoiceDelivery` emails any
  sale and needs a full invoice only for paper (`apps/server/src/invoice-delivery.ts:46-58`, READ). Q6.
- **The close-of-day change (old conflict 3)**: a waiting payment does not touch the bill, and a
  taken-off one never exceeds it (Take off refuses), so the job meets nothing new.
- **Mixed-rate examples**: a table's meal has one rate since #4133 (above).
- **Kept from the old piece:** the `dashboard` origin (D5), `booking_advances`, a nullable
  `bill_payment_id`, the merge refusal, ticket or full invoice (D6), Keep the difference (D4).

## 4. Interplay

- **Readers that find a bill's advances only through `bill_payments`** (RUN `rg billAdvances`), and
  what each needs: `readBillAdvances` (`bill-advances.ts:289-318`, READ) and
  `advanceWithOpenCorrection` (`:439-451`, READ) — also rows with no payment, by
  `bill_advances.working_order_id`; `advancesPaidBy` (`bill-payment-rows.ts:83-89`, READ) reads
  advances only when a payment paid one, so, as read and not yet run, a bill whose only advance is a
  booking payment would be invoiced in full by `issueWhenFullyPaid` (`bill-payment-settlement.ts:259`, RUN) and shown wrongly
  by `readBillBalance` (`bill-balance.ts:257`, RUN); `issueAdvanceBill`
  (`invoice-corrections.ts:670-674`, READ); Find a bill's zone scope (`find-bill-transactions.ts:51-54`,
  READ); the accountant export's link (`accountant-export.ts:208-222`, READ, `innerJoin` on the
  payment). Unaffected: `paidNoAdvance`, `readPaymentRows`, `bill-refunds.ts:237`, `bill-balance.ts:226`,
  `daily-sales-figures.ts:46` (each about a payment), `owed-receipts.ts:265` (device sales only, READ),
  `advance-taken-off.ts` (reads deduction lines, no payment, RUN `rg`). Find a bill's **paid** figure for
  an open bill (`find-bill-bills.ts:108-111`, READ) leaves a taken-off booking payment out until the
  invoice; cut: Pay shows the bill's own figures (Task 5), and Find a bill's are right once the
  invoice exists.
- **`BillFigures.meal`** is "what the bill's payments add up to once it is paid"
  (`bill-payment-rows.ts:352-356`, READ). A booking payment is no payment, so `meal` becomes the priced
  total less booking credits; `due` stays the priced total less all credits (`:387-390`, READ).
- **Reopen to split** moves a bill's payments to the reopened bill (RA-D1); a booking payment has
  none, and `bill_advances.advance_sale_id` is unique (`bill-advances.ts:40`, READ), so it could not be
  taken off again: refused (Q4).
- **#5282, #5291** (open; printing an advance's line): rebase only. **A1885** (open, Route B lifts
  `refuseTakenOffAdvance` once the table's ticket is at zero): giving back a booking payment would
  still find no refundable tender (`tender-refund-balance.ts:199`); nothing here depends on it.
- **Bookings off**: waiting payments are core sales, so Pay still lists them.

---

## Global Constraints

- `write-path.e2e.test.ts` (golden fingerprints) and `inmutabilidad.test.ts` pass **unedited** in
  every task; a failure there stops the task for the owner.
- Starting migrations are rebuilt, never hand-edited; on a rebase conflict take main's and rebuild.
- Refusals say what failed and stop; no sentence tells the person what to do; an unknown cause reads
  "Request unsuccessful, please try again." The screen keeps the choices left as controls.
- Money is cents in columns, `Decimal` above. Every economic write calls `requireEconomicWrite`
  (`apps/server/src/trading-admission.ts:26`, RUN) and `refuseUntilRecordable`, as Print the bill does
  (`apps/server/src/meal-end.ts:103-105`, READ), inside `withIssuanceTransaction`
  (`packages/core/src/incidents.ts:30`, RUN).
- A new till route adds refusing cases and inventory rows to `till-api.profile-actions.test.ts` and
  zone rows to `till-api.profile-zones.test.ts` (`.claude/rules/data.md`).
- Forms follow `docs/developers/design-system.md` → Forms (`:3904`); the address uses
  `wt-address-lookup`; no screen draws its own field (`scripts/native-form-fields.test.ts`).
- Focused runs only: `pnpm --filter <pkg> exec vitest run <file>` (never `pnpm test <file> -t`,
  which drops the `-t`). Read the `Tests` count. Each task ends with `pnpm format:check` on changed
  files and the package typecheck. An implementer past ~150 tool calls commits and hands over.

## Worked examples (every test uses these)

Booking: Acme SL, table 7, 14/12/2026, 40 guests. Transfer €1,000.00 arrived 05/12, recorded 07/12.

- **E1 issue.** Full invoice F/3 to Acme SL: one line «Pago a cuenta — reserva del 14/12/2026, 40
  comensales», 10%, base 909.09, VAT 90.91, total 1,000.00, operation date 05/12/2026, origin
  dashboard, one tender `other` 1,000.00. As a ticket: F2, same figures.
- **E2 rest.** Bill: 40 × Set dinner €35.00 on one line (1,400.00; base 1,272.73, VAT 127.27: a
  line's base comes from its gross, `packages/menu/src/pricing.ts:232`, RUN `rg`). Take
  off F/3 → Still to pay 400.00; a €400 card payment issues the rest: dishes 1,400.00, «Pago a cuenta
  n.º F/3, 07/12/2026» −1,000.00, total 400.00; record 10% base 363.64, VAT 36.36.
- **E3 equal.** 40 × €25.00 (1,000.00): Take off issues the €0.00 rest at once; record 0.00 / 0.00.
- **E4 less.** 32 × €25.00 (800.00): Take off refused `advance.exceeds_bill` {mealTotal 800.00,
  advances 1000.00}. Keep the difference: `taken_off` 800.00; rest's line −800.00 (base −727.27);
  record 0.00 / 0.00; F/3 still declares 909.09 + 90.91.
- **E5 paid first.** E2's bill after €600 cash: Take off refused `bill.overpaid`.

## Review Focus

1. **A party seated at the till** (not through Bookings) — its payment is listed and taken off
   exactly as one seated in the dashboard (Task 5).
2. **A bill whose only advance is a booking payment** is never invoiced in full: every path that
   issues it (last payment, Print the bill, left without paying, deferred close, close of day) takes
   it off (Task 4).
3. **Two tills take off the same payment** — one wins, the other is refused `advance.not_waiting`,
   never a server error (Task 5).
4. **Merging, or reopening, a bill that took one off** — refused, so no invoice loses it (Task 4).
5. **A payment of a cancelled booking** still shows as waiting until piece 5 corrects it; its words
   carry the booking's date and guests so staff can tell it apart (Task 2's line text; Q7).

---

## Tasks

Guard suites, named once: **schema** = `pnpm exec vitest run scripts/schema-constraints.test.ts
scripts/append-only-triggers.test.ts scripts/behavioural-triggers.test.ts
scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
scripts/starting-migrations.test.ts scripts/write-path-tables.test.ts`; **fiscal** = `pnpm --filter
@waitron/fiscal-verifactu exec vitest run inmutabilidad write-path.e2e`; **seams** = `pnpm exec
vitest run scripts/module-seams.test.ts scripts/module-graph-honesty.test.ts
scripts/workspace-cycles.test.ts scripts/personal-log-params.test.ts`; **codes** = `pnpm exec vitest
run scripts/alert-codes.test.ts scripts/errors-reachable.test.ts`. Run from the worktree root.

### Task 1: the origin and the tables

**Files:** `packages/shared/src/origin.ts` (+test), `packages/db/src/schema/bill-advances.ts`
(+`bill-advances.test.ts`), `packages/bookings/src/schema/booking-advances.ts` (new, +test),
`packages/bookings/src/classification.ts`, `scripts/write-path-tables.json`, the four starting
migrations (rebuilt).

- [ ] **Failing tests:** "a sale, bill payment, refund, invoice correction, card payment and AEAT
  record accept origin dashboard with no device, and refuse it with one" (one case per table);
  "bill_advances takes two rows with no bill payment"; "taken_off is refused on a row with a bill
  payment, and refused at 0"; "booking_advances refuses a second row for one sale, an update and a
  delete".
- [ ] Run them (fail), implement, rebuild `--set core`, `--set payments`, `--set fiscal-verifactu`,
  `--set bookings`; run the new tests, **schema**, **fiscal**; commit.

### Task 2: issue a booking payment (server, contract, bookings route)

**Interfaces — produces:**
`issueBookingAdvance(tx, deps, cfg, req: { bookingId: string; tableId: string; amount: Decimal;
receivedOn: string; bookingDate: string; partySize: number; invoice: { kind: "ticket" } | { kind:
"full"; recipient: InvoiceRecipientInput }; email: string | null; operatorId: string }): Promise<{
saleId: string }>` and `describeAdvances(tx, saleIds): Promise<{ saleId; invoiceNumber; issuedOn;
total; kind: "ticket" | "full"; left }[]>`, both on `BookingAdvanceServices`.

- The line: rate from `readVenueVatRates(tx).dineIn` on `receivedOn`, `rateLines` with
  `advanceRole: "payment_on_account"`, as `bill-advances.ts:141-170`; label
  `paymentOnAccountForBooking` («Pago a cuenta — reserva del {date}, {guests} comensales»; English
  "Payment on account — booking for {date}, {guests} guests"; ca, gl, eu written beside their
  siblings). Invoice kind through `selectOrderInvoice` with an explicit choice (it reads no bill
  when given one, `packages/orders-sales/src/invoice-selection.ts`, READ), so the €3,000 ticket
  limit applies. Receipt heading `VENUE_SERVICE.saleReceiptHeader(tx, zoneId)`
  (`apps/server/src/receipt-guests.ts:36-39`, READ) with the table's zone; the operation
  description gains a `{ kind: "zone"; zoneId }` source in `sale-operation-description.ts:9-51`
  (READ). `operationDate: receivedOn`; tender `other`, `settledAt` the recording moment. Email via
  `requestEmailDelivery` when given. `booking_advances` row in the same transaction.
- `recordBookingAdvance` in `bookings.ts`: refuses a booking not `booked` (`booking.invalid_transition`)
  or without a table (`booking.table_required`), both existing (`routes.ts:44-46`, READ); `receivedOn`
  later than today refused as `management.request_invalid` on that field. Route
  `POST /management-api/bookings/:id/payments` under `booking.manage` (`gated`, `routes.ts:118-128`,
  READ); `listBookings` adds each booking's `payments` from `describeAdvances`.
- [ ] **Failing tests** (`apps/server/src/booking-advance.test.ts`, `packages/bookings/src/bookings.test.ts`,
  `routes.test.ts`): E1 as a full invoice and as a ticket (figures, operation date, origin, tender);
  "a €3,000.01 ticket is refused `sale.total_exceeds_simplified_limit` and writes nothing" (the code `refuseOverSimplifiedLimit` throws, RUN `rg`);
  "while the box waits for its time it is refused and writes nothing"; "a seated booking is refused";
  "a booking with no table is refused"; "the list shows F/3, 1,000.00, full"; "with an email, one
  delivery is reserved".
- [ ] Run (fail), implement (`fake-core.ts` gains the verbs), run with **seams**, **codes**,
  **fiscal**; commit.

### Task 3: the Bookings screen

**Files:** `packages/bookings/src/dashboard/booking-payment-dialog.ts` (new), `bookings-screen.ts`,
`client.ts`, `strings.ts`; tests beside each.

- **Record a payment** on a booked booking with a table. Fields: **Amount** (required), **Received
  on** (required, today by default), **Ticket** / **Full invoice**, then for a full invoice **Company
  name**, the tax-number fields of `invoiceIdentifierFields` (`packages/ui/src/invoice-identifier-fields.ts`,
  RUN), **Address** in `wt-address-lookup`, **Country**, all required; **Email** (optional). Button
  **Record payment**, quiet until the form is valid; `FormFeedback` for refusals.
- The booking shows **Paid before the day: F/3 · 1.000,00 € · 07/12/2026** per payment.
- [ ] **Failing tests:** "the company fields appear and are required only for a full invoice"; "an
  amount `1000,00` in Spanish is sent as 1000.00"; "a refusal shows one bottom message and leaves the
  button enabled"; "the booking lists its payment"; the a11y test.
- [ ] Run (fail), implement, run with `scripts/native-form-fields.test.ts`
  `scripts/shared-ui-users.test.ts` and the bookings dashboard tests; commit.

### Task 4: readers learn a bill's booking payment

**Interfaces — produces:** `AdvanceCredit.paidOnBill: boolean` (false for a booking payment);
`BillAdvances` unchanged otherwise.

- `readBillAdvances` and `advanceWithOpenCorrection`: also rows with `bill_payment_id is null` by
  `working_order_id`; a row with `taken_off` gives `gross = taken_off` and groups `splitGross(taken_off,
  rate)`. `advancesPaidBy`: reads when the bills hold such a row. `readBillFigures`/`unissuedFigures`:
  `meal` less credits with `paidOnBill` false; issued branch adds back only `paidOnBill` credits.
  `issueAdvanceBill`: by `working_order_id` when there is no payment. Find a bill scope: one more arm
  through `bill_advances.working_order_id`. `partPaymentsAmong`: left join, method from the sale's
  tender. `holdsPayment` (`bill-payment-rows.ts:261-273`, READ) answers true for a bill holding such
  a row — trace its callers first (`bill-actions.ts:132` merge, `bill-close.ts:32`,
  `working-order-counter.ts:110`, `cancel-credit.ts:62`, `split-after-print.ts:172`, RUN `rg`).
  `refuseReopen` (`split-after-print.ts:90`, RUN) refuses `split.booking_advance`.
- [ ] **Failing tests** (seed with Task 2's `issueBookingAdvance` and a `bill_advances` row written
  directly; Task 5 adds the route):
  `apps/server/src/booking-advance-bill.test.ts`: E2 through the last payment, Print the bill, left
  without paying (owes 400.00), deferred close (400.00), close of day (issued owing 400.00); "a bill
  whose only advance is a booking payment is never invoiced for 1,400.00"; "merging it is refused
  `bill.payments_received`"; "reopening its printed bill is refused `split.booking_advance`"; "a
  zone-limited device does not see F/3 in Find a bill once taken off at a table outside its zones";
  "the accountant export links F/3 to the bill's invoice"; and the till advance cases in
  `advance-final.test.ts` and `reopen-with-advance.test.ts` pass unedited.
- [ ] Run (fail), implement, run those files, `bill-payments-api.test.ts`, **codes**, **fiscal**; commit.

### Task 5: Take off, at the till

**Interfaces — consumes:** Task 4. **Produces:** `readWaitingBookingAdvances(tx)` (sales with a
`payment_on_account` line, no `bill_advances` row, no bill, not voided, left > 0) and
`takeOffBookingAdvance(tx, deps, cfg, { workingOrderId, advanceSaleId, keepDifference: boolean,
operatorId })`; route `POST /api/working-orders/:id/booking-payments`; the bill balance gains
`bookingPayments: { waiting: Waiting[]; takenOff: Waiting[] }`.

- Refusals, in order: bill not open (`working_order.not_open`, existing); a payment pending
  (`refusePendingPartPayment`, `working-order-edit-state.ts:271`, RUN); not waiting
  (`advance.not_waiting`, new: "This booking's payment is no longer waiting."); correction open
  (`advance.correction_open`); credits plus received money above the meal (`bill.overpaid` when
  payments already cover part, else `advance.exceeds_bill`). Then the row, then
  `issueWhenFullyPaid` (its `advancesPaidAll` path, `bill-payment-settlement.ts:286`, RUN, issues E3).
- Till: `booking-payments-pay.ts` lists **Booking payments** at the top of Pay while any wait, each
  "F/3 · Acme SL · reserva del 14/12/2026, 40 comensales · 1.000,00 €" with **Take off**; taken-off
  ones show as a line like a till advance's. `advance.exceeds_bill` gets till words (none today,
  RUN `rg exceeds_bill apps/till/src`): "The booking's payment ({advances}) is more than this bill
  ({mealTotal})." / «El pago de la reserva ({advances}) es mayor que esta cuenta ({mealTotal}).»
- [ ] **Failing tests:** E2, E3, E5 through the route; "a till advance is never listed as waiting";
  "after Take off it is no longer waiting on any bill"; "a second Take off of the same payment is
  refused `advance.not_waiting`"; "a placed bill is refused"; the profile-actions and profile-zones
  rows; the till widget's list, button and refusal (`apps/till/src/widgets/booking-payments-pay.test.ts`).
- [ ] Run (fail), implement, run with **codes**, **fiscal**, the two profile suites; commit.

### Task 6: Keep the difference (if Q1 is (a) or (b))

- `keepDifference: true` with `advance.exceeds_bill` pending: needs `sale.rectify`, asked in place as
  Correct invoice asks (`invoice-correction-authorization.ts:57`, RUN); writes `taken_off` = meal less
  other credits less received money (refused when that is not above 0), then issues as E4. Till: the
  refusal keeps **Keep the difference** beside **Stop**.
- [ ] **Failing tests:** E4 (record, printed line −800.00, F/3 unchanged); "without sale.rectify
  nothing is written"; "removing a dish after keeping is refused `bill.below_advances`"; "VAT over
  both records is 90.91".
- [ ] Run (fail), implement, run with **fiscal**; commit.

### Task 7: docs

- [ ] Guide, English and Spanish: `table-service.md` gains "Take off a booking's payment
  {#booking-payment}" beside `#pay-window` (`:1346`, RUN), and a recording paragraph under Bookings
  in `modules.md` (`:39`, RUN). Re-read `data-protection.md:121-125` (READ: "A booking in Waitron
  holds the guest's name, an optional telephone number and notes, and no email address") and
  `staff.md:161-162` against the change; the box-word guide tests. Backlog: A447's entry
  (`docs/backlog/fiscal.md:49`) says piece 4 is built; piece 5's plan notes it now owns give-back.
- [ ] `/finish-branch`.

## 5. Size

Estimates, product / tests: Task 1 45 / 120; Task 2 200 / 350; Task 3 250 / 300; Task 4 120 / 400;
Task 5 230 / 400; Task 6 90 / 220; Task 7 ~90 lines of guide. About **935 product and 1,790 test
lines**, plus the regenerated starting migrations (not counted). **One pull request:** a payment
invoiced with no way to take it off would charge the company twice, and the take-off alone would be
code nothing reaches. Each task stays well under 100 tool calls.

## 6. Questions for the watcher and owner

1. **When the meal is less than the booking's payment (D4).** (a) piece 4 builds **Keep the
   difference** only; giving back the difference comes with piece 5's no-money corrective, and until
   then a venue that agreed to give it back has no Waitron route; (b) both now (about +250 product
   lines, `correctAdvance` and its records move here); (c) neither: Take off is refused and the bill
   is paid as a bill with no advance. **Recommended: (a).**
2. **Who may keep the difference.** (a) a `sale.rectify` holder, asked in place; (b) anyone who can
   take payments. **Recommended: (a)**, the old plan's choice.
3. **Who may record a payment.** (a) `booking.manage` (managers by default,
   `packages/bookings/src/permissions.ts:4`, READ); (b) also a sales permission. **Recommended: (a).**
4. **Reopen to split a bill that took off a booking's payment.** (a) refused,
   `split.booking_advance`: "This bill took off a booking's payment, so it cannot be reopened."; (b)
   carried to the reopened bill (a second row per payment and more readers). **Recommended: (a).**
5. **A kept payment's line** prints −800.00 like any deduction; (b) adds "(1.000,00 €)".
   **Recommended: (a).**
6. **Delivery.** (a) email when recorded; (b) also a PDF download on the booking. **Recommended: (a).**
7. **A cancelled or no-show booking's payment** stays in Pay's list until piece 5 corrects it. (a)
   accept; (b) the bookings module tells core when a booking ends (a new contract verb).
   **Recommended: (a)**, piece 5 follows.
8. **Dates.** The invoice is dated when recorded, with the day the money arrived as its operation
   date (filed by `recordSale` only when earlier); the tender counts in the takings of the recording
   day. **Recommended as written**; the adviser may be asked to confirm.
9. **A bill paid or closed without taking off a waiting payment** is invoiced in full, as any bill
   is today. (a) accept: Pay lists waiting payments at its top, and Reopen to split lets staff take
   it off the reopened bill; (b) refuse paying a bill while any payment waits (blocks every table
   while one booking's payment waits). **Recommended: (a).**

## 7. Screens to photograph before landing

Dashboard **Bookings**: the booking with **Record a payment**, the dialog as Ticket and as Full
invoice (with a refusal shown), and the booking listing F/3 — both themes, phone width. Till **Pay**:
**Booking payments** waiting, the bill after Take off, the `advance.exceeds_bill` refusal with **Keep
the difference** and **Stop**, and the printed rest's ticket of E2 and E4.
