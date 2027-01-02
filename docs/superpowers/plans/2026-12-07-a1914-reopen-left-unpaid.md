# A1914: reopen a bill marked Left unpaid

_2027-01-01 (A2529): the **Reopen at** list this plan built is gone. Reopen bill opens the same bill, at its
table or on its own screen._

Status: plan, lane L, 2026-12-07; cleared by the watcher 2026-12-07 14:42 with four changes (the
shared destination checks and one transaction in Task 1, the lifted table picker in §6 and Task 3,
the one-PR reason in §8), written in; DA2 and DA4 cleared; DA3 settled as Reopen bill's permission;
lane P passed the Task 3 drawing (second read, 7 Dec) and §6 and Task 3 were rewritten to match
it (watcher, 18:50); DA1 and the drawing go to the owner together. Fiscal: the
owner lands it. Queued by the watcher 12:13 from the owner's words while landing #5456: "this seems
to indicate a wider problem that prevents us from opening unpaid bills later on, which we will need
to do. so land this, but queue a fix for reopening bills marked as left unpaid"
(`~/waitron-campaign-l/questions.md`, "WATCHER 2026-12-07 12:13"). **2026-12-08, A1933:** the
line under a table that cannot be chosen (`data-target-reason`), `tableTarget`'s `useTile` argument
and `tableTargetStyles` are gone, and Join with and held orders already draw `tableTarget`'s tile;
where this plan names them, read them as removed. Line numbers are main
`1256ec8494` (#5456), except those the watcher's four changes added, which are main `5e222a7ffa`,
and those in §6 and Task 3, which are main `72d37a396c`.
"Read" means I read the code there; "ran" means a probe in §9, reverted, `git status` clean after;
"the reviewer ran" means the plan read's own runs.

**No migration and no schema change.** The departure row stays where it is. Tasks 1, 2 and 4 and
the bill-menu line of Task 3 are built now. **Gate:** the rest of Task 3 waits for the owner's
approval of the drawing, which lane P has passed (§6).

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
_2026-12-24: A2327 ends that plain refund; see [its plan](2026-12-24-c-a2327-correct-both-receipts.md)._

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

Rewritten 7 Dec 2026 after lane P passed the drawing (watcher, 18:50: "rewrite plan §6 to match the
pictures"). Line numbers in this section and in Task 3 are main `72d37a396c`.

**Permission (DA3, settled):** Reopen bill's existing one: `payment.take` and the device's reopen
right, no PIN; reopening writes no money off. Naming a table adds the Move bill route's own checks,
through the function both routes call (Task 1).

**Where:** (1) the bill menu on the table, while the party is open: drop `bill.leftUnpaid !== true`
(`till-table-order-screen.ts:5194`); (2) Find a bill's collection window, for a table bill marked
Left unpaid whose party has closed (drawing R1; a Counter bill gets no tile, R6).

**The steps, as drawn** (drawing README, "The steps"):

1. **The tile (R1).** A third row tile under Full invoice instead and Defer payment: **Reopen
   bill**, icon `menu-map` (the folded floor map, `packages/ui/src/components/wt-icon.ts:108`;
   `undo` is the Refund arrow on `bf` 1 and `be`). Owner, 7 Dec 21:47: "So instead of "close
   as....", just "Defer payment" and "Reopen bill" no need for "pay later" or "back to a table"".
   So neither Defer payment nor Reopen bill carries a hint, and "Close as deferred payment" becomes
   "Defer payment" / «Aplazar el pago» wherever it is a button or title (Pay, Find a bill, the
   question's heading `deferred_close.title`, the staff guide). Full invoice instead keeps its
   hint; at phone width it sits under its label, set in the window's own styles beside the cap it
   already lifts (`find-bill-dialog.ts:83-87`), not in `wt-choice-tile`; above phone width the hint
   keeps the tile's own rule (end of the label's line).
2. **The tables (R2).** Pressing the tile reads the floor afresh (as the parked-orders list's
   `move-held-order-open` does, `till-app.ts:15251-15254`) and replaces the window's own content:
   its `wt-dialog` heading becomes "Reopen at", the body is `tablePicker`'s list, and one secondary
   **Back** (`action.back`) in `wt-form-actions`, stacked at phone width as the window's own buttons
   are (`find-bill-dialog.ts:443`), brings the window's body back. One window, one dimming. Owner,
   7 Dec 21:48, "Offer the Counter (Recommended)": on a till with a counter zone the list starts
   with **The counter**, Move this bill's row and words (`table.to_counter`, "The counter" / «El
   mostrador», `till-table-order-move-panel.ts:87-96`), "Closed" under it when that zone is closed
   (drawing `R2-counter-390-light.png`). The reopen route takes `{ counter: { zoneId } }` as Move
   bill does, with Move bill's checks (`refuseBillDestination`: the till takes orders and serves
   the zone), and moves the reopened bill there with `moveBill`'s counter path inside the same one
   transaction. A closed party holds no table, so the bill's name on the Counter falls back to the
   tables the party held when it closed (`parties.table_names`). The question reads "Reopen bill at
   the counter" (`find_bill.reopen_counter`), and on success the till opens the bill on the Counter
   as Find a bill opens an unfinished Counter order (`#onFindBillOpen`). From there the bill follows
   the Counter's own rules: it cannot be marked Left unpaid or reopened again, and the end of the
   day does not issue it; nothing is added for those.
3. **The question (R1b).** Tapping a table opens the bill menu's own question,
   `till-cancel-credit-dialog` in `split` mode (`cancel-credit-dialog.ts:499-511`), as its own
   `wt-dialog` over the window, which it dims. Its heading names the tapped table: "Reopen bill at
   Table 2" (new `split.title_named`, after `seat.title_named`, `seat-dialog.ts:395-398`), so a
   wrong tap shows before anything is filed; the bill menu passes no table and keeps "Reopen bill"
   (`split.title`). Then `split.scope`, **Keep the bill** and **Reopen bill**. Its Reopen bill files
   at once, sending the table and `seatedRead(table)` for it as the parked-orders list does
   (`held-orders.ts:231`). **Keep the bill** closes the question and leaves the tables in view. A tap
   on a table never files without the question.
4. **Success (R5).** The till opens the chosen table, or the Counter, with the reopened bill on
   screen. Nothing on that screen is new.
5. **A clash (R4, R4b).** Another till seated the table first: the reopen answers
   `party.out_of_date` (Task 1). The question closes and the window shows its body again with the
   move's existing words ("Someone else changed this table.") as `wt-form-actions`' red line, as
   `find-bill-dialog.ts:442-445` draws its other refusals. Nothing is filed. Pressing the tile again
   reads the floor afresh, shows the tables (the red line goes with that press) and asks nothing
   until a table is tapped. Other refusals the question already words (unserved dishes, for one) show
   in the question as on the bill menu; not drawn.

**The shared table picker.** `tablePicker` (new `apps/till/src/widgets/table-picker.ts`) draws a
list of tables a person picks one of, every row in `tableTarget`'s tile look (`useTile`,
`table-targets.ts:104-160`): `wt-choice-tile`, default size, `check-position="none"`, the name in
bold on the left, the condition as a muted hint, a blocked table greyed with its reason under it
(`data-target`, `data-target-reason` as today). A table in a closed zone reads "Free · Closed". A
party with no name of its own (`TableParty.name === null`, `api/floor-api.ts:103`) reads "Seated" /
«Ocupada» (`floor.status_seated`, passed as `tableTarget`'s `occupiedHint`); a named one keeps
"Seated: Familia Ruiz" (`table.held_by`). With no table, one centred muted sentence drawn by
`emptyReadMessage` (`packages/ui/src/empty-read-message.ts`), each caller passing its own words. The
list only: each caller keeps its own frame. Beside it, `pickableTables(tables, zones)` holds the
parked-orders list's rule (`held-orders.ts:385-388`, `:401`): leave out a free table in a zone that
does not seat guests, sort by shown name.

Three callers move onto it **in the same change**, so the till has one look for picking a table:
Reopen bill, and two table pickers that already exist, the parked-orders list and Join a table:

- **Reopen bill** (above), with `pickableTables`, empty sentence "No tables to choose from." (new),
  and The counter drawn above the list by the collection window itself.
- **The parked-orders list**: `#picker` (`held-orders.ts:384-422`) keeps its `wt-dialog`, heading
  and Cancel, and draws `tablePicker` over `pickableTables`; its rows change from centred
  grey-bordered `wt-button`s to tiles, and its empty sentence `held.no_tables` becomes centred
  (`emptyReadMessage` in place of `.picker-empty`, `:135-138`).
- **Join a table** (`join-with-dialog.ts:56-73`): keeps its `wt-dialog`, heading and Cancel and its
  given targets and own party (no filter, no sort, no closed-zone flag, as today); draws
  `tablePicker`; rows become tiles; `table.no_other_tables` becomes centred (`emptyReadMessage` in
  place of `.empty`, `:30-33`).

The order screen's Move this bill and Move dishes step keeps its own `tableTargetPicker`
(`screens/till-table-order-move-panel.ts:68-127`): it carries the **The counter** row and the
guest counts, and already draws the same tile rows. shared-pieces.md gets an entry for
`tablePicker`.

**The question's buttons stack at phone width**, in the shared `cancel-credit-dialog.ts`: a
`MediaQueryController(this, PHONE_WIDTH)` and `?stacked=${phone}` on its question's
`wt-form-actions` (`:475`), as `find-bill-dialog.ts:130` and `:443` do; Keep the bill above Reopen
bill, full width. That row serves every mode, so the bill menu's Reopen bill and Nothing was served
questions stack too. The done screen's row (`:340`) holds one button and is left as it is.

**Current design** (lane rule 5): the drawing,
`~/waitron-campaign-shared/mockups/2026-12-07-a1914-reopen-left-unpaid/` (`index.html`, `README.md`;
pictures `~/waitron-campaign-l/receipts/a1914/drawing/`), frames R1, R1-es, R2, R2-es, R1b, R1b-es,
R3, R3-es, R4, R4b, R5 and R6, 390 px in both themes, R1 and R2 also at 1280. Passed by lane P's
second read (`~/waitron-campaign-l/receipts/a1914/impeccable-finish-review-2.md`, "ready for the
owner"); its one optional point, the question naming the table, was taken by the watcher (18:50)
and R1b and R1b-es retaken. **Not approved by the owner yet:** it goes to the owner with DA1, and
the rest of Task 3 is built once the owner approves. Approved frames it sits in: Find a bill
`till/` `be` (26 Nov; draws the list, not the collection window); the order screen `till/` `d` and
`j` B (26 Nov) for R5; Move this bill's step `till/` `h` 3 for a step replacing what it covers. No
approved frame draws the collection window, the question, or either moved picker.

**Pieces used:** the collection window `till-find-bill-dialog` on `wt-dialog`; the tile
`wt-choice-tile size="row" check-position="none"` with a leading `wt-icon` `menu-map` and a hint,
like its siblings (`find-bill-dialog.ts:410-439`); the table rows `tableTarget` with `useTile`
through the new `tablePicker`; the empty list `emptyReadMessage`; Back and the window's buttons
`wt-button` in `wt-form-actions`, with its `stacked` and `error` (the red line); the question
`till-cancel-credit-dialog`, split mode; R5's order screen as built. No new shared piece but
`tablePicker`, no new format.

**Design rule change:** the build PR carries these four lines, lane P's second read
(`impeccable-finish-review-2.md`, "Design rule change lines the eventual PR should carry"; the
rulebook keeper edits DESIGN.md, not this PR's author):

- *Search and pick:* "The till picks one table with `tablePicker`
  (`apps/till/src/widgets/table-picker.ts`), each row `tableTarget`'s tile: the name in bold on the
  left, its condition as a muted hint, the reason under a table that can't be chosen. The
  parked-orders list, Join a table and Reopen bill use it, and Move this bill draws the same rows.
  The centred grey-bordered table buttons are gone. With no tables, it shows one centred muted
  sentence (`emptyReadMessage`)."
- *Pop-ups, sheets and dialogs:* "On the till, a step reached from a window replaces that window's
  content (its heading, the list, Back); a question that must be answered before anything is filed
  opens as its own dimmed dialog over it."
- *Button row:* "On a phone, a till window's two buttons stack full width, the one that backs out
  above the main one (`find-bill-dialog`, `cancel-credit-dialog`)."
- *Current drawings, After payment:* add `mockups/2026-12-07-a1914-reopen-left-unpaid/` once the
  owner approves.

**Words** (English and Spanish). Four new strings, and one renamed:

| Words | Key (proposed) | Where |
| --- | --- | --- |
| the counter / el mostrador | `find_bill.reopen_counter` | the question's heading for the counter |
| Reopen at / Reabrir en | `find_bill.reopen_at` | the window's heading while it shows the tables |
| No tables to choose from. / No hay mesas para elegir. | `find_bill.reopen_no_tables` | Reopen's empty list |
| Reopen bill at {table} / Reabrir cuenta en {table} | `split.title_named` | the question's heading from Find a bill |

Renamed: `deferred_close.title` "Close as deferred payment" / «Cerrar como pago aplazado» →
"Defer payment" / «Aplazar el pago»; `deferred_close.title_hint` ("pay later") is removed with the
hint. Existing: the counter row `table.to_counter`; the tile `split.action` "Reopen bill" / «Reabrir cuenta»; the question's `split.scope`,
`cancel_credit.keep` and `split.confirm`; `action.back`; `floor.free`, `floor.status_seated`,
`table.held_by`, `floor.needs_clearing`, `floor.closed`; the parked-orders and Join empty
sentences `held.no_tables` and `table.no_other_tables`, unchanged words. No new refusal: a stale
read gets `bill.left_unpaid`'s sentence; a clash gets the move's existing `party.out_of_date` words.

## 7. Decisions

| # | Question | Default | Who |
| --- | --- | --- | --- |
| DA1 | Where a reopened bill goes once its party closed | (a) the person picks the counter or a free or seated table; (b) back to its own table, refused when taken. The counter turns a table bill into a Counter order, which cannot be marked Left unpaid or reopened again, and which the end of the day does not issue | decided (a) with the counter, the owner, 7 Dec 21:48: "Offer the Counter (Recommended)" |
| DA2 | A Counter order issued unpaid with a deposit taken off | (a) keep its plain refund (outside the owner's words); (b) queue Reopen for Counter orders | decided (a), the watcher, 7 Dec 14:42. **Withdrawn by the watcher, 24 December 2026:** Refund on the deposit corrects both receipts ([A2327](2026-12-24-c-a2327-correct-both-receipts.md)) |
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
`till-table-order-screen.ts:5194` (`:5174` at `1256ec8494`), with its test change
(`till-table-order-screen.table-menu.test.ts:869`, below). The rest waits for the owner's approval
of the drawing (§6, Current design), then follows §6:

- `table-picker.ts` (new): `tablePicker` and `pickableTables`, with `table-picker.test.ts`.
- `held-orders.ts` and `join-with-dialog.ts` draw `tablePicker`; their `.picker-empty` and `.empty`
  styles go.
- `cancel-credit-dialog.ts`: stacked buttons at phone width; an optional table name that sets the
  heading to `split.title_named`.
- `find-bill-dialog.ts`: the tile, the tables step with Back, the phone-width hint rule; the question
  mounted over it by `till-app.ts` (or the controller it delegates to), sending the reopen with the
  table and its `seatedRead`; on `party.out_of_date` (or another destination refusal) close the
  question and show the window's body with the red line; on success open the chosen table.
- The window must know the bill's party has closed: the found-bill read the till fills it from
  carries `partyId` and `collectionStatus` but no party state (`apps/server/src/find-bill-types.ts`,
  `:36`, `:55`; `till-app.ts:5466-5484`). Add one optional field to that read, set only for a
  left-unpaid table bill whose party is closed, as `deferred` is set only when offered, and offer
  the tile from it.
- `strings.ts`: the four new strings, English and Spanish, and `deferred_close.title` renamed.
- Server: the reopen route takes the counter; `refuseBillDestination` takes a table or counter;
  `reopenOnto` moves to either; `counterLabel` falls back to the closed party's recorded tables.

**Failing tests first**, each seen to fail:

- `table-picker.test.ts`: every row is a `wt-choice-tile` with `data-target`; an unnamed seated
  party's hint is "Seated", a named one's "Seated: Ana"; a closed zone's "Free · Closed"; a blocked
  table is disabled with its reason; `pickableTables` leaves out a free table in a zone that does
  not seat guests and sorts by name; no tables gives one `.empty-read-message` with the caller's
  words.
- `find-bill-dialog` tests: a left-unpaid table bill whose party closed offers the Reopen bill tile
  with `menu-map` and no hint; a Counter bill's window does not (R6); pressing it asks for a floor
  read and shows "Reopen at", The counter first on a till with one ("Closed" under it when its zone
  is closed), the tiles and Back, and Back brings the body back; with no tables, "No tables to
  choose from." centred; at phone width Full invoice instead's hint is under its label.
- Server: a departed bill whose party closed reopens onto the counter, crediting its receipt, named
  for its table, in the counter's zone, with nothing sent to the kitchen; the counter is refused for
  a printed bill not left unpaid or left unpaid while its party is open; a till without take-orders
  is refused the counter. A second reopen of a Counter order is already refused
  (`split-after-print.test.ts`, "refuses a counter order").
- The question: tapping a table opens it with the heading "Reopen bill at Table 2"; Keep the bill
  closes it and the tables stay; Reopen bill sends the reopen with that table; a `party.out_of_date`
  answer closes the question and shows the red line in the window; pressing the tile again reads the
  floor again and shows the tables with no question; success opens the chosen table (till-app test);
  The counter asks "Reopen bill at the counter", sends the till's counter zone and opens the bill
  on the Counter.
- `cancel-credit-dialog` tests: at phone width its `wt-form-actions` is `stacked`, Keep the bill
  first; above it, not stacked; with no table name (the bill menu) the heading stays "Reopen bill".
- `held-orders` and `join-with-dialog` tests: their rows are `wt-choice-tile`s and their empty
  sentence is an `.empty-read-message`.

Look at it in both themes and at phone width, against the drawing's pictures.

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
- Moving the parked-orders list and Join a table onto `tablePicker`'s tiles (§6) changes how their
  tests read a row, not what they assert: the tile's name and condition are its `label` and `hint`
  properties, drawn inside `wt-choice-tile`'s own shadow root, so a row's `textContent` and a
  `.target-label` no longer carry them (read, not run; run these files before the change to see
  them pass, and after to see exactly these fail). Which tables, their order, which are disabled,
  the reasons (`data-target-reason`) and the picks stay as asserted.
  - `apps/till/src/widgets/held-orders.test.ts:574-575` (`textContent` contains "Free" and
    "Seated: Luis") → the tile's `hint`; `:704-707` (`.target-label`) → its `label`; `:790` keeps
    `held.no_tables`, now inside an `.empty-read-message`.
  - `apps/till/src/widgets/join-with-dialog.test.ts:66-71` (the `rows` helper reads `textContent`
    and `wt-button.disabled`) → `label`, `hint` and the tile's `disabled`, so `:88-91` and
    `:115-118` compare label and hint ("3" and "Seated: Ana"); `:132` (`[data-no-targets]`) →
    `.empty-read-message`, same words.
  - `apps/till/src/screens/till-floor-screen.today.test.ts:1166-1169` (Join a table's
    `.target-label`) → `label`.
  - `apps/till/src/screens/till-floor-screen.needs-moving.test.ts:320-322` (`textContent` contains
    "Needs moving") → `hint`.
  - A Join a table or parked-orders row for a party with no name now reads "Seated" where it read
    "Seated: {its tables}" (§6); any check pinning the old words changes with it.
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
reopenable, so it answers `customer_change.reopen_first`, and Task 21 serves Counter bills only. (2026-12-08:
Task 21 was re-planned to admit every unpaid full invoice; PR 8b deleted
`customer_change.reopen_first`.)

## 11. Size and risk

About 190 production lines (server 100, till 90) as first planned, more since the drawing: Join a
table also moves onto `table-picker.ts`, the question gains phone stacking and its table heading,
and Find a bill's read gains one field (§6, Task 3); about 40 lines move from `held-orders.ts` into
`table-picker.ts`; 450 test lines and more, plus guide and backlog prose. The moved pickers'
look change goes to the owner with the drawing (README, "Points for the owner" 1).

**Size as built (8 Dec 2026, `git diff --numstat` against main, whole branch with the Counter and
the owner's tile words):** production +770 / −155, tests +1,286 / −120, guide and docs +107 / −37.
That is about four times the first estimate's production lines and well past the 3-hour budget for
a small item. The growth: the Counter as a destination (owner, 7 Dec 21:48), the tile words (21:47),
the shared table picker, and two other table pickers (parked orders, Join a table) moving onto it,
as the owner saw in the drawing.
**As built after review (8 Dec 2026):** `refuseBillDestination` no longer asks `take-orders`; the
reopen route asks it, and the Move bill route sends the counter through the function too. The
reopen hands `moveBill` the departed party as `reopened: { partyId }` (`move-bill.ts`,
`ReopenedSource`) instead of a party revision and a closed-party option, and `parties.ts` keeps its
open-party check unchanged. Find a bill's read of one bill also returns `reissuedTo`, so the reopen
question names the customer of a receipt made a full invoice with Full invoice instead.
Find a bill keeps a left-unpaid bill holding a received payment in the collection window, with
Reopen bill, and sends Defer payment's close facts only for a bill that passes the close's checks
on the bill itself (`readDeferredCloseOffer`, `deferred-close.ts`). Reopen to the counter opens the
Counter screen with the bill in its basket, not Pay, after re-reading the Counter's open orders, so
Pay asks only what is still owed and the back link reads Counter.

Risk triggers: fiscal (a corrective filed on a new path); a cross-command guard (`moveBill`'s
open-party check, which every Move bill passes); concurrency (reopen and move in one transaction
against a table another till may seat); a by-id read (the bill and the named table). Full review
weight.
