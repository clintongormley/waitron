# A1914: reopen a bill marked Left unpaid

Status: plan, lane L, 2026-12-07; cleared by the watcher 2026-12-07 14:42 with four changes (the
shared destination checks and one transaction in Task 1, the lifted table picker in §6 and Task 3,
the one-PR reason in §8), written in; DA2 and DA4 cleared; DA3 settled as Reopen bill's permission;
DA1 and the Task 3 drawing go to the owner together after lane P passes the drawing. Fiscal: the
owner lands it. Queued by the watcher 12:13 from the owner's words while landing #5456: "this seems
to indicate a wider problem that prevents us from opening unpaid bills later on, which we will need
to do. so land this, but queue a fix for reopening bills marked as left unpaid"
(`~/waitron-campaign-l/questions.md`, "WATCHER 2026-12-07 12:13"). Line numbers are main
`1256ec8494` (#5456), except those the watcher's four changes added, which are main `5e222a7ffa`.
"Read" means I read the code there; "ran" means a probe in §9, reverted, `git status` clean after;
"the reviewer ran" means the plan read's own runs.

**No migration and no schema change.** The departure row stays where it is. Tasks 1, 2 and 4 and
the bill-menu line of Task 3 are built now. **Gate:** the rest of Task 3 waits for the drawing
(§6).

## 1. Should this exist?

Yes. Today a printed bill marked **Left unpaid** can be paid in full or closed as a deferred payment
from Find a bill, but never reopened: not when the guests come back to split it, not when it was
marked by mistake, and not to give a deposit back properly. The owner's outcome is one new exit: the
same **Reopen bill** staff already use, offered on such a bill.

## 2. What Left unpaid does today (read)

- **Till:** bill menu (⋮) → **Record unpaid departure**, a reason, a supervisor's PIN when needed
  (`apps/server/src/guide/en/table-service.md:969-972`).
- **Route:** `recordUnpaidDeparture`, `apps/server/src/unpaid-departure.ts:66-178`. Permission
  `sale.void` with an override (`:80-84`). If the bill is not yet printed it **issues the invoice**
  now (an F2 receipt, or the F1 full invoice already chosen, `:109-127`). A printed bill files
  **nothing**. It writes one `unpaid_departures` row: bill, invoice, amount still owed, reason, who
  (`:279-293`). That table is append-only (`packages/db/src/classification.ts:101-105`) and holds one
  row per bill (`packages/db/src/schema/unpaid-departures.ts:57`). It stops the bill's fired, unserved
  kitchen dishes, keeping their charge and sending cancellation slips (`:153-169`, `:185-260`), stamps
  `collected_at`, and closes the party (frees the table) once no other bill holds it (`:164-178`,
  `party-close.ts:120-158`). The bill stays `placed`.
- **Readers of the departure row**, every one keyed on the bill's id: `find-bill-bills.ts:132`, the
  join in `orders-list.ts` (status at `:112`), `owed-receipts.ts`, `served-dishes.ts`,
  `order-group-reads.ts:500`, `meal-end.ts`, `party-close.ts`, `parties.ts` and the dashboard's
  `live-queries.ts` (`rg unpaidDepartures apps packages`). No report or accountant workbook reads it:
  the invoice counts as issued and unpaid, like any.
- **Find a bill:** the bill is `left_without_paying` (`find-bill-bills.ts:124-128`); the strip counts
  it; the "owed" filter finds it (`:152`). Opening it shows the **collection window**
  (`apps/till/src/till-app.ts:5456-5488`, `widgets/find-bill-dialog.ts:393-467`): what is owed, tiles
  **Full invoice instead** and **Close as deferred payment**, then cash or card for the whole amount.
  The dashboard's order detail shows the departure (`orders-detail.ts:686-697`).
- **Later payment:** the collection window takes the rest; or **Close as deferred payment**
  (`deferred-close.ts:84-89`) settles it for good.
- **Close of the business day:** issues only open or placed table bills with no invoice
  (`close-of-day.ts:236-269`, the reviewer read; I read its `open`/`placed` filter), so it never
  picks up a departed bill, which already has one.
- **Reopen today:** refused `bill.left_unpaid` (`bill-reopen-state.ts:18-23`).

## 3. What Reopen bill does on a normal printed bill (read)

`POST /api/working-orders/:id/split-after-print` (`till-drawer-and-cancel-routes.ts:144-178`):
permission `payment.take` ("Take payments"), no PIN, the device's reopen right
(`assertMayReopenPrinted`) and the bill's own zone (`:146-152`). `reopenToSplitIn`
(`split-after-print.ts:119-155`) checks the bill's state (`billReopenRefusal`), its money
(`refuseSplitMoney`), its unserved dishes; opens a **new** open bill in the same party naming the old
in `reopened_from`, copying its dishes, discounts and service cancellations (`:94-134`, `:410-482`);
files a **whole credit** of the receipt (an R5; on a full invoice an R4 to the customer,
`cancel-credit.ts:81-93`); abandons the old bill; carries its received payments to the new one; and
moves the party's revision on (`:141`). A deposit the receipt took off goes back on the reopened bill
(A1885 RA-D4, `reopen-with-advance.test.ts:954`). Pay by items or by an amount on a printed bill
reopens through the same function (`pay-for-items.ts:437`), after checking the party is open (`:434`).

## 4. What changes

**The left-unpaid mark** stays, unchanged, on the old bill as history. The reopened bill is a new bill
with no departure row, so every reader in §2 treats it as an ordinary open bill; the old one is
abandoned and credited, so Find a bill drops it (`find-bill-bills.ts:57`, live bills only) and the
dashboard lists it as cancelled (`orders-list.ts:111`). The reviewer ran cash on the old bill after
reopening: `409 working_order.not_open`. If the guests leave again, the new bill takes its own row.

**The table.** Lifting the refusal alone is not enough. Ran (P1): with `bill.left_unpaid` lifted,
Reopen on a departed single-bill table succeeds, and the new open bill sits in the **closed** party
with no table, where no till screen reaches it. So:

- **Party still open** (marked by mistake while the table is seated, or another bill keeps it):
  Reopen works exactly as today, from the bill menu on the table.
- **Party closed** (the usual case once the guests have gone): the request names a table, and the
  server reopens the bill and moves the new bill there in the same transaction with `moveBill`
  (`move-bill.ts:141-146`): a free table seats a new party, a seated one takes it in (DA1).

**`moveBill` refuses a closed source party today** (the reviewer ran): `moveBillOnce` →
`guardPathParty` → `guardParty` → `checkAndBumpParty(…, "open")` (`parties.ts:478-489`, `:533-535`)
answers `party.not_open`. **Chosen (i):** a narrow option on `moveBill`, set only by the reopen inside
its own transaction, that accepts the closed source party, passing its revision as `reopenToSplitIn`
leaves it (`split-after-print.ts:141`). This changes a guard every Move bill command passes: a risk
trigger. The route never sets the option, and a test pins that an ordinary Move bill from a closed
party is still refused `party.not_open`. **Alternative (ii):** open the new bill directly in the
destination party; it loses the allergies Move bill carries to the new party (`move-bill.ts:285`,
`:311`), so not chosen.

**The refusal.** `billReopenRefusal` keeps `bill.left_unpaid` only for a departed bill whose party is
closed when the request names no table. It stays reachable (a stale till), its words stay true ("This
bill was recorded as left unpaid, so its guests have gone."), and no guard checks codes for
reachability (`scripts/errors-reachable.test.ts` checks imports; `alert-codes.test.ts` is alerts).
`advance-taken-off.ts:139` asks the same function as "could a table be named", so a departed table
bill counts as reopenable; the reviewer ran it: `reopenBill: true` after the departure, so the plain
refund is refused.

**Dishes the departure stopped.** Reopen copies the departure's cancellations to the new bill
(`split-after-print.ts:461-473`), and with no departure row they count as charged
(`served-dishes.ts:35-60`). So a bill marked by mistake comes back with those dishes stopped and still
charged, and the kitchen is not told again. Staff take a charge off with **Discount…** as after any
reopen. The guide says so (Task 4).

**Cases (real events only):**

| Bill | After A1914 |
| --- | --- |
| Printed, nothing paid, left unpaid | Reopen: R5 credit (R4 on a full invoice), new bill owes the whole total |
| Part paid, then left unpaid | Reopen carries the payment, as for any reopen (`carryReceivedPayments`) |
| Deposit taken off (A1885 lock) | Reopen frees it; it goes back on the reopened bill; the plain refund is refused (`reopenBill`) |
| Closed as deferred payment | Unchanged: settled, so `working_order.not_placed` (`working-order-counter.ts:376`) |
| Counter order | Unchanged: `bill.not_at_table`; a Counter order cannot be left unpaid (the departure needs a party) |
| Pay by items, departed bill, party open | Reopens it in its party and collects, like Reopen (Task 1 test); party closed: `party.not_open` (`pay-for-items.ts:434`) |
| Still open when the day ends | The reopened bill opened at the reopen (`working-order-open.ts:254-267`) and gets a receipt like any open bill |

**What it files.** Left unpaid: unchanged. Reopen: the same whole credit as today, no new record
shape. `computeHuella`, chaining, numbering and the append-only triggers are untouched.

**#5456's second exception** goes for table bills: a deposit on a left-unpaid table bill goes back only
through the reopened bill, filed. It stays for a Counter order issued unpaid that took a deposit off
(`reopen-with-advance.test.ts:1077`; `advance-taken-off.test.ts:84-98` builds one), because a Counter
order cannot be reopened (DA2). The tip exception stays.

## 5. Worked example

Table 2, Grill for two €72.00 at 10% (65.45 + 6.55). Deposit A/1 €20.00 (18.18 + 1.82). Print: the
table's receipt files €52.00 (47.27 + 4.73), taking A/1 off. The party leaves; Left unpaid records
€52.00 owed and frees Table 2. Next day they come back. Staff open the bill in Find a bill, choose
**Reopen bill** and Table 2 (free): Waitron files the receipt's credit, −€52.00 (−47.27, −4.73), and
seats a new party at Table 2 with the reopened bill: total €72.00, A/1's €20.00 counted, €52.00
owing (ran, P1). A guest wants the deposit back: Give money back on A/1 files −€20.00 (−18.18,
−1.82); the reopened bill then owes €72.00 with €0.00 received; printing again files €72.00
(65.45 + 6.55) (the reviewer ran these three, with the party put back on its table by hand in place
of the move). Today the same deposit goes back by a plain refund that files nothing (ran, P1:
`plain-before 200`). Invoice numbers other than A/1 are not shown.

## 6. Who may reopen; what the till shows

**Permission (DA3, settled):** Reopen bill's existing one: `payment.take` and the device's reopen
right, no PIN; reopening writes no money off. Naming a table adds the Move bill route's own checks,
through the function both routes call (Task 1).

**Where:** (1) the bill menu on the table, while the party is open: drop `bill.leftUnpaid !== true`
(`till-table-order-screen.ts:5174`); (2) Find a bill's collection window, for a table bill whose
party has closed: a third row tile **Reopen bill**, then the shared table picker (below), read from
the floor; the till opens the chosen table with the reopened bill on screen.

**Current design** (lane rule 5): the bill menu has no current frame drawing Reopen bill (`till/` `i`
2–3 and `j` B, approved 26 Nov, do not show it); its row is on main, so offering it on one more bill is
not a look change. Find a bill, `till/` `be`–`bh`, approved 26 Nov: `be` draws the list, not the
collection window. **No approved frame draws the collection window, its new tile, or the table picker
reached from it.** **Gate (the watcher's words):** lane L draws the payment window's Reopen bill row
and the picker, both themes and phone width, using the shared picker; puts the drawing in
`~/waitron-campaign-l/receipts/`; and posts READY FOR LANE P. After lane P passes it, the watcher
puts DA1 and the drawing to the owner together. The rest of Task 3 is built once the owner approves;
the PR then writes a `Design rule change:` line only if the look changes a rule.

**Pieces used:** action row tile, `wt-choice-tile size="row" check-position="none"` with a leading
`wt-icon` and a hint like its siblings (`packages/ui/src/components/wt-choice-tile.ts`;
`find-bill-dialog.ts:413-434`; shared-pieces.md's action-row entry); refusal line,
`wt-form-actions`' error (`find-bill-dialog.ts:442-445`).

**Table picker: the held-orders picker, lifted.** The parked-orders list's `#picker`
(`apps/till/src/widgets/held-orders.ts:384-422`, read) is a `wt-dialog` that leaves out a free table
in a zone that does not seat guests (`:385-388`), sorts by table name (`:401`), flags a table in a
closed zone (`:408`, through `tableTarget`), offers Cancel (`:413-420`) and, with no table left,
says `held.no_tables` (`:397-398`). It moves, with its `.picker-empty` style (`:135-138`), into a
new `apps/till/src/widgets/table-picker.ts` as `tablePicker({ tables, zones, heading, onPick,
onCancel })` and `tablePickerStyles`; `held-orders.ts` imports `tablePicker` in place of `#picker`,
passing its own heading, `#pick` and `#closePicker`, and its tests pass unedited. The collection
window calls the same function and sends `seatedRead(table)` for the picked table, as held-orders
does (`:231`). Not the Move bill panel's `tableTargetPicker`
(`apps/till/src/screens/till-table-order-move-panel.ts:68`), which carries the **To the counter**
row and Move dishes. shared-pieces.md gets an entry for `tablePicker`. **DESIGN.md:705** (Search and
pick, 2 Dec) says a pop-up whose whole job is picking uses `tickList`; this picker draws
`tableTarget` rows, not `tickList`. The drawing shows the lifted picker as it is and names that
difference for lane P.

**Words** (facts only, English and Spanish): tile `split.action` "Reopen bill" / «Reabrir cuenta»,
icon `undo`, hint "back to a table" / «de nuevo en una mesa»; picker heading "Reopen at" / «Reabrir
en»; empty state the picker's own `held.no_tables`, "There are no tables to move it to" / «No hay
mesas a las que pasarlo» (`apps/till/src/i18n/strings.ts:2279`, `:5230`), which fits: the reopened
bill is moved to the table picked. No new string for it. No new refusal: a stale read gets
`bill.left_unpaid`'s sentence; a clash gets the move's existing `party.out_of_date` words.

## 7. Decisions

| # | Question | Default | Who |
| --- | --- | --- | --- |
| DA1 | Where a reopened bill goes once its party closed | (a) the person picks a free or seated table; (b) back to its own table, refused when taken. Not the counter: it needs a venue counter, turns a table bill into a Counter order, and a Counter order cannot be marked Left unpaid again | owner, with the Task 3 drawing, after lane P passes it |
| DA2 | A Counter order issued unpaid with a deposit taken off | (a) keep its plain refund (outside the owner's words); (b) queue Reopen for Counter orders | decided (a), the watcher, 7 Dec 14:42 |
| DA3 | Permission to reopen a left-unpaid bill | (a) Reopen bill's (`payment.take`); (b) Left unpaid's (`sale.void` with a PIN) | decided (a), the watcher, 7 Dec 14:42: "not a question", Reopen bill keeps `payment.take`, no PIN |
| DA4 | How `moveBill` takes a bill from a closed party | (i) a narrow option only the reopen sets; (ii) open the bill in the destination party, losing its allergies | decided (i), the watcher (risk trigger), 7 Dec 14:42 |

## 8. Tasks (one PR; TDD, each failing test seen first)

**Why one PR.** Task 1 makes a departed table bill reopenable, so its deposit's plain refund is
refused (`reopenBill: true`, §4). A server-only PR would refuse that refund while no till screen
can yet reopen a bill whose party has closed. So the PR waits for Task 3.

**Task 1, server** (`bill-reopen-state.ts`, `split-after-print.ts`, `move-bill.ts`,
`till-bill-move-routes.ts`, the reopen route, `advance-taken-off.ts`). The reopen body takes an
optional `to: { tableId }` with `otherPartyId`, `expectedOtherPartyRevision` and the destination's
`expectedEdits` (`move-bill.ts:65-86`, `:198-202`), and `closedZoneId`, parsed as `moveCommand`
parses it (`till-request-fields.ts:221-222`); `to` is required when the departed bill's party is
closed.

**One set of destination checks.** The Move bill route's checks on the table it names
(`till-bill-move-routes.ts:217-256`) move into one exported function,
`refuseBillDestination(tx, session, tableId)`, that both routes call: the device action
`take-orders` (`assertProfileAction`, `device-session.ts:355-363`; the move route asks it of the
session at `:219`, while the reopen route resolves its session for `payment.take`), `checkZones`
on the table (`:232-238`) and `refuseTakenOff(tx, [tableId])` (`:249`). The move route calls it
before `moveBill`, in place of its table subject and `:249`, so its taken-off check runs before the
move rather than after it, in the same transaction: only which refusal answers a request with two
faults changes, and the move route's tests pass unedited. A closed zone's confirmation travels into
`moveBill` as it does for the move route. The reopen route calls the function before the reopen, so
a refused destination reaches neither `creditWholeInvoice` nor the move.

**One transaction, as `moveDishesToTable` does** (`till-bill-move-routes.ts:259-306`: it opens the
new bill and moves it with `moveBill` inside the move-dishes route's one `withIssuanceTransaction`,
`:68`). With `to`, the reopen runs in one `withIssuanceTransaction`: the destination checks;
`reopenToSplitIn` (`split-after-print.ts:118-156`); the new bill's edit state, read inside the
transaction with `readBillEditState(tx, reopened.billId)` (`bill-editing.ts:276`), added to the
destination party's `expectedEdits` from the request and sorted by bill id as `:284-288` does
(`moveBillOnce` takes the moved bill's own from that list with a `!`, `move-bill.ts:203`, and the
till cannot know a bill that did not exist when it read); then `moveBill` with `partyId` the
departed party, `expectedPartyRevision` the revision the reopen left (`split-after-print.ts:141`,
answered at `:153`), the closed-party option (DA4) and `fromDishSplit`.

**How the "moved" slip is suppressed.** The reopen passes `fromDishSplit` as
`{ kitchenBefore: null }`. `moveBillOnce` takes that `null` in place of reading the bill's sent work
(`move-bill.ts:226-227`), and `enqueueMovedSlips` (`:338`) then prints nothing:
`enqueueMovedSlipsOnto` drops `null` sources and returns when none is left
(`kitchen-ticket-moves.ts:58-65`). It also skips copying the departed party's kitchen note to the
destination (`move-bill.ts:282-283`, `:308-309`), as for dishes moved to a table: the note stays
with the closed party. Read, not ran: the reopened bill's copies carry no ticket items
(`copyBillDishes`, `split-after-print.ts:395-400`: "Kitchen state, print links and sale links stay
with the originals"), so `readSentWork` (`kitchen-ticket-paper.ts:31-35`) would find none either;
the "no moved slip" test pins the outcome, not which of the two stops it.

**Failing tests** in `split-after-print.test.ts`: reopens a departed bill while its party is open,
at its own table; reopens a departed bill whose party closed onto a free table, as a new party,
crediting its receipt, **with no kitchen job and no "moved" slip printed**; onto a seated table,
joining that party; refuses with no table named, `bill.left_unpaid`; **a refused destination files
nothing**: a table taken off today answers `table.taken_off` with nothing credited, the chain
unchanged and the bill still departed (one case for the shared checks, whose separate refusals the
move route's tests cover, the watcher's reading); **the clash**: the till reads the table free,
another till seats it, Reopen is refused `party.out_of_date` (`inspectTargetTable`,
`move-bill.ts:457-459`, through `refuseMovedParty`, `parties.ts:546-552`, read) with nothing
credited, the chain unchanged and the bill still departed; a reopened departed bill left unpaid
again takes its own row. In `move-bill` tests: an ordinary Move bill from a closed party is still
`party.not_open`. In `pay-for-items` tests: Pay by items on a departed bill whose party is open
reopens it in its party. Controls by deletion: drop the move and the free-table test fails on P1's
closed party; drop the reopen route's call to `refuseBillDestination` and the refused-destination
test fails.

**Task 2, deposits.** Rewrite `reopen-with-advance.test.ts:1032` and `:1054`; move
`give-back-advances.test.ts:620`'s setup to a Counter order (`placedWithDeposit`'s shape), since a
table bill no longer reaches that plain refund; its assertions stay.

**Task 3, till.** Built now, the bill-menu line: drop the `leftUnpaid` condition at
`till-table-order-screen.ts:5174`, with its test change
(`till-table-order-screen.table-menu.test.ts:869`, below). Then the drawing (§6 gate): the payment
window's Reopen bill row and the picker, both themes and phone width, using the shared picker (the
held-orders picker as it draws today), in `~/waitron-campaign-l/receipts/`, and READY FOR LANE P.
Once the owner approves: lift
`held-orders.ts`'s `#picker` into `table-picker.ts` (§6), held-orders' tests unedited; add the tile
and `tablePicker` to the collection window, sending what the floor read; on a refusal the window
shows it and the picker reads the floor again; on success open the chosen table. Failing tests: the
collection window of a departed table bill offers Reopen bill, asks for a table and opens it; a
clash refusal shows in the window and the picker reloads; a Counter bill's window offers no Reopen
bill. Look at it in both themes and at phone width.

**Task 4, docs.** `apps/server/src/guide/en/table-service.md:560-563` and
`apps/server/src/guide/es/table-service.md:597` (exception narrowed to a Counter order's ticket);
`en:976-977` and its Spanish twin (Reopen bill from Find a bill, onto a table; dishes the departure
stopped stay stopped and charged); the Reopen paragraph (`en:1028-1033`); `docs/backlog/fiscal.md:116-120`;
a dated line under the adviser sheet's note (`docs/compliance/2026-11-19-adviser-meeting.md:303`); a
dated pointer in `2026-12-06-a1885-route-a.md:28-29`. Grep "can no longer be reopened", "ya no se pueda
reabrir" and "left unpaid" again before pushing.

**Changed test checks.**
- `reopen-with-advance.test.ts:1032`, before: plain refund 200, one completed refund, no corrective.
  After: refused 409 `advance.taken_off_final_invoice` with `reopenBill: true`, nothing refunded; then
  reopened onto Table 2, given back −20.00, printed 72.00. Control: restoring line 23 of
  `bill-reopen-state.ts` turns the 409 back into 200.
- `:1054`, before: `finalNotFullyPaid`, 10.00. After: `reopenBill: true`, `finalMoneyLeft: "10.00"`, as
  RA-D4's part-paid case (`:998`).
- `split-after-print.test.ts:621`, before: refused. After: refused only with the party closed and no
  table named.
- `apps/till/src/screens/till-table-order-screen.table-menu.test.ts:869`, before: "a presented bill
  its guests left unpaid offers Nothing was served but no Reopen bill" (`[data-split-after-print]`
  null). After: it offers both.
- Golden huella test and `inmutabilidad` pass unedited.

## 9. Probes

P1 (ran at `1256ec8494`, reverted): `bill-reopen-state.ts:23` gated on an env flag; a scratch case in
`reopen-with-advance.test.ts` (Grill for two, €20.00 deposit, print, Left unpaid, reopen),
`--reporter=default`. Before: party `closed`, 0 tables, old bill `placed`, departed. After reopen: old
`abandoned`, new `open` with `reopened_from`, no departure, **same closed party, 0 tables**;
corrective −52.00 (−47.27/−4.73); new bill 72.00 with 20.00 received. A plain refund before reopening
answered 200. The failing case for the party claim would have printed an open party or 1 table.
The reviewer's runs: `moveBill` from the closed party `party.not_open`; cash on the old bill
`409 working_order.not_open`; `reopenBill: true` after the departure; §5's give-back figures.

## 10. Beside other work

A1643 Task 21 (`2026-11-28-substitution-2-full-invoice-changes.md`, "Task 21") admits Change customer
on an unpaid full invoice only where Reopen bill refuses; after A1914 a left-unpaid table bill is
reopenable, so it answers `customer_change.reopen_first`, and Task 21 serves Counter bills only.

## 11. Size and risk

About 190 production lines (server 100, till 90), about 40 more moved from `held-orders.ts` into
`table-picker.ts`, and 450 test lines, plus guide and backlog prose.
Risk triggers: fiscal (a corrective filed on a new path); a cross-command guard (`moveBill`'s
open-party check, which every Move bill passes); concurrency (reopen and move in one transaction
against a table another till may seat); a by-id read (the bill and the named table). Full review
weight.
