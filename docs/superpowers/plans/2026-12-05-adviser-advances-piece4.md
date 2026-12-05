# ADVISER-ADVANCES piece 4: a company's payment before the day, on its booking — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

**Status:** for the watcher (lane L, 2026-12-05), revised the same day after a fresh-context read.
Fiscal, a migration and a contract between packages: the owner lands it, with the full review.
Nothing is built. Supersedes "Piece 4 (PR 4)" of [the advances plan](2026-11-19-adviser-advances.md),
written against main of 19 November.

**Goal:** A manager records a company's bank transfer against its booking in the dashboard; Waitron
issues the company a full invoice or a ticket for it at once; on the night, staff take that payment
off the table's bill in **Pay**, and the bill's own invoice covers only the rest.

**Architecture:** The transfer is an ordinary advance sale (`recordSale`, unchanged) with origin
`dashboard`, linked to its booking by a new bookings-module table. It touches no bill until staff
take it off. Taking it off writes, on the bill, a received bill payment of a new method that moves no
money (`booking_advance`) and the usual `bill_advances` row naming it, exactly as a till advance's
payment is linked (`apps/server/src/bill-advances.ts:214-216`, READ). Every reader that finds a
bill's advances or money through `bill_payments` then treats it as it treats a till advance's
payment; only the money readers (cash count, refunds) learn to leave it out.

**Tech Stack:** TypeScript, drizzle (core, payments, fiscal-verifactu and bookings starting
migrations, rebuilt), Hono routes, Lit screens, Vitest.

**Spec:** the owner's answers D4, D5 and D6 (`~/waitron-campaign-l/archive/questions-to-2026-11-21.md:311-313`,
READ; quoted in the advances plan's "Decisions as answered", `2026-11-19-adviser-advances.md:116-118`),
and the item's words on the adviser sheet.

**Code read at:** main `8ebe2dd15f`. **READ** = I opened that line; **RUN** = I ran a command
(`rg`, `wc`, `git log`) and read its output.

---

## 1. Outcome

- In the dashboard's **Bookings**, a manager opens a booked booking and chooses **Record a payment**:
  amount, the day the transfer arrived, **Ticket** or **Full invoice** (with the company's name, tax
  number, address and country), and an optional email address. Waitron issues the invoice at once,
  one line «Pago a cuenta — reserva del 14/12/2026, 40 comensales» at the dine-in rate of the day
  the money arrived, emails it if an address was given, and lists it on the booking.
- On the night, however the party was seated, the table screen says a booking payment is waiting
  for that table, and **Pay** lists today's waiting booking payments, this table's first. **Take
  off**, after a confirmation naming the payer and amount, puts one on this bill for good: **Still
  to pay** and the table screen's amount drop by it, and the bill's invoice lists the dishes,
  «Pago a cuenta n.º F/3, 07/12/2026» −1.000,00, and what is left, as for a till advance.
- If the meal comes to less than the payment, **Take off** is refused; a manager can choose **Keep
  the difference** (the agreed price, D4): the bill's invoice takes off only the meal and comes to
  €0.00, and the difference stays declared on the company's invoice (Q1).

## 2. What changes

**AEAT.** No builder changes: `recordSale` is called as `issueAdvance` calls it
(`bill-advances.ts:172-199`, READ); `recordCorrection` is not called. New records: each booking
payment, an F1 or F2 shaped like a till advance's (one line at the dine-in rate,
`bill-advances.ts:141-170`, READ) with the booking words as its description and, when recorded after
the day the money arrived, that day as its operation date, which `recordSale` files only when earlier
than the issue day (`packages/core/src/record-sale.ts:294-300`, READ). The bill's record is today's
rest-of-bill record (`apps/server/src/advance-deduction.ts:79-153`, READ, unchanged). Under **Keep the
difference** the payment is taken off only up to the meal, its base and VAT worked out from that
amount (`splitGross`, as the deduction's own fallback does, `advance-deduction.ts:111-121`, READ), so
the bill's record is 0.00 and the difference stays on the payment's own record. Since #4133 ("VAT
rates: everything eaten here files at the one dine-in rate", RUN `git log -1 306194dccd`) a table's
meal has one rate. The origin `dashboard` is stored beside the sale and record, not sent, and not in
the fingerprint ("the source and device are inert to the huella",
`packages/fiscal-verifactu/src/write-path.e2e.test.ts:502`, RUN `rg`).

**Migration: yes; test venues are reset.** PR's first line: "Resets test venues: a booking's payment
before the day, and the sale origin 'dashboard' (starting migrations rebuilt)." Rebuild each set with
`pnpm --filter @waitron/server migration-baseline rebuild --set <set>` (`packages/db/package.json:31`,
READ), never by hand. Expected generated diff: about 40 changed lines across the four baselines (six
CHECK lists, one method CHECK, one new table), not the files' size (core's is 4,607 lines, RUN `wc`).

| Set | Change | Why |
| --- | --- | --- |
| core, payments, fiscal-verifactu | `dashboard` joins `SALE_SOURCES` | Today a sale with no device is one of four jobs (`packages/shared/src/origin.ts:24-30`, READ), none of them a manager in the dashboard; the owner chose "Add dashboard" (D5). The one column type (`packages/db/src/schema/origin.ts:8`, READ) puts the list in CHECKs in core (4 tables), payments (1) and fiscal-verifactu (1) (RUN `rg` over the baselines). |
| core | `billPaymentMethod` gains `booking_advance` (`packages/db/src/schema/bill-payments.ts:25`, READ: cash, card) | The take-off's payment row. It is not cash, so `tendered` stays null (`bill_payments_tendered_ck`, `:125-127`, READ). |
| bookings | new `booking_advances` (`id`, `booking_id` FK `bookings`, `advance_sale_id` FK `sales` unique, `recorded_by` FK `persons`, `created_at`), `appendOnly()`, `ledger` | The booking lists its payments, Pay lists today's, piece 5 finds a no-show's. |

`bill_advances` does not change. **Per file** (`module.ts` is at 1,749 of its recorded 1,750 lines,
`parties.ts` at 989 of 1,000 and `bill-pay-dialog.ts` at 2,410 of 2,500, RUN `wc -l` and
`scripts/product-file-size-limits.json:37`, `:48`; new code goes in new files):

| File | Change |
| --- | --- |
| `packages/shared/src/origin.ts`; `packages/db/src/schema/bill-payments.ts`; `packages/bookings/src/schema/booking-advances.ts` (new), classification, `scripts/write-path-tables.json` | the schema above |
| `packages/module/src/booking-seats.ts` (new); `module.ts` | `FloorAnnotator` (`module.ts:153-159`, READ) moves here to make room; adds `BookingPayments` (a descriptor seat, as `floorAnnotations` is, `module.ts:1563`, RUN) and `BookingAdvanceServices` (`CoreServices` extends it) |
| `packages/composition/src/modules.ts:370`; `apps/server/src/modules.ts:21-24` (RUN) | the bookings descriptor fills the seat; `enabledBookingPayments` beside `enabledFloorAnnotators` |
| `apps/server/src/booking-advance.ts` (new); `parties.ts` (`moduleCoreServices`, at most 3 lines) | issue, describe, list waiting, take off |
| `packages/bookings/src/bookings.ts`, `routes.ts`, `dashboard/*` | record a payment; list a booking's payments |
| `packages/reporting/src/cash-up.ts`; `apps/server/src/bill-refunds.ts`; `bill-advances.ts` | leave the method out of the cash count; refuse its refund; Keep's cap |
| `apps/server/src/bill-payments-api.ts`; `apps/till/src/widgets/booking-payments-pay.ts` (new), `bill-payments-list.ts`, the table screen | take off; Pay's list; method words; the table notice |
| receipt labels (`packages/country/src/country.ts:162-164`, `packages/country-es/src/receipt-labels.ts`, RUN `rg`) | `paymentOnAccountForBooking` in all five label languages |

## 3. Choices, against the old piece 4 and the fresh read

- **A non-money bill payment at Take off (the reviewer's cut), not a `bill_advances` row with no
  payment (this plan's first draft).** The table screen's figures come from `readPaymentsByBill`
  (`apps/server/src/bill-payment-rows.ts:279`, called from `parties.ts:821`, `working-order-held-read.ts:234`,
  `orders-list.ts:463`, `bill-request.ts:120`, RUN `rg`), which reads only `bill_payments` through
  `readHeld` (`:99-107`, READ); a link with no payment would leave the foot at the whole total
  (`apps/till/src/state/foot-amounts.ts:28`, `bill-state.ts:160`, READ) and the inline cash and card
  buttons (`till-table-order-screen.ts:4377-4395`, READ) would charge it. With a payment row, the
  payment counts what is left of its advance as money on the bill (`moneyOf`, `bill-payment-rows.ts:45-58`,
  READ), and, as read (Task 4's tests run the main ones), these readers work unchanged: `readBillAdvances` (`bill-advances.ts:310-317`, READ),
  `advancesPaidBy` (`bill-payment-rows.ts:83-89`), `advanceWithOpenCorrection` (`bill-advances.ts:441-449`),
  `issueAdvanceBill` (`invoice-corrections.ts:670-674`), Find a bill's scope and paid figure
  (`find-bill-transactions.ts:51-54`, `find-bill-bills.ts:108-111`), the accountant export
  (`accountant-export.ts:208-222`), `isPartPayment` (`tender-refund-reservation.ts:263-268`),
  `readAdvanceOrderLabel` (`advance-order-label.ts:26-29`), `receipt-print.ts:577-580` (all READ),
  merging (`holdsPayment`, refused `bill.payments_received`, `bill-actions.ts:132`, READ) and reopening
  (RA-D1 carries the payment). That drops the first draft's nullable `bill_payment_id`, its `taken_off`
  column (Keep's cap is the payment's `applied`), Q4's reopen refusal and its reader task.
  **Costs, each a test:** the cash count counts a received bill payment by method
  (`packages/reporting/src/cash-up.ts:110-116`, READ) and must leave this one out, since the money is
  on the advance's own tender (`:104-109`); every refund of it is refused `bill.refund_of_advance`
  (existing, `bill-refunds.ts:278`, RUN `rg`), never the manual route; the payments list names its method
  (`bill-payments-list.ts:139` reads every non-cash payment as card, READ); TypeScript finds the other
  readers of the method (`orders-detail.ts:617`, `personal-data-actions.ts:74`, `receipt-payments.ts:20`,
  `old-box-data-since.ts:276`, `payments-resolution-routes.ts:451`, RUN `rg`).
- **Waiting payments come from the bookings module, never from sale lines.** A till advance made a
  full invoice writes a credit and a full invoice that repeat its line, both on no bill
  (`packages/core/src/record-reissue.ts:101-126`, `advance-order-label.ts:17-19`, READ), so "a
  payment-on-account line with no bill link" would list it, and list a booking ticket made a full
  invoice twice. The `BookingPayments` seat returns the advances (`booking_advances.advance_sale_id`,
  the original receipt) of bookings dated today or yesterday (a dinner past midnight) that are
  `booked` or `seated`; core drops those already in `bill_advances`, voided, or with nothing left, and
  shows each by its current document, following `sale_reissues` as `readBillAdvances` does
  (`bill-advances.ts:314-316`, READ). A cancelled or no-show booking's payment is never listed.
- **Attaching at seating (old 4.1b) is cut.** `seatBooking` is reached only from the dashboard
  (`bookings-screen.ts:343` → `client.ts:84` → `routes.ts:181`, RUN `rg`), so a party seated at the
  till would never have it taken off; and attached to a €0 bill it would, as read and not run, refuse
  the first round sent (`working-order-open.ts:578`, RUN; `refuseBelowAdvances`, `bill-advances.ts:413-428`,
  READ). Take off in Pay needs none of the old "counts only when the meal ends" rules.
- **No table needed to record a payment.** The table gives only the zone, receipt heading and
  description; without one the sale uses the default department (`receiptDefaultDepartment`,
  `packages/venue-service/src/department-receipts.ts:336-341`, READ, as `invoice-email-contact.ts:54`
  does).
- **A moved booking keeps its old date in the invoice's words**: the invoice says what was booked
  when the money arrived. Pay's list reads the booking as it is now.
- **Moved to piece 5:** give back the difference, `correctAdvance`, `advance_outcomes`. No existing
  path gives back a transfer: a corrective's refund skips tenders that are not cash or card
  (`tender-refund-balance.ts:199`, READ). **Cut:** the "(1.000,00 €)" caption (Q5); print and PDF on
  the booking (email through `requestEmailDelivery`, as the Orders screen does, `orders-api.ts:310-311`,
  and `reserveInvoiceDelivery` emails any sale, `invoice-delivery.ts:46-58`, READ; Q6); the
  close-of-day change (a waiting payment does not touch the bill; a taken-off one never exceeds it).
- **Interplay:** #5282, #5291: rebase only. A1885 Route B: a transfer still has no refundable tender,
  so nothing here depends on it. Bookings switched off: the seat is absent, Pay lists nothing, and
  payments already taken off stay on their bills.

---

## Global Constraints

- `write-path.e2e.test.ts` and `inmutabilidad.test.ts` pass **unedited** in every task; a failure there
  stops the task for the owner.
- Starting migrations are rebuilt, never hand-edited; on a rebase conflict take main's and rebuild.
- Refusals say what failed and stop; never what to do; an unknown cause reads "Request unsuccessful,
  please try again." The screen keeps the choices left as controls.
- Money is cents in columns, `Decimal` above. Every economic write calls `requireEconomicWrite`
  (`apps/server/src/trading-admission.ts:26`, RUN) and `refuseUntilRecordable`, as Print the bill does
  (`meal-end.ts:103-105`, READ), inside `withIssuanceTransaction` (`packages/core/src/incidents.ts:30`, RUN).
- A new till route adds refusing cases and inventory rows to `till-api.profile-actions.test.ts` and
  zone rows to `till-api.profile-zones.test.ts` (`.claude/rules/data.md`).
- Forms follow `docs/developers/design-system.md` → Forms (`:3904`); the address uses
  `wt-address-lookup`; no screen draws its own field.
- Focused runs only: `pnpm --filter <pkg> exec vitest run <file>` (never `pnpm test <file> -t`, which
  drops the `-t`). Read the `Tests` count. Each task ends with `pnpm format:check` on changed files and
  the package typecheck. An implementer past ~150 tool calls commits and hands over.

## Worked examples (every test uses these)

Booking: Acme SL, table 7, 14/12/2026, 40 guests. Transfer €1,000.00 arrived 05/12, recorded 07/12.

- **E1 issue.** Full invoice F/3 to Acme SL: one line «Pago a cuenta — reserva del 14/12/2026, 40
  comensales», 10%, base 909.09, VAT 90.91, total 1,000.00, operation date 05/12/2026, origin
  dashboard, one tender `other` 1,000.00. As a ticket: F2, same figures.
- **E2 rest.** 40 × Set dinner €35.00 on one line (1,400.00; base 1,272.73, VAT 127.27: a line's base
  comes from its gross, `packages/menu/src/pricing.ts:232`, RUN `rg`). Take off F/3 → the table shows
  400,00 € owed; a €400 card payment issues the rest: dishes 1,400.00, «Pago a cuenta n.º F/3,
  07/12/2026» −1,000.00, total 400.00; record 10% base 363.64, VAT 36.36.
- **E3 equal.** 40 × €25.00 (1,000.00): Take off issues the €0.00 rest at once (`advancesPaidAll`,
  `bill-payment-settlement.ts:286`, RUN); record 0.00 / 0.00.
- **E4 less.** 32 × €25.00 (800.00): Take off refused `advance.exceeds_bill` {mealTotal 800.00,
  advances 1000.00}. Keep the difference: payment `applied` 800.00; rest's line −800.00 (base −727.27);
  record 0.00 / 0.00; F/3 still declares 909.09 + 90.91.
- **E5 paid first.** E2's bill after €600 cash: Take off refused `bill.overpaid`.

## Review Focus

1. **A party seated at the till** sees the notice and Pay's list exactly as one seated in the
   dashboard (Task 5).
2. **The table screen after Take off** owes the rest, and its inline card button sends 400.00, not
   1,400.00 (Task 5).
3. **Two tills take off the same payment**: one wins, the other is refused `advance.not_waiting`
   (Task 4).
4. **A till advance or booking ticket made a full invoice**: the first is never listed; the second is
   listed once, by its full invoice's number, and the rest's invoice names that number (Task 4).
5. **A dinner split over two bills**: Keep the difference is refused while another bill of the party is
   open, so no credit is kept that the other bill needed (Task 6).

---

## Tasks

Guard suites: **schema** = `pnpm exec vitest run scripts/schema-constraints.test.ts
scripts/append-only-triggers.test.ts scripts/behavioural-triggers.test.ts
scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
scripts/starting-migrations.test.ts scripts/write-path-tables.test.ts`; **fiscal** = `pnpm --filter
@waitron/fiscal-verifactu exec vitest run inmutabilidad write-path.e2e`; **seams** = `pnpm exec vitest
run scripts/module-seams.test.ts scripts/module-graph-honesty.test.ts scripts/workspace-cycles.test.ts
scripts/personal-log-params.test.ts`; **codes** = `pnpm exec vitest run scripts/alert-codes.test.ts
scripts/errors-reachable.test.ts`. From the worktree root.

### Task 1: the origin, the method and the table

**Files:** `packages/shared/src/origin.ts` (+test), `packages/db/src/schema/bill-payments.ts` (+test),
`packages/bookings/src/schema/booking-advances.ts` (new, +test), bookings classification,
`scripts/write-path-tables.json`, the four starting migrations (rebuilt).

- [ ] **Failing tests:** "a sale, bill payment, refund, invoice correction, card payment and AEAT
  record accept origin dashboard with no device, and refuse it with one" (one case per table); "a
  bill payment of method booking_advance is stored received with no tendered amount, and refused with
  one"; "booking_advances refuses a second row for one sale, an update and a delete".
- [ ] Run (fail), implement, rebuild `--set core`, `--set payments`, `--set fiscal-verifactu`,
  `--set bookings`; run the new tests, **schema**, **fiscal**; commit.

### Task 2: issue a booking payment (server, contract, bookings route)

**Produces:** on `BookingAdvanceServices`, `issueBookingAdvance(tx, req: { bookingId; tableId: string
| null; amount: Decimal; receivedOn: string; bookingDate: string; partySize: number; invoice: { kind:
"ticket" } | { kind: "full"; recipient: InvoiceRecipientInput }; email: string | null; operatorId })
: Promise<{ saleId }>` and `describeAdvances(tx, saleIds): Promise<{ saleId; invoiceNumber; issuedOn;
total; kind: "ticket" | "full"; left }[]>` (the current document, following `sale_reissues`).

- The line: dine-in rate from `readVenueVatRates` on `receivedOn`, `rateLines` with
  `advanceRole: "payment_on_account"`, as `bill-advances.ts:141-170`; label
  `paymentOnAccountForBooking` («Pago a cuenta — reserva del {date}, {guests} comensales»; English
  "Payment on account — booking for {date}, {guests} guests"; ca, gl, eu written beside their
  siblings). Kind through `selectOrderInvoice` with an explicit choice (it reads no bill when given
  one, `packages/orders-sales/src/invoice-selection.ts`, READ), so the ticket limit applies. Heading
  and operation description from the table's zone (`VENUE_SERVICE.saleReceiptHeader`,
  `receipt-guests.ts:36-39`, READ), else the default department; `sale-operation-description.ts:9-51`
  (READ) gains that source. `operationDate: receivedOn`; tender `other`, `settledAt` the recording
  moment. Email via `requestEmailDelivery` when given. `booking_advances` row in the same transaction.
- `recordBookingAdvance` in `bookings.ts` refuses a booking that is not `booked`
  (`booking.invalid_transition`, existing, `routes.ts:45`, READ) and a `receivedOn` after today
  (`management.request_invalid` on that field). Route `POST /management-api/bookings/:id/payments`
  under `booking.manage` (`gated`, `routes.ts:118-128`, READ); `listBookings` adds each booking's
  `payments` from `describeAdvances`.
- [ ] **Failing tests** (`apps/server/src/booking-advance.test.ts`, `packages/bookings/src/bookings.test.ts`,
  `routes.test.ts`): E1 as a full invoice and as a ticket (figures, operation date, origin, tender);
  "a booking with no table uses the default department"; "a €3,000.01 ticket is refused
  `sale.total_exceeds_simplified_limit` and writes nothing" (the code `refuseOverSimplifiedLimit`
  throws, RUN `rg`); "while the box waits for its time it is refused and writes nothing"; "a seated
  booking is refused"; "the list shows F/3, 1,000.00, full"; "with an email, one delivery is reserved".
- [ ] Run (fail), implement (`packages/bookings/src/testing/fake-core.ts` gains the verbs), run with
  **seams**, **codes**, **fiscal**; commit.

### Task 3: the Bookings screen

**Files:** `packages/bookings/src/dashboard/booking-payment-dialog.ts` (new), `bookings-screen.ts`,
`client.ts`, `strings.ts`; tests beside each.

- **Record a payment** on a booked booking. Fields: **Amount** (required), **Received on** (required,
  today by default), **Ticket** / **Full invoice**, then for a full invoice **Company name**, the
  tax-number fields of `invoiceIdentifierFields` (`packages/ui/src/invoice-identifier-fields.ts`, RUN),
  **Address** in `wt-address-lookup`, **Country**, all required; **Email** (optional). Button
  **Record payment**, quiet until the form is valid; `FormFeedback` for refusals.
- The booking shows **Paid before the day: F/3 · 1.000,00 € · 07/12/2026** per payment.
- [ ] **Failing tests:** "the company fields appear and are required only for a full invoice"; "an
  amount `1000,00` in Spanish is sent as 1000.00"; "a refusal shows one bottom message and leaves the
  button enabled"; "the booking lists its payment"; the a11y test.
- [ ] Run (fail), implement, run with `scripts/native-form-fields.test.ts`,
  `scripts/shared-ui-users.test.ts` and the bookings dashboard tests; commit.

### Task 4: take off, on the server

**Produces:** the `BookingPayments` seat `waiting(tx, now): Promise<{ saleId; tableId: string | null;
contactName; partySize; bookingDate }[]>` (filled by the bookings module);
`readWaitingBookingPayments(tx, seat, workingOrderId)` (core's filter, this bill's tables first, payer
= the invoice's customer or the booking's contact); `takeOffBookingAdvance(tx, deps, cfg, {
workingOrderId, advanceSaleId, submissionId, keepDifference: boolean, operatorId })`; route
`POST /api/working-orders/:id/booking-payments`; the bill balance gains `bookingPaymentsWaiting`.

- Refusals, in order: bill not open (`working_order.not_open`, existing); a payment pending
  (`refusePendingPartPayment`, `working-order-edit-state.ts:271`, RUN); not waiting
  (`advance.not_waiting`, new: "This booking's payment is no longer waiting."); correction open
  (`advance.correction_open`, existing); received money plus the payment above the meal
  (`bill.overpaid` when payments already cover part, else `advance.exceeds_bill`). Then the received
  `booking_advance` bill payment (`applied` = what is left of the advance) and its `bill_advances`
  row, then `issueWhenFullyPaid`.
- The cash count leaves the method out (`cash-up.ts:110-116`); a refund of it is refused
  `bill.refund_of_advance` (`bill-refunds.ts:278`).
- [ ] **Failing tests** (`apps/server/src/booking-advance-take-off.test.ts`): E2 through the route and
  then the last payment, Print the bill, left without paying (owes 400.00) and deferred close (400.00);
  E3; E5; "a till advance made a full invoice is never listed; a booking ticket made a full invoice is
  listed once, by the full invoice's number, and the rest's invoice names it"; "a cancelled booking's
  payment is not listed"; "yesterday's booking is listed after midnight"; "a second Take off is refused
  `advance.not_waiting`"; "while the box waits for its time, Take off is refused and writes nothing";
  "the day's cash count is the same before and after Take off"; "Refund a payment on it is refused";
  "merging the bill is refused `bill.payments_received`"; "reopening its printed bill carries it, and
  the reopened bill's invoice takes it off"; the profile-actions and profile-zones rows.
- [ ] Run (fail), implement, run with **seams**, **codes**, **fiscal**, `bill-payments-api.test.ts`,
  `advance-final.test.ts`, `reopen-with-advance.test.ts` (both unedited); commit.

### Task 5: take off, at the till

**Files:** `apps/till/src/widgets/booking-payments-pay.ts` (new, +test), `bill-pay-dialog.ts` (a few
lines), `bill-payments-list.ts`, the table screen's bill header, `i18n/strings.ts`, `codes.ts`.

- **Booking payments** at the top of Pay while any wait: "F/3 · Acme SL · reserva del 14/12/2026, 40
  comensales · 1.000,00 €" with **Take off**, drawn with `advanceTicket` (`bill-payments-list.ts:92-108`,
  READ). Take off asks "Take off 1.000,00 € paid by Acme SL? This cannot be undone." with **Take off**
  and **Stop**. The payments list names the method «Pago de la reserva» / "Booking payment" (`:139`).
- The table screen shows "Booking payment waiting: 1.000,00 €" when the bill's tables hold a waiting
  payment (from the bill balance; `parties.ts` gains no more than 3 lines).
- `advance.exceeds_bill` gets till words (none today, RUN `rg exceeds_bill apps/till/src`): "The
  booking's payment ({advances}) is more than this bill ({mealTotal})." / «El pago de la reserva
  ({advances}) es mayor que esta cuenta ({mealTotal}).»
- [ ] **Failing tests:** the list, the confirmation, the refusal; "after Take off the table screen's
  foot shows 400,00 €" and "its inline card button sends 400.00"; "the notice shows on the table with
  a waiting payment and not on another".
- [ ] Run (fail), implement, run with the till's `codes.test.ts`; commit.

### Task 6: Keep the difference (if Q1 is (a) or (b))

- `keepDifference: true` after `advance.exceeds_bill`: needs `sale.rectify`, asked in place as
  Correct invoice asks (`invoice-correction-authorization.ts:57`, RUN); refused
  `advance.party_bill_open` ("Another bill of this table is still open.") while the party has another
  open bill; the payment's `applied` = the meal less received money (refused when not above 0);
  `readBillAdvances` takes such a payment's credit as `applied`, split by `splitGross` at its rate.
  Issues as E4. The confirmation says "This bill will come to 0,00 € and 200,00 € stays on F/3."
- [ ] **Failing tests:** E4 (record, printed line −800.00, F/3 unchanged); "without sale.rectify
  nothing is written"; "with a second open bill it is refused"; "removing a dish after keeping is
  refused `bill.below_advances`".
- [ ] Run (fail), implement, run with **codes**, **fiscal**; commit.

### Task 7: docs

- [ ] Guide, English and Spanish: `table-service.md` gains "Take off a booking's payment
  {#booking-payment}" beside `#pay-window` (`:1346`, RUN), saying a take-off is final; a recording
  paragraph under Bookings in `modules.md` (`:39`, RUN). Re-read `data-protection.md:121-125` (READ: "A
  booking in Waitron holds the guest's name, an optional telephone number and notes, and no email
  address") and `staff.md:161-162` against the change; the box-word guide tests. Backlog: A447
  (`docs/backlog/fiscal.md:49`) says piece 4 is built; piece 5 owns give-back.
- [ ] `/finish-branch`.

## 5. Size

Estimates, product / tests: Task 1 35 / 110; Task 2 220 / 350; Task 3 250 / 300; Task 4 200 / 450;
Task 5 160 / 260; Task 6 70 / 180; Task 7 ~90 lines of guide. About **935 product and 1,650 test
lines**, plus ~40 generated migration lines. **One pull request:** an invoiced payment with no way to
take it off would charge the company twice, and Take off alone is code nothing reaches. Each task stays
well under 100 tool calls.

## 6. Questions for the watcher and owner

1. **When the meal is less than the booking's payment (D4).** (a) **Keep the difference** only; giving
   back comes with piece 5's no-money corrective, and until then a venue that agreed to give it back
   has no Waitron route; (b) both now (about +250 product lines); (c) neither: Take off is refused and
   the bill is paid as a bill with no advance. **Recommended: (a).**
2. **Who may keep the difference.** (a) a `sale.rectify` holder, asked in place; (b) anyone who takes
   payments. **Recommended: (a).**
3. **Who may record a payment.** (a) `booking.manage` (managers by default,
   `packages/bookings/src/permissions.ts:4`, READ); (b) also a sales permission. **Recommended: (a).**
4. *(Withdrawn: reopening now carries the payment.)*
5. **A kept payment's line** prints −800.00 like any deduction; (b) adds "(1.000,00 €)".
   **Recommended: (a).**
6. **Delivery.** (a) email when recorded; (b) also a PDF on the booking. **Recommended: (a).**
7. **Which bookings Pay lists.** (a) today's and yesterday's, `booked` or `seated`, this table's first;
   (b) today's only. **Recommended: (a).**
8. **Dates.** The invoice is dated when recorded, with the day the money arrived as its operation date;
   the tender counts in the takings of the recording day. **Recommended as written**; the adviser may
   be asked to confirm.
9. **A bill paid or closed without taking off a waiting payment** is invoiced in full and, once paid,
   closed deferred or closed at the day's end, has no way back: Reopen to split takes only a printed,
   unpaid bill (`split-after-print.ts:98`, `lockPlacedOrder` refusing any other, `working-order-counter.ts:376-377`,
   RUN `rg -A`). The payment then stays listed until piece 5 while the company has paid twice. (a) the table
   notice and Pay's list (Task 5); (b) also refuse paying off or printing a bill whose table holds a
   waiting payment of today's booking ("A booking payment for this table is waiting.") — which also
   stops a walk-in party seated at a booked table until the payment is taken off elsewhere.
   **Recommended: (a)**; (b) is about 60 more product lines.

## 7. Screens to photograph before landing

Dashboard **Bookings**: the booking with **Record a payment**, the dialog as Ticket and as Full invoice
(with a refusal shown), the booking listing F/3 — both themes, phone width. Till: the table screen's
notice; **Pay** with **Booking payments**, the confirmation, the bill after Take off (foot and payments
list), the `advance.exceeds_bill` refusal with **Keep the difference** and **Stop**, and the printed
rest's ticket of E2 and E4.
