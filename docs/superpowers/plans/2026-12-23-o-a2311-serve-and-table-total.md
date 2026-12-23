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
| Close a sheet whose content has gone | `heldAsItLeaves(content, true)`, used by the draft dishes (`till-table-order-draft-panel.ts:280`) | First choice; see the caution below |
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

*Cause, read in the code, to be shown by the failing test:* once the dish is served, `sheet()`
(`till-table-order-sent-dishes.ts:703`) finds no line for the choices it was showing and returns `nothing`.
`sentOpenControls` (`sent-row-open.ts:255`) passes that to `heldAsItLeaves` without `closes`, so nobody closes
the sheet until the served course moves to Done, when the row is no longer drawn.

*Change:* the sheet closes once a serve leaves nothing on the row to serve. With some left (Serve 1 of 3) it
stays, as now. The Undo strip stays as it is, for Serve 1 and Serve all.

*Caution:* the content is also `nothing` for a moment when a sheet has just opened and its line is not known
yet. The sheet must not close then. If `closes` cannot tell the two apart, close it from the serve instead.

*Tests, in a real browser:* one portion, Serve 1: the sheet has gone and Undo can be pressed, at 390 and
1280 px; two of three left: it stays and Serve still works; Serve {N}: it closes; a refused serve: it stays
with its choices; opening a dish, and opening a served dish, still shows the sheet; served from the keyboard,
focus lands on the dish's row, not on the page.

## 2. The table's total and the other bills' rows say what Pay says

*Seen* (lane P on #6926): with two bills, Bill 1 of 33.00 with 20.00 waiting reads 13.00 while it is on
screen and 33.00 from Bill 2; "Still to pay at this table" counts the 20.00 too.

*Cause:* `readTillPartyBills`' rows carry no waiting money, and `#billOwes` was kept on the old figure in A2303
so that the bills add up alike.

*Change:*
- The box adds `reserved` to a party bill when cards are waiting on it (same meaning as a balance's
  `reserved`, absent at zero), from the payments that read already holds; no extra query.
  `parties.ts` is at its limit of 1,000 lines: put new code in another file.
- On the till, one function gives what a bill leaves to pay beside its waiting cards, never below zero. It is
  used by the table's total (`billsOwed`), whether that total shows, and the amount on another bill's row.
  The shown bill's part is Pay's own figure.
- `stillOwed`, `outstanding` and every other reader of them stay as they are: closing, deferring, refunds,
  Pay and the floor plan must still count money that has not arrived. A bill whose cards take all of it still
  counts as open and unpaid.
- The till must read the bills again when `reserved` changes, or the figure goes stale: check `billsSeen` and
  `outstandingAmountsSeen` (`bill-state.ts:334`, `:346`), and what tells a second till.

*Tests:* on the box: waiting, received, declined, two cards, none. On the till: Bill 1's row and the table's
total, seen from Bill 1 and from Bill 2; all of one bill waiting; with an unsent dish; the card then fails and
the old figures come back; no card waiting, unchanged.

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
- apps/server/src/guide/*/table-service.md
- docs/backlog*
- docs/superpowers/plans/2026-12-23-o-a2311-serve-and-table-total.md
