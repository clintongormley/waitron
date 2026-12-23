# A2311: the order can be used at once after Serve 1, and a table's total leaves out a waiting card

One pull request, built on #6926 (A2303). No new look, no new words. The box's answer for a table's
bills gains one field; no money rule and no filing changes.

## Reuse search

Read: `widgets/sent-orders.ts`, `widgets/sent-row-open.ts`, `widgets/leaving-sheet.ts`,
`screens/till-table-order-sent-dishes.ts`, `state/foot-amounts.ts`, `state/bill-state.ts`,
`screens/table-bill-controls.ts` (under `apps/till/src`), `apps/server/src/parties.ts` and
`bill-payment-rows.ts`. Searched: every use of `heldAsItLeaves(`, `stillOwed(` and `.outstanding`.

| Need | Already there | Use |
|---|---|---|
| Close a sheet whose content has gone | `heldAsItLeaves(content, true)`, used by the draft dishes (`till-table-order-draft-panel.ts:280`) | Not used: it closes too early when portions are on separate lines, see part 1 |
| Money a bill's waiting cards hold | `fundsOf(...).reserved` in `bill-payment-rows.ts`, sent as a balance's `reserved` | Used as it is |
| What Pay says with a card waiting | `#besideCards` in `till-table-order-pay-summary.ts` (A2303) | Used for the shown bill |

## Current design

`DESIGN.md`, "Totals" and the sent dish's sheet, as built on main. Nothing moves.

## Pieces used

`wt-row-actions` (the dish's sheet), the order foot, the bill's row (`table-bill-controls.ts`). No new piece.

## 1. After Serve 1 the sheet closes

*Seen* (A2296, 23 December; wide till three times, phone once): open a sent dish with one portion left,
press **Serve 1**. An empty sheet stays over a blurred order for ten seconds. Pay, Tables, Bill actions and
Undo cannot be pressed.

*Cause, shown by running it in the plan's review:* once the dish is served, `sheet()`
(`till-table-order-sent-dishes.ts:703`) finds no line for the choices it was showing and returns `nothing`.
`sentOpenControls` (`sent-row-open.ts:255`) passes that to `heldAsItLeaves` without `closes`, so nobody closes
the sheet until the served course moves to Done, when the row is no longer drawn.

When another portion of the dish was served earlier, or the portion belongs to an unfolded row, the row moves
to the served one and `updated()` in `sent-orders.ts` opens the sheet again there, over Undo.

*Change:* in `TillSentOrders.willUpdate`, straight after the open row is followed (`#open.keep`): when the row
had something left to serve as it was opened or last served from (`Opened.left`), and the row it now stands in
has nothing left, hide the sheet, close the open row and do not show it again. This also closes it when another
till serves the dish. A served dish opened on purpose had nothing left, so it stays. After a keyboard serve, set
`#focusing` around the hide and hold `#focusAfterServe` until the list is no longer busy: the row's button is
disabled until then (`sent-row.ts:188`). Do not use `heldAsItLeaves(…, true)`: with portions on separate lines
it closes the sheet with one still to serve, and it misses the sheet that opens again on the served row.

`sent-orders.ts` has 999 lines of 1,000: put the closing rule in `sent-row-open.ts`, and move an existing piece
out first if needed.

*Existing tests:* about 14 in `sent-row-open.test.ts` (5) and `sent-row-unfold.test.ts` (9) expect the sheet to
stay after the last serve. The queue item changes exactly that. Change only that expectation, keep what each says
about the row staying unfolded, Undo and focus, and list each in the pull request.

*Tests, at the app or order-screen level in a real browser* (in the sent list alone a served dish's sheet is
always empty): one portion, Serve 1: the sheet has gone and Undo can be pressed, at 390 and 1280 px; Serve {N}:
closes; two portions on separate lines: the first Serve 1 keeps the sheet and the second closes it; the last
portion with one served earlier; one portion of an unfolded row; a refused serve: stays with its choices; a dish
just opened, and a served dish opened: the sheet shows; served from the keyboard on separate lines: focus ends on
the dish's row, not on the page.

## 2. The table's total and the other bills' rows say what Pay says

*Seen* (lane P on #6926): with two bills, Bill 1 of 33.00 with 20.00 waiting reads 13.00 while it is on
screen and 33.00 from Bill 2; "Still to pay at this table" counts the 20.00 too.

*Cause:* `readTillPartyBills`' rows carry no waiting money, and `#billOwes` was kept on the old figure in A2303
so that the bills add up alike.

*Change:*
- The box adds `reserved` to a party bill when cards are waiting on it (same meaning as a balance's
  `reserved`, absent at zero), with `fundsOf` over the payments `readPartyBills` already holds, that bill's only;
  no extra query. `parties.ts` is at its limit of 1,000 lines and needs the field and the call, so it must give
  up lines first.
- On the till, one function gives what a bill leaves to pay: owed + unsent − waiting, then never below zero.
  It is used by the table's total (`billsOwed`), whether that total shows, the amount on another bill's row, and
  the next bill offered after paying (`settlement-document-dialog.ts:571`, the shown amount only). The shown
  bill's part is Pay's own figure (`#payEstimate`); correct the comments this makes false.
- *Changed 2026-12-23, after the design review: its row says "Card payment in progress" in the amount's
  place, and the Paid screen offers the next bill that still has an amount to pay before it.*
- When waiting cards take all of a bill, its row shows no amount, as Pay does, and it does not count towards
  whether "Still to pay at this table" shows. It is still open and unpaid everywhere else.
- *Changed 2026-12-23, after the design review: the box sends `unsentAmount` whenever the table has another
  bill, paid or not, not only with two unpaid; `nextPaidBill` below does change, as above.*
- `stillOwed`, `outstanding`, `owesPayment`, `nextPaidBill`, `billsSeen` and `outstandingAmountsSeen` stay as
  they are: closing, deferring, refunds, Pay and the floor plan must still count money that has not arrived.
  A second till needs no change: a change to `bill_payments` already makes it read the bills again.

*Existing test:* "keeps the table's total and gives the bill list Pay's amount" (from A2303) expects 15.00; it
becomes 11.00 with 4.00 waiting, and no line with 10.00 waiting. The queue item asks for that.

*Tests:* on the box: cards waiting on both of a party's bills, received, declined, two cards on one, a "replace"
one left out, none. On the till: Bill 1's row and the table's total, seen from Bill 1 and from Bill 2; all of one
bill waiting; with an unsent dish; a new bills read with another `reserved` changes both figures; no card
waiting, unchanged; the next bill offered after paying.

## How it is built

Two implementers in turn, test first: (a) part 1, (b) part 2. Then a look in a browser at both, at 390 and
1280 px, light and dark, for lane P. The staff guide is checked in five languages; its sentence on "Still to
pay at this table" changes with part 2.

Land-check:
product: 40-130
tests: 150-450
files:
- apps/till/src/**
- apps/server/src/part*
- apps/server/src/bill-payment-rows*
- apps/server/src/bill-unsent-amounts.ts
- apps/server/src/till-api.bill-unsent.test.ts
- apps/server/src/till-api.parties.test.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog*
- docs/superpowers/plans/2026-12-23-o-a2311-serve-and-table-total.md
