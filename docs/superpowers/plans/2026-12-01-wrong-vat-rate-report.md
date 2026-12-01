# A wrong takeaway VAT rate: the correction report for the accountant (A1659) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Every implementer is `subagent_type: "implementer"`.

**Spec:** [2026-11-30-wrong-vat-rate-report-design.md](../specs/2026-11-30-wrong-vat-rate-report-design.md).
**Approved by the owner 2026-11-30 08:47** (picker "Approve, keep a record (Recommended)": each correction
stored, the sheet downloads at once and appears in the quarterly corrections workbook, one small new table,
venues reset; "your marked calls stand as shown"). Recorded in `~/waitron-campaign-l/questions.md:1343`
(the watcher's relay). Pictures: `~/waitron-campaign-shared/desk/wrong-vat-rate/1-change-window.png` and
`2-accountant-sheet.png`. Read on `main` at `a136193739`; every statement about the code below was read
there, not run. **Nobody has approved this plan yet.**

## What a manager gets

A manager finds that a product's takeaway VAT rate has been wrong since a day in the past. In the product
editor they choose **Change from…**, pick the right rate and that earlier day, and save. Sales from today
take the right rate. Waitron keeps a record of the correction and offers **Download the report** at once: a
spreadsheet listing every takeaway sale of that product charged another rate since that day, with the VAT
difference on each line. The same sheet, **Wrong VAT rates**, is the fourth sheet of the corrections
workbook the accountant already downloads from the VAT return screen, for the quarter (or month) in which
the correction was recorded. From the product list, the same earlier day records one correction per product.

**Not done:** nothing filed changes. No corrective invoice, no record to AEAT, no change to any ticket or
invoice, and the modelo 303 file's figures stay as they are; the accountant decides what to file. No
dine-in correction (the dine-in rate is Waitron's), and customers are never charged the difference.

## Should this exist, and the simplest alternative

The owner asked for it (spec, "What the owner asked for") and chose the record over "download only" because a
lost file would leave VAT undeclared with no way to make it again. The simplest version of that choice is
one append-only table and one reader shared by the instant download and the workbook. **True size**
(estimates, no generated files except core's rebuilt starting migration, about 30 lines): production
+700/−20, tests +1,300, guides +12, docs −25. **One PR, nine tasks.** First line: **"Resets every venue: a
record of wrong takeaway VAT rates and the accountant's report of them (A1659)"**. It rebuilds core's
starting migration, so it lands after any other open PR that rebuilds it (on a rebase conflict: take main's
copy with `git checkout --ours`, rerun the rebuild). Lane L; migrations are a risk trigger, so the full review
path with two Codex angles; **the owner lands it.** Task 8 needs C3 (#4823, not yet on `main`); start the PR
after #4823 lands.

## What the code does today (the facts this plan builds on)

- **A dated rate.** `scheduleTakeawayVatRates` writes "from day D, rate R" for one or many products
  (`packages/menu/src/takeaway-vat-rates.ts:239-283`) and **refuses a day before today** at `:251-252`
  (`product.invalid { field: "takeawayVatFrom" }`). The row write is `rateFromWrite` (`:183-207`). The
  route is `PUT /management-api/products/takeaway-vat` (`apps/server/src/menu-products-routes.ts:132-149`);
  it works out today with `takeawayVatDay`, which refuses `clock.unconfirmed` while the box waits for its
  time (`apps/server/src/takeaway-vat-day.ts:11-18`). Permission: `menu.manage`
  (`apps/server/src/menu-api.ts:99`); `gated` hands the work the signed-in person's id
  (`apps/server/src/content-translations-api.ts:23-27`).
- **The window.** `dashboard-takeaway-vat-change-dialog` refuses a From day before `earliest`
  (`apps/dashboard/src/widgets/takeaway-vat-change-dialog.ts:169-174`) and draws `note` as a plain paragraph
  (`:307`). The editor passes `earliest` = tomorrow (`apps/dashboard/src/widgets/product-editor-vat.ts:305`)
  and sends `seen` (`:248`). C3 reuses the dialog from the product list with `earliest` = today
  (`product-takeaway-vat-actions.ts` in #4823's diff, `render`).
- **A sold line.** `sale_lines` keeps `product_id` (a variant line names the variant, `parent_product_id`
  its product), `vat_rate` in basis points, `line_total` (net) and `line_gross` (with VAT), and on a divided
  takeaway set menu `set_menu_part` (`packages/db/src/schema/sales.ts:286-328`). The issue path fills both
  ids (`apps/server/src/issuance-pass.ts:56-61`); a corrective's line copies them (`packages/core/src/sale-line-rows.ts:86-87`).
  A row's gross may be null; the receipt then takes it from the filed VAT band (`receiptGrosses`,
  `apps/server/src/transaction-receipt.ts:47-74`). The filed VAT is per rate on the invoice
  (`sales.vat_breakdown`, `sales.ts:91-94`); each line's net is rounded and one cent moved so the band adds
  up (`rateLines`, `packages/menu/src/pricing.ts:225-266`), so the lines' `gross − net` at a rate add up to
  the band's filed VAT. Eaten in or taken away is `working_orders.dining` (`packages/db/src/schema/orders.ts:121`),
  reached through `sales.working_order_id`. A sale's own day is `supply_day`, else its issue date
  (`ownDay`, `packages/reporting/src/vat-movements.ts:46-48`). `issued_at` is stored as `toISOString()`
  (`packages/core/src/record-sale.ts:317`).
- **Correctives.** A reader of a sale's correctives goes through `correctivesOf`
  (`packages/db/src/correctives-of.ts:19-33`): it leaves out a replacement and the credit and full invoice
  made from a receipt, and takes in their refunds.
- **The workbook.** `GET /management-api/reports/corrections?year&period` (`apps/server/src/report-api.ts:332-354`),
  permission `report.export` (`:79`), language from the venue (`:349`). Sheets built in
  `apps/server/src/corrections-report.ts:53-57`; words EN **Summary / Corrections / Given free**, ES
  **Resumen / Correcciones** and the Given-free twin, in `apps/server/src/i18n/corrections-report.ts`.
  Cells come from `apps/server/src/xlsx-workbook.ts`, which has no bold style yet (`:9`). The dashboard's
  button is on the VAT return screen (`apps/dashboard/src/screens/vat-return-screen.ts:174-186, 253-257`).
- **Activity log:** kinds and their data in `packages/db/src/activity-kinds.ts` (`product.deleted` at `:33`,
  `:223`), written through `recordActivity` (`packages/db/src/activity-log.ts:30`).
- **Classification:** `product_takeaway_vat_rates` is `state` in core's list
  (`packages/db/src/classification.ts:123`); `sales` and `sale_lines` are append-only `ledger` (`:35-36`).

## Decisions (the spec's "Left to the plan")

- **D1. The record (my call: a `ledger` table in core's set, append-only).** `takeaway_vat_corrections`,
  in `packages/db/src/schema/menu/takeaway-vat-corrections.ts`: `id`; `recording_id` (one value shared by
  every row one Save writes, so one download covers them); `product_id` (FK `products`, restrict);
  `starts_on` (day); `rate` (basis points, CHECK 0–10000); `recorded_on` (the venue's day it was saved);
  `recorded_at` (the clock instant, `toISOString()`, the same spelling as `sales.issued_at`, so the two
  compare as text); `recorded_by` (FK `persons`, restrict); CHECK `starts_on < recorded_on`; indexes on
  `recorded_on` and `(product_id, recorded_at)`. Why: it is something that happened, keyed by who and
  when, like `activity_log`; core's set because its product table is core's; append-only because of D2.
  Variants: **one row per product it covers**: the product, plus each variant that follows its product's
  rate at that moment (no rows of its own). So the reader only ever matches `sale_lines.product_id`, and a
  variant later given its own rate cannot change an old report.
- **D2. A correction recorded by mistake is not removed (my call).** A correction is a real event, like a
  ticket; the sheet says who recorded it and when, and the manager tells the accountant. Removal would need a
  list of corrections on the product, a route, a refusal and a rule for workbooks already downloaded, all
  for a rare slip.
- **D3. Overlapping corrections of one product: the earlier-recorded one keeps the line (my call).** A line
  goes on a correction only if no earlier-recorded correction of the same product matches it. So
  "actually it started even earlier" lists only the new days, no line is counted twice, and a workbook
  already given to the accountant never changes.
- **D4. Each report is a snapshot at the moment it was recorded (my call).** It lists sales and refunds
  issued by `recorded_at`. The instant download and the workbook then always show the same figures. A
  refund of a listed line made later is on the workbook's ordinary **Corrections** sheet as it is today.
- **D5. The download is offered in both places (my call).** After Save, the editor shows a line under the VAT
  field with **Download the report**, as the approved picture shows (a click, not an automatic download that
  could land unseen); the product list's notice carries the same button. The VAT return screen needs no
  change: its existing **Download corrections (XLSX)** gains the fourth sheet. Both downloads take
  `report.export`, as the spec's marked call says.
- **D6. Which lines.** A sale line whose `product_id` is a row's product, on a takeaway order, not an advance
  line, whose sale is an ordinary invoice (not a corrective, a credit, or a full invoice made from a receipt)
  not voided by `recorded_at`, whose own day is from `starts_on` to `recorded_on`, issued by `recorded_at`, at
  a rate other than the row's, and not taken by an earlier correction (D3). Its refunds and other
  correctives, found through `correctivesOf` and issued by `recorded_at`, are listed with their own sign when
  their line has the same product and a rate other than the row's. A voided sale is left out with its
  correctives (my call: the void took its VAT off in full, so there is nothing to correct).
- **D7. The figures per line.** **Price charged** = the line's filed gross (`line_gross`, a divided set
  menu's part included, since that is the amount filed at the dish's rate; the spec's "amount sold for it"
  read this way; a null gross taken as `receiptGrosses` does). **VAT charged** = price charged − `line_total`.
  **VAT at the right rate** = price charged − `baseFromGross(price, right rate)` (`pricing.ts:91-94`, the
  rounding issue itself uses). **Difference** per line; totals add the lines. **Period** column = the
  period of the document's issue date (the return that carried it), labelled as the Corrections sheet does
  (`2026-4T`, or `2026-11` when a month is asked; the instant download uses quarters). **Meal day** = the
  sale's own day (for a refund, its sale's). Qty shows three places, since a weighed product can sell 0.350.
- **D8. Short or overpaid.** The last column reads **VAT short** when the block's total difference is zero or
  more, **VAT overpaid** otherwise, with that block's lines signed the same way; the block's text says which
  and, for overpaid, that the accountant decides whether to ask for the earlier return to be corrected.
- **D9. Stated limits.** An undivided takeaway set menu's own row has no product, so a wrong rate it took
  from its dishes is not listed (rare: every dish's à la carte price zero). A same-day sale issued after
  the recording (a card sale found later by recovery) is not listed (D4).

## Global constraints

- **Nothing is written to `sales`, `sale_lines`, `verifactu_records` or a fiscal outbox.** The only rate write
  is from **today**, through the same `rateFromWrite` (`takeaway-vat-rates.ts:183-207`) an ordinary edit
  uses; the past day lives only in the new table.
- `packages/fiscal-verifactu/src/write-path.e2e.test.ts` and `inmutabilidad` pass **unedited**.
- `apps/dashboard/src/widgets/product-editor.ts` is at 1,986 of its 2,000-line cap
  (`scripts/product-file-size-limits.json:22`): put editor work in `product-editor-vat.ts`. After #4823,
  `product-browser.ts` is at 1,211 of 1,250: put bulk work in `product-takeaway-vat-actions.ts`.
- Name filters: `pnpm --filter <pkg> exec vitest run <file> -t "<name>"` keeps `-t`; `pnpm test <file> -t`
  drops it. Read the `Tests` count, not the exit status.
- Test values: the spec's line (**€16.00 at 10%, filed €1.45; at 21% €2.78; €1.33 short**); the picture's
  whole sheet (3T: one line, 1.33 short; 4T: five lines, price 48.00, charged 4.36, right 8.34, short
  3.98, a refund of −1 at −8.00 included); **three €1.00 lines at 10%, right 21%**: per line 0.09 → 0.17,
  0.24 short in all, where working on the €3.00 total would give 0.27 → 0.52, 0.25; **0.350 kg of cheese,
  €7.00 at 4%, right 10%**: 0.27 → 0.64, 0.37 short; overpaid: €16.00 at 21%, right 10%, 1.33 overpaid.

## Tasks

### Task 1: The table

Files: the new schema file, `packages/db/src/schema/menu/index.ts` (beside `product-takeaway-vat-rates.js` at `:10`), `classification.ts` (`appendOnly(...,
"ledger", ...)`), `packages/db/src/schema/menu/takeaway-vat-corrections.test.ts`, `scripts/write-path-tables.json`
(the table → `packages/menu/src/takeaway-vat-corrections.ts`), `packages/migrations/migrations.manifest.json`,
then `pnpm --filter @waitron/db db:generate` (= `migration-baseline rebuild --set core`). Failing test first:
a row with `starts_on` equal to `recorded_on` is refused naming the CHECK; an unknown product or person is
refused naming its FK; an UPDATE and a DELETE are refused by the append-only triggers. Run:
`pnpm --filter @waitron/db exec vitest run src/schema/menu/takeaway-vat-corrections.test.ts`, then
`pnpm exec vitest run scripts/schema-constraints.test.ts scripts/append-only-triggers.test.ts
scripts/behavioural-triggers.test.ts scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
scripts/starting-migrations.test.ts scripts/append-only-migration-sets.test.ts scripts/write-path-tables.test.ts
scripts/id-columns-are-references.test.ts scripts/column-vocabulary.test.ts` and
`pnpm --filter @waitron/fiscal-verifactu exec vitest run inmutabilidad write-path.e2e`.

### Task 2: Recording a correction

Files: `packages/menu/src/takeaway-vat-corrections.ts` (new), `takeaway-vat-rates.ts`, `index.ts`,
`packages/db/src/activity-kinds.ts` (`product.takeaway_vat_corrected`: subject `product`, data
`{ from, rate, recordingId }`, ids only). `scheduleTakeawayVatRates` gains `{ personId, at }`: a `from`
before `today` (with or without `seen`) writes each product's rate **from today**, then one row per product
and per variant following it (D1) under one `recording_id`, and one activity entry per row; it returns the
`recordingId`, null for a day not in the past. Today with `seen` stays refused; a variant following its
product stays refused (`:257-258`). Failing tests in `packages/menu/src/takeaway-vat-corrections.test.ts`:
after "21% from 15 Sep" on 29 Nov, the product's rows read 10% up to 28 Nov and 21% from 29 Nov
(**fails if the writer wrote from 15 Sep**); the table holds the product and its following variant, not a
variant with its own rate; an activity row exists per table row. Run
`pnpm --filter @waitron/menu exec vitest run src/takeaway-vat-corrections.test.ts src/takeaway-vat-rates.test.ts`.

### Task 3: The route

Files: `apps/server/src/menu-products-routes.ts:132-149`, `packages/shared` (`ProductTakeawayVatRates` gains
optional `recordingId`), `apps/server/src/menu-api.takeaway-vat-correction.test.ts` (new). One product:
today's answer plus `recordingId`; many: 204, or 200 `{ recordingId }` when recorded. Failing tests: a past
day answers 200 with a `recordingId` and the row names the signed-in person and the clock's instant;
`clock.unconfirmed` while the time waits, with no row written; `authorization.not_permitted` without
`menu.manage`; **a takeaway meal of yesterday issued after today's correction keeps yesterday's rate**
(model: `apps/server/src/takeaway-vat-rate-at-issue.test.ts:314`). Run
`pnpm --filter @waitron/server exec vitest run src/menu-api.takeaway-vat-correction.test.ts src/takeaway-vat-rate-at-issue.test.ts`.

### Task 4: The reader, ordinary sales

Files: `apps/server/src/wrong-vat-rates.ts` (new, beside `free-items.ts`); move `receiptGrosses` out of
`transaction-receipt.ts:47-74` into `apps/server/src/filed-grosses.ts` and use it in both; export
`periodLabel` from `packages/reporting/src/vat-corrections.ts:16`. `readWrongVatRates(tx, { recordingId } |
{ year, period })`: blocks (product and variant names as now, the recorder's name as now, rates charged,
the lines of D6–D8). Walk sales by date with `indexed by sales_issued_idx` (`sales.ts:144`; a box keeps no
planner statistics), never one query per line. Failing tests in `apps/server/src/wrong-vat-rates.test.ts`
(real sales issued through the issue path, as `takeaway-vat-rate-at-issue.test.ts` does): the €16.00 line;
the three €1.00 lines total 0.24 short (**0.25 means it rounded on the total**); the 0.350 kg line; an
eaten-in line of the product at 10% is not listed; a line before `starts_on` is not listed; a line issued
after `recorded_at` is not listed; the overpaid case. Run
`pnpm --filter @waitron/server exec vitest run src/wrong-vat-rates.test.ts src/transaction-receipt-api.test.ts`.

### Task 5: The reader, refunds, voids and overlaps

Same files. Failing tests: a refund of a listed line appears signed with its corrected invoice (the picture's
−8.00 row); a receipt made into a full invoice is counted once; a voided sale is left out; a variant's lines
sit in their own block; a second correction from an earlier day lists only the new days (D3); a refund made
after the recording is not on it and the report reads the same before and after (D4); a divided takeaway
set menu's dish row counts at its filed gross. Run as Task 4, plus `pnpm exec vitest run
scripts/corrective-sums.test.ts`.

### Task 6: The sheet and the downloads

Files: `xlsx-workbook.ts` (a bold text cell: one more font and style), `corrections-report.ts`,
`i18n/corrections-report.ts` (EN **Wrong VAT rates**, ES **Tipos de IVA erróneos**; block words and the
eleven column headings in both), `report-api.ts` (the workbook adds the sheet for corrections recorded in
the asked period; new `GET /management-api/reports/wrong-vat-rates?recording=<id>`, `report.export`; an
unknown or malformed id answers `management.request_invalid { field: "recording" }`, no new code). Layout as
picture 2: bold title, plain lines, the table, a bold total row per period; no corrections reads "No wrong
VAT rates recorded in this period". Failing tests (read cells with `apps/server/src/testing/xlsx-rows.ts`):
the picture's sheet cell for cell; the workbook's sheet names in EN and ES; the bold style on title and
totals; 403 without `report.export`. Run `pnpm --filter @waitron/server exec vitest run
src/corrections-report.test.ts src/i18n/corrections-report.test.ts src/xlsx-workbook.test.ts
src/report-api.corrections.test.ts`, then `pnpm exec vitest run scripts/english-only.test.ts
scripts/errors-reachable.test.ts scripts/alert-codes.test.ts`.

### Task 7: The window and the editor

Files: `takeaway-vat-change-dialog.ts`, `product-editor-vat.ts`, `apps/dashboard/src/api/catalog-api.ts`
and `reporting-api.ts` (`downloadWrongVatRates(recordingId)`), `i18n/strings.ts` (EN and ES), tests in
`takeaway-vat-change-dialog.test.ts`, its `.a11y` and `.unsaved` siblings, and
`apps/dashboard/src/widgets/product-editor.takeaway-vat-correction.test.ts` (new). See **The form** below.
Failing tests: with today 29 Nov, choosing 15 Sep shows the note and Save sends it (**fails if the dialog
still refuses a past day**); today is still refused in the editor; after the answer, the line and
**Download the report** appear and pressing it requests that `recordingId`; a refusal of the download shows
its code's words on that line. Run `pnpm --filter @waitron/dashboard exec vitest run
src/widgets/takeaway-vat-change-dialog src/widgets/product-editor.takeaway-vat-correction.test.ts`.

### Task 8: Many products at once (needs #4823 on `main`)

Files: `product-takeaway-vat-actions.ts` (#4823), `product-list-action-feedback.ts`. The list's dialog gets
`today` too, so a past day there records one correction per product (C3 already leaves variants with their
own rate alone and names them); the saved notice adds the D2 sentence and a **Download the report** button in
`wt-toast`'s `action` slot, and stays until closed. Failing test in `product-browser.test.ts`: a past day for
two selected products sends one request and the notice's button downloads its `recordingId`. Run
`pnpm --filter @waitron/dashboard exec vitest run src/widgets/product-browser.test.ts src/widgets/product-browser.a11y.test.ts`
and `pnpm exec vitest run scripts/product-file-size.test.ts`.

### Task 9: Guides, backlog, docs

- `apps/server/src/guide/en/products.md` `{#vat}` (line 43) and its Spanish twin: one short paragraph: choose
  a day before today to record that the rate was wrong; sales from today take the right rate; download the
  report for your accountant. `apps/server/src/guide/en/invoices.md` `{#vat-return}` (line 46) and twin: one
  sentence for the **Wrong VAT rates** sheet.
- Delete "A report for the accountant: wrong VAT rates" from `docs/backlog.md:342-346` and
  `docs/backlog/fiscal.md:966-981`; repoint `fiscal.md:905` (if #4823 has not removed it) and the spec's
  pointers to the spec.
- Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts` and `pnpm exec vitest run
  scripts/guide-links.test.ts scripts/claude-md-pointers.test.ts`.

## The form (design-system.md → Forms)

- **Rate** and **From** stay as they are. A From day before today is accepted; today, in the editor only,
  is refused under the field: "Today's rate is the one above. Choose an earlier or a later day." The bottom
  message, the first-press rule and the disabled-until-changed **Save** stay as the dialog does them
  (`FormFeedback`, `saveActionState`).
- **The note** appears between the fields and the buttons while a rate and a day before today are chosen,
  with the spec's words. Draw it with `wt-banner` in its `info` tone and no action (the existing panel with a
  coloured leading edge, `design-system.md:1080`), and open picture 1 to compare. If it does not look like the
  frame, say so to the watcher rather than painting a new panel.
- **Save** keeps its name. Server refusals go where the dialog already puts them: `takeawayVatFrom` under
  From, `clock.unconfirmed` as the bottom message with its existing words.
- **After saving** the dialog closes and a line appears under the VAT field: "Recorded: 21% from 15 Sep 2026.
  The report for your accountant is also in the corrections workbook on the VAT return screen." with a
  secondary **Download the report** button, busy while it downloads; a refusal goes on that line in its
  code's words. The line stays until the editor is reopened.

## Risks

- **Could a filing go wrong? It must not, and here is why.** The past day is written only into the new table.
  The product's rate is written from today with the existing writer (`takeaway-vat-rates.ts:183-207`), as an
  ordinary edit is; issue reads each product's rates on the meal's day (`apps/server/src/line-vat-rates.ts:94-110`),
  so meals of earlier days keep the rate they were charged. Task 3's test proves it, and the golden huella and
  `inmutabilidad` suites run unedited. If an implementer wrote from the past day instead, unissued earlier
  meals would be re-rated: Task 2's first assertion fails then.
- **Wrong figures for the accountant** (not a filing): the D6 and D7 cases each have a test; D9's limits are
  stated.
- **The race with C3 (#4823).** Both change `takeaway-vat-change-dialog.ts` (C3 adds `message`),
  `takeaway-vat-rates.ts`, the products guide and `docs/backlog/fiscal.md`. Start after #4823 lands; if it is
  still open when Task 1 starts, Tasks 1–7 can go ahead and Task 8 waits.
- **Core's starting migration** is rebuilt by other open PRs too: rebuild again after each rebase, never by
  hand.
