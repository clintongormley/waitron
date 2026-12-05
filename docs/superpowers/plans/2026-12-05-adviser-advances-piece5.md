# ADVISER-ADVANCES piece 5: a booking payment kept or given back, its corrective filed by Waitron — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

**Status:** for the watcher (lane L, 2026-12-05). Fiscal, a migration and a contract between packages:
the owner lands it, with the full review. Nothing is built. **Built only after piece 4 lands**
([its plan](2026-12-05-adviser-advances-piece4.md), not yet cleared): every task uses piece 4's
`booking_advances`, `BookingAdvanceServices`, origin `dashboard`, `advance.not_waiting` and Take off.
Supersedes "Piece 5 (PR 5)" of [the advances plan](2026-11-19-adviser-advances.md).

**Goal:** when a booking paid for before the day is marked a no-show or cancelled, Waitron files the
corrective that takes its payment to zero by itself; a manager can give a waiting payment back, whole
or in part; the accountant workbook shows what was kept and the VAT the customer could ask back.

**Architecture:** one server verb files a corrective of a booking payment no bill has taken off,
moving no money (the money goes back, if at all, outside Waitron), and writes a row in a new core
table `advance_outcomes` saying whether the money was kept or given back. The bookings module calls
it through piece 4's seat in the same transaction as the status change, so a refusal leaves the
booking as it was. The till calls the same verb for **Give back the difference** at Take off.

**Spec:** the owner's D4, D7, D8 and D10 (`~/waitron-campaign-l/archive/questions-to-2026-11-21.md:311`,
`:317-318`, `:329`, `:331`, READ); the item's words, "Waitron issues the corrective for a no-show's
kept deposit by itself, at every venue" (`docs/compliance/2026-11-19-adviser-meeting.md:73`, READ,
confirmed by the adviser at `:46-47`); piece 4's §6 Q1 and Q9.

**Code read at:** main `21f2b2be2b`. **READ** = I opened that line; **RUN** = I ran a command (`rg`,
`wc`, `git log`) and read its output. No test was run for this plan.

---

## 1. What a person can do once it lands

- In **Bookings**, a manager marks a booking **No-show**. When it holds a booking payment still
  waiting, a confirmation names it ("The payment of 40,00 € (S/4) is kept, and S/4 is corrected to
  zero.") with **Mark no-show** and **Stop**. Waitron files the corrective at once: nothing is
  refunded, nothing prints.
- **Cancel** on such a booking asks **Keep the payment**, **Give it back** or **Stop** (D7). Keeping
  files the same corrective as a no-show; giving back files it too, recorded as given back, and the
  money goes back outside Waitron (by transfer).
- Each waiting payment on any booking has **Give back**, with an amount (what is left, by default):
  a part or all of it, for a party that cancelled early, a smaller party, or a bill paid in full
  without taking the payment off (piece 4's Q9).
- A company's corrective is a full invoice's (R1) and is emailed where its payment's invoice went
  (D10); a ticket's (R5) is emailed the same way when its ticket was, and otherwise not sent.
- On a booking whose payment was kept, **Give back the VAT (3,64 €)** records that the customer had
  the VAT back on request (D8); no invoice is filed for it.
- At the till, when a booking payment is more than the meal, **Take off**'s refusal offers **Give
  back the difference** beside piece 4's **Keep the difference** (D4, moved here by piece 4).
- **Download for accountant (XLSX)** on Sales & takings shows, on each kept payment's corrective,
  **Kept as compensation** and **VAT the customer could ask back** (D8; the latter reads 0.00 once
  given back).

## 2. What changes

**AEAT.** No builder changes. Every corrective goes through `recordCorrection`
(`packages/core/src/record-correction.ts:195`, READ), which settles nothing (`:150-154`). Taking a
payment to zero is a whole credit of what stands, as `creditWholeInvoice` files it
(`apps/server/src/cancel-credit.ts:87-156`, READ): by differences, R5 for a ticket, R1 for a full
invoice with reason `article_80` (`packages/fiscal-verifactu/src/correction-record-type.ts:14-27`,
READ; R1 is the adviser sheet's choice for a sale undone, `2026-11-19-adviser-meeting.md:355`, READ). A
part given back is `previewCorrectionAmounts` then `recordCorrection` with its split, as
`fileCorrectionIn` does (`invoice-corrections.ts:513-545`, READ); since #5261 (RUN `git log`) a part
given back on a ticket files a restatement ("S"), and a whole credit never does
(`record-correction.ts:156-162`, READ). A1885's probe reports a «Pago a cuenta» ticket restated
and a full-invoice deposit corrected R1 this way (A1885 plan §3.4; its run, not re-run here).
The corrective's origin is `dashboard` (piece 4), not in the fingerprint
(`packages/fiscal-verifactu/src/write-path.e2e.test.ts:502`, RUN `rg`).

**Migration: yes; test venues are reset.** PR's first line: "Resets test venues: what happened to a
booking's payment (core's starting migration rebuilt)." Rebuild with `pnpm --filter @waitron/server
migration-baseline rebuild --set core` (`packages/db/package.json:31`, READ), never by hand.

| Table (core) | Columns | Rules |
| --- | --- | --- |
| `advance_outcomes` (new), `appendOnly()`, `ledger` | `id`, `advance_sale_id` FK `sales`, `corrective_sale_id` FK `sales` nullable, `outcome` `kept` \| `given_back` \| `vat_given_back`, `amount` cents, `recorded_by` FK `persons`, `created_at` | `corrective_sale_id` null exactly for `vat_given_back`; `amount` > 0; unique `corrective_sale_id`; one `vat_given_back` per advance (partial unique index) |

Core, not the bookings module: the accountant workbook (`apps/server/src/accountant-export.ts`) and
the till's Take off write or read it. **Per file** (`packages/module/src/module.ts` is at 1,749 of its
recorded 1,750, RUN `wc -l`, `scripts/product-file-size-limits.json:48`; piece 4 opens
`packages/module/src/booking-seats.ts` for these seats):

| File | Change |
| --- | --- |
| `packages/db/src/schema/advance-outcomes.ts` (new), schema index, classification, `scripts/write-path-tables.json` | the table |
| `apps/server/src/cancel-credit.ts` | `fileStandingCredit`: `creditWholeInvoice` less its `settleSale` (`:145`), which refuses `sale.already_settled` on an advance already settled (`packages/core/src/settle-sale.ts:77`, READ) |
| `apps/server/src/booking-advance-outcome.ts` (new) | `correctBookingAdvances`, `recordVatGivenBack` |
| `packages/module/src/booking-seats.ts` | both verbs on `BookingAdvanceServices`; `describeAdvances` gains `outcomes` |
| `packages/bookings/src/bookings.ts`, `routes.ts`, `dashboard/*` | no-show, cancel, give back, VAT given back |
| `apps/server/src/booking-advance.ts` (piece 4), `apps/till/src/widgets/booking-payments-pay.ts` (piece 4) | Give back the difference |
| `apps/server/src/accountant-export.ts`, `i18n/accountant-export.ts` | two columns |

## 3. Choices

- **Only payments still waiting are corrected here.** A payment with a `bill_advances` row is
  refused `advance.not_waiting` (piece 4's code), whether or not its bill's invoice exists: once on a
  bill it is the bill's (`refuseTakenOffAdvance`, `apps/server/src/advance-taken-off.ts:207-210`,
  READ, refuses its correction after the invoice; this refuses it before too). So the old plan's
  "a seated booking's advance is on the bill" no longer holds: piece 4 cut attaching at seating.
- **All or nothing.** The status change and every corrective are one transaction (`gated`,
  `packages/bookings/src/routes.ts:118-128`, READ), status first, so two managers marking the same
  booking get one corrective and one `booking.invalid_transition` (`bookings.ts:196-215`, READ). A
  refusal on any payment writes nothing and the booking keeps its status.
- **No-show keeps without asking** (D8: "we should issue a corrective to reduce the whole deposit
  to zero"); a venue that wants to give it back uses **Give back** first (Q1). A no-show or cancel
  with no waiting payment is as today: no sale permission, no clock check.
- **Permissions.** The routes stay under `booking.manage`; the corrective checks `sale.rectify` on
  the same management session (`record-correction.ts:274-278`, READ). Managers hold both by default
  (`packages/bookings/src/permissions.ts:4`, `packages/identity/src/permissions.ts:14`, READ).
- **The box waiting for its time.** Each verb calls `requireEconomicWrite`
  (`apps/server/src/trading-admission.ts:26`, READ) and the seat's `refuseUntilRecordable`, which
  refuses `clock.unconfirmed` while the start's check holds (`apps/server/src/start-clock-gate.ts:41`,
  READ), as a dashboard route already does (`payments-refunds-routes.ts:115`, READ). The dashboard
  already has words for it (`apps/dashboard/src/i18n/codes.ts:2707`, READ).
- **Delivery.** A full invoice's corrective goes through `readShownCorrectiveDelivery` and
  `sendFiledCorrective` as `creditWholeInvoice` sends it (`cancel-credit.ts:107`, `:147`, READ),
  so by email when its invoice went by email (`corrective-delivery.ts:209-210`, READ); with no way,
  it is recorded undelivered (`corrective-delivery.ts:478-484`, READ) and, as read and not run, the
  Orders screen's Email sends it (`orders-api.ts:311`).
  A ticket's corrective is emailed by `reserveInvoiceDelivery` only when its ticket was; the
  dashboard has no printer.
- **VAT given back has no method.** Waitron records only that and how much; cash taken from a drawer
  is a Cash out there, as any cash removed is (`apps/server/src/drawer-api.ts:93`, READ). The
  adviser's question on keeping the €3.64 stays open (the old plan's adviser Q9, `2026-11-19-adviser-advances.md:549-552`, READ).
- **A1885 is independent.** A1885 covers money given back beyond a table's ticket that took a
  payment off; piece 5 never touches a payment a bill took off. A booking payment taken off and then
  disputed stays out of both (Q4). A1883 changes printing only; piece 5 prints nothing.

---

## Global Constraints

- `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts` and
  `inmutabilidad.test.ts` pass **unedited** in every task; a failure there stops the task for the owner.
- Starting migrations are rebuilt, never hand-edited; on a rebase conflict take main's and rebuild.
- Refusals say what failed and stop, never what to do; an unknown cause reads "Request unsuccessful,
  please try again." The screen keeps the choices left as controls.
- Money is cents in columns, `Decimal` above. No task moves money: no tender refund, card refund or
  drawer entry is written by any verb here.
- New error codes get words in every app that can show them, with `scripts/alert-codes.test.ts` and
  `scripts/errors-reachable.test.ts`.
- Focused runs only: `pnpm --filter <pkg> exec vitest run <file>`; read the `Tests` count. Each task
  ends with `pnpm format:check` on changed files and the package typecheck. An implementer past
  ~150 tool calls commits and hands over.

## Worked examples (every test uses these)

- **K1 no-show, ticket.** Ana López, 2 guests, 14/12/2026; payment ticket S/4 €40.00 (36.36 + 3.64).
  No-show: SR/7, R5 by differences, −40.00 (−36.36, −3.64) naming S/4; outcome `kept` 40.00.
  Workbook SR/7: kept 40.00, VAT 3.64; after Give back the VAT, 0.00.
- **K2 part first.** K1 after **Give back** 10.00: S/4 restated at 30.00 (change −9.09, −0.91);
  outcome `given_back` 10.00. Then no-show: −30.00 (−27.27, −2.73); `kept` 30.00; VAT 2.73.
- **K3 full invoice, cancelled and kept.** Acme SL's F/3 €1,000.00 (909.09 + 90.91), emailed to
  pagos@acme.example. Cancel, Keep: R1 by differences −1,000.00 (−909.09, −90.91) naming Acme SL,
  emailed there; `kept` 1,000.00; VAT 90.91.
- **K4 two payments.** K1's booking also holds S/5 €60.00 (54.55 + 5.45): no-show files two
  correctives and two `kept` rows.
- **K5 the difference.** Piece 4's E4: meal 800.00, F/3 1,000.00. **Give back the difference**: R1
  by differences −200.00 (−181.82, −18.18), `given_back` 200.00; Take off applies 800.00; the rest's
  invoice is 0.00. As a ticket: the ticket restated at 800.00 (727.27 + 72.73).
- **K6 paid without taking off** (piece 4 Q9). E2's bill paid 1,400.00 by card; booking completed;
  **Give back** 1,000.00 on F/3: R1 −1,000.00; `given_back` 1,000.00; Pay no longer lists it.

## Review Focus

1. **All or nothing** (K4 with the second refused): no corrective, no outcome, status unchanged.
2. **No money moves**: the day's cash count and the deposit's tender read the same before and after.
3. **A payment on a bill is never corrected here**, before or after the bill's invoice.
4. **After a part given back**, Take off and the rest's record use what is left: `left` is the
   advance plus its correctives (`apps/server/src/bill-advances.ts:261`, `:403`, READ) (K2, K5).
5. **While the box waits for its time**, every verb writes nothing.

---

## Tasks

Guard suites as piece 4's: **schema** = `pnpm exec vitest run scripts/schema-constraints.test.ts
scripts/append-only-triggers.test.ts scripts/append-only-migration-sets.test.ts
scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
scripts/starting-migrations.test.ts scripts/write-path-tables.test.ts`; **fiscal** = `pnpm --filter
@waitron/fiscal-verifactu exec vitest run src/inmutabilidad.test.ts src/write-path.e2e.test.ts`;
**seams** = `pnpm exec vitest run scripts/module-seams.test.ts scripts/module-graph-honesty.test.ts
scripts/workspace-cycles.test.ts`; **codes** = `pnpm exec vitest run scripts/alert-codes.test.ts
scripts/errors-reachable.test.ts`. From the worktree root.

### Task 1: the outcome table

**Files:** `packages/db/src/schema/advance-outcomes.ts` (new, +test), schema index, classification,
`scripts/write-path-tables.json`, core's starting migration (rebuilt).

- [ ] **Failing tests:** "a kept row names its corrective"; "a vat_given_back row with a corrective,
  and a kept row without one, are refused"; "a second outcome for one corrective, a second
  vat_given_back for one advance and an amount of 0 are refused"; "an update and a delete are refused".
- [ ] Run (fail), implement, rebuild `--set core`, run the new tests, **schema**, **fiscal**; commit.

### Task 2: correct a waiting booking payment (server)

**Produces:** `correctBookingAdvances(tx, deps, cfg, { saleIds, outcome: "kept" | "given_back",
amount?: Decimal, authz, personId }): Promise<{ saleId; correctiveSaleId }[]>` (`amount` only with
one sale; absent = what is left) and `fileStandingCredit` in `cancel-credit.ts`.

- Order: `requireEconomicWrite`; `refuseUntilRecordable`; per sale, `advance.not_waiting` when it
  has a `bill_advances` row; `refuseTakenOffAdvance`; `refuseWhileCorrectionOpen`
  (`invoice-correction-legs.ts:293`, READ); `kept` skips a payment with nothing left; a `given_back`
  amount above what is left is refused `sale.correction_exceeds_total` by `recordCorrection`
  (`record-correction.ts:302-306`, READ). Whole: `fileStandingCredit` with `reason: "article_80"`.
  Part: as `fileCorrectionIn`. Then delivery (§3) and one `advance_outcomes` row per corrective.
- [ ] **Failing tests** (`apps/server/src/booking-advance-outcome.test.ts`): K1 (figures, R5 by
  differences, no refund or drawer row, no print job); K2 (restatement, then by differences); K3
  (R1, `article_80`, email reserved to pagos@acme.example; with no email, recorded undelivered); K4;
  "K4 with S/5's correction open writes nothing for S/4"; K6; "a booking ticket made a full invoice is
  corrected on the full invoice, R1"; "on a bill, before and after its invoice: `advance.not_waiting`";
  "above what is left: refused, nothing written"; "while the box waits for its time: `clock.unconfirmed`,
  nothing written"; "without sale.rectify: `authorization.not_permitted`, nothing written"; "after K2,
  piece 4's waiting list shows 30.00 left; after K6, none".
- [ ] Run (fail), implement, run with `cancel-credit.test.ts` and `split-after-print*.test.ts`
  (unedited), `scripts/corrective-sums.test.ts`, **codes**, **fiscal**; commit.

### Task 3: VAT given back, and the bookings routes

- `recordVatGivenBack(tx, deps, { saleIds, authz, personId })`: one `vat_given_back` row per kept
  payment, amount its corrective's VAT; `sale.rectify` through `authorizeManager`
  (`packages/identity/src/manager-login.ts:193`, RUN); refused `advance.nothing_kept` ("This
  booking's payment was not kept.") and `advance.vat_already_given_back` ("This VAT was already
  given back.").
- Bookings (`bookings.ts` at 266 lines, RUN `wc`): `markNoShow` then, when payments wait,
  `core.correctBookingAdvances(kept)`; `cancel` takes `{ deposit: "keep" | "give_back" }`, required
  when a payment waits (`management.request_invalid`, field `deposit`); `POST
  /management-api/bookings/:id/payments/:saleId/give-back` `{ amount }` (a sale not this booking's:
  `advance.not_waiting`); `POST /management-api/bookings/:id/vat-given-back`. `STATUS`
  (`routes.ts:36-54`, READ) gains the new codes at 409.
- [ ] **Failing tests** (`packages/bookings/src/bookings.test.ts`, `routes.test.ts` with
  `testing/fake-core.ts`; `apps/server/src/booking-advance-outcome.test.ts`): "no-show with a waiting
  payment calls the seat with kept after the status change"; "the seat's refusal leaves it booked";
  "no-show with none never calls the seat"; "cancel with a payment and no choice is refused"; "give
  back names this booking's sale only"; K1's VAT row 3.64; "a second one refused"; "a booking given
  back, not kept, refused".
- [ ] Run (fail), implement, run with **seams**, **codes**, **fiscal**; commit.

### Task 4: the Bookings screen

**Files:** `packages/bookings/src/dashboard/bookings-screen.ts` (528 lines, RUN `wc`), a new
`booking-payment-actions.ts` beside it, `client.ts`, `strings.ts`; tests beside each.

- No-show and Cancel (`bookings-screen.ts:384-412`, READ, no confirmation today) open `wt-dialog`
  only when a payment waits (§1's words). **Give back** opens `wt-modal`: **Amount** (required, what
  is left by default), "Waitron files a corrective for this amount. The money goes back outside
  Waitron.", **Give back** / **Stop**. Each payment shows "Kept 40,00 € · SR/7" or "Given back".
  `FormFeedback` for refusals; words for `advance.not_waiting`, `sale.correction_exceeds_total`,
  `invoice_correction.already_open`, `sale.correction_not_admitted` and Task 3's codes in
  `BOOKINGS_CODE_MESSAGES` (`strings.ts:93`, READ), each saying what failed only.
- [ ] **Failing tests:** "no-show with no payment asks nothing"; "cancel offers Keep, Give it back
  and Stop"; "an amount `10,00` in Spanish is sent as 10.00"; "a refusal shows one bottom message and
  the booking keeps its controls"; "a kept booking offers Give back the VAT"; the a11y test.
- [ ] Run (fail), implement, run with `scripts/native-form-fields.test.ts`,
  `scripts/shared-ui-users.test.ts`, the bookings dashboard tests; commit.

### Task 5: Give back the difference at the till

- Piece 4's `takeOffBookingAdvance` `keepDifference: boolean` becomes `difference?: "keep" |
  "give_back"`. `give_back`: `sale.rectify` asked in place as Keep is; `advance.party_bill_open` as
  Keep; then `correctBookingAdvances(given_back, amount = left − (meal − received))`, then an
  ordinary Take off. The refusal shows **Keep the difference**, **Give back the difference** and
  **Stop**; confirmation "Give back 200,00 € of F/3 to Acme SL? Waitron files a corrective for it; the
  money goes back outside Waitron."
- [ ] **Failing tests** (piece 4's `booking-advance-take-off.test.ts`, the till widget's): K5 as F1
  and as a ticket; "without sale.rectify nothing is written"; "after it, Pay lists nothing". No new
  till route (Take off's is piece 4's), so no new profile-actions or profile-zones rows.
- [ ] Run (fail), implement, run with **codes**, **fiscal**, the till's `codes.test.ts`; commit.

### Task 6: the accountant workbook

- `AccountantInvoice` (`accountant-export.ts:62-92`, READ) gains `kept?: { amount; vatOpen }`, filled
  from `advance_outcomes` by `readAccountantInvoices` (`:515`) on a `kept` corrective; two columns
  after **Payment on account** (`i18n/accountant-export.ts:74`, `:193`, READ), on the corrective's
  first line only; empty trailing cells are left off as today (`accountant-export.ts:379-381`, READ).
- [ ] **Failing tests:** K1 40.00 / 3.64, then 0.00; K2's row 30.00 / 2.73; K6's corrective empty;
  the Spanish words. `accountant-export.test.ts` and `report-api.accountant-export.test.ts` unedited.
- [ ] Run (fail), implement, run; commit.

### Task 7: docs

- [ ] Guide, English and Spanish: under Bookings in `apps/server/src/guide/*/modules.md` (`:39`,
  RUN) and piece 4's recording paragraph: no-show, cancel, Give back, the VAT; beside piece 4's
  `#booking-payment` in `table-service.md`: Give back the difference; the workbook's two columns.
  Backlog A447 (`docs/backlog/fiscal.md:49`, RUN): delete what piece 5 builds.
- [ ] `/finish-branch`.

## 5. Should this exist?

1. **Need.** The ask: "Waitron issues the corrective for a no-show's kept deposit by itself, at every
   venue" (the adviser sheet, quoted above). Once landed, a manager's No-show or Cancel files it with
   nothing else to do, at every venue (no setting). Still unavailable: giving back a booking payment
   a bill already took off (Q4). The simplest thing that meets the ask is Tasks 1–3 and 4's two
   dialogs: whole credits at No-show or Cancel. The extras, each owner-asked: **Give back** (D7's
   "Give it back", and piece 4's Q9 hole), the till's difference (D4), the workbook (D8), the VAT
   record (D8, rarely used by the owner's own account: "quite possibly we won't even know who the
   customer is"). One extra table every later reader of corrections may have to consider.
2. **True size.** §6. Generated: core's starting migration, about 30 lines (one table, its triggers).
3. **Who approved.** D4, D7, D8 and D10 are the owner's, read at the archive lines above. This plan's
   design is unreviewed; piece 4's, on which it rests, is not yet cleared by the watcher.
4. **Scratch files:** none were made.
5. **Shared pieces:** `wt-dialog`, `wt-modal` and `FormFeedback` (`docs/developers/shared-pieces.md:64-65`,
   READ); nothing hand-made; no new shared piece.

## 6. Size

Product / tests: Task 1 40 / 110; Task 2 220 / 420; Task 3 120 / 280; Task 4 220 / 280; Task 5 90 /
220; Task 6 60 / 160; Task 7 ~80 lines of guide. About **750 product and 1,470 test lines**, plus ~30
generated. One pull request; each task well under 100 tool calls.

## 7. Questions for the watcher

1. **No-show.** (a) keeps without asking (D8), Give back first if the venue wants; (b) asks Keep or
   Give it back as Cancel does. **Recommended: (a).**
2. **The difference at the till.** (a) Task 5; (b) the dashboard's Give back only, then Take off,
   saving ~90 product lines but leaving the till's refusal without that choice. If piece 4's Q1 is
   answered (b), Task 5 moves to piece 4. **Recommended: (a).**
3. **VAT given back.** (a) record it (in Tasks 3–4, ~70 product lines), so the workbook stops
   showing VAT already handed back; (b) leave it out. **Recommended: (a).**
4. **A booking payment taken off a bill, then disputed.** (a) out of piece 5 (`advance.not_waiting`);
   Correct invoice cannot give back a transfer either (`tender-refund-balance.ts:199`, READ); (b) let
   Give back pass once A1885's lifted check passes. **Recommended: (a)**, rare; the watcher may file it.
5. **A booking left "booked" after its day.** (a) nothing automatic: a manager marks it; (b) the
   close of day marks it a no-show and keeps the payment. **Recommended: (a)**: only a person knows
   whether the party moved the date.

## 8. In the old plan, no longer true

- "Adds: nothing to the database (piece 4 added `advance_outcomes`)": piece 4 moved it here.
- `record-daily-close.ts:118`: no such file in the tree, and `git log` on that path prints nothing.
- "A seated booking's advance is on the bill": piece 4 cut attaching at seating.
- "the booking lists the corrective with **Print** and **Email**": piece 4 cut both (its Q6).
- `write-path.e2e.test.ts:510`: the huella case is at `:502`. Outcomes `kept_no_show` /
  `kept_on_cancellation` / `agreed_price` and a `method` column are dropped (§3).
