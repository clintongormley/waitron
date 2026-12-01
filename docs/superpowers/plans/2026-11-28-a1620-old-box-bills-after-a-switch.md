# A1620 — after a planned handover, the old box's bills can be closed as paid later and are tidied at end of day; after an emergency switch they are left for staff

Status: CLEARED by the watcher 2026-11-28 15:05 with D1–D4 and one change (taken in below), and option (b) of 19:37; built on `feat/a1620-old-box-bills`. Fiscal: the owner lands it. Read against main
f462a47c6e; read once by a fresh reader (no Critical; two Important and three Minor findings, all
taken in below). One pull request, `feat/a1620-old-box-bills`, about two hours of building.

_(2026-12-01, A1660 piece 2b: `copied_from_old_box` is retired; Close as paid later, Pay, Print bill
and the other actions `copied_bill.unanswered` names in `apps/server/src/errors.ts` refuse a marked
bill until staff answer "Has this table paid?".)_

## What staff can do when it lands

- **Close as paid later** works on a bill another box opened or already issued, as **Pay** does
  today, except one an emergency switch or a restore left for staff (below), which it refuses with
  `copied_from_old_box` (the watcher's option (b), lane B `questions.md`, "WATCHER 2026-11-28
  19:37"). Today the till refuses with "This bill can't be closed as a deferred payment: … it belongs
  to another box …".
- After a **planned handover**, the new main box's end-of-day close issues the old box's bills still
  open from an earlier trading day, as it does its own. Today it skips them, and they stay open until
  staff deal with each one.
- After an **emergency switch**, the old box's open bills are left for staff, as after a restore
  (the end-of-day close skips them): the spare's copy may be behind the old box, so the copy's bill
  may not be the whole meal.
- Unchanged, as the owner chose: owed receipts are still retried only by the box that tried to print
  them (`apps/server/src/owed-receipts.ts:111`).

The owner's words, 27 Nov ~09:52, on the watcher's audit
(`~/waitron-campaign-shared/desk/done/20261127-0000-L-other-box-refusals.md`): "Fix 2 and 3, leave 4".

## Today (read, with receipts; nothing below was run)

- `apps/server/src/deferred-close.ts:105` refuses `other_node` when the bill's `nodeId` is another
  box's; `:131` refuses it when the bill's sale was issued by another box.
- `apps/server/src/close-of-day.ts:182` (`readCloseableBill`) and `:257` (`dueBills`) consider only
  bills whose `nodeId` is this box's. `readCloseableBill` also feeds `closeOfDayEnd` (`:217`), which
  `sale-day.ts:62` uses to date any invoice of a due bill issued after its day ended to that day's
  end.
- `before_restore` is written only by the restore (`apps/server/src/restore.ts:835-838`, every open
  and placed bill, the owner's D6 from #3847, 19 Nov) and read only by `close-of-day.ts:178` and
  `:259`. Receipt: `rg -n 'beforeRestore|before_restore' apps packages -g '*.ts' -g '*.sql'`
  (outside tests and generated migrations, the only other hits are `core.sql`'s update triggers,
  which already let the flag go from 0 to 1 on open and placed bills, as the restore does).
- A bill's `nodeId` is read, outside tests, at the five sites above, at `close-of-day.ts:280`
  (`UNTRUSTED`, the bills whose opening time this box stamps when its own time hold ends), and by
  three report queries through the alias `wo.node_id`: `packages/reporting/src/closed-bills.ts:26`
  and `cash-up.ts:103`, `:111`. Those already take every box this one took over from
  (`readHistoryNodes`, `packages/db/src/history-nodes.ts:11-30`, both handover kinds), so they are
  unchanged. Receipt: `rg -n 'workingOrders\.nodeId|order\.nodeId|bill\.nodeId|node_id' apps packages -g '*.ts' -g '!*.test.ts'`,
  read for bills.
- An old box returning its records (`packages/fiscal-verifactu/src/handover-return.ts:516-531`)
  copies its bills in under its own id with `before_restore` 0, only for a card payment whose refund
  is pending. Its sale comes in with no link to the bill (`working_order_id` null, `:463`, `:703`),
  so the close's check for a sale does not find it. What keeps the close off such a bill: no bill
  lines are copied in, and the close's scan and its per-bill check pass over a bill with no lines
  (`close-of-day.ts:182`, `:260-265`). Close as paid later refuses an open or placed one with `sold_by_old_box`
  (`chargedForASale`, added after review), because the card payment comes in linked to the bill and
  to the returned sale (`handover-return.ts:534`). (The watcher's
  correction, 28 Nov 15:05, of this plan's first wording.)
- The only writer of a takeover record is the activation transaction,
  `apps/server/src/handover-activation.ts:151-165` (`insertHandoverActivationTx`), which knows the
  operation's `scenario`, `"emergency"` or `"controlled"`. It runs once: on a repeat the
  promotion returns before its venue transaction, whether it finishes the role or finds this box
  already primary (`promote.ts:178-189`).

## The change

1. **Close as paid later.** Delete both `other_node` checks in `deferred-close.ts`. An unissued bill
   is then issued on this box's chain through the same `priceForIssuance` and `issueUnpaidInvoice`
   as today; an issued one is settled as deferred and files nothing new. Retire the reason from
   `deferred_close.ineligible` in `apps/server/src/errors.ts:833`, and drop "it belongs to another
   box" / "pertenece a otro servidor" from the code's general sentence in
   `apps/till/src/i18n/codes.ts:353-354` and `apps/dashboard/src/i18n/codes.ts:1093-1094`, plus
   the till comment at `:1077` that names the reason. Afterwards (the watcher, 28 Nov 19:37): a
   bill another box opened that is marked `before_restore` is refused again, with
   `copied_from_old_box`, worded in the till; `sold_by_old_box`, checked first, is unchanged.
2. **The emergency switch leaves the old box's bills for staff.** Move restore's update into one
   small function (`leaveOpenBillsForStaffTx`, new file `apps/server/src/bills-left-for-staff.ts`),
   called by the restore as today and by the activation transaction right after
   `insertHandoverActivationTx` when `operation.scenario === "emergency"`.
3. **End of day takes every box's bills.** Drop the node condition at `close-of-day.ts:182` and
   `:257`; `readCloseableBill` loses its `nodeId` argument, and `closeOfDayEnd`'s `scope` parameter
   goes if nothing else uses it (callers in `sale-day.ts` only). The comments at `:159-160` and
   `:207-215` that say "opened by this node" go with it. The close still runs only on the main box,
   unfenced (`close-of-day.ts:340-345`).

## Decisions for the watcher

- **D1 — drop the checks rather than accept the takeover history** (the audit offered either). Pay
  takes the same bills with no node check, so a history check would refuse nothing Pay allows.
  (The watcher, 28 Nov 19:37: not after an emergency switch. Close as paid later refuses another
  box's bill marked `before_restore`, which an emergency switch or a restore sets, with
  `copied_from_old_box`; Pay takes it.)
- **D2 — an emergency switch marks every open and placed bill, as a restore does**, in the
  activation's own transaction; a planned handover marks none (the old box handed over its current
  state before it stepped down).
- **D3 — the time-hold stamping stays this box's** (`close-of-day.ts:280`). A bill the old box opened
  while its own time was unconfirmed, still unstamped at a planned handover, is never issued by the
  close; staff close it. A box's time hold says nothing about another box's clock, and the case
  needs both an unconfirmed start and a handover the same day; no code for it.
- **D4 — invoice dating follows.** After a planned handover, an old box's bill paid on the new box
  after its trading day ended is dated by that day's end (`closeOfDayEnd`), as the new box's own
  bills are. After an emergency switch the close's end-of-day date does not apply to it, as after a
  restore. This is why the owner lands it.

## Tests (failing first)

- `deferred-close.test.ts`: a bill another box opened closes as paid later and its invoice is on this
  box's series; a bill another box issued (the sale seeded under the other box, not updated
  after insert) closes, its sale's `fiscal_state` and the record count are
  unchanged, and its settlement is `deferred`. Deletion control: restore either check, the case
  fails with `other_node`.
- `deferred-close-refusal.test.ts`: another box's bill marked `before_restore`, open, placed or
  issued, is refused with `copied_from_old_box` and nothing is written; the same bills unmarked
  close; this box's own marked bill closes.
- `handover-activation.test.ts`: an emergency activation marks the copy's open and placed bills
  `before_restore` and leaves a settled bill alone; a controlled one marks none.
- `close-of-day.test.ts`: a due bill another box opened is issued; one marked `before_restore`
  after an emergency switch is still left (`not_due`).
- `close-of-day-job.test.ts`: the job's own scan (`dueBills`) issues another box's due bill and
  leaves one marked `before_restore` (the `close-of-day.test.ts` cases call `issueBillAtClose`
  directly and would pass with the scan's filter kept); and a handed-back bill from another box,
  open or placed, holding a payment and no lines, is not issued (the watcher, 28 Nov 15:05).
- `close-of-day.every-path.later-sale-date.test.ts`: a due bill another box opened, paid after its day ended,
  is dated by that day's end.
- `close-of-day-restore.test.ts` and the restore suites pass unchanged (the move in step 2 keeps the
  restore's behaviour).

**Changed test checks (the owner's decision changes them):**
`deferred-close-refusal.test.ts:189-202` ("a bill another node holds") becomes the first acceptance
case above; `close-of-day.test.ts:697-705` ("a bill opened by another node", `not_due`) now expects
the bill issued; `apps/till/src/i18n/codes.test.ts:1048-1052` loses its `other_node` row, and the general
sentence pinned at `apps/till/src/i18n/codes.test.ts:1005` and
`apps/dashboard/src/i18n/codes.test.ts:1148` becomes the shorter one.

**Checks to run:** the files above, `deferred-close-api.test.ts`, `deferred-close.replay.test.ts`,
`report-api.deferred-close.test.ts`, `close-of-day-job.test.ts`,
`close-of-day.every-path.later-sale-date.test.ts`, `restore.test.ts`, the till and dashboard
`codes.test.ts`, `scripts/errors-reachable.test.ts`, `scripts/alert-codes.test.ts`, golden huella
and `inmutabilidad` (unedited).

## Size

Production about +30 −20 lines; tests about +250. No schema change. A box that made an emergency
switch before this lands holds its copy's bills unmarked, so the close of day would issue them and Close as paid later
would take them: reset it (the watcher accepted the reset under the pre-go-live reset rule, 28 Nov
19:37, for the close of day).
