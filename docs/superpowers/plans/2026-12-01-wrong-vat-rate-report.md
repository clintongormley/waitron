# A wrong takeaway VAT rate: the correction report for the accountant (A1659) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Every implementer is `subagent_type: "implementer"`.

**Spec:** [2026-11-30-wrong-vat-rate-report-design.md](../specs/2026-11-30-wrong-vat-rate-report-design.md).
**Approved by the owner 2026-11-30 08:47** (picker "Approve, keep a record (Recommended)": each correction
stored, the sheet downloads at once and appears in the quarterly corrections workbook, one small new table,
venues reset). Recorded in `~/waitron-campaign-l/questions.md:1343`, the watcher's relay; its words "your
marked calls stand as shown" are the watcher's, not the owner's. Pictures: `~/waitron-campaign-shared/desk/wrong-vat-rate/1-change-window.png` and
`2-accountant-sheet.png`. Read on `main` at `a136193739`; every statement about the code below was read
there, not run. A fresh read of it (1606f1e033) is folded in.

**Cleared by the watcher 2026-12-01 02:38 with changes** (`~/waitron-campaign-l/questions.md`, heading
"WATCHER 2026-12-01 02:38 — A1659"), inside the owner's approved design. Its answers:

1. **Set menus whose price was not divided (D9): changed.** Do not leave the product blank: work out its
   share of the set menu's filed price by the dishes' weights. "Check by hand" only where the weights cannot
   be read, and the row says so. D9 below is rewritten to this.
2. **Late lines (D4): agreed.** Later lines and refunds go on the next period's sheet; the instant download
   stays as it was saved.
3. **A correction saved with the wrong right rate cannot be put right later (D2, D3): agreed**, as a stated
   limit.
4. **A divided set menu's dish counts at its filed amount (D7): agreed** (VAT was filed at the wrong rate on
   that whole amount). Task 9 corrects the design's wording to match.

## What a manager gets

A manager finds that a product's takeaway VAT rate has been wrong since a day in the past. In the product
editor they choose **Change from…**, pick the right rate and that earlier day, and save. Sales from today
take the right rate. Waitron keeps a record of the correction and offers **Download the report** at once: a
spreadsheet listing every takeaway sale of that product charged another rate since that day, with the VAT
difference on each line. The same sheet, **Wrong VAT rates**, is the fourth sheet of the corrections
workbook the accountant already downloads from the VAT return screen, for the quarter (or month) in which
the correction was recorded; later periods' workbooks carry anything about it that turns up afterwards. From
the product list, the same earlier day records one correction per product.

**Not done:** nothing filed changes. No corrective invoice, no record to AEAT, no change to any ticket or
invoice, and the modelo 303 file's figures stay as they are; the accountant decides what to file. No
dine-in correction (the dine-in rate is Waitron's), and customers are never charged the difference.

## Should this exist, and the simplest alternative

The owner asked for it (spec, "What the owner asked for") and chose the record over "download only" because a
lost file would leave VAT undeclared with no way to make it again. The simplest version of that choice is
one append-only table and one reader shared by the instant download and the workbook. **True size**
(estimates): production +800/−20, tests +1,500, guides +12, docs −25, and generated files of about 120–150
lines (core's rebuild rewrites `packages/db/drizzle/0000_baseline.sql`, `meta/0000_snapshot.json` and
`meta/_journal.json`). **Two PRs, nine tasks** (the watcher, 2026-12-01 02:38). **PR A = Tasks 1–7**, first
line: **"Resets every venue: a record of wrong takeaway VAT rates and the accountant's report of them
(A1659)"**; if it runs long, it splits again between Tasks 4 and 5. **PR B = Tasks 8–9**, after C3 (#4823)
lands. PR A lands after any other open PR that rebuilds core's starting migration (on a rebase conflict: take
main's copy with `git checkout --ours`, rerun the rebuild). Lane L; migrations are a risk trigger, so the
full review path with two Codex angles; **the owner lands both.**

## What the code does today (the facts this plan builds on)

- **A dated rate.** `scheduleTakeawayVatRates` writes "from day D, rate R" for one or many products
  (`packages/menu/src/takeaway-vat-rates.ts:239-283`), **refuses a day before today** at `:251-252`, refuses
  a variant following its product at `:257-258`, and compares `seen` with the row starting on `from` at
  `:259`. It reads products through `readLiveProductRows`, which refuses a deleted product or a variant of
  one (`packages/menu/src/required-product-rows.ts:51-58`). The row write is `rateFromWrite` (`:183-207`).
  The route is `PUT /management-api/products/takeaway-vat` (`apps/server/src/menu-products-routes.ts:132-149`);
  `takeawayVatDay` refuses `clock.unconfirmed` while the box waits for its time
  (`apps/server/src/takeaway-vat-day.ts:11-18`). Permission `menu.manage` (`apps/server/src/menu-api.ts:99`);
  `gated` hands the work the signed-in person's id (`apps/server/src/content-translations-api.ts:23-27`).
- **The window.** `dashboard-takeaway-vat-change-dialog` refuses a From day before `earliest`
  (`apps/dashboard/src/widgets/takeaway-vat-change-dialog.ts:169-174`) and draws `note` as a plain paragraph
  (`:307`). The editor passes `earliest` = tomorrow (`apps/dashboard/src/widgets/product-editor-vat.ts:305`)
  and sends `seen` (`:248`). C3 (#4823) reuses the dialog from the product list with `earliest` = today and
  fills `note` with "a change already set for that day is replaced, later changes stay" and the names of
  variants keeping their own rate (`product-takeaway-vat-actions.ts`, `#note`, in #4823's diff).
- **Which day a sale is priced on.** Issue prices a meal on its own day when that is before the issue day,
  else on the issue day (`apps/server/src/issue-moment.ts:47-50`), so today's sales take today's rate and a
  meal of an earlier day issued later takes that earlier day's rate.
- **A sold line.** `sale_lines` keeps `product_id` (a variant line names the variant, `parent_product_id`
  its product), `vat_rate` in basis points, `line_total` (net), `line_gross` (with VAT) and, on a divided
  takeaway set menu, `set_menu_part` (`packages/db/src/schema/sales.ts:286-328`). The issue path fills both
  ids (`apps/server/src/issuance-pass.ts:56-61`); a corrective's line copies them
  (`packages/core/src/sale-line-rows.ts:86-87`). A correction may file lines without a gross
  (`packages/core/src/record-correction.ts:511-513` accepts them, `apps/server/src/corrective-lines-in-part.ts:38`
  skips them); the receipt then takes a row's gross from the filed VAT band (`receiptGrosses`,
  `apps/server/src/transaction-receipt.ts:47-74`). The filed VAT is per rate on the invoice
  (`sales.vat_breakdown`, `sales.ts:91-94`); each line's net is rounded and one cent moved so the band adds
  up (`rateLines`, `packages/menu/src/pricing.ts:225-266`). Eaten in or taken away is
  `working_orders.dining` (`packages/db/src/schema/orders.ts:121`). A sale's own day is `supply_day`, else
  its issue date (`ownDay`, `packages/reporting/src/vat-movements.ts:46-48`). `issued_at` is stored as
  `toISOString()` (`packages/core/src/record-sale.ts:317`).
- **Set menus.** A takeaway set menu's price is divided between its weighted dishes only when their rates
  that day differ; otherwise the set menu's own row takes that one rate whole
  (`shareSetMenus`, `pricing.ts:363-365`). A divided dish row's `line_gross` includes its share, and
  `set_menu_part` says how much (`sales.ts:324-327`); that gross is the base filed at the dish's rate
  (`pricing.ts:232`). Each filed row is linked to the working lines it stands for in `sale_line_dishes`
  (`packages/db/src/schema/sale-line-dishes.ts:7-28`, written by `linkSaleDishes`,
  `apps/server/src/order-portions.ts:338-356`), and a dish's working line names its set menu's
  (`working_order_lines.set_menu_line_id`, `orders.ts:345`).
- **Correctives.** A reader of a sale's correctives goes through `correctivesOf`
  (`packages/db/src/correctives-of.ts:19-33`): it leaves out a replacement and the credit and full invoice
  made from a receipt, and takes in their refunds.
- **Which period a VAT movement belongs to.** The VAT return counts a movement by its belongs-to day
  (`packages/reporting/src/vat-return.ts:32`), and the Corrections sheet labels its rows by it
  (`packages/reporting/src/vat-corrections.ts:61`); for a corrective that is its root sale's own day.
- **The workbook.** `GET /management-api/reports/corrections?year&period` (`apps/server/src/report-api.ts:332-354`),
  permission `report.export` (`:79`), language from the venue (`:349`). Sheets built in
  `apps/server/src/corrections-report.ts:53-57`; words EN **Summary / Corrections / Given free**, ES
  **Resumen / Correcciones** and the Given-free twin, in `apps/server/src/i18n/corrections-report.ts`.
  Cells from `apps/server/src/xlsx-workbook.ts`, which has no bold style yet (`:9`). The dashboard's button is
  on the VAT return screen (`apps/dashboard/src/screens/vat-return-screen.ts:174-186, 253-257`). The app
  passes `report.export` to a screen as `canExport` (`apps/dashboard/src/dashboard-app.ts:3713`).
- **Activity log:** kinds in `packages/db/src/activity-kinds.ts` (`product.deleted` at `:33`, `:223`),
  written through `recordActivity` (`packages/db/src/activity-log.ts:30`).
- **Classification:** `product_takeaway_vat_rates` is `state` in core's list
  (`packages/db/src/classification.ts:123`); `sales` and `sale_lines` are append-only `ledger` (`:35-36`).

## Decisions (the spec's "Left to the plan")

- **D1. The record (my call: a `ledger` table in core's set, append-only).** `takeaway_vat_corrections`, in
  `packages/db/src/schema/menu/takeaway-vat-corrections.ts`: `id`; `recording_id` (shared by every row one
  Save writes, so one download covers them); `recording_seq` (the order Saves were made in, one more than
  the last, shared by a recording's rows; added in the review round of 2026-12-01, since the box's clock can
  repeat an instant or go back); `product_id` (FK `products`, restrict); `starts_on` (day); `rate`
  (basis points, CHECK 0–10000); `recorded_on` (the venue's day it was saved); `recorded_at` (the clock
  instant, `toISOString()`, the spelling of `sales.issued_at`, so the two compare as text); `recorded_by` (FK
  `persons`, restrict); CHECK `starts_on < recorded_on`; an index on `recorded_on` and a
  unique index on `(product_id, recording_seq)`. Why: it is something that happened, keyed by who and when, like
  `activity_log`; core's set because its product table is core's; append-only because of D2. **One row per
  product it covers:** the product, plus **every variant of it without rows of its own, deleted or not**,
  read straight from `products` and `product_takeaway_vat_rates` (never `readLiveProductRows`, which refuses
  deleted ones). So the reader only matches `sale_lines.product_id`, and a variant later given its own rate
  cannot change an old report.
- **D2. A correction recorded by mistake is not removed (my call).** A correction is a real event, like a
  ticket; the sheet says who recorded it and when, and the manager tells the accountant. Removal would need a
  list of corrections on the product, a route, a refusal and a rule for workbooks already handed over, all for
  a rare slip. **Stated limit:** a correction saved with the wrong right rate cannot be put right by saving
  another one, since the first keeps its lines (D3). Recommended: accept it (question 3).
- **D3. Overlapping corrections of one product: the earlier-recorded one keeps the line (my call).** A line
  goes on a correction only if no earlier-recorded correction of the same product **matches** it. Earlier
  means a lower `recording_seq`, never an earlier `recorded_at`. Matches
  means meeting all of that correction's D6 conditions: same product, takeaway, its own day within that
  correction's `starts_on` to `recorded_on`, and a rate other than its right rate. That correction's
  `recorded_at` cut-off does **not** decide whether it owns the line, only on which sheet the line appears
  (D4). With the cut-off as a condition of owning, a line issued after the first correction would move to a
  second one recorded later, and a sheet already handed over would lose it. So no line is counted twice and
  "actually it started even earlier" lists only the new days. **Alternative, for the watcher:** a later
  correction re-lists overlapping lines with the difference from the earlier correction's rate, which lets a
  wrong right rate be put right.
- **D4. When a line shows (my call).** The **instant download** is frozen at `recorded_at`: the lines and their
  refunds issued by then. A **period's sheet** lists (a) each correction recorded in that period, frozen as
  above, and (b) under every correction recorded on or before that period's last day, headed "Found since it
  was recorded": lines it owns issued in that period after `recorded_at` (a meal of an earlier day issued
  later, such as a card sale found by recovery), and refunds and voids issued in that period of lines it
  already listed. Everything a finished period's sheet lists was issued before its end, so a sheet already
  handed over never changes. Today's own sales are not a gap: they take the new rate (`issue-moment.ts:47-50`).
- **D5. The download is offered in both places (my call).** After Save, the editor shows a line with
  **Download the report**, as the approved picture shows (a click, not an automatic download that could land
  unseen); the product list's notice carries the same button. The VAT return screen needs no change: its
  **Download corrections (XLSX)** gains the fourth sheet. Both downloads take `report.export`, as the spec's
  marked call says. **The button is hidden from a person without `report.export`,** whose line names the
  corrections workbook instead: a button that can only be refused would send them to somebody else
  (CLAUDE.md §3, refusals).
- **D6. Which lines.** A sale line whose `product_id` is a row's product, on a takeaway order, not an advance
  line, with a gross other than 0.00, whose sale is an ordinary invoice (not a corrective, a credit, or a full
  invoice made from a receipt), whose own day is from `starts_on` to `recorded_on`, at a rate other than the
  row's, and owned by this correction (D3). Its refunds and other correctives, found through `correctivesOf`,
  are listed with their own sign when their line has the same product and a rate other than the row's. A
  sale voided by `recorded_at` is left out with its correctives (my call: the void took all its VAT off); a
  void after that is a minus row in the period of the void (D4 b).
- **D7. The figures per line.** **Price charged** = the line's filed gross (`line_gross`; a null gross taken as
  `receiptGrosses` does, which moves to `apps/server/src/filed-grosses.ts` so both use it). On a divided set
  menu's dish this includes its share of the set menu's price, because that is the base filed at the dish's
  rate (`sales.ts:324-327`, `pricing.ts:232`). **This departs from the design's wording** "the amount sold
  for it", which the code defines as `line_gross − set_menu_part`: that amount leaves out the share whose VAT
  was filed at the wrong rate (question 4). **VAT charged** = price charged − `line_total`. **VAT at the right
  rate** = price charged − `baseFromGross(price, right rate)` (`pricing.ts:91-94`, the rounding issue uses).
  **Difference** per line; totals add the lines. **Period** = the period of the root sale's own day, as the
  VAT return and the Corrections sheet place it, labelled as that sheet does: `2026-4T`, or `2026-11` when a
  month is asked; the instant download uses quarters. (The picture's "3T 2026" becomes "2026-3T" to match the
  sheet beside it.) **Meal day** = the root sale's own day. Qty shows three places (a weighed product sells
  0.350).
- **D8. Short or overpaid.** The last column reads **VAT short** when the block's total difference is zero or
  more, **VAT overpaid** otherwise, with the block's lines signed that way; for overpaid, the block says the
  accountant decides whether to ask for the earlier return to be corrected.
- **D9. Undivided set menus: the product's share worked out by weight (the watcher's answer to question 1).**
  Taken away, a set menu whose dishes all had one rate that day files its whole price on its own row at that
  rate (`pricing.ts:363-365`), and the dish rows carry only their own surcharges, usually 0.00. A wine wrongly
  at 10% in a menu of 10% food is exactly that case. The reader finds a dish row of the product with no
  `set_menu_part`, follows `sale_line_dishes` to its working line, that line's `set_menu_line_id`, and back
  through `sale_line_dishes` to the set menu's filed row; when that row's rate is not the right rate, it reads
  the weights of that set menu's dishes on that order as `readLineVatRates` does (each working line's
  `a_la_carte_unit_price`, `apps/server/src/stored-order-lines.ts:133-160`) and divides the set menu's filed
  gross between them with `shareByWeight`, as `shareSetMenus` does (`pricing.ts:374`). The product's share is
  its **price charged** for D7's figures (VAT charged = share − `baseFromGross(share, rate charged)`), and the
  row names the set menu ("share of Menú del día"). **Check by hand** only where a weight cannot be read (a
  dish's working line with no à la carte price): period, meal day, invoice, the set menu's name and its
  price, no worked-out VAT, and the row says the weights could not be read. Zero-price dish rows are never
  listed as lines on their own.
- **D9a. The set menu's filed row is found by name (watcher, 2026-12-01 06:25).** D9's way back does not
  exist: on a real takeaway Lunch menu sale only the three dish rows have `sale_line_dishes` links; the filed
  set-menu row has none, and its `product_id`, `menu_id` and `menu_version_id` are null (the build's dump of
  that sale's `sale_lines` joined to `sale_line_dishes` and `working_order_lines`). So the reader takes the
  filed `set_menu` rows of the same sale with the set menu's name and no `set_menu_part`, and uses them only
  when they agree on the price per menu and the rate, the price splitting evenly per menu; anything else is
  **check by hand** with the sale listed. A give-back of such a set-menu row is listed as check by hand.
  No issue-time link is added (it would touch every sale and the kitchen and portion readers). "Agree"
  rather than "exactly one row": two identical menus on one bill file as two rows (the watcher's ruling,
  2026-12-01 07:43: "keep the widening"). Check by hand where a weight cannot be read is not built: issue refuses a weighed dish
  with no price (`apps/server/src/line-vat-rates.ts:66-67`).
- **D11. A correction is asked for explicitly (watcher, 2026-12-01 04:55).** The request carries
  `correction: true`; without it a day before today is refused as before. With it, a day on or after today
  is refused with the same day error. Why: D2 makes a correction permanent, and a page loaded before the
  venue's midnight and saved after it would otherwise record yesterday as a correction by its date alone.
  A Save sent again whose products (with their following variants), `starts_on` and rate match a recording
  already saved that venue day is answered with that recording's id and writes nothing (review round,
  2026-12-01): a retry after a lost answer would otherwise add a second permanent block.
- **D10. Stated limits.** A deleted product cannot be corrected (`required-product-rows.ts:51-58`); its
  variants are covered only through it. A correction saved with the wrong right rate stays (D2).

## Global constraints

- **Nothing is written to `sales`, `sale_lines`, `verifactu_records` or a fiscal outbox.** The only rate write
  is from **today**, through the `rateFromWrite` (`takeaway-vat-rates.ts:183-207`) an ordinary edit uses; the
  past day lives only in the new table.
- `packages/fiscal-verifactu/src/write-path.e2e.test.ts` and `inmutabilidad` pass **unedited**.
- `apps/dashboard/src/widgets/product-editor.ts` is at 1,986 of its 2,000-line cap
  (`scripts/product-file-size-limits.json:22`): it gains only the `canExport` property and its hand-on (about
  3 lines); the rest goes in `product-editor-vat.ts`. After #4823, `product-browser.ts` is at 1,211 of 1,250:
  bulk work goes in `product-takeaway-vat-actions.ts`.
- Name filters: `pnpm --filter <pkg> exec vitest run <file> -t "<name>"` keeps `-t`; `pnpm test <file> -t`
  drops it. Read the `Tests` count, not the exit status.
- **Test values.** The spec's line (**€16.00 at 10%, filed €1.45; at 21% €2.78; €1.33 short**). The picture's
  whole sheet (3T: one line, 1.33 short; 4T: five lines, price 48.00, charged 4.36, right 8.34, short 3.98,
  a refund of −1 at −8.00 included). **Three €1.00 lines at 10%, right 21%, on three separate invoices**
  (issue merges identical rows): 0.09 → 0.17 each, 0.24 short. **Two €1.00 rows of the product on one invoice,
  with different options**, right 21%: 0.17 + 0.17 = 0.34 at the right rate per line, where the €2.00 on the
  invoice would give 0.35. **0.350 kg of cheese, €7.00 at 4%, right 10%:** 0.27 → 0.64, 0.37 short.
  **Overpaid:** €16.00 at 21%, right 10%, 1.33 overpaid. **Undivided set menu:** a €14.00 menu of 10% food
  with the corrected wine, its share worked out by the dishes' weights; the same menu with a dish whose
  weight cannot be read, listed as check by hand.

## Tasks

### Task 1: The table

Files: the new schema file, `packages/db/src/schema/menu/index.ts` (beside `product-takeaway-vat-rates.js` at
`:10`), `classification.ts` (`appendOnly(..., "ledger", ...)`), `packages/db/src/schema/menu/takeaway-vat-corrections.test.ts`,
`scripts/write-path-tables.json` (the table → `packages/menu/src/takeaway-vat-corrections.ts`),
`packages/migrations/migrations.manifest.json`, then `pnpm --filter @waitron/db db:generate`
(= `migration-baseline rebuild --set core`). Failing test first: a row with `starts_on` equal to
`recorded_on` is refused naming the CHECK; an unknown product or person is refused naming its FK; an UPDATE
and a DELETE are refused by the append-only triggers. Run
`pnpm --filter @waitron/db exec vitest run src/schema/menu/takeaway-vat-corrections.test.ts`, then
`pnpm exec vitest run scripts/schema-constraints.test.ts scripts/append-only-triggers.test.ts
scripts/behavioural-triggers.test.ts scripts/classification-complete.test.ts scripts/two-file-foreign-keys.test.ts
scripts/starting-migrations.test.ts scripts/append-only-migration-sets.test.ts scripts/write-path-tables.test.ts
scripts/id-columns-are-references.test.ts scripts/column-vocabulary.test.ts`,
`pnpm --filter @waitron/composition exec vitest run src/composition.test.ts` and
`pnpm --filter @waitron/fiscal-verifactu exec vitest run inmutabilidad write-path.e2e`.

### Task 2: Recording a correction

Files: `packages/menu/src/takeaway-vat-corrections.ts` (new), `takeaway-vat-rates.ts`, `index.ts`,
`packages/db/src/activity-kinds.ts` (`product.takeaway_vat_corrected`: subject `product`, data
`{ from, rate, recordingId }`, ids only). (Review round, 2026-12-01: this became its own function,
`correctTakeawayVatRate`, and `scheduleTakeawayVatRates` kept its earlier contract.) `scheduleTakeawayVatRates` gains `{ personId, at }`: a `from`
before `today` writes each product's rate **from today**, then one row per product and per variant D1 names,
under one `recording_id`, and one activity entry per row; it returns the `recordingId`, null for a day not in
the past. **`seen` with a past day:** `seen` guards the row starting on `from` (`:259`), but a past day's
write lands on today, so with a past `from` it is not compared; today with `seen` stays refused, and a
variant following its product stays refused (`:257-258`). Failing tests in
`packages/menu/src/takeaway-vat-corrections.test.ts`: after "21% from 15 Sep" on 29 Nov, the rows read 10% up
to 28 Nov and 21% from 29 Nov (**fails if the writer wrote from 15 Sep**); a past `from` equal to an existing
row's start (the rate changed on 1 Oct, corrected "from 1 Oct") is saved and leaves that row as it was; the
table holds the product, a following variant and a deleted following variant, and not a variant with its own
rate; one activity row per table row. Run
`pnpm --filter @waitron/menu exec vitest run src/takeaway-vat-corrections.test.ts src/takeaway-vat-rates.test.ts`.

### Task 3: The route

Files: `apps/server/src/menu-products-routes.ts:132-149`, `packages/shared` (`ProductTakeawayVatRates` gains
optional `recordingId`), `apps/server/src/menu-api.takeaway-vat-correction.test.ts` (new). One product:
today's answer plus `recordingId`; many: 204, or 200 `{ recordingId }` when recorded. Failing tests: a past
day with `correction: true` answers 200 with a `recordingId` and the row names the signed-in person and the clock's instant; **a
takeaway meal of yesterday issued after today's correction keeps yesterday's rate** (model:
`apps/server/src/takeaway-vat-rate-at-issue.test.ts:314`). Run
`pnpm --filter @waitron/server exec vitest run src/menu-api.takeaway-vat-correction.test.ts src/takeaway-vat-rate-at-issue.test.ts`.

### Task 4: The reader, ordinary sales

Files: `apps/server/src/wrong-vat-rates.ts` (new, beside `free-items.ts`); `receiptGrosses` moved from
`transaction-receipt.ts:47-74` to `apps/server/src/filed-grosses.ts` and used by both; `periodLabel` exported
from `packages/reporting/src/vat-corrections.ts:16`. `readWrongVatRates(tx, { recordingId } | { year,
period })`: blocks (product and variant names as now, the recorder's name as now, rates charged, the lines
of D6–D8). Walk sales by date with `indexed by sales_issued_idx` (`sales.ts:144`; a box keeps no planner
statistics), never one query per line. Failing tests in `apps/server/src/wrong-vat-rates.test.ts` (real
sales through the issue path, as `takeaway-vat-rate-at-issue.test.ts` does): the €16.00 line; the three
separate €1.00 invoices; the two rows on one invoice (**0.35 means it rounded per invoice**); the 0.350 kg
line; an eaten-in line of the product at 10% is not listed; a line before `starts_on` is not; a 0.00 line is
not; the overpaid case. Run `pnpm --filter @waitron/server exec vitest run src/wrong-vat-rates.test.ts
src/transaction-receipt-api.test.ts`.

### Task 5: The reader, refunds, voids, overlaps and set menus

Same files. Failing tests: a refund of a listed line appears signed with its corrected invoice (the picture's
−8.00 row); a receipt made into a full invoice is counted once; a sale voided before the recording is left
out; a variant's lines sit in their own block; a second correction from an earlier day lists only the new
days, and a line issued between the two recordings stays with the first (D3); a divided set menu's dish row
counts at its filed gross; the undivided €14.00 menu lists the wine at its share by weight with its
difference; the same menu with a dish whose weight cannot be read appears as a check-by-hand row with no
difference.
Run as Task 4, plus `pnpm exec vitest run scripts/corrective-sums.test.ts`.

### Task 6: Late lines and periods

Same files. The period form returns, per D4, the corrections recorded in the period and, under earlier ones,
"Found since it was recorded". Failing tests: a recovered card sale of a day in the window issued the next
quarter appears only in that quarter's sheet, under the first correction; a refund and a void of a listed
line issued the next quarter appear there as minus rows; the instant download reads the same before and
after both; **the earlier quarter's sheet reads the same before and after** (fails if a sheet already handed
over changes); a refund's Period is its root sale's. Run as Task 4.

### Task 7: The sheet and the downloads

Files: `xlsx-workbook.ts` (a bold text cell: one more font and style), `corrections-report.ts`,
`i18n/corrections-report.ts` (EN **Wrong VAT rates**, ES **Tipos de IVA erróneos**; block words, "check by
hand", "Found since it was recorded" and the eleven column headings in both), `report-api.ts` (the workbook
adds the sheet; new `GET /management-api/reports/wrong-vat-rates?recording=<id>`, `report.export`; an unknown
or malformed id answers `management.request_invalid { field: "recording" }`, no new code). Layout as picture
2: bold title, plain lines, the table, a bold total row per period; nothing to list reads "No wrong VAT rates
recorded in this period". Failing tests (cells read with `apps/server/src/testing/xlsx-rows.ts`): the
picture's sheet cell for cell; the sheet names in EN and ES; the bold style on title and totals; 403 without
`report.export`. Run `pnpm --filter @waitron/server exec vitest run src/corrections-report.test.ts
src/i18n/corrections-report.test.ts src/xlsx-workbook.test.ts src/report-api.corrections.test.ts`, then
`pnpm exec vitest run scripts/english-only.test.ts scripts/errors-reachable.test.ts scripts/alert-codes.test.ts`.

### Task 8: The window, the editor and the list

Files: `takeaway-vat-change-dialog.ts`, `product-editor-vat.ts`, `product-editor.ts` (`canExport` only),
`product-editor-dialog.ts` and the screens hosting it (`canExport` from `dashboard-app.ts`, as at `:3713`),
`apps/dashboard/src/api/catalog-api.ts` and `reporting-api.ts` (`downloadWrongVatRates(recordingId)`),
`i18n/strings.ts` (EN and ES); after #4823, `product-takeaway-vat-actions.ts` and
`product-list-action-feedback.ts`. See **The form**. The dialog draws the past-day note as **its own element,
separate from `note`**. In the list, when the day is before today, C3's same-day sentence gives way to the
past-day note, and the names of variants keeping their own rate stay. Failing tests: with today 29 Nov,
choosing 15 Sep shows the note and Save sends it with `correction: true` (D11) (**fails if the dialog still refuses a past day**); today is
still refused in the editor; with a change already scheduled for 1 Jan the note reads "until 1 Jan 2027";
after the answer, the line and **Download the report** appear and pressing it requests that `recordingId`;
without `canExport` the line names the workbook and no button is drawn; in the list, a future day keeps C3's
note, a past day shows the past-day note plus the own-rate names, one request records two products, and the
notice's button downloads its `recordingId`. Run `pnpm --filter @waitron/dashboard exec vitest run
src/widgets/takeaway-vat-change-dialog src/widgets/product-editor.takeaway-vat-correction.test.ts
src/widgets/product-browser.test.ts src/widgets/product-browser.a11y.test.ts` and `pnpm exec vitest run
scripts/product-file-size.test.ts`.

### Task 9: Guides, backlog, docs

- `apps/server/src/guide/en/products.md` `{#vat}` (line 43) and its Spanish twin: one short paragraph: choose
  a day before today to record that the rate was wrong; sales from today take the right rate; download the
  report for your accountant. `apps/server/src/guide/en/invoices.md` `{#vat-return}` (line 46) and twin: one
  sentence for the **Wrong VAT rates** sheet.
- In the spec, correct "counts at the amount sold for it" (`2026-11-30-wrong-vat-rate-report-design.md:85`)
  to D7's filed amount, its share included.
- Delete "A report for the accountant: wrong VAT rates" from `docs/backlog.md:342-346` and
  `docs/backlog/fiscal.md:966-981`; repoint `fiscal.md:905` (if #4823 has not removed it) and the spec's
  pointers to the spec.
- Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts` and `pnpm exec vitest run
  scripts/guide-links.test.ts scripts/claude-md-pointers.test.ts`.

## The form (design-system.md → Forms)

- **Rate** and **From** stay as they are. A From day before today is accepted; today, in the editor only, is
  refused under the field: "Today's rate is the one above. Choose an earlier or a later day." The bottom
  message, the first-press rule and the disabled-until-changed **Save** stay as the dialog does them
  (`FormFeedback`, `saveActionState`).
- **The note** appears between the fields and the buttons while a rate and a day before today are chosen,
  with the spec's words; with a later change already scheduled, "Sales from today take 21% until 1 Jan
  2027." Draw it with `wt-banner` in its `info` tone and no action (the existing panel with a coloured
  leading edge, `design-system.md:1080`), and open picture 1 to compare. If it does not look like the frame,
  say so to the watcher rather than painting a new panel.
- **Save** keeps its name. Server refusals go where the dialog already puts them: `takeawayVatFrom` under From,
  `clock.unconfirmed` as the bottom message with its existing words.
- **After saving** the dialog closes and a line appears under the VAT field: "Recorded: 21% from 15 Sep 2026.
  The report for your accountant is also in the corrections workbook on the VAT return screen.", with a
  secondary **Download the report** button for a person holding `report.export`, busy while it downloads; a
  refusal goes on that line in its code's words. The line stays until the editor is reopened. In the list,
  the notice carries the same words and button and stays until closed.

## Risks

- **Could a filing go wrong? It must not, and here is why.** The past day is written only into the new table.
  The product's rate is written from today with the existing writer (`takeaway-vat-rates.ts:183-207`), as an
  ordinary edit is; issue picks the meal's day (`apps/server/src/issue-moment.ts:47-50`) and reads the rate in
  force that day from the product's whole schedule (`apps/server/src/line-vat-rates.ts:94-110`), so meals of
  earlier days keep the rate they were charged. Task 3's test proves it, and the golden huella and
  `inmutabilidad` suites run unedited. If an implementer wrote from the past day instead, unissued earlier
  meals would be re-rated: Task 2's first assertion fails then.
- **Wrong figures for the accountant** (not a filing): each D6–D9 case has a test; D10's limits are stated.
- **The race with C3 (#4823).** Both change `takeaway-vat-change-dialog.ts` (C3 adds `message`),
  `takeaway-vat-rates.ts`, the products guide and `docs/backlog/fiscal.md`, and Task 8 edits C3's new file.
  PR A (Tasks 1–7) does not touch the dialog; PR B (Tasks 8–9) starts after #4823 lands.
- **Core's starting migration** is rebuilt by other open PRs too: rebuild again after each rebase, never by
  hand.
