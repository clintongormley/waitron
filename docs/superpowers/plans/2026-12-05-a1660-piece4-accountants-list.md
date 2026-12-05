# A1660 piece 4 — The accountant's list: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Status: **PLAN FOR APPROVAL** (lane B, 2026-12-05), revised after a fresh read
(`~/waitron-campaign-b/a1660-p4-plan-read.md`). Reads only: no table, no column, no venue reset.
The lane lands it (design, piece 4 row: "lane (reads only)").

Every `file:line` below was read in the 3b worktree
(`~/workspace/worktrees/waitron-feat-b-a1660-3b-close-sold-bills`, head `58e441ad3f`, which holds
3b on a recent `main`). 3b is #5211, not on `main` yet. **Piece 4's branch starts from `main` once
#5211 has landed; if it has not when building starts, it is stacked on
`feat/b-a1660-3b-close-sold-bills` and rebased after.** Nothing was run for this plan: every claim
about behaviour is read from code, not tested.

## Size and open questions

**Size: about 1,600 hand-written lines, about 650 of them product code and 950 tests. Nothing
generated.** The design's "~500 lines" roughly matches the product code; the tests are the rest.
Where it goes: the read and its cases (about 210 + 520), the two routes and the spreadsheet (about
190 + 170), the dashboard section, its strings and its tests (about 220 + 260), guide and docs
(about 50).

**Recommended cut: two pull requests**, each leaving `main` working: **4a** the box's read, its two
routes and the spreadsheet (Tasks 1–2, about 1,050 lines, no caller yet); **4b** the dashboard
section, the guide and the docs (Tasks 3–4, about 550). One pull request also works if the watcher
prefers; the tasks do not change.

Open for the owner (the watcher may settle them for the owner):

1. **The download is a spreadsheet (.xlsx), not a CSV** (Decision 7). Frame 3 says "Download
   (CSV)" and the design row says "a CSV download". Waitron has no CSV download anywhere (`rg -n
   "text/csv" apps packages` finds none); every file made for the accountant is an .xlsx built by
   `renderWorkbook` (`apps/server/src/xlsx-workbook.ts:81`): the accountant export
   (`apps/server/src/report-api.ts:488-511`) and the corrections workbook (`:337-365`). A
   spreadsheet also carries amounts as numbers, so Spanish Excel does not misread "48.50" or split
   rows on commas, which a CSV can. Recommended: .xlsx. If the owner wants CSV, it is a small
   writer of our own plus a choice of separator; ask before building.
2. **One list with a "Marked by" column, not one section per emergency switch** (Decision 2). The
   box can tell whether an emergency switch or a restore marked a bill: since 3b, only an emergency
   switch stores a fingerprint of the bill (`working_orders.copied_fingerprint`,
   `packages/db/src/schema/orders.ts:95-99`; written at `apps/server/src/bills-left-for-staff.ts:24-44`,
   while the restore branch at `:20-23` sets only the mark). What it cannot tell is *which* switch:
   the mark is a yes/no flag (`orders.ts:94`) and the switch's own row (`handover_activations`,
   `packages/db/src/schema/handover/activations.ts:12-45`) names no bill. Three ways to show it:
   - **(a) one list, newest bill first, with a column saying "Emergency switch" or "Restore"**,
     under the table of switches the page already shows (recommended: one field, no reset);
   - (b) sections per switch, guessed by comparing each bill's opening time with each switch's
     time: two boxes' clocks, and wrong for a bill still open across two switches;
   - (c) record the switch on each bill when it is marked: exact, but a new column, so every venue
     resets.
   One limit of (a): a bill a switch marked, answered "Not paid", and a restore marked again reads
   "Emergency switch", because the fingerprint is never cleared (`packages/db/triggers/core.sql:844-845`).
3. **Where it sits: the Handover intervals page, not Servers.** The frame and the design say "on
   Servers beside today's Returned invoices", but Returned invoices is on **System → Handover
   intervals** (`apps/dashboard/src/screens/handover-intervals-screen.ts:261-318`; nav entry
   `apps/dashboard/src/dashboard-app.ts:418-423`). Its guide section lives in the Servers guide
   (`apps/server/src/guide/en/servers.md:333-362`), which is probably where "Servers" came from.
   Recommended: beside Returned invoices, as the frame intends.

Once these are settled, Task 4 adds a dated note to the design page saying what was chosen.

## Goal

Give the venue's accountant, and the managers, one list of every bill this box held open or
printed when an emergency switch or a restore started it from a copy, saying how each ended, which
old-box invoice belongs to it and whether the old box was paid for it, and which bills were
invoiced and paid on both boxes, plus the same list as a spreadsheet to download.

## Architecture

A new read in the box (`apps/server/src/copied-bills-report.ts`) finds every bill that carries the
mark or has an answer to "Has this table paid?". It reuses the Orders list's read for each bill's
place, total, invoice, corrections and status (`listOrders`, `apps/server/src/orders-list.ts:381`,
narrowed with its existing `orderIn` condition), and adds what pieces 2 and 3 recorded: the latest
answer, the old box's invoice linked to the bill and whether it was paid, this box's invoices on
bills split off or reopened from it, and whether the bill has two paid invoices. Two routes beside
Returned invoices answer it: the list as JSON, and the same rows as an .xlsx. The dashboard shows
it as a third section on the Handover intervals page, with a Refresh button and, for people who
may download reports, a Download button.

**Tech Stack:** TypeScript, Hono routes, drizzle on `node:sqlite`, Lit (`wt-data-table`,
`wt-lozenge`), Vitest (browser mode in the dashboard).

**Spec:** `docs/superpowers/specs/2026-11-30-a1660-bills-after-emergency-switch-design.md` (piece 4
row; C4; C6; "The owner's rule for everything else"; "What this does not do"). Earlier plans:
`docs/superpowers/plans/2026-11-30-a1660-piece2-ask-on-each-bill.md`,
`docs/superpowers/plans/2026-12-01-a1660-piece3-close-by-itself.md`. Picture: frame 3 of
`~/waitron-campaign-shared/mockups/2026-11-30-a1660-bills-after-switch/a1660-light.png` (a sketch for
the owner's decisions, not a cleared design).

## Global Constraints

- C6 (14:21): "all of these cases are edge cases, i don't think we can solve them all automatically.
  let's make the solution here to produce a report for the accountant, who can sort things out
  manually". The list marks a double; staff refund the spare's payment by the existing routes;
  nothing automatic. Piece 4 writes nothing.
- C4 (14:14, "Allow it (Recommended)"): the list shows a staff close as not received until the old
  box's invoice arrives.
- Design piece 4 row: "On Servers, per emergency switch: every bill from before the switch and how
  it ended, each returned invoice and its bill, invoices typed by staff and not yet received, and
  every bill with two invoices, with a CSV download (frame 3)". Open questions 1–3 above.
- The design's piece 5 row: a receipt the old box printed for a bill the spare invoiced again, and
  never took payment for, "is on the accountant's list" until piece 5; the watcher (14:59) wants
  the list to show how often that happens. Piece 5 itself is not planned here.
- Owner, 2026-11-08: no code or test for an event that cannot really happen at a venue.
- Product text EN and ES, concise; "box" / "servidor", never "equipo"; the dashboard's EN strings
  never say "server" (`apps/dashboard/src/i18n/box-word.test.ts`). No Catalan or Valencian: the
  siblings (`handover_intervals.*`, `returned_invoices.*`, `orders.*`) have none; the regional
  catalogues cover sign-in, users, servers and backups only (`apps/dashboard/src/i18n/strings.ts:10690-10705`).
- Money: amounts in JSON are summed in JavaScript at money scale, `toScale(sumDecimals(values.map(decimal)), 2)`,
  as `apps/server/src/deferred-payment-export.ts:35-37` (`moneySum`, local to that file) and
  `:147-148` do (`.claude/rules/data.md`, money columns).
- `apps/dashboard/src/dashboard-app.ts` is at 3,983 of its 4,000-line cap
  (`scripts/product-file-size-limits.json:2`): Task 3 adds one line there. Never raise a cap.
  `apps/server/src/report-api.ts` is at 637 of 1,000.
- Cells handed to `wt-data-table` are styled with `part=`/`::part()`, never a class
  (`.claude/rules/ui.md`, guard `scripts/data-table-cell-classes.test.ts`); colours read `--wt-*`
  tokens; no italics.
- A guide sentence earns its place by changing what someone does (`.claude/rules/ui.md`).

## Decisions this plan makes (the watcher or owner may overrule)

1. **Who may see it: `report.view`; who may download it: `report.export`.** The Handover intervals
   page and its Returned invoices route need `report.view` (`dashboard-app.ts:418-423`,
   `report-api.ts:252-284`); every accountant spreadsheet needs `report.export`
   (`report-api.ts:84`, `:337-345`, `:488-494`). By default supervisors and managers hold the first,
   managers the second (`packages/identity/src/permissions.ts:26-27`). The Download button shows
   only with `report.export`, as the Sales page does (`.canExport`, `dashboard-app.ts:3751`).

2. **Which bills: every bill that carries the mark, or has an answer, from any switch or restore,
   in one list, each saying which marked it.** The mark is set on every open and placed bill by an
   emergency switch (`handover-activation.ts:165-166`) and by a restore (`restore.ts:888`). It
   stays on a bill that ends: the database keeps it unchanged when a placed bill settles or is
   abandoned (`packages/db/triggers/core.sql:851`), and only the "Not paid" answer clears it
   (`copied-bill-answer.ts:74-77`; no other code sets `beforeRestore: false`, `rg -n beforeRestore
   apps/server/src`). That answer leaves a `copied_bill_answers` row. So "marked, or answered" is
   every bill from before a switch or restore. **Marked by**: "Emergency switch" / "Traspaso de
   emergencia" when the bill holds a `copied_fingerprint`, else "Restore" / "Restauración" (open
   question 2). Order: newest opened first, as Orders lists them. A table seated with nothing
   ordered at the switch is listed too, once ended as **Cancelled** with a €0.00 total: honest, and
   cheaper to read past than to explain a rule that hides some.

3. **How it ended.** In this order, first match wins:

   | The bill | How it ended (EN) | (ES) | Under it |
   | --- | --- | --- | --- |
   | still marked, and open or printed (whatever it was answered before) | Not answered yet | Sin responder | — |
   | latest answer `sold_on_old_box` (3b) | Closed by itself: paid on the old box | Cerrada por sí sola: pagada en el servidor anterior | the time |
   | latest answer `paid_on_old_box` | Closed as paid on the old box | Cerrada como pagada en el servidor anterior | who, when |
   | anything else | the Orders status word, reused: Open, Waiting for payment, Left without paying, Paid, Deferred payment, Cancelled, Voided (`strings.ts:513-520`, ES `:5801-5808`) | | for a latest `normal` answer: "Treated as a normal bill: {name}, {time}" / "Tratada como cuenta normal: {name}, {time}" |

   The latest answer is the row with the highest `bill_revision` (unique with the bill,
   `packages/db/src/schema/copied-bill-answers.ts`). The first row wins over an earlier answer: a
   bill answered "Not paid" and marked again by a later switch (`bills-left-for-staff.ts:16-19`
   marks any open or placed bill without the mark) reads **Not answered yet** while the till asks
   again. The Orders status covers "paid here", a bill still open after "Not paid", a bill closed
   with no invoice, and a copied card payment confirmed while the bill was still marked, with the
   words the accountant already meets on Orders (`orders-list.ts:106-114`).

4. **The old box's invoice, linked by the bill, never by the typed text** (C4; piece 3's
   Decision 6), and whether the old box was paid for it. "Paid" (`oldBoxPaid` in
   `old-box-paid-sql.ts`) means the sale has a `sale_settlements` row, its total plus its
   correctives' totals (`correctivesOf`) is above zero, and it has no tender of method `deferred`.
   A sale credited in full or comped to zero settles with nothing to collect; a bill closed as a
   deferred payment settles with a `deferred` tender, and Waitron records no money arriving for it
   later (`docs/backlog/payments.md`, "Closing a bill as a deferred payment is final"), so such an
   invoice never reads as paid. A bill paid wholly by advances is invoiced at 0.00 (the advances'
   deduction lines), so it too reads as not paid: its money is on the advances' own tickets. In
   order:
   - a returned sale linked to the bill (`returned_sale_bills`), ordinary (no `corrects_sale_id`,
     no `credits_sale_id`), a paid one first, then the latest issued: its number, then
     **Received, paid** / **Recibida, cobrada** when paid, else **Received, no payment** /
     **Recibida, sin cobro**. The old box can hold one sale per bill (`sales_working_order_id_key`,
     `packages/db/src/schema/sales.ts:212`), so normally there is at most one;
   - else, when the latest answer is `paid_on_old_box` or `sold_on_old_box` and names a sale (the
     receipt the copy already held, `copied-bill-answer.ts:86-98`): its number, then **Printed on
     the old box, paid** / **Impresa en el servidor anterior, cobrada** when paid, else **Printed
     on the old box, no payment** / **Impresa en el servidor anterior, sin cobro**.
     The hand-back adds a late settlement to such a receipt rather than a link row (piece 3 plan,
     3a.2); an unpaid one is piece 2's "receipt copied from the old box stays on the abandoned bill
     unpaid" (piece 2 plan, Decision 1);
   - else, when the bill's own sale was issued by another box: that sale, with the same printed
     words;
   - else, when the latest answer is `paid_on_old_box`: the typed number, or **Not known** / **No se
     sabe**, then **From staff's answer; no returned invoice is linked to this bill** / **Según la
     respuesta del personal; ninguna factura devuelta está vinculada a esta cuenta**;
   - else **None** / **Ninguna**.

   Each old invoice carries the correctives held against its sale (`readCorrectiveNumbers`, in the
   same lookup as this box's invoices); a typed number carries none.

   Every wording describes what the box holds when the page is read, so none of them stops being
   true later. Whether more may still arrive is answered by the switches table above it:
   **Inventory receipt confirmed** means the old box has returned everything
   (`apps/server/src/handover-intervals.ts:24-29`); the guide says so (Task 4). No new state.
   The typed number is always kept in the spreadsheet's own column, so a mistyped number can be
   seen beside the received one.

5. **This box's invoices for a bill: its own, and those of bills split off or reopened from it
   here.** Pay for items moves dishes to a new bill that records the bill they came from
   (`items_paid_from`, `apps/server/src/pay-for-items.ts:276-283`; `orders.ts:132-133`), and Reopen
   opens a new bill naming the printed bill it replaces (`reopened_from`, `orders.ts:137-139`).
   After "Not paid" clears the mark, both are allowed (`refuseUnansweredCopiedBill` refuses only
   while the bill is still marked, `copied-bill-mark.ts:10-33`). So the list follows both links
   from each listed bill, each through its index (`working_orders_items_paid_from_idx`,
   `orders.ts:184`; `working_orders_reopened_from_key`, `:191`), stopping at any bill that is
   itself on the list (it has its own row), and counts the ordinary sales on the bills it reaches
   whose `node_id` is this box's. The node check leaves out a bill split off and paid on the old
   box before the switch: its invoice came over in the copy under the old box's node. The
   **Invoice** column shows the bill's own invoice only when this box issued it and the latest
   answer is not `paid_on_old_box` or `sold_on_old_box`, then the others, each with its
   corrections as Orders shows them (`readCorrectiveNumbers`, `orders-list.ts:537`).

6. **Two invoices: the old box's linked invoice is paid, and this box has an invoice for the bill
   (Decision 5).** Shown as a `wt-lozenge` with tone `warning`, **Two invoices** / **Dos facturas**,
   and **VAT on the old box's invoice: {amount}** / **IVA de la factura del servidor anterior:
   {amount}** (the sum of its `vat_breakdown` `tax` values, `sales.ts:96`, summed at money scale as Global Constraints say). Both
   facts stay true after staff refund this box's payment: the refund's correction number appears
   in the **Correctives** / **Rectificativos** column, beside this box's invoice number, and the guide says that means the refund is done (Task 4). The
   frame's "VAT €5.55 counted twice" is not used: the hand-back carries no invoice lines, so the
   box cannot know how much of it overlaps, and the phrase would stay after a refund.
   When the old box's linked invoice is **not** paid and this box invoiced the bill, there is no
   "Two invoices" mark: the guests paid once. The row shows both invoices and **received, no
   payment**; that is piece 5's case, and the spreadsheet's two columns let the watcher count it.

7. **The download: an .xlsx with the same rows, in the venue's language** (open question 1).
   `GET /management-api/reports/copied-bills/download`, `report.export`, built from the same
   `readCopiedBills` result as the screen, one sheet ("Bills" / "Cuentas"), headers in row 1, one
   row per bill in the same order. Columns: Opened, Marked by, Bill, Table or counter, Total (EUR),
   How it ended, Answered by, Answered at, Invoice, Correctives / Rectificativos (each written with
   its invoice in brackets, `R-1 (A-1)`: this box's invoices' first, then the old invoice's), Old
   box's invoice, Old box's invoice status, Number typed by staff, Two invoices, VAT on the old
   box's invoice (EUR) / IVA de la factura del servidor anterior (EUR). Amounts are number
   cells (`numeric`, `xlsx-workbook.ts:21`); times are text `YYYY-MM-DD HH:MM` in the venue's time
   zone (`calendarDateKey` and `formatClockTime`, `packages/shared/src/date-time.ts:115-130`). The
   language is the venue's, as every other spreadsheet (`toLanguage(deps.venueLocale)`,
   `report-api.ts:358`); filename `copied-bills-<venue's date>.xlsx`, headers from
   `workbookDownloadHeaders` (`xlsx-workbook.ts:72-79`). No activity row, as the corrections
   workbook writes none (`report-api.ts:337-365`).

8. **No new table or column.** Everything comes from `working_orders`, `copied_bill_answers`,
   `returned_sale_bills`, `sales`, `sale_settlements`, `invoice_series` and `persons`. No reset.

9. **The Orders read: its `orderIn` narrows it; one new flag lets empty bills through.**
   `OrderListFilter.orderIn` already keeps only the given bills and drops every invoice with no
   bill (`orders-list.ts:59-60`, applied at `:324-326`), so the list passes `orderIn: (id) =>
   sql\`${id} in (select value from json_each(${ids}))\``. What it cannot do is let through an
   abandoned bill that was never sent and has no lines, which `rowsSql` removes before `orderIn`
   runs (`LISTED_BILL`, `:98-100`, used at `:166`); a party seated before the switch whose empty bill
   staff then closed as paid on the old box must still be listed. New field
   `includeEmptyBills?: true` on `OrderListFilter`: when set, the bill half does not apply
   `LISTED_BILL`. Cost: `orderIn` filters the Orders read's whole set of rows, as on the Orders page
   with any filter; whether SQLite narrows it earlier was read, not measured, and the page is
   opened rarely. No live subscription: the section loads on opening and on **Refresh bills**, as
   the intervals table does (`handover-intervals-screen.ts:110-126`, button at `:233-235`).

10. **The guide's "The list does not identify duplicates" changes**
    (`apps/server/src/guide/en/servers.md:359`, ES `apps/server/src/guide/es/servers.md:404-405`):
    it stays true of Returned invoices, but the new list does mark a bill with two invoices, so the
    sentence becomes a pointer to it (Task 4). Other prose this retires: `docs/backlog.md:991-995`
    ("Until piece 4, no screen lists the bills that keep asking"), and in
    `docs/backlog/replication-cloud.md:358` "Automatic duplicate identification needs a matching
    rule before it can be planned" and "goes on piece 4's list, not yet built". The till guide's
    copied-bill section (`table-service.md:984-1008`, `:913-915`) stays: nothing staff do on the
    till changes.

11. **The end-of-day close.** Today it skips a marked bill (`close-of-day.ts:175`, `:253`) and
    lists it nowhere. The design's "the end-of-day close lists it on Servers instead" is met by
    this list: such a bill shows **Not answered yet**. The close is not changed.

### What is not on the list, and why

- **A returned invoice for a bill this box never held** (a bill the old box opened after the copy,
  or one its own Pay for items or Reopen made there): there is no bill here to hang it on (piece
  3's Decision 4; the receiver links only a bill held here, `handover-return.ts:477-482`). It
  stays in Returned invoices. Bills split off or reopened *here* are followed (Decision 5).
- **A part payment the old box took with no invoice**, if the old box never returns: no record
  reaches this box (design, "What this does not do"). The guide already tells staff to record it by
  hand (`table-service.md:999-1004`).
- **Why a bill did not close by itself** (a Counter order, a split bill, a changed bill, a total
  that differs): the list shows **Not answered yet** beside the old box's invoice **received**,
  which tells staff to answer it on the till. Repeating piece 3's reasons in the list would mean a
  second copy of its rules.
- **Whether an automatic close sold the same dishes.** The hand-back carries no invoice lines
  (design, "Piece 5, what it needs first"); every automatic close is listed so the accountant can
  check it against the old receipt (the accepted case, watcher 03:31;
  `apps/server/src/copied-bill-return.test.ts:339`).
- **An old box's invoice later credited or corrected on the old box** still counts as its
  invoice; its correction is in Returned invoices.

## Review Focus

- **Guests paid on the old box, then paid their own dishes here with Pay for items after "Not
  paid":** the original bill is marked **Two invoices** with the split-off invoice listed (Task 1).
- **The old box printed a receipt for a bill this box then invoiced and was paid for, and the old
  box was never paid:** **received, no payment**, no "Two invoices" mark (Task 1).
- **Staff closed the bill as paid on the old box before the old box came back, then its invoice
  arrives:** the row moves from the typed number to the returned number, and the typed number stays
  in the spreadsheet (Task 1).
- **A bill answered "Not paid" and marked again by a later switch:** **Not answered yet** while the
  till asks; after a second answer, that answer (Task 1).
- **A Spanish venue downloads the spreadsheet:** Spanish headers and words, amounts as number
  cells, the same bills in the same order as the screen (Task 2).

---

## PR 4a — the box's read, its routes and the spreadsheet

Branch `feat/b-a1660-4a-copied-bills-read`. Lands alone: nothing calls the routes yet.

### Task 1: The list of bills from before a switch or restore

**Files:**
- Modify: `apps/server/src/orders-list.ts` (`OrderListFilter.includeEmptyBills`, used in `rowsSql`)
- Create: `apps/server/src/copied-bills-report.ts`
- Modify: `apps/server/src/testing/returned-sale.ts` (`seedReturnedSale` gains `vatBreakdown?:
  { rate: string; base: string; tax: string }[]`, used in place of the template's; today it copies
  the template's, `:62-90`)
- Test: `apps/server/src/copied-bills-report.test.ts` (setup as
  `apps/server/src/copied-bill-return.test.ts:60-90`: `useVenueDb` with `manifestSets()`,
  `provisionBillVenue`, `tabWith`, `send`, `cashPayment`, `printOrderForTest`, `inTx`,
  `leaveOpenBillsForStaffTx`, `answerCopiedBill`, `closeBillsSoldOnOldBox`, `seedReturnedSale`, and
  `payForItems` (`apps/server/src/pay-for-items.ts:496`, called directly as
  `apps/server/src/set-menu-discount-moves.test.ts:349` does). Not its `./bill-unsent.js` stand-in,
  `:48-58`: that only makes one bill's check throw for a failure case these tests do not have);
  one new case in `apps/server/src/orders-list.test.ts`

**Interfaces:**
- Produces, in `orders-list.ts`: `OrderListFilter.includeEmptyBills?: true` — the bill half keeps
  an abandoned bill with nothing sent.
- Produces, in `copied-bills-report.ts`:

```ts
export type CopiedBillEnding = "not_answered" | "sold_on_old_box" | "paid_on_old_box" | OrderStatus;
export interface CopiedBillRow {
  billId: string;
  openedAt: string;
  markedBy: "emergency_switch" | "restore";
  orderNumber: number | null;
  label: string | null;
  tables: string[];
  counter: boolean;
  total: Decimal;
  ending: CopiedBillEnding;
  /** The latest answer to "Has this table paid?"; `by` is null for the box's own close. */
  answer: {
    kind: "normal" | "paid_on_old_box" | "sold_on_old_box";
    by: string | null;
    at: string;
    typedNumber: string | null;
  } | null;
  /** The bill's own invoice when this box issued it and no answer names it as the old box's
   * receipt, then those of bills split off or reopened from it here (Decision 5), each with its
   * corrections. */
  invoices: { number: string; correctives: string[] }[];
  oldInvoice: {
    number: string | null;
    source: "returned" | "printed" | "typed";
    /** Null for a typed number. */
    paid: boolean | null;
    correctives: string[];
  } | null;
  twoInvoices: { vatOld: Decimal } | null;
}
export async function readCopiedBills(tx: Transaction, nodeId: string): Promise<CopiedBillRow[]>;
```

  `readCopiedBills`: the ids (Decision 2); none → `[]`. Then `listOrders(tx, { status: "all",
  dates: "any", credited: false, scope: "all", limit: ids.length, orderIn, includeEmptyBills: true
  }, await readPendingOff(tx, { bills: ids }))` for place, total, own invoice, correctives and
  status; one query for the latest answer (with `persons.display_name`), `copied_fingerprint`, the
  bill's own sale (settled or not), and the latest ordinary linked returned sale (series code,
  number, settled or not, `vat_breakdown`); one recursive query for Decision 5's other invoices
  (each link through its own index, stopping at listed bills, `node_id = nodeId`), with
  `readCorrectiveNumbers`. Decisions 2–6 decide each field; VAT summed at money scale (Global Constraints).

- [ ] **Step 1: Stub.** Create `readCopiedBills` returning `[]` and `includeEmptyBills` as a field
  that does nothing, so Step 3's failures are failed checks, not a missing module.
- [ ] **Step 2: Write the failing tests.** Each builds bills, marks them with
  `leaveOpenBillsForStaffTx(tx, "emergency_switch")` unless it says otherwise, and asserts the
  named fields of the bill it is about (`toMatchObject`):
  - `lists nothing when no bill was ever marked` — a bill paid here and never marked: `[]`.
  - `a bill still asking` — `ending: "not_answered"`, `markedBy: "emergency_switch"`, `answer:
    null`, `oldInvoice: null`, the bill's tables and total.
  - `a bill only a restore marked` — `leaveOpenBillsForStaffTx(tx, "restore")`: listed,
    `markedBy: "restore"`.
  - `a bill still asking whose old invoice has arrived` — a Counter order marked, then
    `seedReturnedSale(... linked)`: `ending: "not_answered"`, `oldInvoice: { number: "OLD-<id>/1",
    source: "returned", paid: true }`.
  - `a bill closed as paid on the old box with a typed number` — `answerCopiedBill` paid on the
    old box, "T1-000415": `ending: "paid_on_old_box"`, `answer.by` the person's name,
    `answer.typedNumber: "T1-000415"`, `oldInvoice: { number: "T1-000415", source: "typed",
    paid: null }`, `invoices: []`.
  - `… then its invoice arrives` — the same, then a linked returned sale: `oldInvoice: { source:
    "returned", paid: true }` with the returned number; `answer.typedNumber` still "T1-000415".
  - `a bill closed as paid on the old box, number not known` — `oldInvoice: { number: null,
    source: "typed" }`.
  - `a printed bill closed as paid on the old box` — `printOrderForTest`, mark, answer:
    `oldInvoice: { number: <its receipt>, source: "printed", paid: false }`, `invoices: []`; after a
    settlement for that receipt is inserted, `paid: true`.
  - `a bill closed by itself` — `closeBillsSoldOnOldBox` on a qualifying bill: `ending:
    "sold_on_old_box"`, `answer: { kind: "sold_on_old_box", by: null }`, `oldInvoice: { source:
    "returned", paid: true }`.
  - `a bill treated as normal, then paid here` — `ending: "paid"`, `answer.kind: "normal"`,
    `invoices: [{ number: <its invoice> }]`, `oldInvoice: null`, `twoInvoices: null`.
  - `a bill with two paid invoices` — normal, paid here, then a linked settled returned sale with
    `vatBreakdown` whose tax is "4.55": `twoInvoices: { vatOld: "4.55" }`.
  - `an old box's receipt never paid, for a bill invoiced here` — the same with `settled: false`:
    `oldInvoice: { source: "returned", paid: false }`, `twoInvoices: null`, `invoices` still lists
    this box's invoice.
  - `a double through Pay for items` — normal, then Pay for items for one of two dishes (paid in cash),
    then a linked settled returned sale for the original bill: the original's `invoices` lists the
    split-off bill's invoice, `twoInvoices: { vatOld: <returned sale's tax> }`.
  - `a bill split off before the switch is not this box's invoice` — Pay for items for one dish, paid, then mark
    the original, then a linked settled returned sale; read with a `nodeId` other than the venue's
    (the split-off invoice is then another box's): `twoInvoices: null`.
  - `a bill marked twice` — Not paid, marked again: `ending: "not_answered"`; then Paid on the old
    box: `ending: "paid_on_old_box"`; one row throughout.
  - `an empty bill closed as paid on the old box is listed` — a bill with no dishes, marked,
    answered: one row, `total: "0.00"`.
  - `newest opened first` — two bills, the later-opened one first.
  - In `orders-list.test.ts`: `includeEmptyBills keeps an empty ended bill that orderIn names`.
- [ ] **Step 3: Run** `pnpm --filter @waitron/server exec vitest run src/copied-bills-report.test.ts
  src/orders-list.test.ts`. Expected: the new cases FAIL on their assertions.
- [ ] **Step 4: Implement** `includeEmptyBills`, then `readCopiedBills`.
- [ ] **Step 5: Run** the two files, `src/orders-list.reads.test.ts`,
  `src/orders-list.paging.test.ts`, `src/copied-bill-return.test.ts` (the helper's new argument),
  and the Orders route suites that call `listOrders` (`rg -l "listOrders\|orders-api"
  apps/server/src --glob '*.test.ts'`). Expected: PASS, every existing case unedited. Read each
  run's `Tests` count.
- [ ] **Step 6: Commit** `-s`.

### Task 2: The two routes and the spreadsheet

**Files:**
- Modify: `apps/server/src/report-api.ts` (two routes after `/management-api/reports/returned-invoices`, `:252-284`)
- Create: `apps/server/src/copied-bills-workbook.ts`, `apps/server/src/i18n/copied-bills-report.ts`
- Test: `apps/server/src/report-api.copied-bills.test.ts` (harness as
  `apps/server/src/report-api.handover-intervals.test.ts:1-60`: supervisor and staff sessions; add
  a manager for `report.export`), `apps/server/src/copied-bills-workbook.test.ts` (reads the sheet
  with `worksheetText` and `worksheetRows`, `apps/server/src/testing/xlsx-rows.ts:34-38`)

**Interfaces:**
- Consumes: `readCopiedBills` (Task 1), called with `deps.cfg.nodeId`.
- Produces: `GET /management-api/reports/copied-bills` (`report.view`) →
  `{ rows: CopiedBillRow[]; timeZone: string }`, `Cache-Control: no-store`, as the intervals route
  does (`report-api.ts:286-296`).
- Produces: `GET /management-api/reports/copied-bills/download` (`report.export`) → the .xlsx of
  Decision 7.
- Produces: `renderCopiedBillsWorkbook(rows: readonly CopiedBillRow[], language: "en" | "es",
  timeZone: string): Promise<Uint8Array<ArrayBuffer>>` in `copied-bills-workbook.ts`, words from
  `COPIED_BILLS_REPORT_WORDS` (`{ en, es }`) in `i18n/copied-bills-report.ts`, laid out as
  `apps/server/src/i18n/corrections-report.ts` is. The words are Decisions 2–6's, including the
  seven Orders status words (EN and ES as `strings.ts:513-520` and `:5801-5808`).

- [ ] **Step 1: Stub** both routes (empty list; an empty workbook) and `renderCopiedBillsWorkbook`.
- [ ] **Step 2: Write the failing tests:**
  - routes: `a supervisor reads the list` (200, one row for a marked bill, `timeZone`); `staff
    without report.view is refused` (403, `authorization.not_permitted`); `a supervisor cannot
    download it` (403); `a manager downloads the same bills as the list` — the sheet's row count
    is the list's plus one, and its Bill column follows the list's order; the response's
    `Content-Disposition` names `copied-bills-<date>.xlsx`.
  - workbook: `writes each ending and the old invoice in English` (one row per Decision 3 and 4
    case, from hand-built `CopiedBillRow`s); `writes them in Spanish` (headers and "Cerrada como
    pagada en el servidor anterior", "Recibida, sin cobro"); `amounts are number cells` (the Total
    cell is `t="n"`); `a bill with two invoices names the old box's VAT`; `times are in the venue's
    time zone` (`2026-11-30T20:03:00Z` in `Europe/Madrid` reads `2026-11-30 21:03`).
- [ ] **Step 3: Run** `pnpm --filter @waitron/server exec vitest run src/report-api.copied-bills.test.ts
  src/copied-bills-workbook.test.ts`. Expected: the new cases FAIL on their assertions.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the two files, `src/report-api.handover-intervals.test.ts`,
  `src/report-api.returned-invoices.test.ts`, `src/i18n/box-word.test.ts`, the server typecheck,
  and from the root `pnpm exec vitest run scripts/english-only.test.ts
  scripts/product-file-size.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `-s`. Then `/finish-branch` (light path: no risk trigger; the
  plan-vs-spec read and the Codex run-it seat run as always).

---

## PR 4b — the dashboard section, the guide and the docs

Branch `feat/b-a1660-4b-copied-bills-screen`, after 4a lands.

### Task 3: The section on Handover intervals

**Files:**
- Modify: `apps/dashboard/src/api/reporting-api.ts` (types `CopiedBillRow`, `CopiedBills`, beside
  `HandoverIntervals`, `:50-53`; methods `listCopiedBills()` with `{ passive: true }` as
  `listHandoverIntervals` (`:538-545`), and `downloadCopiedBills(): Promise<DownloadedFile>` with
  `{ as: "file" }` as `downloadWrongVatRates` (`:512-520`))
- Create: `apps/dashboard/src/widgets/copied-bills-list.ts` (element `dashboard-copied-bills-list`,
  properties `api: DashboardApi`, `canExport = false`)
- Modify: `apps/dashboard/src/screens/handover-intervals-screen.ts` (`canExport` property; render the
  list after the Returned invoices section, `:318`), `apps/dashboard/src/dashboard-app.ts:3756-3758`
  (one line, `.canExport=${this.#sessionPermissions.includes("report.export")}`),
  `apps/dashboard/src/i18n/strings.ts` (`copied_bills.*`, EN and ES)
- Test: `apps/dashboard/src/widgets/copied-bills-list.test.ts`,
  `apps/dashboard/src/widgets/copied-bills-list.a11y.test.ts`; the existing
  `handover-intervals-screen.test.ts`, `handover-intervals-screen.a11y.test.ts` and
  `dashboard-app.handover-intervals.test.ts` gain a `listCopiedBills` stub where their api lacks one

**Interfaces:**
- Consumes: the two routes (Task 2).
- The list: heading **Bills from before a switch or restore** / **Cuentas de antes de un traspaso o
  una restauración**; under it: "Bills open or printed in the copy this box started from after an
  emergency switch or a restore, and how each ended. For your accountant: check them against the
  card provider's statement and the cash drawer." / "Cuentas abiertas o impresas en la copia con la
  que arrancó este servidor tras un traspaso de emergencia o una restauración, y cómo terminó cada
  una. Para tu gestor: compáralas con el extracto del proveedor de pagos y con la caja."; a
  controls row with **Refresh bills** / **Actualizar cuentas** and, with `canExport`, **Download
  spreadsheet** / **Descargar hoja de cálculo** (`saveFile(file.blob, file.fileName ??
  "copied-bills.xlsx")`, as `product-editor-vat.ts:284-300`); the time zone line as the
  siblings show it.
- The table: `wt-data-table`, `viewKey="waitron.copied-bills.table"`, the customise labels as the
  siblings pass them (`handover-intervals-screen.ts:275-287`), every column `choosable: "shown"`
  except Bill (and, as built, Old box's invoice). Columns: Opened (`orders.col.opened`), Marked by (**Marked by** / **Marcada por**;
  Decision 2's words), Bill (`orders.col.bill`; `orders.order_number` or the label, as
  `orders-screen.ts:309-316`), Table or counter (`orders.col.table`; tables or `orders.counter`),
  Total (`orders.col.total`, `numeric`), How it ended (**How it ended** / **Cómo terminó**;
  Decision 3's words, the answer line under it in `part="mark"`), Invoice (`orders.col.invoice`;
  each invoice with its correctives as Orders shows them), Old box's invoice (**Old box's invoice**
  / **Factura del servidor anterior**; Decision 4's words, and for two invoices the
  `wt-lozenge tone="warning"` and Decision 6's VAT line). A two-invoice row's cells carry
  `part="two-invoices"` through `rowCellParts` (as `menu-document-tree.ts:388`), styled with a
  warning-tone background token. (As built, 2026-12-05: no row tint, since the warning badge paints
  the same fill and lost its edge on it; the badge marks the row, and Old box's invoice is always
  shown.) Empty: **No bills were open in a copy this box started from.** /
  **No había cuentas abiertas en ninguna copia con la que arrancó este servidor.**; loading
  **Loading bills…** / **Cargando cuentas…**; a failed read goes through the table's own
  `readError` (`{ message: codeMessage(code), retry }`, `packages/ui/src/components/wt-data-table.ts:838`;
  `docs/developers/shared-pieces.md:57`), as `apps/dashboard/src/widgets/menu-delete-dialog.ts:216`
  does.

- [ ] **Step 1: Stub** the element (renders nothing) and the two api methods.
- [ ] **Step 2: Write the failing tests:**
  - `copied-bills-list.test.ts` (`mountWidget`, a stubbed api): `shows each ending, how each was
    marked and each old invoice in English` and `in Spanish` (one row per Decision 2–4 case; read
    the cells' text); `marks a bill with two invoices and the old box's VAT` (lozenge text and VAT
    line); `shows no two-invoice mark when the old box was not paid`; `offers Download only with
    report.export` and `downloads the spreadsheet` (the api method is called and `saveFile`
    receives its file); `a failed read is retried from the table`.
  - `copied-bills-list.a11y.test.ts`: `describe.each(["light", "dark"])`, at widths 1280 and 390
    (`page.viewport`), with rows covering every ending and a two-invoice row: no axe violations
    (`expectNoA11yViolations`), and `page.screenshot({ element: host, path:
    "__screenshots__/look/a1660-p4-<theme>-<width>.png" })` (as
    `apps/dashboard/src/screens/profile-screen.a11y.test.ts:60-90`; `__screenshots__/` is
    gitignored, `.gitignore:20`).
- [ ] **Step 3: Run** `pnpm --filter @waitron/dashboard exec vitest run
  src/widgets/copied-bills-list.test.ts src/widgets/copied-bills-list.a11y.test.ts`. Expected: the
  new cases FAIL on their assertions.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the two files and `src/screens/handover-intervals-screen.test.ts`,
  `src/screens/handover-intervals-screen.a11y.test.ts`, `src/dashboard-app.handover-intervals.test.ts`,
  `src/i18n/box-word.test.ts`, the dashboard typecheck (which holds EN and ES to the same keys: `es`
  is `Record<StringKey, string>`, `strings.ts:5292`), and from the root `pnpm exec vitest run
  scripts/product-file-size.test.ts scripts/data-table-cell-classes.test.ts
  scripts/no-hardcoded-chrome-views.test.ts scripts/no-italic-styles.test.ts
  scripts/pinned-actions-column.test.ts scripts/english-only.test.ts`. PASS; `dashboard-app.ts`
  at or under 4,000.
- [ ] **Step 6: Look at it.** Read each of the four screenshots: both themes, desktop and phone
  width. Check against frame 3: one row per bill, the two-invoice row stands out, nothing cut off
  or overlapping at 390. Show them to the watcher in the lane's notes, saying where they differ
  from frame 3: no bill count ("5 bills"); "Two invoices" sits in the old box's invoice column,
  not in How it ended; the VAT line names the old box's invoice instead of "counted twice"; the
  Marked by column is new. Never commit them.
- [ ] **Step 7: Commit** `-s`.

### Task 4: Guide and docs

**Files:**
- Modify: `apps/server/src/guide/en/servers.md` (`#reconciliation`, `:354-362`),
  `apps/server/src/guide/es/servers.md` (its twin, from `:374`)
- Modify: `docs/superpowers/specs/2026-11-30-a1660-bills-after-emergency-switch-design.md` (a dated
  note under the pieces table, as 3b's "Piece 3 narrowed (2026-12-05)" note: what open questions
  1–3 settled, with who settled them and when)
- Modify: `docs/developers/design-system.md:2970-2972` (one sentence: the list loads every row at
  once, no paging or sorting, its saved view `waitron.copied-bills.table`)
- Modify: `docs/backlog.md:991-995` (entry becomes piece 5 only), `docs/backlog/replication-cloud.md:358`
  (Decision 10's two phrases)

Guide text, EN, replacing the last sentence of `:358-359` and adding a paragraph after it:

> Tracking starts with this feature. Invoices already held in a copy are not added, so an empty
> list is not a complete history of earlier returns. To find a bill invoiced on both boxes, use
> **Bills from before a switch or restore** below.
>
> **Bills from before a switch or restore** lists every bill that was open or printed in the copy
> this box started from, and how it ended. **Not answered yet** means the till still asks **Has
> this table paid?** for it: answer it on its table. **From staff's answer; no returned
> invoice is linked to this bill** and **no payment** describe what the old box has returned so far: once the
> switch's row above shows **Inventory receipt confirmed**, nothing more will come, so give those
> bills to your accountant. **Two invoices** means both boxes were paid for the bill: if the
> guests paid twice, refund this box's payment ([how](table-service.md#give-money-back)); a
> correction number under this box's invoice means that is done. With permission to download
> reports, **Download spreadsheet** saves the same list for your accountant.

ES, the same in place of "La lista no identifica duplicados." (`:404-405`):

> Para encontrar una cuenta facturada en los dos servidores, usa **Cuentas de antes de un
> traspaso o una restauración**, más abajo.
>
> **Cuentas de antes de un traspaso o una restauración** muestra cada cuenta que estaba abierta o
> impresa en la copia con la que arrancó este servidor, y cómo terminó. **Sin responder** indica
> que la caja aún pregunta **¿Ha pagado esta mesa?** para ella: respóndela en su mesa. **Según la
> respuesta del personal; ninguna factura devuelta está vinculada a esta cuenta** y **sin cobro** describen lo que el
> servidor anterior ha devuelto hasta ahora: cuando la fila del traspaso, arriba, muestre
> **Recepción del inventario confirmada**, no llegará nada más, así que pasa esas cuentas a tu
> gestor. **Dos facturas** indica que los dos servidores cobraron la cuenta: si los clientes
> pagaron dos veces, devuelve el pago de este servidor ([cómo](table-service.md#give-money-back));
> si bajo la factura de este servidor aparece un número de corrección, ya está hecho. Con permiso
> para descargar informes, **Descargar hoja de cálculo** guarda la misma lista para tu gestor.

The ES name of **Inventory receipt confirmed** is checked against `strings.ts`
(`handover_intervals.received`) when writing, and the EN one likewise.

- [ ] **Step 1:** Make the edits. Grep for other prose the change retires: `rg -n "identify
  duplicates|identifica duplicados|piece 4|not yet built|no screen lists" apps/server/src/guide
  docs/backlog* docs/developers docs/superpowers/specs/2026-11-30-a1660-*` and fix what it finds.
- [ ] **Step 2: Run** `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts
  src/guide-box-word.test.ts` and root `pnpm exec vitest run scripts/guide-links.test.ts
  scripts/claude-md-pointers.test.ts`. PASS.
- [ ] **Step 3: Commit** `-s`. Then `/finish-branch` (light path; plan-vs-spec read and Codex
  run-it seat as always).

## Findings of the fresh read left as they are

- **Minor 5, the `./bill-unsent.js` stand-in:** not copied; it exists only so one bill's check can
  throw in `copied-bill-return.test.ts`'s failure case (`:48-58`), which these tests do not have.
- **Minor 6, "switch" beside the page's "emergency handover":** kept. The till's question and its
  guide say "emergency switch", and these are the bills staff met there; the Spanish is
  "traspaso de emergencia" for both.
- **Minor 7, the frame's bill count:** left out; the table itself shows the rows, and a count needs
  two plural strings per language for little. The frame's other differences go in Task 3's notes
  to the watcher.

## Should this exist?

- **The need** is the owner's: C6 (14:21) "produce a report for the accountant, who can sort things
  out manually", C4's "not yet received", and the design's piece 4 row. Today nothing lists the
  bills that keep asking (`docs/backlog.md:994`), and Returned invoices "does not identify
  duplicates" (`servers.md:359`), so a guest charged on both boxes is found only by chance. The
  watcher (14:59) also needs the list to count piece 5's case before putting piece 5 to the owner.
- **Simplest alternative:** the spreadsheet alone, no dashboard section (Tasks 1, 2 and the guide;
  about 1,100 lines instead of 1,600). The accountant gets the report the owner asked for, but a
  manager cannot see on screen which bills still ask or were paid twice. Smaller still: a "From
  before a switch" filter on Orders (about 150 lines), which can show neither the old box's invoice
  nor a double, so it misses C4 and C6. Recommended: as planned.
- **True size:** about 1,600 hand-written lines (about 650 product, 950 tests), no generated lines,
  no venue reset; two pull requests recommended.
- **Approval:** the owner's answers relayed in `~/waitron-campaign-b/questions.md`, 30 November
  14:03–14:21; the watcher cleared pieces 2–4 to plan at 14:57 and 14:59. **This plan is not yet
  approved**, and open questions 1–3 are the owner's to settle.
