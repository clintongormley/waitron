# A1760: close an empty table bill from its ⋮, and the bill sheet on a wide till

Status: built on this branch. Cleared by the watcher 1 Dec 23:32 with three changes (lane O's questions.md); fresh Claude read 1 Dec 23:40. Where the build differs from the text below, "As built" at the end says so. Lane O, worktree `waitron-fix-o-a1760-close-empty-bill`, branch
`fix/o-a1760-close-empty-bill`, from main 73c5db9ae1.

## Fiscal finding (run, not read)

**Experiment.** A throwaway server test (deleted, never committed) on `useVenueDb` with
`provisionAdjustmentVenue`, driving the till's real routes. It seated a table, sent one Water, and
cancelled it through `POST /api/parties/:id/lines/:lineId/cancel-item` with
`outcome: "remove_charge"` and the dish not started (the till's "No, not started → Remove"). Around
each step it counted the rows of every one of the venue's 170 tables and diffed them.

**What a failing probe would print, written down first:** a change in `sales`, `verifactu_records`
or `invoice_series` after the cancel, or a 200 from a €0 payment on the emptied bill. **A control
in the other direction:** paying a separate one-dish bill in cash. The first run's control printed
an empty diff although a record was filed: the counter was blind (a JavaScript escape turned the
table filter into "no tables"). After the fix the control printed
`sales 0 -> 1, verifactu_records 0 -> 1, verifactu_submissions 0 -> 1, bill_payments 0 -> 1, …`.

**What it printed:**

| Step                                                       | Answer                                         | Rows that changed                                                                                                                  |
| ---------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Cancel, charge removed                                     | 200                                            | `working_order_lines` −1, `ticket_items` −1, kitchen VOID slip and notice. **No sale, record or payment; `invoice_series` unchanged** |
| Bill afterwards                                            | `status: open`, 0 lines                        |                                                                                                                                    |
| Pay €0 as the till does (`kind: contribution`, 0.00)       | 400 `sale.empty_basket`                        | none                                                                                                                               |
| Pay a share of nothing                                     | 409 `bill.nothing_outstanding`                 | none                                                                                                                               |
| Print the bill (`end-meal`)                                | 409 `bill.nothing_outstanding`                 | none                                                                                                                               |
| Finish table                                               | 200 `closed`; bill `abandoned`, party `closed` | `party_tables` −1, `service_commands` +1; no fiscal row                                                                            |
| Contrast: dish started, cancel keeping its charge          | 200; bill keeps its line, €2.00                | an adjustment; then Finish table answers 409 `party.bill_outstanding`                                                              |

A stack trace put on the refusal showed where the €0 payment stops: `closeZeroBillIn` →
`issueWhenFullyPaid` → `priceStoredOrderForIssuance` → `toStoredLines`
(`apps/server/src/stored-order-lines.ts:196-198`), which refuses a bill with no stored line. A €0
receipt (A1697, #4819) is for a bill that still holds dishes, all free; an emptied bill has no
line to put on one.

**Decision: (b) file nothing, just close it.** Removing the charge filed nothing and took no
invoice number, so closing has nothing to correct, and it cannot issue a receipt anyway. Two
existing actions already mark a bill with no lines `abandoned` and file nothing: Finish table
(`apps/server/src/party-close.ts:62-65`, `:130-136`) and Merge bills, once it has moved the lines
away (`apps/server/src/bill-actions.ts:128-129`, `:206-209`). Closing is refused once anything was
paid on the bill, even money given back, and on a `placed` or `settled` bill (`requireUntouched`,
`bill-actions.ts:79-86`). I did not run an open bill that holds a filed sale but no payment; I
believe none exists. Even then, closing changes only the bill's own status, never a sale or a
record. **This change issues and files nothing,
so the lane lands it.**

Finish table already closes the owner's Table 3 today: it was the party's only bill, and Finish
table (table name → bottom of the sheet) answered `closed` in the probe. What was missing is a way
in from the bill's ⋮, and any way at all for an empty bill beside other bills, except merging it.
**Superseded 2 Dec (watcher, option 2): the ⋮ of a party's only bill still offers no Close this
bill; Finish table, on the table menu, frees that table.**

## Server

- **Superseded in part (see "As built" for the checks the code makes).** New `apps/server/src/bill-close.ts`, `closeEmptyBill(tx, cfg, billId, command)`. **The bill's
  own checks come first, on every path:** `requireEconomicWrite`; `guardPathParty` with
  `bump: false` (party revision checked, `bill-actions.ts:100-113`); `requireUntouched` (only
  `open`, no pending or received payment, `bill-payment-rows.ts:162,261-273`;
  `bill-actions.ts:79-86`); a line count of 0, or the new `bill.not_empty { workingOrderId }`; and other tills' drafts, through `requireBillEditors` and
  `assertBillHasNoUnsent`, as `requirePartyClosingEdits` does (`party-close.ts:115-117`). Then it
  moves the party revision on, sets `status: "abandoned"`, and calls
  `withdrawPendingDepartmentTransfers` and `bumpRevision` as merge does
  (`bill-actions.ts:205-210`). It answers `{ state: "bill_closed" }`.
- **Superseded 2 Dec by the owner's decision (see "As built"): the till never runs Finish table here.** **The route never finishes the table** (plan read, 1 Dec): when the bill is the party's last one,
  the till calls the existing Finish table route instead (below), so the table finishes exactly as
  Finish table does, with its floor catch-up, repeat-request record, unserved-dishes check and
  attendance (`till-table-routes.ts:273-347`, `finish-party-service.ts:98-150`).
- `bill.not_empty` is registered in full: its type in `apps/server/src/errors.ts`, 409 in
  `till-api-errors.ts`'s status table, and EN/ES wording in `apps/till/src/i18n/codes.ts`.
- Route `POST /api/bills/:id/close` in `apps/server/src/till-bill-move-routes.ts`, built like
  merge (`:137-176`): `requireSession(…, { action: "take-orders" })`, `checkZones` on the bill, and
  a body of `expectedPartyRevision`, `partyId` and `expectedEdits`.
- **Permission:** the device's `take-orders` and no personal permission, the same as Merge bills
  (`till-bill-move-routes.ts:139`) and Finish table (`till-table-routes.ts:275`).
- **No activity_log entry:** neither of those writes one. No `recordActivity` in
  `party-close.ts` or `bill-actions.ts`, and Finish table's run changed no `activity_log` row.

## Till

- **Superseded 2 Dec (see "As built"): the row also needs a zero total and another bill the party shows.** Row **Close this bill** / **Cerrar esta cuenta** (`table.action_close_bill`) at the end of the
  bill's ⋮ (`#billActions`, `apps/till/src/screens/till-table-order-screen.ts:6677`). It appears
  only when the shown bill is `open`, has `hasPayments` false, no sent line
  (`this.lines.length === 0`) and an empty draft. No confirming step: Finish table has none.
  The same bill hides **Move dishes**, which has nothing to move on it.
- The screen is at 7,249 of its 7,250-line cap (`scripts/product-file-size-limits.json:34`), so
  `#compBill` (`:2792-2810`) moves to `table-bill-controls.ts` first, making room. No cap is raised.
- `FloorApi.closeBill` in `apps/till/src/api/floor-api.ts`. The handler in `till-app.ts` (122
  lines of room) follows `#onMergeBills` (`:18556`). **Superseded 2 Dec by the owner's decision (see "As built"): the till never runs Finish table here.** **Last bill:** when no other bill of the
  party still owes (each is `abandoned` or paid; Finish table's own test, `billOwes`,
  `party-close.ts:187-195`), the row runs `#onFinishTable` (the existing route and its
  `#onTableClosed`) instead of `closeBill`. So with bill 1 paid and bill 2 emptied, the table
  finishes. Otherwise it calls `closeBill`; on `bill_closed` it re-reads the party's bills and
  shows `billToShow(undefined, bills)` (`apps/till/src/state/bill-state.ts:196`), which skips
  abandoned bills. Its refusals go to the existing handling of `party.out_of_date`, `draft.*` and
  `bill.payments_received`. `bill.not_empty` gets EN/ES wording: "Dishes were added to this bill.
  Close it once they are moved or cancelled." / "Se han añadido platos a esta cuenta. Ciérrala
  cuando los hayas movido o cancelado."

## The sheet on a wide till (measured in Chromium, throwaway browser test, deleted)

The bill's ⋮ sheet is the shared `wt-row-actions` bottom sheet
(`packages/ui/src/components/wt-row-actions.ts`, styles in `menu-sheet-styles.ts`). Its row list
scrolls (`menuSheetRowsStyles`, `overflow-y: auto`). The till wraps the rows in a second scroller
of its own (`.bill-menu [data-table-menu-bill]`, `table-bill-controls.ts:365-370`, from #4495).

- At 1024×768 in the real `till-shell` with this bill's five rows, nothing was cut. The last row
  ended at 744 px, above the 24 px bottom gap. **I could not reproduce the owner's cut at that
  size.**
- At 1024×300, the inner scroller took over. Rows shrank from 52 to 44 px, the last row was cut at
  the scroller's edge (264–308 against a 276 edge), and the outer list reported nothing to scroll.
  The rows do scroll, but only inside the till's own box.
- With the inner scroller switched off in the same run, rows kept 52 px, the shared list
  scrolled, and the last row came whole into view above the gap (224–276 of 300).

**Superseded:** main's A1771-1 (#4905, f397200ca4) removed the till's inner scroller before this
branch's base; this branch adds only the short-window test.

## Tests (TDD; what fails if the behaviour is deleted)

Server, `apps/server/src/bill-close.test.ts`, on `provisionAdjustmentVenue`:

1. A bill of two emptied by Remove → 200 `bill_closed`, bill `abandoned`, party open, other bill
   untouched, and `sales`/`verifactu_records`/`invoice_series` unchanged. Fails with no route (404),
   or if closing files anything.
2. The party's only bill → `bill.last_bill`, bill still `open`; nothing filed.
3. A kept-charge bill → `bill.not_empty`, still `open`.
4. A paid bill → refused (`bill.payments_received`), still `settled`/`open` as it was.
5. Another till's unsent dish on it → `bill.unsent_dishes`.
6. A stale party revision → `party.out_of_date`.
7. Route inventories: `ordering("POST", …/close)` in `till-api.profile-actions.test.ts` (refusing
   case), a 401 row in `till-device-proof.test.ts`, a zone row with a refusing case in
   `till-api.profile-zones.test.ts`, and `till-api.session-person.test.ts`'s route walk run
   (a `BODIES` entry if it needs one).

Till:

8. **Superseded 2 Dec (see "As built"): the row also needs a zero total and another bill the party shows.** In `till-table-order-screen.table-menu.test.ts`: the row shows on an empty open bill, and not
   with a line, a draft, a payment, or on a `placed` bill.
9. **Superseded 2 Dec by the owner's decision (see "As built"): the till never runs Finish table here.** In `till-app-table-service.test.ts`: with another bill still owing, the row calls `closeBill`
   and shows the next bill; with every other bill paid or none, it calls `finishTable` and leaves
   the table. Fails if the last-bill case calls `closeBill`.
10. Sheet: at a short window, rows keep their height and the last row scrolls whole into view.
    Fails if the inner scroller returns (rows shrink to 44 px). The existing #4495 heading test
    (`till-table-order-screen.table-menu.test.ts:660-683`) must still pass; it checks only the
    window's bottom edge, so it would not catch a cut row on its own.

## Guide, backlog, size

- **Superseded 2 Dec (see "As built" for the guide's words).** Guide, `table-service.md`, after the ⋮ paragraph (EN `:797-800`; ES `:848-852`): "A bill with
  nothing on it and nothing paid offers **Close this bill**. If it is the table's only bill, the
  table finishes." / "Una cuenta sin platos ni pagos ofrece **Cerrar esta cuenta**. Si es la única
  cuenta de la mesa, la mesa se cierra."
- `docs/backlog.md`: no change. No entry names this, and the item lives in lane O's queue.
- Size: about 70 product lines on the server and 60 in the till, net of the `#compBill` move.
  About 180 test lines on the server and 120 in the till.

## Open question for the watcher

**Resolved: the owner saw the 1024 pictures on 2 Dec.** The owner's cut row at 1024×768 did not
reproduce: five rows fit with room to spare. The till's inner scroller was removed on main by
A1771-1; this branch adds only the short-window test.

## As built (2 Dec)

- **Last bill:** the owner's decision of 2 Dec, 09:04: closing a bill never frees the table, the
  party's last bill included; only Finish table does, and there is no per-venue setting. The till
  always closes through `POST /api/bills/:id/close`; `finishWaitsOn` is gone. The watcher (2 Dec,
  09:20, option 2): the sheet offers Close this bill only beside another bill the party shows, as
  with no bill left on screen the till cannot run Finish table.
- **Refusals:** a fully paid bill is refused as `bill.paid`, an open bill holding a payment as
  `bill.payments_received` (the watcher's change 2), a bill outside a party as `bill.other_party`,
  and a copied bill still waiting for "Has this table paid?" as `copied_bill.unanswered`, as merge
  refuses it. The till words a payment refusal with its own `table.close_bill_paid`.
  `closeEmptyBill` checks the bill with `refuseClosedBill` and `refuseBillWithPayments`, as merge
  does; `requireUntouched`, left with no caller, is deleted.
- **Server refuses the last bill** (finish-branch review, 2 Dec): a close that would leave the
  party showing no other bill is refused as `bill.last_bill`; every bill counts except one closed
  by Close this bill or merged away, so paid and left-unpaid bills count, and so do bills of parties
  joined into it. Two tills each closing one of two empty bills therefore cannot leave a seated
  table with no bill. The till words it and
  reads the bills again. Test 2 now expects that refusal.
- **Sheet:** measured with six rows at 1024×768 (the watcher's change 3); they fit, and the heading
  stays fixed while rows scroll on a short window.
- **Guide:** "… offers **Close this bill** when the table has another bill. The table stays seated
  until you choose **Finish table**." The Spanish says the same.
