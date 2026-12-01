# A1660 piece 2 — Ask on each bill from before the switch: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Status: **cleared by the watcher** (lane B `questions.md`, "WATCHER 2026-11-30 16:53"); 2a built,
see "As built" under PR 2a and PR 2b. Two pull requests, 2a then 2b; the owner
lands both (the answers decide whether this box issues an invoice). 2a changes the database: **every venue resets**.

**Goal:** Before staff take payment on a bill the box copied from before an emergency switch or a
restore, the till asks "Has this table paid?". **Not paid: treat as a normal bill** clears the bill's
mark. **Paid on the old box** ends the bill with no new invoice, keeping the old invoice number (or
"Not known"), who answered and when, for piece 4's list for the accountant.

**Architecture:** One new append-only table holds the answers. The box gets one till route
that records the answer and either clears the mark (`working_orders.before_restore`) or ends the bill
as `abandoned`. The database refuses clearing the mark on a printed bill unless that answer row
exists. The till reads a `fromCopy` flag on each bill and asks before Pay. The box refuses, until the
bill is answered, every action that takes money on it or issues, credits or reopens its invoice
(payments, Pay for items, Print bill, Left unpaid, Close as paid later, Reopen bill); the till
answers that refusal with the same question, so every path to a second invoice meets it. (As built: Correct
invoice and Give money back stay open; see "As built" under PR 2b.)

**Tech Stack:** TypeScript, Hono routes, drizzle on `node:sqlite`, Lit (`wt-*` primitives), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-a1660-bills-after-emergency-switch-design.md` (piece 2;
the owner's C1, C3, C4 and C5). Picture: frame 2 of
`~/waitron-campaign-shared/mockups/2026-11-30-a1660-bills-after-switch/a1660-light.png`.

## Global Constraints

- C1: every bill from before the switch asks "Has this table paid?" before payment is taken on it.
- C3: any staff member may answer; no permission is checked for the answer itself.
- C4: Paid on the old box is allowed before the old box has returned its invoices; the typed
  number is kept as typed (piece 4 shows it "not yet received").
- C5: printed bills are treated as normal too; a printed bill whose receipt is in the copy is then
  paid against that receipt, as on any printed bill.
- The owner's rule for anything else (14:21): "let's make the solution here to produce a report for
  the accountant". No code for cases not named here.
- Fiscal: golden huella and `inmutabilidad` pass unedited; no sale, record or series is written by
  a Paid on the old box answer; a Not paid answer issues a bill already fully paid, whose invoice
  the box held while it was marked (kept by the watcher, lane B `questions.md`, 2026-12-01 03:12).
- Schema: change `packages/db/src/schema` and `packages/db/triggers/core.sql`, then
  `pnpm --filter @waitron/server migration-baseline rebuild --set core` (CLAUDE.md §3).
- Product text: EN and ES, concise; the box is "box" / "servidor"; refusals say what happened and
  what to do (CLAUDE.md §3).
- `apps/till/src/till-app.ts` is at its cap (25,250 of 25,250 lines): new till code goes in new
  files, and any line added to `till-app.ts` is paid for by moving code out first. Never raise a cap.

## Decisions this plan makes (the watcher or owner may overrule)

1. **Paid on the old box ends the bill `abandoned`**, open or printed. No existing path ends a bill
   this way: every path that abandons a bill either refuses sent dishes
   (`working-order-held-write.ts:349-361`) or first credits its sale and sends VOID slips
   (`abandonPlacedOrder`, `working-order-counter.ts:269-304`). Here the dishes were served and paid
   for on the old box, so nothing is credited and no VOID slip is sent. No other status fits:
   `settled` would mean a sale made here. Consequences: a dish still being cooked leaves the kitchen
   screen, which lists only bills not abandoned (`kitchen-ticket-state.ts:31`), with no VOID slip;
   a receipt copied from the old box stays on the abandoned bill unpaid and uncorrected (piece 4
   lists it; `listOutstandingSales` would count it owed but has no caller in the apps). Find bill
   and table signals leave the bill out, as for any abandoned bill. **Recommended: accept** (rare;
   the owner's report rule). Refusing while a dish waits would trap venues that never mark dishes
   served.
2. **The frame's time ("stopped at 21:03") is dropped.** No record keeps the copy's last change time:
   the activation row holds only `activatedAt` (`handover-activation.ts:162`), and a restore writes
   no activation row. The sheet says "the copy this box started from" instead.
3. **The second step (Paid on the old box) is not drawn in the frames.** Its look, in words, is in
   Task 2b.2. A picture of both steps goes to the watcher before 2b lands.
4. **A printed bill's receipt** is taken as the old box's. After 2b the box refuses to print,
   leave unpaid or close as paid later a marked bill until it is answered, so a sale on a bill
   still marked was issued before the switch or restore. Whose node issued it cannot tell: a
   restored box keeps its own id (`restore.ts:787-794`). Paid on the old box records that sale's id,
   and the till fills the number field with its invoice number.
5. **Device permission:** the answer route checks `take-orders`, the action Print bill checks
   (`till-api.profile-actions.test.ts:447`); a till that serves a table holds it. No person
   permission (C3).

## Review Focus

- A marked printed bill whose receipt is in the copy, answered Not paid: Pay settles that receipt,
  and no second sale is written (test in Task 2a.2).
- A till that read the bill before another till answered it: its answer is refused
  `working_order.out_of_date` (the revision is checked before the mark), and the till refreshes as
  it does for any out-of-date bill; other tills drop the question because the party's revision is
  bumped (tests in 2a.2 and 2b.3).
- A card payment copied from the old box, still waiting for a manager (piece 1): both answers are
  refused while it waits, so Not paid cannot clear the mark the payment checker relies on
  (`bill-payments-loop.ts:79-85`) (test in 2a.2).
- Print bill on a marked bill: refused at the box and answered by the question, so no second
  invoice is printed (tests in 2b.1 and 2b.3).
- A bill holding money taken on this box, a payment under way, or unsent dishes: Paid on the old box
  is refused with the existing codes (`refuseBillHoldingMoney`, `refusePaymentInFlight`,
  `assertBillHasNoUnsent`), whose till wording already says what to do (test in 2a.2).
- After a restore, a bill this same box opened is marked too: the question applies whatever node
  opened it (test in 2a.2, a bill whose `node_id` is this box's).

---

## PR 2a — the box: the answer table, the database rule and the route

Branch `feat/b-a1660-2a-copied-bill-answer`. Lands alone: the route and flag have no caller yet.

**As built (2026-11-30), where it differs from the tasks below:**
- The table is in its own file, `packages/db/src/schema/copied-bill-answers.ts`. It has an `id`
  primary key and a `bill_revision` column, unique with `working_order_id`. The mark-clearing
  branch asks for a `normal` answer whose `bill_revision` equals the bill's current revision.
  Reason: a later restore or switch marks an answered bill again, and the single-key table refused
  its second answer (found by the pre-merge run-it review).
- `answerCopiedBill` takes `cfg: OriginConfig`. It uses `refuseBillPaymentInFlight`, because
  `refusePaymentInFlight` looks only at open bills.
- `fromCopy` is sent only on open or placed bills that carry the mark.
- Task 2a.3 step 5 was dropped.
- Until 2b lands, a bill printed on this box while marked keeps that receipt. A later
  "paid on the old box" answer then records the receipt as the old box's (decision 4).

### Task 2a.1: The `copied_bill_answers` table and the printed-bill rule

**Files:**
- Modify: `packages/db/src/schema/orders.ts` (new table beside `workingOrders`), its export list
- Modify: `packages/db/src/classification.ts` (classify `ledger`, `appendOnly()`)
- Modify: `packages/db/triggers/core.sql` (`working_orders_enforce_transition`, line ~834)
- Modify: `packages/migrations/migrations.manifest.json` and `CORE_MIGRATIONS` (CLAUDE.md §3: a new
  append-only table travels in both)
- Modify: `scripts/write-path-tables.json` (the table is written only by
  `apps/server/src/copied-bill-answer.ts`)
- Regenerate: `packages/db/drizzle/*`, `scripts/migration-baseline-epoch.json`
- Test: `packages/db/src/schema/copied-bill-answers.test.ts`

**Interfaces:**
- Produces: `copiedBillAnswers` table: `workingOrderId` (`id`, primary key, references
  `workingOrders.id`, same `onDelete` as `sales.workingOrderId`), `answer`
  (`enumType(["normal", "paid_on_old_box"])`), `oldInvoiceNumber` (`label`, nullable), `saleId`
  (`id`, nullable, references `sales.id`), `personId` (`id`, references `persons.id`), `answeredAt`
  (`tsString`, not null). CHECK: `answer = 'paid_on_old_box' OR (old_invoice_number IS NULL AND
  sale_id IS NULL)`.
- Produces: a new branch in `working_orders_enforce_transition`: `old.status = 'placed' AND
  new.status = 'placed' AND old.before_restore = 1 AND new.before_restore = 0 AND EXISTS (SELECT 1
  FROM copied_bill_answers WHERE working_order_id = old.id AND answer = 'normal')`, every other
  column unchanged, `revision` included (copy the column list of the 0→1 branch at core.sql ~1088).
  So clearing the mark and bumping the revision are two UPDATEs, the clear first: one UPDATE doing
  both is refused (the fresh read ran a reduced model of the rule under `node:sqlite`).

- [ ] **Step 1: Write the failing tests** (`useVenueDb`), asserting the refusal text with
  `triggerRaised`/`restrictRefused` from `packages/db/src/constraint-target.ts`:
  - `a printed bill's mark clears once a normal answer is stored` — insert a placed bill with
    `before_restore = 1`, insert an answer `normal`, update `before_restore = 0`: succeeds.
  - `a printed bill's mark does not clear without the answer` — same without the answer row:
    refused "working order cannot make that transition".
  - `a paid-on-old-box answer does not clear a printed bill's mark` — answer `paid_on_old_box`:
    the clear is refused.
  - `the clear changes nothing else` — clearing while also changing `label`: refused.
  - `an answer is never changed or deleted` — update and delete of a row: refused by the
    append-only triggers.
  - `a normal answer carries no invoice` — insert `normal` with `old_invoice_number = 'T1-1'`:
    refused by the CHECK.
- [ ] **Step 2: Run** `pnpm --filter @waitron/db exec vitest run src/schema/copied-bill-answers.test.ts`.
  Expected: FAIL (no table).
- [ ] **Step 3: Add the table, classification and trigger branch; run the rebuild.**
- [ ] **Step 4: Run the test (PASS), then from the root** `pnpm exec vitest run
  scripts/schema-constraints.test.ts scripts/append-only-triggers.test.ts
  scripts/behavioural-triggers.test.ts scripts/starting-migrations.test.ts
  scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
  scripts/append-only-migration-sets.test.ts scripts/write-path-tables.test.ts` and
  `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts inmutabilidad`.
  Expected: all pass, golden and immutability unedited.
- [ ] **Step 5: Commit** (`git commit -s`), naming the venue reset in the message's first line.

### Task 2a.2: `answerCopiedBill`

**Files:**
- Create: `apps/server/src/copied-bill-answer.ts`
- Modify: `apps/server/src/errors.ts` (the code below)
- Test: `apps/server/src/copied-bill-answer.test.ts`

**Interfaces:**
- Consumes: `copiedBillAnswers` (2a.1).
- Produces: `answerCopiedBill(tx: Transaction, cfg: TradingContext, billId: string, request:
  CopiedBillAnswer, personId: string): Promise<{ revision: number }>` where
  `type CopiedBillAnswer = { expectedRevision: number; expectedEdit: BillEditExpected | null } &
  ({ answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null })`.
- Produces error code `copied_bill.not_marked` (409): the bill has no mark, or is not open or
  placed.

Order of checks, all in one transaction: bill exists (`working_order.not_found`); `expectedRevision`
(`working_order.out_of_date`); status open or placed and marked, else `copied_bill.not_marked`;
`requireOrderBillEditor`; `refusePaymentInFlight` (both answers: a copied card payment waiting for a
manager keeps the bill marked). Then for `normal`: insert the answer; set `before_restore = 0`; then,
in a second UPDATE, bump the bill's revision; bump the party's revision for a party bill
(`bumpPartyRevision`). For `paid_on_old_box`: `refuseBillHoldingMoney`, `assertBillHasNoUnsent`;
insert the answer (number trimmed, empty → null, over 60 characters → the house `invalid` field
error), with `saleId` when the bill holds a sale; set `status = 'abandoned'`; then what
`abandonHeldOrder` does after its update (`working-order-held-write.ts:363-367`: `ensureFamilyBill`
and `bumpPartyRevision` for a party bill, `withdrawPendingDepartmentTransfers`).

- [ ] **Step 1: Write the failing tests** (`useVenueDb`, the party fixtures the `deferred-close`
  tests use; a marked bill made by `leaveOpenBillsForStaffTx`):
  - `normal clears the mark on an open bill and records who and when` — answer row
    `{ answer: "normal", personId, oldInvoiceNumber: null, saleId: null }`, `before_restore` 0,
    bill and party revisions +1.
  - `normal on a printed bill keeps its receipt, and Pay settles that receipt` — a placed bill
    holding a sale; after the answer, a whole cash payment through `bill-payments` leaves exactly
    one sale for the bill, and the bill settled.
  - `paid on the old box ends an open bill with no sale` — status `abandoned`, no `sales` row for
    the bill, answer row number `"T1-000415"` from `"  T1-000415 "`.
  - `paid on the old box keeps a printed bill's receipt` — placed bill holding a sale: answer
    `saleId` is that sale's id; the sale and its records are untouched.
  - `"Not known" stores no number` — `null` and `""` both store null.
  - `a bill this box opened is asked too` — a marked bill whose `node_id` is this box's: both
    answers work.
  - `a copied card payment waiting for a manager survives both answers` — a pending part payment
    with no reader row on a marked bill: both answers refused with `refusePaymentInFlight`'s code;
    run the payment checker's pass (`bill-payments-loop.ts`) after the refusal and assert the
    payment is still pending.
  - refusals, one case each, asserting the code and that nothing was written: unmarked bill and
    settled bill (`copied_bill.not_marked`), stale revision (`working_order.out_of_date`, also when
    another answer already cleared the mark), money held, unsent dish (their existing codes).
- [ ] **Step 2: Run** `pnpm --filter @waitron/server exec vitest run src/copied-bill-answer.test.ts`.
  Expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file plus `deferred-close*.test.ts`, `close-of-day*.test.ts` and
  `bill-payments-loop*.test.ts`, and from the root `scripts/errors-reachable.test.ts
  scripts/alert-codes.test.ts scripts/write-path-tables.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `-s`.

### Task 2a.3: The route and the `fromCopy` flag

**Files:**
- Create: `apps/server/src/copied-bill-answer-api.ts` (mounted from `till-api.ts` beside
  `mountDeferredCloseApi`; `deferred-close-api.ts` is the pattern for body parsing and zones)
- Modify: `apps/server/src/till-api-errors.ts` (`copied_bill.not_marked` 409)
- Modify: `apps/server/src/parties.ts` (`PartyBill`, line ~98, gains `fromCopy?: true` when
  `before_restore` is 1) and the Counter order reads (`CounterWaitingOrder`,
  `working-order-counter.ts:408`, and the read behind the till's `storedInvoiceOf`), the same flag
- Modify: `apps/till/src/api/floor-api.ts:160-186` and the till's Counter types (the field,
  documented)
- Test: `apps/server/src/copied-bill-answer-api.test.ts`; rows in
  `apps/server/src/till-api.profile-actions.test.ts` (refused without `take-orders`) and
  `till-api.profile-zones.test.ts`

**Interfaces:**
- Produces: `POST /api/working-orders/:id/copied-bill-answer`, body `CopiedBillAnswer` (2a.2),
  answer `{ revision }`. `requireSession`; `assertProfileAction(device, "take-orders")`; zones as
  `deferred-close-api.ts`; no person permission (C3).

- [ ] **Step 1: Failing tests:** a signed-in person with no permissions answers both ways; each
  malformed or stray body field is refused with the house `invalid` field error; the party read
  and the Counter read show `fromCopy: true` on a marked bill and no key on an unmarked one; the
  profile-actions and profile-zones rows.
- [ ] **Step 2: Run** the new file and both profile files. FAIL. **Step 3: Implement. Step 4: Run.**
  PASS, plus `parties*.test.ts` and `working-order-counter*.test.ts`.
- [ ] **Step 5:** `docs/backlog.md` (or its area file): A1660 says piece 2a landed. Commit `-s`.

---

## PR 2b — the till: the question, and the box's refusal until it is answered

Branch `feat/b-a1660-2b-ask-on-each-bill`, after 2a lands.

**As built (2026-12-01), where it differs from the tasks below:**

- Besides the actions Task 2b.1 names, the box refuses `copied_bill.unanswered` on a Counter
  cancel (in `lockPlacedOrder`, which Reopen bill shares), on every unpaid invoice
  (`issueUnpaidInvoice`), and on Merge, Move dishes and Split table when either bill is an
  unanswered copy. Correct invoice and Give money back stay open on a copied bill: they credit a
  sale as a refund does.
- A fully paid marked bill's invoice is held: an edit that leaves it fully paid, or an advance
  correction's close, issues nothing (`readyToIssue`). A card payment already under way still
  issues it, and a declined Pay for items card does not. Not paid issues the held invoice, dated at the
  answer; the till then shows the bill's receipt instead of Pay.
- `answerCopiedBill` takes `deps` and `cfg: DeviceRequestConfig`. The sheet's `askIfPaid` takes a
  `signal` and returns `{ answer, number }`; the question flow
  (`apps/till/src/state/copied-bill-question.ts`) words the answer route's refusals. The sheet's shell is shared with the discounts sheet as `BottomSheet`
  (`apps/till/src/widgets/bottom-sheet.ts`). `OLD_INVOICE_NUMBER_MAX` is in `@waitron/shared`.
- The till also asks before Counter collect and a presented bill's Pay, and on Merge, Move dishes,
  Split table and cancel refusals.
- `till-app.ts`'s cap was lowered to 25,000 after code moved out of it.

### Task 2b.1: The box refuses money and invoices on a marked bill until it is answered

**Files:**
- Modify: `apps/server/src/bill-payments.ts` (`requirePayableBill`, line ~145: a marked bill throws
  `copied_bill.unanswered`; this covers whole, part and Counter payments and the preview through
  `checkBillPayable`), `apps/server/src/pay-for-items.ts` (a marked source bill throws, before
  anything moves, in the payment and in its preview at ~713, which today checks only the new
  bill), `apps/server/src/meal-end.ts` (Print bill, ~141), `apps/server/src/unpaid-departure.ts`
  (Left unpaid, ~112), `apps/server/src/deferred-close.ts` (a marked bill throws
  `copied_bill.unanswered` whatever node opened it, in place of the `copied_from_old_box` check at
  :139, which only caught another node's bills; retire that reason from `errors.ts` and
  `apps/till/src/i18n/codes.ts:1123` if nothing else throws it), `apps/server/src/split-after-print.ts`
  (Reopen bill, ~108); `apps/server/src/errors.ts`, `till-api-errors.ts` (409)
- Test: `apps/server/src/copied-bill-mark.refusals.test.ts`

Refunds (`requireRefundableBill`) and retries of an already-answered payment
(`bill-payments.ts:553-558`) are untouched.

- [ ] **Step 1: Failing tests:** each of a whole payment, a part payment, the payment preview, Pay
  for items and its preview, Print bill, Left unpaid, Close as paid later (on a bill this box
  opened) and Reopen bill, on a marked bill, is refused `copied_bill.unanswered` with nothing
  written (no sale, no payment, no record); after a `normal` answer each succeeds as before; a
  refund on a marked bill is accepted.
- [ ] **Step 2: Run, FAIL. Step 3: Implement. Step 4: Run** the file plus `bill-payments*`,
  `pay-for-items*`, `meal-end*`, `unpaid-departure*`, `deferred-close*`, `split-after-print*` tests
  and the root `scripts/errors-reachable.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `-s`.

### Task 2b.2: The question sheet

**Files:**
- Create: `apps/till/src/widgets/copied-bill-dialog.ts`, with
  `copied-bill-dialog.test.ts` and `copied-bill-dialog.a11y.test.ts`
- Modify: `apps/till/src/i18n/strings.ts` (EN and ES)

**Interfaces:**
- Produces: `askIfPaid(host: HTMLElement, bill: { label: string; invoiceNumber?: string }):
  Promise<{ answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null } |
  null>` (null: Back to the bill), built like `discountsCheck` in
  `apps/till/src/widgets/discounts-check-dialog.ts`.

Look (frame 2, then a second step in the same sheet): a bottom sheet. **Step one:** title "Has this
table paid?"; body "This bill came from the copy this box started from. It may have been paid on the
old box after that. Ask the guests."; a full-width primary button "Not paid: treat as a normal
bill"; a full-width outlined button "Paid on the old box"; a text button "Back to the bill".
**Step two** (after Paid on the old box): title "Paid on the old box"; body "The guests' receipt
shows the old box's invoice number."; one text field from the field primitive, name
`oldInvoiceNumber`, label "Invoice number", filled with the bill's invoice number when it has one;
primary "Close as paid on the old box" (sends the typed number, quiet until a number is typed);
outlined "Not known" (sends null); text button "Back". ES: "¿Ha pagado esta mesa?", "No ha pagado:
tratar como una cuenta normal", "Pagada en el servidor anterior", "Volver a la cuenta",
"Cerrar como pagada en el servidor anterior", "No se sabe", "Número de factura", body texts
translated in the same register as the sheet's neighbours in `strings.ts`.

- [ ] **Step 1: Failing tests:** each button resolves the value above; the field trims; the primary
  stays quiet until text is typed; Back from step two returns to step one; Escape resolves null;
  EN/ES strings render; a11y in both themes for both steps; the token-painting test the primitive
  rule asks for if the sheet adds a new `wt-*` element.
- [ ] **Step 2: Run** `pnpm --filter @waitron/till exec vitest run src/widgets/copied-bill-dialog`.
  FAIL. **Step 3: Implement. Step 4: Run.** PASS.
- [ ] **Step 5: Commit** `-s`.

### Task 2b.3: Ask before Pay, and on every refusal for an unanswered bill

**Files:**
- Create: `apps/till/src/state/copied-bill-question.ts` (the flow: ask, send the answer, refresh the
  bill, then carry on or stop)
- Modify: `apps/till/src/till-app.ts`: one call at the top of `#openBillPaying` (line ~21911; not
  when `refunding`; not when the bill already has a payment shown as under way, which the box
  refuses to answer), and one in the till's shared refusal handling so a `copied_bill.unanswered`
  refusal from any action (Pay for items, Print bill, Left unpaid, Close as paid later, Reopen bill)
  opens the same sheet. First move a self-contained piece of `till-app.ts` out (well over the lines
  this task adds) so the file stays under its cap without raising it.
- Modify: `apps/till/src/api/*` (the `answerCopiedBill` client call), `apps/till/src/i18n/codes.ts`
  (`copied_bill.unanswered`, `copied_bill.not_marked`)
- Test: `apps/till/src/till-app-copied-bill.test.ts`

After Not paid, Pay carries on into the payment; any other action is not repeated by itself: the
bill refreshes and staff press it again. After Paid on the old box the bill leaves the screen as a
discarded bill does. A `working_order.out_of_date` answer refreshes the bill and closes the sheet,
as the till does for any out-of-date bill.

- [ ] **Step 1: Failing tests:** on a bill read with `fromCopy: true`, Pay opens the sheet and sends
  nothing to the payment route; Not paid sends `{ answer: "normal" }` with the bill's revision and
  then opens the payment; Paid on the old box with "T1-000415" sends it and the bill leaves the
  screen; Back sends nothing; an unmarked bill opens the payment with no sheet; a refund on a marked
  bill opens no sheet; a `copied_bill.unanswered` refusal of Print bill opens the sheet and, after
  Not paid, nothing is printed until staff press Print bill again; an `out_of_date` answer refreshes
  and closes the sheet; another refusal of the answer shows its code's wording in the sheet.
- [ ] **Step 2: Run, FAIL. Step 3: Implement. Step 4: Run** the file plus
  `till-app-bill-payments.test.ts`, `till-app-pay-for-items.test.ts`,
  `till-app-deferred-close.test.ts`, `till-app-current-bill-pay.test.ts`,
  `till-app-meal-end.test.ts`, and from the root `scripts/product-file-size.test.ts`. PASS.
- [ ] **Step 5: Commit** `-s`.

### Task 2b.4: Guides, backlog and the picture

**Files:** `apps/server/src/guide/en/table-service.md` and `es/table-service.md` (a short section
with a shared `{#id}`: what the question means and what each answer does; that a part payment the
old box took is recorded by hand, cash as cash and a card as a hand-keyed card); the Servers guide's
emergency switch section (one sentence pointing to it); `docs/backlog.md` (A1660: piece 2 done).

- [ ] **Step 1:** Write both guides; run `apps/server/src/guide-content.test.ts` and
  `scripts/guide-links.test.ts`. PASS.
- [ ] **Step 2:** Pictures of both steps, EN and ES, both themes, phone width, beside frame 2; the
  watcher passes them to the owner before 2b lands.
- [ ] **Step 3: Commit** `-s`.

## Should this exist?

The owner chose it (C1, 14:07, over the one sentence at the switch). The simplest alternative is
the box's refusal alone (2b.1) with the existing refusal wording, but then staff have no way out
of the refusal, which is the owner's ask. Size: about 600 hand-written lines in 2a (over half
tests) plus the regenerated starting migration (thousands of generated lines), about 800 in 2b
(over half tests) plus the lines moved out of `till-app.ts` (moved, not new). That is above the
design's 800–1,000: the fresh read found five more actions that can invoice a marked bill
(Print bill, Left unpaid, Close as paid later after a restore, Reopen bill, Pay for items' preview),
and 2b.1 covers them.
Approval: the owner's answers relayed in `~/waitron-campaign-b/questions.md` 14:03–14:21; pieces 2–4
cleared to plan by the watcher at 14:57 and 14:59.
