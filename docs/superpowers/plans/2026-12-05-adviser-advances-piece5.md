# ADVISER-ADVANCES piece 5: a booking payment kept or given back, its corrective filed by Waitron — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

**Status:** cleared by the watcher 2026-12-06 04:51 with four changes; revised by lane N on
2026-12-19 and changed again on the watcher's plan read of 2026-12-19 21:13, which cleared 5a-i to
build. Every task below is written to stand alone: a task's section is the whole brief for its
implementer. Fiscal; 5a-i adds a migration; a contract between packages: the owner lands every pull
request, with the full review. Piece 4 landed as #5523. Supersedes "Piece 5 (PR 5)" of
[the advances plan](2026-11-19-adviser-advances.md).

**Goal:** when a booking paid for before the day is marked a no-show or cancelled, Waitron files the
corrective that takes its payment to zero by itself; a manager can give a waiting payment back whole;
at the till, a booking payment larger than the meal can have the difference refunded; the accountant
workbook shows what was kept, what was given back and the VAT the customer could ask back.

**Spec:** the owner's D4, D7, D8 and D10 (`~/waitron-campaign-l/archive/questions-to-2026-11-21.md:311`,
`:317-318`, `:329`, `:331`, READ; D10 is "Email it automatically", for the company's corrective); the
item's words, "Waitron issues the corrective for a no-show's kept deposit by itself, at every venue"
(`docs/compliance/2026-11-19-adviser-meeting.md:73`, READ, confirmed by the adviser at `:46-47`);
piece 4's §6 Q1 and Q9; the owner's "Advance first (Recommended)", 17 Dec 09:45
(`~/waitron-campaign-shared/desk/done/20261216-1855-f-advance-order.md`, READ); the
[refund spec](../specs/2026-12-08-one-refund-window-design.md) §2.2, §2.5, §2.6 (READ).

**Code read at:** main `21f2b2be2b` (first draft), `5481d2821e` (19 Dec revision) and `8aa407028c`
(this rewrite). **READ** = I opened that line; **RUN** = I ran a command (`rg`, `wc`, `git log`) and
read its output. No test was run for this plan.

---

## Four pull requests

| PR | What a person can do when it lands | Tasks | Migration | Waits on | Size (product / test) |
| --- | --- | --- | --- | --- | --- |
| **5a-i** | No-show and Cancel on a booking with a waiting payment file its corrective by themselves, after a confirmation; Cancel asks Keep the payment or Give it back | 1, 2, 3, 4, 8 (its part) | yes (core's starting migration rebuilt; test venues reset) | Task 4's look: lane N's pictures of the two confirmations, lane P's read and the owner's OK, before landing | ~390 / ~830 |
| **5a-ii** | **Give back** on a waiting payment's ⋮ files a corrective of the whole of it; a booking whose payment a bill took off goes from booked to completed, with a **Complete** button | 5, 8 (its part) | no | its screen step: lane N's pictures, lane P's read and the owner's OK, asked explicitly (below) | ~180 / ~380 |
| **5b** | **Give back the VAT** records VAT handed back; the accountant workbook shows Kept, Given back and the VAT the customer could ask back | 7, 8 (its part) | no (5a-i's table already admits `vat_given_back`) | 5a-i on main | ~145 / ~330 |
| **5c** | At the till, **Refund the difference** refunds a booking payment's excess through the one refund window | 6 | no | lane F's OVERPAID 3a, 3b and 3c on main | ~200 / ~320 |

Each lands on its own: 5a-ii and 5b need 5a-i's table, nothing else; 5c needs 5a-i's table and lane
F's path. Sizes are estimates from the task lists, not counts.

5b was split on 2026-12-21 (lane N's 5b revision, cleared by the watcher at 17:34): **5b-w** adds
the workbook's three columns alone; **5b-v**, recording the VAT handed back, is held for the
adviser's Q9 and the owner. Task 7 below says what of the 5b row and bullet, of the bullets marked
(5b) below, and of K1's workbook line is no longer true.

_2026-12-21:_ 5a-ii's row is replaced by
[Piece 5a-ii as cleared, 21 December 2026](#piece-5a-ii-as-cleared-21-december-2026): Refund… on a
waiting payment, and a booking completing by itself when a bill takes its payment off; no
Complete button.

**5a-ii's additions are the watcher's, not the owner's.** The whole Give back on the ⋮ menu, booked
to completed and the Complete button came from the watcher's clearance of 6 Dec 04:51, not from the
owner's words. When 5a-ii's drawing goes to the owner, the question says so and asks the owner for
each of them explicitly.
_2026-12-21:_ Answered 21 Dec 16:48 (see [Piece 5a-ii as cleared](#piece-5a-ii-as-cleared-21-december-2026)).

## Revision, 19 December 2026 (lane N)

Sources: the watcher's four changes of 2026-12-06 04:51 and its 2026-12-08 15:22 point 4 ("re-plan
against spec §2.5 … money goes back through the one refund window, and the word is
'Refund'/'Devolver'"), both in `~/waitron-campaign-l/archive/questions-to-2026-12-09.md` (READ); the
watcher's plan read of 2026-12-19 21:13 (`~/waitron-campaign-n/questions.md`).

### Reuse search

Ran: `rg keepDifference|exceeds_bill|party_bill_open` over `apps/server/src`, `apps/till/src`,
`packages`; `rg 'creditToZero|creditStandingAdvances|withIssuance|refund_of_advance'`; read
[lane F's OVERPAID 3 plan](2026-12-08-f-overpaid-advance-correction.md) and DESIGN.md's Current
drawings (Refunds; Booking payments).

| Found | Use |
| --- | --- |
| `creditToZero` (`apps/server/src/cancel-credit.ts:111`, READ): `creditWholeInvoice` without its `settleSale`, already taking `askedAt: DeviceOrigin \| null` and delivering through `deliverPartialCorrective` | **Used as it is**; only its `cfg` widens from `DeviceRequestConfig` to `SaleOriginConfig` (Task 2) |
| `withIssuance` on `BookingAdvanceServices` (`packages/module/src/booking-seats.ts:39`, READ; piece 4) | **Used as it is** |
| `creditStandingAdvances` (`apps/server/src/correction-payments.ts:250`, READ) | **Not used**: it credits the advances a bill's payments name; a waiting booking payment is on no bill |
| `advanceOwnGroups` (`apps/server/src/advance-own-groups.ts:15`, RUN `rg`) | **Used as it is** for "something left" |
| Lane F's advance refund (OVERPAID 3a/3b): the refund window's **Paid in advance** row, one **Refund** press over several payments, the advance's receipt corrected before the bill's (owner, 17 Dec) | **Extended** by 5c to booking payments, which its 3b keeps out ("Test booking payments stay excluded") |
| `bill.refund_of_advance` (`apps/server/src/bill-refunds.ts:328-330`, READ) | Lifted for `booking_advance` by 5c only, on lane F's path |
| Piece 4's **Keep the difference** (`apps/server/src/booking-advance-take-off.ts:129-160`, `apps/till/src/widgets/booking-payments-pay.ts:290-301`, READ) | **Used as it is** |

### What "waiting" means here

A booking payment is **waiting** when it has no `bill_advances` row and something left
(`advanceOwnGroups` gross above zero), whatever the booking's date or status. This is not piece 4's
`BookingPayments.waiting`, which lists only bookings dated today or yesterday that are `booked` or
`seated` (`packages/module/src/booking-seats.ts:62-69`, `packages/bookings/src/payments-seat.ts:24-25`,
READ). A payment with a `bill_advances` row is the bill's, whether or not the bill's invoice exists:
No-show and Cancel skip it and ask nothing about it (Q8), and Give back naming it is refused
`advance.not_waiting` (piece 4's code). That check alone covers a payment an invoice took off:
`refuseTakenOffAdvance` (`apps/server/src/advance-taken-off.ts:207-210`, READ) refuses only once a
sale line deducts the advance, and deduction lines are made from a bill's advances
(`advance-deduction.ts:79-90`, `:150`, READ; that every caller reads them from `bill_advances` is
read, not run), so it is not called.

### Which layer tests what

The server verbs (`booking-advance-outcome.test.ts`, `booking-advance-give-back.test.ts`) own the
filings, figures, skips, the clock, permissions and all-or-nothing; the bookings package
(`bookings.test.ts`, `routes.test.ts` on `testing/fake-core.ts`) owns the order (status first), a
required choice, routes and codes; the screen tests own the dialogs and words.

### Task 6 re-planned (PR 5c): Refund the difference through the one refund window

_2026-12-27: replaced by [A2395 PR 3](2026-12-25-c-a2395-booking-refund.md): one press at Take off, in cash or outside Waitron, also while another bill of the table is open._

**Depends on:** lane F's OVERPAID 3a (server and till), 3b and 3c on main (3c closes a bill left
overpaid by an advance at the day close; before it, such a bill stays open overnight). **Before
building 5c, re-read this section against main once 3a–3c have landed**: its file and line
references point at code 3a–3c rewrite (watcher, 19 Dec 21:13).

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
(`packages/db/src/schema/refunds.ts:25`, READ). At the table a booking payment's excess comes back
**in cash only**; before the day, a booking payment goes back only through the dashboard's whole
Give back (5a-ii). Keep is not a way to give money back: it leaves the payment's invoice at the full
amount as the agreed price (`booking-advance-take-off.ts`), so the venue would declare money it gave
back, against D4's "kept by the restaurant".

**Who made the cash rule.** "A booking payment refunded in cash always needs **Give cash refunds**"
is this plan's extension of the owner's decision O5 ("**Cash back for a card payment** has its own
permission", refund spec §0, READ), not the owner's words about booking payments; 5c's pull request
says so. Cash handed back for money that never came in as cash needs **Give cash refunds**, a holder's PIN
when the person lacks it, as cash back for a card (spec §2.6), whatever day the payment was recorded.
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
approved it yet, not checked). The refusal's third choice is a look change: lane N draws it from the
`T` refusal frame and the owner approves it before the till part is built. **Pieces used:** the red
line and `wt-form-actions` of piece 4's refusal; the refund window (`till-bill-refund.ts`,
`bill-refund-dialog.ts`, `refundResult` in `give-back-result.ts`). No new shared piece.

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
guide, `refundTender`, the 3b exclusion lifted). No migration.

### Questions answered (watcher, 19 Dec 21:13)

1. A booking payment's money at the till goes back **in cash only** (above).
2. Lane N builds 5c, after lane F's 3a, 3b and 3c land.
3. Refund the difference with another open bill on the party is refused `advance.party_bill_open`,
   as Keep is.

## Rebuild of 5a-i to the owner's answers, 20 December 2026 (lane N)

Sources, all in `~/waitron-campaign-n/questions.md`: the owner's words of 16:57 relayed by the
watcher ("This is confusing two concepts, one is the deposit on a booking … The other is an advance
payment on a meal … Also, don't say "you send the money back yourself. Waitron records the refund".
Just say "refund in cash" or "Cash refund""); the watcher's 17:33 section; the owner's five answers
relayed at 20:08 ("Build now, card later"; "No default"; "outlined when 2+. also Stop is the wrong
name for the button. It should be Cancel"; "Advance payment everywhere"; the Spanish wrap goes to
lane P's A2172). Drawing 2, which lane P passed: `~/waitron-campaign-shared/mockups/2026-12-20-
bookings-deposit-dialogs/` (NOTES.md, `proposal/`, `prototype.diff` against the old head
61e344dd0a). This section wins over Tasks 1–4 and §1–§3 where they differ.

### Reuse search
- `git grep -n "segmented" packages/bookings/src/dashboard/booking-payment-dialog.ts`: Record a
  payment already has a `wt-segmented-control` (Receipt | Full invoice) with a hidden label; the
  kind choice is a second one, used the same way.
- `booking-payment-actions.ts` on the branch: the No-show and Cancel dialogs (`wt-dialog`,
  `wt-form-actions`, `choicesBesideClose`, `signInInPlace`, `FormFeedback`) are kept; only their
  words, buttons and one quiet line change.
- `prototype.diff` (drawing 2): the strings, the quiet-line rule and the row lines, as a start.
- English "payment on account": `git grep -n -i "payment on account"` over product English
  strings: till `apps/till/src/i18n/codes.ts` and `strings.ts`, server `apps/server/src/i18n/
  accountant-export.ts` and `category-sales-page.ts`, `packages/country-es/src/receipt-labels.ts`
  (English receipt labels), `apps/dashboard/src/i18n/strings.ts` ("Payments on account"),
  `DESIGN.md`, English guides; and the till tests that pin the English text (`widgets/*.test.ts`,
  `state/*.test.ts`, `till-app-bill-payments.test.ts`). A filed record's description is written in
  `es-ES` (`booking-advance.ts:110`, `bill-advances.ts:155-159`), so the English rename changes what
  screens and English prints say, never a filed record.
- Corrective delivery: `deliverPartialCorrective` (`apps/server/src/partial-corrective.ts`) and
  `readShownCorrectiveDelivery` (`corrective-delivery.ts`) decide how Keep's corrective goes; the
  quiet line reads the same facts, not a rule of its own.

### What changes
1. **Kind of payment.** `booking_advances.purpose`, text, not null, `in ('deposit', 'advance')`
   (bookings set's starting migration rebuilt; test venues reset). Record a payment's request
   requires `purpose` (`management.request_invalid`, field `purpose`), and it enters the request's
   fingerprint. The dialog's choice, **Deposit | Advance payment** («Señal | Pago a cuenta»), has
   **no default**: nothing is chosen when it opens, and Save shows the form's usual missing-field
   refusal until one is (owner, answer 2), with its words in all five bookings languages
   (`wt-segmented-control` starts with nothing chosen and shows its own error, `:363`, `:429`).
2. **No-show takes the same money choice as Cancel.** Both verbs take `deposit: "keep" | "give_back"`,
   required only while a payment waits (`management.request_invalid`, field `deposit`); `keep` files
   `kept`, `give_back` files `given_back`. This replaces Task 3's "no-show always kept" and its later
   refusal of a `deposit` field on No-show. Server values are unchanged and never shown.
3. **The two dialogs.** Titles "Mark {name} as a no-show?" / "Cancel {name}'s booking?". Sentence by
   kind: "{name} paid a {amount} deposit." / "{name} made a {amount} advance payment."; both kinds
   on one booking: "{name} paid {amount}.". One quiet line saying how the corrective reaches the
   guest, true to what the filing does: emailed (receipt or invoice) only when the filing emails it;
   otherwise what the watcher answers on printing (questions.md, 20:3x; until answered, "The
   corrected receipt/invoice is in Find a bill on the till."). **This PR does not land until the
   watcher has answered the printing question**, and the quiet line follows that answer. The quiet
   line's fact comes from ONE server function that the filing itself uses to choose the way (for a
   receipt, the address lookup and the "can email now" check of `emailCorrectiveReceipt`,
   `partial-corrective.ts`; for a full invoice, `readShownCorrectiveDelivery` with the same
   "can email now" check), returned on each waiting payment of the read as `correctiveGoes:
   "email" | "none"` (plus `"print"` if the answer adds printing). With several payments, the
   emailed line shows only when every one is emailed; otherwise the not-emailed line (21 Dec: piece
   5a-p item 5 replaces this with one line per way, email included). Buttons: **Cancel** («Cancelar»,
   dismisses; was Stop) · **Keep {amount}** · **Cash refund {amount}** («Quedarse con …»,
   «Devolver … en efectivo»). Both money answers are outlined, none teal (owner, answer 3: teal only
   when there is one). Cancel stays in the main group so `choicesBesideClose` keeps it first. No
   Refund to card (owner, answer 1: later item, with taking a booking's payment on the reader).
   Gone everywhere: "You send the money back yourself. Waitron records the refund.", "If you refund
   it, …", "paid in advance", "Mark no-show", "Keep the payment", "Give it back", "Stop".
   _Changed 21 Dec 2026 (watcher, questions.md 03:20; the answer change accepted 04:35): after a
   partial correction the sentence adds "; {left} of it is left."; a booking holding a receipt and
   a full invoice names both: "The guest is emailed a corrected receipt and a corrected invoice." /
   "The corrected receipt and invoice are in Find a bill on the till."; when the dialog said emailed
   and one could not go, the list's floating red box, on the list of the day the close was sent
   from only, says "Corrected receipt|invoice|receipt and invoice: not sent"; and No-show and
   Cancel answer 200 `{"correctives":[{saleId,emailed}]}` instead of 204._
   _Changed 21 Dec 2026 (watcher, questions.md 09:24; built in 5a-p): that notice no longer floats;
   it takes its own space between the date picker and the list and pushes the rows down._
   _Changed 22 Dec 2026 (owner, "Always float"): the notice floats again, at the top of the list,
   and moves nothing._
   _Changed 21 Dec 2026 (owner, 17:54, built in 5a-p): the emailed line reads "The corrected receipt
   will be emailed to the customer." (invoice: "The corrected invoice …"; both: "The corrected
   receipt and invoice …"; "A corrected receipt will be emailed to the customer." under the note
   below); the Find a bill line is gone, and a corrective going neither by email nor
   to a printer gets no line. (Note 2026-12-21, watcher 19:03: a line says "A" when
   the same No-show or Cancel corrects another document of that kind that the line does not cover,
   whether that one goes another way or gets no line.) The notice names each document by its own
   number and the guest: "Corrected receipt R/7 for Acme SL: not sent" («Ticket corregido R/7 de
   Acme SL: sin enviar»), and No-show and Cancel answer
   `{"correctives":[{saleId,invoiceNumber,emailed}]}`._
4. **The payment's row.** First line names the kind: "Deposit: Receipt S/4 · €40.00 · 7 Dec 2026" /
   "Advance payment: …". Second line, when not waiting: "Kept by the restaurant", "Refunded in cash ·
   {date}", "Used on {table}'s bill" / "Used on a bill" (Spanish without gender agreement, NOTES
   "Decisions" 5). The server's payment read gains `purpose`, `outcome` (`kept` | `given_back` with
   its date, or null) and what the quiet line needs. `bookings-screen.ts` is at 986 of 1,000 lines:
   the row's text goes in a helper file beside it.
5. **"Advance payment" everywhere in English** (owner, answer 4): every product English string that
   says "payment on account" says "advance payment"; Spanish keeps «pago a cuenta»; identifiers
   unchanged.
6. **Guides** EN/ES: the No-show and Cancel steps and Record a payment's choice.

Not in this PR: Refund to card; the per-payment Refund… dialog (5a-ii); the Spanish layout of four
buttons (lane P's A2172; with three buttons both languages fit at 1280, NOTES "Four buttons").

### Tasks
- **R0:** rebase onto main and rebuild the core and bookings starting migrations and
  `scripts/migration-baseline-epoch.json` (done for core on 0e62ef4146; bookings is rebuilt by R1).
- **R1 (server):** items 1, 2 and 4's read, and the quiet line's `correctiveGoes`. Failing tests first: Record a payment without
  `purpose` refused, field purpose; purpose stored and read back; a retry with another purpose
  refused as another request; No-show with `give_back` files `given_back`, without a choice while
  waiting refused field deposit; the read gives `outcome` kept/given_back with its date; two
  payments that differ only in `purpose` file identical records (lines, descriptions, totals);
  `correctiveGoes` matches what the filing then does (an emailed receipt is emailed; one never
  emailed is not; email unavailable now reads `none`).
- **R2 (screen):** items 1, 3, 4 on the Dashboard, in English, Spanish, Galician, Catalan and
  Valencian (`strings.ts:520`; Catalan must carry every English key). Pictures 390/1280, light/dark,
  EN/ES of R1 (nothing chosen, and the missing-choice refusal), P1, P2, P5, P6, P7, P8, P10, P11,
  P14, P15 (drawing 2's frame names), compared with the drawing.
- **R3 (words):** item 5 and item 6; `docs/backlog` gains one entry for the owner's "card later"
  item (take a booking's payment on Waitron's card reader, then add Refund to card), and the
  `fiscal.md` advances entry says what the printing answer decided.

### Decisions not the owner's
- «Se queda en el restaurante» for kept, and a deposit returned by bank transfer shown as "Refunded
  in cash", are lane N's choices from drawing 2 (NOTES questions 5 and 6, not answered by the owner).
- The dismiss button is "Cancel" in a dialog titled "Cancel {name}'s booking?" opened from the row's
  Cancel: the owner's explicit word (answer 3), built as said.
- **Landing waits for two answers:** the printing question, and lane P's A2172 on the Spanish button
  layout (the owner's "maybe the buttons should be stacked vertically" may apply to three buttons);
  if A2172 changes the layout, it is applied here before landing.

**Later answers, 20 December 2026 (lane N):** the owner's 21:07 answer ("Stack, use Back
(Recommended)") replaced the three-button row above: the dialogs are `wt-modal` at 480 px, Keep and
Cash refund each an outlined full-width line, and **Back** («Volver») alone in the foot. The watcher
answered both landing waits: printing a Dashboard filing is its own pull request after this one
(piece 5a-p, 22:53), and with the answers stacked #6482 no longer waits for A2172 (22:52). Sources:
`~/waitron-campaign-n/questions.md`. As built, the read gives `correctiveGoes` only for waiting
payments on Booked or Seated bookings, the ones No-show and Cancel can still close; on others it is
null.

Land-check:
product: 1000-1600
tests: 2700-3800
files:
- DESIGN.md
- apps/dashboard/src/*
- apps/server/scripts/*
- apps/server/src/*
- apps/till/src/*
- docs/*
- packages/country-es/*
- packages/bookings/*
- packages/dashboard-kit/src/*
- packages/db/*
- packages/migrations/*
- packages/module/src/*
- scripts/*

## Piece 5a-ii as cleared, 21 December 2026

The owner's answer of 21 Dec 16:48, relayed by the watcher: on the Complete button, "not the
complete button, a deposit is used by adding it to a bill, not by pressing complete"; on the other
two, "Both". Lane N's revised plan (`~/waitron-campaign-n/ledgers/2026-12-21-5a-ii-plan-revision.md`,
kept outside the repository) replaces Task 5 and 5a-ii's row of the table above. What was built:

- **A. Refund… on a waiting payment.** Each payment still waiting, whatever the booking's status,
  has Refund… on its row and in the ⋮. Its dialog offers Back and one Cash refund of the whole of
  what is left, which files the corrective that takes the payment to zero
  (`POST /management-api/bookings/:id/payments/:saleId/give-back`, `giveBackBookingAdvance` in
  `apps/server/src/booking-advance-outcome.ts`). The route needs `booking.manage`; the corrective
  needs `sale.rectify`. A payment no longer waiting is refused `advance.not_waiting`.
  _2026-12-22: the owner's words are "Refund €40.00 to Ana López."_
- **B. A booking completes by itself when a bill takes its payment off.** When a bill takes off
  the payment of a booked or seated booking and none of its other payments is still waiting, the
  booking becomes completed in the same transaction (`usedOnBill` in
  `packages/bookings/src/payments-seat.ts`, called from
  `apps/server/src/booking-advance-take-off.ts`). No button, no route, nothing filed.
- **C. A Complete button: dropped by the owner.**

Decision 8(a) under §7 carries a dated line for B. The owner's words are kept in
[the fiscal backlog's decisions](../../backlog/fiscal.md#decisions-and-deliberate-limits).

## 1. What a person can do once it lands

- **5a-i.** In **Bookings**, a manager marks a booking **No-show**. When it holds a waiting booking
  payment, a confirmation names it ("The payment of 40,00 € (S/4) is kept, and S/4 is corrected to
  zero.") with **Mark no-show** and **Stop**. Waitron files the corrective at once: nothing is
  refunded, nothing prints.
- **5a-i.** **Cancel** on such a booking asks **Keep the payment**, **Give it back** or **Stop** (D7).
  Keeping files the same corrective as a no-show; giving back files it too, recorded as given back,
  and the money goes back outside Waitron (by transfer).
- **5a-i.** A payment a bill already took off belongs to that bill: No-show and Cancel leave it alone
  and ask nothing about it (Q8).
- **5a-i.** A company's corrective is a full invoice's (R1) and is emailed where its payment's invoice
  went (D10). When there is no address or no mail, it is recorded as not sent, and staff email it
  from the till's **Find a bill** (Q6). A ticket's corrective (R5) is emailed where its ticket was
  emailed, and otherwise listed in Find a bill (the owner's 11 Dec rule that every receipt is printed
  or emailed; the rest of that rule's gap is A2011's).
- **5a-ii.** Each waiting payment on any booking has **Give back** on its ⋮: it gives back the whole
  of what is left, for a party that cancelled early or a bill paid in full without taking the
  payment off (piece 4's Q9). A booking whose payment a bill took off can be marked **Complete**
  while still booked.
  _2026-12-21:_ for 5a-ii, read [Piece 5a-ii as cleared](#piece-5a-ii-as-cleared-21-december-2026): Refund…, not Give back; no Complete button; K7's booking completes at take-off.
- **5b.** On a booking whose payment was kept, **Give back the VAT (3,64 €)** records that the
  customer had the VAT back on request (D8); no invoice is filed for it. **Download for accountant
  (XLSX)** on Sales & takings shows, on each booking payment's corrective, **Kept as compensation**,
  **Given back** and **VAT the customer could ask back** (D8; the last reads 0.00 once given back).
  (2026-12-21: split into 5b-w and 5b-v; see Task 7's pointer.)
- **5c.** At the till, when a booking payment is more than the meal, **Take off**'s refusal offers
  **Refund the difference** beside piece 4's **Keep the difference** (D4).

## 2. What changes

**AEAT.** No builder changes. Every corrective goes through `recordCorrection`
(`packages/core/src/record-correction.ts:195`, READ), which settles nothing (`:150-154`) and names the
invoice's latest version as the one it rectifies (`:152-153`, READ). Taking a payment to zero is a
whole credit of what stands, as `creditToZero` files it (`apps/server/src/cancel-credit.ts:111-180`,
READ): by differences, R5 for a ticket, R1 for a full invoice with reason `article_80`
(`packages/fiscal-verifactu/src/correction-record-type.ts:14-27`, READ). R1 for a sale undone is the
venue's best guess put to the adviser (`2026-11-19-adviser-meeting.md:355`, `:365`, READ) and is what
**Nothing was served** files today (`:367`, READ). Since #5261 (RUN `git log`) a part given back on a
ticket files a restatement ("S") and a whole credit never does (`record-correction.ts:156-162`,
READ); only 5c gives back a part. The corrective's origin is `dashboard` (piece 4), not in the
fingerprint (`packages/fiscal-verifactu/src/write-path.e2e.test.ts:502`, RUN `rg`).

**Migration (5a-i only): yes; test venues are reset.** PR's first line: "Resets test venues: what
happened to a booking's payment (core's starting migration rebuilt)." Rebuild with
`pnpm --filter @waitron/server migration-baseline rebuild --set core` (`packages/db/package.json:31`,
READ), never by hand.

| Table (core) | Columns | Rules |
| --- | --- | --- |
| `advance_outcomes` (new), `appendOnly()`, `ledger` | `id`, `advance_sale_id` FK `sales`, `corrective_sale_id` FK `sales` nullable, `outcome` `kept` \| `given_back` \| `vat_given_back`, `amount` cents, `recorded_by` FK `persons`, `created_at` | `corrective_sale_id` null exactly for `vat_given_back`; `amount` > 0; unique `corrective_sale_id`; one `vat_given_back` per advance (partial unique index) |

Core, not the bookings module: the accountant workbook (`apps/server/src/accountant-export.ts`) and
the till's Take off write or read it. `packages/module/src/module.ts` is near its recorded size cap
(RUN `wc -l`, `scripts/product-file-size-limits.json`), so the new seat members go in
`packages/module/src/booking-seats.ts`.

| File | PR | Change |
| --- | --- | --- |
| `packages/db/src/schema/advance-outcomes.ts` (new), schema index, classification, `scripts/write-path-tables.json` | 5a-i | the table |
| `apps/server/src/cancel-credit.ts`, `partial-corrective.ts`, `corrective-delivery.ts` | 5a-i | `creditToZero`, `deliverPartialCorrective`, `readShownCorrectiveDelivery`, `sendFiledCorrective` and the default way take `SaleOriginConfig`; with no device the way is email or none and nothing prints |
| `apps/server/src/booking-advance-outcome.ts` (new) | 5a-i, 5a-ii, 5b | `creditBookingAdvances` (5a-i), `giveBackBookingAdvance` (5a-ii), `recordVatGivenBack` (5b) |
| `packages/module/src/booking-seats.ts` | 5a-i, 5a-ii, 5b | the verbs on `BookingAdvanceServices`; `describeAdvances` gains `waiting` (5a-i) and `outcomes` (5a-ii) |
| `packages/bookings/src/bookings.ts`, `routes.ts`, `dashboard/*` | 5a-i, 5a-ii, 5b | no-show and cancel (5a-i); give back and complete (5a-ii); VAT given back (5b) |
| `apps/server/src/accountant-export.ts`, `i18n/accountant-export.ts` | 5b | three columns |
| `apps/server/src/booking-advance-take-off.ts`, `bill-refunds.ts`, `apps/till/src/widgets/booking-payments-pay.ts` | 5c | Refund the difference |

## 3. Choices

- **Only waiting payments are corrected here** (the definition above).
- **All or nothing.** The status change and every corrective are one transaction, status first, so
  two managers marking the same booking get one corrective and one `booking.invalid_transition`
  (`bookings.ts:318-345`, READ). A refusal on any payment writes nothing and the booking keeps its
  status. Today `gated` runs on `withTransaction` (`packages/bookings/src/routes.ts:173-180`, READ),
  under which a refused filing records no incident; `withIssuanceTransaction`
  (`packages/core/src/incidents.ts:30-44`, READ) does. Bookings does not depend on `@waitron/core`
  (`packages/bookings/package.json`, RUN `rg`), so the filing routes run through the seat's
  `withIssuance`.
- **No repeat files twice.** No-show and Cancel meet `booking.invalid_transition` on a repeat; a
  whole Give back pressed again finds nothing left and is refused `advance.not_waiting`; VAT given
  back meets its unique index. No submission id is needed.
  _2026-12-21:_ for 5a-ii, read [Piece 5a-ii as cleared](#piece-5a-ii-as-cleared-21-december-2026): Refund…, not Give back; no Complete button; K7's booking completes at take-off.
- **No-show keeps without asking** (D8: "we should issue a corrective to reduce the whole deposit
  to zero"); a venue that wants to give it back uses Cancel's **Give it back**, or (5a-ii) **Give
  back** first (Q1). A no-show or cancel with no waiting payment is as today: no sale permission, no
  clock check.
  _2026-12-21:_ for 5a-ii, read [Piece 5a-ii as cleared](#piece-5a-ii-as-cleared-21-december-2026): Refund…, not Give back; no Complete button; K7's booking completes at take-off.
- **Permissions.** The routes stay under `booking.manage`; the corrective checks `sale.rectify` on
  the same management session (`record-correction.ts:274-278`, READ). Managers hold both by default
  (`packages/bookings/src/permissions.ts:4`, `packages/identity/src/permissions.ts:14`, READ).
- **The box waiting for its time.** Each verb calls `requireEconomicWrite`
  (`apps/server/src/trading-admission.ts:26`, READ) and the backend's `refuseUntilRecordable`, which
  refuses `clock.unconfirmed` while the start's check holds (`apps/server/src/start-clock-gate.ts:41`,
  READ), as a dashboard route already does (`payments-refunds-routes.ts:115`, READ). The dashboard
  already has words for it (`apps/dashboard/src/i18n/codes.ts`, RUN `rg`).
- **Delivery from the dashboard.** `creditToZero`, `deliverPartialCorrective`,
  `readShownCorrectiveDelivery` and `sendFiledCorrective` take `DeviceRequestConfig`
  (`cancel-credit.ts:114`, `partial-corrective.ts:96`, `corrective-delivery.ts:338`, `:540`, READ),
  whose origin is a device (`trading-context.ts:30-36`, `packages/shared/src/origin.ts:38`, READ),
  and the default way and a ticket's print ask `deviceMayPrintReceipts(tx, cfg.origin.deviceId)`
  (`corrective-delivery.ts:217`, `partial-corrective.ts:124`, READ). Task 2 widens these to
  `SaleOriginConfig`: with no device, a full invoice's default way is its invoice's email when this
  box can email now and otherwise none, and no printer or profile is read; a ticket's corrective is
  emailed where its ticket was emailed (`emailCorrectiveReceipt`, `partial-corrective.ts:113-121`,
  READ) and is never printed. No way: recorded not sent. The Orders screen's Email cannot send it: it
  looks the sale up by bill (`orders-api.ts:184-198`, READ), and a booking payment's corrective has
  no bill. The till's Find a bill can: `GET /api/transactions` lists a corrective on no bill
  (`find-bill-transactions.ts:116-118`, READ) and `POST /api/transactions/:saleId/deliveries` emails
  it (`transaction-receipt-api.ts:307-330`, READ); read, not run, so Task 2 tests it (Q6).
- **VAT given back has no method** (5b). Waitron records only that and how much; cash taken from a
  drawer is a Cash out there, as any cash removed is (`apps/server/src/drawer-api.ts:93`, READ). The
  adviser's question on keeping the €3.64 stays open (`2026-11-19-adviser-advances.md:549-552`, READ; on 2026-12-21 it is at `:575-578`).
- **Money given back is read only by the workbook** (5b). The takings report keeps the payment's
  `other` tender on the day it was recorded (`packages/reporting/src/cash-up.ts:102-112`, READ) and
  nothing takes it out when it goes back by transfer; the takings report stays as it is (Q7).
- **A1885 is independent.** A1885 covers money given back beyond a table's ticket that took a
  payment off; 5a and 5b never touch a payment a bill took off. A booking payment taken off and then
  disputed stays out of both (Q4).

---

## Global Constraints

- `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts` and
  `inmutabilidad.test.ts` pass **unedited** in every task; a failure there stops the task for the owner.
- Starting migrations are rebuilt, never hand-edited; on a rebase conflict take main's and rebuild.
- Refusals say what failed and stop, never what to do; an unknown cause reads "Request unsuccessful,
  please try again." The screen keeps the choices left as controls.
- Money is cents in columns, `Decimal` above. 5a and 5b move no money: no tender refund, card refund
  or drawer entry is written by any verb there. 5c pays cash only through the refund path, after
  `refuseUntilRecordable`.
- Every route that files runs in `withIssuanceTransaction` (through the seat's `withIssuance` in the
  bookings module).
- New error codes get words in every app that can show them, with `scripts/alert-codes.test.ts` and
  `scripts/errors-reachable.test.ts`.
- Focused runs only: `pnpm --filter <pkg> exec vitest run <file>`; read the `Tests` count. Each task
  ends with `pnpm exec prettier --check` on changed files and the package typecheck. An implementer
  past ~150 tool calls commits and hands over.

## Worked examples (every test uses these)

- **K1 no-show, ticket.** Ana López, 2 guests, 14/12/2026; payment ticket S/4 €40.00 (36.36 + 3.64).
  No-show: SR/7, R5 by differences, −40.00 (−36.36, −3.64) naming S/4; outcome `kept` 40.00.
  Workbook SR/7: kept 40.00, VAT 3.64; after Give back the VAT, 0.00. (2026-12-21: as built in
  5b-w, kept 36.36 and VAT 3.64; nothing gives the VAT back yet. See Task 7.)
- **K2 the difference first, then no-show** (5c). K5 as a ticket, difference refunded; then No-show
  on the booking: nothing filed for S/4, which a bill took off.
- **K3 full invoice, cancelled and kept.** Acme SL's F/3 €1,000.00 (909.09 + 90.91), emailed to
  pagos@acme.example. Cancel, Keep: R1 by differences −1,000.00 (−909.09, −90.91) naming Acme SL,
  emailed there; `kept` 1,000.00; VAT 90.91.
- **K4 two payments.** K1's booking also holds S/5 €60.00 (54.55 + 5.45): no-show files two
  correctives and two `kept` rows.
- **K5 the difference** (5c). Piece 4's E4: meal 800.00, F/3 1,000.00. Refund the difference: R1 by
  differences −200.00 (−181.82, −18.18), `given_back` 200.00; the bill issues at 0.00 with 800.00
  taken off. As a ticket: the ticket restated at 800.00 (727.27 + 72.73).
- **K6 paid without taking off** (5a-ii; piece 4 Q9). E2's bill paid 1,400.00 by card; booking
  completed; **Give back** on F/3: R1 −1,000.00; `given_back` 1,000.00; Pay no longer lists it.
- **K7 taken off at the till.** Piece 4's E2, the party seated at the till (booking still `booked`),
  F/3 taken off. No-show and Cancel: status changes, nothing filed, no outcome row, no choice asked.
  (5a-ii) Complete: status changes to completed, nothing filed.

_2026-12-21:_ for 5a-ii, read [Piece 5a-ii as cleared](#piece-5a-ii-as-cleared-21-december-2026): Refund…, not Give back; no Complete button; K7's booking completes at take-off.

## Review Focus

1. **All or nothing** (K4 with the second refused): no corrective, no outcome, status unchanged; a
   refused filing records its incident.
2. **No money moves** in 5a and 5b: the day's cash count and the deposit's tender read the same
   before and after.
3. **A payment on a bill is never corrected here**, before or after the bill's invoice, and never
   blocks No-show or Cancel (K7).
4. **From the dashboard** no device is read, nothing prints, and a company corrective not emailed can
   be emailed from Find a bill.
5. **While the box waits for its time**, every verb writes nothing.

---

## Tasks

Guard suites, run from the worktree root: **schema** = `pnpm exec vitest run
scripts/schema-constraints.test.ts scripts/append-only-triggers.test.ts
scripts/append-only-migration-sets.test.ts scripts/classification-complete.test.ts
scripts/two-file-foreign-keys.test.ts scripts/starting-migrations.test.ts
scripts/write-path-tables.test.ts`; **fiscal** = `pnpm --filter @waitron/fiscal-verifactu exec vitest
run src/inmutabilidad.test.ts src/write-path.e2e.test.ts`; **seams** = `pnpm exec vitest run
scripts/module-seams.test.ts scripts/module-graph-honesty.test.ts scripts/workspace-cycles.test.ts`;
**codes** = `pnpm exec vitest run scripts/alert-codes.test.ts scripts/errors-reachable.test.ts`.

### Task 1 (5a-i): the outcome table

**Files:** `packages/db/src/schema/advance-outcomes.ts` (new, with a test beside it), the schema
index, the table classification, `scripts/write-path-tables.json`, core's starting migration (rebuilt
with `pnpm --filter @waitron/server migration-baseline rebuild --set core`, never by hand).

**The table** (core, `appendOnly()`, `ledger`): `id`; `advance_sale_id` FK `sales`;
`corrective_sale_id` FK `sales`, nullable; `outcome` one of `kept`, `given_back`, `vat_given_back`;
`amount` in cents; `recorded_by` FK `persons`; `created_at`. Rules: `corrective_sale_id` is null
exactly when `outcome` is `vat_given_back`; `amount` > 0; `corrective_sale_id` unique; at most one
`vat_given_back` row per `advance_sale_id` (partial unique index). All three outcomes are admitted
now, so 5b needs no migration. There is no submission id or fingerprint column.

- [ ] **Failing tests:** "a kept row names its corrective"; "a vat_given_back row with a corrective,
  and a kept row without one, are refused"; "a second outcome for one corrective, a second
  vat_given_back for one advance and an amount of 0 are refused"; "an update and a delete are
  refused".
- [ ] Run (fail), implement, rebuild `--set core`, run the new tests, **schema**, **fiscal**; commit.

### Task 2 (5a-i): credit waiting booking payments whole, from the dashboard (server)

**Produces:** `creditBookingAdvances(tx, deps, cfg: SaleOriginConfig, { saleIds, outcome: "kept" |
"given_back", authz, personId }): Promise<{ saleId; correctiveSaleId }[]>` in a new
`apps/server/src/booking-advance-outcome.ts`, offered to the bookings module on
`BookingAdvanceServices` (`packages/module/src/booking-seats.ts`) with the origin `dashboard` and no
device. `describeAdvances` gains `waiting: boolean` per payment (the definition below).

**Reuse, do not rebuild:** `creditToZero` (`apps/server/src/cancel-credit.ts:111`) already files a
whole credit of what stands on the invoice a correction is filed against (`correctionTargetFor`), by
differences, R5 for a ticket, R1 with a reason for a full invoice, settles nothing and delivers
through `deliverPartialCorrective`. Call it with `reason: "article_80"` and `askedAt: null`. Do not
write a new filing helper.

**Waiting:** a booking payment is waiting when it has no `bill_advances` row and something left
(`advanceOwnGroups`, `apps/server/src/advance-own-groups.ts:15`, gross above zero), whatever the
booking's date or status. Not piece 4's `BookingPayments.waiting`, which lists only today's and
yesterday's booked or seated bookings.

**Order in the verb:** `requireEconomicWrite`; the backend's `refuseUntilRecordable`; per sale, skip it
when it is not waiting; `refuseWhileCorrectionOpen` (`invoice-correction-legs.ts:340`) on the advance
and on `correctionTargetFor` of it (`packages/core/src/correction-target.ts:15`), since a booking
ticket made a full invoice is corrected on the full invoice; `creditToZero`; one `advance_outcomes`
row per corrective (`outcome`, amount = what was left, `recorded_by` = `personId`).

**Delivery with no device.** `creditToZero`, `deliverPartialCorrective`
(`apps/server/src/partial-corrective.ts:96`), `readShownCorrectiveDelivery` and `sendFiledCorrective`
(`corrective-delivery.ts:338`, `:540`) and the private `defaultCorrectiveWay` (`:208`) take
`DeviceRequestConfig` today; widen them to `SaleOriginConfig` (`trading-context.ts:34`). With no
device: a full invoice's default way is its invoice's email when this box can email now, otherwise
none (recorded not sent), and `deviceMayPrintReceipts`, the printer lookups and the profile are never
called; a ticket's corrective is emailed where its ticket was emailed (`emailCorrectiveReceipt`) and
is never printed. Existing device callers behave exactly as before.

- [ ] **Failing tests** (`apps/server/src/booking-advance-outcome.test.ts`, every call with origin
  `dashboard` and no device): K1 (figures, R5 by differences, no refund, drawer or print row); K3
  (R1, `article_80`, naming Acme SL, email reserved to pagos@acme.example); K4; "K4 with S/5's
  correction open writes nothing for S/4"; "a correction open on the full invoice made from a
  booking ticket is caught"; "a booking ticket made a full invoice is corrected on the full invoice,
  R1"; K7 (skipped before and after its bill's invoice, nothing written); "a payment with nothing
  left is skipped"; "given_back writes a given_back row"; "a company corrective whose payment was not
  emailed: recorded not sent, no print job, no device read"; "that corrective is listed by
  `GET /api/transactions` and emailed through `POST /api/transactions/:saleId/deliveries` from a
  till"; "a ticket's corrective whose ticket was emailed is emailed; otherwise nothing is sent and
  nothing prints"; "while the box waits for its time: `clock.unconfirmed`, nothing written"; "without
  sale.rectify: `authorization.not_permitted`, nothing written"; "after K1, piece 4's waiting list
  shows none"; "describeAdvances reads waiting true for K1 and false for K7".
- [ ] Run (fail), implement, run with `cancel-credit.test.ts`, `corrective-delivery.test.ts`,
  `partial-corrective*.test.ts` and `split-after-print*.test.ts` (all unedited),
  `pnpm exec vitest run scripts/corrective-sums.test.ts`, **codes**, **seams**, **fiscal**; commit.

### Task 3 (5a-i): No-show and Cancel file through the bookings routes

**Files:** `packages/bookings/src/bookings.ts` (397 lines), `routes.ts`, `testing/fake-core.ts`,
tests beside them; `apps/server/src/booking-advance-outcome.test.ts` for the end-to-end cases.

- As built (2026-12-19, after finish-branch's review): No-show and Cancel send the payments their
  dialog named (`[]` when it asked nothing); core's `creditBookingAdvances` works out what waits and
  refuses `booking.payments_changed` when it differs, and Cancel's `deposit` is required when the
  request names a payment. The two bullets below are the plan as first written.
- `markNoShow` changes the status first (`advanceStatus`, `bookings.ts:318`), then calls
  `core.creditBookingAdvances({ outcome: "kept" })` over the booking's payments when
  `describeAdvances` shows one waiting; the verb skips any a bill took off. With none waiting it
  never calls the seat, needs no sale permission and no clock check, as today.
- `cancelBooking` takes `{ deposit?: "keep" | "give_back" }`, required only when a payment is
  waiting (`management.request_invalid`, field `deposit`); `keep` files `kept`, `give_back` files
  `given_back`.
- The no-show and cancel routes run inside the seat's `withIssuance` (a `gatedIssuance` that
  authorizes as `gated` does, `routes.ts:173`), so a refused filing rolls back the status change and
  records its incident. `STATUS` (`routes.ts:43`) gains the codes the verb can raise at 409.
- [ ] **Failing tests** (`bookings.test.ts`, `routes.test.ts` with `fake-core.ts`): "no-show with a
  waiting payment calls the seat with kept after the status change"; "the seat's refusal leaves it
  booked"; "no-show with none never calls the seat"; "cancel with a waiting payment and no choice is
  refused, field deposit"; "cancel with give_back calls the seat with given_back". End to end
  (`booking-advance-outcome.test.ts`): K7 through the routes (no-show and cancel without a choice
  succeed, nothing filed); "a no-show whose filing throws `IssuanceRefusal` leaves it booked and
  records one incident" (as `seat-paid-counter-order.test.ts`, RUN `rg`); "a second no-show is
  refused `booking.invalid_transition` and files nothing".
- [ ] Run (fail), implement, run with **seams**, **codes**, **fiscal**; commit.

### Task 4 (5a-i): the No-show and Cancel confirmations (screen)

**Its look waits for** the owner's OK on lane N's pictures of the two confirmations (read by lane P), drawn from the booking-payment frames `B1`–
`B4-menu` (owner, 7 Dec; DESIGN.md "Booking payments"; lane rule 5). Tasks 1–3
do not wait.

**Files:** a new `packages/bookings/src/dashboard/booking-payment-actions.ts` (the screen file,
`bookings-screen.ts`, is 958 lines against the 1,000-line cap: RUN `wc -l`), `client.ts`,
`strings.ts`; tests beside each. The screen only wires the new file in.

- No-show and Cancel (`bookings-screen.ts:593`, `:653`, no confirmation today) open `wt-dialog` only
  when a payment is waiting. No-show: "The payment of 40,00 € (S/4) is kept, and S/4 is corrected to
  zero." with **Mark no-show** and **Stop**. Cancel: **Keep the payment**, **Give it back** and
  **Stop**. Refusals show in `wt-form-actions`' red line above the buttons; the words for the core
  codes Task 3 can return are in the dashboard's `apps/dashboard/src/i18n/codes.ts`, each saying what
  failed only (as built, 2026-12-19).
- **Pieces used:** `wt-dialog`, `wt-form-actions` (stacked on an upright phone through
  `MediaQueryController`), `choicesBesideClose`, `signInInPlace`; the list's floating red box for a
  payments-changed refusal once the dialog has closed. No new shared piece (as built, 2026-12-20).
- [ ] **Failing tests:** "no-show with no waiting payment asks nothing"; "no-show with one names it and
  offers Mark no-show and Stop"; "cancel offers Keep the payment, Give it back and Stop, and sends the
  choice"; "a refusal shows one bottom message and the booking keeps its controls"; the a11y test.
- [ ] Run (fail), implement, run with `pnpm exec vitest run scripts/native-form-fields.test.ts
  scripts/shared-ui-users.test.ts` and the bookings dashboard tests; look at the dialogs in both
  themes and at phone width; commit.

### Task 5 (5a-ii): whole Give back, and Complete on a booked booking

_2026-12-21: replaced by [Piece 5a-ii as cleared, 21 December 2026](#piece-5a-ii-as-cleared-21-december-2026);
where they differ, that section wins._

**Waits for** 5a-i on main. Its screen step's look waits for lane P's read of lane N's pictures and the owner's OK; that
question says the three additions below came from the watcher's 6 Dec clearance, not the owner's
words, and asks the owner for each.

- **Server.** `giveBackBookingAdvance(tx, deps, cfg: SaleOriginConfig, { saleId, authz, personId }):
  Promise<{ correctiveSaleId }>` in `booking-advance-outcome.ts`: `advance.not_waiting` when the sale
  is not waiting (a `bill_advances` row, nothing left, or not this booking's at the route), otherwise
  Task 2's `creditBookingAdvances` with `given_back` on that one sale. No amount: it gives back the
  whole of what is left. A second press finds nothing left and is refused `advance.not_waiting`.
- **Bookings.** `POST /management-api/bookings/:id/payments/:saleId/give-back` through `gatedIssuance`;
  `completeBooking` (`bookings.ts:347`, today from `seated` only) also allows `booked` when the
  booking holds a payment a bill took off (`describeAdvances`'s `waiting` false and a `bill_advances`
  row), filing nothing. `describeAdvances` gains `outcomes` (kept, given back, on a bill).
- **Screen** (`booking-payment-actions.ts`): **Give back** on a waiting payment's ⋮ (frame
  `B4-menu`) opens `wt-dialog`: "Give back 40,00 € (S/4)? Waitron files a corrective; the money goes
  back outside Waitron." with **Give back** and **Stop**. Each payment's muted second line reads "Kept
  40,00 € · SR/7", "Given back · SR/7" or "On a bill". **Complete** shows on a booked booking whose
  payment a bill took off (today only on a seated one).
- [ ] **Failing tests:** server K6; "on a bill: `advance.not_waiting`, nothing written"; "a second
  press: `advance.not_waiting`"; "give back names this booking's sale only"; "after K6, piece 4's
  waiting list shows none"; K7 completed from booked, nothing filed; "a booked booking with a waiting
  payment cannot be completed"; screen: "Give back on the ⋮ of a waiting payment only", "the state
  line", "Complete on a booked booking whose payment a bill took off"; the a11y test.
- [ ] Run (fail), implement, run with **seams**, **codes**, **fiscal**, the bookings dashboard tests;
  commit.

### Task 6 (5c): Refund the difference at the till

The whole task is "Task 6 re-planned (PR 5c)" in the revision above; re-read it against main once
lane F's 3a–3c have landed, before building.

### Task 7 (5b): VAT given back, and the accountant workbook

As built for 5b-w (2026-12-21; lane N's 5b revision, cleared by the watcher at 17:34). Where this
task and the revision differ, the revision won; the text below it is the plan as first written.

- Built: three columns after **Advance payment** (not "Payment on account"): **Kept as
  compensation (EUR)**, **Refunded to the customer (EUR)** (not "Given back") and **VAT the customer
  could ask back (EUR)**, filled by `listAccountantExport`, not `readAccountantInvoices`, on the
  corrective's first line. A kept payment reads its amount less the VAT its corrective took off,
  and that VAT: K1 reads 36.36 and 3.64, not "kept 40.00, VAT 3.64".
- `accountant-export.test.ts`'s heading checks changed: they pin the heading tail and its count,
  which three new columns cannot leave alone. The file also gained one case: a corrective's figures
  sit on its first VAT line only.
- Held as 5b-v, for the adviser's Q9 (now at `2026-11-19-adviser-advances.md:575-578`, not
  `:549-552`) and the owner: the VAT button. D8 asks for the report, not the record. If it is built,
  it uses one code, `advance.vat_not_owed` (neither `advance.nothing_kept` nor
  `advance.vat_already_given_back` exists), the route helper `gated(…, withIssuance)` (there is no
  `gatedIssuance`), records per payment rather than per booking, and does not say "Give back the
  VAT (3,64 €)".
- 5a-i landed, so "Waits for 5a-i on main" is done. 5a-i also records a payment as refunded in
  cash, still moving no money in Waitron, which "5a and 5b move no money" does not mention.

**Waits for** 5a-i on main.

- **Server.** `recordVatGivenBack(tx, deps, { saleIds, authz, personId })` in
  `booking-advance-outcome.ts`: one `vat_given_back` row per kept payment, amount its corrective's VAT;
  `sale.rectify` through `authorizeManager` (`packages/identity/src/manager-login.ts`, RUN `rg`);
  refused `advance.nothing_kept` ("This booking's payment was not kept.") and
  `advance.vat_already_given_back` ("This VAT was already given back."). `POST
  /management-api/bookings/:id/vat-given-back` through `gatedIssuance`; **Give back the VAT (3,64 €)**
  on a kept booking, in `booking-payment-actions.ts`, with its look drawn by lane N, read by lane P
  and approved by the owner first.
- **Workbook.** `AccountantInvoice` (`accountant-export.ts:62-92`, READ) gains `outcome?: { kept:
  Decimal | null; givenBack: Decimal | null; vatOpen: Decimal | null }`, filled from
  `advance_outcomes` by `readAccountantInvoices` on a booking payment's corrective; three columns
  after **Payment on account** (`i18n/accountant-export.ts`): **Kept as compensation**, **Given
  back**, **VAT the customer could ask back**, on the corrective's first line only; empty trailing
  cells are left off as today.
- [ ] **Failing tests:** K1's VAT row 3.64; "a second one refused"; "a booking given back, not kept,
  refused"; workbook K1 kept 40.00 / VAT 3.64, then 0.00; K6's corrective given back 1,000.00; the
  Spanish words; the screen's button. `accountant-export.test.ts` and
  `report-api.accountant-export.test.ts` unedited.
- [ ] Run (fail), implement, run with **codes**, **fiscal**; commit.

### Task 8: docs (each pull request its own part)

- [ ] Guide, English and Spanish: under Bookings in `apps/server/src/guide/*/modules.md` and piece
  4's recording paragraph: no-show, cancel and a payment on a bill left alone (5a-i); Give back and
  Complete (5a-ii); the VAT (5b); in Find a bill's section, emailing a booking payment's corrective
  (5a-i); beside piece 4's `#booking-payment` in `table-service.md`, Refund the difference (5c); the
  workbook's three columns (5b). Backlog A447 (`docs/backlog/fiscal.md`, RUN `rg`): delete what each
  pull request builds.
  _2026-12-21:_ for 5a-ii, read [Piece 5a-ii as cleared](#piece-5a-ii-as-cleared-21-december-2026):
  Refund…, not Give back; no Complete button; K7's booking completes at take-off.
- [ ] `/finish-branch`.

## 5. Should this exist?

1. **Need.** The ask: "Waitron issues the corrective for a no-show's kept deposit by itself, at every
   venue" (the adviser sheet, quoted above). Once landed, a manager's No-show or Cancel files it with
   nothing else to do, at every venue (no setting). Still unavailable: giving back a booking payment
   a bill already took off (Q4). The simplest thing that meets the ask is Tasks 1, 2 (with its delivery), 3 and 4's two
   dialogs: whole credits at No-show or Cancel. The extras, each owner-asked:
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

## 6. Size (first draft; superseded by the table under "Four pull requests")

Product / tests: Task 1 50 / 140; Task 2 140 / 300; Task 3 150 / 320; Task 4 140 / 320; Task 5 230 /
300; Task 6 80 / 220; Task 7 75 / 190; Task 8 ~90 lines of guide. About **865 product and 1,790 test
lines**, plus ~35 generated. One pull request; each task well under 100 tool calls (Tasks 2 and 3,
the largest, each touch three product files).

## 7. Questions for the watcher (answered at the 6 Dec clearance and the 19 Dec plan read)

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
   (no new code; Task 2 tests it); (b) also an **Email** on the booking's payment in the dashboard, a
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
   _2026-12-21:_ (a) no longer applies to a booking whose only payments a bill used: it is
   Completed by itself, so No-show and Cancel no longer apply to it. (a) still holds for a booking
   that also has a payment still waiting
   ([Piece 5a-ii as cleared](#piece-5a-ii-as-cleared-21-december-2026), B).

## 8. In the old plan, no longer true

- "Adds: nothing to the database (piece 4 added `advance_outcomes`)": piece 4 moved it here.
- `record-daily-close.ts:118`: no such file in the tree, and `git log` on that path prints nothing.
- "A seated booking's advance is on the bill": piece 4 cut attaching at seating.
- "the booking lists the corrective with **Print** and **Email**": piece 4 cut both (its Q6).
- "a ticket's corrective is not sent": withdrawn 19 Dec; it is emailed where its ticket was emailed
  (§1, 5a-i).
- `write-path.e2e.test.ts:510`: the huella case is at `:502`. Outcomes `kept_no_show` /
  `kept_on_cancellation` / `agreed_price` and a `method` column are dropped (§3).

## Piece 5a-p: the venue's receipt printer and invoice printer (addition, 20 December 2026; cleared by the watcher 22:53 inside the owner's 21:05 answer)

**Why.** The owner, 20 Dec 21:05 (relayed verbatim by the watcher in `~/waitron-campaign-n/questions.md`,
"WATCHER 2026-12-20 21:05"), choosing "Main printer, automatic": "Main printer, automatic. but we should
have a setting for a receipt printer and an invoice printer for the venue". The watcher's reading: a kept
deposit's corrected receipt (No-show, late Cancel) and Record a payment's receipt print automatically on
the venue's receipt printer when the original wasn't emailed. This closes a gap under the owner's 11 Dec
rule ("any time we issue any type of receipt or invoice we must either print it or email it, by law"):
today a Dashboard booking filing is never printed, and is emailed only when someone presses Email.

**What a person can do once it lands.** A manager picks, once, the venue's receipt printer and its invoice
printer on the Dashboard's Printers page. From then on, recording a booking's payment on the Dashboard
prints its receipt (or full invoice) there, and keeping a no-show's or late cancel's money prints the
corrected receipt (or invoice) there unless the original was emailed, in which case the correction is
emailed as today.

### Reuse search

Searches run on main at 61f95850d7 (read-only helper plus my own reads):
`git grep -n "resolveReceiptPrinter\|resolveInvoicePrinter"`; `git grep` for `venuePrinter`, `mainPrinter`,
`reportPrinter`, `officePrinter`, `default_printer`, `defineSettingsDocument(`; the Dashboard's
`printers-screen.ts`, `device-profiles-screen.ts`, `devices-screen.ts`; `receipt-print.ts`,
`corrective-delivery.ts`, `document-printer-offers.ts`, `staged-invoice-printer.ts`,
`partial-corrective.ts`, `booking-advance.ts`, `printer-delete.ts`, `packages/layouts/src/device-equipment.ts`.

| Found | Use |
| --- | --- |
| No venue-wide printer setting exists anywhere. A Dashboard (job) origin resolves to no printer: `printerLookup`/`readDevicePrinters` return nothing when `origin.source !== "device"` (`receipt-print.ts:92, 213`). | New: the two settings below. |
| Settings documents: `defineSettingsDocument` (`packages/db/src/settings.ts`), e.g. `DAILY_REPORT_MAIL_SETTINGS` (`apps/server/src/daily-report-mail-settings.ts`), stored in the one `settings` table with revision checks. Device profiles already keep printer ids in JSON (`printer_lists`, `packages/db/src/schema/device-profiles.ts:70`). | **Used as it is**: one new settings document, no new table, no migration. |
| Role resolution rules: a choice that is switched off or deleted resolves to none, and "no other printer stands in" (`resolveInvoicePrinter` doc, `receipt-print.ts:183-195`); the invoice choice may name a receipt or an A4 printer (`devices.ts` `invoice_printer_id` comment). | **Used**: the venue's two choices follow the same rules. |
| Printing on a given printer with no device: `enqueueOriginalReceipt(..., printers: PrinterLookup)` with `receiptPrinterLookup(tx, cfg, printer)` (`staged-invoice-printer.ts:143`), and `sendFiledInvoice` for a receipt or A4 printer by id (`corrective-delivery.ts:570-650`); the Dashboard's order reprint already prints with no device (`orders-reprint.ts:45`, `enqueueReceiptCopy`). | **Used as they are**: the venue printer is passed in as a `PrinterLookup` / printer id. No new print path. |
| Delete clears a printer's assignments: `deletePrinter` (`apps/server/src/printer-delete.ts:208`, calling `clearDeletedPrinter` at `:216`) and `deletePagePrinter` (`apps/server/src/page-printers.ts:190`, calling `clearDeletedPagePrinter`); each lists what it removes for the delete dialog (`printer-delete.ts:162`, `page-printers.ts:166`). The two clear helpers live in `packages/layouts`, which cannot import a settings document defined in `apps/server`. | **Extended** in `deletePrinter` and `deletePagePrinter` themselves: each also clears the venue's choice naming that printer and adds it to its delete list (CLAUDE.md §3: a deleted printer comes back with "none of its assignments"). |
| A2011 part 3g plans "the department's receipt printer, a setting that does not exist yet" (`docs/backlog/fiscal.md:16-20`), and A2011 lists "the receipt of a booking payment recorded on the dashboard" as a gap. | **Not used and not changed**: whether the venue printer later takes A2011's documents is A2011's question (watcher 22:53, answer 3). This PR removes only the booking-payment gap from A2011's list, since it closes it. |
| "Could not print" is already recorded: `recordReceiptUndelivered` / `recordUndeliveredUnlessPrintable` (`apps/server/src/receipt-undelivered.ts:17-52`) list the document as not delivered on the Dashboard; a switched-off printer holds a queued job until it is back on. | **Used** for "none set". |
| Printer pickers: `wt-combobox` with `pagePrinterChoices` / `printerChoiceDetail` (`apps/dashboard/src/i18n/domain.ts:341, 361`), as on Devices (`devices-screen.ts:2255`) and device profiles (`widgets/device-profile-equipment.ts:223`). | **Used as they are** for the two pickers. |
| Permission to choose printers: device printer choices and printer add/edit/delete need `hardware.manage` (`device-api.ts:194-198`, `print-printers-routes.ts`). | **Used**: the same permission. |
| The Dashboard's browser-local "last printer" (`apps/dashboard/src/document-printer-preference.ts`), used by order reprint. | **Not used**: it lives in one browser, and the owner asked for a venue setting. Not changed by this addition. |
| A failed or held print job is already shown on the Printers page and alerted by the print queue. | **Used**: nothing new for a queued job that does not print. |

### What changes

1. **Server, the setting.** A settings document `venue_printers` (version 1, `transfers: false`, since a
   configuration transfer gives printers new ids, `packages/provisioning/src/configuration-transfer.ts:937`,
   and settings documents travel without id rewriting, `settings-transfer.ts:28-43`) holding `receiptPrinterId` and `invoicePrinterId`, each a printer id
   or null; default both null. `GET` and `PUT /management-api/venue-printers` (revision-checked like the
   other settings documents), `hardware.manage`. Saving refuses a receipt choice that is not an active
   receipt printer, and an invoice choice that is not an active receipt or A4 printer (the existing printer
   codes where one fits; a new code only if none does).
2. **Server, reading it.** (21 Dec, 5a-p review: now one `readVenuePrinters(tx)` read, handed down.)
   `venueReceiptPrinter(tx)` and `venueInvoicePrinter(tx)` in a new
   `apps/server/src/venue-printers.ts` (`receipt-print.ts` is at 995 of its 1,000 lines): the chosen
   printer when it is not deleted, switched off included (a job queued on a switched-off printer waits
   until it is back on, as `queueOriginal` and `recordUndeliveredUnlessPrintable` do), else none.
   Deleting a printer clears it from the venue's choices in the same transaction, in `deletePrinter`
   (`printer-delete.ts:216`) and `deletePagePrinter` (`page-printers.ts:190`), each also adding a
   venue-choice item to its delete list so the delete dialog says it removes it.
3. **Record a payment (Dashboard).** After `issueBookingAdvance` files the payment, it prints the receipt on
   the venue's receipt printer, or a full invoice on the venue's invoice printer, in the same transaction
   inside `optionalDocument` (a savepoint), so a print step that throws leaves the filing committed (the
   print job is an outbox row, so a printer that is off never stops the recording; CLAUDE.md §5).
   Consequence on main's existing code, from reading `invoice-delivery.ts:111-131, 218-225`: the row's
   Email refuses (`invoice_delivery.active`) while that print job waits, and once printed an email goes
   as a copy (`duplicate: true`). See question 1. Email stays the
   row's Email button, as today.
   _2026-12-22 (A2011): staff now choose a printer or an email address in the window; the venue's printer is only where the list starts._
4. **No-show and Cancel, Keep (Dashboard).** The corrected receipt or invoice (`deliverPartialCorrective`
   on the 5a-i branch) is emailed when the original was emailed, exactly as 5a-i does; otherwise it prints
   on the venue's receipt printer (a receipt) or invoice printer (a full invoice). Cash refund's
   correction changes the same way, since `creditBookingAdvances` files both through `creditToZero`. A
   full invoice's correction with no device: `defaultCorrectiveWay` (branch `corrective-delivery.ts:211`)
   returns the venue's invoice printer where it now returns null (an emailed original still goes by
   email).
5. **What the dialogs say.** The 5a-i quiet line under the money sentence, today "The guest is emailed a
   corrected receipt." or "The corrected receipt is in Find a bill on the till.", gains "The corrected
   receipt prints on {printer}." (a full invoice: "The corrected invoice prints on {printer}.") when it
   will print. With several waiting payments that go different ways, one line per way, email and Find a bill
   included (21 Dec: 5a-i showed the emailed line only when every one was emailed; 5a-p replaces that). When the same kind
   of document is in more than one line, the printing and Find a bill lines start with "A" ("A corrected receipt prints on
   {printer}.", "A corrected receipt is in Find a bill on the till.") (21 Dec, lane P's read 1 of #6674). _Changed 21 Dec 2026 (owner, 17:54): the Find a bill line is gone and the emailed line takes the "A" form too; see item 3 of the dialogs above._ The bookings read's `correctiveGoes` (typed in
   `packages/module/src/booking-seats.ts:42`) gains `"print"` with the printer's name, and the read
   refreshes when the venue choice changes (live subscription). Lane P pictures the changed line.
6. **When none is set** (or the chosen printer is deleted): nothing prints. The receipt or correction is
   recorded as not delivered (`recordReceiptUndelivered`, `receipt-undelivered.ts:17`), so the Dashboard
   lists it until it is printed or emailed; a full invoice's is recorded as unsent by `sendFiledInvoice`.
   The No-show/Cancel quiet line keeps "The corrected receipt is in Find a bill on the till." when no other line names a
   receipt (_changed 21 Dec 2026, owner, 17:54: no line at all_); Record a
   payment shows nothing new. Nothing refuses the recording or the Keep. (See question 2.)
   _2026-12-22 (A2011): for Record a payment, with none set staff still choose any switched-on printer or email; only with neither is the document recorded as not delivered._
7. **The Printers page (look change, needs a drawing first).** On the Printers tab, above the list, a small
   box "Venue printers", a new widget file (`printers-screen.ts` is at 5,234 of its 5,250-line cap), with
   two pickers, Receipt printer and Invoice printer, each with
   "None" first, then the active printers that fit (invoice: receipt and A4 printers). Lane P shapes it
   against the approved Printers frames (`mockups/2026-12-01-printers/` p1–p9, approved 1 Dec; p1's
   columns 5 Dec) and the owner approves the picture before it is built. A printer's window (`p8`) adds
   "Dashboard receipts" / "Dashboard invoices" to its Prints section when it is the venue's choice.

**Current design:** the Printers page frames above (DESIGN.md "Current drawings", Printers entry) and the
5a-i dialogs (drawing 2 with the owner's 20 Dec 20:08 and 21:07 answers). **Pieces used:** `wt-combobox`
with `pagePrinterChoices`/`printerChoiceDetail` for the pickers; the page's existing section/box styles
(lane P to name the exact one); the 5a-i quiet line for the sentence. No new shared piece.

**Not changed:** the Dashboard's other filings with no device and the till paths A2011 traces (they stay
under A2011, which may adopt this setting later; see question 3); device and device-profile printer roles; the order reprint dialog's
browser-local choice; Dashboard report prints (they keep their per-press printer choice).

### Tests (each property at its owner)
- Settings document parse and the route's refusals (inactive, deleted, wrong kind, `hardware.manage`).
- `venueReceiptPrinter` / `venueInvoicePrinter`: chosen, switched off, deleted, unset.
- Printer delete clears the venue choice (in the existing delete tests).
- Record a payment: a receipt queues one print job on the venue's receipt printer; a full invoice on the
  invoice printer (A4 and receipt kinds); unset queues none. Golden huella and `inmutabilidad` unedited.
- Keep: original emailed → emailed, no print job; not emailed → one print job on the venue printer; unset
  → none. The `correctiveGoes` read gives `"print"` with the name.
- The Printers page pickers (browser test) and the quiet line's sentences.
- A print step that throws leaves the payment filed and no print job; no `drawer` job is queued, even on a
  venue printer with a drawer.
- Email after the automatic print: refused while the job waits; sent as a copy once printed.
- Cash refund's correction prints like Keep's; a full invoice's Keep goes to an A4 and to a receipt-kind
  invoice printer.
- None set: the receipt or correction is listed as not delivered.
- The delete dialog's list names the venue choice, for both `deletePrinter` and `deletePagePrinter`.

### Pull request

Its own pull request, 5a-p, after #6482 (5a-i) is on main: it changes 5a-i's quiet line and Keep path, and
#6482 is already large (106 files). Fiscal-adjacent (it prints filed documents; it files nothing new), so the
owner lands it. The Printers page part waits for the owner's OK on lane P's drawing; the server part can be
built meanwhile.

Land-check:
product: 500-800
tests: 700-1100
files:
- apps/server/src/*
- apps/dashboard/src/*
- packages/bookings/src/*
- packages/module/src/*
- packages/layouts/src/*
- packages/db/src/*
- docs/*
- DESIGN.md

### Questions for the watcher / owner
1. **Record a payment prints every time a venue receipt printer is set**, since its receipt has not been
   emailed at that moment (Email is pressed later on the row). Because of that, the row's Email button
   refuses while that print waits (e.g. printer offline), and once printed the guest's email arrives
   marked as a copy. Accept (recommended), or add an email box to Record a payment and print only when it
   is left empty (bigger, and a new field on an approved dialog)?
2. **None set:** nothing prints, nothing refuses, and the receipt or correction is listed as not delivered
   on the Dashboard until printed or emailed (recommended), or Record a payment and Keep refuse until a
   venue printer is set?
3. **Is the venue's receipt printer also where other documents with no printer of their own go later**
   (a till that cannot print, the end-of-day close, an unpaid departure, which A2011 planned to give a
   per-department printer)? Recommended: yes, one venue setting, adopted by A2011 later, not in this PR.
4. **Where:** the Printers tab of the Printers page (recommended, beside the printers it names), or Venue
   settings' Venue tab.

For the watcher (process, not the owner's): 5a-p as its own PR after #6482 (recommended), or folded into
#6482.

Plan read (fresh context, 20 Dec 22:5x): CHANGE, 11 edits, all taken.

### Answers (watcher 2026-12-20 22:53, cleared inside the owner's 21:05 answer)
1. Accepted: Record a payment prints every time a venue receipt printer is set; Email's refusal while the print waits and the copy mark afterwards are fine; no email box.
   _2026-12-22 (A2011): staff now choose a printer or an email address in the window; the venue's printer is only where the list starts._
2. None set: nothing prints, nothing refuses; listed as not delivered. Never block taking a deposit on a missing setting.
   _2026-12-22 (A2011): for Record a payment, with none set staff still choose any switched-on printer or email; only with neither is the document recorded as not delivered._
3. Not in this PR. Written into A2011's ledger (`~/waitron-campaign-l/item-a2011-ledger.md`) as an open point, no promise.
4. The Printers page's Printers tab, beside the printers. Lane P draws it first.
5. 5a-p is its own PR after #6482.
