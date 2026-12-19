# ADVISER-ADVANCES piece 5: a booking payment kept or given back, its corrective filed by Waitron — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

**Status:** cleared by the watcher 2026-12-06 04:51 with four changes; revised by lane N on
2026-12-19 (the next section), which wins over everything below it. Fiscal, a migration and a contract between packages: the owner lands it, with the full review.
Nothing is built. **Built only after piece 4 lands** ([its plan](2026-12-05-adviser-advances-piece4.md),
not yet cleared): every task uses piece 4's `booking_advances`, `BookingAdvanceServices`, origin
`dashboard`, `advance.not_waiting` and Take off. Supersedes "Piece 5 (PR 5)" of
[the advances plan](2026-11-19-adviser-advances.md).

**Goal:** when a booking paid for before the day is marked a no-show or cancelled, Waitron files the
corrective that takes its payment to zero by itself; a manager can give a waiting payment back, whole
or in part; the accountant workbook shows what was kept, what was given back and the VAT the customer
could ask back.

**Architecture:** two server verbs file a corrective of a booking payment no bill has taken off,
moving no money (the money goes back, if at all, outside Waitron), and write a row in a new core
table `advance_outcomes` saying whether the money was kept or given back. The bookings module calls
them through piece 4's seat in one issuance transaction with the status change, so a refusal leaves
the booking as it was. The till calls the part verb for **Give back the difference** at Take off.

**Spec:** the owner's D4, D7, D8 and D10 (`~/waitron-campaign-l/archive/questions-to-2026-11-21.md:311`,
`:317-318`, `:329`, `:331`, READ; D10 is "Email it automatically", for the company's corrective); the
item's words, "Waitron issues the corrective for a no-show's kept deposit by itself, at every venue"
(`docs/compliance/2026-11-19-adviser-meeting.md:73`, READ, confirmed by the adviser at `:46-47`);
piece 4's §6 Q1 and Q9.

**Code read at:** main `21f2b2be2b`. **READ** = I opened that line; **RUN** = I ran a command (`rg`,
`wc`, `git log`) and read its output. No test was run for this plan.

---

## Revision, 19 December 2026 (lane N): three pull requests, and Task 6 through the refund window

Sources: the watcher's four changes of 2026-12-06 04:51 and its 2026-12-08 15:22 point 4 ("re-plan
against spec §2.5 … money goes back through the one refund window, and the word is
'Refund'/'Devolver'"), both in `~/waitron-campaign-l/archive/questions-to-2026-12-09.md` (READ);
[refund spec](../specs/2026-12-08-one-refund-window-design.md) §2.2, §2.5, §2.6 (READ); the owner's
"Advance first (Recommended)", 17 Dec 09:45 (`~/waitron-campaign-shared/desk/done/20261216-1855-f-advance-order.md`,
READ); code at main `5481d2821e`. Piece 4 landed as #5523.

### Reuse search

Ran: `rg keepDifference|exceeds_bill|party_bill_open` over `apps/server/src`, `apps/till/src`,
`packages`; `rg 'creditToZero|creditStandingAdvances|withIssuance|refund_of_advance'`; read
[lane F's OVERPAID 3 plan](2026-12-08-f-overpaid-advance-correction.md) and DESIGN.md's Current
drawings (Refunds; Booking payments).

| Found | Use |
| --- | --- |
| `creditToZero` (`apps/server/src/cancel-credit.ts:111`, READ): `creditWholeInvoice` without its `settleSale`, already taking `askedAt: DeviceOrigin \| null` | **Used as it is** in place of Task 2's new `fileStandingCredit`; only its `cfg` widens to `SaleOriginConfig` with Task 3's delivery change |
| `withIssuance` on `BookingAdvanceServices` (`packages/module/src/booking-seats.ts:39`, READ; piece 4) | **Used as it is**; Task 4's "the seat gains `withIssuance`" is already done |
| `creditStandingAdvances` (`apps/server/src/correction-payments.ts:250`, READ) | **Not used**: it credits the advances a bill's payments name; a waiting booking payment is on no bill |
| Lane F's advance refund (OVERPAID 3a/3b): the refund window's **Paid in advance** row, one **Refund** press over several payments, the advance's receipt corrected before the bill's (owner, 17 Dec) | **Extended** by PR 5c to booking payments, which its 3b keeps out ("Test booking payments stay excluded") |
| `bill.refund_of_advance` (`apps/server/src/bill-refunds.ts:328-330`, READ) | Lifted for `booking_advance` by PR 5c only, on lane F's path |
| Piece 4's **Keep the difference** (`apps/server/src/booking-advance-take-off.ts:129-160`, `apps/till/src/widgets/booking-payments-pay.ts:290-301`, READ) | **Used as it is** (the watcher found piece 4 consistent with the refund plan, 8 Dec 15:22 point 6) |

### The watcher's 6 December changes, now part of the plan

1. **Give back on the dashboard hands back the whole payment.** No amount field; no `submissionId`,
   `expectedLeft`, `advance.left_changed`; `advance_outcomes` loses `submission_id`, `fingerprint`
   and their rules. A payment is **waiting** here when it has no `bill_advances` row and something
   left (`advanceOwnGroups` gross above zero), whatever the booking's date or status: not piece 4's
   `waitingBookingAdvances`, which lists only bookings dated today or yesterday that are `booked` or
   `seated` (`packages/bookings/src/payments-seat.ts:24-25`, READ). A repeated press finds nothing
   left and is refused `advance.not_waiting`. Tests add K6 (a completed booking) and a booking dated
   next week. K2 stays only as the watcher worded it, "difference given back at the till, then
   no-show", and moves to PR 5c.
2. **Three pull requests** (the watcher's two, with Task 6 moved out because it now waits on lane F):
   - **5a** (adds the migration; the owner lands it): Task 1 (all three outcomes), Task 2, Task 3
     whole only, Task 4 without `recordVatGivenBack`, Task 5 without **Give back the VAT**, Task 8 for
     these. PR first line: "Resets test venues: what happened to a booking's payment (core's
     starting migration rebuilt)."
   - **5b** (no migration): VAT given back (Task 4's verb and route, Task 5's button) and Task 7's
     three workbook columns.
   - **5c**: Task 6 as re-planned below.
   Each lands on its own: 5a needs nothing from 5b, 5c or lane F; 5b reads only 5a's table.
3. **A booking whose payment a bill took off may go from `booked` straight to `completed`**
   (`packages/bookings/src/bookings.ts:348` allows only `seated`, READ), in 5a's Task 4, and Task 5
   shows **Complete** on such a booking (today only on a seated one,
   `packages/bookings/src/dashboard/bookings-screen.ts:617`, READ): one server case (K7's booking
   completed, nothing filed) and one screen case. No-show and Cancel stay for parties that did not come.
4. **Which layer tests what.** The server verbs (`booking-advance-outcome.test.ts`,
   `booking-advance-give-back.test.ts`) own the filings, figures, skips, the clock, permissions and
   all-or-nothing; the bookings package (`bookings.test.ts`, `routes.test.ts` on `fake-core.ts`) owns
   the order (status first), a required choice, routes and codes; the screen tests own the dialogs
   and words. Task 4's route retry test is dropped.

### Other corrections to 5a found on today's main

- **Delivery with no device.** `creditToZero` sends its corrective through `deliverPartialCorrective`
  (`apps/server/src/cancel-credit.ts:170-181`, READ), so Task 3's widening to `SaleOriginConfig`
  covers it too. With no person at a till asking, a ticket's corrective is emailed where the ticket
  was emailed (`apps/server/src/partial-corrective.ts:110-121`, READ). The plan accepts that, under
  the owner's 11 Dec rule that every receipt is printed or emailed; §1's and K1's "a ticket's
  corrective is not sent" now reads "is emailed where its ticket was emailed, and otherwise listed in
  Find a bill" (the rest of that rule's gap is A2011's).
- **Current design (5a).** The Bookings screen's payment rows and ⋮ are the booking-payment frames
  `B1`–`B4-menu` (owner, 7 Dec; DESIGN.md "Booking payments"). The No-show and Cancel confirmations,
  the Give back confirmation and a payment's state line ("Kept 40,00 € · SR/7") have no drawing:
  lane P draws them from those frames and the owner approves them before Task 5 is built (lane rule 5).
  **Pieces used:** `wt-dialog` for the confirmations, the ⋮ of `B4-menu` for Give back, the shared
  red refusal line above the buttons (`FormFeedback`), the bookings row's muted second line for the
  state. No new shared piece.
- **Sizes.** `bookings-screen.ts` is 958 lines against the 1,000-line cap and `bookings.ts` 397
  (RUN `wc -l`): Task 5's new screen code goes in `booking-payment-actions.ts`, not the screen.
- **Global Constraints' "No task moves money"** holds for 5a and 5b. 5c pays cash only through the
  refund path, after `refuseUntilRecordable`.

### Task 6 re-planned (PR 5c): Refund the difference through the one refund window

**Depends on:** lane F's OVERPAID 3a (server and till), 3b and 3c on main (3c closes a bill left
overpaid by an advance at the day close; before it, such a bill stays open overnight).

**What a person does** (K5): the party ate €800.00, all at 10%; its booking payment F/3 was
€1,000.00. On Pay, the booking payment's **Apply** is refused as today (`advance.exceeds_bill`),
now with three choices: **Keep the difference** (piece 4, unchanged), **Refund the difference**
(«Devolver la diferencia») and **Stop**. Refund the difference takes the whole €1,000.00 off the
bill, which is then overpaid by €200.00 and not issued, and opens the till's refund window on it at
frame 4, with the booking payment as its **Paid in advance** row, €200.00 and Reason **Overpaid**,
as lane F's 3a-ii draws it. When the refund completes, Waitron corrects F/3 by €200.00 first (R1 by
differences, −181.82 and −18.18; a ticket is restated at €800.00, 727.27 + 72.73), then issues the
bill at €0.00 with €800.00 taken off, in one transaction (owner, 17 Dec), and writes
`advance_outcomes` `given_back` €200.00 naming the corrective. As with Keep, the bill is issued
then, so later rounds go on a new bill; the confirmation says so. **Stop** in the window leaves the
bill overpaid by an advance: 5c lifts lane F 3b's "booking payments stay excluded" so Finish's
Refund works on it too, and more dishes simply use the payment up.

**Only before money is received.** `advance.exceeds_bill` is raised only while the bill has received
no money (`booking-advance-take-off.ts:129-132`, READ); once it has, the answer is `bill.overpaid`
and the till offers Keep alone, as today.

**Money and permission.** A booking payment's tender is `other` (`apps/server/src/booking-advance.ts:121`,
READ): it came in outside the till, and `refunds.method` allows only `cash` or `card`
(`packages/db/src/schema/refunds.ts:25`, READ). Recommended (Q1): **In cash** only. Cash handed back
for money that never came in as cash always needs **Give cash refunds**, a holder's PIN when the
person lacks it, as cash back for a card (spec §2.6), whatever day the payment was recorded.
`refundTender` names `booking_advance` (it answers `undefined` today, `bill-refunds.ts:183-189`,
READ). The takings report's cash given back for money not taken in cash is `r.method = 'cash' and
bp.method = 'card'` (`packages/reporting/src/cash-up.ts:124`, READ); 5c widens it to
`bp.method in ('card', 'booking_advance')`, with a case.

**Changes.** Server: Take off's `keepDifference` becomes `difference?: "keep" | "refund"`, the
fingerprint gaining a `:refund` form (`booking-advance-take-off.ts:74-77`); `refund` takes the whole
payment off despite `advance.exceeds_bill`, refused `advance.party_bill_open` when the party has
another open bill, as Keep is (`:53-72`, `:145`), since the €200.00 would then pay that bill;
`bill-refunds.ts` admits a `booking_advance` row on lane F's advance path and writes the `given_back`
row in the refund's filing transaction. Till: the refusal's third choice, then the refund window
opened on that payment. No new till route, so no new profile-actions or profile-zones rows.

**Current design:** piece 4's till frames `T1`–`T6-unsent` (owner, 7 Dec) for the refusal; the refund
spec's frame 4 (owner, 8 Dec) and lane F's two-payment refund drawing (3a-ii; whether the owner has
approved it yet, not checked). The refusal's third choice is a look change: lane P draws it from the
`T` refusal frame and the owner approves it before the till part is built. **Pieces used:** the red
line and `wt-form-actions` of piece 4's refusal; the refund window (`till-bill-refund.ts`,
`bill-refund-dialog.ts`, `refundResult` in `give-back-result.ts`); `wt-segmented-control` for
**Refund method** if Q1 adds a second method. No new shared piece.

**Tests.** Server (`booking-advance-take-off.test.ts`, lane F's `advance-corrections.test.ts`): K5 as
a full invoice and as a ticket; F/3's corrective filed before the bill's invoice; one `given_back`
row; Take off with Refund does not issue the bill; a repeated Refund press files one corrective;
another open bill on the party: `advance.party_bill_open`, nothing written; Stop, then €200.00 more
dishes: the bill issues at €1,000.00 and F/3 is untouched; a cash refund of a payment recorded the
same day still asks for Give cash refunds; while the box waits for its time, Take off with Refund
and the refund write nothing; K2: after Refund the difference, No-show files nothing for F/3; the
day close with a booking payment left overpaying (lane F's 3c case, with an `other` tender). Till:
the three choices; the window opens on the booking payment's row at €200.00.

**Size:** about 200 product and 320 test lines on top of lane F's path (words in two languages,
guide, `refundTender`, the 3b exclusion lifted). No migration with Q1 (b).

### Questions for the watcher (supersede §7's Q2)

1. **How a booking payment's money goes back at the till.** (a) **In cash** or **By transfer**
   (recorded only; no money moves in Waitron, as the dashboard's Give back says); (b) **In cash**
   only; (c) By transfer only. **Recommended: (b)**: the owner's model names card and cash only
   (spec §0), and (a) or (c) adds a migration (`refunds.method`) and a change to how the takings
   report reads refunds. Money owed back by transfer can still go back through the dashboard's whole
   Give back before the day, or by Keep then a transfer outside Waitron.
2. **Who builds 5c.** (a) Lane N, after lane F's 3a, 3b and 3c land; (b) lane F, by not excluding
   booking payments in 3b. **Recommended: (a)**: lane F's pull requests stay as cleared.
3. **Refund the difference with another open bill on the party** is refused `advance.party_bill_open`,
   as Keep is (the old Task 6 did the same). Confirm.

5a does not depend on any of these and can start on clearance, its look waiting for lane P and the
owner before Task 5.

## 1. What a person can do once it lands

- In **Bookings**, a manager marks a booking **No-show**. When it holds a booking payment still
  waiting, a confirmation names it ("The payment of 40,00 € (S/4) is kept, and S/4 is corrected to
  zero.") with **Mark no-show** and **Stop**. Waitron files the corrective at once: nothing is
  refunded, nothing prints.
- **Cancel** on such a booking asks **Keep the payment**, **Give it back** or **Stop** (D7). Keeping
  files the same corrective as a no-show; giving back files it too, recorded as given back, and the
  money goes back outside Waitron (by transfer).
- A payment a bill already took off belongs to that bill: No-show and Cancel leave it alone and ask
  nothing about it (Q8).
- Each waiting payment on any booking has **Give back**, with an amount (what is left, by default):
  a part or all of it, for a party that cancelled early, a smaller party, or a bill paid in full
  without taking the payment off (piece 4's Q9).
- A company's corrective is a full invoice's (R1) and is emailed where its payment's invoice went
  (D10). When there is no address or no mail, it is recorded as not sent, and staff email it from the
  till's **Find a bill** (Q6). A ticket's corrective (R5) is not sent; it is listed in Find a bill.
- On a booking whose payment was kept, **Give back the VAT (3,64 €)** records that the customer had
  the VAT back on request (D8); no invoice is filed for it.
- At the till, when a booking payment is more than the meal, **Take off**'s refusal offers **Give
  back the difference** beside piece 4's **Keep the difference** (D4, moved here by piece 4).
- **Download for accountant (XLSX)** on Sales & takings shows, on each booking payment's corrective,
  **Kept as compensation**, **Given back** and **VAT the customer could ask back** (D8; the last
  reads 0.00 once given back).

## 2. What changes

**AEAT.** No builder changes. Every corrective goes through `recordCorrection`
(`packages/core/src/record-correction.ts:195`, READ), which settles nothing (`:150-154`) and names the
invoice's latest version as the one it rectifies (`:152-153`, READ). Taking a payment to zero is a
whole credit of what stands, as `creditWholeInvoice` files it (`apps/server/src/cancel-credit.ts:87-156`,
READ): by differences, R5 for a ticket, R1 for a full invoice with reason `article_80`
(`packages/fiscal-verifactu/src/correction-record-type.ts:14-27`, READ). R1 for a sale undone is the
venue's best guess put to the adviser (`2026-11-19-adviser-meeting.md:355`, `:365`, READ) and is what
**Nothing was served** files today (`:367`, READ). A part given back is `previewCorrectionAmounts`
then `recordCorrection` with its split, as `fileCorrectionIn` does (`invoice-corrections.ts:513-545`,
READ); since #5261 (RUN `git log`) a part given back on a ticket files a restatement ("S"), and a
whole credit never does (`record-correction.ts:156-162`, READ). A1885's probe reports a «Pago a
cuenta» ticket restated and a full-invoice deposit corrected R1 this way (A1885 plan §3.4; its run,
not re-run here). The corrective's origin is `dashboard` (piece 4), not in the fingerprint
(`packages/fiscal-verifactu/src/write-path.e2e.test.ts:502`, RUN `rg`).

**Migration: yes; test venues are reset.** PR's first line: "Resets test venues: what happened to a
booking's payment (core's starting migration rebuilt)." Rebuild with `pnpm --filter @waitron/server
migration-baseline rebuild --set core` (`packages/db/package.json:31`, READ), never by hand.

| Table (core) | Columns | Rules |
| --- | --- | --- |
| `advance_outcomes` (new), `appendOnly()`, `ledger` | `id`, `advance_sale_id` FK `sales`, `corrective_sale_id` FK `sales` nullable, `outcome` `kept` \| `given_back` \| `vat_given_back`, `amount` cents, `submission_id` nullable, `fingerprint` nullable, `recorded_by` FK `persons`, `created_at` | `corrective_sale_id` null exactly for `vat_given_back`; `amount` > 0; unique `corrective_sale_id`; one `vat_given_back` per advance (partial unique index); `submission_id` and `fingerprint` both set or both null, set only on `given_back`; unique (`advance_sale_id`, `submission_id`) |

Core, not the bookings module: the accountant workbook (`apps/server/src/accountant-export.ts`) and
the till's Take off write or read it. **Per file** (`packages/module/src/module.ts` is at 1,749 of its
recorded 1,750, RUN `wc -l`, `scripts/product-file-size-limits.json:48`; piece 4 opens
`packages/module/src/booking-seats.ts` for these seats):

| File | Change |
| --- | --- |
| `packages/db/src/schema/advance-outcomes.ts` (new), schema index, classification, `scripts/write-path-tables.json` | the table |
| `apps/server/src/cancel-credit.ts` | `fileStandingCredit`: `creditWholeInvoice`'s filing, taking `SaleOriginConfig` (`trading-context.ts:34`, READ), without its `settleSale` (`:145`; it refuses `sale.already_settled` on an advance, `packages/core/src/settle-sale.ts:77`, READ) and without its delivery; `creditWholeInvoice` calls it, then both, as today |
| `apps/server/src/corrective-delivery.ts` | `readShownCorrectiveDelivery`, `sendFiledCorrective` and the default way take `SaleOriginConfig`; with no device the way is email or none |
| `apps/server/src/booking-advance-outcome.ts` (new) | `creditBookingAdvances`, `giveBackBookingAdvance`, `recordVatGivenBack` |
| `packages/module/src/booking-seats.ts` | the three verbs and `withIssuance` on `BookingAdvanceServices`; `describeAdvances` gains `waiting` and `outcomes` |
| `packages/bookings/src/bookings.ts`, `routes.ts`, `dashboard/*` | no-show, cancel, give back, VAT given back |
| `apps/server/src/booking-advance.ts` (piece 4), `apps/till/src/widgets/booking-payments-pay.ts` (piece 4) | Give back the difference |
| `apps/server/src/accountant-export.ts`, `i18n/accountant-export.ts` | three columns |

## 3. Choices

- **Only payments still waiting are corrected here.** A payment with a `bill_advances` row is the
  bill's, whether or not its bill's invoice exists. No-show and Cancel skip it (Q8); **Give back**
  naming it is refused `advance.not_waiting` (piece 4's code). That check alone covers a payment an
  invoice took off: `refuseTakenOffAdvance` (`apps/server/src/advance-taken-off.ts:207-210`, READ)
  refuses only once a sale line deducts the advance (`advancesTakenOff`, `:54-84`, READ), and
  deduction lines are made from a bill's advances (`advance-deduction.ts:79-90`, `:150`, READ; that
  every caller reads them from `bill_advances` is read, not run), so it is not called. Without the
  skip, a party seated at the till (which leaves the booking `booked`, piece 4 §3) whose payment was
  taken off would make No-show and Cancel refuse for good.
- **All or nothing.** The status change and every corrective are one transaction, status first, so
  two managers marking the same booking get one corrective and one `booking.invalid_transition`
  (`bookings.ts:196-215`, READ). A refusal on any payment writes nothing and the booking keeps its
  status. Today `gated` runs on `withTransaction` (`packages/bookings/src/routes.ts:118-128`, READ),
  under which a refused filing records no incident; `withIssuanceTransaction`
  (`packages/core/src/incidents.ts:30-44`, READ) does. Bookings does not depend on `@waitron/core`
  (`packages/bookings/package.json`, RUN `rg`), so the seat offers `withIssuance(fn)` and the filing
  routes run through it.
- **A retried Give back files once.** The request carries `submissionId` and `expectedLeft` (what the
  form showed as left), as Correct invoice's routes carry a submission id and the split shown
  (`invoice-correction-api.ts:80-84`, `:168`, READ). A repeat with the same id and the same request
  answers the first corrective; with another request, `submission.id_reused` (existing,
  `packages/db/src/errors.ts:18`, RUN `rg`; as `invoice-corrections.ts:342-344`, READ). A different
  id after something else changed what is left is refused `advance.left_changed` (new). The form
  shows no VAT split, so `expectedLeft` stands in for `expectedSplit`. No-show and Cancel need none: a
  repeat meets `booking.invalid_transition`; VAT given back meets its unique index.
- **No-show keeps without asking** (D8: "we should issue a corrective to reduce the whole deposit
  to zero"); a venue that wants to give it back uses **Give back** first (Q1). A no-show or cancel
  with no waiting payment is as today: no sale permission, no clock check.
- **Permissions.** The routes stay under `booking.manage`; the corrective checks `sale.rectify` on
  the same management session (`record-correction.ts:274-278`, READ). Managers hold both by default
  (`packages/bookings/src/permissions.ts:4`, `packages/identity/src/permissions.ts:14`, READ).
- **The box waiting for its time.** Each verb calls `requireEconomicWrite`
  (`apps/server/src/trading-admission.ts:26`, READ) and the seat's `refuseUntilRecordable`, which
  refuses `clock.unconfirmed` while the start's check holds (`apps/server/src/start-clock-gate.ts:41`,
  READ), as a dashboard route already does (`payments-refunds-routes.ts:115`, READ). The dashboard
  already has words for it (`apps/dashboard/src/i18n/codes.ts:2707`, READ).
- **Delivery from the dashboard.** `creditWholeInvoice`, `readShownCorrectiveDelivery` and
  `sendFiledCorrective` take `DeviceRequestConfig` (`cancel-credit.ts:93`, `corrective-delivery.ts:335`,
  `:489`, READ), whose origin is a device (`trading-context.ts:30-32`, `packages/shared/src/origin.ts:38`,
  READ), and the default way asks `deviceMayPrintReceipts(tx, cfg.origin.deviceId)`
  (`corrective-delivery.ts:212`, READ). Task 3 widens these three to `SaleOriginConfig`: with no
  device, the default way is the invoice's email when this box can email now
  (`corrective-delivery.ts:209-210`, READ) and otherwise none, and no printer or profile is read. No
  way: recorded not sent (`:478-484`, READ). The Orders screen's Email cannot send it: it looks the
  sale up by bill (`orders-api.ts:184-198`, `:311`, READ), and a booking payment's corrective has no
  bill. The till's Find a bill can: `GET /api/transactions` (`find-bill-api.ts:68`, RUN `rg`) has no
  origin filter and lists a corrective (`find-bill-transactions.ts:116-118`, READ) on no bill in every
  zone (`:58-61`, READ), and `POST /api/transactions/:saleId/deliveries` emails a corrective with no
  bill (`transaction-receipt-api.ts:307-330`, `orderlessSale` `:81-103`, `emailsFromFindABill`
  `:59-69`, READ); all read, not run, so Task 3 tests it (Q6). A ticket's corrective is not sent (D10
  covers the company's only); the dashboard has no printer.
- **VAT given back has no method.** Waitron records only that and how much; cash taken from a drawer
  is a Cash out there, as any cash removed is (`apps/server/src/drawer-api.ts:93`, READ). The
  adviser's question on keeping the €3.64 stays open (the old plan's adviser Q9, `2026-11-19-adviser-advances.md:549-552`, READ).
- **Money given back is read only by the workbook.** The takings report keeps the payment's `other`
  tender on the day it was recorded (`packages/reporting/src/cash-up.ts:102-112`, READ) and nothing
  takes it out when it goes back by transfer; Task 7 adds **Given back** to the workbook, and the
  takings report stays as it is (Q7).
- **A1885 is independent.** A1885 covers money given back beyond a table's ticket that took a
  payment off; piece 5 never touches a payment a bill took off. A booking payment taken off and then
  disputed stays out of both (Q4). A1883 changes printing only; piece 5 prints nothing.

---

## Global Constraints

- `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts` and
  `inmutabilidad.test.ts` pass **unedited** in every task; a failure there stops the task for the owner.
- Starting migrations are rebuilt, never hand-edited; on a rebase conflict take main's and rebuild.
- Refusals say what failed and stop, never what to do; an unknown cause reads "Request unsuccessful,
  please try again." The screen keeps the choices left as controls.
- Money is cents in columns, `Decimal` above. No task moves money: no tender refund, card refund or
  drawer entry is written by any verb here.
- Every route that files runs in `withIssuanceTransaction` (through the seat's `withIssuance` in the
  bookings module).
- New error codes get words in every app that can show them, with `scripts/alert-codes.test.ts` and
  `scripts/errors-reachable.test.ts`.
- Focused runs only: `pnpm --filter <pkg> exec vitest run <file>`; read the `Tests` count. Each task
  ends with `pnpm format:check` on changed files and the package typecheck. An implementer past
  ~150 tool calls commits and hands over.

## Worked examples (every test uses these)

- **K1 no-show, ticket.** Ana López, 2 guests, 14/12/2026; payment ticket S/4 €40.00 (36.36 + 3.64).
  No-show: SR/7, R5 by differences, −40.00 (−36.36, −3.64) naming S/4; outcome `kept` 40.00.
  Workbook SR/7: kept 40.00, VAT 3.64; after Give back the VAT, 0.00.
- **K2 part first.** K1 after **Give back** 10.00: SR/7, R5 "S", 30.00 (27.27 + 2.73) naming S/4;
  outcome `given_back` 10.00. Then no-show: SR/8, R5 by differences, −30.00 (−27.27, −2.73) naming
  SR/7, the latest version (as `2026-11-19-adviser-meeting.md:347-349`, READ); `kept` 30.00; VAT 2.73.
- **K3 full invoice, cancelled and kept.** Acme SL's F/3 €1,000.00 (909.09 + 90.91), emailed to
  pagos@acme.example. Cancel, Keep: R1 by differences −1,000.00 (−909.09, −90.91) naming Acme SL,
  emailed there; `kept` 1,000.00; VAT 90.91.
- **K4 two payments.** K1's booking also holds S/5 €60.00 (54.55 + 5.45): no-show files two
  correctives and two `kept` rows.
- **K5 the difference.** Piece 4's E4: meal 800.00, F/3 1,000.00. **Give back the difference**: R1
  by differences −200.00 (−181.82, −18.18), `given_back` 200.00; Take off applies 800.00; the rest's
  invoice is 0.00. As a ticket: the ticket restated at 800.00 (727.27 + 72.73).
- **K6 paid without taking off** (piece 4 Q9). E2's bill paid 1,400.00 by card; booking completed;
  **Give back** 1,000.00 on F/3: R1 −1,000.00; `given_back` 1,000.00; Pay no longer lists it.
- **K7 taken off at the till.** Piece 4's E2, the party seated at the till (booking still `booked`),
  F/3 taken off. No-show and Cancel: status changes, nothing filed, no outcome row, no choice asked.

## Review Focus

1. **All or nothing** (K4 with the second refused): no corrective, no outcome, status unchanged; a
   refused filing records its incident.
2. **No money moves**: the day's cash count and the deposit's tender read the same before and after.
3. **A payment on a bill is never corrected here**, before or after the bill's invoice, and never
   blocks No-show or Cancel (K7).
4. **After a part given back**, Take off and the rest's record use what is left: `left` is the
   advance plus its correctives (`apps/server/src/bill-advances.ts:261`, `:403`, READ) (K2, K5).
5. ~~**A retried Give back** files one corrective.~~ Withdrawn 19 Dec: a whole Give back pressed again is refused `advance.not_waiting`.
6. **From the dashboard** no device is read, and a company corrective not emailed can be emailed from
   Find a bill.
7. **While the box waits for its time**, every verb writes nothing.

---

## Tasks

Guard suites as piece 4's: **schema** = `pnpm exec vitest run scripts/schema-constraints.test.ts
scripts/append-only-triggers.test.ts scripts/append-only-migration-sets.test.ts
scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
scripts/starting-migrations.test.ts scripts/write-path-tables.test.ts`; **fiscal** = `pnpm --filter
@waitron/fiscal-verifactu exec vitest run src/inmutabilidad.test.ts src/write-path.e2e.test.ts`;
**seams** = `pnpm exec vitest run scripts/module-seams.test.ts scripts/module-graph-honesty.test.ts
scripts/workspace-cycles.test.ts`; **codes** = `pnpm exec vitest run scripts/alert-codes.test.ts
scripts/errors-reachable.test.ts`. From the worktree root.

### Task 1: the outcome table

**Files:** `packages/db/src/schema/advance-outcomes.ts` (new, +test), schema index, classification,
`scripts/write-path-tables.json`, core's starting migration (rebuilt).

- [ ] **Failing tests:** "a kept row names its corrective"; "a vat_given_back row with a corrective,
  and a kept row without one, are refused"; "a second outcome for one corrective, a second
  vat_given_back for one advance and an amount of 0 are refused"; "a given_back row with a submission
  id and no fingerprint, and a kept row with a submission id, are refused"; "a second row with the
  same advance and submission id is refused"; "an update and a delete are refused".
- [ ] Run (fail), implement, rebuild `--set core`, run the new tests, **schema**, **fiscal**; commit.

### Task 2: credit waiting booking payments whole (server)

**Produces:** `fileStandingCredit(tx, deps, cfg: SaleOriginConfig, invoice, authz, credit):
Promise<{ correctiveSaleId; fullInvoice: boolean }>` in `cancel-credit.ts` (`creditWholeInvoice`
now calls it, keeping its order: way read, filed, settled, sent); `creditBookingAdvances(tx, deps,
cfg: SaleOriginConfig, { saleIds, outcome: "kept" | "given_back", authz, personId }): Promise<{
saleId; correctiveSaleId }[]>` in `booking-advance-outcome.ts`. Full-invoice delivery comes in Task 3.

- Order: `requireEconomicWrite`; `refuseUntilRecordable`; per sale, skip it when it has a
  `bill_advances` row or nothing left; `refuseWhileCorrectionOpen` (`invoice-correction-legs.ts:293`,
  READ) on the advance and on `correctionTargetFor` of it (`packages/core/src/correction-target.ts:14`,
  READ), since a booking ticket made a full invoice is corrected on the full invoice;
  `fileStandingCredit` with `reason: "article_80"`; one `advance_outcomes` row per corrective.
- [ ] **Failing tests** (`apps/server/src/booking-advance-outcome.test.ts`, every call with origin
  `dashboard` and no device): K1 (figures, R5 by differences, no refund or drawer row, no print job);
  K3's filing (R1, `article_80`, naming Acme SL); K4; "K4 with S/5's correction open writes nothing
  for S/4"; "a correction open on the full invoice made from a booking ticket is caught"; "a booking
  ticket made a full invoice is corrected on the full invoice, R1"; K7 (skipped before and after its
  bill's invoice, nothing written); "a payment with nothing left is skipped"; "while the box waits for
  its time: `clock.unconfirmed`, nothing written"; "without sale.rectify:
  `authorization.not_permitted`, nothing written"; "after K1, piece 4's waiting list shows none".
- [ ] Run (fail), implement, run with `cancel-credit.test.ts` and `split-after-print*.test.ts`
  (unedited), `scripts/corrective-sums.test.ts`, **codes**, **fiscal**; commit.

### Task 3: give back a part, and send the corrective from the dashboard (server)

> **Revised 19 Dec:** whole Give back only; every amount, `submissionId`, `expectedLeft`, `advance.left_changed` and retry case below is withdrawn (top of this plan).

**Produces:** `giveBackBookingAdvance(tx, deps, cfg: SaleOriginConfig, { saleId, amount: Decimal,
submissionId, expectedLeft: Decimal, authz, personId }): Promise<{ correctiveSaleId; replayed:
boolean }>`; `readShownCorrectiveDelivery`, `sendFiledCorrective` and `defaultCorrectiveWay` take
`SaleOriginConfig`; Task 2's verb and this one send a full invoice's corrective.

- Order: `requireEconomicWrite`; `refuseUntilRecordable`; an `advance_outcomes` row with this
  advance and `submissionId` answers its corrective (`replayed: true`), or `submission.id_reused`
  when its fingerprint (amount, expected left) differs; `advance.not_waiting` when the sale is not
  a waiting payment (a `bill_advances` row, or not this booking's at the route); `advance.left_changed`
  ("This payment changed since it was shown.") when what is left is not `expectedLeft`;
  `refuseWhileCorrectionOpen` as Task 2; `amount` equal to what is left: `fileStandingCredit`; less:
  `previewCorrectionAmounts` then `recordCorrection` as `fileCorrectionIn` does; above:
  `sale.correction_exceeds_total` from `recordCorrection` (`record-correction.ts:302-306`, READ).
  Then the delivery (§3) and the `given_back` row with `submissionId` and its fingerprint.
- Delivery with no device: `defaultCorrectiveWay` answers email (as `:209-210`) or null, never
  calling `deviceMayPrintReceipts` or a printer lookup; `sendFiledCorrective`'s print branch is not
  reached without a device.
- [ ] **Failing tests** (`apps/server/src/booking-advance-give-back.test.ts`): K2 (restatement, then
  Task 2's no-show by differences naming SR/7, the latest version); K6; K3 "email reserved to
  pagos@acme.example"; "a dashboard call whose payment was not emailed: recorded not sent, no print
  job, no device read"; "that corrective is listed by `GET /api/transactions` and emailed through
  `POST /api/transactions/:saleId/deliveries` from a till"; "a ticket's corrective has no delivery
  row"; "a retry with the same submission id files nothing more and answers the first corrective";
  "the same id with another amount: `submission.id_reused`"; "another id after K2 with expected left
  40.00: `advance.left_changed`, nothing written"; "above what is left: refused, nothing written";
  "on a bill: `advance.not_waiting`"; "after K2, piece 4's waiting list shows 30.00 left; after K6,
  none"; `corrective-delivery.test.ts` and `cancel-credit.test.ts` unedited.
- [ ] Run (fail), implement, run with `transaction-receipt-api*.test.ts`, **codes**, **fiscal**; commit.

### Task 4: VAT given back, and the bookings routes

> **Revised 19 Dec:** whole Give back only; every amount, `submissionId`, `expectedLeft`, `advance.left_changed` and retry case below is withdrawn (top of this plan).

- `recordVatGivenBack(tx, deps, { saleIds, authz, personId })`: one `vat_given_back` row per kept
  payment, amount its corrective's VAT; `sale.rectify` through `authorizeManager`
  (`packages/identity/src/manager-login.ts:193`, RUN); refused `advance.nothing_kept` ("This
  booking's payment was not kept.") and `advance.vat_already_given_back` ("This VAT was already
  given back.").
- The seat gains `withIssuance(fn)`, which core runs as `withIssuanceTransaction(db, fn, log)`; the
  bookings routes below use a `gatedIssuance` that authorizes as `gated` does, inside it.
- Bookings (`bookings.ts` at 266 lines, RUN `wc`): `markNoShow` then
  `core.creditBookingAdvances(kept)` over the booking's payments (the verb skips any a bill took
  off); `cancel` takes `{ deposit: "keep" | "give_back" }`, required only when `describeAdvances`
  shows a payment `waiting` (`management.request_invalid`, field `deposit`); `POST
  /management-api/bookings/:id/payments/:saleId/give-back` `{ amount, submissionId, expectedLeft }`
  (a sale not this booking's: `advance.not_waiting`); `POST /management-api/bookings/:id/vat-given-back`.
  `STATUS` (`routes.ts:36-54`, READ) gains the new codes at 409.
- [ ] **Failing tests** (`packages/bookings/src/bookings.test.ts`, `routes.test.ts` with
  `testing/fake-core.ts`; `apps/server/src/booking-advance-outcome.test.ts`): "no-show with a waiting
  payment calls the seat with kept after the status change"; "the seat's refusal leaves it booked";
  "no-show with none never calls the seat"; "cancel with a waiting payment and no choice is refused";
  K7 through the routes (no-show and cancel without a choice succeed, nothing filed); "a no-show whose
  filing throws `IssuanceRefusal` leaves it booked and records one incident" (as
  `seat-paid-counter-order.test.ts:483`, RUN `rg`); "a retried Give back through the route files one
  corrective"; "give back names this booking's sale only"; K1's VAT row 3.64; "a second one
  refused"; "a booking given back, not kept, refused".
- [ ] Run (fail), implement, run with **seams**, **codes**, **fiscal**; commit.

### Task 5: the Bookings screen

> **Revised 19 Dec:** whole Give back only; every amount, `submissionId`, `expectedLeft`, `advance.left_changed` and retry case below is withdrawn (top of this plan).

**Files:** `packages/bookings/src/dashboard/bookings-screen.ts` (528 lines, RUN `wc`), a new
`booking-payment-actions.ts` beside it, `client.ts`, `strings.ts`; tests beside each.

- No-show and Cancel (`bookings-screen.ts:384-412`, READ, no confirmation today) open `wt-dialog`
  only when a payment waits (§1's words). **Give back** opens `wt-modal`: **Amount** (required, what
  is left by default), "Waitron files a corrective for this amount. The money goes back outside
  Waitron.", **Give back** / **Stop**; it sends a submission id made when the modal opens, kept across
  retries, and the left it showed. Each payment shows "Kept 40,00 € · SR/7", "Given back" or "On a
  bill". `FormFeedback` for refusals; words for `advance.not_waiting`, `advance.left_changed`,
  `sale.correction_exceeds_total`, `invoice_correction.already_open`, `sale.correction_not_admitted`
  and Task 4's codes in `BOOKINGS_CODE_MESSAGES` (`strings.ts:93`, READ), each saying what failed only.
- [ ] **Failing tests:** "no-show with no waiting payment asks nothing"; "cancel offers Keep, Give it
  back and Stop"; "an amount `10,00` in Spanish is sent as 10.00"; "a second press after a failed
  send reuses the submission id"; "a refusal shows one bottom message and the booking keeps its
  controls"; "a kept booking offers Give back the VAT"; the a11y test.
- [ ] Run (fail), implement, run with `scripts/native-form-fields.test.ts`,
  `scripts/shared-ui-users.test.ts`, the bookings dashboard tests; commit.

### Task 6: Give back the difference at the till

> **Superseded** by the 19 December revision's PR 5c (top of this plan). Kept for its history.

- Piece 4's `takeOffBookingAdvance` `keepDifference: boolean` becomes `difference?: "keep" |
  "give_back"`. `give_back`: `sale.rectify` asked in place as Keep is; `advance.party_bill_open` as
  Keep; then `giveBackBookingAdvance` with amount `left − meal` (offered only after
  `advance.exceeds_bill`, which piece 4 raises only when no money is received yet, its Task 4) and
  Take off's own `submissionId`, then an ordinary Take off. The refusal shows **Keep the
  difference**, **Give back the difference** and **Stop**; confirmation "Give back 200,00 € of F/3 to
  Acme SL? Waitron files a corrective for it; the money goes back outside Waitron."
- [ ] **Failing tests** (piece 4's `booking-advance-take-off.test.ts`, the till widget's): K5 as F1
  and as a ticket; "a repeated press files one corrective"; "without sale.rectify nothing is
  written"; "after it, Pay lists nothing". No new till route (Take off's is piece 4's), so no new
  profile-actions or profile-zones rows.
- [ ] Run (fail), implement, run with **codes**, **fiscal**, the till's `codes.test.ts`; commit.

### Task 7: the accountant workbook

- `AccountantInvoice` (`accountant-export.ts:62-92`, READ) gains `outcome?: { kept: Decimal | null;
  givenBack: Decimal | null; vatOpen: Decimal | null }`, filled from `advance_outcomes` by
  `readAccountantInvoices` (`:515`) on a booking payment's corrective; three columns after **Payment
  on account** (`i18n/accountant-export.ts:74`, `:193`, READ): **Kept as compensation**, **Given
  back**, **VAT the customer could ask back**, on the corrective's first line only; empty trailing
  cells are left off as today (`accountant-export.ts:379-381`, READ).
- [ ] **Failing tests:** K1 kept 40.00 / VAT 3.64, then 0.00; K2's SR/7 given back 10.00 and SR/8
  kept 30.00 / 2.73; K6's corrective given back 1,000.00; the Spanish words.
  `accountant-export.test.ts` and `report-api.accountant-export.test.ts` unedited.
- [ ] Run (fail), implement, run; commit.

### Task 8: docs

- [ ] Guide, English and Spanish: under Bookings in `apps/server/src/guide/*/modules.md` (`:39`,
  RUN) and piece 4's recording paragraph: no-show, cancel, Give back, the VAT, a payment on a bill
  left alone; beside piece 4's `#booking-payment` in `table-service.md`: Give back the difference; in
  Find a bill's section, emailing a booking payment's corrective; the workbook's three columns.
  Backlog A447 (`docs/backlog/fiscal.md:49`, RUN `rg`): delete what piece 5 builds.
- [ ] `/finish-branch`.

## 5. Should this exist?

1. **Need.** The ask: "Waitron issues the corrective for a no-show's kept deposit by itself, at every
   venue" (the adviser sheet, quoted above). Once landed, a manager's No-show or Cancel files it with
   nothing else to do, at every venue (no setting). Still unavailable: giving back a booking payment
   a bill already took off (Q4). The simplest thing that meets the ask is Tasks 1, 2, 4 and 5's two
   dialogs, with Task 3's delivery: whole credits at No-show or Cancel. The extras, each owner-asked:
   **Give back** (D7's "Give it back", and piece 4's Q9 hole), the till's difference (D4), the
   workbook (D8), the VAT record (D8, rarely used by the owner's own account: "quite possibly we won't
   even know who the customer is"). One extra table every later reader of corrections may have to
   consider.
2. **True size.** §6. Generated: core's starting migration, about 35 lines (one table, its triggers).
3. **Who approved.** D4, D7, D8 and D10 are the owner's, read at the archive lines above. This plan's
   design has had one fresh-context read; piece 4's, on which it rests, is not yet cleared by the
   watcher.
4. **Scratch files:** none were made.
5. **Shared pieces:** `wt-dialog`, `wt-modal` and `FormFeedback` (`docs/developers/shared-pieces.md:64-65`,
   READ); nothing hand-made; no new shared piece.

## 6. Size

Product / tests: Task 1 50 / 140; Task 2 140 / 300; Task 3 150 / 320; Task 4 140 / 320; Task 5 230 /
300; Task 6 80 / 220; Task 7 75 / 190; Task 8 ~90 lines of guide. About **865 product and 1,790 test
lines**, plus ~35 generated. One pull request; each task well under 100 tool calls (Tasks 2 and 3,
the largest, each touch three product files).

## 7. Questions for the watcher

1. **No-show.** (a) keeps without asking (D8), Give back first if the venue wants; (b) asks Keep or
   Give it back as Cancel does. **Recommended: (a).**
2. **The difference at the till.** (a) Task 6; (b) the dashboard's Give back only, then Take off,
   saving ~80 product lines but leaving the till's refusal without that choice. If piece 4's Q1 is
   answered (b), Task 6 moves to piece 4. **Recommended: (a).**
3. **VAT given back.** (a) record it (in Tasks 4–5, ~70 product lines), so the workbook stops
   showing VAT already handed back; (b) leave it out. **Recommended: (a).**
4. **A booking payment taken off a bill, then disputed.** (a) out of piece 5 (`advance.not_waiting`);
   Correct invoice cannot give back a transfer either (`tender-refund-balance.ts:199`, READ); (b) let
   Give back pass once A1885's lifted check passes. **Recommended: (a)**, rare; the watcher may file it.
5. **A booking left "booked" after its day.** (a) nothing automatic: a manager marks it; (b) the
   close of day marks it a no-show and keeps the payment. **Recommended: (a)**: only a person knows
   whether the party moved the date.
6. **A company corrective that was not emailed.** (a) staff email it from the till's Find a bill
   (no new code; Task 3 tests it); (b) also an **Email** on the booking's payment in the dashboard, a
   new management route by sale id (~50 product lines, ~100 test lines), which piece 4's Q6 left out.
   **Recommended: (a)**: a payment recorded with an address is emailed by itself, so this is rare.
7. **Money given back in the takings report.** The payment's `other` tender counts on the day it was
   recorded and stays counted after it goes back by transfer. (a) the workbook's **Given back**
   column only (Task 7); (b) also take it off the takings report on the day it is given back (~60
   product lines in `packages/reporting`, and every takings reader to trace). **Recommended: (a)**:
   the takings report counts money taken in, and the accountant reads the workbook.
8. **A booking whose payment a bill took off, marked no-show or cancelled** (K7). (a) the status
   changes and nothing is filed: the payment is the bill's; (b) refuse No-show and Cancel while the
   booking holds such a payment, which leaves a party seated at the till with no way to close its
   booking. **Recommended: (a).**

## 8. In the old plan, no longer true

- "Adds: nothing to the database (piece 4 added `advance_outcomes`)": piece 4 moved it here.
- `record-daily-close.ts:118`: no such file in the tree, and `git log` on that path prints nothing.
- "A seated booking's advance is on the bill": piece 4 cut attaching at seating.
- "the booking lists the corrective with **Print** and **Email**": piece 4 cut both (its Q6).
- "a ticket's corrective is not sent" stands; this plan's first draft emailed it, which D10 does not
  cover.
- `write-path.e2e.test.ts:510`: the huella case is at `:502`. Outcomes `kept_no_show` /
  `kept_on_cancellation` / `agreed_price` and a `method` column are dropped (§3).
