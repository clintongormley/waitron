# A1914: reopen a bill marked Left unpaid

Status: plan, lane L, 2026-12-07. Fiscal: the owner lands it. Queued by the watcher 12:13 from the
owner's words while landing #5456: "this seems to indicate a wider problem that prevents us from
opening unpaid bills later on, which we will need to do. so land this, but queue a fix for reopening
bills marked as left unpaid" (`~/waitron-campaign-l/questions.md`, "WATCHER 2026-12-07 12:13").
Line numbers are main `1256ec8494` (#5456). "Read" means I read the code there; "ran" means the
probe in §9, reverted, `git status` clean after.

**No migration and no schema change.** The departure row stays where it is; the lane may start this
whenever it is cleared.

## 1. Should this exist?

Yes. Today a printed bill marked **Left unpaid** can be paid in full or closed as a deferred payment
from Find a bill, but never reopened: not when the guests come back to split it, not when it was
marked by mistake, and not to give a deposit back properly. The owner's outcome is one new exit: the
same **Reopen bill** staff already use, offered on such a bill. Nothing else changes.

## 2. What Left unpaid does today (read)

- **Till:** bill menu (⋮) → **Record unpaid departure**, a reason, a supervisor's PIN when needed
  (guide `table-service.md:969-972`).
- **Route:** `recordUnpaidDeparture`, `apps/server/src/unpaid-departure.ts:66-178`. Permission
  `sale.void` with an override (`:80-84`). If the bill is not yet printed it **issues the invoice**
  now (an F2 receipt, or the F1 full invoice already chosen) through `issueUnpaidInvoice`
  (`:109-127`). A printed bill files **nothing**. It writes one `unpaid_departures` row: bill, invoice,
  amount still owed, reason, who (`:279-293`). That table is append-only (`packages/db/src/classification.ts:101-105`)
  and holds one row per bill (`unpaid_departures_working_order_key`,
  `packages/db/src/schema/unpaid-departures.ts:57`). It stops the bill's fired, unserved kitchen
  dishes, keeping their charge (`:185-260`), stamps `collected_at`, and closes the party (frees the
  table) once no other bill holds it (`:164-178`, `party-close.ts:120-158`). The bill stays `placed`.
- **Find a bill:** the bill is `left_without_paying` (`find-bill-bills.ts:124-128`); the strip counts it;
  the "owed" filter finds it (`:152`). Opening it shows the **collection window**
  (`apps/till/src/till-app.ts:5456-5488`, `widgets/find-bill-dialog.ts:393-467`): what is owed, tiles
  **Full invoice instead** and **Close as deferred payment**, then cash or card for the whole amount.
- **Dashboard orders:** status "Left without paying" (`orders-list.ts:112`); the order's detail shows the
  departure (`orders-detail.ts:686-697`).
- **Later payment:** the collection window takes the rest; or **Close as deferred payment**
  (`deferred-close.ts:84-89`; till `state/deferred-close.ts:156-177`) settles it with a deferred tender
  for good. No reader in a report or the accountant's workbook reads `unpaid_departures` (every reader,
  `rg unpaidDepartures apps packages`): the invoice counts as issued and unpaid, like any.
- **Reopen today:** refused `bill.left_unpaid` (`bill-reopen-state.ts:18-23`), pinned by
  `split-after-print.test.ts:621` and `reopen-with-advance.test.ts:1032`.

## 3. What Reopen bill does on a normal printed bill (read)

`POST /api/working-orders/:id/split-after-print` (`till-drawer-and-cancel-routes.ts:144-178`):
permission `payment.take` ("Take payments", guide `:1033`), no PIN, and the device profile's
reopen right (`assertMayReopenPrinted`). `reopenToSplitIn` (`split-after-print.ts:119-155`) checks the
bill's state (`billReopenRefusal`), its money (`refuseSplitMoney`: nothing pending or under way), its
unserved dishes; opens a **new** open bill in the same party naming the old in `reopened_from`, copying
its dishes and discounts (`:94-134`, `:410-482`); files a **whole credit** of the receipt (an R5; on a
full invoice an R4 to the customer, `cancel-credit.ts:81-93`); abandons the old bill; carries its
received payments to the new one (`split-after-print-money.ts:38`). A deposit the receipt took off is
no longer taken off; it goes back on the reopened bill (A1885 RA-D4, `reopen-with-advance.test.ts:954`).

## 4. What changes

**The left-unpaid mark.** It stays, unchanged, on the old bill as history: the departure happened. The
reopened bill is a new bill with no departure row, so every reader treats it as an ordinary open bill;
the old one is abandoned and credited, so Find a bill drops it (`find-bill-bills.ts:57`, live bills
only) and the dashboard lists it as cancelled, like any reopened bill (`orders-list.ts:111`). If the
guests leave again, the new bill takes its own departure row; the one-row-per-bill key allows it.

**The table.** Lifting the refusal alone is not enough. Ran (P1): with `bill.left_unpaid` lifted, Reopen
bill on a departed single-bill table succeeds, and the new open bill sits in the **closed** party with
no table. No till screen can reach it. So:

- **Party still open** (marked by mistake while the table is seated, or another bill keeps it): Reopen
  works exactly as today, from the bill menu on the table.
- **Party closed** (the usual case once the guests have gone): Reopen asks where the bill goes, and the
  server reopens it and moves the new bill there in the same transaction with the existing
  `moveBill` (`move-bill.ts:141-146`: "a free table (a new party), [another party] or the counter").
  The old table may be free, reused by new guests, or removed; the person picks (DA1).

**The refusal.** `billReopenRefusal` keeps `bill.left_unpaid` only for a departed bill whose party is
closed when the request names no place to go. It stays reachable (a stale till, Pay for items from an
old read), its words stay true ("This bill was recorded as left unpaid, so its guests have gone."),
and nothing guards its reachability by code (`scripts/errors-reachable.test.ts` checks module
imports, not codes; `alert-codes.test.ts` is alerts only). `advance-taken-off.ts:139` asks the same
function as "could a place be chosen", so a departed table bill counts as reopenable.

**Cases (real events only):**

| Bill | After A1914 |
| --- | --- |
| Printed, nothing paid, left unpaid | Reopen: R5 credit (R4 on a full invoice), new bill owes the whole total |
| Part paid, then left unpaid | Reopen carries the payment, as for any reopen (`carryReceivedPayments`) |
| Deposit taken off (A1885 lock) | Reopen frees it; it goes back on the reopened bill; the plain refund is refused (`reopenBill`) |
| Closed as deferred payment | Unchanged: settled, so `working_order.not_placed` (`working-order-counter.ts:376`); closed for good, as the guide says |
| Counter order | Unchanged: `bill.not_at_table`. A Counter order cannot be left unpaid (the departure needs a party) |
| Unserved dishes still listed | Unchanged: Reopen's own panel (`refuseUnservedDishes`) |

**What it files.** Left unpaid: unchanged. Reopen: the same whole credit as today. No new record
shape; `computeHuella`, chaining, numbering and the append-only triggers are untouched.

**#5456's second exception** goes for table bills. A deposit on a left-unpaid table bill now goes back
only through the reopened bill, filed. It stays for a Counter order issued unpaid that took a deposit
off (`reopen-with-advance.test.ts:1077`; `advance-taken-off.test.ts:84-98` builds one), because a
Counter order cannot be reopened (DA2). The tip exception stays.

## 5. Worked example (figures ran in P1 unless marked)

Table 2, Grill for two €72.00 at 10% (65.45 + 6.55). Deposit A/1 €20.00 (18.18 + 1.82). Print: the
table's receipt files €52.00 (47.27 + 4.73), taking A/1 off. The party leaves; Left unpaid records
€52.00 owed and frees Table 2. Next day they come back. Staff open the bill in Find a bill, choose
**Reopen bill**, pick Table 2 (free): Waitron files the receipt's credit, −€52.00 (−47.27, −4.73), and
seats a new party at Table 2 with the reopened bill: total €72.00, €20.00 received (A/1's payment),
€52.00 owing. A guest wants the deposit back: Give money back on A/1, €20.00, files −€20.00 (−18.18,
−1.82); printing again files €72.00 (65.45 + 6.55), and they pay €72.00. (The last two figures are
RA-D4's assertions, `reopen-with-advance.test.ts:987-995`, on a bill not left unpaid: read, not run
here.) Today the same guest's deposit goes back by a plain refund that files nothing (ran, P1:
`plain-before 200`).

## 6. Who may reopen; what the till shows

**Permission (DA3):** the same as Reopen bill: `payment.take` and the device's reopen right, no PIN.
Reopening writes no money off; the debt carries on in full on the reopened bill. The move inside it
takes `moveBill`'s table checks, not a second permission.

**Where:** (1) the bill menu on the table, while the party is open: drop `bill.leftUnpaid !== true`
(`till-table-order-screen.ts:5174`); (2) Find a bill's collection window, for a table bill: a third
row tile **Reopen bill**, then the place picker when the party has closed; the till opens the chosen
table with the reopened bill on screen.

**Current design** (lane rule 5): bill menu, `till/` `i` 2–3 and `j` B, till redesign §6, approved
26 Nov: it already draws Reopen bill. Find a bill, `till/` `be`–`bh`, approved 26 Nov: `be` draws the
list, not the collection window, and I found **no approved frame of the collection window** or of a
place picker reached from it. The PR shows the owner the window and picker in both themes and at
phone width, and writes a `Design rule change:` line only if the look changes a rule.

**Pieces used:** action row tile, `wt-choice-tile size="row" check-position="none"`
(`packages/ui/src/components/wt-choice-tile.ts`, shared-pieces.md, "Find a bill's Full invoice
instead and Close as deferred payment"); place picker, the Move bill panel's table list
`tableTarget` (`apps/till/src/widgets/table-targets.ts`) with its **To the counter** row and empty
state (`screens/till-table-order-move-panel.ts:86-103`); refusal line, `wt-form-actions`' error
(`find-bill-dialog.ts:442-445`). No new piece.

**Words** (facts only, English and Spanish): the tile reuses `split.action` "Reopen bill" / «Reabrir
cuenta» with no hint; the picker heading "Reopen at" / «Reabrir en». No new refusal: a stale read
gets `bill.left_unpaid`'s existing sentence; a taken table gets `moveBill`'s existing refusals.

## 7. Decisions

| # | Question | Default | Who |
| --- | --- | --- | --- |
| DA1 | Where a reopened bill goes once its party closed | (a) the person picks a free or seated table, or the counter, as Move bill does; (b) always to the counter as a parked order; (c) back to its own table, refused when taken | owner, via the watcher |
| DA2 | A Counter order issued unpaid with a deposit taken off | (a) keep its plain refund (outside the owner's words); (b) queue Reopen for Counter orders | watcher |
| DA3 | Permission to reopen a left-unpaid bill | (a) Reopen bill's (`payment.take`); (b) Left unpaid's (`sale.void` with a PIN) | owner, via the watcher |

## 8. Tasks (one PR; TDD, each failing test seen first)

**Task 1, server (`bill-reopen-state.ts`, `split-after-print.ts`, the route, `advance-taken-off.ts`).**
The route takes an optional `to` (`{ tableId, otherParty }` or `{ counter: true }`), required when the
departed bill's party is closed. Failing tests first, in `split-after-print.test.ts`:
"reopens a bill its party left unpaid while the party is still open, at its own table";
"reopens a departed bill whose party closed onto the free table picked, as a new party, crediting its
receipt"; "…onto a table seated since, joining that party"; "refuses a departed bill whose party
closed when no place is named, `bill.left_unpaid`, writing nothing" (control: the refusal is reached
and nothing is credited); "a reopened departed bill left unpaid again takes its own departure".
Control by deletion: drop the move and the second test fails on the closed party (P1's state).

**Task 2, deposits.** Rewrite `reopen-with-advance.test.ts:1032` and `:1054` (changed test checks
below). Move `give-back-advances.test.ts:620`'s setup to a Counter order (`placedWithDeposit`'s
shape), since a table bill can no longer reach that plain refund; its assertions stay.

**Task 3, till.** Drop the `leftUnpaid` condition at `till-table-order-screen.ts:5174`; add the tile
and picker to the collection window; open the chosen table after. Failing tests: the table-screen case
`till-app-table-service.test.ts:5007` offers Reopen; "the collection window of a departed table bill
offers Reopen bill, asks where, and opens that table"; "a Counter bill's window offers no Reopen
bill". Look at it in both themes and at phone width.

**Task 4, docs.** Guide `table-service.md:560-563` and `es/table-service.md:597` (exception narrowed to
a Counter order's ticket), `:976-977` and its twin (Reopen bill from Find a bill), the Reopen paragraph
(`:1028-1033`); `docs/backlog/fiscal.md:116-120`; the adviser sheet note at
`docs/compliance/2026-11-19-adviser-meeting.md:303` (a dated line, not a rewrite); a dated pointer in
`2026-12-06-a1885-route-a.md:28-29`; the till backlog's Task 17 list
(`docs/backlog/till.md:218`) if it names the refusal. Grep "can no longer be reopened", "ya no se
pueda reabrir", "left unpaid" again before pushing.

**Changed test checks.**
- `reopen-with-advance.test.ts:1032`, before: plain refund 200, one completed refund, no corrective.
  After: refused 409 `advance.taken_off_final_invoice` with `reopenBill: true`, nothing refunded; then
  reopened at Table 2, given back −20.00, printed 72.00. Control: restoring line 23 of
  `bill-reopen-state.ts` turns the 409 back into 200.
- `:1054`, before: `finalNotFullyPaid` with 10.00. After: `reopenBill: true`, `finalMoneyLeft: "10.00"`,
  as RA-D4's part-paid case (`:998`).
- `split-after-print.test.ts:621`, before: refused. After: refused only with the party closed and no
  place named.
- Golden huella test and `inmutabilidad` pass unedited.

## 9. Probe (ran at `1256ec8494`, reverted)

P1: `bill-reopen-state.ts:23` gated on an env flag; a scratch case in `reopen-with-advance.test.ts`
(Grill for two, €20.00 deposit, print, Left unpaid, reopen) with `--reporter=default`. Printed: party
`closed`, 0 tables, old bill `placed` and departed before; after reopen, old `abandoned`, new `open`,
`reopened_from` set, no departure, **same closed party, 0 tables**; corrective −52.00
(−47.27/−4.73); new bill 72.00, 20.00 received. A plain refund before reopening answered 200. The
failing case for the party claim would have printed an open party or a table count of 1.

## 10. Beside other work

A1643 Task 21 (`2026-11-28-substitution-2-full-invoice-changes.md`, "Task 21") admits Change customer
on an unpaid full invoice only where Reopen bill refuses; after A1914 a left-unpaid table bill is
reopenable, so it answers `customer_change.reopen_first`, and Task 21 serves Counter bills only.

## 11. Size and risk

About 150 production lines (server 70, till 80) and 400 test lines, plus guide and backlog prose.
Risk triggers: fiscal (a corrective filed on a new path), concurrency (reopen and move in one
transaction against a table another till may seat), a by-id read (the bill and the picked table).
Full review weight.
