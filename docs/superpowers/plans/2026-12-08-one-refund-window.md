# One refund window: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Status: plan, 8 December 2026, written in the owner's session from the approved spec. Read once by a
fresh-context reviewer on 8 December; every finding is folded in (§11 says where). The watcher's
sixteen changes of 8 December are folded in, and the watcher cleared the plan on 8 December at 17:46
with the changes of 17:46, 18:03 and 18:07, also folded in (§12 says where). §5 says who lands each
pull request: the owner lands every one that files or deletes a filing path, lane L the rest once
their review wave and CI pass. Changed by the owner on 14 December 2026 (spec O19): §0 says how.

**Goal:** staff fix a closed bill by reopening it (one corrected receipt per reopening, chosen by
Waitron) and settle the money from one refund window, reached the same way everywhere, in either
order; the bill closes by itself when its money is right (O19).

**Architecture:** permissions first, then Reopen on the box, then Reopen on the till, then the money
window (box, till, then deleting the old receipt refund window), then advances in the window. Each
PR deletes what it replaces. The box files at most one corrective per reopening through core's one
entry point, `recordCorrection`, which already chooses substitution or differences.

**Tech stack:** TypeScript, Node, SQLite through drizzle (`packages/db`), Lit web components
(`apps/till`, `packages/ui`), Vitest (browser mode for the till and `packages/ui`).

**Spec:** [2026-12-08-one-refund-window-design.md](../specs/2026-12-08-one-refund-window-design.md)
(owner-approved 8 December 2026: model, drawings and text). Read it whole before any task; section
numbers below (§2.1, O7, frame 4) are the spec's.

"Read" below means the plan's author read the code at main `6b9c21aebf`; "ran" means a probe in a
throwaway worktree, reported in §10. Line numbers are main `6b9c21aebf`.

## 0. Owner change, 14 December 2026 (spec O19)

The owner, on seeing #6033: "surely payments should be allowed on a reopened bill, because and
refunds. […] They shouldn't have to think, oh, I need to close it, and then that will issue the
corrective, and then we'll do the next step. It should be, oh, I'm reopening it and issuing it to a
different client, done. And the closing and issuing of a new receipt or invoice happens
automatically." The whole quote and the rule are spec O19 and §2.3. In short: Pay, Refund and Keep
as tip work on a reopened bill; it closes by itself when it is **settled** (nothing under way, no
dish waiting to be sent, kept money equal to its total as it stands) after a payment, refund, tip,
payment move or edit; Change customer and Make it a full invoice close it at once; left unchanged it
closes when the till that reopened it leaves it; otherwise Print, Email or the day close.

**Reuse search** (lane rule 6), at #6033's head `2ade55fa5d` and 4a-i's `8f6117f5c8`, which 2c-i
builds on. Line numbers in this section, the refusal table's 2c-i rows and Tasks 2c.1–2c.2 are
4a-i's head (plan read, 14 Dec):

- `rg -n "issueIfFullyPaid\(|issueWhenFullyPaid\(" apps/server/src -g '!*.test.ts'`: every edit,
  payment, tip and move, and every refund of a payment no tender names, already calls the settle
  check, `readyToIssue` (`apps/server/src/bill-payment-settlement.ts`), which #6033 makes answer
  "not yet" for a reopened bill (`:283`). **Extended:** `readyToIssue` stays a read and keeps that
  answer; its caller `issueOrSettleWhenFullyPaid` (`:375`) gains the settle close for a reopened
  bill before it (watcher, 14 Dec). **Not every refund calls it** (plan read, 14 Dec): a refund of
  a payment a tender names (every payment on a bill that was settled before it was reopened,
  `refundParentOf`, `refund-parent.ts:9-15`) goes through the tender, and neither of its two
  completions runs the settle check: `refundPayment`'s tender branch returns at once
  (`bill-refunds.ts:385-413`; only the payment branch calls it, `:480`), and a card refund
  completing later calls it only for a refund that names a bill payment
  (`tender-refund-sends.ts:327-328`). Task 2c.2 adds it to both. Removing a bill-level discount
  (`apps/server/src/bill-discounts-api.ts`, the delete route at `:69`) calls no settle check:
  Task 2c.2 adds one. Giving one goes through `adjustments-api.ts`, which already calls it
  (`:268`).
- `closeReopenedBill`, `printClosedBill`, `emailClosedBill` (`apps/server/src/bill-reopen-close.ts`,
  PR 2a-ii-c). **Used:** a settle close files what `changeSinceLastClose` finds and
  records `printed`, `emailed` or `unchanged`, so `bill_reopenings.closed_how` keeps its five values
  and there is no migration. `printClosedBill`'s `receipt.no_printer` refusal is skipped for a
  settle close (money has moved; spec §2.3).
- `keptCentsSql` and `closedBillMoney` (`apps/server/src/closed-bill-money.ts:27-74`, 4a-i): they
  read by sale, not by status, and count refunds through a tender once completed. **Used** for what
  a reopened bill has kept, compared with `due` (the live total less its advances), not `meal`:
  `keptCentsSql` leaves an advance's money out (`:24-25`), and `readBillFigures`
  (`apps/server/src/bill-payment-rows.ts:392-419`) gives both. A pending refund still counts as
  kept, so "nothing under way" is read separately (Task 2c.1).
- **Not used on a reopened bill** (plan read, 14 Dec): the open bill's money reads see only refunds
  that name a bill payment, never one through a tender: `completedRefundsOf`
  (`bill-payment-money.ts:42-63`) and so `readHeld`, `fundsOf` and `readBillExcess`
  (`bill-payment-rows.ts:180-198`); `readPaymentsAndRefunds` (`:131-152`); and
  `refuseRefundInProgress` (`working-order-edit-state.ts:241-255`) and so
  `refusePaymentInFlight` (`:263-269`). A reopened bill has status `open`, so today it takes those
  paths (`bill-refunds.ts:364-376`, `bill-overpaid.ts:113`). Task 2c.1 reads its money through
  `keptCentsSql` instead.
- 4a-i's `refuseTenderRefundInProgress` (`apps/server/src/settled-bill-payable.ts:59-71`). **Used:**
  its join is what `refuseRefundInProgress` gains (Task 2c.1).
- 4a-i's Pay on a settled bill that owes (`apps/server/src/settled-bill-payable.ts`, a received
  payment that no tender names). **Extended** to a reopened bill; the database already refuses a
  tender or a settlement on a reopened bill's sale (`tenders_reject_reopened_bill`,
  `sale_settlements_reject_reopened_bill`, `packages/db/triggers/core.sql`).
- 4a-i's refund route (`refundPayment`, `refundParentOf`, `apps/server/src/refund-parent.ts`) and
  `keepOverpaidAsTip` (`apps/server/src/bill-overpaid.ts`). **Extended:** their `bill.reopened`
  refusals removed, their overpaid limit read from the reopened bill's money, and the tender
  branch's settle check added (Tasks 2c.1, 2c.2).
- `cfg.clockUnconfirmed` (`apps/server/src/trading-context.ts:20-23`; live, it is boot's
  `startClockHolds`, `boot.ts:2387`) and `clockUnusableAt` (`apps/server/src/clock-unusable.ts:6-17`),
  used together by `clockStopsRefund` (`tender-refund-sends.ts:110-122`). **Used** for "may the box
  file now?" (Task 2c.2). Nothing in `packages/fiscal-verifactu` changes: the start's wait is not
  in the seat's `refuseUntilRecordable` (`clock-behind.ts:20-25` checks only the 28-10-2024 floor)
  but in the server's wrapper round the seat, `gateSeatOnStartClock`
  (`apps/server/src/start-clock-gate.ts:29-45`).
- `withRecoverableWrite` (`packages/db/src/recoverable-write.ts:8-27`), as `cancelCompletingBill`
  uses it (`line-cancel-api.ts:91-129`), and core's `recordIncidentOnce`
  (`packages/core/src/incidents.ts:135`), as `withIssuanceTransaction` uses it (`:30-60`).
  **Used** to run the settle close so a refusal keeps the money (Task 2c.2).
- `newestDocumentsOf` (`apps/server/src/receipt-version.ts`, as `readPartyBillReopen` uses it,
  `party-bill-reopen.ts:50-53`), `invoice_deliveries.recipient` and `print_jobs.sale_id` ("the sale
  a till receipt prints, original or duplicate"). **Used** for where the corrected receipt goes
  (Task 2c.2). `howSent` (`party-bill-reopen.ts:111-120`) is **not used** for it: it answers
  `emailed` whenever a non-failed email exists, printed or not, and gives no address; it stays as
  the till's label.
- `readEmailNow` (`apps/server/src/corrective-delivery.ts:272-282`: whether this box can email
  that document now, a failed read counting as no). **Used** before emailing, so a settle close
  never meets `invoice_delivery.email_unavailable`. The give-back form's `defaultCorrectiveWay`
  (`:205-231`) is **not used**: it serves corrective full invoices only (`full_corrective`,
  `:73`) and emails whenever the last one was emailed.
- `changeCustomer` (`apps/server/src/customer-change.ts`), Make it a full invoice
  (`apps/server/src/full-invoice-reissue-api.ts`), `recordUnpaidDeparture` and 4a-i's
  `leaveSettledUnpaid` (`apps/server/src/settled-departure.ts`). **Used as they are**, after the
  close.
- Till: the open bill's Pay (`#paySection`, `till-table-order-screen.ts`) and the 2 December pair
  (`overpaidActions`, `apps/till/src/screens/bill-money-notice.ts`). **Used as they are** for frame 2.
- Task 3.0's read-only pricing (#6033's plan text): **not needed by 2c**, whose settle close
  compares money first and lets the close's own computation decide what to file. Whether 3-i-a still
  needs it is point 5 below.

**#6033's `bill.reopened` refusals** (lines at `2ade55fa5d`, except the first four rows, at 4a-i's
`8f6117f5c8`, which 2c-i builds on). "Goes" means the PR named lifts it
together with what replaces it, test-first, each flipped test named under "Changed test checks".

| Refusal | Where | What | Stays or goes |
| --- | --- | --- | --- |
| settle check | `bill-payment-settlement.ts:283` (`readyToIssue`) | a reopened bill never issues | stays: a read; 2c-i runs the settle close in `issueOrSettleWhenFullyPaid` before it |
| take a payment | `bill-payments.ts:171` (`requirePayableBill`) | Pay | goes, 2c-i |
| give money back | `bill-refunds.ts:354` (`refundPayment`) | Refund | goes, 2c-i |
| keep as tip | `bill-overpaid.ts:102` (`keepOverpaidAsTip`) | Keep as tip | goes, 2c-i |
| change customer | `customer-change.ts:110` (`standingRefusal`) | Change customer, read and press | goes, 2c-ii: closes, then changes |
| make a full invoice | `full-invoice-reissue-api.ts:81` (`admit`) | Make it a full invoice | goes, 2c-ii: closes, then reissues |
| walk-out, one bill | `unpaid-departure.ts:101` (`recordUnpaidDeparture`) | Record unpaid departure | goes, 2c-ii: closes, then records |
| Pay for items | `pay-for-items.ts:490` (`itemsMove`) | dishes paid on a new bill | goes, 2b-i-b: needs Task 2b.1's split order |
| old refund window | `give-back.ts:450` (`giveBack`) | "What is the refund for?" | stays: files its own correction; deleted in 4c-ii |
| merge | `bill-actions.ts:139` (`mergeBills`) | whole bill | stays |
| move to a table | `move-bill.ts:226` (`moveBillOnce`) | whole bill | stays: the database pins a reopened bill's party |
| delete | `bill-close.ts:33` (`closeEmptyBill`), `working-order-held-write.ts:356` (`abandonHeldOrder`) | whole bill | stays |
| cancel a Counter order | `working-order-counter.ts:388` (`lockPlacedOrder`) | whole bill, files its own correction | stays |
| invoice choice, receipt language | `working-order-invoice.ts:218` (`readChoiceChangeableOrder`) | the open bill's own choice | stays: invoice type and customer are pinned; the customer changes through Change customer |
| issue an unpaid invoice | `working-order-invoice.ts:463` (`issueUnpaidInvoice`) | a second receipt | stays: a reopened bill closes through the close |
| Pay later | `deferred-close.ts:277` | issues an unpaid invoice | stays |
| table actions | `table-actions.ts:138` (`moveGuests` across zones), `:272` (`combineParties`), `:412` (`splitTable`), `:556` (`refuseUnsplittableBill`) | whole table | stays |
| Finish, party walk-out | `party-close.ts:129` (`closeParty`, an emptied reopened bill) | whole party | stays (A2369 PR 2: Finish table closes the bill first) |
| copied bill's answer | `copied-bill-answer.ts:57`, `:115` | restore question | stays (2b-i's restore-mark rule) |
| take a booking's payment off | `booking-advance-take-off.ts:118` | corrects the receipt the reopening holds | stays |
| put right a refused invoice | `packages/fiscal-verifactu/src/record-remedy-corrective.ts:184` | the same | stays |

Already on main and staying: Print the bill's route (`meal-end.ts`; the till closes through
close-reopened), Close without paying (`close-without-paying.ts:352`), Reopen of a reopened bill
(`bill-reopen.ts:110`).

**Effect on each pull request.**

- **2a-iii (#6033): lands as built** (point 1, with the owner). Its refusals that go stay until 2c-i, 2c-ii or 2b-i builds what
  replaces them: lifting them now would let today's open-bill Pay and refund code run on a reopened
  bill whose money it does not read right (read, not run: the open-bill refund route would record a
  refund whose parent is the payment although a tender names it, which 4a-i's `keptCentsSql` does
  not count), and nothing would close the bill. No till
  control reaches a reopened bill before 3-i-a. One plan-text change in #6033: Task 3.1's "To decide
  here" paragraph becomes a pointer to Task 2c.1, which decides it.
- **4a-i: no change.** It keeps its `bill.reopened` refusal in `refundPayment`; 2c-i removes it.
  `closedBillMoney` must keep reading by sale whatever the bill's status, as it does.
- **2c, new (box), as two pull requests (watcher, 14 Dec).** **2c-i** (Tasks 2c.1 and 2c.2): money
  on a reopened bill, and it closes by itself; after #6033 and 4a-i land, before 4a-ii, 2b-i and
  3-i-a; code ~400, tests ~700 (plan read, 14 Dec). **2c-ii** (Task 2c.3): Change customer, Make it a full invoice and a
  walk-out close a reopened bill first; after 2c-i, and the `admitReissue` check (Task 2c.3); code ~150, tests ~200. No migration in either. The owner lands
  both: they change when a correction is filed.
- **4a-ii:** Task 4a.3's move runs the settle check on both bills; a reopened one closes when the
  move settles it.
- **Task 2b.2's own pull request, PR 2b-i-b** (moved out of 2b-i, watcher, 20 December 07:07): it
  also lifts Pay for items' refusal on a reopened bill (about 310 production and 1,010 test lines).
- **2b-ii: no change.** The day close (Task 2b.3) and Finish's one press (Task 2b.4, O17; built in #6496) stand.
- **3-i-a:** after 2c-i and lane P's redrawn frames 2 and 2b, approved by the owner. Task 3.4 is
  rewritten (frame 2's Pay and pair; Print and Email in the ⋮; the notice's words; leaving closes an
  unchanged reopened bill). +~150 code, +~200 tests.
  Two points left by 2c-i (16 Dec): goodwill on a bill that was reopened and had a dish added filed no
  correction, fixed in a pull request of its own landed before this one (watcher, 16 Dec 00:29),
  which hands this part three points (§7, the 2026-12-16 note); and `GET /api/sales/:id` still answers a reopened bill's first receipt, and
  the Paid screen reads it after a reader card or a lost answer; closing as a deferred payment needs
  its `newestVersion`. Check too that the Paid window opens on the invoice for a full invoice whose customer was
  corrected after a reopening: the payment's answer is then the new invoice, an R4.
- **3-i-b:** Task 3.7's reopened Counter order shows the same money. +~30 lines.
- **4b-i:** the refund window opened from a reopened bill's Overpaid is frame 4 from Overpaid. No
  size change.
- **3-ii, 4b-ii, 4b-iii, 4c-i, 4c-ii: no change.**
- **5:** an advance can be refunded while its bill is reopened, as any payment can (O19; corrected
  16 Dec, watcher 10:04 and 10:57). Lane F's overpaid PR 3 rewrite builds that refund, and the
  **Paid in advance** row in its first PR; until it lands the box still refuses it with
  `advance.taken_off_final_invoice`. The bill still closes only once its money is right (§7).

### Task 2c.1: the money on a reopened bill

**Files:** `apps/server/src/bill-payments.ts` (`requirePayableBill`, `:171`: a reopened bill is
payable for what it owes; the payment is received and no tender names it, as 4a-i's settled branch),
`apps/server/src/bill-refunds.ts`, `apps/server/src/bill-overpaid.ts`, `apps/server/src/bill-balance.ts`,
the party read's money (`apps/server/src/party-bill-reopen.ts`) and
`apps/server/src/working-order-edit-state.ts` (`refuseRefundInProgress`); new
`apps/server/src/reopened-bill-money.ts` (`reopenedBillMoney(tx, billIds)`: `due` from
`readBillFigures`, kept by `keptCentsSql`, owed or overpaid as `due` less kept). Tests:
`reopened-bill-money.test.ts`, `bill-payments-api.test.ts`, `settled-bill-refunds.test.ts`,
`bill-overpaid.test.ts`, `working-order-edit-state.test.ts`.

- **Every money read on a reopened bill goes through `reopenedBillMoney`** (plan read, 14 Dec):
  Pay's owed, Refund's overpaid limit (`refundPayment`, today `readBillExcess` at
  `bill-refunds.ts:368-376` for an open bill), Keep as tip's excess (`bill-overpaid.ts:113`),
  `bill-balance.ts` and the party read. The open bill's reads (§0) never see a refund through a
  tender, so on a €60 bill paid by two €30 cards, settled, then reopened with a €9.50 discount,
  they would let €9.50 go back to each card.
- **Nothing under way includes refunds through a tender.** `refuseRefundInProgress`
  (`working-order-edit-state.ts:241-255`) also refuses a pending refund through the tender one of
  the bills' payments became, with `refuseTenderRefundInProgress`'s join
  (`settled-bill-payable.ts:63-69`). Through `refusePaymentInFlight` that covers every line edit,
  the discount remove route (`bill-discounts-api.ts:159`), Refund and Keep as tip on a reopened
  bill. Before changing it, trace its callers (`rg -n "refuseRefundInProgress\(|refusePaymentInFlight\("
  apps/server/src -g '!*.test.ts'`, 34 lines at 4a-i's head) and name in the PR any whose answer
  changes for a bill that is not reopened. The settle close's own "nothing under way" (Task 2c.2)
  reads the same.
- [ ] **Failing tests:** a €30 bill paid by card, reopened, a €6.50 dish added → the read owes
  €6.50; Pay €6.50 cash → received, no tender written. A €30 card-paid bill reopened with a €9.50
  discount → the read is €9.50 overpaid; Refund €9.50 to the card → a refund of that card's tender
  reaches the provider; Keep as tip on a reopened bill whose card payment has no tender → kept.
  Keep as tip on a reopened bill whose card payment has a tender (settled before it was reopened)
  → `bill.tip_needs_card`, as frame 3 says (`bill-overpaid.ts:127-155` passes over tendered
  payments; _2026-12-22: #6723 deleted this refusal, and the tip is kept_). Two cards: a €60 bill paid €30 + €30, settled, reopened with a €9.50 discount; Refund
  the €9.50 overpaid to card A, pending at the provider → the same refund to card B is refused
  `bill.refund_in_progress`; once A completes → B is refused `bill.overpaid_changed`. A line edit
  while a refund through a tender is pending → `bill.refund_in_progress`. A €72 meal with a €20
  advance taken off and €52 by card, reopened → the read owes nothing. A bill closed by a refund
  (Task 2c.2) and reopened a second time → the read owes and is overpaid nothing. Each of the four
  presses #6033 refused now passes its own refusal (the flipped tests named).

### Task 2c.2: the settle close

**Files:** `apps/server/src/bill-payment-settlement.ts` (`issueOrSettleWhenFullyPaid`, `:375`, not
`readyToIssue`, which stays a read: for a reopened bill it runs the settle close when the bill is
settled, spec §2.3, and returns), `apps/server/src/bill-refunds.ts` (`refundPayment`'s tender
branch, `:400-410`), `apps/server/src/tender-refund-sends.ts` (after a completed outcome,
`:327-328`), `apps/server/src/bill-discounts-api.ts` (removing a bill-level discount on a reopened
bill runs the settle check; the route moves from `withTransaction`, `:90`, to
`withIssuanceTransaction`, as the close route uses), `apps/server/src/bill-reopen-close.ts`
(`closeSettledReopenedBill`: `closeReopenedBill` with `unchanged` when nothing changed, else
`printed` or `emailed` by the rule below, then `printClosedBill` or `emailClosedBill`; never refuses
for a missing printer or email) and `apps/server/src/party-bill-reopen.ts` (the read below). Trace
how a captured card payment's completion treats `requireEconomicWrite` today and follow it, as
Task 2b.1 says. Tests: `bill-reopen-settle.test.ts`, `settled-bill-refunds.test.ts`,
`tender-refund-sends.test.ts`.

- **Refunds through a tender run the settle check** (plan read, 14 Dec). When the bill is
  reopened: `refundPayment` calls it after a refund through a tender completes at once (cash, or a
  hand-keyed card), as its payment branch does (`bill-refunds.ts:479-483`); and a card refund
  through a tender that completes later calls it too, finding the bill through the tender's
  payment, at the till that asked (`storedDeviceOrigin(refund)`), as `issueAfterBillRefund` does
  for a refund of a bill payment (`tender-refund-sends.ts:338-357`).
- **Check first that the box may file** (watcher, 14 Dec; plan read, 14 Dec):
  `cfg.clockUnconfirmed?.() === true || clockUnusableAt(deps.backend, deps.clock.now())`, as
  `clockStopsRefund` asks (`tender-refund-sends.ts:120-121`). When the box may not file, the settle
  close writes nothing: the bill stays reopened and the money is kept. Nothing changes in
  `packages/fiscal-verifactu`: `refuseUntilRecordable` there checks only the 28-10-2024 floor; the
  start's wait is `gateSeatOnStartClock` (`start-clock-gate.ts:29-45`), the wrapper that makes
  `closeReopenedBill`'s own check (`bill-reopen-close.ts:54`) throw `clock.unconfirmed`. A card
  captured during the wait is therefore kept received on the reopened bill rather than rolled back
  to pending as on an open bill (`afterCardCharged`, `bill-payment-failures.ts:9-31`): on an open
  bill the payment and its receipt are one write, while on a reopened bill the payment files
  nothing, so there is nothing to retry. The bill closes at the next press on it or at the day
  close (2b-ii); until 2b-ii lands, only the next press.
- **A refusal keeps the money** (plan read, 14 Dec). The close runs inside `withRecoverableWrite`
  (`packages/db/src/recoverable-write.ts:8-27`), so any refusal from it (the seat's
  `IssuanceRefusedError`, a `sale.correction_*` refusal from `recordCorrection`, a refusal from
  printing or email) undoes only the close: the bill stays reopened, the payment or refund stands,
  and the box logs the code. It absorbs only an `AppError` that is neither `storage.*` nor a full
  disk, as `movedItemsBack` does (`bill-payment-settlement.ts:920-929`); anything else escapes and
  refuses the whole press as today. An absorbed `IssuanceRefusal` (core, `incidents.ts:17`) records
  its incident with `recordIncidentOnce` in the same transaction once the savepoint has rolled back,
  since `withIssuanceTransaction` records one only when the refusal escapes it (`incidents.ts:30-60`).
  The clock check above still runs first, so the usual wait writes nothing at all.
  _2026-12-24 (A2011): a failure to queue the correction's print no longer undoes the close, unless it
  ended the whole transaction: the close stands and the correction is listed as not delivered
  (`closeAndDeliverReopenedBill`, which no longer calls `printClosedBill`). A refusal from email still
  undoes only the close._
- **What it returns.** A settle close answers `{ invoice: null, figures }`, the figures read after
  the close; the corrected receipt is printed or emailed by the close itself. Check each caller
  that reads `invoice` (`bill-payments.ts:377`, `:639`, `:895`, and `issueWhenFullyPaid`'s
  `justSettled`, `bill-payment-settlement.ts:235-238`) still answers right for a reopened bill
  closed this way, with a test for any that does not.
- **Same holds as `readyToIssue`.** A copied bill not yet answered after a restore keeps its hold
  unless a payment is under way (`readyToIssue`, `:281`); a guest's bill request clears when a
  settle close settles the bill, as `:386-390` does for a settled bill; and `beforeClosing`
  (`line-cancel-api.ts:111`) is called before the close, outside its savepoint, so a cancel that
  would close a reopened bill asks first, as on an open bill. Unlike `readyToIssue` with money
  moved (`:303-308`), a dish waiting to be sent always holds the close (spec §2.3).
- **Where the corrected receipt goes** (spec §2.3; plan read, 14 Dec). Emailed when the bill's
  newest document (`newestDocumentsOf`) has an email delivery that did not fail and no `print_jobs`
  row names it (`sale_id`, original or duplicate); to that delivery's `recipient`, the newest such
  delivery when there are several; the email's request key is the reopening's id, so a replay finds
  it. Otherwise printed at the receipt printer of the till where it settled, as Print
  the bill prints it. When `readEmailNow` answers that this box cannot email it now, it prints
  instead. With no receipt printer either, the bill still closes and the corrected receipt goes
  nowhere: A2011's open gap (spec §2.3). The settle close does not assert the till's `print-receipt`:
  only the close route's own Print and Email presses do (`bill-reopen-api.ts:97-100`), and
  `printClosedBill` asks only for a receipt printer (`bill-reopen-close.ts:113-114`).
  _2026-12-20 (A2011): a settle close prints only where `correctiveReceiptPrints` says the till may
  print receipts and has a receipt printer; otherwise its correction is listed as not delivered
  (`closeSettledReopenedBill`)._
- **Nothing changed, nothing printed** (watcher, 14 Dec). A settle close that files nothing closes
  `unchanged` and calls neither `printClosedBill` nor `emailClosedBill`: with no correction,
  `printClosedBill` reprints the old receipts (`bill-reopen-close.ts:98-111`).

- [ ] **Failing tests:** each spec §8.3 O19 case: the discount then refund files one substitution,
  closes `printed`, prints the corrected receipt at the refunding till and leaves the bill `settled`;
  the dish then Pay files one substitution and closes; a placed bill reopened, a dish added, then paid
  in full closes, then settles with tenders; an equal-price swap on a paid bill closes at the swap and
  files one substitution; reopening alone files nothing and stays reopened; an edit leaving it owing
  stays reopened; a refund pending at the provider closes nothing until it completes; a dish waiting
  to be sent holds the close; a bill whose latest receipt was emailed and not printed is emailed to
  that address; a till with no receipt printer still takes the payment and the bill closes; while the
  start waits for its time, a card payment completing that settles the bill is kept (its row
  received) and the bill stays reopened, then closes at the next press, with the test's venue built
  as `clock-unconfirmed-gate.test.ts:862-865` builds it (`backend: gateSeatOnStartClock(…, holds)`
  and `clockUnconfirmed: holds`; with only one, the test passes while the box fails); a bill that
  owed €6.50 before it was reopened, paid €6.50 with nothing else changed, closes `unchanged` and
  prints nothing; a second reopening after a settle close files a second substitution naming the
  first; the golden huella and inmutabilidad tests pass unedited. Also (plan read, 14 Dec): a cash
  refund of a payment a tender names settles a reopened bill and it closes; a card refund through a
  tender that completes in the background closes the bill and prints at the till that asked; a card
  completion whose close is refused by a forced `IssuanceRefusedError` keeps the payment received,
  leaves the bill reopened and records the incident; a card completing while dishes are in an
  unsent basket on the bill leaves it reopened, and sending them closes it; a guest's bill request
  clears when a settle close settles the bill; a bill whose latest receipt was emailed while the box
  cannot email now prints instead; a bill whose latest receipt was both emailed and printed prints;
  removing a bill-level discount that settles a reopened bill closes it.

### Task 2c.3 (PR 2c-ii): customer change, full invoice and walk-out on a reopened bill

The owner accepted two corrections when the customer changes after the dishes did (point 2 below).
Starts with the `admitReissue` check in its tests.

**Files:** `apps/server/src/customer-change.ts` (`standingRefusal` admits a reopened bill;
`changeCustomer` closes it first), the full-invoice reissue route, `apps/server/src/unpaid-departure.ts`
(closes it, then records what it owes). All three send the closing correction by point 3's rule, as
every bill that closes by itself does: emailed when the latest document was emailed and the box can
email now, else printed at the till; the form's delivery governs only the new invoice (watcher,
19 Dec 21:26). Built in #6466, which refuses the press, filing nothing, when the correction can be
neither printed nor emailed. Tests: `customer-change.test.ts`, `full-invoice-reissue-api.test.ts`,
`unpaid-departure.test.ts`.
_2026-12-24 (A2011; watcher, 23 Dec 09:52, applying the owner's 22 Dec 17:38 answer on payments and
refunds): none of the three refuses for that any more. The correction is emailed, else printed, else
listed as not delivered (`closeSettledReopenedBill`)._

- [ ] **Failing tests:** a paid full invoice reopened with nothing changed, then Change customer →
  nothing filed for the dishes, then the credit to zero and the new invoice as today's Change
  customer files them, and the bill closed `unchanged`; the same with a dish discounted first → the substitution, then the credit and the new
  invoice (point 2 below; moved to Task 2b.5, since the close cannot file for a changed full invoice
  until then: watcher, 19 Dec 21:26); a receipt reopened with a dish discounted, then Make it a full invoice →
  the substitution, then the credit of the receipt as it stands and the full invoice (read, not run:
  whether `admitReissue`, `packages/core/src/record-reissue.ts`, accepts a receipt corrected by
  substitution; if it refuses, stop and bring the case to the watcher); a reopened bill owing €6.50,
  Record unpaid departure → one correction, the corrected receipt printed, the departure recorded for
  €6.50.

**Open points** (watcher's answers, 14 December 18:41; the owner answered 1 and 2 on 14 December at 23:02):

1. **Owner, 23:02: "Land #6033 as is (Recommended)".** #6033 lands with every refusal; the ones
   that go are lifted by 2c-i, 2c-ii and 2b-i (above).
2. **Owner, 23:02: "Two is fine (Recommended)".** Change customer on a reopened bill whose dishes
   also changed files two corrections (the dishes', then the credit to zero) and the new invoice; no
   new shape in core.
3. **Yes:** a bill that closes by itself prints its corrected receipt at the till where it settled, or
   emails it when its latest receipt was emailed and not printed.
4. **Yes, inside the owner's ask:** a walk-out on a reopened bill closes it and records the departure.
5. **Conditional.** The till can choose frame 2 or 2b by money alone (still to pay, overpaid, or
   exact). Task 3.0 is dropped only if the button the till shows when the money is exact files
   whatever changed. Otherwise a changed bill with no money gap (a dish still waiting to be sent, or
   the box waiting for its time) shows **Close, no changes**, and the box refuses it with
   `bill.changed_since_last_close`. 3-i-a decides it: if lane P's redrawn frame 2b gives that button
   one press for both cases (the settle close, `closeSettledReopenedBill`, which files what changed or
   nothing), Task 3.0 goes; if the owner keeps **Close, no changes** only for an unchanged bill,
   Task 3.0 stays in 3-i-a.
6. **Keep the button:** leaving a reopened, unchanged bill on the till that reopened it closes it,
   filing nothing, and **Close, no changes** stays.
7. **Yes:** lane P redraws frames 2 and 2b (spec §4) for the owner before 3-i-a.

## 1. Should this exist?

Yes. The owner asked for it after a dead end in #5501's Finish window, reviewed every path money
takes back to a guest (twelve, two refund windows, different permissions for the same refund) and
approved one model on 8 December (spec §0, O1–O18). This plan builds that model; it adds nothing
the spec does not ask for.

## 2. Global constraints

- Staff never see "corrective", "rectificativa", "substitution" or "advance" outside the advance
  row's "Paid in advance" / "Pagado por adelantado" (spec §5).
- Refunds say "Refund" / "Devolver" everywhere (owner, 26 Nov).
- Words are the spec §5 table's, English and Spanish, reusing the keys it names
  (`split.action`, `bill.print`, `bill_pay.payments`, `table.move_dishes_another_table`,
  `invoice.email`). Catalan and Valencian dashboard strings (PR 1) follow the same meaning; list
  them in the PR for the owner.
- A refusal says what failed, never what to do instead; a failure with no known cause says only
  "Request unsuccessful, please try again." (root CLAUDE.md §3).
- One reopening files at most one document. Nothing in this plan edits `verifactu_records`, a
  record's hash input, `computeHuella`, or the golden huella and inmutabilidad tests
  (`packages/fiscal-verifactu/src/inmutabilidad.test.ts`, and in the same folder
  `correction-amount.huella.test.ts`, `sale-amount.huella.test.ts` and
  `money-conversion.huella.test.ts`): they
  pass unedited on every PR.
- A schema or trigger change rebuilds core's baseline
  (`pnpm --filter @waitron/server migration-baseline rebuild --set core`,
  `docs/developers/conventions-data.md:4223`)
  and runs `scripts/starting-migrations.test.ts`, `scripts/behavioural-triggers.test.ts`,
  `scripts/schema-constraints.test.ts`, `scripts/append-only-triggers.test.ts` and the changed
  table's `packages/db/src/schema/*.test.ts`. No data-migration code (pre-go-live rule).
- Product files stay within their caps (`scripts/product-file-size-limits.json`). At main
  `6b9c21aebf`: `bill-pay-dialog.ts` 0 spare lines, `give-back-dialog.ts` 0, `till-counter-screen.ts`
  3, `till-table-order-sent-dishes.ts` 6, `till-ticket-view.ts` 7, `till-table-order-screen.ts` 13,
  `till-app.ts` 33; on the box, `apps/server/src/parties.ts` 2 (998 of 1,000). New code goes in new
  files beside them; no cap is raised.
- **O11 ("receipts can be emailed") is built where the spec draws it**: closing a reopened bill
  (frame 2's Email). Emailing a receipt from an open bill's foot or from Find a bill is not drawn; it
  goes to the watcher as its own item rather than being invented here.
- **Implementer size.** A task marked "Dispatch as" names its parts; each part is one implementer,
  starting from the previous part's commit (global rule: well under about 100 tool calls each).
- Dates and times use `packages/shared/src/date-time.ts` as DESIGN.md "Formats" says: a time of day
  `formatClockTime` with a locale ("21:06"); a single day `formatAbsoluteDate` ("19 Nov 2026"); a
  day and time `formatRecentMinute`. See §3 for the one place this differs from a drawing.
- The permission id stays `sale.refund` (spec §8.2 leaves it to the builder): only its name and
  description change. Renaming the id would touch every seed, role preset, fixture and guard listed
  in PR 1 for no change a person sees.
- Every screen PR: pictures of the built screen beside its frame at 390 and 1024 px, light and dark,
  English and Spanish; lane P's Impeccable finish review against the frame; `Design rule change:`
  lines in the PR description (lane P alone edits DESIGN.md); shared-pieces.md and design-system.md
  updated in the PR that adds or changes a shared piece; the English and Spanish guides
  (`apps/server/src/guide/{en,es}/table-service.md`) updated with each screen.

## 3. Current design and pieces used (lane rule 5)

**Current design.** The spec's frames in `~/waitron-campaign-shared/mockups/2026-12-08-one-refund-window/`
(`html/` and the PNGs), owner-approved 8 December 2026 ("looks good"), with the spec's §4 text; the
text wins where it is more precise than a picture. DESIGN.md's "Current drawings" has no entry for
them yet: lane P adds it. Set aside by them:

- `till/bf`'s **Refund** row and `till/bg` (the receipt refund window, "What is the refund for?");
- `till/bh` (Change how it was paid), listed in DESIGN.md's "After payment" entry: the owner dropped
  it on 8 December 15:49 (picker: "Drop it"); reopening, then refunding and taking the payment
  again, covers a wrong tender. Nothing in this plan builds it, and nothing on main draws it
  (`rg -n -i 'change how it was paid' apps/till/src apps/server/src` finds nothing);
- `2026-12-02-overpaid-bills-simpler` `2-refund`'s radios (frame 4 uses the pick-one bar), and that
  design's §2 "Cancel and refund" offer on an open bill and §4 cancel choices (spec §6);
- the sent-dish sheets' (`2026-12-01-till-sent-dish-sheets-design.md`) "Cancel and refund" and
  "Cancel, still charge" answers on a closed bill (frame 1b replaces them; open and reopened bills
  keep the sheets);
- the "Paid ✓" picker mark (frame 1 writes "Bill 1 · Paid", the tag in muted text after a middle
  dot).

Kept and reused (approval dates from DESIGN.md's "Current drawings"): `till/be` (Find a bill,
"After payment", approved 26 Nov, one results list 7 Dec), the 2 December frames `1-bill` (totals)
and `6b-settle` (settle sheet) ("Overpaid bills" and "After payment", approved 2 Dec), the 2
December frame `4-move-last-dish` for Task 4b.6 ("Overpaid bills", approved 2 Dec), the 5 December
Finish layout (#5501), and the Counter part-payment frames `2026-12-04-counter-part-payment`
(approved 4 Dec).

**One difference from a drawing, decided here.** Frames 4 and 5 write an advance's date as "19 Nov".
DESIGN.md "Single day" writes a date with no year on screen as "19 Nov 2026" (`formatAbsoluteDate`).
Build the rule; the PR says so in a `Design rule change:` line for lane P. Frame 5 writes a payment's
time as "21:04": use `formatClockTime` for a payment received in the current trading day and
`formatRecentMinute` for an older one (a bill found days later), and list it the same way.

**Pieces used**, by frame (every piece exists on main unless marked **new**):

| On screen | Piece | File |
| --- | --- | --- |
| Picker tag "Bill 1 · Paid / Reopened / €6.50 to pay / €9.50 overpaid" | `billSwitcher`, `owes()` | `apps/till/src/screens/table-bill-controls.ts:20-220` |
| Bill ⋮ menu rows (Reopen bill, Record unpaid departure) | `billActions`, `billActionRow` | `table-bill-controls.ts:222-289`; items from `#billActions()` / `#billDocumentItems()`, `till-table-order-screen.ts:4986-5202` |
| Sent dish rows | `sent-orders.ts`, `SentDishes` | `apps/till/src/widgets/sent-orders.ts`, `apps/till/src/screens/till-table-order-sent-dishes.ts` |
| Dish sheet (frame 1b) | `wt-step-sheet`, `wt-dish-facts`, `wt-answer-row` (`chevron`) via `sentDishSheet` | `packages/ui/src/components/wt-step-sheet.ts`, `wt-dish-facts.ts`, `wt-answer-row.ts`; `apps/till/src/widgets/sent-dish-sheet.ts:207-232` |
| Discounted dish (old price struck, "Discount 100% · Not right") | the discounts-on-the-bill row (`dt-*`) | as built for `dt-a`–`dt-e` (A1621); find with `rg 'data-discount' apps/till/src/widgets/sent-orders.ts` |
| "Reopened" notice (frame 2) | the table screen's tinted notice, as `.print-problem[data-print-problem-sent]` draws it: tinted fill, rounded, no border (the drawing's `.state`, `html/base.css:131`). Not `wt-banner`, which has borders (`wt-banner.ts:29-30`) and is "one message across the page" in DESIGN.md | `apps/till/src/screens/table-order-screen-styles.ts:164-180`; when the Counter needs it too (Task 3.7), lift it into a shared piece in that PR and update shared-pieces.md and design-system.md |
| Totals block, View payments link | `billOrderTotals`, `billTotalPair` | `apps/till/src/screens/bill-money-notice.ts:70-159`, `apps/till/src/widgets/bill-total-pair.ts` |
| Refund / Keep as tip pair | `overpaidActions` | `bill-money-notice.ts:187-224` |
| Closed line "Closed. Receipt T-0412 printed at 21:06." | muted small text; time by `formatClockTime` | `packages/shared/src/date-time.ts:161` |
| Foot buttons (Reopen bill, Email / Print the bill, Close no changes, Pay) | `wt-foot-button-bar`, DESIGN.md's till foot piece, for the closed and reopened states; the open bill's foot (`#paySection`, `till-table-order-screen.ts:3509`) is unchanged | `packages/ui/src/components/wt-foot-button-bar.ts` |
| Email step | `wt-invoice-email-dialog` via `renderInvoiceEmailDialog` | `packages/ui/src/components/wt-invoice-email-dialog.ts`, `apps/till/src/widgets/invoice-email-dialog.ts:36-80` |
| Refund window (frames 4, 4b, 4c) | `till-bill-refund-dialog` in its `wt-step-sheet` shell | `apps/till/src/widgets/bill-refund-dialog.ts` |
| Refund method / What to refund bars | `wt-segmented-control` | `packages/ui/src/components/wt-segmented-control.ts` (replaces `refundPayout`'s radios, `apps/till/src/widgets/refund-payout.ts`) |
| Amount to refund field | `amountEntry` | `bill-refund-dialog.ts:784-807` |
| Reason | `reasonPicker` | `bill-refund-dialog.ts:681-705` |
| Holder's PIN | `till-supervisor-override-dialog` | `apps/till/src/widgets/supervisor-override-dialog.ts` |
| Payments sheet rows (frame 5), payment icon | `wt-answer-row` (`payment-icon`, `description`) and a ⋮ from `wt-row-actions` (`bottom-sheet`) | `packages/ui/src/components/wt-answer-row.ts`, `wt-row-actions.ts` |
| Advance's receipt icon | **new** value `advance` of `wt-answer-row`'s `payment-icon` (today `card` or `cash` only), with its drawing; one line in the PR on why neither fits | `packages/ui/src/components/wt-answer-row.ts:157` |
| Frame 7's Reopen bill (circular arrow) and Refund (euro) icons | **new** icons: the registered ones (`undo`, `page`, `card`, `cash` and a few others) have neither; lane P approves them in the PR | where `ticketActions` takes its icons (`rg -n 'icon' apps/till/src/widgets/ticket-actions.ts`) |
| Payment ⋮ rows (frame 5b), move rows (frame 6) | `wt-answer-row` with `chevron` and `description` | as above |
| Table chooser (frame 6 "Another table…") | `tableTargetPicker`, `tableTarget` | `apps/till/src/screens/till-table-order-move-panel.ts:69-132`, `apps/till/src/widgets/table-targets.ts:80` |
| That table's bills | `billTargetPicker` fed the other party's bills | `till-table-order-move-panel.ts:12-50` |
| Receipt actions (frame 7) | `ticketActions`, `actionRow` (`wt-choice-tile size="row"`) | `apps/till/src/widgets/ticket-actions.ts:28-52`, `apps/till/src/screens/till-receipt-screen.ts:69-80` |
| Payments list under a refunded payment, waiting line | `paymentRow` refund lines | `apps/till/src/widgets/bill-payments-list.ts:181-202` |
| Last-dish question (Task 4b.6, 2 Dec frame `4-move-last-dish`): warning-tint block, no border, one bold sentence | the table screen's warning notice, as `.menu-sheet-notices .print-problem` draws it (warning tint, `border: none`) | `apps/till/src/screens/table-order-screen-styles.ts:147-162` |
| Its two buttons (Move the whole bill instead, primary; Move the dish anyway, secondary) | `wt-button`, in the place of the Move dishes step's Move button | `apps/till/src/screens/till-table-order-move-panel.ts:159` (`moveDishesStep`) |

## 4. Review focus

The input classes the spec implies that no frame shows, most likely to bite first; each has its test
in the task named.

1. **A bill reopened, left reopened, and the day closes** (staff go home): the day close files its
   one corrective and closes it, once, and a second run files nothing (Task 2b.3).
2. **Two tills on one bill**: one reopens while the other is taking a card payment or a refund is
   waiting for the provider; Reopen is refused while money is moving, and a payment or refund
   started on a bill that has since been reopened is refused (Tasks 2a.2, 4a.2).
3. **A cash refund of a payment taken before the day's changeover** (a late table at 05:59 with a
   06:00 changeover) needs the cash permission; one taken at 06:00 does not (Task 1.1).
4. **A payment moved, then refunded to its card**: the refund reaches the same card provider
   reference, and the source bill's reprint no longer lists it (Task 4a.3).
5. **A reopened bill whose every dish is moved to another bill**: bill 1 files its to-zero corrective
   before bill 2 issues its receipt, and no dish is on two live receipts (Task 2b.1).

## 5. Order and dependencies

Landing order: 1-i, 1-ii, 2a-i, 2a-ii-a, 2a-ii-b, 2a-ii-c, 2a-iii, 4a-i, 2c-i, 2c-ii, 4a-ii, 2b-i, 2b-i-b, 2b-ii, the give-back
after a reopening (§0, the 3-i-a line; watcher, 16 Dec), 3-i-a,
3-i-b, 3-ii, 4b-i, 4b-ii, 4b-iii, 4c-i, 4c-ii, 5. Lane F's overpaid PR 3 lands between 4a-i and 5.

**Point 14's fallback: the owner answered "R1 by differences (Recommended)"** (picker, 8 December
20:32; lane L's questions archive, relayed by the watcher): a full invoice an earlier correction
changed by differences, then split alone, files an R1 by differences, as Task 2b.5 is written. 2b-i
builds it.

Each id is one branch and one pull request (`feat/one-refund-<id>`, e.g. `feat/one-refund-2a-ii-a`).
The owner lands every pull request that files a fiscal record or deletes a filing path; lane L lands
the rest. One migration-changing branch is open at a time: 2a-ii-a, 4a-ii, 2b-i-b, 3-ii and (only if Task
4c.2 drops its trigger) 4c-ii each open after the one before has landed.

Sizes are changed lines (added plus deleted), estimated from each task's file list and, for
deletions, `wc -l` of the files deleted at main `f98f7b96d2`; none is measured from a build.
"Generated" is the rebuilt migration baseline (`packages/db/drizzle/0000_baseline.sql` and the
payments set's).

| PR | Tasks | What | Depends on | Migration | Code | Tests | Generated | Lands |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1-i | 1.1, 1.2, 1.4, 1.5 | One refund rule on every refund route; the till asks a PIN only when the person lacks the permission; words | #5599 (A1946, landed `d2b6c79b60`: Task 1.6 done) | no | ~600 | ~700 | 0 | lane L |
| 1-ii | 1.3 | Removing a sent or served dish's charge needs Approve discounts (O15) | nothing; may run beside 1-i (both touch the till's `payments-api.ts`) | no | ~100 | ~150 | 0 | lane L |
| 2a-i | 2a.1 | Substitutions admit new rates and increases; core accepts a tax split beside added lines; the corrected receipt prints added dishes as rows | nothing | no | ~350 | ~400 | 0 | owner (changes what a correction files) |
| 2a-ii-a | 2a.2, 2a.3 | The reopenings table and its triggers; Reopen | 1-i (Task 1.1's helper); A1914 (#5548, landed `2da17702bf`) | **yes** | ~400 | ~500 | ~150 | owner (PR 2a's rule: its triggers refuse tenders and settlements on a reopened bill's sale) |
| 2a-ii-b | 2a.4a | The change a reopened bill's close files (`changeSinceLastClose`); core's `authorizeReopening`; §6 D4 | 2a-ii-a, 2a-i | no | ~650 | ~750 | 0 | owner (files) |
| 2a-ii-c | 2a.4b, 2a.4c | Close (no changes, print, email), one corrective | 2a-ii-b | no | — | — | 0 | owner (files) |
| 2a-iii | 2a.5–2a.6 | Nothing else closes, pays, issues or changes the customer of a reopened bill; the till's bill read | 2a-ii-c | no | ~420 | ~580 | 0 | owner (changes when today's issuing paths file: `readyToIssue`, `issueUnpaidInvoice`) |
| 4a-i | 4a.1–4a.2 | The bill read tells the whole money story; one refund route for any payment | 1-i (Task 1.2's rule), 2a-iii (its `bill.reopened` refusals and the settled-bill status of §7) | no | ~550 | ~700 | 0 | lane L |
| 2c-i | 2c.1–2c.2 (§0) | Money on a reopened bill, and it closes by itself (O19) | 2a-iii, 4a-i (its money read, refund route and settled-bill Pay); 3-i-a waits for it | no | ~400 | ~700 | 0 | owner (changes when a correction is filed) |
| 2c-ii | 2c.3 (§0) | Change customer, Make it a full invoice and a walk-out close a reopened bill first | 2c-i (two corrections accepted, owner 14 Dec) | no | ~150 | ~200 | 0 | owner (files) |
| 4a-ii | 4a.3 | Move a whole payment | 4a-i, 2c-i | **yes** | ~500 | ~650 | ~150 | lane L |
| 2b-i | 2b.1, 2b.5 | Split order; full invoices (O18). Task 2b.2 moved to its own pull request (watcher, 20 December 07:07) | 2a-iii, 2c-i | no | ~500 | ~850 | 0 | owner (files) |
| 2b-i-b | 2b.2 and two fixes | Pay for items becomes reopen and move, and works on a reopened bill; a moved dish keeps its discount share and leaves the first receipt | 2b-i; verifactu cases (l), (m) run | **yes** | ~310 | ~1,010 | ~20 | owner (files; core's fiscal check) |
| 2b-ii | 2b.3, 2b.6 (2b.4 landed as #6496) | The day close closes reopened bills; no new dishes on an earlier day's bill | 2b-i, 4a-i (Finish's refund step refunds a settled bill); lane F's PR 5 if it landed first (rebase onto its day close) | no | ~400 | ~550 | 0 | owner (files) |
| 3-i-a | 3.0–3.5 | Reopen on the till: the read-only pricing, the picker tags, frames 1, 1b, 2, 2b and 8 | 2b-i-b, 2b-ii, 2c-i, 4a-i (frame 8's Pay and the Refund on a settled bill that closed overpaid need 4a.2); lane P's redrawn frames 2 and 2b, approved by the owner | no | ~650 (Task 3.0 not yet sized) | ~750 | 0 | owner (Task 3.0 changes how the close works out what it files) |
| 3-i-b | 3.6, 3.7, 3.9 | Frame 7's Reopen bill row and an earlier day's bill on its own screen; Counter orders; guides | 3-i-a; lane P's frame for Task 3.6's own-screen header (the only PR that waits for it) | no | ~350 | ~350 | 0 | lane L |
| 3-ii | 3.8 | Port A1914's entry onto `reopenBill`; delete today's reopen (box and till) and the receipt window's Dishes and An amount | 3-i-b | **yes** | ~1,500 (~1,300 deleted) | ~4,000 (~3,500 deleted) | ~100 | owner (deletes a filing path) |
| 4b-i | 4b.1, 4b.4 | Frame 4, the refund window's pick-one bars; frame 3, closed again and overpaid | 3-ii | no | ~400 | ~450 | 0 | lane L |
| 4b-ii | 4b.2, 4b.3, 4b.5, 4b.7 | Frames 5, 5b, 6 and 7: the payments sheet, a payment's ⋮, moving a payment, the receipt's actions; guides | 4b-i, 4a-ii (Task 4b.3's move route) | no | ~550 | ~550 | 0 | lane L |
| 4b-iii | 4b.6 | The last-dish question, box and till | 4b-ii (frame 5, from which the emptied bill's money is refunded or moved) | no | ~250 | ~250 | 0 | lane L |
| 4c-i | 4c.1 | Test helpers that file correctives without give-back | 4b-iii | no | 0 | ~1,000 | 0 | lane L |
| 4c-ii | 4c.2 | Delete give-back and the refund handoffs | 4c-i | only if the trigger goes | ~6,700 (~6,600 deleted) | ~17,600 (all deleted) | ~20 | owner (deletes a filing path) |
| 5 | 5.1 | Advances in the refund window and the payments sheet, reusing lane F's **Paid in advance** row | 4c-ii; lane F's PR 3 | no | ~250 | ~300 | 0 | owner (files) |

No pull request is now estimated past 1,500 changed lines that are not deletions.

No dead end between PRs: from 4a-i on, a settled bill's read shows what it owes or overpaid (4a.1)
and today's refund window refunds it (4a.2). So after 3-i-a removes the closed bill's Cancel and
refund and 3-ii the receipt window's Dishes and An amount, a bill closed again overpaid shows
today's Overpaid notice, whose Refund works, until 4b-i draws frame 3. Between 3-i-b and 3-ii the
receipt window's Dishes and An amount still work beside frame 7's Reopen bill row. No till screen
calls the new reopen route until 3-i-a, so 2a-ii-a, 2a-ii-b and 2a-ii-c landing before 2a-iii's refusals
expose nothing to staff.
_2026-12-28 (A2531 PR 1): the till now calls it. **Reopen bill** in a paid bill's ⋮ menu, while its table
is open, uses `reopenBill` and asks for a holder's PIN for an earlier day. That much of Tasks 3.1 and 3.2
is built. Part of the rest of Task 3.1 was already on `main` (the picker's Reopened, Paid and overpaid
words), and the till closes a reopened bill with `closeZeroBill`, so check both tasks against the code
before building more._
_2026-12-29 (A2531 2c-1): once the table has finished, the paid bill is reopened from its receipt in
**Bills** and opens on its own screen (`till-reopened-bill-screen`)._

_2026-12-29 (A1950, Task 3.8's first slice): **Reopen bill** in the ⋮ menu of a printed, unpaid bill at
its table now uses `reopenBill` too: the same bill opens at one press and no receipt is cancelled. While
a reopened bill owes money or is overpaid, **Close**, in **Send**'s place at the foot of the order, closes it:
at once while nothing on it has changed, and otherwise after a page that asks how the guests want their
receipt or invoice. **Send** itself stands there while a dish is unsent (owner, 30 December). This replaces
the choice between **Close, no changes** and **Print the bill** / **Email** described below, and
`printClosedBill` is now `closeAndPrintReopenedBill`, which closes the bill also where nothing can print.
Still on the old way, which cancels the receipt and copies the dishes to a new bill: a bill recorded as
left unpaid, at its table or from Bills; **Split equally** and **An amount** in Pay on a printed bill
that is not open again, kept so that each guest can have a receipt of their own (watcher, 29 December
20:49); and Pay for items in the three cases it copies. After an emergency switch, that old way used on
both boxes can still leave 0.00 at the tax agency for a bill paid once; the alert `bill.corrected_twice`
names it (`apps/server/src/old-box-twice.test.ts`). Task 3.8 is not done until these are moved over._

_2027-01-01 (A2529): `reopenBill` now takes a bill left unpaid, at a table or the Counter. The till's ⋮
menu and Bills use it too, and A1914's **Reopen at** list is gone._

Coordination (the watcher's):

- Lane F's held PR 2 remainder, PR 4b and PR 5 are re-planned against the spec (§6 of the spec).
  Lane F's PR 2 remainder no longer builds the last-dish question: Task 4b.6 does.
- **Lane F's overpaid PR 3** (automatic advance correction) is re-planned onto PR 1-i's permission
  helpers (`refund-permission.ts`) and Task 4a.2's refund route, so it lands after 4a-i, and still
  before PR 5, which needs it.
- **Lane N's sent-dish sheets** keep the closed bill's Cancel answers (`cancelOptions`' settled
  branch, `apps/till/src/state/cancel-answers.ts:159-162`, and `cancelAnswers`' settled branch from
  `:337`) until 3-i-a's Task 3.3 removes them.
- **Lane P's frame** for the bill's own screen (Task 3.6) is a dependency of 3-i-b alone.
- **A1914 (#5548, landed `2da17702bf`)** changed `billReopenRefusal` and builds reopening a bill left
  unpaid on `reopenToSplitIn`; 2a-ii-a builds on it, and Task 3.8a (3-ii) ports A1914's entry onto
  `reopenBill` before deleting `reopenToSplitIn`.
- **A1643's Task 21** (Change customer on every unpaid full invoice) lands on its own, before this
  plan's reopen reaches the till; Change customer's refusal of a reopened bill is Task 2a.5's.
- **#5599 (A1946, landed)** made the stuck card refund actions need `sale.refund`; PR 1-i builds on
  it (Task 1.6).

---

## PR 1: Permissions

Risk trigger (permissions): full review path. Lands as two pull requests (§5): 1-i (Tasks 1.1,
1.2, 1.4, 1.5), branch `feat/one-refund-1-i`, and 1-ii (Task 1.3, the discount permission, O15),
branch `feat/one-refund-1-ii`. Both build on #5599 (Task 1.6).

What changes (spec §2.6): anyone with `payment.take` refunds to a card any amount up to the payment,
refunds cash paid in cash received in the current trading day, and keeps as tip. The cash permission
(`sale.refund`, renamed **Give cash refunds**) is needed for cash back for a card payment, a cash
refund of a payment received on an earlier day, and a refund keyed by hand on the separate card
terminal; a holder's PIN is asked **only** when the person lacks it (O7). Removing the charge of a
dish already started or served moves to `adjustment.approve` (O15). The dashboard's stuck card refund
actions already need `sale.refund` (#5599, Task 1.6).

Today (read): `refundPermission` (`apps/server/src/bill-overpaid.ts:70-83`) asks `sale.refund` above
the overpayment; `authorizeCashForCard` (`apps/server/src/tender-refund-authorization.ts:143-151`)
always asks a PIN; `confirmManualRefundAuthority` (`:122-141`) always asks a fresh PIN; no refund code
reads the trading day; `evaluateCancel` (`packages/adjustments/src/policy.ts:177-189`) asks
`sale.refund` for a started or served dish.

### Task 1.1: "received on an earlier trading day"

**Files:**
- Modify: `packages/shared/src/business-day-clock.ts` (beside `businessDayAt`, `:111`)
- Test: `packages/shared/src/business-day-clock.test.ts`
- Create: `apps/server/src/trading-day.ts`, test `apps/server/src/trading-day.test.ts`

**Interfaces:**
- Produces: `beforeCurrentBusinessDay(clock: BusinessDayClock, at: string, now: Date): boolean` (true
  when `at` is before `businessDayBounds(clock, businessDayAt(clock, now)).startAt`).
- Produces: `receivedOnEarlierDay(tx: Transaction, receivedAt: string, now: Date): Promise<boolean>`
  in `trading-day.ts`, reading `readVenueClock(tx)` (`packages/db/src/venue.ts:181`). `now` is the
  box's trusted clock reading the route already holds.

- [ ] **Step 1: failing tests** in `business-day-clock.test.ts`, Europe/Madrid, changeover 06:00:
  `at` 05:59 and `now` 10:00 the same calendar day → `true`; `at` 06:00 → `false`; `at` 23:00 the
  day before and `now` 01:00 (same trading day) → `false`; across the last Sunday of October
  (clocks back) `at` 05:30 local and `now` 07:00 → `true`.
- [ ] **Step 2:** `pnpm --filter @waitron/shared exec vitest run src/business-day-clock.test.ts` →
  FAIL (`beforeCurrentBusinessDay` not exported).
- [ ] **Step 3:** implement both functions.
- [ ] **Step 4:** the test passes; add `trading-day.test.ts` (a seeded venue clock, the 05:59 / 06:00
  pair) and run it: `pnpm --filter @waitron/server exec vitest run src/trading-day.test.ts`.
- [ ] **Step 5:** commit `-s`.

### Task 1.2: one rule for who may refund, on every refund route

**Dispatch as three:** 1.2a, `refund-permission.ts` and the bill payment route (`bill-refunds.ts`,
`bill-overpaid.ts`, `BillPaymentView`); 1.2b, the tender refund routes
(`tender-refund-authorization.ts`, `tender-refund-reservation.ts`, `till-table-routes.ts:380, 405`);
1.2c, give-back and the correction cash route (`give-back*.ts`, `invoice-correction-api.ts`,
`invoice-correction-authorization.ts:21`, and the till's `give-back-under-way.ts:336, 479, 535`).

**Step 0 for each part:** `rg -n '"sale.refund"' apps packages` and write every hit in its files into
the PR body with what it becomes. At main `d920cbb9a0` the hits outside tests and strings are in
`bill-refunds.ts`, `bill-overpaid.ts`, `tender-refund-authorization.ts`, `give-back.ts`,
`give-back-plan.ts`, `give-back-api.ts`, `invoice-correction-api.ts`,
`invoice-correction-authorization.ts`, `till-table-routes.ts`, `line-cancel-api.ts`,
`bill-payments-api.ts:716` (the approver list), `adjustment-rows.ts`, `adjustments-api.ts`,
`testing/invoice-correction.ts`, `packages/adjustments/src/policy.ts`, `packages/identity`'s
permission list, and the till's `payments-api.ts:25, 52`, `give-back-*.ts` and `box-time-dialog.ts`.
#5599 added two that stay as they are (spec §2.6's last row): `REFUND_DECIDE`
(`apps/server/src/payments-refunds-routes.ts:39`) and `STUCK_REFUND_LIST`
(`apps/server/src/payments-api-deps.ts:41`).

**Files:**
- Create: `apps/server/src/refund-permission.ts`, test `apps/server/src/refund-permission.test.ts`
- Modify: `apps/server/src/bill-refunds.ts:234-247, 318-328`; `apps/server/src/bill-overpaid.ts:70-83`
  (delete `refundPermission` once its callers are gone; keep `readBillExcess` and the
  `overpaid: true` cap); `apps/server/src/tender-refund-authorization.ts:106-229`;
  `apps/server/src/tender-refund-reservation.ts:235` (`authorizeStoredTenderRefund`);
  `apps/server/src/give-back-plan.ts:249-273`, `apps/server/src/give-back.ts:309-405, 536-552`;
  `apps/server/src/invoice-correction-api.ts:77-125`;
  `apps/server/src/bill-balance.ts:63-95` (`BillPaymentView`), `apps/server/src/bill-payment-rows.ts`
- Test: `apps/server/src/refund-permission.test.ts` (the rule, once), and per route
  `bill-refunds.card.test.ts`, `bill-overpaid.test.ts`, `tender-refund-authorization.test.ts`,
  `give-back.test.ts`, `give-back-api.test.ts`, `invoice-correction-api.test.ts`,
  `take-payment-permission.test.ts`, `bill-payments-api.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type RefundOf = {
    payout: "card" | "cash"; // where the money goes now
    paidBy: "card" | "cash"; // how the payment was made
    manual: boolean;         // keyed by hand on the separate card terminal
    receivedOnEarlierDay: boolean;
  };
  export function refundPermission(of: RefundOf): "payment.take" | "sale.refund";
  export async function authorizeRefund(
    tx: Transaction,
    operator: { sessionId: string; attempts: PinAttempts },
    override: ReturnType<typeof withCheck> | undefined,
    of: RefundOf,
  ): Promise<Authorization>;
  ```
  `refundPermission` answers `sale.refund` exactly when `paidBy === "card" && payout === "cash"`, or
  `manual`, or `payout === "cash" && receivedOnEarlierDay`; otherwise `payment.take`.
  `authorizeRefund` calls `identity.authorize` (`packages/identity/src/authorize.ts:55-77`) with that
  permission: the operator holding it needs no PIN; otherwise a holder's override. It replaces
  `authorizeCashForCard` and `confirmManualRefundAuthority` (delete both after tracing callers with
  `rg 'authorizeCashForCard|confirmManualRefundAuthority' apps packages`).
- "Received" is the bill payment's `bill_payments.received_at`; on the tender route it is reached
  through `tenders.bill_payment_id`, and a tender with no bill payment uses its own `created_at`.
- Produces: `BillPaymentView.refundNeeds: { toCard?: "payment.take" | "sale.refund"; inCash:
  "payment.take" | "sale.refund" }`, each the `refundPermission` of that payout for this payment
  (`receivedOnEarlierDay` read with Task 1.1's helper, `manual` from `entry === "manual"`); `toCard`
  is absent for a cash payment. The till's copy of the type in `apps/till/src/api/payments-api.ts`
  gains it, and the till keeps no copy of the rule (Task 1.4).
- Consumes: Task 1.1.

- [ ] **Step 1: failing tests**, staff = `payment.take` only, supervisor = holds `sale.refund`. The
  rule is tested once, in `refund-permission.test.ts`; each route file proves only that its route
  goes through it.
  - `refund-permission.test.ts`: the truth table of `refundPermission`, all sixteen combinations, one
    `it.each` row each asserting the permission returned; and `authorizeRefund`'s three answers: a
    holder with no override → authorized as themselves; a non-holder with no override →
    `authorization.not_permitted {permission: "sale.refund"}`; a non-holder with a holder's override →
    authorized, the holder named as approver.
  - `bill-refunds.card.test.ts` (bill payments), three cases: **allowed**, staff refunds the whole
    €30 of a card payment on an open bill that is not overpaid, no override → completes (today:
    `authorization.not_permitted`); **refused**, staff refunds in cash a cash payment received before
    today's changeover, no override → `authorization.not_permitted {permission: "sale.refund"}`;
    **approver's PIN**, the same with a supervisor's override → completes and `refunds.authorized_by`
    is the supervisor.
  - `tender-refund-authorization.test.ts` (refunds after settlement), three cases: **allowed**, staff
    refunds yesterday's card payment to the card, no override → completes; **refused**, staff gives
    cash back for a card payment, no override → `authorization.not_permitted {permission:
    "sale.refund"}`; **approver's PIN**, the same with a supervisor's PIN → completes, the supervisor
    recorded as authorizer.
  - 1.2c's routes (`give-back.test.ts`, `invoice-correction-api.test.ts`): the same three shapes,
    cash back for a card payment as the refused one.
  - `bill-payments-api.test.ts`, the wire: a reader card payment received yesterday reads
    `refundNeeds {toCard: "payment.take", inCash: "sale.refund"}`; a hand-keyed card payment reads
    `toCard: "sale.refund"`; a cash payment received today reads `{inCash: "payment.take"}` with no
    `toCard`.
  The separate-terminal codes (`bill.manual_refund_pin_required`, `tender.manual_refund_pin_required`)
  keep the cases that assert them today, rewritten in Step 4 to the new rule.
- [ ] **Step 2:** run the files above; the new cases FAIL for the reason stated.
- [ ] **Step 3:** implement `refund-permission.ts`; route `refundBillPayment`,
  `withTenderRefundAuthorization`, `authorizeStoredTenderRefund`, give-back's `rightsFor` /
  `authorizeRights` / `authorizeCashPayout` / `resendRights` and the correction cash route through it.
  In give-back, `needs` (`give-back-plan.ts:249-251`) lists a right only when the operator lacks it
  (drop the `cashInstead` clause); `sale.rectify` for a correction stays as it is until PR 4c deletes
  give-back. Keep `withRefundPinCheck` as the PIN check ahead of the transaction.
- [ ] **Step 4:** the new cases pass; rewrite the old cases that asserted the old rule (cash for card
  always asks a PIN; refunds above the overpayment need `sale.refund`) to the new rule, each named in
  the PR body under "Changed test checks"; a route case that only repeats a row of the truth table
  is deleted instead, and named there too.
- [ ] **Step 5:** run the test files listed under **Test** above; commit `-s`.

### Task 1.3: removing a started or served dish's charge needs Approve discounts

**Files:**
- Modify: `packages/adjustments/src/policy.ts:72, 177-189`; `apps/server/src/adjustment-rows.ts:357`
  and the till's copy, `apps/till/src/api/payments-api.ts:52` (the wire type
  `{by: "refund"; permission: "sale.refund"}`); the till's reader of that approval
  (`rg '"refund"' apps/till/src/state/discount-answers.ts apps/till/src/state/cancel-answers.ts`)
- Test: `packages/adjustments/src/policy.test.ts`, `apps/server/src/line-cancel-api.test.ts`,
  `apps/server/src/adjustments-apply.test.ts`, `apps/till/src/till-app-cancel-sheet.test.ts`

**Interfaces:**
- Produces: the `Approval` union (`packages/adjustments/src/policy.ts:66`) and `WireApproval`
  (`adjustment-rows.ts:351-357`) replace `{by: "refund"; permission: "sale.refund"}` with
  `{by: "served"; permission: "adjustment.approve"}`. `evaluateCancel` returns it for stage `"fired"`
  or `"served"` when the person lacks `adjustment.approve`; the till's approver list
  (`GET /api/adjustment-approvers?permission=adjustment.approve`) serves it unchanged.

- [ ] **Step 1: failing tests**: in `policy.test.ts`, a person with `sale.refund` but not
  `adjustment.approve` cancelling a served dish → needs approval by `adjustment.approve`; a person
  with `adjustment.approve` → allowed; an unsent dish → allowed for anyone who may cancel. In
  `line-cancel-api.test.ts`, cancelling a served dish with a supervisor-without-discounts' PIN →
  `adjustment.approval_required`; with a manager's PIN → done, the dish comes off the bill and an adjustment row with
  `action: "cancel"` records the approver. (Corrected 2026-12-09, lane L questions.md, WATCHER 2026-12-09 09:23: O15 moves the approval
  and leaves how a removal is stored unchanged.)
- [ ] **Step 2:** run them → FAIL.
- [ ] **Step 3:** change `evaluateCancel` and the wire type; trace every reader of the old shape
  (`rg '"refund"' packages/adjustments apps/server/src/adjustment* apps/till/src/state`) and move it. Leave the refund handoff's
  own `sale.refund` check (`line-cancel-api.ts:350-397`) as it is, and the trigger
  `adjustment_refunds_require_sale_refund` (`packages/db/triggers/core.sql:452-458`), which checks
  what an adjustment's refund is attached to, not a permission: PR 4c deletes that path.
- [ ] **Step 4:** pass; commit `-s`.

### Task 1.4: the till asks for a PIN only when the person lacks the right

**Files:**
- Modify: `apps/till/src/screens/till-bill-refund.ts:236-302` (`renderBillRefunding`),
  `apps/till/src/widgets/give-back-dialog.ts:507` and `give-back-steps.ts:643-652` (`approverRights`)
  (`give-back-dialog.ts` has no spare lines: move code out to keep it at or under 1,000)
- Test: `apps/till/src/till-app-bill-payments.test.ts`, `apps/till/src/widgets/give-back-dialog.test.ts`

**Interfaces:**
- Consumes: `BillPaymentView.refundNeeds` (Task 1.2); `this.permissions` in `till-app.ts`. The till
  holds no copy of the refund rule: the approval step opens exactly when
  `!permissions.includes(payment.refundNeeds[payout === "card" ? "toCard" : "inCash"])`.

- [ ] **Step 1: failing tests**, in `till-app-bill-payments.test.ts`, the payment's `refundNeeds`
  served by the test's box: a supervisor choosing In cash for a card payment (`inCash:
  "sale.refund"`) sees no PIN step and the request carries no `override`; staff doing the same sees
  `data-refund-approval`; staff refunding a card payment in full (`toCard: "payment.take"`) sees no
  PIN step.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** pass; commit `-s`.

### Task 1.5: words — the dashboard's Roles, the till's PIN prompt, the guide

**Files:**
- Modify: `apps/dashboard/src/i18n/strings.ts:36-51, 123-130` (English), `:5387-5401, 5473-5480`
  (Spanish); `apps/dashboard/src/i18n/strings/users-and-access-roles.ts:35-57, 229-235` (Catalan,
  Valencian); `apps/till/src/i18n/strings.ts` keys `refund_payout.pin`, `refund_payout.pin_hint`
  (`:2799-2800` and Spanish); `apps/server/src/guide/{en,es}/table-service.md` (the refund and
  permission passages, `rg -n 'sale.refund|Refund payments|Devolver pagos' apps/server/src/guide`)
- Test: `apps/dashboard/src/i18n/permissions.test.ts`, `scripts/access-role-permissions.test.ts`

Words (spec §2.6; the owner reads them in the PR): `sale.refund` → **Give cash refunds** /
**Dar devoluciones en efectivo**, "Cash back for a card payment, and cash refunds on a bill closed on
an earlier day." / "Efectivo por un pago con tarjeta, y devoluciones en efectivo de una cuenta cerrada
otro día." Add the hand-keyed terminal to that line if it reads clearly ("…, and refunds keyed on
the separate card terminal"), and say so in the PR. Keep the sentence #5599 added to this
description in all four languages (English: "Also needed to check or record a card refund awaiting
the card provider on Check card payments."), and the guide paragraph it added on what **Check card
payments** shows with this permission alone, renaming the permission in both. `payment.take`'s description gains "refund
them to the card" (its "reopen a printed bill" sentence stays; `permissions.test.ts:31-39` pins it).
`adjustment.approve`'s description gains "and remove the charge of a dish already sent".

2026-12-09: the Roles sentence move was done in 1-ii, in four languages: Refund payments lost
"removing charges for dishes already sent or served", and Approve discounts gained "remove the
charge of a dish the kitchen has started or served"; a `permissions.test.ts` case pins both.

- [ ] **Step 1:** update `permissions.test.ts`'s `sale.refund` case to the new sentence; run → FAIL.
- [ ] **Step 2:** change the strings in four languages and the guide sentences that describe who
  may refund (cut any that explain what the code decides by itself, `.claude/rules/ui.md`).
- [ ] **Step 3:** `pnpm --filter @waitron/dashboard exec vitest run src/i18n/permissions.test.ts`
  and `pnpm exec vitest run scripts/access-role-permissions.test.ts` pass; commit `-s`.

### Task 1.6: stuck card refunds on the dashboard need Give cash refunds — done by #5599

Done by #5599 (A1946, lane B, landed as `d2b6c79b60`), in the shape the watcher set at 15:00 on 8
December. On main (read at `f98f7b96d2`): the actions that check a stuck refund at the provider or
record its outcome need `sale.refund` (`REFUND_DECIDE`, `apps/server/src/payments-refunds-routes.ts:39`,
used at `:124, 161, 217, 247`); listing stuck refunds accepts `hardware.manage` or `sale.refund`
(`STUCK_REFUND_LIST`, `apps/server/src/payments-api-deps.ts:41`); the dashboard's **Check card
payments** entry shows for either (`requiresPermission: "hardware.manage"`, `orPermission:
"sale.refund"`, `apps/dashboard/src/dashboard-app.ts:282-286`). Nothing to build: PR 1-i rebases onto
it, and Task 1.5 keeps the words it added.

**PR 1-i done when:** the tests of Tasks 1.1, 1.2, 1.4 and 1.5 pass,
`packages/identity/src/permissions.test.ts` and `roles.test.ts` pass unedited (the id and its
holders do not change), and the PR body lists the changed test checks and the words for the owner.
**PR 1-ii done when:** Task 1.3's tests pass and the PR body names each reader of the old approval
shape it moved.

---

## 6. Decisions made while planning (owner, 8 December 2026, this session)

Two probes (§10) found that the spec's model met limits in today's code. The owner answered by
picker:

- **D1. A reopened bill takes additions** (new dishes, more of a dish, a discount removed), and each
  reopening still files one corrected receipt by substitution. The question showed what the probe
  found: same-rate additions already file as a substitution with a higher total; a new VAT rate or a
  line that goes up falls back to a correction by differences, after which our database refuses any
  later substitution; and the corrected receipt prints an added dish as a negative "taken off" line.
  The owner's answer: "We can definitely add items to a reopened bill. it is just a correction. […]
  I get the feeling these are limitations of the current code rather than real world problems."
  They are: the rate rule (`restatementFigures`, `packages/core/src/record-correction.ts:575-581`),
  the line rule (`restatesWithinLines`, `packages/core/src/restatement-lines.ts:49-57`) and the
  printing (`packages/orders-sales/src/receipt-facts.ts:606-640`) were written when corrections could
  only lower a bill. PR 2a lifts the rate rule and the printing. The line rule stays: an increase files as a new line
  naming no receipt row (§7), within its range, so a reopened bill closing above zero files a
  substitution, except where an earlier correction of the same receipt was filed by differences:
  core restates only while every earlier correction restated (`record-correction.ts:397-400`), so
  such a bill's closing correction is filed by differences too, and its print shows an added dish as
  an added line (Tasks 2a.1, 2a.4). A bill closing at zero is corrected by differences, after which
  `sales_restatement_names_latest`'s second clause (`packages/db/triggers/core.sql:816-822`) refuses
  any later substitution; such a bill holds no dishes, so Reopen refuses it (`bill.closed_at_zero`,
  Task 2a.3). PR 2a-i files both new shapes against AEAT's test service before it lands.
- **D2. A payment moves only while no tender names it.** Asked what happens to a payment on a fully
  paid bill (its tender is append-only and `tenders.bill_payment_id` is unique, probe §10.2), the
  owner picked "Refund and retake (Recommended)": off a fully paid bill, staff refund the payment
  (frame 4) and take it again on the other bill. Frame 5b hides **Move to another bill** for such a
  payment.
- **D3. A full invoice splits as a receipt does** (spec O18, added after this plan's first read):
  bill 1's invoice is corrected down by substitution, R4 "S" for a split alone, R1 "S" when an amount
  also changed; bill 2 gets a new full invoice or receipt; an emptied bill 1 goes to zero. Asked: "Should
  full invoices work the same way as tickets?" (they differed only because the spec applied O4 to
  receipts and left full invoices on the 28 November rule); answer, picker: "Same as tickets
  (Recommended)".
- **D4. Closing a reopened bill files its own pricing** (owner, 13 December 2026). Rule 1, "drop the
  check for reopened bills": for a correction closing a reopened bill, `checkPartialCorrectionHistory`
  does not compare the dish rows' base with `correctionBaseAtRate`'s; every other check stays. Rule 2,
  "Yes, build way 1 (Recommended)": on such a correction an advance keeps its own row and takes nothing
  from the dishes, so a dish can come off for its own price and a takeaway rate can end below zero.
  The split, "Yes, split it (Recommended)": PR 2a-ii-b is Task 2a.4a with rules 1 and 2; the close
  (Tasks 2a.4b and 2a.4c) is the next PR, 2a-ii-c.

## 7. The reopen design (PRs 2a, 2b, 3)

**The same bill reopens.** Its row goes back to `open`; a new table `bill_reopenings` records the
reopening; closing files the one document and puts the bill back to `placed` or `settled`. Rejected:
today's abandon-and-copy (`reopenToSplitIn`) with the corrective deferred, because the copy is an
`open` bill with lines and no sale, so the day close (`dueBills`, `close-of-day.ts:245-268`) and
every `issueIfFullyPaid` caller would issue it a second live receipt unless each learnt about
`reopened_from`; it also loses served state, receipt-line links and the bill number. Under the same
bill, `sales_working_order_id_key` (`packages/db/src/schema/sales.ts:219`) already refuses a second
receipt, so a path that forgets the reopening can read stale figures but cannot file twice.

**`bill_reopenings`** (core set, `packages/db/src/schema/bill-reopenings.ts`, classified `ledger`):
`id`, `working_order_id` (FK), `reopened_at`, `reopened_by` (person), `authorized_by` (person or null),
`status_before` (`placed` | `settled`), `settled_at_before` (text or null), `reopened_version_id` (the
sale the reopening started from, `latestVersionOf` at reopen), `closed_at`, `closed_by`,
`closed_how` (`unchanged` | `printed` | `emailed` | `day_close` | `split`), `corrective_sale_id`
(unique, null when nothing was filed). A partial unique index allows one open reopening
(`closed_at IS NULL`) per bill. A trigger lets the `closed_*` and `corrective_sale_id` columns be set
once, from null, and nothing else change; deletes are refused.
(2026-12-12: `reopened_version_id` is the document that stands for the bill: `latestVersionOf` of
`correctionTargetFor` of its own sale. So it names a full invoice the receipt was made or moved into,
or a refused one's replacement, and the insert check accepts no other document. A row is never
written already closed, and a close's `corrective_sale_id` must be a correction of that version's
invoice, by differences or restating that version.)

**Triggers** (`packages/db/triggers/core.sql`):
- `working_orders_enforce_transition` (`:900`): new branches placed→open and settled→open, allowed
  only while an open reopening exists for the bill, every identity column pinned as in the existing
  placed→open branches (`:972`, `:1001`); settled→open clears `settled_at`.
- New: refuse open→placed, open→settled and open→abandoned while an open reopening exists (the close
  writes the reopening row first, then the status); refuse a new `tenders` or `sale_settlements` row
  for the bill's sale while it is reopened. So money taken while a bill is reopened is a
  received payment no tender names, and only closing the reopening puts the bill back (spec §2.3).
- While a reopening is open, the bill's `invoice_type`, `recipient_*`, `party_id` and `bill_number`
  are pinned (an `open` bill may change any column today, `core.sql:906`). The paths that abandon a
  bill (`working-order-held-write.ts:368`, `working-order-counter.ts:427`, `bill-close.ts:57`) check
  for an open reopening first and refuse `bill.reopened` by name, before the trigger's raw refusal
  (Task 2a.5).

**Closing computes one change.** Price the bill now as an unpaid bill is priced for issuing:
`priceForIssuance` (`apps/server/src/working-order-invoice.ts:386-410`), which first writes the bill's
pending bill-level discounts into its lines (`crystalliseBillDiscounts`) and then prices them
(`priceStoredOrderForIssuance` → `priceOrderInvoice` → `filedLines`, `:374`). Match each priced row to
the latest version (2026-12-12: the row's `reopened_version_id`; where that is not the bill's own
receipt or a correction of it, "the receipt" below means the invoice that version is or corrects):

- **Dish rows.** Each priced row carries its dish lines (`identities[i].dishLineIds`, as
  `linkSaleDishes` uses them, `order-portions.ts:331`). The latest version of a dish line is every row
  that charges it: the receipt's rows and each earlier correction's lines, reached through
  `sale_line_dishes` directly or through `correctsLineId`. Every line of a correction that names no
  receipt row, added or taken off, is linked to its dish lines in `sale_line_dishes` when it is filed
  (`linkSaleDishes`, as for a receipt), so a second reopening finds an added dish already charged,
  and one taken off again no longer charged.
- **Advance rows.** The deduction rows `filedLines` appends (`deductionLines`, `:375-382`) match the
  latest version's deduction rows by the advance sale they name; they are never new lines. A
  reopening does not change them: a close that would leave the bill below its advances refuses
  `bill.below_advance` until lane F's PR 3 builds the advance's own correction (spec §2.5).
  _26 December 2026 (A2397): the day close now closes it._
- **Set menus, free items, part quantities.** Matched as today's cancellation value matches them,
  reusing its readers rather than a second pairing: `readBillFiling` and `pairFiling`
  (`apps/server/src/cancellation-refund-value.ts`), `apps/server/src/printed-set-menu-parts.ts` for a set menu's
  divided rows (`line_gross − set_menu_part`, `.claude/rules/data.md`), and
  `apps/server/src/corrective-lines-in-part.ts` for a row whose quantity changes in part.
  _2026-12-14, PR 2a-ii-b: `readBillFiling` and `pairFiling` match the bill's dishes against the
  rows of one filed sale, but the bill as last closed adds up the receipt and every correction
  since, including take-offs of rows an earlier reopening added. So `changeSinceLastClose` matches
  rows itself, through `apps/server/src/added-rows.ts`, which the printed corrected bill
  (`readRestatedInvoice`) shares._

The change lines: per matched row, the difference between what it is priced at now and what the
latest version charges. A decrease of a row on the receipt itself names that receipt row. A decrease
of a row that sits on an earlier correction (a dish added in an earlier reopening) is a negative
line naming nothing: core refuses a line naming anything but a row of the receipt being corrected
(`sale.correction_line_not_on_invoice`, `record-correction.ts:369-377`), and `restatesWithinLines`
skips a line naming no receipt row (`packages/core/src/restatement-lines.ts:40`), so it still restates. An increase,
and every priced row with no match, is a new line naming none (so `restatesWithinLines` keeps its
range).

_2026-12-16, A1950's goodwill pull request, which replaces the sentences above on a decrease of a
dish added in an earlier reopening: its negative line now **names the added row**, and core accepts
it when the correction sends its split. That line is not linked in `sale_line_dishes`, and the
corrected bill no longer matches a line naming nothing to an added row. Core's reader of earlier
corrections (`packages/core/src/correction-history.ts`) still refuses a negative line naming nothing, with
`sale.correction_history_unusable`._

_Handed on from there:_

- _To 3-i-a: closing without paying when the **added dish was not served** is still refused._
- _To 3-i-a: on a bill left overpaid by a cancelled dish, goodwill for all the money left passes the
  preview and the press is then refused._
- _To 3-i-a: on a bill with an advance and goodwill, a dish's cancel can be accepted and the close
  then refused `sale.correction_exceeds_total`._
- _Before 3-i-a: cancelling a discounted dish on a bill reopened in place files its money at the wrong
  VAT rates. Fixed by "File a dish taken off a reopened bill at its own VAT rate, not as a free dish (A1950)"
  (19 Dec)._
- _To 3-i-a: after that change, Give money back still calls a dish taken off a reopened bill "given
  free", with 0.00 left to give back on it._
- _To the refund parts (PRs 4b-i and 4b-ii): Give money back offers neither the **cash** paid for
  the added dish nor the added **dish** itself to tick. Once it can be ticked, a bill with an advance
  can show nothing left on it though the guest paid for it afterwards: an advance is taken off the
  last line first, and the added dish is last._

The split (watcher, 8 December 17:46). Every close sends `partialVatBreakdown` = the bill priced now
minus the latest version, rate by rate, base and tax, as today's corrections send priced split minus
latest split, whether or not a change line names a receipt row or adds money. Each rate's tax is
rounded on its whole base (`buildVatBreakdown`, `packages/core/src/record-sale.ts:132-145`, half away
from zero, `packages/shared/src/money.ts:118-124`), so rounding the change's tax on its own can land
a cent away from the fresh pricing (Task 2a.1's €10.05 + €3.05 at 10%), and core would refuse such
a close: it refuses, before a number is taken, a restatement whose split does not add up to the
restated total (`restatementFigures`, `packages/core/src/record-correction.ts:561-567`). Fresh minus
last makes the restated split the fresh pricing. Core's check of a supplied split
(`checkPartialCorrectionBreakdown`, `packages/core/src/partial-correction-breakdown.ts:58-92`)
refuses `sale.correction_breakdown_invalid` today for a line that names no receipt row (`:71-79`),
for a line that adds money unless it reads as an advance's deduction reversed (unit price at or
below zero, `:84-88`), for any line whose quantity is not below zero (`:89`), and for a correction
at or above zero with no such reversal (`:115-121`); Task 2a.1 widens it, and the history check
beside it, for lines that name no receipt row. What stays: the split must add up to the
correction's total (`:119`) and the restated split to the restated total.

_2026-12-08, PR 2a-i's review: the sentence above on rounding does not describe the pricing an unpaid
bill is issued with. `rateLines` (`packages/menu/src/pricing.ts:225-267`) takes each rate's tax as its
lines' gross less their base, so at each rate fresh minus last equals the change lines' gross: the
€10.05 + €3.05 case holds with a €3.35 dish (base €3.05, tax €0.30), and core checks a supplied split's
base and gross against the lines at every rate. (Corrected 2026-12-09, A1970: `rateLines`, now at `:211-239`, no longer
moves a cent of base to VAT, so Task 2a.4a needs no test of a close that takes one off a row already
on the receipt.) `checkPartialCorrectionHistory` skips the
base check at a rate holding a line naming no receipt row, and at every rate for a correction closing a reopened bill (`closesReopening`; owner, 2026-12-13, A1950 rule 1, "drop the check for reopened bills"); the cap on what corrections take off, less
what they add, applies at every rate where the correction holds a line other than an advance reversal
(nothing where the receipt has no group)._

Then `recordCorrection` (`packages/core/src/record-correction.ts:197`), authorised by the reopening
(below), decides: above zero → substitution naming the latest version, unless an earlier correction
was by differences (§6 D1); zero → to zero by differences.
The close calls `requireEconomicWrite` first, as `give-back.ts:426` does (`recordCorrection` does not
check the clock gate).

**Who authorises the closing correction.** `recordCorrection` checks authority itself
(`record-correction.ts:262-286`): a till session must hold `sale.rectify`, and today's one exception,
`authorizeReopenedCredit`, allows a whole credit only. Staff who reopened with `payment.take` (O9),
the day close (no session) and Finish (O17) all close reopenings, so core gains an authority
`{ reopeningId }`: `authorizeReopening(tx, { reopeningId, correctsSaleId })`
(`packages/core/src/correction-reopening.ts`) accepts only when that `bill_reopenings` row is still
open, `correctsSaleId` is `correctionTargetFor` of the bill's own sale (the invoice itself, never a
correction of it), and `latestVersionOf` of that is the row's `reopened_version_id`; the
authorization names `authorized_by` when set, else `reopened_by`. The right is asked once, at Reopen
(Task 2a.3); the close proves the reopening. It replaces `authorizeReopenedCredit` when Task 3.8
deletes that. An authority change in core: full review path, two Codex run-it seats.

**Where a reopened bill is edited.** A bill keeps its party when it reopens; the party is not
reopened. After Finish table, and for every earlier day's bill, that party is closed, and
`guardParty` (`apps/server/src/parties.ts:483-494`) refuses a closed party: A1914's plan (§4) found
such a bill "sits in the closed party with no table, where no till screen reaches it". So a new
`guardReopenedBillParty(tx, partyId, command, { billId })` (`apps/server/src/reopened-party-guard.ts`, beside
`parties.ts`, which has 2 lines spare; named so as not to clash with the existing `guardBillParty` at `apps/server/src/bill-actions.ts:98`) accepts a party that is not open when `billId` holds an open
reopening, and is used only by the routes a reopened bill's screen calls: cancel a dish, discount,
move a dish to another bill of the same party or a new bill in it, close, print, email. (2026-12-12:
only cancel and dish moves needed it in PR 2a-ii-a; discounts, reprints and emails never check the
party.) New dishes
are refused on such a bill (Task 2b.6). A Counter order has no party and reopens too: the new reopen
does not use `billReopenRefusal`'s `bill.not_at_table`. The till opens a reopened bill whose party is
closed, or whose first receipt is from an earlier day, on its own screen by bill id (Task 3.6).

**"Nothing changed"** compares the bill now with the bill as last closed (the latest version: the
receipt's rows and every earlier correction's lines, matched as "Closing computes one change"
matches them), never with the original receipt, which does not hold a dish added in an earlier
reopening. It is `changeSinceLastClose(tx, deps, cfg, billId): Promise<ReopenedBillChange>` in
`apps/server/src/bill-reopen-change.ts`, the very computation the close files, and "nothing
changed" is `changed` false: no change line and the priced split equal to the latest version's at
every rate. One computation decides both whether to file and what to file, so they cannot
disagree. Totals alone are not enough: one €5 dish swapped for another €5 dish must file. The till's
choice between frame 2b's **Close, no changes** and frame 2's **Email** / **Print the bill** comes
from this same computation, served on the bill read as `changedSinceLastClose` once Task 3.0 makes
it read-only (until then the read does not carry the field).

**Status after closing.** A bill that was `settled` before the reopening (`status_before`) always
goes back to `settled`, with `settled_at` restored, whatever it now owes or overpaid: its sale
already has a settlement (`settleSale` refuses a second, `packages/core/src/settle-sale.ts:68-71`) and
`tenders_reject_post_settlement` (`core.sql:8-14`) refuses new tenders. What it owes or overpaid comes
from PR 4a's read (`closedBillMoney`, Task 4a.1); money taken on it later (frame 8's Pay), or
while it was reopened (O19, Task 2c.1), is a received payment with no tender (Task 4a.2). A bill that was `placed` goes back to `placed`, and
settles as today when the close leaves it paid in full (`settleIssuedOrder`,
`apps/server/src/till-sale.ts:556`), the corrected total read with its correctives
(`readIssuedSales`, `apps/server/src/sale-due.ts:32-70`).

## PR 2a: Reopen on the box — reopen and close

Fiscal: the owner lands each part. Lands as five pull requests (§5): 2a-i (Task 2a.1), 2a-ii-a
(Tasks 2a.2 and 2a.3, the migration), 2a-ii-b (Task 2a.4a with §6 D4), 2a-ii-c (Tasks 2a.4b and 2a.4c, the close) and 2a-iii (Tasks 2a.5–2a.6). 2a-ii-a
builds on A1914 (#5548, landed), which changed `billReopenRefusal`
(`apps/server/src/bill-reopen-state.ts`) and the bill menu.

### Task 2a.1: substitutions admit new rates, increases, a split beside added lines, and print added dishes

_2026-12-16: a line lowering a dish an earlier correction added now names its row. Where the text
below has it name nothing, the dated note in §7, "The change lines", replaces it._

**Files:**
- Modify: `packages/core/src/record-correction.ts:575-581` (drop the "rate the receipt was sold at"
  condition; keep the record-check mirrors below it); core's checks of a supplied split,
  `packages/core/src/partial-correction-breakdown.ts` (`checkPartialCorrectionBreakdown`, `:58-129`,
  and `checkPartialCorrectionHistory`, `:178-280`), with their caller in `recordCorrection`
  (`record-correction.ts:210-220, 385-392`) and its doc comment (`:181-194`); the corrected receipt's reading and printing:
  `apps/server/src/restated-invoice.ts`, `apps/server/src/restated-receipt-lines.ts`,
  `packages/orders-sales/src/receipt-facts.ts:606-640`; and the reader that prints a correction by
  differences (trace it from `printSaleReceipt`, `apps/server/src/till-sale.ts:361`, before writing
  its test; the plan's author did not read it)
- Test: `packages/core/src/record-correction.test.ts`, `packages/core/src/restatement-figures.test.ts`,
  `packages/core/src/partial-correction-breakdown.test.ts`,
  `apps/server/src/restated-invoice.test.ts`, `apps/server/src/restated-full-invoice-copies.test.ts`

**Interfaces:**
- Produces: a supplied split (`partialVatBreakdown`) may stand beside lines that name no receipt
  row: an added dish (quantity, unit price and gross above zero, base from zero to its gross) or a
  negative line naming nothing (lowering a dish an earlier correction added, §7); the correction's
  total may then be at or above zero. A line naming a receipt row is checked as today: a different
  row each (`partial-correction-breakdown.ts:73`), lowering it, its quantity below zero (`:89`
  stays for such a line), at that row's rate and within what is left of it (`:211-220`). Increases
  always name no row (§7), so a line naming a receipt row that adds money stays refused.
  `checkPartialCorrectionHistory` today assumes every line names a receipt row (its doc, `:176`;
  `:212`), and `recordCorrection` reads the receipt's rows for it only when some line names one
  (`onInvoice`, `record-correction.ts:346-348`, passed with `!` at `:389`). It also refuses, as
  `sale.correction_history_unusable`, a split rate at which an earlier correction has a line naming
  no receipt row (`:197-202`, `:252`), which a second reopening that lowers a receipt row meets
  after a first added a dish at that rate; and it checks each rate's base against the receipt's own rounding (`:248-279`), which
  assumes every change at that rate comes off receipt rows. Task 2a.1 leaves lines naming no receipt
  row out of its per-line checks, and skips its rate-by-rate check and that refusal at a rate where
  this correction or an earlier one holds such a line. Whether the comparison of the lines with the
  split rate by rate (`:105-111`) holds as it stands for a fresh-minus-last split, or compares only
  bases at a rate holding an added line, the €10.05 + €3.05 test decides; the PR body says which.
  What stays whatever it finds: the split adds up to the correction's total (`:119`) and the
  restated split to the restated total (`record-correction.ts:561-567`).
- Produces: a restatement may state rates the receipt did not sell at; a restated receipt read
  (`readRestatedInvoice`) returns added lines as ordinary rows (`rows`), not as `reductions`, and nets
  an added row against a later negative line naming no receipt row that stands for the same dish
  line in `sale_line_dishes` (§7): a dish whose rows net to nothing prints no row. (2026-12-14, PR
  2a-ii-b: the line must also charge the same product at the same rate, `apps/server/src/added-rows.ts`;
  a line linked to no dish line nets against added rows of that product linked to none, and stays a
  reduction when it takes off more than they hold or adds money.)

- [ ] **Step 1: failing tests** (the sale: Paella 10.00 and Wine 5.00, both 10%, total 16.50):
  - add Coffee 2.00 at 21%, no `correctsLineId` → `restatesSaleId` is the receipt and the restated
    split has a 21% group (today: `restatesSaleId` null, by differences);
  - after that, Wine off → `restatesSaleId` is the first correction;
  - restated receipt print: a 9.00 receipt (Beer 3.00, Chips 6.00) restated with +2.20 Coffee naming
    no line reads rows Beer 3.00, Chips 6.00, Coffee 2.20, total 11.20, and no `reductions` entry
    (today: Coffee appears as a +2.20 reduction); the same as a full invoice;
  - restated receipt print, Coffee added then taken off again: the same 9.00 receipt, a first
    restatement with +2.20 Coffee naming no line, then a second with −2.20 Coffee naming no line,
    both linked to the same dish line in `sale_line_dishes` (the test links them with
    `linkSaleDishes`, as Task 2a.4a's close will) → the second version reads rows Beer 3.00 and Chips
    6.00 only, total 9.00: no Coffee row and no `reductions` entry;
  - **to the cent, €10.05 + €3.05 at 10%**: a receipt with one row of base €10.05 at 10% (tax
    €1.01), corrected by an added row of base €3.05 at 10% naming no row, with the split sent as
    fresh minus last (base €3.05, tax €0.30: the whole €13.10's tax of €1.31 less €1.01) → files a
    substitution whose restated split is base €13.10, tax €1.31, what pricing the bill fresh gives.
    Rounding the change's tax on its own would give €0.31 and a restated tax of €1.32;
  - in `partial-correction-breakdown.test.ts`: a split beside an added line naming no row, and
    beside a negative line naming no row, is accepted; a line naming a receipt row that adds money,
    or whose quantity is zero or above (`:89`, the control in the other direction the watcher asked
    for on 8 December 18:39), is still refused `sale.correction_breakdown_invalid`, with the same split
    beside an added line naming no row in the same correction; a split
    that does not add up to the correction's total is still refused;
  - a first correction adds Coffee 2.20 at 10% naming no row; a second lowers the Paella's row with
    the split sent → files (the history check no longer refuses the 10% rate because an earlier
    line at it names no row).
- [ ] **Step 2:** run them; they FAIL as stated.
- [ ] **Step 3:** implement. **Step 4:** pass, and `scripts/corrective-sums.test.ts` and the golden
  huella and inmutabilidad tests pass unedited. **Step 5:** commit `-s`.

**PR 2a-i done when:** the tests above pass; AEAT's test service accepts four corrections this task
lets core file: an R5 "S" with a higher total, an R5 "S" with a new rate, a corrected full invoice
(R1 "S") with a higher total, and an R1 "S" with a new rate (the run, its commands and record ids in
the PR body; the substitution plan's test-service procedure,
`docs/superpowers/plans/2026-11-28-substitution-1-correctives.md`); the golden huella and
inmutabilidad tests pass unedited; full review wave with two Codex run-it seats.

### Task 2a.2: the reopenings table and its triggers

**Files:**
- Create: `packages/db/src/schema/bill-reopenings.ts`, test `bill-reopenings.test.ts`
- Modify: `packages/db/src/schema/index.ts` (export), `packages/db/src/classification.ts`,
  `packages/db/triggers/core.sql`, `packages/db/drizzle/0000_baseline.sql` (rebuilt, never by hand)
- Test: `packages/db/src/schema/orders.test.ts` (or the transition cases' file:
  `rg -l 'working_orders_enforce_transition' packages/db/src`), `scripts/behavioural-triggers.test.ts`

- [ ] **Step 1: failing tests** in `bill-reopenings.test.ts`: a settled bill with an open reopening
  goes to `open` and `settled_at` is null; without one it is refused; a second open reopening for the
  same bill is refused; while reopened, setting the bill `placed` without closing the reopening is
  refused, and inserting a tender for its sale is refused; closing sets `closed_*` once and a second
  close is refused; a delete is refused; changing a reopened bill's `party_id` or `invoice_type` is
  refused.
- [ ] **Step 2:** run → FAIL. **Step 3:** schema, triggers, classification, then
  `pnpm --filter @waitron/server migration-baseline rebuild --set core`. **Step 4:** run the new file and the
  guards in §2; commit `-s`.

### Task 2a.3: Reopen

**Files:**
- Create: `apps/server/src/bill-reopen.ts`, `apps/server/src/bill-reopen-api.ts`; tests
  `bill-reopen.test.ts`, `bill-reopen-api.test.ts`
- Modify: `apps/server/src/till-api.ts` (mount), `apps/server/src/errors.ts`,
  `apps/server/src/till-api.profile-actions.test.ts`, `till-api.profile-zones.test.ts`,
  `till-api.session-person.test.ts` (route inventories)

**Interfaces:**
- Produces: `POST /api/working-orders/:id/reopen`, body `{ expectedRevision: number;
  approver?: { personId: string; pin: string } }`, answers the bill as the till's party read returns
  it, read in the reopening's own transaction. `reopenBill(tx, deps, cfg, billId, expectedRevision,
  operator, approver?): Promise<{ partyId: string | null }>`.
- Permission (spec §2.6, O9): `payment.take`, and `sale.rectify` (through `identity.authorize`, a
  holder's `approver` PIN when the person lacks it) when the bill's first receipt
  (`sales.issued_at` of its own sale) is before the current trading day (`beforeCurrentBusinessDay`,
  Task 1.1). Device: `assertMayReopenPrinted` (`apps/server/src/device-session.ts:423`).
- Refusals: `bill.not_closed` (open, no sale); `bill.reopened` (already reopened); money moving,
  reusing `refuseSplitMoney` (`apps/server/src/split-after-print-money.ts:15-29`); `bill.left_unpaid`
  for a bill left unpaid (A1914's own entry reopens it until Task 3.8 ports that entry here);
  `bill.closed_at_zero` when its corrections leave nothing on what stands for the bill (§6 D1);
  `authorization.not_permitted {permission: "sale.rectify"}`. Not `bill.not_at_table`: a Counter order
  reopens, and a bill in a closed party reopens in that party (§7). (2026-12-14, PR 2a-iii's review:
  `invoice_correction.already_open` while the bill's own sale has a correction waiting to be filed;
  filed while reopened, it would postdate the reopening's recorded version and strand the bill.)
- Creates `apps/server/src/reopened-party-guard.ts` (`guardReopenedBillParty`, §7) and moves the cancel
  and dish-move routes' party checks onto it.

- [ ] **Step 1: failing tests**: reopening a placed bill and a settled bill (both today) by staff with
  `payment.take` → open, one open reopening, no sale filed (`sales` count unchanged), payments still
  on the bill; reopening yesterday's bill by staff with no approver → refused naming `sale.rectify`;
  with a manager's PIN → done, `authorized_by` the manager; a pending card payment → refused; a bill
  left unpaid → `bill.left_unpaid`; a paid Counter order → reopens; a bill whose party Finish closed →
  reopens, stays in that party, and a discount on it is accepted while a discount on that party's
  other, not reopened, bill is refused; a bill corrected to zero → `bill.closed_at_zero`
  (24 December, A2353: only when no payment on account is still charged).
  (2026-12-12, found building this task: a discount on a bill whose payments equal its total is
  refused `sale.already_settled` until Task 2a.5 changes `readyToIssue`, so this task's discount and
  cancel tests use a bill whose payments do not equal its total, and the fully paid case is Task
  2a.5's. A discount on a closed party's other, closed, bill is refused `tab.not_open`, by the bill's
  own status; cancel and dish moves there answer `party.not_open`.)
- [ ] **Step 2–4:** run → FAIL; implement; pass. **Step 5:** commit `-s`.

### Task 2a.4: Close — no changes, print, email

_2026-12-16: a close lowering a dish an earlier reopening added now names its row. Where the text
below has the line name no `correctsLineId`, the dated note in §7, "The change lines", replaces it._

**Dispatch as three:** 2a.4a, `changeSinceLastClose` (the change lines, the split as fresh price
minus last version, and "nothing changed", §7), linking every correction line that names no receipt row in
`sale_line_dishes`, and core's `authorizeReopening` (§7); 2a.4b, the close route for `unchanged` and
`print`, the status after closing, the cancelled-dish state and the party guard admitting the new
bill a dish moved to (below); 2a.4c, `email`, reprint and email of
the latest version, and the receipt's payment lines. (2026-12-14, PR 2a-ii-b: when a set menu course's share grows, `changeSinceLastClose` files the
raise as a plain line with no set-menu share, so the printed corrected bill shows the other
courses' shares as taken and the raise as separate lines; money and VAT match fresh pricing. 2a.4c
decides how the latest version prints it.)

(2026-12-14, PR 2a-ii-c, as built, where it differs from the text below: the close takes no
`printerId` and refuses a body naming one, printing on the till's own receipt printer; like Print
the bill, it takes no printer from the request; it checks the bill's revision (`expectedRevision`),
not the party's, so its body carries no party revision; and, as Print the bill does, it refuses while someone else is
editing the bill or dishes on it are not yet sent. Copies and emails go through
`apps/server/src/receipt-version.ts`: the latest version, then each correction by differences filed
after it, each as filed (the watcher, lane L `questions.md`, 14 December 06:45); a raised set-menu
extra prints as filed, a line of its own. A corrected receipt's payments come from
`readSalePayments` (`apps/server/src/sale-payments.ts`). `set_menu.dish_on_reopened_bill` is
retired. Left for PR 3 (Reopen on the till, 3-i-a to 3-ii), still reading the bill's own sale: the till's switch to a receipt, the
dashboard invoice PDF, the order detail's status and reprint list, the dashboard's email retry,
`GET /api/sales/:id/receipt`, `/receipt/retry` and `/receipt/handover`. No till control calls
close-reopened yet.)

(2027-01-01: the till's switch to a receipt (#8230), and `GET /api/sales/:id/receipt`, `/receipt/retry` and
`/receipt/handover` (A2764), now read the latest version.)

(2027-01-01, later: A2764 removed `/receipt/handover`; a printed full invoice counts as delivered.)

**Files:**
- Create: `apps/server/src/bill-reopen-close.ts`, test `bill-reopen-close.test.ts`;
  `apps/server/src/bill-reopen-change.ts` (`changeSinceLastClose`), test `bill-reopen-change.test.ts`;
  in core, `packages/core/src/correction-reopening.ts` (`authorizeReopening`) and its test
- Modify: `apps/server/src/bill-reopen-api.ts`; `apps/server/src/meal-end.ts:120` (a reopened bill
  answers `bill.reopened` there; the till closes through the new route); reprint and email of a
  reopened-and-closed bill print or send its latest version: `printSaleReceipt`
  (`apps/server/src/till-sale.ts:369-372`) and `zonedSale` (`apps/server/src/till-sale-receipt-routes.ts:178-190`)
  resolve `latestVersionOf` of `correctionTargetFor` of the bill's sale; the printed receipt's payment lines list the
  bill's `bill_payments` when its sale was reopened (`readBillTenderLines`,
  `apps/server/src/receipt-payments.ts:98-138`)

**Interfaces:**
- Produces: `POST /api/working-orders/:id/close-reopened`, body `{ how: "unchanged" | "print" |
  "email"; expectedRevision: number; printerId?: string; recipient?: string; requestKey?: string }`.
  `closeReopenedBill(tx, deps, cfg, billId, how: ReopenCloseHow, operator): Promise<{ correctiveSaleId:
  string | null }>` where `ReopenCloseHow = "unchanged" | "printed" | "emailed" | "day_close" | "split"`.
- `how: "unchanged"` on a changed bill → `bill.changed_since_last_close`; `print` or `email` on an
  unchanged bill → closes with nothing filed and still prints or sends the latest version.
- The close route checks the party through `guardReopenedBillParty`. The change it computes starts from
  the row's `reopened_version_id` (§7), and `scripts/write-path-tables.json` gains
  `bill-reopen-close.ts` for `bill_reopenings`.
- Removing all of a dish that a sale line points at keeps it on the bill (2026-12-13, built ahead of
  this task): the receipt-link foreign key refuses deleting it (`sale-line-dishes.test.ts`, "refuses
  deleting a dish line a sale line points at") and `working_order_lines_quantity_ck` refuses
  quantity zero, so `deleteDishes` (`apps/server/src/working-order-removal.ts`) keeps it at its
  quantity, wholly cancelled in `line_service_cancellations`, it and its extras charging nothing;
  `keptCancelledDishIds` (`apps/server/src/kept-cancelled-dishes.ts`) leaves it out of the editable
  basket, moves and Pay for items, and grouping leaves it as it is. Taking all of a dish that sits
  inside a set menu is refused `set_menu.dish_on_reopened_bill`
  (`apps/server/src/reopened-set-menu-cancel.test.ts`); this task's "a set menu's course removed"
  case must lift that refusal.
- **A dish moved off a reopened bill in a closed party** (2026-12-12, measured by the review of PR
  2a-ii-a) lands on a new open bill in that party, where cancelling a dish, moving it back and Print
  the bill all answer `party.not_open`. This task makes the guard
  (`apps/server/src/reopened-party-guard.ts`), which admits only a bill with an open reopening, also
  admit that new open bill. Print the bill does not use that guard:
  `apps/server/src/meal-end.ts:90` calls `runServiceCommand` (`apps/server/src/parties.ts:950`), whose default check wants an open party, and then
  `checkPartyRevision` and `checkAndBumpParty`, which want one too. One test for each of the three:
  cancel a dish there, move it back, print that bill.

- [ ] **Step 1: failing tests** (spec §8.3): reopened and closed with no change → nothing filed,
  status back to what it was, `settled_at` restored; one 100% discount on the Wine → one corrective,
  `restates_sale_id` the receipt; every dish cancelled → one to-zero corrective by differences;
  reopened twice (discount, then a dish added) → the second substitution names the first; a Coffee
  added at 21% → one substitution; Email → the latest version is queued to the address and the bill
  is closed; `unchanged` on a changed bill → refused; after a 100% discount on a fully paid €30 bill
  the bill is `settled` again, `settled_at` restored, and its corrected total is €20.50 (what it
  overpaid is read in 4a.1); a `placed` bill with a dish added stays `placed` with €6.50 to pay; the
  close by staff holding only `payment.take` files (authority `{ reopeningId }`), and a forged
  `reopeningId` for another bill or a closed reopening is refused; a retried close of a reopening
  whose first close filed by differences files nothing more (core's `authorizeReopening` does not
  refuse a second filing under one open reopening by differences, because nothing links a filed
  correction to its reopening until the close writes `corrective_sale_id`, so filing and closing
  are one transaction); while the start waits for its time
  to be confirmed the close is refused (`requireEconomicWrite`); reopen after a dish was added, close
  with no change → nothing filed (the added line is found in `sale_line_dishes`); a bill with an
  advance taken off, reopened and a dish discounted → the substitution keeps the advance's row once;
  a bill-level discount added while reopened → priced; a set menu's course removed; a free item's
  share moves; two of three coffees off. And, from the watcher's changes of 8 December:
  - **Coffee added in reopening 1, taken off in reopening 2** (the 16.50 receipt; first close adds
    Coffee 2.20 at 21%, second close takes it off) → the second close files one substitution
    naming the first correction; its Coffee line is −2.20, names no `correctsLineId`, and is linked
    to Coffee's dish line in `sale_line_dishes`; the restated total is 16.50.
  - **A bill whose earlier correction was by differences** (set up with `recordCorrection` in a
    shape core files by differences: a line naming the Paella's row that adds 11.00, §10.1's last
    row), reopened with Coffee 2.20 added → one correction, filed by differences
    (`restates_sale_id` null), and its print lists Coffee as an added row of +2.20, not as a
    reduction or a "taken off" row.
  - **Nothing changed after an earlier addition**: a bill whose first reopening added Coffee,
    reopened again → `changeSinceLastClose` returns no line (the read's `changedSinceLastClose`
    is Task 3.0's), and Close, no changes files nothing (compared with the bill as last closed, not with the
    receipt, which has no Coffee row).
  - **The split** (`bill-reopen-change.test.ts`): every close sends `partialVatBreakdown` as the
    bill priced now minus the latest version; a close that only lowers receipt rows and one that
    adds Coffee at 21% both file (no `sale.correction_breakdown_invalid`), and each restated split
    equals `priceForIssuance`'s split for the same bill rate by rate, base and tax, and the restated
    total its total. (The rounding case, €10.05 + €3.05 at 10%, is Task 2a.1's.)
- [ ] **Step 2–4:** run → FAIL; implement; pass. **Step 5:** commit `-s`.

**PR 2a-ii-a done when:** the tests of Tasks 2a.2 and 2a.3 pass; the §2 schema guards pass with
core's baseline rebuilt; the golden huella and inmutabilidad tests pass unedited; full review wave.
**PR 2a-ii-b done when:** the tests of Task 2a.4a and of §6 D4 pass; the golden huella and inmutabilidad tests pass
unedited; full review wave with two Codex run-it seats (an authority change in core, §7).

### Task 2a.5: nothing else closes or pays a reopened bill

(14 December, spec O19: the payment, refund, keep-as-tip, Change customer, Make it a full invoice
and one-bill walk-out refusals below land here and are lifted by PR 2c-i or 2c-ii, which builds what replaces
them; Pay for items' by Task 2b.2's pull request. §0's table lists which stay.)

A reopened bill is `open` yet already has a receipt, which no path handles today: every path that
treats an `open` bill as "no receipt yet" must learn about it.

- [ ] **Step 0:** list every server reader of a working order's status `open` and write it into the
  PR body with what it does for a reopened bill (refuses `bill.reopened`; treats it as open on
  purpose, and why; or cannot be reached). Start from
  `rg -n --no-heading '(status[^\n]{0,40}"open"|"open"[^\n]{0,40}status)' apps/server/src -g '!*.test.ts' -g '!testing/**'`,
  which at main `f98f7b96d2` prints 84 lines in 49 files (parties' own `open` status among them;
  those are listed and set aside). A reader the list finds that the files below do not name is
  added to this task. One such reader, found already: the invoice-choice route's
  `readChoiceChangeableOrder` (`apps/server/src/working-order-invoice.ts:180-211`, shared by the
  invoice-type choice, `setOrderInvoiceChoice` `:227`, and the receipt language,
  `setOrderReceiptLanguage` `:294`) accepts any `open` bill and looks for a sale only on a `placed`
  one (`:199-211`), so a reopened bill passes it and the invoice-type write meets the reopening's
  pin on `invoice_type` (§7) as the trigger's unworded refusal. It refuses `bill.reopened` in words
  like the others, for both choices, as it refuses both on a placed bill holding a sale today
  (`:202-211`).

**Files:**
- Modify: `apps/server/src/bill-payment-settlement.ts:251` (`readyToIssue` answers "not yet" while
  reopened, which covers every `issueIfFullyPaid` and `issueHeldBill` caller listed in §10.3);
  `apps/server/src/bill-payments.ts:145` (`requirePayableBill` refuses `bill.reopened`);
  `apps/server/src/bill-overpaid.ts:103` (keep as tip), `apps/server/src/bill-refunds.ts:179`,
  `apps/server/src/give-back.ts:416`, `apps/server/src/unpaid-departure.ts:92`,
  `apps/server/src/bill-actions.ts:114` (merge), `apps/server/src/move-bill.ts:196`,
  `apps/server/src/bill-close.ts:31`, `apps/server/src/table-actions.ts:544-550` (split table), and the
  abandon paths `working-order-held-write.ts:368`, `working-order-counter.ts:427`, `bill-close.ts:57`:
  each refuses `bill.reopened`; `apps/server/src/bill-payment-rows.ts:389` (`readBillFigures` prices the live
  lines while reopened); `apps/server/src/find-bill-bills.ts:109` (a reopened bill's total is its live
  lines)
- Modify, each refusing `bill.reopened` by name before anything is written:
  - `issueUnpaidInvoice` (`apps/server/src/working-order-invoice.ts:430-472`), first thing after
    `requireEconomicWrite`, so every caller gets it: Print the bill (`meal-end.ts:157`), the day
    close (`close-of-day.ts:135`), deferred close (`deferred-close.ts:185`) and unpaid departure
    (`unpaid-departure.ts:123`). It checks nothing today and goes straight to `recordSale`
    (`:447`), which a bill that already has a sale meets as `sales_working_order_id_key`
    (`packages/db/src/schema/sales.ts:219`). Print the bill also refuses at its route,
    `meal-end.ts:120-121`, which today answers `meal_end.already_issued` for any bill that has a
    sale. The day close's `dueBills` (`close-of-day.ts:245-268`) skips a bill with an open
    reopening, so this refusal never stops a day close (Task 2b.3 closes the reopened bills it must).
  - **Make it a full invoice**: `admit` in `apps/server/src/full-invoice-reissue-api.ts:74-84`, when
    any bill in the receipt's `workingOrderIds` holds an open reopening, for both the preview and the
    reissue.
  - **Change customer** (`apps/server/src/customer-change.ts`), when a bill the invoice was issued
    for holds an open reopening: its read (`readCustomerChange`, `:159`) answers the refusal
    `bill.reopened`, as it answers money moving (`:198`), and its press (`changeCustomer`, `:220`)
    refuses it before anything is written, answered 409 (the route's refusal statuses,
    `apps/server/src/customer-change-api.ts:45-56`). A reopened bill that was settled keeps its settlement,
    which is what Change customer reads as paid (`isPaid`, `:111-117`), so without this its move
    would file a credit and a new invoice in the middle of a reopening. (2026-12-08: A1643 PR 8b
    deleted `isPaid`; Change customer now admits an unpaid invoice too, so this refusal covers every
    reopened bill, paid or not. The read (on an invoice it offers) and the press now share one check,
    `standingRefusal` in `customer-change.ts`; the line numbers above are main `db187f7511`'s.) Its till words are written
    with the rest of `bill.reopened`'s till words (the till words each refusal by its code in
    `apps/till/src/i18n/codes.ts`; Change customer's screen reads them through
    `customerChangeRefusal`, `apps/till/src/state/customer-change-words.ts:22`, which maps its own
    sentence for `bill.reopened` ahead of the code's general one). Change customer's sentence: "This
    bill is reopened, so its customer cannot be changed." / «Esta cuenta está reabierta, así que no
    se puede cambiar su cliente.»
  - **Pay for items**: before `reopenIfPrinted` (`apps/server/src/pay-for-items.ts:411-460`), which
    today answers a bill that is not `placed` as sent (`:431`) and goes on to move its dishes to a
    new bill (`moveItemsToNewBill`, `:257-276`, whose `refuseClosedBill` passes an `open` bill,
    `apps/server/src/bill-actions.ts:69-73`).
  - **Moving guests and joining tables** (2026-12-12): `combineParties`
    (`apps/server/src/table-actions.ts:254`) clears the bill number of each of the party's bills and
    then moves the open and placed ones, so a reopened bill answers a raw 500 from
    `working_orders_reopened_bill_held`. It refuses `bill.reopened` before anything is written. One
    case moving guests onto a seated table, one joining tables. Step 0's search misses it, because it
    reads `billsTaking(tx, from, ["open", "placed"])`: also list that function's callers.
  - **Putting right a refused invoice** (2026-12-12): `applyCorrectiveInvoice`
    (`packages/fiscal-verifactu/src/record-remedy-corrective.ts:72`), when the bill of the refused
    invoice's sale, or of the receipt it was made or moved from, holds an open reopening. A
    replacement filed meanwhile changes the document the close must correct, and
    `bill_reopenings_guard_update` then refuses the close (run by PR 2a-ii-a's review). One case for
    the replacement, one for the corrective remedy.
  - **A copied bill** (2026-12-12; as built, watcher, 20 Dec 04:32): every reopened bill carrying a
    restore mark asks "Has this table paid?", whichever came first, since the database
    cannot tell the order. The answer "normal" clears the question and leaves the bill reopened,
    its reopening still open, so whoever reopened it carries on. "Paid on the old box" stays
    refused `bill.reopened`, and the till's sheet does not offer it on a reopened table bill.
- Modify (2026-12-12, found building Task 2a.3): `heldDiscountBillRevision`
  (`apps/server/src/bill-discounts-give.ts:160`) refuses any bill that has a sale with
  `tab.not_open`, so removing a discount from a reopened bill is refused; it accepts a reopened one.
- Test: one case per route in its existing test file, plus `bill-reopen.test.ts`: a discount that
  leaves a reopened bill exactly paid files nothing and leaves it reopened.
  On a fully paid bill reopened in a closed party, giving a discount, removing it, cancelling a dish
  and moving a dish each work. For the routes above,
  each on a reopened bill: Print the bill → `bill.reopened`, `sales` count unchanged; Make it a full
  invoice (preview and reissue) → `bill.reopened`, nothing filed; Change customer on a reopened
  settled full-invoice bill → the read carries the refusal `bill.reopened` and the press refuses it,
  nothing filed (`apps/server/src/customer-change.test.ts`), and the till shows Change customer's
  sentence in English and Spanish (`apps/till/src/state/customer-change-words.test.ts`); the invoice
  choice and the receipt language → `bill.reopened`, not a database error; Pay for items →
  `bill.reopened`, no bill created and no payment taken; and `issueUnpaidInvoice` called directly on
  a reopened bill → `bill.reopened`, not a unique-key error.

**Dispatch as two:** 2a.5a, the payment and refund routes; 2a.5b, the bill and table routes and the
reads.

- [ ] **Steps:** failing cases → run → implement → pass → commit `-s`.

### Task 2a.6: the till's bill read

**Files:**
- Modify: `apps/server/src/parties.ts` (the bill read, `:662-730`), its till type
  `apps/till/src/api/floor-api.ts:160-205` (`PartyBill`)
- Test: `apps/server/src/parties.test.ts`

`parties.ts` has 2 lines spare: the fields come from a new `apps/server/src/party-bill-reopen.ts`,
spread into the bill read in one line; move an existing helper out of `parties.ts` first if needed.

**Interfaces:**
- Produces on each bill: `reopened: boolean`; `closedReceipt?: { number: string; at: string; how: "printed" | "emailed" |
  "filed"; corrected: boolean }` (the latest version's number and time; `filed` when the day close
  issued it); `reopenNeedsRectify: boolean` (first receipt before the current trading day).
- `changedSinceLastClose` moved to Task 3.0 (watcher, 14 December 11:21): `changeSinceLastClose`
  writes the bill's discounts into its lines, as `priceForIssuance` does, and nothing reads the field
  before PR 3.

- [ ] **Steps:** failing read test for each field → run → implement → pass → commit `-s`.

**As built (2026-12-14, PR 2a-iii):** the three fields are added by `readTillPartyBills`
(`apps/server/src/till-party-bills.ts`, from `apps/server/src/party-bill-reopen.ts`), not by
`parties.ts`: the read needs the clock, which `readPartyBills` does not take; `parties.ts` gains only the `reopened` column its copied-bill check reads (removed by PR 2b-i,
20 December, whose restore-mark rule no longer reads it), and the tests
are in `apps/server/src/party-bill-reopen.test.ts`. `changedSinceLastClose` was first built by running the close's own
computation inside a savepoint always rolled back (`withWriteUndone`); the review's run-it seat
measured the cost (below, Task 3.0), and the watcher took the field out of this PR (14 December
11:21): the read runs no trial pricing, and the field returns on Task 3.0's read-only calculation.
The two booleans are optional on the
till's `PartyBill` until Task 3.1 makes them required (required, they break 41 till fixtures). Task
2a.5 also refuses Pay later, taking a booking's payment off, Split a table moving single dishes,
Finish table and an unpaid departure (through `closeParty`) on a reopened bill, found by Step 0.

**PR 2a-iii done when:** the tests of Tasks 2a.5–2a.6 pass; the PR body holds Step 0's list; the
golden huella and inmutabilidad tests pass unedited; full review wave.

## PR 2b: Reopen on the box — split, day close, edits, Finish, full invoices

Fiscal: the owner lands each part. Lands as separate pull requests (§5): 2b-i (Tasks 2b.1 and
2b.5), after 2a-iii; Task 2b.2 in its own pull request (watcher, 20 December 07:07); and 2b-ii
(Tasks 2b.3 and 2b.6; 2b.4 landed as #6496), after 2b-i and 4a-i. The owner answered point 14's fallback on
8 December at 20:32: R1 by differences (Task 2b.5).

**A restore mark on a reopened bill** (watcher, 14 December; goes in 2b-i, and PR 2b lands before
any venue goes live, so no filing can meet it before then). PR 2a-iii's review found that
`isUnansweredCopy` (`apps/server/src/copied-bill-mark.ts`) hides a restore mark set after the bill
was reopened: marked with the real marker, an edited reopened bill's Close returned 200 and filed one
sale and one record. The rule: a bill reopened when a restore or emergency switch marks it keeps
asking "Has this table paid?"; the question's "normal" answer is allowed on it (Task 2a.5's
`bill.reopened` refusal of the answer stays for the "paid on the old box" answer); Close is refused
`copied_bill.unanswered` until the question is answered. Test: a reopened bill marked with the real
restore-marking function (`leaveOpenBillsForStaffTx`, `apps/server/src/bills-left-for-staff.ts`),
then Close → `copied_bill.unanswered`, nothing filed; answered "normal" → Close files.

### Task 2b.1: split order — a reopened bill closes before the bill its dishes went to

**Files:**
- Modify: `apps/server/src/working-order-invoice.ts:430-468` (`issueUnpaidInvoice`) and
  `apps/server/src/bill-payment-settlement.ts:424` (`recordSale` at payment): before issuing any bill,
  close (`closeReopenedBill(…, "split")`) every still-reopened bill that a dish line on this bill links
  to through its sale lines (`sale_line_dishes`); then issue. Same transaction. The same hook runs in
  `closeReopenedBill` itself, so a reopened Bill 2 that took dishes from a reopened Bill 1 closes Bill
  1 first. At payment, the hook runs after the payment is recorded and before the receipt: if Bill 1's
  correction is refused (the clock gate, a fiscal refusal), the captured card payment stays recorded
  and Bill 2 is left unissued, as when issuing fails after a capture today (trace how
  `bill-payment-settlement.ts:424` treats a failed `recordSale` and follow it).
- Test: `apps/server/src/bill-reopen-split.test.ts`
- **Every dish moved off bill 1 (O4)** (measured on PR 2a-ii-b, 2026-12-13): `changeSinceLastClose`
  answers `sale.empty_basket`, because pricing a bill with no dishes for issue is refused, so the
  to-zero corrective of Step 1 needs its own path. With an advance on the bill, giving every dish
  away is accepted, and working out the change then answers `advance.exceeds_bill`.

- [ ] **Step 1: failing tests** (spec §8.3): a reopened Bill 1 (Paella, Wine) moves the Wine to Bill
  2; printing Bill 2 files Bill 1's substitution (Paella only) first, then Bill 2's new receipt (Wine);
  the order of the two `sales` rows is that; Bill 1 is closed `split`. Every dish moved off: Bill 1's
  to-zero corrective, then Bill 2's receipt. Paying Bill 2 in full (no print) does the same. No dish
  line is linked from two live receipts (a query over `sale_line_dishes` and `latestVersionOf`). Bill 1
  and Bill 2 both reopened, the Wine moved from 1 to 2, Bill 2 closed first through `closeReopenedBill`
  → Bill 1's corrective is filed before Bill 2's. A card payment on Bill 2 with Bill 1's correction
  refused → the payment is recorded, Bill 2 not issued.
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

**As built (20 December 2026, PR 2b-i), where it differs from the text above:**
- The step is `closeReopenedSourcesFirst` in `apps/server/src/bill-reopen-close.ts`. It runs before
  `recordSale` in `working-order-invoice.ts` and `bill-payment-settlement.ts`, and inside the close.
  `scripts/bill-sale-callers.test.ts` lists the files that call `recordSale`; it reads text.
- A reopened bill counts as a source only while its corrected document still charges a dish now on
  the bill being issued. A bill closed after the move and then reopened again is left alone.
- A card payment on Bill 2 whose source correction is refused is not issued, and nothing of the
  issue is kept: the payment stays pending, and the next completion pass issues both bills.
- Two reopened bills that each took a dish of the other: the bill closed first is filed first, so
  until the second is filed, in the same transaction, the dish it took is charged on both bills'
  documents. Accepted (watcher, 20 December 10:02): both corrections are written in one
  transaction, so no state in between is stored or printed, and each record is valid on its own.

### Task 2b.2: Pay for items on a printed bill becomes reopen and move

Built in its own pull request, PR 2b-i-b below, which carries what this task leaves out.

**Files:**
- Modify: `apps/server/src/pay-for-items.ts:411-460` (`reopenIfPrinted` calls `reopenBill` and moves
  the chosen dishes to the new bill instead of `reopenToSplitIn`)
- Modify: `apps/server/src/pay-for-items.ts` (`itemsMove`): Pay for items on a bill already reopened
  moves the chosen dishes and takes the payment on the new bill; its `bill.reopened` refusal goes
  (O19)
- Test: `apps/server/src/pay-for-items.printed.test.ts` (its cases now expect one substitution on the
  first bill when the second is paid, not a whole credit at the start; and a reopened bill's Pay for
  items files the first bill's substitution, then the new bill's receipt)

- [ ] **Steps:** rewrite the expected filings test-first (each change named in the PR body under
  "Changed test checks"), run → FAIL, implement, pass, commit `-s`.

- **Found building PR 2a-iii (2026-12-14):** after a reopened bill closes again unpaid (by Print),
  today's `reopenIfPrinted` copies a dish taken wholly off it (kept at price 0) without its
  `sale_line_dishes` link, so the copy stays open holding that dish at €0.00 after the chosen dishes
  are paid. This task's tests include a dish taken wholly off on such a bill: it is not offered, not
  moved, and leaves no bill behind.

### Task 2b.3: the day close closes reopened bills

**Files:**
- Modify: `apps/server/src/close-of-day.ts` (a pass before `issueDue`, `:349-369`): every bill whose
  open reopening started before `rule.dayStartedAt` (`:221`) closes with `day_close`
  (`closeReopenedBill`), in its own issuance transaction like `issueBillAtClose`. The pass reads
  `bill_reopenings` joined to `working_orders` only, never inner-joining `parties` as `dueBills` does
  (`:249`), so a reopened Counter order and a bill in a closed party close too; a new bill made in a
  closed party by moving dishes off a reopened bill (§7) is issued by the same pass. If lane F's PR 5 has
  rebuilt the day close first, add the pass to its structure instead.
- Test: `apps/server/src/close-of-day.reopened.test.ts`

- [ ] **Step 1: failing tests**: a bill reopened yesterday with a 100% discount on one dish → the day
  close files one substitution and closes it; a second run files nothing; a bill reopened today is
  left alone; a reopened bill with no change → nothing filed, back to its status; a closed bill left
  owing by a refund (O14) is handled exactly as today's day close handles a printed unpaid bill (trace
  `dueBills` and the unpaid paths first and write that expectation as found).
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

**As built (25 December 2026, PR 2b-ii), where it differs from the text above:**
- Reopened bills are read in the same transaction as the ordinary ones (`dueReopenings`, `close-of-day.ts`)
  and closed before them, so a bill's correction is filed before the receipt of a bill its dishes moved to.
- A bill reopened after the business day began closes too when an older bill holding its dish is issued.
- Left reopened: a bill with a held dish (_26 December 2026 (A2397): the held dish now comes off and the bill closes_), one whose dishes come to less than an advance (until lane F's piece 3c; _26 December 2026 (A2397): the day close now closes it_), one waiting for a
  restore's answer, one whose first receipt another installation issued (before a switch of box, a restore or a
  change of producer), and one with money under way. The unsent basket of a bill that closes is discarded.
- A bill that now owes exactly nothing is settled at the end of the business day it was reopened in, or at
  the time of the close if that is earlier.
- Sales & takings counts the correction on the day the bill was reopened (`business-day.ts`,
  `top-sellers.ts`; _28 December 2026 (A2458): once that day's report is written, on the day the box closes it_), and Overpaid bills lists the extra of a settled bill reopened on an earlier day, however it
  was closed (`overpaid-bills.ts`).
- In a table already finished, the bills left empty are ended.

### Task 2b.4: Finish table's "Cancel and refund €X" is one reopening (O17)

**Not built in PR 2b-ii (25 December 2026):** #6496 already does the one-press Cancel and refund. Finish
table closing an already reopened bill that was emptied goes to lane N's A2369 PR 2; until then it is refused
`bill.reopened`. _2026-12-27: built in A2369 PR 2: Finish table closes the bill first, with the €0.00 close._

**Files:**
- Modify: `apps/server/src/till-table-routes.ts:355-432` and
  `apps/server/src/finish-party-service.ts:133-256`: when the cancelled dishes sit on a closed bill,
  in one transaction reopen it (`reopenBill`), cancel the dishes (they leave the bill: a dish never
  made comes off), and close it with `print` (one corrective, the corrected receipt queued). Answer
  `{ refundBillId, overpaid }` instead of `refundLinks`; the till's Finish window
  (`apps/till/src/screens/finish-table.ts:651`, 51 lines spare) reads the new answer and opens today's
  refund window (`apps/till/src/screens/till-bill-refund.ts`) for that bill. `apps/server/src/party-close.ts:61`
  (`finishTable`): a reopened bill emptied by cancels is closed with its to-zero corrective, never
  abandoned.
- Test: `apps/server/src/finish-party-service.test.ts`, `bill-editing.finish.test.ts`,
  `apps/till/src/widgets/finish-table-dialog.test.ts`, `apps/till/src/till-app-parties.test.ts`

- [ ] **Step 1: failing tests**: a €40 paid bill with an unserved €12 dish, Finish with
  Cancel and refund → one substitution (€28), one receipt print queued, the answer names €12 overpaid
  on that bill, no `sale.refund` asked; Finish on a paid bill whose every dish is unserved → one
  to-zero corrective and the bill is not abandoned.
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.
- **The Finish window's look (watcher, 8 Dec 16:40):** the owner asked for the whole cancel-items flow to be redrawn; lane B draws it as A1952, fitting O17 unchanged. This task builds the box side and the till's reading of the new answer as written; the Finish table dialog's look comes from A1952's approved frames, not from today's screen. PR 2b-ii's till part waits for those frames; if they are not approved when the box side is ready, the box side lands first with the till change in a follow-up.

### Task 2b.5: full invoices

_2026-12-20 (A2011): once a changed full invoice can be closed, Orders' and the till's
invoice-deliveries Print (`orders-api.ts`, `till-sale-receipt-routes.ts`) also send the bill's earlier
documents still owed (`deliverOwedEarlier`), as their Email already does. Until then they are not
wired: on a reopened receipt bill both refuse `invoice_delivery.full_invoice_required`, and a changed
full invoice's close refuses `sale.correction_unsupported`._

**Files:**
- Modify: `apps/server/src/bill-reopen-close.ts`: when the latest version is a full invoice
  (`invoicedCustomer`, `apps/server/src/split-after-print.ts:329-346`), amounts changed and no dish
  moved → `recordCorrection` with `fullInvoice: true` (R1 "S", 28 Nov D1); dishes moved to another
  bill with some left → bill 1's invoice corrected down by substitution to the same customer, R4
  "S" (spec O18, §6 D3; the R4 "S" shape the refused-invoice replacement already files,
  `packages/fiscal-verifactu/src/record-remedy-replacement.ts:26`; find how a correction asks for R4
  with `rg -n 'R4' packages/core/src apps/server/src/customer-reissue.ts`), and the moved dishes'
  bill issued as a new full invoice to the same customer, which staff may change or make a receipt
  (28 Nov D4's option "b"); both in one reopening → one R1 "S" on bill 1 (Q70); every dish moved
  off → R4 to zero by differences, then the new bills (`recordCustomerReissue` /
  `apps/server/src/customer-reissue.ts:32` as the shape; it credits with `wholeInvoice: true` and
  `reason: "other"`, `packages/core/src/record-customer-reissue.ts:107-109`). The split order of Task
  2b.1 applies.
- Modify, in core (an R4 for part of an invoice): `requireWholeCreditReason`
  (`packages/core/src/correction-eligibility.ts:28-43`) and `recordCorrection`
  (`packages/core/src/record-correction.ts`).
- Test: `apps/server/src/bill-reopen-full-invoice.test.ts`; `packages/core/src/record-correction.test.ts`

**Which reason each correction carries.** For a full invoice the record type follows the reason:
`article_80` files an R1 and `other` an R4 (`correctionRecordType`,
`packages/fiscal-verifactu/src/correction-record-type.ts:17-21`). Amounts changed, with or without a
split → `article_80` (R1 "S"). A split alone → `other` (R4 "S"). Emptied → `other`, as a whole credit
(R4 to zero). Today core refuses `other` on anything but a whole credit of a full invoice
(`sale.correction_unsupported`, `correction-eligibility.ts:39`), so core changes:

- `requireWholeCreditReason` also admits `other` on a correction of a full invoice that is not a
  whole credit; a receipt's correction with `other` stays refused.
- `recordCorrection` refuses `sale.correction_unsupported` before the number is taken
  (`allocateInvoiceNumber`, `record-correction.ts:461`) when a full invoice's correction carries
  `other`, is not a whole credit, and files no restatement: `restatement` is undefined
  (`:423-428`), because `restating` is false (`:397-422`) or because `restatementFigures` answers
  null (its record-check mirrors, `:579-597`). The refusal follows that outcome, not the `restating`
  step. An R4 for part of an invoice is then only ever filed by substitution, never by differences.
- So that a split alone does not meet that refusal, the close's pre-check and core's own decision
  answer from **one** test of "can this be restated" (the watcher, 8 December 18:39: "so no split can
  be let in and then refused at close"). Core exports it: it covers both the condition `restating`
  starts from (every earlier correction restated and names this sale, `:397-400`) and the figures
  `restatementFigures` would build from the same proposed lines, including its record-check mirrors
  (`:579-597`), and `recordCorrection` decides `restating` and `restatement` through the same call.
  The close sends `other` for a split alone only when it answers true; otherwise it sends
  `article_80` and core files an R1 (by differences). If the two cannot share one function (for
  example, a mirror needs something only known after the number is taken), stop and bring the case
  to the watcher before building Task 2b.5.
- **That fallback: the owner answered "R1 by differences (Recommended)"** (picker, 8 December
  20:32; point 14): a full invoice an earlier correction changed by differences, then split alone,
  files an R1 by differences, as written here, and 2b-i builds it. The reason this plan
  proposed R1: no R4 for part of an invoice is ever filed by differences, and no reopened bill is
  left unable to close.

**A bill moved to another customer, then reopened.** Change customer's move of a paid full invoice
(on main) files an R4 "I" to zero on the old invoice and a new F1, linked in `sale_reissues`
(`recordCustomerReissue`, `packages/core/src/record-customer-reissue.ts:141`). Core files any later
correction of the bill's sale against the new F1 (`correctionTargetFor`,
`packages/core/src/correction-target.ts:14-39`, called at `record-correction.ts:223`), and the
close and `authorizeReopening` start from that same invoice (§7). The close files one correction whose
`corrects_sale_id` is the new F1, naming the new customer; never a raw error, and nothing filed
against the old invoice.

_2026-12-12, built in PR 2a-ii-a: Reopen accepts such a bill, and its row names the new customer's
invoice. The same rule covers a receipt made a full invoice, a full invoice corrected in part, and
the replacement of one AEAT refused (`apps/server/src/bill-reopen-full-invoice.test.ts`; add this
task's cases to it). `bill.closed_at_zero` refuses only when what stands is zero, not for the move's
credit. What is left is the close, which starts from that same document (§7). The new invoice's rows
have no `sale_line_dishes` links (only a bill's own sale gets them, through `linkSaleDishes`), so the
close reads each through the row it was copied from (`copiedRowSources`,
`apps/server/src/copied-row-dishes.ts`): a replacement's row through the same-numbered row of the
sale it replaced, a Change-customer invoice's row through the row its credit's same-numbered line
names, and a receipt-made-full-invoice's row through the receipt's row of the same number, or, past
the receipt's last row, through the rows earlier corrections added, in order._

- [ ] **Step 1: failing tests**: in `bill-reopen-full-invoice.test.ts`, one per row above, asserting
  record type (`R1`/`R4`), `S`/`I`, the reason stored on the corrective sale, the customer on each
  new invoice, and exactly one document on bill 1 for each of the first three cases (none of them a
  to-zero correction); a full invoice whose earlier correction was by differences, split alone →
  the owner's answer to point 14: one R1 filed by differences, no refusal; and
  the moved bill above, reopened with a 100% discount on one dish and closed → the expectation as
  traced; and, moved here from Task 2c.3, a paid full invoice reopened, a dish discounted, then
  Change customer → the substitution, then the credit to zero and the new invoice (until this task,
  #6466 refuses it `sale.correction_unsupported`, writing nothing). In `record-correction.test.ts`: a full invoice corrected down by lines naming its rows with
  `reason: "other"`, not a whole credit → files a restatement and the fiscal record is an R4 "S";
  the same on a receipt → `sale.correction_unsupported`; the same on a full invoice whose earlier
  correction was by differences → `sale.correction_unsupported` and the series' next number
  unchanged; the same where every earlier correction restated but core still files no restatement
  (`restatementFigures` answers null for one of its record-check mirrors, `:579-597`; find such a
  shape before writing the case) → `sale.correction_unsupported` and the next number unchanged.
  Each refusal case asserts the outcome (no corrective sale written, no restatement filed), not the
  `restating` step. The shared "can this be restated" test answers true with no earlier correction
  or only restatements, false after one by differences, and false for the record-check-mirror shape
  above. **Agreement test** (the watcher, 18:39): over every case above, the close's pre-check and
  `recordCorrection`'s outcome agree: wherever the pre-check answers true, core files a restatement
  (an R4 "S" or R1 "S"), and wherever it answers false the close sends `article_80` and an R1 by
  differences is filed; no case reaches `sale.correction_unsupported` through the close.
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

**As built (20 December 2026, PR 2b-i), where it differs from the text above:**
- The tests are in `apps/server/src/bill-reopen-full-invoice-close.test.ts` and
  `packages/core/src/record-correction.partial-other.test.ts`.
- There is no separate "can this be restated" check: a close that only moved dishes off sends
  `reason: "other_if_restated"`, and `recordCorrection` files an R4 by substitution when its own
  `restatementFor` answer restates and an R1 (article 80) by differences otherwise.
- A paid full invoice reopened, a dish discounted, then Change customer is still refused
  `bill.reopened`. The route that closes the reopening first is #6466 (PR 2c-ii); whichever of the
  two lands second adds this case's test.

### Task 2b.6: a bill reopened from an earlier day takes no new dishes

**Files:**
- Modify: the draft save and send routes (`apps/server/src/till-draft-routes.ts:201, 243, 360`):
  refuse `bill.reopened_away` when the bill's open reopening has `reopenNeedsRectify` (its first
  receipt is before the current trading day) or its party is not open (§7). Cancels, discounts and
  moves stay allowed.
- Test: `apps/server/src/till-draft-routes.test.ts` (or the file holding those routes' cases)

- [ ] **Steps:** failing case (a dish saved to yesterday's reopened bill is refused, and to today's
  reopened bill whose party Finish closed; a discount is accepted on both) → run → implement → pass → commit `-s`.

**As built (25 December 2026, PR 2b-ii), where it differs from the text above:**
- The check (`refuseDishOnEarlierReceipt`; _since A2397 `refuseEarlierDaysDish`, which also refuses a bill never
  reopened, and which the Counter's sends, a held dish's send and the guest's phone call too_) reads the box's clock itself and is called in three places, and
  `refuseAddedFood`, which refuses an edit only when it adds food, in three:
  - the draft save route (`till-draft-routes.ts`). Taking a held dish back into the basket still works, and a
    save with no new line is accepted, even one that raises a quantity; sending is then refused.
  - `placeGroups` (`order-group-submission.ts`), which sends a basket and a direct order.
  - `saveHeldOrderIn` (`working-order-held-write.ts`), the Counter's save and a payment that sends its basket.
    It refuses a line that matches no stored one, and on one that does a higher quantity, an extra the dish does
    not have, or more of one it has. Changing a stored dish's note or variant, taking an extra off, lowering the
    dish and removing it are accepted.
  - `updateOrderLine` (same file), the change of one dish already on the bill, by the same rule.
  - `changeGuestDish` (`guest-dish.ts`), a guest's change of a dish not yet started, by the same rule.
  - `quoteTableOrder` (`guest-send.ts`), a guest's order from their phone, answered `bill.closed` with this code
    as its `reason`. It is not in `tableOrderTarget`, which a guest cancelling a dish on hold also goes through.
- The till shows the refusal's sentence at a table (`TABLE_REFUSALS`) and at the Counter (`ACTIONABLE_REFUSALS`).
  The Counter also shows the sentence for `bill.reopened`, which Send answers.
- A receipt the day close issued counts on the day the bill was opened (_28 December 2026 (A2458): or, once that
  day's report is written, on the day it is issued_). `reopenNeedsRectify` still goes
  by the time it was issued, so 3-i-a cannot use it to hide New order.
- A finished table's bill was already refused `party.not_open`, so nothing was added for it.
- Found on the way, and already so before this pull request: sending a reopened Counter order whose dishes
  were never sent (`POST /api/working-orders/:id/place`) answered 500. It is now refused `bill.reopened`,
  whatever the day of its receipt.
- Tests: `apps/server/src/reopened-earlier-receipt.test.ts`; the guest's in `guest-send.test.ts` and
  `guest-dish.test.ts`; the till's in `till-app-drafts-bills.test.ts`, `till-app-bill-payments.test.ts`,
  `till-app-discounts-refusals.test.ts` and `till-app-counter-pay.test.ts`; sending a reopened Counter order in
  `bill-editing.add-abandon.test.ts`.

**PR 2b-i done when:** the tests of Tasks 2b.1 and 2b.5, and the restore-mark test ("A restore
mark on a reopened bill", above), pass; AEAT's test service accepts
2b.5's shapes: an R4 "S" with lower amounts than the full invoice it corrects (not filed there
before: question 6 of the adviser email files one with the amounts unchanged), an R1 "S" lower for a
split with an amount changed, and an R4 to zero by differences followed by new full invoices to the
same customer (the run, its commands and record ids in the PR body; the procedure of PR 2a-i); the
golden huella and inmutabilidad tests pass unedited; full review wave with two Codex run-it seats
(an eligibility change in core).
**PR 2b-ii done when:** the tests of Tasks 2b.3 and 2b.6 pass; the golden huella and
inmutabilidad tests pass unedited; full review wave.

---

## PR 2b-i-b: Pay for items through the reopened bill, and moving dishes off a reopened bill

Task 2b.2 as first built (branch `feat/one-refund-2b-pay-items`, worktree
`waitron-feat-one-refund-2b-pay-items`), plus the two fixes the watcher named (20 Dec 07:07). Both defects
are on `main` through the plain move off a reopened bill, so each fix goes where both routes pass: the move
(`moveDishes`) and the close (`changeSinceLastClose`). Line numbers are as at the time of planning. "Measured" means
run in a throwaway worktree with a scratch patch, removed afterwards.

**Reuse search.** Searches: `git grep -n "bill_share"`; `git grep -n "rehome\|setMenusHeldWhole\|giveDiscountsAgain\|crystallis"`;
`git grep -n "moveDishes(\|resolveMoveLines(\|checkCoveringPayment("`; `git grep -n "asked:"`; the regroup path of
`bill-reopen-change.ts`; `packages/adjustments/src/reports.ts`; `restated-receipt-lines.ts`; Task 2b.1's tests;
verifactu's `scripts/live-aeat.mjs` modes.
- `homesOfShares` / `keepSharesOfRegroupedLines` (`set-menu-regroup.ts:201`, `:253`), the open bill's share move.
  **Used as is**; it reads pending discounts only (`:259-260`).
- `giveDiscountsAgain` (`split-after-print-discounts.ts:31`) and `copyBillDishes`' list-price restore
  (`split-after-print.ts:545-558`): the copy route's way of turning a printed bill's discount records back into
  pending discounts. **Extended:** the restore moves into one shared function, and `giveDiscountsAgain` takes only
  the last record of each chain (`reports.ts:181`).
- `moveDishes` (`bill-actions.ts:353`), called by both routes (`pay-for-items.ts:291`, `till-bill-move-routes.ts:123`).
  **Extended:** one hook.
- `checkCoveringPayment` (`bill-payments.ts:559-569`), `refuseDiscountsNotHolding` (`bill-discounts-crystallise.ts:130`),
  `refuseGoodwillGivenAway` (`bill-reopen-change.ts:187`), and the source finder `nextSource` (`bill-reopen-split.ts:42`).
  **Used**, for fix 1's check before money moves.
- `draftsOf`'s "take off whole and charge again" path (`bill-reopen-change.ts:425-434`). **Not used:** measured,
  it files Daily −14.00 / +14.00 and the corrected receipt prints "comp 14.00".
- Core's `checkPartialCorrectionBreakdown` / `checkPartialCorrectionHistory` (`partial-correction-breakdown.ts:62`,
  `:250-263`) and Task 2b.1's `liveReceiptsByDish`
  (`bill-reopen-split.test.ts:104-141`, moved to `src/testing/`). **Extended.**
- `readReducedDishIds` (`set-menu-freeze.ts`): deleted if the comped-Sirloin cases
  (`pay-for-items.set-menus.test.ts:684`, `:695`) still pass without it (`readGivenDiscountDishIds` freezes a pending comp).

**What a person sees.** On the till, the sentence before Pay for items on a printed bill says the receipt is corrected, not cancelled (on the copy route the correction takes it to zero), and the guides' two Pay passages say the same. The printed corrected receipt is still main's: it lists a dish that left at 100% off, until the next pull request
("Printing (C5)" below); and on a printed bill staff can be asked about bill 1's discounts (fix 1).

**What a person can do when it lands.** Pay for items on a printed receipt reopens it in place (no whole credit,
no copied bill); paying the new bill files one substitution of the first receipt, then the new receipt. It works
on a bill already reopened; an earlier day's bill takes a holder's PIN, and until 3-i-a someone without `sale.rectify` who brings no
approver takes the copy route (watcher, 21 Dec 01:43); a bill left unpaid keeps the copy route
until 3.8a. Discounts stay right when dishes move off a reopened bill, by either route, and a dish that moves off
is taken off the first receipt even when the price does not change.

**Fix 1: the whole-bill discount's share.**
- **Cause.** Printing runs `crystalliseBillDiscounts` (`bill-discounts-crystallise.ts:434`). It writes each
  discount into the line prices and deletes the pending rows. Reopening (`bill-reopen.ts:31-83`) does not put them
  back. So when a move breaks the Lunch menu, `keepSharesOfRegroupedLines` returns at `:260` and the share is lost.
- **Fix.** In `moveDishes`, before `resolveMoveLines` (`:381`), on each reopened bill of the move (the source and a
  reopened destination): if any of its lines has `list_unit_price_gross` set, restore list prices and hold the
  receipt's discounts again on the same bill. Crystallising sets that column and the restore clears it, so the
  hook runs once per reopening.
- **Ordering.** Held-again discounts take positions before any discount given during the reopening, as they were
  given first. Two percentages combine in position order, as `workOutBillDiscounts` combines them on an open bill.
- **Measured.** The plain move leaves €3.10, as a never-printed bill does (branch: €7.60); Pay for items matches
  the never-printed bill. Over the 96 neighbouring files only `:720` (below) newly fails.
- **Why at the move, not at reopen (C6), measured over the same files.** Holding again at reopen changed 8 tests,
  7 of which move no dish, 4 of those in money or filing: a later unchanged reopening would file +2.28 (`bill-reopen-change.test.ts:1007`); "5.00 off the bill" after a
  cancelled burger charged the wine 17.00, not 19.14 (`reopened-removed-dish.copy.test.ts`); a close was refused
  `sale.correction_amount_invalid` (`reopened-removed-dish.test.ts:308`); an expected correction was not filed
  ("charges back a discount taken off"). The rest were displays and refusals (order detail, Given free sheet,
  `bill.receipt_not_reducible`). So it stays at the move.
  _23 December 2026 (A2295): Reopen now holds them again as well. The watcher accepted 17.00 in place of
  19.14; the move keeps its call for Pay for items._
- **Ask before money moves (C3).** The owner's rule (spec 2026-11-27 §6.6: "we alert the waiter to this just
  before creating the invoice …") refuses before any money moves, for "Pay for items, for the new bill" and any
  payment completing a bill, cash or card (a card when it starts). Paying or printing bill 2 also makes bill 1's
  corrected receipt (Task 2b.1's split close), so `checkCoveringPayment`, Print the bill and Pay for items' preview
  and payment also check each reopened source the split close will close (`nextSource`), as moved:
  `refuseDiscountsNotHolding` (`adjustment.no_longer_applies`, listing bill 1's discount) and
  `refuseGoodwillGivenAway` (`bill.dish_holds_goodwill`). Only after a card was captured does the split close take
  `asked: options.moneyMoved !== true && …` (`bill-payment-settlement.ts:481`), writing a discount that stopped
  holding as it stood, with its activity entry; `changeSinceLastClose` takes `asked` from its caller instead of
  `true` (`:136`). Measured today: `:720` ("takes a dish its Daily's discount reduced") refused
  `adjustment.no_longer_applies` at the split close, after the cash was taken.

**Fix 2: a set-menu dish leaving at an unchanged price.** Measured rows of the printed Daily: Soup at 0.00 (linked
to the Soup), Hake at 0.00 (linked to the Hake), and "Daily menu" at 14.00 (linked to no dish).
- **Cause.** `draftsOf` writes a line only where money comes off (`bill-reopen-change.ts:444`,
  `if (off === 0) return []`). So the split is empty and `changed` is false (`:176`). Measured: the plain move
  followed by Print closes "unchanged" and files nothing.
- **Server.** A receipt row charged 0.00 that no correction has named, some of whose dish lines have left the bill,
  gets a 0.00 line naming it. The line takes the quantity of the dishes that left (the whole quantity when all
  left). The existing zero-group code (`:154-160`) then makes `changed` true.
- **Core (C1).** Under `closesReopening`, core (today refused at `:104` and `:136`) accepts a 0.00 line only when
  the invoice row it names was charged 0.00, earlier 0.00 lines plus this one take no more than the row's quantity
  (checked in `checkPartialCorrectionHistory`), and it is not a deduction; a total of 0.00 only when the change has
  nothing but such lines.
- **Measured** with a looser version: both routes file a 0.00 substitution before the new receipt, and the 96
  files are unchanged apart from the targets. A first attempt without "no correction has named it" changed two
  cases: an unchanged later reopening filed again.
- **What AEAT receives (C2).** An R5 "S" (R4 "S" for a full invoice, O18) whose `Desglose` and `ImporteTotal`
  equal the version it replaces, with `ImporteRectificacion` equal to those same figures. `restate` drops the
  0/0 group (`restatement-figures.ts:22-40`).
  R4: verifactu `full-invoice-changes` case B2, an R4 "S" with identical figures and recipient, was `Correcto` in
  runs 46304877213 and 46378840924 (waitron `docs/superpowers/plans/2026-11-28-substitution-2-full-invoice-changes.md:40-69`).
  R5: no live run exists (`restatement-corrections` cases (a)–(k) have none; the 0.00-total corrections at
  `bill-reopen-change.test.ts:425`, `:1007` each move a split). Before the owner lands, a verifactu PR adds case
  (l), a receipt of 14.00 then an R5 "S" with the same figures; its result goes in the PR body (open point 3).
- **By differences.** It is reachable when an earlier correction of the receipt is not a restatement of it
  (`correction-restatement.ts:121-125`). Then the 0/0 group goes into the record's `Desglose`
  (`fiscal-verifactu/src/backend.ts:713`), giving an R5 "I" of all zeros. Case (m) of the same verifactu PR sends
  one. If AEAT refuses it, the move off such a bill is refused before anything is written.
- **What changes in cases that file today.** With no move: nothing (both hooks need a dish to leave). After a move,
  the substitution's money changes in fix 1's case: that is the fix. Where a 0.00 dish leaves while the price also
  changes, the correction gains a 0.00 line, with its figures unchanged. The golden hash and immutability suites
  run unedited as a gate. They cannot tell these apart, so they are not evidence of the record.

**Printing (C5): not in this pull request (watcher, 22 December 2026 04:50).** The first build left out of the
corrected receipt every row whose dishes had left the bill, by working its rows out backwards from the filed
corrections. That was taken out again: some papers did not add up to their total. The corrected paper is
main's, which lists a dish that left at 100% off. The next pull request keeps the lines the box has just priced with the
correction and prints those on every copy (`docs/backlog.md`, "A corrected receipt still lists the dishes
that left").

_2026-12-23: built. The box keeps the lines in `bill_reopenings.printed_lines` when a reopened bill closes
with a correction, and the corrected paper prints them (`apps/server/src/restated-receipt-lines.ts`). The
backlog entry named above is finished and gone. This also replaces "still main's" under "What a person sees"
and "The corrected receipt's printing is main's" under "As built"._

**The two report-only differences: both fixed by fix 1** (measured). `:654`: the new bill's 10% record names the
printed one again. `:701`: the report counts 2, as for a bill never printed (it counts only the last record of a
chain, `reports.ts:181`).

**Tests (failing first, both routes each time).**
- `pay-for-items.preview-discounts.test.ts`: `:1060` and a plain-move case, each €3.10; two moves hold the 10%
  once; moved off and back, then Close, files nothing; a 10% held again plus a 5% given while reopened equals the
  never-printed bill; a dish moved onto a reopened bill under its printed whole-bill 10% takes it.
- `pay-for-items.set-menus.test.ts`: `:760` and a plain-move case (a 0.00 substitution before the new receipt, no
  dish on two live receipts); a comped dish moved off; two Dailies, one Soup
  moved (1 of 2 taken off); `:720` by method, cash and reader card each refused `adjustment.no_longer_applies`
  naming bill 1's 10%, nothing written, no card charged, then paid after Remove; the captured-card fallback (set up
  by a fixture) written as it stood with its activity entry; a dish with a give-back refused
  `bill.dish_holds_goodwill` before money moves.
- Full invoice: a set-menu dish leaving at an unchanged price files an R4 "S" with identical figures.
- The live-receipts query also counts a 0.00 row no correction has named. Today it counts only rows with money
  left (`:130`), so it passes this defect unfixed.
- Core: one refusal case each for a 0.00 line naming a charged row (the reader's experiment: the 14.00 Daily row),
  a quantity past the row's, and a deduction. The zero-total and zero-gross refusals outside a reopening close
  (`partial-correction-breakdown.test.ts:329`, `:331`) are unchanged.
- `bill-reopen-change.test.ts`: the 0.00-line case, a later unchanged reopening filing nothing, and the
  by-differences case.
- **Changed test checks:** `:760`'s filed money goes from a −14.00 credit to a 0.00 substitution (O4, Task 2b.2: a
  split files a substitution, not a whole credit); `:720` is now refused before the payment (§6.6); `:654` and
  `:1060` read the corrected receipt instead of pending rows (the bill closed at the payment); `:701` drops its
  copy lookup; the three refusal flips of Task 2b.2's first build stay.
- The 8 full-invoice cases (`pay-for-items-full-invoice.test.ts`) pass once rebased onto 2b-i (Task 2b.5).

**Size.** Measured over Task 2b.2's first build: 12 files, +506 / −168. Production is 6 files,
+115 / −26. Tests are 6 files, +391 / −142. Fixes, estimated: production about +150 / −20 (about −35 more if
`readReducedDishIds` goes), tests about +420 / −60. PR about 310 production and 1,010 test lines changed. Plus one
verifactu PR (cases (l), (m), about 60 lines) and its live run. **Landing:** the owner lands it (it files and
touches core's fiscal check: per-task reviews and the full wave); after 2b-i and the verifactu run, before 3-i-a.

**Open points for the watcher.**
1. Another agent is editing `packages/core` now. Recommendation: rebase fix 2's core change onto theirs.
2. Asking about bill 1's discounts before money moves (§6.6) means a printed bill can refuse where a never-printed
   one pays. Recommendation: accept; it follows the owner's rule. Writing them as they stood everywhere would need
   the owner, because it overrides §6.6.
3. If AEAT refuses case (l), fix 2 has no filing to make. Recommendation: hold this PR's fix 2 and ask the owner.
   Fix 1 and Task 2b.2 can land alone.
4. The printing rule changes paper for moved dishes that were charged, too. Recommendation: include it; a moved
   dish printing on bill 1 is on two receipts.

**Watcher's clearance (20 Dec 08:04), folded in; these win over anything above.**
1. **The discount check must not trap staff.** Pay for items reopens, moves and pays in one transaction
   (`pay-for-items.ts:617-700`), so refusing over bill 1's discount would undo the reopen and leave the bill
   printed, and Remove works only on an open, reopened, or placed-with-no-receipt bill
   (`bill-discounts-api.ts:56-60`), which the till cannot reach before 3-i-a. So a printed bill whose move would
   break one of its discounts keeps today's copy route (`reopenToSplitIn`) until 3-i-a, as a bill left unpaid keeps
   it until 3.8a. Open point 1's "check before money moves" applies only where the bill is already reopened. Test it
   through the till's own routes, from where a refusal would leave the bill.
2. **The corrected receipt is paper a guest sees.** The PR carries, beside its `Design rule change:` line, lane
   rule 5's two lists: **Current design:** the receipt as on main (no approved drawing exists); **Pieces used:**
   `restated-receipt-lines.ts`. Lane P reads the before and after receipt pictures before READY FOR OWNER.
Open point 2 (AEAT refuses case (l) → hold fix 2, ask the owner; fix 1 and 2b.2 land alone): yes. Open point 3: yes.

**As built (21 December 2026, PR 2b-i-b), where it differs from the text above:**
- A new column `working_order_lines.split_from`, with no foreign key, names the line a line was split
  off; the core starting migration is rebuilt, and three clauses of the
  `working_order_lines_require_open_parent_update` trigger (`packages/db/triggers/core.sql`) compare it with
  the old value as they do the line's other columns (watcher, 20 Dec 16:13, A).
- `nextSource` (`apps/server/src/bill-reopen-close.ts`) also finds a source bill by product where no
  receipt row links a dish.
- `withReceiptDiscountsHeldOnRefusal` (`split-after-print-discounts.ts`): when a payment is refused
  `adjustment.no_longer_applies`, the receipt's discounts are held again in a transaction of their own and
  the payment runs once more, so the refusal names discounts Remove can take.
  Removed on 23 December 2026 (A2295): a reopened bill holds its receipt's discounts already.
- Pay for items keeps the copy route (`reopenIfPrinted`, `pay-for-items.ts`) for a printed bill whose
  move would break one of its discounts or take a dish below the goodwill given back on it, found by a
  trial run that is undone (`breaksInPlace`), and for an earlier day's printed bill paid by someone
  without `sale.rectify` who brings no approver (`reopenWantsRectify`, `bill-reopen.ts`; watcher,
  21 Dec 01:43).
- The check before money moves (`refuseSourcesNotClosing`) closes the first bill as the payment
  would and undoes it, so anything that close refuses is refused first, in the preview and at the
  start. A payment that would complete the bill only together with replaced cards that may still be
  charged is checked the same way, except for discounts, which a late card writes as they stood.
  While a card payment that would complete a bill holding its dishes may still be charged, a
  change to the first bill, or a refund of any of its payments sent to the bank, that would stop it
  closing is refused `order.payment_in_flight` (`refuseStoppingPendingPayment`). An online payment that would
  close a reopened bill is refused `bill.reopened` (2026-12-23).
- The corrected receipt's printing is main's, so open point 4 and change 2 of the clearance above no longer
  apply here (watcher, 22 December 2026 04:50).
- A close made by moving dishes off sends its correction as other corrections go: a full invoice's the way
  the invoice went, an A4 printer included; a receipt's emailed when the receipt was only emailed,
  otherwise printed, else emailed, else listed as not delivered. No failure to send one undoes the payment (`closeAndDeliverReopenedBill`; 2026-12-23).
- Task 2b.1's `liveReceiptsByDish` became `dishesChargedTwice` in `apps/server/src/testing/live-receipts.ts`.
- The tests are in `reopened-set-menu-leaving.test.ts`, `reopened-move-discounts.test.ts`,
  `reopened-sources-discounts.test.ts`, `pay-for-items.reopened.test.ts` and core's
  `record-correction.reopening.test.ts`.

## PR 3: Reopen on the till (frames 1, 1b, 2, 2b, 8)

Lands as three pull requests (§5): 3-i-a (Tasks
3.0–3.5: the read-only pricing, the picker tags and frames `1-closed`, `1b-closed-dish`, `2-reopened`,
`2b-reopened-unchanged`, `8-closed-underpaid`), after 2b-ii, 2c-i and 4a-i, landed by the owner because
Task 3.0 changes how the close works out what it files; 3-i-b (Tasks 3.6, 3.7 and
3.9: frame `7-receipt`'s **Reopen bill** row, an earlier day's bill on its own screen, Counter
orders, guides), after 3-i-a and once lane P's frame for Task 3.6 exists, landed by lane L; and 3-ii (Task 3.8),
which deletes today's reopen (a filing path) and carries the migration, landed by the owner. The
receipt window's Dishes and An amount go in 3-ii, so the receipt needs its replacement first; the
rest of frame 7 is PR 4b-ii. Pieces: §3's table. Words: spec §5.

### Task 3.0: one read-only pricing calculation for the close's preview and the close

The watcher (14 December 11:21): "performance findings are fixed, not carried (owner rule). Nothing
reads `changedSinceLastClose` until PR 3, so take it out of the party bills GET in this PR [...]
Make the reviewer's fix — ONE read-only pricing calculation used by both the preview and the close,
so the two cannot drift — the first task of PR 3's plan, through the normal plan review."

PR 2a-iii first filled `changedSinceLastClose` by running `changeSinceLastClose` (which writes the
bill's discounts into its lines) inside a savepoint rolled back, on every floor refresh, holding the
venue's write lock. The review's run-it seat counted every statement in a SQLite trace of one bill's GET, transaction
statements included: 38 on a printed bill, 59 once reopened unchanged, 73 with a held discount (the
branch's own spy on statements prepared or run counts 39, 60 and 76 for the same three, and 39, 36
and 38 once the field came out); a second connection got
`database is locked` during the savepoint and took the lock after the GET.

- Build one read-only pricing calculation that both the close's preview and the close use, so the two
  cannot drift; the close applies its writes from that answer. The bill read's
  `changedSinceLastClose` returns on it (`apps/server/src/party-bill-reopen.ts`, the till's
  `PartyBill`), with the cases Task 2a.6 first had, the full-invoice case made exact: a reopened bill with nothing changed is false;
  with a dish added, or a discount given, true; a bill whose receipt was made into a full invoice
  reads as changed exactly when its close would file a change (Task 2b.5; Task 2a.6 read it as changed
  whenever its close could not be worked out); the read makes no write but the session check's
  change-log drain, and opens no savepoint (`party-bill-reopen.test.ts`'s statement check).
- [ ] **Steps:** write Task 3.0 in full (Files, Interfaces, tests) → fresh-context plan review →
  build test-first → commit `-s`, all before Task 3.1.

### Task 3.1: the till's client and the picker tags

**Files:**
- Modify: `apps/till/src/api/floor-api.ts` (`PartyBill` fields from Task 2a.6; `reopenBill(billId,
  {expectedRevision, approver?})`, `closeReopenedBill(billId, {how, expectedRevision,
  recipient?, requestKey?})`); `apps/till/src/screens/table-bill-controls.ts:20-33` (`owes()`) and
  `:163-168` (the dot)
- Test: `apps/till/src/api/client.test.ts`, `apps/till/src/screens/till-table-order-screen.bill-switcher.test.ts`

The tags, in order: Reopened (`reopened`); "€6.50 to pay" (closed, still owed); "€9.50 overpaid"
(today's `table.bill_overpaid`); "Paid" (closed and settled). Each is muted text after " · "; the
"Paid ✓" mark (`data-paid-mark`) goes. New keys: `table.bill_reopened` (Reopened / Reabierta),
`table.bill_to_pay` ("{amount} to pay" / "{amount} por pagar").

- [ ] **Steps:** failing picker tests for the four tags in both languages → run → implement → pass →
  commit `-s`.

To decide here: on a reopened bill the bill read's amount due and still owed stay at the filed
amount while total and outstanding follow the live dishes (PR 2a-iii's review). Nothing can be paid
on a reopened bill. The till already shows a reopened bill's money two ways: the bill picker
(`billSwitcher`, through `owes()`) shows a reopened bill that is not on screen at its still owed, the
filed amount; the bill on screen, in the picker and in its actions heading, shows Pay's amount
(`footPayAmount`), which for a reopened bill with no payments is its live total. Decide which
payments count as kept on a reopened bill, which amount the till shows for it, and what the till
offers to take.

### Task 3.2: frame 1, a closed bill

**Files:**
- Create: `apps/till/src/screens/closed-bill.ts` (the closed line, the Reopen bill button and the
  frame 1/8 foot, so `till-table-order-screen.ts`, 13 lines spare, only calls it), test
  `closed-bill.test.ts`
- Modify: `till-table-order-screen.ts` (`#orderSummary()`, `:2327-2334`; `#billActions()`,
  `:4986-5050`; `#billDocumentItems()`, `:5161-5202`: **Reopen bill** shows for any closed bill the
  person may reopen, in today's place), `apps/till/src/widgets/sent-orders.ts:742-802` (no Serve all
  on a closed bill), `apps/till/src/screens/bill-money-notice.ts:82-93` (**View payments** is a
  primary-text link beside Paid whenever the bill has a payment, not only after a refund)
- Test: `apps/till/src/screens/till-table-order-screen.closed-bill.test.ts`

What it draws (spec §4 frame 1): no New order section and no basket; dish rows end in their price
(no chevron, no ⋮); totals Total and Paid with View payments; the muted line `bill.closed_line`
("Closed. Receipt {number} printed at {time}." / "Cerrada. Ticket {number} impreso a las {time}.",
with `emailed`/`issued at the day close` variants and the "Corrected receipt" variants of §5; `{time}`
by `formatClockTime`; for a bill closed before the current trading day, `bill.closed_line_earlier`
"Closed. Receipt {number} printed {when}." / "Cerrada. Ticket {number} impreso el {when}." with
`{when}` by `formatRecentMinute` (DESIGN.md "Day and time"); frame 1 draws only today's, so the PR
carries a `Design rule change:` line for it); one full-width secondary **Reopen bill** (`split.action`); Send disabled.
Pressing Reopen bill calls `reopenBill`; a `sale.rectify` refusal opens
`till-supervisor-override-dialog` for a holder's PIN, then retries with `approver`.

- [ ] **Steps:** failing tests for each item above (and that Reopen bill sends `approver` after a
  PIN) → run → implement → pass → commit `-s`.

### Task 3.3: frame 1b, a dish on a closed bill

**Files:**
- Modify: `apps/till/src/widgets/sent-dish-sheet.ts:207-232` (a closed bill's sheet: the dish facts,
  the sentence `bill.closed_dish` "Bill 1 is closed: its receipt is printed." and one `wt-answer-row`
  with `chevron` **Reopen Bill 1 to change this dish**; no Cancel or Discount rows);
  `apps/till/src/screens/till-table-order-sent-dishes.ts:748-815` (6 lines spare: put the closed-bill
  branch in `sent-dish-sheet.ts`); `apps/till/src/state/cancel-answers.ts:321-365` (delete the
  `billStatus === "settled"` answers `cancel.paid_still_charge` and `cancel_item.refund` and their
  notes `:329-337`; delete the keys) and `cancelOptions`' settled branch (`:159-162`, which offers
  `keep_charge` and `refund`); lane N's sent-dish sheets keep both branches until this task
  (§5)
- Test: `apps/till/src/widgets/sent-dish-sheet.test.ts`, `apps/till/src/state/cancel-answers.test.ts`,
  `apps/till/src/till-app-cancel-sheet.test.ts`

- [ ] **Step 1: failing tests**: tapping a dish on a closed bill opens the sheet with the facts line
  ("1 · €9.50 · sent 20:41 · served"), the sentence and the one row; pressing the row reopens the bill
  and the same sheet then shows that dish's usual Cancel, Discount and Change rows; no answer reads
  "Cancel and refund".
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

### Task 3.4: frames 2 and 2b, a reopened bill

Left by PR 2b-i for the first PR that lets staff reach a reopened bill (this one), each to be fixed or
refused there: moving dishes into an existing bill keeps that bill's own invoice choice, so a dish
from a reopened full invoice can land on a receipt; Pay for items on a reopened full invoice issues
to the company; Counter and Find a bill still offer "Paid on the old box" on a reopened bill, which
the box refuses `bill.reopened`.

- **Must fix before 3-i-a lands (watcher, 2026-12-20 23:17, approving both deferrals from PR 2b-i-b's
  review). Each starts with its failing test.** On a paid bill, which Finish table's "Cancel and refund"
  reaches from the till (#6496), the first is fixed for a dish outside the set menu (A2293, #6878,
  2026-12-23).
  - Cancelling a dish on a reopened bill that holds a Daily's 10% and a whole-bill discount answers
    500 `server.internal` on `main` (`433a838108`, finding 8 of PR 2b-i-b's review). Steps: a Soup and
    a Sirloin in a Daily with 10% off, and a Water; a second whole-bill discount added before printing
    (7%, or 3.33 off); served, printed, reopened (`/reopen`); the Water cancelled. Without the second
    discount the same cancel answers 200, but on a printed unpaid bill with only the Daily's 10% it takes
    off 0.10 for a 2.00 Water (A2294).
    The set menu is priced again without its filed discount (`removeFromLine` calling
    `regroupBills`, `apps/server/src/working-order-removal.ts`).
    _Fixed on 23 December 2026 (A2295): Reopen holds the receipt's discounts again._
  - Printing one bill of a party closes another reopened bill of the party that a cancel, not a move,
    left short of a product (`nextSource`, `apps/server/src/bill-reopen-close.ts`). Steps: 2 kg of ham
    sold by weight and a Soup; Pay for items pays 1 kg and the Soup (bill B); B reopened and its ham
    cancelled; the party's first bill printed. B's −30.00 correction is filed inside that print and B
    ends settled; the amount is right but B should stay reopened until its own close.
  - Remove the copy route Pay for items keeps for a printed bill whose move would break one of its
    discounts (`breaksInPlace`, `apps/server/src/pay-for-items.ts`) once Remove reaches a reopened bill on
    the till (watcher, 2026-12-20 08:04, change 1).
  - Bring a holder's PIN to Pay for items on the till (the preview and the payment request) for an
    earlier day's printed bill, and remove the earlier-day copy route (`reopenWantsRectify`) (watcher,
    2026-12-21 01:43).
  - A dish's discount is lost when a bill is reopened a second time (already on `main`; watcher, 2026-12-22
    03:58). Steps: a Soup and a Water printed (8.00); reopened, 10% off the Soup (7.40), closed; reopened,
    the Water given away. The bill is filed at 6.00 instead of 5.40.
    _Fixed on 23 December 2026 (A2295): Reopen holds the receipt's discounts again._
  - A dish whose price came off while its bill was reopened, but which stayed on the bill, can go onto a new
    receipt first (review of PR 2b-i-b, 2026-12-22). Pay for items corrects the old receipt first; these
    do not:
    - Moving it by hand. Steps: Soup, Water and Tarta printed; reopened, a Ham moved on so Soup and Ham
      become a Daily, closed; reopened, the Soup moved to a new bill, that bill printed. Only the new
      6.00 receipt is filed, and the first bill stays reopened, 5.00 too high.
    - A dish given away while reopened, before its receipt was made a full invoice, and then moved off:
      no 0.00 line names it, so the invoice still lists it at 0.00 (`leaveOutEarlierLeft`,
      `apps/server/src/bill-reopen-change.ts`). The amounts are right.
  - Paying for the items of a bill whose card was declined closes the bill they came from, even when that
    bill was closed and reopened again since (`nextSource`; review of PR 2b-i-b, 2026-12-22). The same
    happens to a bill still reopened after a declined card: other edits under way on it are filed, and
    sending a basket waiting there is then refused `bill.presented`. The amounts are right.

**Files:**
- Create: `apps/till/src/screens/reopened-bill.ts` (the notice and the foot), test
  `reopened-bill.test.ts`
- Modify: `till-table-order-screen.ts` (`#notices()`, `:2985-2993`: replace today's
  `table.bill_credited` line, `apps/till/src/state/reopened-bill.ts:146-159`, with the tinted notice of
  §3);
  `bill-money-notice.ts` (while reopened: Overpaid or Still to pay as the last line, and the
  2 December pair under Overpaid, as on any bill, O19)
- Test: `apps/till/src/screens/till-table-order-screen.reopened.test.ts`

What it draws (spec §4 frames 2, 2b, as amended by O19 and redrawn by lane P): picker **Bill 1 ·
Reopened**; above Sent, the tinted notice (§3) with bold "Reopened" and muted "When the bill is
settled, its corrected receipt prints by itself." (`bill.reopened_notice`; Spanish in spec §5);
dishes act as on an open bill; New order and the basket shown (not for a bill reopened from an
earlier day, Task 2b.6); totals update live; still to pay → the open bill's foot **Pay €6.50**
(`#paySection`); overpaid → the 2 December pair under the totals (`overpaidActions`) and
`bill_refund.closes` _(2026-12-22: deleted by #6723; draw only the pair)_; money exact → one primary **Close, no changes** (`bill.close_unchanged`, "Close,
no changes" / "Cerrar sin cambios"); **Print the bill** and **Email** in the bill's ⋮ while reopened,
each calling `closeReopenedBill({how: "print"})` or, after `renderInvoiceEmailDialog`
(`apps/till/src/widgets/invoice-email-dialog.ts:36-80`), `{how: "email", recipient}`. Leaving the
bill (back to the floor, another bill or table) on the till that reopened it sends
`closeReopenedBill({how: "unchanged"})` and ignores `bill.changed_since_last_close`. After a Pay or
refund that settles it, the bill shows frame 1 with the corrected closed line.

- [ ] **Step 1: failing tests**: the notice text in both languages; a reopened bill owing shows Pay and
  paying it shows frame 1; a reopened bill overpaid shows Refund and Keep as tip, and refunding shows
  frame 1; money exact shows Close, no changes; Print the bill and Email in the ⋮ send their `how`;
  leaving an unchanged reopened bill sends `unchanged`, and leaving one reopened on another till sends
  nothing.
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

### Task 3.5: frame 8, closed and still to pay

**Files:**
- Modify: `apps/till/src/screens/closed-bill.ts` (foot: one primary **Pay €6.50**, today's Pay);
  `till-table-order-screen.ts:5022-5030` (**Record unpaid departure** stays in the ⋮ for a closed bill
  still owed; **Reopen bill** also there)
- Test: `till-table-order-screen.closed-bill.test.ts`

- [ ] **Steps:** failing tests (tag "€6.50 to pay", the larger Still to pay line, the corrected closed
  line, Pay opens today's Pay) → run → implement → pass → commit `-s`.

**The till's walk-out on a reopened bill** (watcher, 19 Dec 23:22, on #6466 point 1). The till records
a walk-out through Close without paying (`close-without-paying.ts`), which still refuses
`bill.reopened`; 2c-ii (#6466) made only the `unpaid-departure` route close a reopened bill first, and
no till screen calls that route. #5992 removed the till's Record unpaid departure row (watcher, 16 Dec
03:14), so this task gives the walk-out its own way in and makes a reopened bill's walk-out close the
bill first, as #6466's route does.

### Task 3.6: Reopen from a receipt (frame 7's row), and an earlier day's bill on its own screen

**Files:**
- Modify: `apps/till/src/widgets/ticket-actions.ts:28-52` (a **Reopen bill** row, circular-arrow icon,
  nothing at the right); `apps/till/src/screens/till-receipt-screen.ts`; the opening path in
  `till-app.ts` (33 lines spare; put the handler in a new `apps/till/src/till-app-reopen.ts`)
- Test: `apps/till/src/screens/till-receipt-screen.test.ts`, `apps/till/src/till-app-reopen.test.ts`

Reopen bill on a receipt reopens the bill and opens it at its table when the bill is from the
current trading day and its party is still open; otherwise on the bill's own screen, by bill id: the
table screen's bill view exactly as frames 2, 2b and 8 draw it, with the receipt number in place of
the table name, no bill picker and no New order (Task 2b.6), every edit going through
`guardReopenedBillParty` (§7). It is not A1914's Find a bill screen, which is a table picker. No frame draws
this header: lane P's frame for it is a dependency of 3-i-b (§5); the lane builds to that frame.

The same rule decides where a bill recorded as an unpaid departure reopens once Task 3.8a (3-ii) has
ported A1914's entry; 3.8a builds and tests that case.

- [ ] **Steps:** failing tests for both openings → run → implement → pass → commit `-s`.

### Task 3.7: Counter orders

**Files:**
- Modify: `apps/till/src/widgets/bill-note-menu.ts:40-84` (a closed Counter order's ⋮ gains **Reopen
  bill**); `apps/till/src/screens/till-counter-screen.ts` (3 lines spare: the closed and reopened
  states come from `closed-bill.ts` and `reopened-bill.ts`)
- Test: `apps/till/src/screens/till-counter-screen.test.ts`

- [ ] **Steps:** failing tests (a paid Counter order reopens from its ⋮, which the box allows since
  Task 2a.3 no longer refuses `bill.not_at_table`, and shows the notice and the Email / Print foot) → run → implement → pass → commit `-s`.

### Task 3.8: delete what Reopen replaces

**Dispatch as three:** 3.8a ports A1914's "reopen a bill left unpaid" entry onto `reopenBill`: its
route and refusals stay; the whole credit it filed at reopen becomes the one corrective at close
(each changed expectation in A1914's tests named in the PR body under "Changed test checks"); 3.8b
deletes the box's names below; 3.8c deletes the till's. The names reach about 49 files: 3.8b and 3.8c
each start by listing their own.

**3.8a, where a bill left unpaid reopens** (spec §2.3 and frame 7): at its table when the bill is
from the current trading day and its table still holds it; otherwise on the bill's own screen (Task
3.6), never at a table. A1914's **Reopen at** picker (The counter, then tables) is offered only in
the first case. Failing tests first, in `apps/till/src/till-app-reopen.test.ts`: a bill left unpaid
today whose table still holds it → reopens at that table; one left unpaid yesterday → reopens on its
own screen, and no **Reopen at** picker is shown; on the box, reopening either files nothing until
it closes (no credit at reopen).

A bill closed by Close without paying (A1986): its dishes taken off stay off when reopened; move that
close onto `reopenBill` (watcher, 2026-12-10 03:44). A1986's first pull request (#5716, open on that
date) changes `reopenToSplitIn`, `openSplitBill` and `copyBillDishes`, which this task deletes:
whichever lands second carries the other's case.

**Files:**
- Delete: today's reopen screens (`apps/till/src/screens/cancel-credit.ts`'s `split` mode and
  `apps/till/src/widgets/cancel-credit-dialog.ts`'s `mode="split"`, `split.done`); the give-back
  window's **Dishes** and **An amount** choices (`apps/till/src/widgets/give-back-dialog.ts:679-704`;
  **The tip** stays until PR 4b); on the box, `POST /api/working-orders/:id/split-after-print`
  (`apps/server/src/till-drawer-and-cancel-routes.ts:144-178`), `splitAfterPrint`, `reopenToSplitIn`,
  `openSplitBill`, `copyBillDishes` (`apps/server/src/split-after-print.ts`), `carryReceivedPayments`
  and `packages/payments/src/carry.ts`, the `reopened_from` column, index and triggers
  (`packages/db/src/schema/orders.ts:137-139, 185-193`, `core.sql:874-899`) and the abandoned→reopened
  branch of `bill_payments_guard_update` (`core.sql:52-67`), with core's baseline rebuilt;
  `reopenedChainIds` and `lastReopenedBill` (`apps/server/src/reopened-bills.ts`) once their callers
  (`bill-payments.ts:244`, `pay-for-items.ts:392`) no longer need them; `authorizeReopenedCredit`
  (`packages/core/src/correction-reopen.ts`) and the `reopenedBillId` authz of `recordCorrection`
- Test: delete the split-after-print and reopen-with-advance test files' cases for the deleted path;
  rewrite `reopen-with-advance*.test.ts` on `reopenBill` where the case still describes behaviour
  staff meet (list each in the PR body)

- [ ] **Step 1:** trace every caller of each name above (`rg -n '<name>' apps packages scripts`) and
  write the list into the PR body. **Step 2:** delete; run the server and till test files that named
  them and the §2 schema guards. **Step 3:** commit `-s`.

**PR 3-ii done when:** the tests above pass with core's baseline rebuilt and the §2 schema guards
green; the PR body lists every caller traced; the golden huella and inmutabilidad tests pass
unedited; full review wave.

### Task 3.9: guides and pictures

- [ ] Update `apps/server/src/guide/{en,es}/table-service.md`: reopening a closed bill, closing it,
  the earlier-day PIN; delete the split-after-print and "Cancel and refund on a closed bill" passages.
  In all five languages, say that the day close closes a bill left reopened and changed, and that its
  corrected receipt is emailed, printed, or listed under **Alerts** (left out of PR 2b-ii: until this
  PR, the guide's **Reopen bill** cancels the receipt instead).
  Its `#copied-bill` section lists both answers; on a reopened table bill the till offers only "Not
  paid".
- [ ] Pictures of the receipt row, an earlier day's bill on its own screen and a reopened Counter
  order beside their frames (390 and 1024, light and dark, English and Spanish); lane P's finish
  review.

Every screen PR carries its own pictures (§2), so 3-i-a carries those of frames 1, 1b, 2, 2b and 8
beside the frames, lane P's finish review, and its `Design rule change:` lines: the picker tag
replaces "Paid ✓"; a closed bill's dish rows end in their price; a reopened bill's notice is the
table screen's tinted notice, not a `wt-banner`.

**PR 3-i-a done when:** the tests of Tasks 3.0–3.5 pass; the pictures, lines and lane P's finish
review above are in the PR; full review wave.
**PR 3-i-b done when:** the tests of Tasks 3.6 and 3.7 pass; Task 3.9's guides, pictures and lane
P's finish review are in the PR; full review wave.

---

## PR 4a: Money on the box

Risk trigger (money totals, a trigger change): full review path; lane L lands it. Lands as two
pull requests (§5): 4a-i (Tasks 4a.1–4a.2), after 1-i (it can be built beside 2a, but rebases onto
2a-iii's `bill.reopened` refusals before landing), and 4a-ii (Task 4a.3, the migration), after
4a-i.

A refund's parent is the bill payment before the bill settles, and the sale and tender after
(`refunds_parent_ck`, `packages/db/src/schema/refunds.ts:119-123`); today the bill route refuses closed
bills (`requireRefundableBill`, `apps/server/src/bill-payments.ts:123-134`) and only the receipt's
give-back reaches tendered payments. A settled bill's read forces Outstanding and Overpaid to zero
(`apps/server/src/bill-balance.ts:307-311`) and lists only refunds whose parent is the payment
(`readPaymentsAndRefunds`, `apps/server/src/bill-payment-rows.ts:119-140`).

### Task 4a.1: the bill read tells the whole money story

**Files:**
- Create: `apps/server/src/closed-bill-money.ts`, test `closed-bill-money.test.ts`
- Modify: `apps/server/src/bill-balance.ts:63-95, 194-196, 203-232, 307-311`;
  `apps/server/src/bill-payment-rows.ts:119-140`; `apps/server/src/find-bill-bills.ts:111-119, 140-143`
  (paid and state from the same function; its `earlierDay` at `:218-243` moves to
  `beforeCurrentBusinessDay` with the injected clock); the till's types in
  `apps/till/src/api/payments-api.ts`
- Test: `apps/server/src/bill-payments-api.test.ts`, `find-bill-bills.test.ts`, `receipt-payments.test.ts`

**Interfaces:**
- Produces: `closedBillMoney(tx, billIds: string[]): Promise<Map<string, { kept: number; owed: number }>>`
  (cents): kept = for each tendered payment, its tender amount less its tip less completed refunds of
  applied money; plus each received payment no tender names, net of its refunds. owed = sale total plus
  its correctives (`correctivesOf`) less kept. An advance counts once: the sale total already has its
  deduction, so the advance's tender, which sits on the advance's own sale, is left out of kept.
  `refundsOfPayments(tx, paymentIds)` lists both kinds of
  refund under their payment (a tender refund through `tenders.bill_payment_id`).
- Produces on `BillPaymentView`: `refundable: { applied: string; tip: string }` (what is left to
  refund); `refundableWithoutOwing: string` (its tip left plus min(its applied left, the bill's
  overpaid)); `move: { allowed: true } | { refusal: "bill.payment_settled" | "bill.refund_in_progress" |
  "bill.advance_not_moved" }`. `BillBalance` for a settled bill carries real `outstanding` and
  `overpaid`. Replaces `givenBackAfterSettling`.

- [ ] **Step 1: failing tests**: a €30 bill paid by one €30 card, closed, then €10 refunded through
  the tender → the read lists the refund under the payment and shows Still to pay €10 (today 0);
  a reopened-and-closed bill lowered to €20.50 → overpaid €9.50; `refundableWithoutOwing` on a €33
  card payment carrying a €3 tip on a paid bill → €3.00; on a bill €9.50 overpaid with no tip → €9.50;
  `move` answers `bill.payment_settled` for a tendered payment; a €50 bill with a €20 advance taken off
  and €30 paid by card reads paid, not €20 overpaid.
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

### Task 4a.2: one refund route for any payment

**Files:**
- Modify: `apps/server/src/bill-refunds.ts:179-423` (`refundBillPayment` becomes `refundPayment`;
  `issuedExtra` limit `:293-297` goes); `apps/server/src/bill-payments.ts:123-134`
  (`requireRefundableBill` accepts placed and settled bills, refuses `bill.reopened` and abandoned);
  `apps/server/src/tender-refund-reservation.ts:174-208, 489` (a `mayLeaveOwing` option that skips
  `refuseBeyondPlainRoom`, O14); `apps/server/src/bill-payments.ts:239-265` (`findSubmission` also
  finds tender refunds of the bill's payments); `apps/server/src/bill-payments.ts:142-165`
  (`requirePayableBill` accepts a settled bill that owes, frame 8; that payment gets no tender);
  `apps/server/src/unpaid-departure.ts:92` (frame 8's ⋮ **Record unpaid departure** on a settled bill
  that owes: trace what it does today on a settled bill, then make it record the owed amount and file
  nothing)
- Test: `apps/server/src/bill-refunds.card.test.ts`, `tender-refund-reservation.test.ts`,
  `bill-payments-api.test.ts`

**Interfaces:**
- Produces: `refundParentOf(tx, paymentId): Promise<{ kind: "payment" } | { kind: "tender"; saleId:
  string; tenderId: string }>`; the route `POST /api/working-orders/:id/payments/:paymentId/refunds`
  keeps its body (Task 1.2's rule) and reserves through `reserveTenderRefund` and
  `carryNewTenderRefund` (`apps/server/src/tender-refunds.ts:134-165`) when the parent is a tender.
  `refuseAdvanceRefund` stays until PR 5.

- [ ] **Step 1: failing tests**: on a settled €30 bill, refund €10 of the card to the card → a tender
  refund, the card provider called with the capture of that payment, the bill now owes €10 (no
  `tender.refund_needs_correction`); the same request sent twice → one refund; a refund leaving the
  bill owing, then Pay €10 cash on that settled bill → received, no tender written, the bill reads
  paid; a refund on a reopened bill → `bill.reopened` (until PR 2c-i lifts it, O19); a settled bill left owing €10, then Record
  unpaid departure → recorded for €10, nothing filed.
- [ ] **Steps 2–5:** run → FAIL; implement; pass, plus `packages/reporting/src/cash-up.test.ts`,
  `cash-up-tender-refunds.test.ts`, `daily-close.test.ts` and
  `apps/server/src/bill-payments.cash-up.test.ts` (payments with no tender on settled bills); commit
  `-s`.

### Task 4a.3: move a whole payment

**Dispatch as two:** 4a.3a, the table, both packages' trigger changes and the baselines, with the
schema tests; 4a.3b, the route, `findSubmission`, the receipt's lines and cash-up.

**Files:**
- Create: `packages/db/src/schema/bill-payment-moves.ts` (append-only: `id`, `bill_payment_id`,
  `from_working_order_id`, `to_working_order_id`, `moved_by`, `moved_at`, `submission_id` unique per
  source bill), its test; `apps/server/src/payment-move.ts`, `payment-move-api.ts`, tests
- Modify: `packages/db/triggers/core.sql:52-70` (`bill_payments_guard_update`: allow
  `working_order_id` to change when the payment stays `received`, the source and target are `open`,
  `placed` or `settled` and not abandoned, no tender names the payment, and no refund on it is pending;
  the flipped cases in `packages/db/src/schema/bill-payments.test.ts:1530, 1534` are named in the PR
  body); `packages/payments/triggers/payments.sql:9-14` (drop "old bill abandoned", keep "the bill
  payment is already on the new bill" and `sale_id` null); core's and payments' baselines rebuilt
  (`--set core`, `--set payments`); `apps/server/src/bill-payments.ts:239-265` (`findSubmission` finds
  a payment that moved off the bill, so a resent Pay does not charge twice);
  `apps/server/src/receipt-payments.ts:98-138` (a paid target's receipt lists untendered payments);
  `scripts/write-path-tables.json` if it lists the new table's writer
- Test: `apps/server/src/payment-move.test.ts`, `payment-move-api.test.ts`, route inventories
  (`till-api.profile-actions.test.ts`, `till-api.profile-zones.test.ts`, `till-api.session-person.test.ts`)

**Interfaces:**
- Produces: `POST /api/working-orders/:id/payments/:paymentId/move`, body `{ submissionId: string;
  toBillId: string; expectedRevision: number; toExpectedRevision: number }`, answers both bills'
  `BillBalance`. `movePayment(tx, deps, cfg, fromBillId, paymentId, req, operator)`. Permission
  `payment.take` (spec §2.6). A card payment moved onto a bill that already has a sale is linked to
  it (`payments.sale_id`, as `linkBillCardPaymentsToSale` does at issuing); onto a bill with no sale,
  `sale_id` stays null. Refusals: `bill.payment_settled` (a tender names it, D2),
  `bill.refund_in_progress`, `bill.advance_not_moved`, money in flight (`refusePaymentInFlight`), a
  target abandoned or the same bill. Moves `bill_payments.working_order_id`, and for a card,
  `payments.working_order_id` with `sale_id` null; writes the `bill_payment_moves` row; raises both
  bills' revision; then `issueIfFullyPaid(…, { moneyMoved: true })` on both (a reopened one closes by itself
  when the move settles it, PR 2c-i). Files nothing. Cash-up counts the payment under the bill it now pays (the department
  can change after the fact; the plan's call, listed in the PR for the owner).

- [ ] **Step 1: failing tests** (spec §8.3 and Review focus 4): a €30 card payment moved from Bill 1
  (open) to Bill 2 (open, another table) → both bills' totals right, no `sales` row added; then a card
  refund of it reaches the same provider capture; a printed-unpaid Bill 1's reprint no longer lists
  it; a resend of the original Pay to Bill 1 does not take a second payment; moving a tendered payment
  → `bill.payment_settled`; with a pending refund → `bill.refund_in_progress`; an advance →
  `bill.advance_not_moved`; moving the payment that makes Bill 2 exactly paid settles Bill 2; a card
  payment moved from a printed, unpaid Bill 1 to a printed Bill 2 → its `payments.sale_id` is Bill 2's
  sale.
- [ ] **Steps 2–5:** run → FAIL; implement; pass, plus the §2 schema guards and
  `packages/reporting/src/cash-up.test.ts`, `cash-up-tender-refunds.test.ts`; commit `-s`.

**PR 4a-i done when:** the tests of Tasks 4a.1–4a.2 and the money-total tests (§10.4) pass; full
review wave.
**PR 4a-ii done when:** Task 4a.3's tests, the money-total tests (§10.4) and the §2 schema guards
pass with both baselines rebuilt; full review wave.

## PR 4b: Money on the till (frames 3–7)

Screen PRs; lane L lands them. Lands as three pull requests (§5): 4b-i (Tasks 4b.1 and 4b.4:
frames `4-refund`, `4b-refund-tip`, `4c-refund-amount` and `3-closed-overpaid`), after 3-ii; 4b-ii
(Tasks 4b.2, 4b.3, 4b.5 and 4b.7: frames `5-payments`, `5b-payment-actions`, `6-move-payment` and the
rest of `7-receipt`, and the guides), after 4b-i and 4a-ii; and 4b-iii (Task 4b.6, the last-dish
question), after 4b-ii. Pieces: §3's table. Words: spec §5.

### Task 4b.1: frame 4, the refund window

**Files:**
- Modify: `apps/till/src/widgets/bill-refund-dialog.ts` (162 lines spare): **Refund method** is a
  full-width `wt-segmented-control` **To the card** / **In cash** (keys `refund_payout.to_card`,
  `refund_payout.in_cash`; legend: a new key `refund.how` with the words of today's
  `give_back.how`, "Refund method" / «Cómo devolver» / «Com retornar», since `give_back.*` goes with
  4c; **12 December 2026: the owner chose "Refund method" in English, replacing "How to refund"; the
  Spanish stays «Cómo devolver»**), no hint line, replacing
  `refundPayout`'s radios (`apps/till/src/widgets/refund-payout.ts`; delete it and
  `cashPayoutNote` once no caller is left); a cash payment shows **In cash** alone; opened from a
  payment's ⋮, **What to refund**: a `wt-segmented-control` of the `refundableWithoutOwing` figure
  alone ("€3.00") and **An amount** (`refund.an_amount`), the latter showing `amountEntry` labelled
  **Amount to refund** with the muted line `refund.up_to_owing` ("Up to {max}. More than {free} leaves
  {bill} owing."); no bar when the figure is zero; opened from Overpaid, no bar and the fixed
  "Reason: Overpaid"; opened from a payment's ⋮, the reason is chosen from the venue's refund reasons
  (spec §4 frame 4), and on an overpaid bill Overpaid is among them and chosen first (the plan's call:
  the spec names only a bill that is not overpaid); titles by kind (`bill_refund.title_card`, `_cash`, `_advance`; Overpaid keeps
  `bill_refund.overpaid_title`); the native "whole"/"part" radios (`#howMuch()`, `:753-782`) go.
  `apps/till/src/screens/till-bill-refund.ts`: the approval step only when the person lacks the
  permission the payment's `refundNeeds` names for the chosen payout (Tasks 1.2, 1.4).
  _2026-12-21 (A2118, #6488): `cashPayoutNote` is already deleted, at the owner's request.
  `refund-payout.ts` also holds the words of the Refund buttons (`refundText`, `overpaidPayout`,
  `extraPayout`), so do not delete the whole file._
- Test: `apps/till/src/widgets/bill-refund-dialog.test.ts` (and `.a11y`, `.unsaved`),
  `apps/till/src/till-app-bill-payments.test.ts`

- [ ] **Step 1: failing tests**: the pick-one bars and their default (the figure chosen when above
  zero); An amount shows the field and the muted line with both amounts; refunding €5 of a €33 payment
  with €3 free sends `appliedAmount` and `tipAmount` split tip first; a cash payment shows no bar; the
  three titles; a refund leaving the bill owing is sent (no client cap at the free figure).
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

### Task 4b.2: frames 5 and 5b, the payments sheet and a payment's ⋮

**Files:**
- Create: `apps/till/src/widgets/bill-payments-sheet.ts` (a `wt-step-sheet` titled
  `bill_pay.payments`; one `wt-answer-row` per payment with `payment-icon`, bold what — "Card ending
  0817", "Cash" — and muted "€30.00 · 21:04" in `description`; a ⋮ that opens the 5b step; the bill's
  Total, Paid and Overpaid or Still to pay lines under the list via `billTotalPair`; today's refund
  lines from `paymentRow` under a refunded payment; a payment whose card refund is waiting shows the
  waiting line and no ⋮), test `bill-payments-sheet.test.ts`
- Modify: `apps/till/src/widgets/bill-payments-list.ts` (keep only the refund-lines helper the sheet
  uses; the per-row Refund button goes); `apps/till/src/widgets/bill-pay-dialog.ts` (0 lines spare:
  delete the `paymentsOnly` mode, `:188` and `#paymentsView()` `:1855-1864`, which this sheet replaces;
  Pay's own payments list stays); `bill-money-notice.ts` (View payments opens the sheet)
- Test: `apps/till/src/till-app-bill-payments.test.ts`, `apps/till/src/widgets/bill-pay-dialog.test.ts`

5b (spec §4): a step headed by the payment, muted "Paid €30.00 at 21:04 on Bill 1", two
`wt-answer-row`s with `chevron`: **Refund** (opens frame 4 for this payment) and **Move to another
bill** (frame 6), the latter only when `move.allowed`; an advance's step has **Refund** only.

**An advance before PR 5** (if lane F's **Paid in advance** row and refund have landed first, use them
here instead). Until PR 5 draws frame 5's advance row, a payment that paid an advance
(`hasTicket`) shows in the sheet with no ⋮: refunding it is refused until PR 5 (`refuseAdvanceRefund`,
Task 4a.2) and moving it always is (`bill.advance_not_moved`), so a ⋮ would offer only refusals. Its
row is otherwise drawn like the others, with the ticket line `paymentRow` draws under it today
(`data-payment-ticket`, `apps/till/src/widgets/bill-payments-list.ts:161`).

- [ ] **Steps:** failing tests for each item, and: a bill holding an advance payment lists that row
  with its ticket line and no ⋮ (no `wt-row-actions` in the row) → run → implement → pass → commit
  `-s`.

### Task 4b.3: frame 6, move a payment

**Files:**
- Create: `apps/till/src/widgets/move-payment-step.ts`, test `move-payment-step.test.ts`
- Modify: `apps/till/src/api/payments-api.ts` (`movePayment(billId, paymentId, body)`);
  `apps/till/src/screens/till-table-order-move-panel.ts:12-132` (reuse `tableTargetPicker` and
  `billTargetPicker`; export what the step needs)
- Test: `apps/till/src/till-app-bill-payments.test.ts`

What it draws (spec §4 frame 6): title "Move card ending 0817 (€30.00)"; muted "The whole payment
moves to the bill you choose."; the table's name as a small bold muted heading, then this table's
other bills as `wt-answer-row`s ("Bill 2 · Ana", muted "Still to pay €30.00" / "Paid" / "€x
overpaid", `chevron`); a separate row **Another table…** (`table.move_dishes_another_table`) opening
the table chooser, then that table's bills. Tapping a bill moves at once and closes the sheet. A
`bill.refund_in_progress` refusal shows today's waiting words.

- [ ] **Steps:** failing tests (this table's bills listed with their states; Another table… then its
  bills; tap sends `movePayment` with both revisions; the refusal text) → run → implement → pass →
  commit `-s`.

### Task 4b.4: frame 3, closed again and overpaid

**Files:**
- Modify: `apps/till/src/screens/closed-bill.ts` and `bill-money-notice.ts:154` (`bill_refund.closes`
  becomes "Either one settles {bill}." / "Cualquiera de las dos salda la {bill}.", no total, on every
  screen that shows the pair)
- Test: `apps/till/src/screens/bill-money-notice.test.ts`, `till-table-order-screen.closed-bill.test.ts`

Picker "Bill 1 · €9.50 overpaid"; no basket; Total, Paid with View payments, Overpaid; the muted
corrected closed line; **Refund €9.50** and **Keep €9.50 as tip** (side by side wide, stacked on a
phone), then the muted centred line. Keep as tip shows only where today's rule shows it (card money
that can hold a tip): on a settled bill whose card payments all have tenders it cannot until lane F's
PR 4a stores a tip on a tendered payment, so the pair is Refund alone there. Say so in the PR.

_2026-12-22 (A2118): since A2209 (#6723) Keep as tip takes cash as well as card on an open overpaid
bill, and `bill_refund.closes` is deleted, so skip that step. The bill, Finish and Handed over show no
Keep as tip on a settled bill, and `keepOverpaidAsTip` (`apps/server/src/bill-overpaid.ts`) refuses one
(`working_order.not_open`); Keep as tip on a closed bill needs both widened. §13 of the
[overpaid bills design](../specs/2026-12-02-overpaid-bills-simpler-design.md#13-keep-as-tip-on-every-bill-20-december-2026)
(owner, 2026-12-20) wants it wherever Refund is offered; tracked under OVERPAID-BILLS in `docs/backlog/till.md`._

- [ ] **Steps:** failing tests (the line's new words in both languages; Refund opens frame 4 with
  Reason: Overpaid) → run → implement → pass → commit `-s`.

### Task 4b.5: frame 7, the receipt's actions

**Files:**
- Modify: `apps/till/src/widgets/ticket-actions.ts:28-52` (the **Refund** row goes; **View payments**
  with the euro icon, muted count and ›, opening the payments sheet for the receipt's bill);
  `apps/till/src/screens/till-receipt-screen.ts:82-93` (`refundRow` goes)
- Test: `apps/till/src/screens/till-receipt-screen.test.ts`, `till-ticket-view.test.ts`

An overpaid bill found here keeps the 2 December settle view (`6b-settle`, lane F's PR 4b), whose
Refund opens frame 4.

- [ ] **Steps:** failing tests → run → implement → pass → commit `-s`.

### Task 4b.6: the last-dish question, and no refusal button on moving the last dish

Spec §3 path 4 and §6 keep the 2 December last-dish question (2 December design §4 and frame
`4-move-last-dish`, approved 2 Dec); lane F's PR 2 remainder no longer builds it, so this task does.
The emptied bill's money is then refunded, kept as tip or moved from frame 5.

**Files:**
- Modify (box): `refuseMoveLeavingMoney` (`apps/server/src/bill-actions.ts:318-331`), called by
  `moveDishes` (`:424`): a move that empties a bill holding plain money is accepted when the command
  carries `leaveEmpty: true`, and the emptied bill stays open with its payments (trace first whether
  `moveDishes` treats an emptying move as a merge and abandons the source, `checkMoveInvoice`,
  `:301-316`, and keep the source open when `leaveEmpty` is sent). Without `leaveEmpty`, today's
  `bill.received_exceeds_total` refusal stands, for a till that did not ask. `refuseBelowAdvances`
  (`:324`) and the `bill.payments_received` refusal (`:329-330`) are unchanged; so is the split
  table path (`apps/server/src/table-actions.ts:467`).
- Modify (till): `apps/till/src/screens/till-table-order-move-panel.ts` (`moveDishesStep`, `:159`):
  when the chosen dishes are every dish left on a bill that has taken money, pressing Move shows, in
  place of the Move button, the warning-tint block of §3 with the bold sentence
  `move.last_dish_left` ("{bill} will have nothing left on it, and {paid} paid." / "A la {bill} no le
  quedará nada y tiene {paid} pagados.", the 2 December design §9 table) and two buttons: **Move the
  whole bill instead** (primary, first; `move.whole_bill_instead`, "Mover toda la cuenta"), which
  runs today's Move bill to the chosen destination, and **Move the dish anyway** (secondary;
  `move.dish_anyway`, "Mover el plato igualmente"), which sends the move with `leaveEmpty: true`.
  Back stays in the footer. `apps/till/src/widgets/counter-error-message.ts:100-128` (the
  `bill.refund_excess` button goes); `apps/till/src/state/refusal-errors.ts:269-274`.
- Test: the server file holding `moveDishes`' money cases (`rg -l 'received_exceeds_total'
  apps/server/src`), `apps/till/src/widgets/counter-error-message.test.ts`,
  `till-app-move-dishes.test.ts`

- [ ] **Step 1: failing tests**: box — moving the only dish off a bill with €20.00 received, with
  `leaveEmpty: true` → accepted, the source bill still `open` with no dishes and its €20.00 payment,
  and its read shows €20.00 overpaid; the same without `leaveEmpty` → `bill.received_exceeds_total`
  as today. Till — choosing the last dish of a paid bill and pressing Move shows the block with
  "Bill 1 will have nothing left on it, and €20.00 paid." and the two buttons, in English and
  Spanish, and no Move button; **Move the dish anyway** sends `leaveEmpty: true`; **Move the whole
  bill instead** sends today's Move bill request; a refusal carrying `excess` shows its words and no
  Refund button.
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.

### Task 4b.7: guides and pictures

- [ ] Update the English and Spanish guides: View payments, refunding any payment, moving a payment;
  delete the receipt Refund passages.
- [ ] Pictures of frames 5, 5b, 6 and 7 beside the frames; lane P's finish review;
  `Design rule change:` lines: a payment's actions sit behind a ⋮ in the payments sheet; the advance
  date and payment time formats of §3.

Every screen PR carries its own pictures (§2): 4b-i those of frames 3, 4, 4b and 4c, lane P's finish
review and the line "pick-one bars replace the refund window's radios"; 4b-iii the last-dish
question's, lane P's finish review and the line "the last-dish question's block is the table
screen's warning notice".

**PR 4b-i done when:** the tests of Tasks 4b.1 and 4b.4 pass; its pictures, line and lane P's finish
review are in the PR; full review wave.
**PR 4b-ii done when:** the tests of Tasks 4b.2, 4b.3 and 4b.5 pass; Task 4b.7's guides, pictures
and lane P's finish review are in the PR; full review wave.
**PR 4b-iii done when:** the tests of Task 4b.6 pass; its pictures, line and lane P's finish review
are in the PR; full review wave.

## PR 4c: Delete the receipt refund window and the refund handoffs

Lands as two pull requests (§5): 4c-i (Task 4c.1, test helpers only), after 4b-iii, landed by lane L;
and 4c-ii (Task 4c.2), which deletes a filing path, after 4c-i, landed by the owner. 4c-ii changes a
migration only if Task 4c.2 drops its trigger.

### Task 4c.1: test helpers that file correctives without give-back

**Files:**
- Modify: `apps/server/src/testing/full-invoice-give-back.ts` (its route calls, `:182-212`, become
  `reopenBill` + an edit + `closeReopenedBill`), `apps/server/src/testing/advance-bills.ts:25, 209-348`
- Test: the test files importing the helper (`rg -l 'full-invoice-give-back' apps/server/src`, about
  35)

**Dispatch as two:** 4c.1a rewrites the helper and runs the first half of the importing files (in
`rg -l` order); 4c.1b runs and rewrites the second half.

- [ ] **Step 1:** rewrite the helper; **Step 2:** run every importing file; a case whose expected
  filing changes (a give-back's by-differences correction is now one substitution) is rewritten to the
  new filing and named in the PR body; a case that tested give-back itself is deleted with Task 4c.2.
  **Step 3:** commit `-s`.

### Task 4c.2: delete give-back and the refund handoffs

**Files:**
- Delete: `apps/server/src/give-back.ts`, `give-back-plan.ts`, `give-back-press.ts`, `give-back-read.ts`,
  `give-back-reader.ts`, `give-back-api.ts` and their tests; the `give_back.*` codes in `errors.ts`
  (keep those still thrown elsewhere); the till's `apps/till/src/widgets/give-back-*.ts`,
  `apps/till/src/state/give-back.ts`, the `readGiveBack`/`previewGiveBack`/`giveBack` client calls
  (`apps/till/src/api/find-bill-api.ts:157-190`), `apps/till/src/api/give-back-types.ts` and the
  `give_back.*` strings no other screen uses; the refund handoff on cancel (`refundHandoff` in
  `apps/server/src/line-cancel-api.ts:350-397` and `line-cancel.ts:262-265, 496-528`, `refundLinks`,
  `refundApprovedBy`), the `GiveBackFill` uses (`apps/till/src/screens/finish-table.ts`,
  `item-cancellation.ts`, `state/bill-windows.ts`, `till-app-helpers.ts`, `till-history-steps.ts`)
- Modify: `apps/server/src/correction-refundable-tenders.ts:3` (move `heldAdvanceSales` and `WaitReason`
  out of `give-back-read.ts` first); the route inventories; the trigger
  `adjustment_refunds_require_sale_refund` (`core.sql:452-458`, what a refund is attached to) if
  nothing writes adjustment refunds
  any more (trace first), with core's baseline rebuilt

- [ ] **Step 1:** trace each name's callers and write the list into the PR body. **Step 2:** delete;
  run the server and till suites of the files touched, the route inventories, the §2 guards, and the
  golden huella and inmutabilidad tests. **Step 3:** commit `-s`.

**PR 4c-i done when:** every file importing the helper passes, each changed expectation named in
the PR body. **PR 4c-ii done when:** Task 4c.2's runs pass and the PR body lists every caller
traced; full review wave.

---

## PR 5: Advances in the refund window

Fiscal: the owner lands it. Branch `feat/one-refund-5`, after 4c-ii and lane F's PR 3 (its
automatic advance correction: taking the advance off the bill's receipt, then correcting the advance's
own receipt by what goes back; spec §2.5). Lane F's first PR there also builds the **Paid in advance**
row (watcher, 16 Dec 10:57); this PR reuses it in the payments sheet and the refund window.

### Task 5.1: the advance in the payments sheet and the refund window

_28 December 2026 (A2546): Refund on a closed bill now gives back an advance's part of the extra and
corrects the advance's receipt in the same step. Keep as tip for that part is still to build._

**Files:**
- Modify: `apps/server/src/bill-refunds.ts` (`refuseAdvanceRefund` gives way to lane F's correction
  for a refund through this route); `apps/till/src/widgets/bill-payments-sheet.ts` and
  `bill-refund-dialog.ts` (the advance's row is lane F's **Paid in advance** row, reused as it is, not
  built here; its ⋮ step has Refund only; Waitron's default pick stays
  cash first, then the newest card, then an advance _(24 December 2026: on a reopened bill the order is A2353's: see the note at frame 4 of the 8 December spec.)_); delete `bill_refund.excess_on_advance`
- Refunding an advance on a reopened bill is allowed (O19, §0) and is lane F's to build, not this PR's.
- Test: `apps/server/src/advance-corrections.test.ts` (or lane F's PR 3 file), `bill-refunds.card.test.ts`,
  `bill-payments-sheet.test.ts`, `bill-refund-dialog.test.ts`

- [ ] **Step 1: failing tests** (spec §8.3): an advance refunded through frame 4 corrects the bill's
  receipt once and the advance's receipt once; the ⋮ step has no Move.
- [ ] **Steps 2–5:** run → FAIL; implement; pass; commit `-s`.
- [ ] Pictures of frames 4 and 5 with the advance row; lane P's review; guides.

---

## 9. Checks the spec names (§8.3) and where each lives

| Spec §8.3 check | Task |
| --- | --- |
| Reopened and closed with no change files nothing; with a discount, one substitution naming the latest version; emptied, one to-zero corrective; reopened twice, the second names the first | 2a.4 |
| A split files a substitution on bill 1 and a new receipt on bill 2 | 2b.1 |
| The day close closes a reopened bill and files its corrective, once | 2b.3 |
| A cash refund of yesterday's payment without the cash permission asks a holder's PIN; with it, none; a card refund of yesterday's payment asks nothing | 1.2, 1.4 |
| Reopen on yesterday's bill without `sale.rectify` asks a holder's PIN | 2a.3, 3.2 |
| A moved payment leaves both receipts untouched and both bills' totals right; a card refund after the move goes back to the same card | 4a.3 |
| An advance refunded through frame 4 corrects the bill's receipt and the advance's, once each | 5.1 |
| O19: a reopened bill closes by the refund, payment or swap that settles it, once; reopening alone closes nothing; left unchanged it closes filing nothing; Change customer on it issues the new invoice in the same press | 2c.2, 2c.3, 3.4 |

## 10. What the plan's author ran

Two probes, each in a throwaway worktree of `origin/main` (`2bce9a1e9c`, one commit past this plan's
line numbers), removed afterwards; vitest with `--reporter=default`, the `Tests` count read.

1. **What a correction files** (`packages/core/src/reopen-probe.test.ts`, the setup of
   `record-correction.test.ts`; sale Paella 10.00 and Wine 5.00 at 10%, 16.50): `Tests 7 passed (7)`.
   A failing restatement would show `restatesSaleId: null`; case (c) was the control expected null.

   | Case | `restatesSaleId` | Kind |
   | --- | --- | --- |
   | Wine off | the receipt | substitution, 16.50 → 11.00 |
   | Coffee added at 10%, naming no line | the receipt | substitution, 16.50 → 18.70 |
   | Coffee added at 21% | null | by differences |
   | then Wine off | null | by differences (database rule `core.sql:816-822`) |
   | after Wine off, 2.00 off the Paella | the first correction | substitution, 11.00 → 8.80 |
   | Wine off and Coffee 10% added together | the receipt | substitution, 13.20 |
   | both lines off | null | to zero by differences |
   | a second Paella naming the Paella's row (+11.00) | null | by differences |

   A second probe beside `apps/server/src/restated-invoice.test.ts` (`Tests 2 passed (2)`): a 9.00
   receipt restated with +2.20 Coffee naming no line reads total 11.20 with rows Beer 3.00 and Chips
   6.00 and `reductions: [{rate: "10.00", gross: "-2.20"}]`: the added dish prints as a reduction.
   These are the findings D1 answers.
2. **What a payment move meets** (`packages/db/src/schema/move-probe.test.ts`, the setup of
   `bill-payments.test.ts`'s carry cases): `Tests 5 passed (5)`. A received payment moved from an
   open bill to another open bill, and from a settled bill to an open bill: both refused by
   `bill_payments_guard_update` ("bill payment cannot make that change"). Control: the abandoned →
   reopened move is accepted. With that trigger dropped inside a rolled-back transaction, the settled
   bill's payment moved and its tender stayed on the old sale, naming a payment now on another bill:
   nothing else refuses it, so the tender clause must stay (D2). A clash on
   `bill_payments_submission_key` raises a raw UNIQUE error.
3. **Callers of `issueIfFullyPaid` and `issueHeldBill`** (read, `rg -n 'issueIfFullyPaid|issueWhenFullyPaid|issueHeldBill' apps/server/src`):
   `adjustments-api.ts:192, 257`; `till-bill-move-routes.ts:108`; `line-cancel-api.ts:416`;
   `till-order-line-routes.ts:232`; `till-draft-routes.ts:228, 268, 398`; `till-table-routes.ts:634`;
   `working-order-held-write.ts:120`; `bill-overpaid.ts:192`; `bill-refunds.ts:378`;
   `tender-refund-sends.ts:344`; `copied-bill-answer.ts:80`; `pay-for-items.ts:309`;
   `bill-payment-settlement.ts:557, 692, 784`; `bill-payments.ts:352, 614, 858`;
   `invoice-corrections.ts:799`. All pass through `readyToIssue` (`bill-payment-settlement.ts:251`).
4. **Tests that pin money totals** (read): `packages/db/src/schema/bill-payments.test.ts:1451-1640`,
   `packages/payments/src/schema/payments-guard.test.ts`, `packages/reporting/src/cash-up.test.ts`,
   `cash-up-tender-refunds.test.ts`, `daily-close.test.ts`, `daily-close.multi-node.test.ts`,
   `apps/server/src/bill-payments.cash-up.test.ts`, `report-api.tender-refunds.test.ts`,
   `receipt-payments.test.ts`, `bill-overpaid.test.ts`, `find-bill-bills.test.ts`, `orders-list.test.ts`,
   `parties.test.ts`, `scripts/corrective-sums.test.ts`, `packages/core/src/settle-sale.test.ts`,
   `packages/db/src/schema/sale-settlements.test.ts`.

Not run: anything against AEAT's test service (PR 2a runs it); the day close with a closed bill left
owing (Task 2b.3 traces it first).

## 11. The fresh-context read (8 December) and where each finding went

A fresh-context reviewer read this plan against the spec and main `d49e9f581c` (read only; no tests
run). Each finding was checked against the code before it was folded in.

| Finding | Where it went |
| --- | --- |
| B1: nothing authorises the closing correction for staff with `payment.take`, the day close or Finish (`record-correction.ts:262-286`) | §7 "Who authorises the closing correction"; Task 2a.4 (2a.4a) and its tests |
| B2: a settled bill cannot go back to `placed` (`settle-sale.ts:68-71`, `core.sql:8-14`) | §7 "Status after closing"; Task 2a.4's tests; Task 4a.2 (Pay and Record unpaid departure on a settled bill that owes); §5 (PR 3 after 4a) |
| B3: a reopened bill in a closed party is unreachable; Counter orders refused `bill.not_at_table`; A1914 builds on `reopenToSplitIn` | §7 "Where a reopened bill is edited"; Tasks 2a.3, 2b.3, 2b.6, 3.6, 3.7, 3.8 (3.8a) |
| B4: the closing comparison misses bill discounts, double-counts advances and earlier additions, and names no set-menu, free-item or part-quantity pairing | §7 "Closing computes one change"; Task 2a.4's tests |
| S1: gaps between PRs | §5 (order 1, 2a, 4a, 2b, 3, 4b, 4c, 5); Task 2b.4's till change |
| S2: the split hook misses `closeReopenedBill` and a refused correction at payment | Task 2b.1 |
| S3: the clock gate on closing | §7; Task 2a.4's tests |
| S4: identity columns of a reopened bill; raw refusals in the abandon paths | §7 triggers; Tasks 2a.2, 2a.5 |
| S5: advances in `closedBillMoney`; `payments.sale_id` after a move | Tasks 4a.1, 4a.3 |
| S6: cash-up tests for payments with no tender | Task 4a.2 |
| S7: the notice is not `wt-banner`; frame 7's icons; the advance icon; `wt-foot-button-bar`; earlier-day words | §3; Tasks 3.2, 3.4, 3.9 |
| S8: task sizes | "Dispatch as" in Tasks 1.2, 2a.4, 2a.5, 3.8, 4a.3, 4c.1 |
| S9: `parties.ts` at 998 of 1,000 | §2; Task 2a.6; §7 (`reopened-party-guard.ts`) |
| S10: missed `"sale.refund"` users | Task 1.2's Step 0; Task 1.3 (the till's `WireApproval`) |
| S11: D1 applied two ways; a bill closed at zero | §6 D1; Task 2a.3 (`bill.closed_at_zero`) |
| S12: O11's scope | §2 |
| Nits: `give_back.how`'s words, the baseline command, the huella file names, the trigger's meaning, the day close's `rule.dayStartedAt` and parties join, New order away from the table, the reason from a payment's ⋮, the tender route's "received" time | §2; Tasks 1.2, 1.3, 2a.2, 2b.3, 2b.6, 3.6, 4b.1, 4c.2 |

## 12. The watcher's changes of 8 December and where each went

The watcher's list (`~/waitron-campaign-shared/refund-plan-changes-20261208.md`, points 1–16). Each
code fact was read again at main `f98f7b96d2` before it went in; where the code differed from the
list, the plan follows the code. The rows from 17:46 on are the changes the watcher cleared the plan
with on 8 December, at 17:46, 18:03 and 18:07.

| Point | Where it went | What changed |
| --- | --- | --- |
| 1. Task 1.6 done by #5599 | Task 1.6; §5 (1-i depends on #5599); Tasks 1.2 (Step 0), 1.5 | Task 1.6 records what #5599 put on main; PR 1-i rebases onto it and keeps the words it added |
| 2. A split with an added dish fails core's breakdown check | §7 "The split"; Tasks 2a.1, 2a.4 | Decided by the watcher at 17:46 (row "17:46, 1" below) |
| 3. Lowering a dish added in an earlier reopening | §7 "The change lines" and "Dish rows"; Task 2a.1 (reader and print test); Task 2a.4 (test) | A negative line naming nothing, linked to its dish line; "Coffee added in reopening 1, taken off in reopening 2" files one substitution and prints no Coffee row |
| 4. Core files by differences after an earlier correction by differences | §6 D1; §7; Task 2a.1 (Files); Task 2a.4 (test) | D1 no longer says "always"; a test that such a bill with a dish added files one correction by differences and prints the dish as an added row |
| 5. A reopened bill is `open` with a receipt | Task 2a.5 (Step 0, Files, tests) | Step 0 lists every server reader of status `open`; Print the bill (`issueUnpaidInvoice`), Make it a full invoice and Pay for items refuse `bill.reopened`; the day close's `dueBills` skips a reopened bill |
| 6. AEAT runs | PR 2a-i done when; PR 2b-i done when | 2a-i adds R1 "S" higher and R1 "S" new rate; 2b-i carries 2b.5's shapes |
| 7. Tests by layer | Tasks 1.2, 1.4; Task 4b.1 | The sixteen-case table lives once in `refund-permission.test.ts`; three cases per route; the till's `needsCashRight` is gone, `BillPaymentView.refundNeeds` says which permission each payout needs |
| 8. Sizes and splits | §5; the PR headers and "done when" lines | Pull requests with ids, sizes, migration and lander; 1-ii splits Task 1.3 off |
| 9. Lane P's frame; an advance before PR 5 | §5; Task 3.6; Task 4b.2 | Lane P's frame is a dependency of 3-i-b; before PR 5 an advance's row has no ⋮ (it would offer only refusals) |
| 10. Where a bill left unpaid reopens | Task 3.6; Task 3.8a | At its table when from the current trading day and its table still holds it; otherwise its own screen; A1914's Reopen at only in the first case |
| 11. The last-dish question | Task 4b.6; §3 (pieces); §5 coordination | Built here, box and till: `leaveEmpty` on the move, the warning block and its two buttons |
| 12. Change how it was paid dropped | §3 | `till/bh` moved from "Kept and reused" to "Set aside"; nothing builds it |
| 13. Lane F's overpaid PR 3 | §5 (order and coordination) | Lands after 4a-i, before PR 5 |
| 14. The reason for a full invoice's split correction | Task 2b.5 | Split alone carries `other` (R4 "S"); core admits `other` on part of a full invoice only as a substitution; a fallback to `article_80` when an earlier correction was by differences, which the owner chose on 8 December at 20:32 (row "17:46, 3") |
| 15. "R1 to zero" removed by O18 | PR 2b-i done when | Dropped; emptying is R4 to zero |
| 16. "Nothing changed" against the receipt | §7 "Nothing changed"; Tasks 2a.4, 3.0, 3.4 | Compared with the bill as last closed through `changeSinceLastClose`, the same computation the close files; the read field is `changedSinceLastClose` |
| 16:40. Finish table redrawn (A1952, lane B) | Task 2b.4 | Box side as planned; the Finish dialog's look from A1952's approved frames |
| 17:46, 1. Decide the tax split now, in 2a-i | §7 "The split"; Task 2a.1 (Files, Interfaces, tests); Task 2a.4 (2a.4a and its tests) | Every close sends the split as fresh price minus last version; Task 2a.1 widens `checkPartialCorrectionBreakdown`, and `checkPartialCorrectionHistory` beside it, for lines naming no receipt row; the split must still add up to the correction's total and the restated split to the restated total; the €10.05 + €3.05 to-the-cent test moves to 2a-i; "stop and hand back" is deleted |
| 17:46, 2. Apply the splits | §5 (order, table, migrations, coordination); the PR 2a, 3 and 4b headers and "done when" lines; Task 3.6; Tasks 3.9, 4b.7 (pictures by PR) | 2a-ii → 2a-ii-a (2a.2, 2a.3, the migration) and 2a-ii-b (2a.4); 3-i → 3-i-a (3.1–3.5) and 3-i-b (3.6, 3.7, 3.9; the only one waiting for lane P's frame); 4b → 4b-i (4b.1, 4b.4), 4b-ii (4b.2, 4b.3, 4b.5, 4b.7) and 4b-iii (4b.6). Each screen PR carries its own pictures (§2) |
| 17:46, 3. Point 14's fallback is with the owner | §5; PR 2b's header; Task 2b.5 | Answered by the owner on 8 December at 20:32: "R1 by differences (Recommended)"; 2b-i builds it |
| 18:03, 1. Change customer refuses while a bill is reopened | Task 2a.5 (Modify list, tests); §5 (2a-iii row, coordination) | Read and press refuse `bill.reopened`; Change customer's sentence in English and Spanish; A1643's Task 21 no longer waits for this plan |
| 18:03, 4. A moved bill that is then reopened; the invoice-choice route | Task 2b.5; Task 2a.5 (Step 0, tests) | 2b.5 traces and tests a bill moved to another customer and then reopened; `readChoiceChangeableOrder` refuses `bill.reopened` in words |
| 18:07. The refusal test asserts "no restatement" | Task 2b.5 | The refusal of `other` on part of a full invoice follows the outcome (`restatement` undefined), not the `restating` step, with a case where every earlier correction restated but core still files no restatement |
| 18:39, (1) and (4). The not-negative-quantity control; the pre-check and the close agree | Task 2a.1 (Step 1); Task 2b.5 | A line naming a receipt row whose quantity is zero or above is still refused beside an added line. The close's pre-check and core's `restating` decision answer from one shared "can this be restated" test that includes `restatementFigures`' record-check mirrors, with a test proving they agree over every case; if they cannot share it, the case goes to the watcher before 2b.5 |
