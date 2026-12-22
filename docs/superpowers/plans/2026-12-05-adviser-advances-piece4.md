# ADVISER-ADVANCES piece 4: a company's payment before the day, on its booking — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

**Status:** cleared by the watcher 2026-12-06 04:51 with seven changes (written in), rule 5 lists
added 2026-12-07; drawing gate before Tasks 3, 5 and 6's screen. The watcher's read:
`~/waitron-campaign-l/receipts/watcher-plan-reads/2026-12-06-l-adviser-advances-piece4.md`. Fiscal, a migration and a contract between packages: the owner lands it, with the full review.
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

**Code read at:** main `8ebe2dd15f`; the receipts added for the watcher's changes and the rule 5
lists at main `b7c51c3c35`. **READ** = I opened that line; **RUN** = I ran a command
(`rg`, `wc`, `git log`) and read its output.

---

## 1. Outcome

- In the dashboard's **Bookings**, a manager opens a booked booking and chooses **Record a payment**:
  amount, the day the transfer arrived, **Ticket** or **Full invoice** (with the company's name, tax
  number, address and country, in the till's own company form, moved into `@waitron/ui`). Waitron
  issues the invoice at once, one line «Pago a cuenta — reserva del 14/12/2026, 40 comensales» at
  the dine-in rate of the day the money arrived, and lists it on the booking, where **Email** sends
  it through the shared email dialog.
- On the night, however the party was seated, the table screen says a booking payment is waiting
  for that table, and **Pay** lists today's waiting booking payments, this table's first. **Take
  off**, after a confirmation naming the payer and amount, puts one on this bill for good: **Still
  to pay** and the table screen's amount drop by it, and the bill's invoice lists the dishes,
  «Pago a cuenta n.º F/3, 07/12/2026» −1.000,00, and what is left, as for a till advance.
- If the meal comes to less than the payment, **Take off** is refused; a manager can choose **Keep
  the difference** (the agreed price, D4): the bill's invoice takes off only the meal and comes to
  €0.00 at once, so the bill closes there, and the difference stays declared on the company's
  invoice (Q1).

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
| `packages/bookings/src/bookings.ts`, `routes.ts`, `dashboard/*` | record a payment; list a booking's payments; email one |
| `apps/till/src/widgets/invoice-details-fields.ts` → `packages/ui/src/components/wt-invoice-recipient-fields.ts`; `packages/ui/package.json` | the till's company form becomes a shared piece (watcher change 1, Task 3a) |
| `packages/reporting/src/cash-up.ts`; `apps/server/src/bill-refunds.ts`; `bill-advances.ts` | leave the method out of the cash count; name it in `refundTender`; Keep's cap |
| `apps/server/src/bill-payments-api.ts`; `apps/till/src/widgets/booking-payments-pay.ts` (new), `bill-payments-list.ts`, `state/bill-payment.ts`, `screens/bill-money-notice.ts` | take off; Pay's list; method words, no Refund on it; the table notice |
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
  READ), and, as read (Task 4a's end path and the existing suites prove them, watcher change 2), these readers work unchanged: `readBillAdvances` (`bill-advances.ts:310-317`, READ),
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
  (existing, `bill-refunds.ts:282-283`, READ), never the manual route. **Before** that transaction
  the refund route checks the device's profile by `refundTender` (`bill-payments-api.ts:724-725`),
  which reads every method but cash as a card (`bill-refunds.ts:179-192`, READ), so a device that
  takes no reader card would be refused `device.forbidden_action` first (`assertTakesTender`,
  `device-session.ts:396-404`, READ). **Decided (watcher change 3): name it.** `refundTender` returns
  `undefined` for `booking_advance`, which `assertTakesTender` passes (`:392-395`), and a test
  asserts the refusal is `bill.refund_of_advance` (Task 4a). The till offers no Refund on it
  (`refundOffered`, `apps/till/src/state/bill-payment.ts:383-388`, READ, offers one on any received
  payment with money left; Task 5). The payments list names its method
  (`bill-payments-list.ts:144` reads every non-cash payment as card, READ); TypeScript finds the other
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
- **Find a bill on the payment's own invoice (watcher change 5): refused, no corrective.** Find a bill
  can open F/3 before Take off. Its one tender is `other`, which the refundable-tender reader skips
  (`tender-refund-balance.ts:199`, READ), so, as read: **Correct invoice** is refused
  `invoice_correction.money_short`, since what is left to refund (0.00) is below the corrective's
  amount (`checkCorrectionOpenable`, `invoice-corrections.ts:180-194`, READ); **Give money back** is
  refused `tender.refund_unavailable` (`tender-refund-reservation.ts:389-392`, READ). This plan keeps
  both refusals and files no corrective that moves no money: that corrective is piece 5's
  `correctAdvance`, as for giving back the difference. Once taken off and invoiced, the existing
  `advance.taken_off_final_invoice` applies (`refuseTakenOffAdvance`, `advance-taken-off.ts:184-187`,
  READ). Task 4b tests both refusals before Take off, and that nothing is written. The till already
  words both (`apps/till/src/i18n/codes.ts:529-531`, `:766-768`, READ).
- **Moved to piece 5:** give back the difference, `correctAdvance`, `advance_outcomes`. No existing
  path gives back a transfer: a corrective's refund skips tenders that are not cash or card
  (`tender-refund-balance.ts:199`, READ). **Held, in no piece:** D4's tip choice, until the adviser
  answers Q8 (owner, 19 Nov 20:30, Q3: "agreed", recorded as "hold it until the adviser answers
  Q8; build give back and agreed price now", `~/waitron-campaign-l/archive/questions-to-2026-11-21.md:379`,
  READ; watcher change 6). **Cut:** the "(1.000,00 €)" caption (Q5); print and PDF on the booking; the
  close-of-day change (a waiting payment does not touch the bill; a taken-off one never exceeds it).
- **Email from the payment's line, through `wt-invoice-email-dialog` (watcher change 1).** The
  shared dialog (`packages/ui/src/components/wt-invoice-email-dialog.ts:33`, READ) asks for an
  address and calls the screen's `send`; the dashboard's Orders wrapper does the same
  (`apps/dashboard/src/widgets/invoice-email-dialog.ts:50-77`, READ). The Orders route is keyed by
  bill, not sale (`/management-api/orders/:id/invoice-deliveries`, `orders-api.ts:296-317`, READ), and
  a booking payment has no bill, so Task 2 adds a bookings route that calls `requestEmailDelivery`
  the same way. The record dialog loses its Email field.
- **The company form is the till's, moved into `@waitron/ui` (watcher change 1).** `TillInvoiceDetailsFields`
  (`apps/till/src/widgets/invoice-details-fields.ts`, 877 lines, RUN `wc -l`) imports one thing from
  the till: `currentLocale` and `t` (`:38`, READ; 26 string keys and four `currentLocale()` calls, RUN `grep`). The rest comes from `@waitron/ui`,
  `@waitron/shared`, `@waitron/country` (a type) and `@waitron/country-packs` (`:4-37`, READ). `@waitron/ui`
  depends on neither country package today (`packages/ui/package.json`, READ); adding them makes no
  loop, since `country-packs` depends on `country`, `country-es`, `country-gb` and `shared`, and those
  on `contract` and `country` only (their `package.json`, RUN `node -e`). Its send choice (printers,
  email) is off unless `offerSend` is set (`#send`, `:336-341`, READ), so the booking dialog shows the
  company fields only. The dashboard's address lookup is gated to `venue.configure`
  (`venue-settings-api.ts:237-241`, `:340-345`, READ); a `booking.manage` holder without it types the
  address, as the form does with no lookup (`:515-516`, READ). Task 3a moves it.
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
- Forms follow `docs/developers/design-system.md` → Forms (`:3904`); the company fields are the
  shared `wt-invoice-recipient-fields` (Task 3a); no screen draws its own field.
- **Which layer tests what (watcher change 2).** The deduction (the rest's lines, its record, Print
  the bill, deferred close) is piece 1's and its tests run unedited; here **one** end path goes
  through it (E2: Take off, then the €400 card payment). A take-off row has a till advance's shape,
  so the readers §3 lists are proved by that path and the existing suites, not one case each. Of the
  refund and merge refusals, which exist (`refuseAdvanceRefund` refuses every advance payment,
  `advance-taken-off.ts:217-225`, READ; merging refused `bill.payments_received`), only the refund
  case is kept, because `refundTender` changes. "Owes 400.00" is asserted on the server, in
  `readPaymentsByBill`; the till tests only that its inline card button sends 400.00.
- **Screens wait for their drawing** (lane rule 5): see "Screens: current design and pieces used"
  below.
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
   (Task 4a).
4. **A till advance or booking ticket made a full invoice**: the first is never listed; the second is
   listed once, by its full invoice's number, and the rest's invoice names that number (Task 4b).
5. **A dinner split over two bills**: Keep the difference is refused while another bill of the party is
   open, so no credit is kept that the other bill needed (Task 6).
6. **F/3 opened in Find a bill before Take off**: Correct invoice and Give money back are refused and
   write nothing (Task 4b).

---

## Screens: current design and pieces used (lane rule 5, added 2026-12-07)

**Drawing gate.** Tasks 3a and 3b, Task 5 and Task 6's screen part are built only after the owner
approves a drawing of each screen below, in both themes and at phone width. Tasks 1, 2, 4a, 4b and
Task 6's server part may be built first. Task 3a waits with 3b because it only serves 3b's dialog.
On screen, every date and amount follows DESIGN.md's Formats: `7 dic 2026` / `7 Dec 2026`
(`formatAbsoluteDate`, `packages/shared/src/date-time.ts:142`), `1000,00 €` / `€1,000.00` (Spanish
groups thousands only from five digits; `formatMoney`, `packages/shared/src/money-format.ts:23`),
`F/3` as the server sends it (`formatInvoiceNumber`). The «…14/12/2026…» words are the invoice's
printed line, which keeps paper's own forms. No new format. One piece becomes shared:
`wt-invoice-recipient-fields` is the till's existing company form, moved, not redrawn; the shared
pieces list has only `invoiceIdentifierFields` for part of it and `wt-invoice-email-dialog` for the
email (`docs/developers/shared-pieces.md:52-53`, RUN `rg -n -i 'invoice|recipient|company'`).

**Task 3, dashboard Bookings: Record a payment and the booking's payment lines.**

- **Current design:** DESIGN.md's Current drawings has no Bookings entry (RUN `rg -i book` over it
  and `ls ~/waitron-campaign-shared/mockups | grep -iE 'book|reserv|advance|pay|deposit'`: only
  `2026-12-04-counter-part-payment`, which draws the Counter after a part payment, set aside as
  another screen). So the Bookings screen as on main (`packages/bookings/src/dashboard/bookings-screen.ts`)
  is its current design, and the dialog and payment lines are a look change that needs a drawing the
  owner approves. The pieces inside follow the approved Form fields drawing (29 Nov,
  `2026-11-29-field-look-design.md`) and the one-of-each spec (2 Dec).
- **Pieces used:**
  | Thing | Piece |
  | --- | --- |
  | Record a payment on a booked booking | `wt-button size="sm"` in the row's controls, as Seat and No-show (`bookings-screen.ts:386-415`) |
  | The dialog, its buttons, its refusal line | `wt-modal` with `wt-form-actions` (Cancel, then **Record payment**) and `FormFeedback`, as `dashboard-booking-form` (`booking-form.ts:96`, `:333`, `:426-450`) |
  | Amount | `wt-price-input` (`packages/ui/src/components/wt-price-input.ts:34`) |
  | Received on | `wt-input type="date"`, as the booking form's date (`booking-form.ts:347`) |
  | Ticket / Full invoice | `wt-segmented-control` (`packages/ui/src/components/wt-segmented-control.ts:17`) |
  | Company name, tax number, address, country | `wt-invoice-recipient-fields` (Task 3a; inside it `invoiceIdentifierFields`, `wt-address-lookup`, `wt-combobox`) |
  | Email | `wt-invoice-email-dialog` (`packages/ui/src/components/wt-invoice-email-dialog.ts:33`), from **Email** on a payment line |
  | A payment line: «Paid before the day: F/3 · 1000,00 € · 7 dic 2026» and **Email** | text inside the booking's `wt-card` (`bookings-screen.ts:441`), `formatMoney`, `formatAbsoluteDate`, `wt-button size="sm"` |

**Task 5, till: Pay's Booking payments, its confirmation, the method words, the table-screen notice.**

- **Current design:** DESIGN.md's Current drawings, Till, "Payment (guest's bill, Pay, ways to pay,
  cash, reader, Paid)": `till/` `o`, `q` 1, 2, 4, `r`, `k` 2–4, `ah`, `ba`–`bd`, spec till redesign
  §7.1–7.11, approved 26 Nov (on 4 Dec `ah` 3's tip caption went and the Cash keypad changed); and
  "Order screen": `till/` `d`, `g`, `af`, `bi`, `u`, `s`, `m`, spec §4 and §14.4, approved 26 Nov
  (`bi` 27 Nov). None draws a Booking payments section, a take-off confirmation, a booking payment in
  the payments list or a booking notice on the table screen (same search as Task 3), so each needs a
  drawing the owner approves, built into those frames.
- **Pieces used:**
  | Thing | Piece |
  | --- | --- |
  | Booking payments heading | the payments list's `h3` (`bill-payments-list.ts:122`) |
  | A waiting payment: «F/3 · Acme SL», «Booking for 14 Dec 2026 · 40 guests», «1000,00 €» | `wt-answer-row` (`packages/ui/src/components/wt-answer-row.ts`), the whole row opening the confirmation; `formatAbsoluteDate`, `formatMoney`, the guest count with `Intl.NumberFormat` |
  | Take off confirmation and its buttons (**Stop**, **Take off**) | a Pay step (`SheetView`, `pay-equipment.ts:113-116`) whose foot is `wt-foot-button-bar` (`packages/ui/src/components/wt-foot-button-bar.ts`), stacked full width with the main button teal on top and **Stop** under it, as DESIGN.md's Button rows rule draws Pay (watcher 2026-12-07 17:26, after lane P's second read of the drawing) |
  | A refusal (`advance.exceeds_bill`, `advance.not_waiting`) | `formMessage` (`packages/ui/src/components/wt-form-actions.ts`, exported from `@waitron/ui`) above that foot, as `copied-bill-dialog.ts` draws its refusal |
  | The booking payment in the payments list | `paymentRow` (`bill-payments-list.ts:144`) with the method «Booking payment» / «Pago de la reserva»; its ticket line, `advanceTicket` (`:94-108`), draws its date with its own `calendarDateFormatter` options (dd/mm/yyyy), which DESIGN.md's Single day rule replaces: it moves to `formatAbsoluteDate`, so Pay shows one date style |
  | The table-screen notice «Booking payment waiting: 1000,00 €» | a `bill-money-notice` line, as `beingPaidNotice` (`apps/till/src/screens/bill-money-notice.ts:19-25`) |

**Task 6's screen part, till: the Keep the difference control and confirmation.**

- **Current design:** the same Payment frames; none draws it, so it needs a drawing the owner
  approves.
- **Pieces used:** **Keep the difference** is the main (teal) button of the refused step's
  `wt-foot-button-bar`, stacked above **Stop**; its confirmation is a Pay step as above; the in-place `sale.rectify` sign-in is
  `till-supervisor-override-dialog` (`apps/till/src/widgets/supervisor-override-dialog.ts:56`), as
  Give money back asks (`give-back-dialog.ts`, RUN `rg -l`); amounts by `formatMoney`.

**The owner's drawing answers.** Owner approved the drawing 2026-12-07 18:06 (questions.md, lane L):
the date of the transfer is entered with the browser's date box; the till's Take off button reads
«Aplicar» in Spanish; no "Invoice" label above the Receipt / Full invoice choice; Pay is solid teal
on a table's order screen when nothing is unsent; the B2b example names €3,000.00.

The build's known differences from the drawing:

- The red refusal line sits above the foot band.
- The Take off step has no back step of its own; the phone's back closes Pay.
- Bookings has no phone-width rows on main, so the drawing's ⋮ menu entries ("Record a payment…",
  "Email Full invoice F/3…") go with lane D's item A1920.

Changed by the pre-merge review (2026-12-07); the tasks below keep their wording as planned:

- `booking_advances` also holds `submission_id` (unique) and `fingerprint`: Record a payment sends a
  `submissionId` made once per opening of the dialog, an exact retry answers the first payment, and
  the same key with other details is refused `submission.id_reused`.
- Email sends the payment's current document (the full invoice a receipt was made into).
- Keep the difference also follows a take-off refused `bill.overpaid` (money already received); the
  till sends `expectedKept`, and a change since the till showed it is refused `advance.keep_changed`, as is a Keep that would keep nothing.
  With a round saved but not sent, the confirmation drops "Anything ordered after this goes on a new
  bill.": the bill stays open and that round goes on it.
- The four booking verbs sit under `CoreServices.bookingAdvances`; `isWaitingBookingAdvance` and
  `DescribedAdvance.left` were removed, as nothing called or read them.
- `advanceTicket`'s date moved to `formatAbsoluteDate` on main first (A1907 PR 1, #5522); this
  branch adds only the ticket's kind there.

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

### Task 2: issue a booking payment (server, contract, bookings routes)

**Produces:** on `BookingAdvanceServices`, `issueBookingAdvance(tx, req: { bookingId; tableId: string
| null; amount: Decimal; receivedOn: string; bookingDate: string; partySize: number; invoice: { kind:
"ticket" } | { kind: "full"; recipient: InvoiceRecipientInput }; operatorId }) : Promise<{ saleId }>`,
`describeAdvances(tx, saleIds): Promise<{ saleId; invoiceNumber; issuedOn; total; kind: "ticket" |
"full" }[]>` (the current document, following `sale_reissues`) and `emailBookingAdvance(tx,
saleId, { requestKey; personId; recipient })`.

- The line: dine-in rate from `readVenueVatRates` on `receivedOn`, `rateLines` with
  `advanceRole: "payment_on_account"`, as `bill-advances.ts:141-170`; label
  `paymentOnAccountForBooking` («Pago a cuenta — reserva del {date}, {guests} comensales»; English
  "Payment on account — booking for {date}, {guests} guests"; ca, gl, eu written beside their
  siblings). Kind through `selectOrderInvoice` with an explicit choice (it reads no bill when given
  one, `packages/orders-sales/src/invoice-selection.ts`, READ), so the ticket limit applies. Heading
  and operation description from the table's zone (`VENUE_SERVICE.saleReceiptHeader`,
  `receipt-guests.ts:36-39`, READ), else the default department; `sale-operation-description.ts:9-51`
  (READ) gains that source. `operationDate: receivedOn`; tender `other`, `settledAt` the recording
  moment. `booking_advances` row in the same transaction.
- `recordBookingAdvance` in `bookings.ts` refuses a booking that is not `booked`
  (`booking.invalid_transition`, existing, `routes.ts:45`, READ) and a `receivedOn` after today
  (`management.request_invalid` on that field). Routes under `booking.manage` (`gated`,
  `routes.ts:118-128`, READ): `POST /management-api/bookings/:id/payments`, and
  `POST /management-api/bookings/:id/payments/:saleId/invoice-deliveries`, which calls
  `requestEmailDelivery` as the Orders route does (`orders-api.ts:296-317`) and refuses a sale that is
  not this booking's payment (`management.request_invalid` on `saleId`). `listBookings` adds each
  booking's `payments` from `describeAdvances`.
- [ ] **Failing tests** (`apps/server/src/booking-advance.test.ts`, `packages/bookings/src/bookings.test.ts`,
  `routes.test.ts`): E1 as a full invoice and as a ticket (figures, operation date, origin, tender);
  "a booking with no table uses the default department"; "a €3,000.01 ticket is refused
  `sale.total_exceeds_simplified_limit` and writes nothing" (the code `refuseOverSimplifiedLimit`
  throws, RUN `rg`); "while the box waits for its time it is refused and writes nothing"; "a seated
  booking is refused"; "the list shows F/3, 1000.00, full"; "Email reserves one delivery; another
  booking's sale is refused".
- [ ] Run (fail), implement (`packages/bookings/src/testing/fake-core.ts` gains the verbs), run with
  **seams**, **codes**, **fiscal**; commit.

### Task 3a: the till's company form becomes a shared piece (waits for Task 3b's drawing)

**Files:** `apps/till/src/widgets/invoice-details-fields.ts` → `packages/ui/src/components/wt-invoice-recipient-fields.ts`
(element `wt-invoice-recipient-fields`, class `WtInvoiceRecipientFields`) with its five test files
(`invoice-details-fields*.test.ts`, RUN `rg --files`); `packages/ui/package.json`; the till's
importers (`invoice-details-screen.ts`, `screens/invoice-details-view.ts`, `till-app.ts`,
`state/pay-invoice-printer.ts`, `state/invoice-printer-options.ts`, `widgets/device-sheet.ts`, RUN `rg`);
`docs/developers/shared-pieces.md`, `design-system.md`.

- A behaviour-preserving move. The 26 `t()` keys become a `labels` property and `currentLocale()` a
  `locale` property, both passed by the till from its own strings; nothing else changes. The moved
  tests keep every assertion and mount the element with the till's English labels.
  `@waitron/ui` gains `@waitron/country-packs` and `@waitron/country`.
- [ ] Move, run the moved tests and the till's `invoice-details-screen.test.ts` (unedited apart from
  the tag name), `scripts/workspace-cycles.test.ts`, `scripts/shared-ui-users.test.ts`,
  `scripts/product-file-size.test.ts`; the `ui` and `till` typechecks; commit.

### Task 3b: the Bookings screen (waits for its drawing)

**Files:** `packages/bookings/src/dashboard/booking-payment-dialog.ts` (new), `bookings-screen.ts`,
`client.ts`, `strings.ts`; tests beside each. Pieces: "Screens: current design and pieces used".

- **Record a payment** on a booked booking. Fields: **Amount** (required), **Received on** (required,
  today by default), **Ticket** / **Full invoice**, then for a full invoice `wt-invoice-recipient-fields`
  with no send choice; the address lookup when the person holds `venue.configure`. Button
  **Record payment**, quiet until the form is valid; `FormFeedback` for refusals.
  _2026-12-22 (A2011): the bar is now a "Full invoice instead" link, and the window asks print or email._
- The booking shows «Paid before the day: F/3 · 1000,00 € · 7 dic 2026» per payment, with **Email**,
  which opens `wt-invoice-email-dialog` and calls Task 2's email route.
- [ ] **Failing tests:** "the company fields appear and are required only for a full invoice"; "an
  amount `1000,00` in Spanish is sent as 1000.00"; "a refusal shows one bottom message and leaves the
  button enabled"; "the booking lists its payment"; "Email sends the address to the payment's route";
  the a11y test.
- [ ] Run (fail), implement, run with `scripts/native-form-fields.test.ts`,
  `scripts/shared-ui-users.test.ts` and the bookings dashboard tests; commit.

### Task 4a: take off, the server's money (watcher change 7)

**Produces:** the `BookingPayments` seat `waiting(tx, now): Promise<{ saleId; tableId: string | null;
contactName; partySize; bookingDate }[]>` (filled by the bookings module) and core's
`isWaitingBookingAdvance(tx, seat, advanceSaleId)` (in the seat's list; not in `bill_advances`, not
voided, something left); `takeOffBookingAdvance(tx, deps, cfg, { workingOrderId, advanceSaleId,
submissionId, keepDifference: boolean, operatorId })`; route `POST /api/working-orders/:id/booking-payments`.

- Refusals, in order: bill not open (`working_order.not_open`, existing); a payment pending
  (`refusePendingPartPayment`, `working-order-edit-state.ts:271`, RUN); not waiting
  (`advance.not_waiting`, new: "This booking's payment is no longer waiting."); correction open
  (`advance.correction_open`, existing); received money plus the payment above the meal
  (`bill.overpaid` when payments already cover part, else `advance.exceeds_bill`). Then the received
  `booking_advance` bill payment (`applied` = what is left of the advance) and its `bill_advances`
  row, then `issueWhenFullyPaid`.
- The cash count leaves the method out (`cash-up.ts:110-116`); `refundTender` returns `undefined` for
  it (§3, watcher change 3).
- [ ] **Failing tests** (`apps/server/src/booking-advance-take-off.test.ts`, whose owed case calls `readPaymentsByBill` as `bill-payments.test.ts` does;
  `packages/reporting/src/cash-up.test.ts`): E2 through the route, then the €400 card payment issues
  the rest (the one end path); "after Take off, `readPaymentsByBill` owes 400.00"; E3; E5; "a second
  Take off is refused `advance.not_waiting`"; "while the box waits for its time, Take off is refused
  and writes nothing"; "the day's cash count is the same before and after Take off"; "on a device that
  takes cash but no card, Refund a payment on it is refused `bill.refund_of_advance`, not
  `device.forbidden_action`, and writes nothing" (by a person holding the refund permission, since
  authorising runs before that refusal, `bill-refunds.ts:262-283`, READ); the profile-actions and
  profile-zones rows.
- [ ] Run (fail), implement, run with **seams**, **codes**, **fiscal**, `bill-payments-api.test.ts`,
  `advance-final.test.ts` (unedited); commit.

### Task 4b: take off, the side readers (watcher change 7)

**Produces:** `readWaitingBookingPayments(tx, seat, workingOrderId)` (Task 4a's filter over the seat's
list, this bill's tables first, payer = the invoice's customer or the booking's contact, each by its
current document); the bill balance gains `bookingPaymentsWaiting`.

- [ ] **Failing tests** (`apps/server/src/booking-advance-waiting.test.ts`): "a till advance made a
  full invoice is never listed; a booking ticket made a full invoice is listed once, by the full
  invoice's number, and the rest's invoice names it"; "a cancelled booking's payment is not listed";
  "yesterday's booking is listed after midnight"; "this table's payment is listed first and counted in
  the bill balance"; "Find a bill on F/3 before Take off: Correct invoice is refused
  `invoice_correction.money_short` and Give money back `tender.refund_unavailable`; nothing is written
  and F/3 is still waiting with 1000.00 left" (watcher change 5); "reopening its printed bill carries
  the payment".
- [ ] Run (fail), implement, run with **codes**, `reopen-with-advance.test.ts`,
  `find-bill-transactions.test.ts` (both unedited); commit.

### Task 5: take off, at the till (waits for its drawing)

**Files:** `apps/till/src/widgets/booking-payments-pay.ts` (new, +test), `bill-pay-dialog.ts` (a few
lines), `bill-payments-list.ts`, `state/bill-payment.ts`, `screens/bill-money-notice.ts`,
`i18n/strings.ts`, `codes.ts`. Pieces: "Screens: current design and pieces used".

- **Booking payments** at the top of Pay while any wait, one `wt-answer-row` each: «F/3 · Acme SL»,
  «Booking for 14 Dec 2026 · 40 guests», «1000,00 €». The row asks "Take off 1000,00 € paid by Acme
  SL? This cannot be undone." with **Stop** and **Take off**. The payments list names the method
  «Pago de la reserva» / "Booking payment" (`bill-payments-list.ts:144`), `advanceTicket`'s date moves to
  `formatAbsoluteDate`, and `refundOffered` offers no Refund on a booking payment.
- The table screen shows «Booking payment waiting: 1000,00 €» when the bill's tables hold a waiting
  payment (from the bill balance; `parties.ts` gains no more than 3 lines).
- `advance.exceeds_bill` gets till words (none today, RUN `rg exceeds_bill apps/till/src`): "The
  booking's payment ({advances}) is more than this bill ({mealTotal})." / «El pago de la reserva
  ({advances}) es mayor que esta cuenta ({mealTotal}).»
- [ ] **Failing tests:** the list, the confirmation, the refusal; "its inline card button sends
  400.00" (the one till test of what is owed); "a booking payment shows no Refund"; "the notice shows
  on the table with a waiting payment and not on another".
- [ ] Run (fail), implement, run with the till's `codes.test.ts`; commit.

### Task 6: Keep the difference (Q1 answered (a))

**Server part (may be built before the drawing).**

- `keepDifference: true` after `advance.exceeds_bill`: needs `sale.rectify`, asked in place as
  Correct invoice asks (`invoice-correction-authorization.ts:57`, RUN); refused
  `advance.party_bill_open` ("Another bill of this table is still open.") while the party has another
  open bill; the payment's `applied` = the meal less received money (refused when not above 0);
  `readBillAdvances` takes such a payment's credit as `applied`, split by `splitGross` at its rate.
  Issues as E4, at once, whenever it is pressed.
- **Decided (watcher change 4): pressed mid-meal, it still issues the €0.00 bill at once.** Keep is
  not held back until the meal ends; its confirmation says so (below), and a test shows where a
  later round goes.
- [ ] **Failing tests:** E4 (record, printed line −800.00, F/3 unchanged); "without sale.rectify
  nothing is written"; "with a second open bill it is refused"; "removing a dish after keeping is
  refused `bill.below_advances`"; "after Keep, a round sent to the table goes on a new bill".
- [ ] Run (fail), implement, run with **codes**, **fiscal**; commit.

**Screen part (waits for its drawing).** **Keep the difference** beside **Stop** on the refusal; the
confirmation reads "This bill will come to 0,00 € and close now; 200,00 € stays on F/3. Anything
ordered after this goes on a new bill." / «Esta cuenta quedará en 0,00 € y se cerrará ahora; 200,00 €
quedan en F/3. Lo que se pida después irá en una cuenta nueva.»

- [ ] **Failing tests:** "the refusal offers Keep the difference and Stop"; "the confirmation names
  0,00 €, the difference and that the bill closes now"; "without sale.rectify the sign-in opens in
  place". Run with the till's `codes.test.ts`; commit.

### Task 7: docs

- [ ] Guide, English and Spanish: `table-service.md` gains "Take off a booking's payment
  {#booking-payment}" beside `#pay-window` (`:1346`, RUN), saying a take-off is final; a recording
  paragraph under Bookings in `modules.md` (`:39`, RUN). Re-read `data-protection.md:121-125` (READ: "A
  booking in Waitron holds the guest's name, an optional telephone number and notes, and no email
  address") and `staff.md:161-162` against the change; the box-word guide tests. Backlog: A447
  (`docs/backlog/fiscal.md:49`) says piece 4 is built; piece 5 owns give-back. The PR names the
  shared piece Task 3a adds in its description, and writes a `Design rule change:` line only if the
  approved drawings set a new rule.
- [ ] `/finish-branch`.

## 5. Size

Estimates, product / tests: Task 1 35 / 110; Task 2 250 / 370; Task 3a ~60 changed (877 moved) /
test files moved; Task 3b 220 / 280; Task 4a 130 / 260; Task 4b 80 / 190; Task 5 170 / 230; Task 6
80 / 200; Task 7 ~90 lines of guide. About **1,025 product and 1,640 test lines** besides the move,
plus ~40 generated migration lines. **One pull request:** an invoiced payment with no way to take it
off would charge the company twice, and Take off alone is code nothing reaches (the watcher agreed).
Each task, 4a and 4b split for this, stays well under 100 implementer tool calls.

## 6. Questions — answered

The watcher answered all as recommended on 2026-12-06 04:51 ("Questions as you recommended, except
where a change says otherwise"); the changes alter only Q6's means and Q8's follow-up.

1. **When the meal is less than the booking's payment (D4).** (a) **Keep the difference** only; giving
   back comes with piece 5's no-money corrective, and until then a venue that agreed to give it back
   has no Waitron route; (b) both now; (c) neither. **Answered: (a).** D4's tip choice stays held
   (§3, watcher change 6).
2. **Who may keep the difference.** **Answered: (a)**, a `sale.rectify` holder, asked in place.
3. **Who may record a payment.** **Answered: (a)**, `booking.manage` (managers by default,
   `packages/bookings/src/permissions.ts:4`, READ).
4. *(Withdrawn: reopening now carries the payment.)*
5. **A kept payment's line** prints −800.00 like any deduction, with no "(1.000,00)" caption.
   **Answered: (a).**
6. **Delivery.** **Answered: (a)**, email, no PDF on the booking; sent from the payment's line through
   `wt-invoice-email-dialog` (watcher change 1).
7. **Which bookings Pay lists.** **Answered: (a)**, today's and yesterday's, `booked` or `seated`, this
   table's first.
8. **Dates.** The invoice is dated when recorded, with the day the money arrived as its operation date;
   the tender counts in the takings of the recording day. **Answered: build as written**; the adviser
   is asked to confirm the issue date and operation date (one line added 2026-12-07 to
   `~/waitron-campaign-shared/adviser-research-2026-12-05/invoice-changes-before-reread-2026-12-05.md`).
9. **A bill paid or closed without taking off a waiting payment** is invoiced in full and, once paid,
   closed deferred or closed at the day's end, has no way back: Reopen to split takes only a printed,
   unpaid bill (`split-after-print.ts:98`, `lockPlacedOrder` refusing any other, `working-order-counter.ts:376-377`,
   RUN `rg -A`). The payment then stays listed until piece 5 while the company has paid twice.
   **Answered: (a)**, the table notice and Pay's list (Task 5), not refusing to pay such a bill.

## 7. Screens to photograph before landing

Each beside its approved drawing, both themes, phone width and the till's 1024 px. Dashboard
**Bookings**: the booking with **Record a payment**, the dialog as Ticket and as Full invoice (with a
refusal shown), the booking listing F/3 with **Email**, and the email dialog. Till: the table screen's
notice; **Pay** with **Booking payments**, the confirmation, the bill after Take off (foot and payments
list), the `advance.exceeds_bill` refusal with **Keep the difference** and **Stop**, Keep's
confirmation, and the printed rest's ticket of E2 and E4. The till's full invoice screen after Task 3a,
unchanged from main.
