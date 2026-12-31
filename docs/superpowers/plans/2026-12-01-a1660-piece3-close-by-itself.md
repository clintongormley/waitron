# A1660 piece 3 — Keep the bill number and close by itself: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Status: **PLAN FOR APPROVAL** (lane B, 2026-12-01), revised after a fresh read
(`~/waitron-campaign-b/a1660-p3-plan-read.md`). Two pull requests, 3a then 3b; the owner lands both (3a changes what
the fiscal module's hand-back stores; 3b decides that a bill ends with no new invoice). 3a changes
the database: **every venue resets**.

Every `file:line` below was read in the 2b worktree
(`~/workspace/worktrees/waitron-feat-b-a1660-2b-ask-on-each-bill`, head `1737287f72`, which holds
2a and 2b on a recent `main`). Piece 2 is not on `main` yet (#4802 = 2a and #4835 = 2b were both
OPEN on 2026-12-01, `gh pr view`). **3a's branch starts from `main` once #4835 has landed; if it has
not when building starts, it is stacked on `feat/b-a1660-2b-ask-on-each-bill` and rebased after.**

## Size and open questions

**Size: about 1,000 hand-written lines, over half of them tests (about 280 in 3a, 720 in 3b), plus
about 200 generated lines.** That is above the design's 500–700. Where the extra comes from:

- An automatic close that ends a party's only bill has to give the party a fresh empty bill, as
  every other path that ends a bill does (`ensureFamilyBill`, `apps/server/src/parties.ts:259`).
  That bill needs an origin and the hand-back has no device, so 3a adds a job origin, which changes
  the starting migrations of two database sets, core and workforce (Decision 9).
- One safety check the design does not name: the bill closes only when the old box's invoice is for
  what the bill here comes to (Decision 3), with its own tests.
- The cases that must be shown to leave a bill asking (Decision 1's list), the per-bill safety in
  the close (Decision 2), and driving the till's note through the real live path (Decision 7).

The generated lines: core's `0000_baseline.sql` and snapshot (the new table and the changed CHECKs),
workforce's `0000_baseline.sql` and snapshot (one CHECK), and `scripts/migration-baseline-epoch.json`.
2a's comparable table was 53 + 126 generated lines (`git log --stat` of `c693eefebc` and
`e387f46816`); this table is smaller (two columns). The design's "thousands of generated lines" is
not what 2a measured.

**Recommendation: build it as planned.**

Open for the watcher or owner:

1. **Decision 3** (the old box's invoice must be for what the bill comes to here) narrows "any bill
   it already sold". Recommended: keep. It also stops a close when the old box moved or split dishes
   off the bill before taking payment.
2. **New, found while revising, and piece 2's, not piece 3's:** a bill split before the switch (one
   guest paid here in the copy) and finished on the old box keeps asking (Decision 1). The refusal
   staff met on "Paid on the old box" steered them towards taking the old box's payment a second
   time. The rewording is done (2026-12-02, branch `fix/a1660-held-payment-refusal`); the bill that
   keeps asking is still open for the watcher.

## Goal

When an old box that was switched away from comes back and hands back its invoices, each returned
invoice keeps the bill it was sold on, here. A table bill this box copied from before the switch,
that staff have not yet answered "Has this table paid?" for, and that the old box already took full
payment for, closes by itself as paid on the old box, with no staff step and no new invoice. A till
showing that bill says so in one line.

## Architecture

Every returned sale the old box issued itself already arrives with the bill it was sold on: the old box sends its sale rows
whole (`select * from sales`, `packages/fiscal-verifactu/src/handover-return.ts:139`), and the
receiver drops the bill id only as it stores the row (`:461`) and compares rows (`:733`). The
receiver (`receiveReturnedOriginals`, in the fiscal module) now also writes, for each sale it
stores whose bill is held here, one row in a new core table `returned_sale_bills`. After each
returned batch has been stored, the box's own code (`apps/server`) reads which marked table bills
qualify and, only if there are any, closes them in a transaction of its own, one savepoint per
bill: it records the close in piece 2's `copied_bill_answers` as a new answer kind with no person,
and ends the bill as piece 2's "Paid on the old box" does. The till's party read flags such a bill,
and the existing "bill gone" line above the table's bill names the reason.

**Tech Stack:** TypeScript, Hono routes, drizzle on `node:sqlite`, Lit, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-a1660-bills-after-emergency-switch-design.md` (the piece
3 row; "Piece 3, what the hand-back already carries"; C2; C4; "Before the answers (14:03)"). Piece
2's plan: `docs/superpowers/plans/2026-11-30-a1660-piece2-ask-on-each-bill.md`.

## Global Constraints

- The owner, 14:03 ("Close automatically (Recommended)"): when the old box's invoices arrive, any
  bill it already sold closes itself as paid on the old box, with the old invoice number, no staff
  step, listed on the accountant's page (piece 4); a till with that bill open closes it with a
  one-line note.
- C2 (14:07, "Small table (Recommended)"): the bill number goes in a small table beside the
  returned sale, because sales cannot be changed once written.
- C4: a bill staff closed as "Paid on the old box" before the hand-back shows its invoice as received
  once it arrives. Piece 3 stores the link; piece 4 shows it.
- 14:21: "let's make the solution here to produce a report for the accountant, who can sort things
  out manually". Anything not named here goes on piece 4's list, not into new code. Piece 5
  (cancelling the old receipt) is not planned here (watcher, 14:59).
- Owner, 2026-11-08: no code or test for an event that cannot really happen at a venue.
- Fiscal: the close writes no sale, no fiscal record and no series row. Golden huella
  (`packages/fiscal-verifactu/src/write-path.e2e.test.ts`) and `inmutabilidad` pass UNEDITED.
- Schema: change the TypeScript schema, then rebuild each set it touches:
  `pnpm --filter @waitron/server migration-baseline rebuild --set core` and `--set workforce`
  (CLAUDE.md §3). A new append-only table goes in `classification.ts`,
  `packages/migrations/migrations.manifest.json` and `scripts/append-only-triggers.test.ts`'s list,
  as 2a's did (`c693eefebc`).
- A table `scripts/write-path-tables.json` lists is allowed in a file only from the commit in which
  that file first writes it: the guard's case "still sees a write in every file it allows"
  (`scripts/write-path-tables.test.ts:221-232`) fails an allowance for a file that writes nothing
  (2a met this, `c693eefebc`'s message).
- Product text EN and ES; the machine is "box" / "servidor"; no italics; a guide sentence must change
  what staff do (CLAUDE.md §3).
- `apps/till/src/till-app.ts` is at 24,983 of its 25,000-line cap
  (`scripts/product-file-size-limits.json:38`): at most the few lines Task 3b.3 names, and only if
  its test needs them; anything more is paid for by moving code out first. Never raise the cap.
  `apps/server/src/parties.ts` is at 932 of 1,000.

## Decisions this plan makes (the watcher or owner may overrule)

1. **What "a bill the old box already sold" means.** After each returned batch is stored, a bill
   here closes by itself when all five hold:
   - **(a) It is a table bill:** it belongs to a party (`party_id` not null). Counter orders keep
     asking (piece 2 asks before Counter collect): a Counter order is paid before it is cooked or
     collected, and ending it would take a paid order off the kitchen screen (`kitchenWork`,
     `apps/server/src/kitchen-ticket-state.ts:28-35`) and the collection list
     (`apps/server/src/working-order-counter.ts:463-470`) with nobody seeing it go.
   - **(b) It still waits for its answer:** it carries the copy's mark and is open or placed
     (`isUnansweredCopy`, `apps/server/src/copied-bill-mark.ts:10-12`). A bill staff already
     answered is not touched: "Not paid" cleared the mark and "Paid on the old box" ended it.
     _(30 December 2026, A2652: a bill answered "Not paid" now closes too, unless this box has filed
     a receipt or invoice for it, its dishes changed here, or it holds a payment or an unsent dish here.)_
   - **(c) The old box was paid for it:** an ordinary sale (neither a correction nor a credit) has a
     settlement row ("Its existence is the answer to 'is this sale paid?'",
     `packages/db/src/schema/sales.ts:423-425`) and was sold on this bill. Either the sale row itself
     names the bill (a receipt the copy already held, which the old box then took payment for; the
     hand-back adds a late settlement to a sale the receiver already holds,
     `handover-return.test.ts:858`), or a `returned_sale_bills` row names the bill. As built
     (2026-12-05), the sale also counts as paid only when its total plus its correctives' totals is
     above zero and it has no `deferred` tender (`oldBoxPaid`, `apps/server/src/old-box-paid-sql.ts`):
     a receipt credited away on the old box, or a "Close as paid later" there, is not paid.
   - **(d) The amount matches:** that sale's total equals what the bill comes to here (Decision 3).
     Since the watcher's ruling of 2026-12-05 03:31, (d) also needs the bill to hold what it held
     when it was first marked: the fingerprint stored with the mark is unchanged (Decision 3).
   - **(e) Nothing here is in the way:** the checks piece 2's "Paid on the old box" makes
     (`refuseEndingCopiedBill`, `apps/server/src/copied-bill-answer.ts`): no payment or refund under way
     (`refuseBillPaymentInFlight`), no money held (`refuseBillHoldingMoney`), no unsent dishes
     (`assertBillHasNoUnsent`).

   Every other bill keeps asking "Has this table paid?" and goes on piece 4's list, including:
   - **a Counter order** (a);
   - **a bill split before the switch and finished on the old box:** one guest's part payment is in
     the copy, so the bill holds money here (`refuseBillHoldingMoney`,
     `apps/server/src/bill-payment-rows.ts:328-337`), whether or not the returned sale's tender names
     that payment. Closing it would be an owner choice: the check would become "every part payment
     the bill holds is named by a tender of the returned sale", with its own thought about money held
     on an ended bill. Not planned;
   - **a part payment on the old box that never completed:** it writes a bill payment, not a sale,
     until the bill is paid in full (`issueIfFullyPaid`,
     `apps/server/src/bill-payment-settlement.ts:465`), and the hand-back carries sales only;
   - **Pay for items on the old box:** the sale is on a new bill the old box made, which this box
     never held, so nothing links it here (Decision 4);
   - **a reopened bill on the old box:** likewise, the new sale is on the bill Reopen made there;
   - **a receipt printed on the old box but not paid:** no settlement;
   - **a receipt the old box credited in full, or closed as "Close as paid later":** not paid (c);
   - **"Left unpaid" on the old box:** settled only when nothing was owed
     (`apps/server/src/unpaid-departure.ts:152`);
   - **a bill this box already answered "Not paid", or invoiced itself:** no longer marked; a bill
     with two invoices, piece 4's list (C6);
   - **an advance's ticket:** its total is not the bill's, so (d) fails.

2. **Where it runs: in `apps/server`, after the hand-back's transaction; read first, then one
   savepoint per bill.** `apps/server/src/return-records-api.ts` stores each batch through the
   module's `receive` seat inside `withTransaction` (`:59-115`, within the `withNodeTransaction` at
   `:55-132`). Once that has committed, the route reads the candidates from committed rows through
   `deps.db` (a return resends the old box's whole chain, `handover-return.ts:58`, so there can be
   many batches, and most find nothing). Only when there is a candidate does it open a second
   `withTransaction`, re-check each bill there, and end each one in its own savepoint
   (`withRecoverableWrite`, `packages/db/src/recoverable-write.ts`). A bill whose ending fails is
   logged with its id and left asking; the others still close. A failure of the whole close is
   logged and never refused to the old box. Reasons: a failure must not roll back the returned
   invoices (the old box would resend forever), nor let one bad bill stop every later close; and
   bills are the box's own business, so the fiscal module and the seat contract
   (`packages/module/src/handover.ts:63-92`) are unchanged and no file under `apps/server/src`
   imports the regime (`scripts/module-seams.test.ts`, header at `:10-27`). The read looks at every
   marked bill, not just the batch's, so a settlement that arrives in a later batch, or a close that
   failed once, is caught by the next batch. If no batch follows, the bill keeps asking (piece 2).
   The split is a commented decision at the call (CLAUDE.md §3).

3. **The old box's invoice must be for what the bill comes to here.** "What the bill comes to" is the
   total of the sale this bill holds here if it holds one, else its lines less its held discounts,
   the figure the till shows (`heldTotalCents`, `apps/server/src/bill-discounts-off-sql.ts:22-23`,
   used for `PartyBill.total` at `parties.ts:774,796`). Reasons: staff can add dishes to a bill from
   the copy without being asked (piece 2 asks only before money moves), so a table that paid on the
   old box and then had dishes added here would otherwise close with those dishes unpaid; and if the
   old box moved or split dishes off the bill before taking payment, the bill here would otherwise
   close holding dishes that went to another bill there. A mismatch fails safe: the bill keeps
   asking. The cost: a bill the old box changed in its last seconds before taking payment also
   keeps asking. A test with a percentage discount over several lines (3b.1) guards against the two
   figures never matching through rounding; this was read, not run, until that test runs.
   **Narrowed by the watcher's ruling of 2026-12-05 02:29:** a matching total is not enough when
   this box may have changed the bill's dishes since the emergency switch, since a review closed a
   €35 seafood rice bill with an old-box sale of €35 of steak and croquettes. The bill keeps
   asking if it holds a dish sent here at or after the latest emergency takeover's recorded time
   (`handover_activations.activated_at`, written in the transaction that marks the bills), or a
   dish not yet sent (a held dish's quantity can be raised here leaving no time on any line), or if
   a dish was cancelled off it since then (`order_events`, `dish.cancelled`). With no emergency
   takeover recorded, nothing closes. No schema change.
   **Replaced by the watcher's ruling of 2026-12-05 03:31:** clock times were beaten by edits that
   leave none, a clock set back and a second takeover. The mark now stores a fingerprint of what
   the bill holds (each line's id, dish, quantity, price, note, options, the line it is an extra
   of and whether it was sent, and each discount on the bill or its lines), in
   `working_orders.copied_fingerprint`; a bill already marked, or marked again after "Not paid",
   keeps its first one. The bill closes only while that fingerprint is unchanged, and never
   without one; no clock time decides. A bill holding a dish held when it was marked, and left
   as it was, can close again. A bill unchanged here still closes when the old box sold other
   dishes for the same total: the hand-back carries no invoice lines, and each automatic close
   goes on piece 4's list. The added column rebuilt core's starting migration, so every venue resets.
   **Amended 2026-12-05 (review fixes):** the fingerprint also carries the ids of the bill's
   adjustments and of its `dish.cancelled` and `dish.moved` events; only an emergency switch stores
   one (a restore's mark stores none); the database refuses changing or clearing it once set.

4. **The link table: one row per returned sale, naming the bill it was sold on, when that bill is
   held here.** New core table `returned_sale_bills` (`sale_id` primary key, `working_order_id`),
   append-only, classified `ledger`. The receiver writes it from the incoming sale row's
   `working_order_id` before it stores the row without it, and only when that bill is held here (a
   bill opened on the old box after the copy means nothing here). The design also names "the bill a
   reopened bill replaced and the bill Pay for items took dishes from". Neither decides the close:
   Pay for items pays part of the dishes, and a reopen closes something only if the old box printed,
   reopened and was paid again with the total unchanged, after the copy stopped. Storing them would
   mean adding a part to every batch the two boxes exchange (the old box's bill rows are not sent,
   `handover-return.ts:131-135`), so both boxes would have to run the same version. **If piece 4's
   list needs those two links, they are piece 4's to add, and that is the point to ask the owner**:
   the 14:07 relay records only "Small table (Recommended)", not those links. Core's table, not the
   fiscal module's (as `returned_invoice_records` is,
   `packages/fiscal-verifactu/src/schema/returned-invoices.ts:4`), because the box's own code must
   read it (Decision 2); the fiscal module already writes core's `sale_reissues` from the same file
   (`scripts/write-path-tables.json`, `sale_reissues`). Its writer is
   `packages/fiscal-verifactu/src/handover-return.ts` alone.

5. **The automatic close is recorded as a new answer kind with no person, written by piece 2's file.**
   `copied_bill_answers` (`packages/db/src/schema/copied-bill-answers.ts`) gains answer
   `sold_on_old_box`, and `person_id` becomes nullable: null exactly for that kind. Its `sale_id` is
   the old box's paid sale (Decision 1 (c)); `old_invoice_number` stays null (piece 4 reads the number from the
   sale, which meets the owner's "with the old invoice number"). The insert is an exported
   `recordSoldOnOldBox` in `apps/server/src/copied-bill-answer.ts`, so that file stays the table's
   only writer (`scripts/write-path-tables.json:21`; `docs/developers/conventions-data.md:1141`).
   One table of answers keeps piece 4's "how each bill ended" a single read.

6. **C4 is linked by the bill id, never by the typed number.** A staff "Paid on the old box" answer
   names the bill (`copied_bill_answers.working_order_id`); the returned sale's link row names the
   same bill. Piece 4 joins the two. The typed number may be mistyped, "Not known" (null), or written
   differently from the invoice's own number. Piece 3 writes nothing extra for C4: the receiver
   writes the link whatever state the bill is in, an ended one included (test in 3a.2).

7. **The till's one-line note.** The table screen already shows a line when the bill on screen
   leaves the table after a re-read of the party's bills ("Bill 1 is no longer at this table. Now
   showing Bill 2.", `noticeAfterGone`, `apps/till/src/state/reopened-bill.ts:34-43`; strings
   `table.bill_gone*`, `apps/till/src/i18n/strings.ts:2109-2110`). Piece 3 words that line when the
   bill that left ended as paid on the old box: the party read gains `paidOnOldBox: true` on an
   ended bill with a `paid_on_old_box` or `sold_on_old_box` answer, and `noticeAfterGone` picks the
   new wording. Both kinds, because the till shows the same outcome either way and the check costs
   the same. Words:
   - EN `table.bill_paid_on_old_box`: "{gone} was paid on the old box and is closed. Now showing
     {shown}."; `table.bill_paid_on_old_box_unnumbered`: "That bill was paid on the old box and is
     closed. Now showing {shown}."
   - ES: "{gone} se pagó en el servidor anterior y está cerrada. Ahora se muestra {shown}."; "Esa
     cuenta se pagó en el servidor anterior y está cerrada. Ahora se muestra {shown}."

   **How the till hears of it.** A close reaches the till as a live change to `working_orders`
   (`apps/till/src/api/live-connection.ts:10`). On the table screen that runs `#rereadOpenTableOrder`
   (`apps/till/src/till-app.ts:3965-3969`, `:13021-13056`), which reads the table's groups and lines
   and polls the floor but not the party's bills; and `#rereadBillsOnTimer` (`:3957-3963`), which
   reads the bills and moves the screen, but only while a draft, a split panel or a Pay window is open
   for the party (`:13058-13073`). So a bill on screen with none of those open may not move off; this
   was read, not run. Task 3b.3's test drives the real live path (`liveReadFixture`) for an open and
   a printed bill. If either does not move, the till change is: a helper
   `copiedBillOnScreen(bills: readonly PartyBill[], billId: string | undefined): boolean` in
   `apps/till/src/state/copied-bill-question.ts`, and in the `#tableOrderLive` run (`:3965-3969`)
   one added call that, when it is true, re-reads the party's bills the way `#rereadBillsOnTimer`
   does (`this.#loadPartyBills(undefined, true, true)`). That is at most three lines in `till-app.ts`,
   within its 17 lines of room; if it needs more, a self-contained piece of `till-app.ts` moves out
   first.

   **Piece 2's wording that becomes false.** `copied_bill.answered_elsewhere` says the bill was
   "answered, or the bill closed, on another device" (`strings.ts:1754-1755`, ES `:4726-4727`).
   After an automatic close it was the box. New EN: "“Has this table paid?” no longer needs
   answering for this bill: it was answered on another device, or the bill has closed. Check the
   bill before trying again." ES: "Esta cuenta ya no necesita respuesta a «¿Ha pagado esta mesa?»:
   se respondió en otro dispositivo o la cuenta se ha cerrado. Revisa la cuenta antes de volver a
   intentarlo."

8. **Dishes still in the kitchen.** Only table bills close (Decision 1a). At a table guests pay at
   the end, so the dishes on a bill the old box was paid for have normally been served. If one is
   still being made, piece 2's Decision 1 applies unchanged: an ended bill leaves the kitchen screen
   (`kitchenWork`, `kitchen-ticket-state.ts:28-35`) with no VOID slip, the outcome the owner already
   accepted for staff's answer.

9. **A new job origin, `handover_return`, for the fresh empty bill.** `ensureFamilyBill` needs an
   origin (`OriginConfig`, `parties.ts:259-271`), and the hand-back has no device. Job origins are the
   house way to name a writer with no device (`packages/shared/src/origin.ts:9-19,37-38`); bills are
   already made under one, `jobOrigin("dashboard")`, when a booking seats a table
   (`parties.ts:216`), and `close-of-day.ts:80` uses `jobOrigin("business_day_close")`. A new,
   honestly named origin rather than borrowing one. Adding it changes the CHECK on every column
   built from `SOURCES`: five in core (`working_orders_source_ck`,
   `order_amendments_captured_by_source_ck`, `unpaid_departures_source_ck`,
   `deferred_closures_source_ck`, `incidents_source_ck`) and one in workforce
   (`time_entries_captured_by_source_ck`, `packages/workforce/drizzle/0000_baseline.sql:324`, from
   `packages/workforce/src/schema/time-entries.ts:58`); the payments and fiscal sets use
   `SALE_SOURCES` and are untouched. So it goes in 3a with the venue reset, and both sets are
   rebuilt. The dashboard labels it as it labels the others
   (`apps/dashboard/src/i18n/strings.ts:1414-1418`): EN "Old box's return", ES "Devolución del
   servidor anterior".

10. **Not a fiscal act; no new refusal; no database trigger.** The close writes `copied_bill_answers`,
    the bill's status and revision, the party's revision, perhaps a fresh empty bill, and withdraws
    pending department transfers, the same writes as piece 2's "Paid on the old box"
    (`copied-bill-answer.ts:92-111`). It writes no sale, record or series row (asserted in 3b.1). It
    refuses nothing: a bill that does not qualify is left alone, so there is no new error code. The
    database rules are CHECKs on the answer's shape only. A trigger proving that a
    `sold_on_old_box` answer's sale is settled and linked to its bill would guard the record of the
    close, not the close itself (the move to `abandoned` has no such rule for piece 2 either), and
    the close has one writer. The owner lands both pull requests, as the design says ("owner
    (fiscal)").

## Review Focus

- **Dishes added on this box after the switch**, then the old box's paid invoice for the copy's
  dishes arrives: the totals differ, so the bill keeps asking and nothing is closed (3b.1).
- **A till taking payment while the hand-back arrives:** a payment under way leaves the bill alone;
  once the close has committed, a payment on the ended bill is refused as on any ended bill, with
  nothing written (3b.1).
- **The close fails**, for one bill or for all: the old box still gets its receipt, the returned
  invoices stay stored, the failure is logged, the failing bill keeps asking, and other bills still
  close (3b.1, 3b.2).
- **The same batch arrives twice** (a lost receipt): the second pass closes nothing more and writes
  no second answer or link (3a.2, 3b.1, 3b.2).
- **A till showing the bill when it closes**, open or printed, with no draft or Pay window open: the
  live change moves the screen to the next bill with the note (3b.3).

---

## PR 3a — the database and the hand-back's bill link

Branch `feat/b-a1660-3a-returned-sale-bills`. The first line of the schema commit's message says
venues reset. Lands alone: nothing reads the link table, the new answer kind or the new origin yet.
About 280 hand-written lines (over half tests) plus about 200 generated.

### Task 3a.1: `returned_sale_bills`, the new answer kind and the new origin

**Files:**
- Create: `packages/db/src/schema/returned-sale-bills.ts`; export it from
  `packages/db/src/schema/index.ts` and `packages/db/src/index.ts` (beside `copiedBillAnswers`,
  `index.ts:215`)
- Modify: `packages/db/src/schema/copied-bill-answers.ts`
- Modify: `packages/db/src/classification.ts` (beside `copied_bill_answers`, `:106-110`),
  `packages/migrations/migrations.manifest.json`, `scripts/append-only-triggers.test.ts` (its list,
  `:42`), `scripts/schema-constraints.test.ts` (the new table's two foreign keys, beside
  `copied_bill_answers`' at `:293-295`; the kept check name at `:864` is unchanged)
- Modify: `packages/shared/src/origin.ts` (`SOURCES` gains `"handover_return"`),
  `apps/dashboard/src/i18n/strings.ts` (`source.handover_return`, EN and ES, Decision 9)
- Regenerate: `packages/db/drizzle/*`, `packages/workforce/drizzle/*`,
  `scripts/migration-baseline-epoch.json`
- Test: `packages/db/src/schema/returned-sale-bills.test.ts`; new cases in
  `packages/db/src/schema/copied-bill-answers.test.ts` (its existing cases, the one at `:152`
  asserting `copied_bill_answers_old_invoice_ck` included, pass unedited)

Not here: the write-path allowance for `returned_sale_bills` (3a.2, the commit that first writes it).

**Interfaces:**
- Produces: `returnedSaleBills`: `saleId` (`id`, primary key, foreign key to `sales.id`, `restrict`),
  `workingOrderId` (`id`, not null, foreign key to `workingOrders.id`, `restrict`); index
  `returned_sale_bills_working_order_idx` on `workingOrderId`.
- Produces: `copiedBillAnswer` gains `"sold_on_old_box"`; `personId` loses `notNull()`; the check
  keeps its name, `copied_bill_answers_old_invoice_ck`, with the body
  `case answer when 'normal' then old_invoice_number is null and sale_id is null and person_id is not
  null when 'paid_on_old_box' then person_id is not null when 'sold_on_old_box' then
  old_invoice_number is null and sale_id is not null and person_id is null else 0 end` (the
  `else 0`: a CHECK whose expression is null passes). The fresh read ran this body on `node:sqlite`:
  it accepts the three right shapes and refuses six wrong ones.
- Produces: `jobOrigin("handover_return")` type-checks.

- [ ] **Step 1: Write the failing tests** (`useVenueDb`; refusals asserted by their words, with
  `restrictRefused`/`triggerRaised` from `packages/db/src/constraint-target.ts` where they fit):
  - `returned_sale_bills`: `a link names a held sale and a held bill`; `a link to a missing bill is
    refused` (foreign key); `a sale has at most one link` (primary key); `a link is never changed or
    deleted` (append-only triggers); `a linked bill cannot be deleted` (`restrict`).
  - `copied_bill_answers`: `a sold-on-old-box answer has no person, names a sale and no number`
    (accepted); `a sold-on-old-box answer with a person is refused`; `a sold-on-old-box answer with no
    sale is refused`; `a sold-on-old-box answer with a typed number is refused`; `a normal or
    paid-on-old-box answer with no person is refused`.
- [ ] **Step 2: Run** `pnpm --filter @waitron/db exec vitest run src/schema/returned-sale-bills.test.ts
  src/schema/copied-bill-answers.test.ts`. Expected: FAIL (no table; the new kind refused).
- [ ] **Step 3: Implement**, then `pnpm --filter @waitron/server migration-baseline rebuild --set core`
  and `pnpm --filter @waitron/server migration-baseline rebuild --set workforce`.
- [ ] **Step 4: Run** the two files (PASS), then from the root `pnpm exec vitest run
  scripts/schema-constraints.test.ts scripts/append-only-triggers.test.ts
  scripts/behavioural-triggers.test.ts scripts/starting-migrations.test.ts
  scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
  scripts/append-only-migration-sets.test.ts scripts/write-path-tables.test.ts
  scripts/id-columns-are-references.test.ts`, then `pnpm --filter @waitron/shared exec vitest run
  src/origin.test.ts src/index.test.ts`, the workforce package's tests, the dashboard's i18n tests,
  and `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts
  inmutabilidad`. Expected: all pass; golden huella and `inmutabilidad` unedited. Read each run's
  `Tests` count.
- [ ] **Step 5: Commit** `-s`, first line naming the venue reset.

### Task 3a.2: The receiver links each returned sale to its bill

**Files:**
- Modify: `packages/fiscal-verifactu/src/handover-return.ts`: in `receiveReturnedOriginals`, right
  after it stores a sale (`:461`), write the link from the incoming row's `working_order_id`
- Modify: `scripts/write-path-tables.json` (`"returned_sale_bills":
  ["packages/fiscal-verifactu/src/handover-return.ts"]`), `scripts/write-path-tables.test.ts` (the
  pinned list at `:192-215` and the header prose at `:7`), `docs/developers/conventions-data.md`
  (the list at `:1117`, and a sentence after `:1141`: "`returned_sale_bills` is written only in
  `packages/fiscal-verifactu/src/handover-return.ts` (`receiveReturnedOriginals`).")
- Modify: `apps/server/src/deferred-close.ts:262-268` (its comment says the card charge "is then the
  one link left"; no longer true, cut that clause)
- Test: `packages/fiscal-verifactu/src/handover-return.test.ts` (new cases, its `original` /
  `receiver` fixtures, `:58-108`)

**Interfaces:**
- Consumes: `returnedSaleBills` (3a.1).
- Produces: a link row `{ saleId, workingOrderId }` for each sale the receiver stores whose incoming
  `working_order_id` is a bill held here; none otherwise. Nothing else in the batch format changes.
  The sale row is still stored with `working_order_id` null and compared without it (`:461`, `:733`
  unchanged): a sale here may not name a bill (unique `sales_working_order_id_key`, `sales.ts:212`)
  that already holds its own sale.
- `readReturnedOriginals` fills an outgoing sale's empty `working_order_id` from
  `returned_sale_bills`, so a box passing on an earlier box's sale passes its bill on when it held
  it; the batch's shape is unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `links a returned sale to the bill it was sold on` — the receiver holds bill B; the incoming
    sale names B: one row `{ saleId, workingOrderId: B }`; the stored sale's `working_order_id` is
    null; `complete: true`.
  - `writes no link for a bill this box never held` — no row; the batch is still `complete: true`.
  - `links a sale to a bill staff already closed as paid on the old box` — B ended (`abandoned`)
    with a `paid_on_old_box` answer: the row names B (Decision 6).
  - `adds the old box's payment to a receipt this box already held, on a placed marked bill` — the
    receiver holds B placed, marked, with sale S1 unsettled; the batch carries S1's tender and
    settlement: both stored, no link row (S1 already names B), `complete: true`.
  - `a resent batch writes no second link` — the same batch twice: one row.
- [ ] **Step 2: Run** `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/handover-return.test.ts`.
  Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file (every existing case passes), `src/handover-summary*.test.ts`,
  `src/write-path.e2e.test.ts` and `inmutabilidad` unedited;
  `pnpm --filter @waitron/server exec vitest run src/return-records.test.ts
  src/return-records.real.test.ts src/deferred-close.test.ts`; root `scripts/write-path-tables.test.ts
  scripts/module-seams.test.ts`. Expected: PASS.
- [ ] **Step 5:** `docs/backlog.md:1228-1230`: the returned sale is now linked to its bill (A1660
  3a); the bill does not yet close by itself (3b). Commit `-s`.

---

## PR 3b — the bill closes by itself, and the till says so

Branch `feat/b-a1660-3b-close-sold-bills`, after 3a lands. No schema change. About 720 hand-written
lines (over half tests).

As built (2026-12-05): the read also leaves out bills held here (Decision 1 (e)), so a batch whose
bills are all held opens no write; the shared ending lives in `copied-bill-answer.ts`.
After review (2026-12-05): each bill ends in `withRecoverableWrite`, not a bare
`tx.transaction(...)`, so an error that ends the whole transaction reaches the route's handler; a
bill whose check throws is logged and skipped by the read as well as the close; a bill any of whose
sales has a refund still pending keeps asking (Decision 1 (e)); the close reads its candidates once
inside its write; failures log `errorCode`; the route's dependency is `tradingContext`; and both
answers share `refuseEndingCopiedBill`.
After the watcher's ruling (2026-12-05 02:29): a bill whose dishes were sent, raised or cancelled
here since the switch, or that still holds a dish not sent, keeps asking whatever the totals
(Decision 3). Replaced on 2026-12-05 03:31: a bill keeps asking unless it holds what it held when
it was first marked (Decision 3), which adds a column; "No schema change" above no longer holds.

### Task 3b.1: Finding and closing the bills the old box sold

**Files:**
- Create: `apps/server/src/copied-bill-return.ts`
- Modify: `apps/server/src/copied-bill-answer.ts` (gains `recordSoldOnOldBox`; its paid-on-old-box
  ending moves to the shared function below, its tests pass unedited)
- Modify: `apps/server/src/testing/returned-sale.ts` (a seeding helper, below)
- Test: `apps/server/src/copied-bill-return.test.ts` (the fixtures of
  `apps/server/src/copied-bill-answer.test.ts:31-62`: `provisionBillVenue`, `tabWith`,
  `printOrderForTest`, `leaveOpenBillsForStaffTx`)

**Interfaces:**
- Consumes: `returnedSaleBills`, the `sold_on_old_box` answer (3a.1).
- Produces: `endCopiedBillAsPaid(tx: Transaction, cfg: OriginConfig, billId: string, partyId: string | null):
  Promise<number>` in `copied-bill-answer.ts`: what `answerCopiedBill` does after inserting its
  paid-on-old-box answer (`copied-bill-answer.ts:101-111`: status `abandoned` with revision + 1,
  then for a party bill `ensureFamilyBill` and `bumpPartyRevision`, then
  `withdrawPendingDepartmentTransfers`); returns the new revision.
- Produces: `recordSoldOnOldBox(tx: Transaction, billId: string, billRevision: number, saleId: string):
  Promise<void>` in `copied-bill-answer.ts`: inserts `{ answer: "sold_on_old_box", personId: null,
  saleId, oldInvoiceNumber: null, billRevision, answeredAt: nowIso() }`.
- Produces: `billsSoldOnOldBox(db: Database | Transaction): Promise<string[]>` in
  `copied-bill-return.ts`: the ids of table bills meeting Decision 1 (a) to (e), (e) by the same
  three checks as the close. Reads only.
- Produces: `closeBillsSoldOnOldBox(tx: Transaction, cfg: OriginConfig, billIds: readonly string[],
  log: Logger): Promise<string[]>`, the ids it closed. For each id, in its own savepoint: re-check
  Decision 1 (a) to (d); check (e) by calling the three checks and treating an `AppError` as "leave
  it asking"; then `recordSoldOnOldBox` and `endCopiedBillAsPaid`. Any other error rolls back that
  bill's savepoint only, logs `log("error", "copied_bill.return_close_failed", { billId, reason })`,
  and the loop carries on. When more than one sale qualifies for a bill, the latest issued whose
  total matches.
- Produces (test helper): `seedReturnedSale(tx, args: { billId: string; nodeId: string;
  templateSaleId: string; total?: number; settled?: boolean; linked?: boolean }): Promise<string>` in
  `testing/returned-sale.ts`: a sale on a series of its own copying the template's figures (`total`
  overriding), with its link row unless `linked` is false, and a cash tender and settlement unless
  `settled` is false. `seedReturnedCardSale` beside it is the pattern.

- [ ] **Step 1: Write the failing tests** (template sale: a second bill of the same dishes, printed,
  so totals match unless a test changes them):
  - `finds and closes a table bill the old box sold, with no person and no new invoice` —
    `billsSoldOnOldBox` returns it; after the close, answer row `{ answer: "sold_on_old_box",
    personId: null, saleId: <returned>, oldInvoiceNumber: null }`; status `abandoned`; bill and party
    revisions +1; the counts of `sales`, `verifactu_records` and `invoice_series` are unchanged by the
    close.
  - `closes a printed bill whose receipt the old box then took payment for` — bill placed with S1,
    marked; a settlement for S1 added: closed, `saleId` S1.
  - `matches the amount on a bill of several dishes with a percentage discount` — three different
    dishes and a 10% discount held on the bill; the template bill the same: closed.
  - `gives the party a fresh bill when it was the party's only one` — a new open bill at the party,
    origin `handover_return`, no device; a dish can be sent to it (`send` from
    `testing/bill-venue.ts`).
  - Leaves the bill asking, writing nothing, one case each: `a Counter order the old box sold`; `a
    receipt the old box did not take payment for` (`settled: false`); `a receipt the old box took
    payment for and then credited in full`; `a receipt the old box closed as a deferred payment`; `an old invoice for a different
    total` (`total` one cent more); `a dish added here after the copy` (a dish sent after
    `leaveOpenBillsForStaffTx`); `an unsent dish`; `a bill split before the switch and finished on the
    old box` (a received cash part payment on the bill, then the returned sale for the whole);
    `a card payment waiting for a manager` (`strandedPending`); `a bill staff answered Not paid`; `a
    bill staff closed as paid on the old box` (still one answer row); `a bill that was never copied`.
  - `one bill that cannot end does not stop the others` — two qualifying bills; a temporary trigger
    the test creates refuses the first bill's update: the second closes, the first stays marked with
    no answer row, the log has `copied_bill.return_close_failed` naming the first.
  - `closes nothing the second time` — two runs: one answer row; the second finds nothing.
  - `a payment sent after the close is refused with nothing written` — a cash payment through
    `bill-payments` after the close: refused with the existing ended-bill code, no sale written.
- [ ] **Step 2: Run** `pnpm --filter @waitron/server exec vitest run src/copied-bill-return.test.ts`.
  Expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file, `src/copied-bill-answer*.test.ts`, `src/copied-bill-mark*.test.ts`,
  `src/parties*.test.ts`, and the root `scripts/write-path-tables.test.ts` (unedited: only
  `copied-bill-answer.ts` writes `copied_bill_answers`). Expected: PASS.
- [ ] **Step 5: Commit** `-s`.

### Task 3b.2: Close after each returned batch

**Files:**
- Modify: `apps/server/src/return-records-api.ts` (deps gain `trading: TradingContext`; after the
  `withNodeTransaction` call at `:55-132` resolves, whatever its outcome: `billsSoldOnOldBox(deps.db)`,
  and only if it finds any, a `withTransaction` that calls `deps.requireWritable()` and
  `closeBillsSoldOnOldBox`), `apps/server/src/boot.ts:3427-3440` (pass `trading: tradingContext`)
- Modify, for the new dep: the other callers of `mountReturnRecordsApi` —
  `apps/server/src/return-records.test.ts:142` (`destination()`) and `:638`,
  `apps/server/src/return-records.real.test.ts:151`, `:474` and `:859`, and
  `apps/server/src/handover-two-boxes.test.ts:492`
- Test: `apps/server/src/return-records.test.ts` (its harness, `:55-157`: a fake module seat)

**Interfaces:**
- Consumes: `billsSoldOnOldBox`, `closeBillsSoldOnOldBox` (3b.1).
- Produces: in the route, with `cfg = { ...deps.trading, origin: jobOrigin("handover_return") }`, the
  read then (only with candidates) the close, wrapped so any error logs
  `log("error", "copied_bill.return_close_failed", { reason })` and the route goes on to sign its
  receipt as today. The commented decision at the call says why it is a second transaction
  (Decision 2).

- [ ] **Step 1: Failing tests**, the fake seat's `receive` writing a returned sale, its settlement and
  its link for a marked table bill in the route's own transaction:
  - `closes a bill the old box sold once its batch is stored` — after the POST, the bill is
    `abandoned` with a `sold_on_old_box` answer, and the signed receipt is answered as before.
  - `opens no write when no bill qualifies` — a batch with no linked sale: no answer row, and
    `requireWritable` is called once (the receive's only).
  - `keeps the receipt and the stored invoices when the close fails` — `destination()` given a
    `requireWritable` that passes on its first call (the receive's, `return-records-api.ts:60`) and
    throws on its second (the close's): the receipt is still 200, the returned sale is still stored,
    the log has `copied_bill.return_close_failed`, the bill is still marked.
  - `a resent batch closes nothing more` — the same POST twice: one answer row.
- [ ] **Step 2: Run** `pnpm --filter @waitron/server exec vitest run src/return-records.test.ts`. FAIL.
  **Step 3: Implement. Step 4: Run** it with `src/return-records.real.test.ts`,
  `src/handover-two-boxes.test.ts`, `src/boot.returned-invoices.test.ts` and the server typecheck.
  PASS.
- [ ] **Step 5: Commit** `-s`.

### Task 3b.3: The till's note

**Files:**
- Modify: `apps/server/src/parties.ts` (`FamilyBill`/`PartyBill` gain `paidOnOldBox?: true`, set in
  `readBillsOfParties`, `:747`, on an `abandoned` bill with a `paid_on_old_box` or `sold_on_old_box`
  answer; passed through by `readPartyBills`, `:589`); stays under 1,000 lines
- Modify: `apps/till/src/api/floor-api.ts:160-166` (the field, documented),
  `apps/till/src/state/reopened-bill.ts` (`BillNotice` gains `{ kind: "paid_on_old_box"; gone:
  BillRef | null; shown: BillRef }`; `noticeAfterGone` returns it when the gone bill in `bills`
  carries the flag; `billNoticeText` words it), `apps/till/src/i18n/strings.ts` (Decision 7's four
  new strings, and `copied_bill.answered_elsewhere` reworded in EN and ES)
- Modify only if Step 4's live cases fail: `apps/till/src/state/copied-bill-question.ts`
  (`copiedBillOnScreen`) and `apps/till/src/till-app.ts:3965-3969` (the one call, Decision 7)
- Test: `apps/server/src/copied-bill-return.test.ts` (the party read),
  `apps/till/src/state/reopened-bill.test.ts` (beside `:131-152`),
  `apps/till/src/till-app-copied-bill.test.ts`

- [ ] **Step 1: Failing tests:**
  - server: `the party read flags a bill closed as paid on the old box` — after the automatic close,
    and after a staff `paid_on_old_box` answer, the ended bill carries `paidOnOldBox: true`; an ended
    bill discarded by staff carries no key.
  - till unit: `noticeAfterGone words a bill that left as paid on the old box` — with and without a
    number, EN and ES text through `billNoticeText`; a gone bill without the flag keeps
    `table.bill_gone`.
  - till app, driven through `liveReadFixture` (as `apps/till/src/till-app-parties.test.ts:8717-8739`
    does), sending `change` for `working_orders`, with no draft, split panel or Pay window open:
    `an open bill on screen that closed as paid on the old box leaves with the note` and `a printed
    bill on screen that closed as paid on the old box leaves with the note` — `getPartyBills` first
    answers bill 1 marked, then bill 1 abandoned with `paidOnOldBox` and a new bill 2;
    `[data-bill-gone]` reads "Bill 1 was paid on the old box and is closed. Now showing Bill 2." and
    bill 2 is on screen.
  - till app: the existing "answered elsewhere" cases read the new `copied_bill.answered_elsewhere`
    text.
- [ ] **Step 2: Run** the three files. FAIL.
- [ ] **Step 3: Implement** the server flag, the notice and the strings.
- [ ] **Step 4: Run** the three files. If either live case still fails, add Decision 7's
  `copiedBillOnScreen` and its one call, with a unit case for the helper, and run again. Then run
  `till-app-parties.test.ts`, `till-app-pay-for-items.test.ts` (other `data-bill-gone` wordings),
  the till's string parity tests, and the root `scripts/product-file-size.test.ts`. PASS, with the
  cap unchanged.
- [ ] **Step 5: Commit** `-s`.

### Task 3b.4: Backlog and the claims piece 3 changes

No guide sentence: the till's note tells staff what happened, and there is nothing for them to do
differently (CLAUDE.md §3, a guide sentence must change what staff do).

**Files:** `docs/backlog.md:1228-1230` (A1660: pieces 2 and 3 done; piece 4 lists the rest);
`docs/backlog/replication-cloud.md`'s A1342 detail if it repeats the "not linked" sentence.

- [ ] **Step 1:** Update both; grep `rg -n "not linked|unlinked|does not identify duplicates"
  apps/server/src/guide docs/backlog*` and fix any sentence piece 3 made false (the Servers guide's
  "The list does not identify duplicates", `servers.md:344`, stays true until piece 4).
- [ ] **Step 2:** Run `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts`. PASS.
- [ ] **Step 3:** Commit `-s`. Then `/finish-branch` with the full review wave: 3a and 3b touch a
  fiscal-adjacent path and a migration (risk triggers), so the Codex run-it seat runs twice.

## Should this exist?

- **The need** is the owner's 14:03 answer ("Close automatically (Recommended)"), asked after "if we
  (waitron) know it was already paid on the old box then why isn't it already marked as paid
  here?", and C2's table (14:07).
- **Simplest alternative:** piece 2 alone; staff answer every copied bill, and piece 4 lists the
  returned invoices without their bills. It cannot close a bill the old box sold without a person,
  and piece 4 could not match a returned invoice to its bill at all (the receiver drops the bill,
  `handover-return.ts:461`). A smaller cut: 3a alone (the link, no close), which gives piece 4 its
  matching but leaves staff to answer. This plan already takes the simpler form the fresh read
  suggested: one sold-on link from what the hand-back already sends, with no change to what the
  boxes exchange.
- **True size:** about 1,000 hand-written lines over two pull requests (about 280 in 3a, 720 in 3b,
  over half of each tests), plus about 200 generated lines in core's and workforce's starting
  migrations, their snapshots and the epoch file. Above the design's 500–700, for the reasons under
  "Size and open questions".
- **Approval:** the owner's answers relayed in `~/waitron-campaign-b/questions.md`, 30 November
  14:03–14:21; the watcher cleared pieces 3–4 to plan at 14:57 and 14:59. The fresh read's
  "UNVERIFIED as an owner request" note on the reopened-from and Pay-for-items links is moot: piece 3
  no longer stores them (Decision 4). **This plan is not yet approved.**
