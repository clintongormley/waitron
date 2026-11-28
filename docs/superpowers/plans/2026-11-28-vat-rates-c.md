# VAT rates, piece C: dated takeaway-rate edits, scheduled changes and changing many products at once — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Every implementer is `subagent_type: "implementer"`.

**Goal:** A manager can schedule a product's takeaway VAT rate change for a later day, and can select
many products in the product list and change their takeaway VAT from a chosen day. Before either, an
edit of a product's takeaway rate stops rewriting the rate "from the beginning of time": it takes
effect from the day it is made, so a meal that ended on an earlier day keeps the rate it ended under,
and a stale editor draft can never erase or overwrite a dated rate.

**Architecture:** No schema change. `product_takeaway_vat_rates` already holds one row per product
per start day, and issue already picks the row in force on the meal's day. Every write becomes one
dated function in `packages/menu/src/takeaway-vat-rates.ts`: "from day D, rate R", which touches only
the row on day D. The editor's save sends the rate it read, so the server can tell an untouched field
from a real change and refuse a change made against a rate that has moved since. A scheduled change
is saved at once through one route, used by the product editor (one product) and by the product list
(many).

**Tech Stack:** TypeScript 7, drizzle, Hono in `apps/server`, `packages/menu`, Lit screens in
`apps/dashboard`, Vitest 4.

**Spec:** [2026-11-21-vat-rates-design.md](../specs/2026-11-21-vat-rates-design.md) (approved by the
owner 21 November 2026, "y"; on `main` at `5069c16f65`): "What the owner decided" ("A product's
takeaway rate has dates too. A change can be scheduled for a future day, for one product or for many
at once", owner, 16 November), "A product's takeaway rate", "Working out a line's rate", "The
dashboard" ("A scheduled change", "Many products at once") and "The pieces, for planning" C. Piece
A's plan: [2026-11-22-vat-rates-a.md](2026-11-22-vat-rates-a.md) (its D4, lines 176-180, leaves the two
duties below to this piece). Piece B's: [2026-11-24-vat-rates-b.md](2026-11-24-vat-rates-b.md).

**Builds on #4599** (VAT-RATES B5, head `bd92a26313`, open when this was written), which removes the
label columns and `defaultProductVatClass`. Of the files this plan changes, B5 touches
`packages/menu/src/operations.ts` (11 lines), `product-editor-input.ts` (2) and the tests
`product-editor.test.ts`, `menu-api.test.ts`, `product-browser.test.ts` and
`product-editor.unsaved.test.ts`, for the label fields and the formatting around them (its diff, read).
Start C1 from `main` after #4599 lands.

**Lane and landing:** lane L, fiscal: C1 and C2 change the rate a ticket is filed at. **The owner
lands every PR.** Read on `main` at `72986f1428`; statements about the code come from reading it,
except the commands named, which were run. **Nobody has approved this plan yet.**

## The two duties (watcher, 2026-11-22 21:36, from two Codex findings rated Critical on #4091)

1. **Date an edit from the moment it is made**, so a takeaway meal that ended before the edit but is
   ticketed after it keeps the old rate.
2. **Never let a stale editor draft erase a dated rate**: an editor opened before a scheduled rate
   exists or starts, and saved after, must not delete or overwrite the scheduled row.

## Worked example

Croquettes, created months ago at 4% taken away; the venue's business day turns over at 05:00.
Monday 22:00 a takeaway tab with croquettes is opened and left open. Wednesday 11:00 a manager
corrects croquettes to 21%. Thursday 12:00 the close of day issues Monday's tab.

| | Rows after the edit | Monday's tab, issued Thursday | Croquettes rung up Wednesday 09:00, paid 12:00 |
| --- | --- | --- | --- |
| Today | `[from start 21%]` | **21%** (re-rated) | 21% |
| After C1 | `[from start 4%, from Wed 21%]` | **4%** | 21% (same day: D1) |

The close of day dates a bill by the end of the business day it was opened in (`closeOfDayEnd` and
`dayEndedAt`, `apps/server/src/close-of-day.ts:217-240`), and issue rates on the calendar day of that
end (`issueOrderMoment`, `apps/server/src/sale-day.ts:58-67`; `issueMoment`,
`apps/server/src/issue-moment.ts:47-50`). So Monday 22:00's tab is rated as of **Tuesday**, the day
its business day ended at 05:00: the existing case "a takeaway meal ended on the eve of a dated
rate, ticketed the next day" files exactly this tab with supply day `2026-03-17`, a Tuesday
(`apps/server/src/takeaway-vat-rate-at-issue.test.ts:335-373`). C1.3 adds the edit in front of it.

## Should this exist, and the simplest alternative

- **C1** exists because today's edit re-rates earlier meals not yet ticketed (`setTakeawayVatRate`
  deletes every row and writes one from the beginning of time, `packages/menu/src/takeaway-vat-rates.ts:58-76`,
  called by the editor's save, `packages/menu/src/product-editor.ts:233-246`). The owner's rule for a
  wrong rate is that it "is corrected for future sales" (`docs/backlog/fiscal.md:988-993`). The
  simplest alternative, changing nothing, files those meals at a rate that was not in force when they
  ended. C1 is needed whatever happens to C2 and C3.
- **C2 and C3** are the owner's (spec, "A product's takeaway rate has dates too"). Simpler than C2: no
  scheduling, and a manager makes the edit on the day; that loses the owner's "for a future day".
  Simpler than C3: schedule each product one by one; that loses "for many at once". C3 reuses the
  list's existing selection and the dialog C2 builds, so it adds no server code.
- **What stays unavailable:** a takeaway rate on a variant cannot go back to following its product
  once it has sold at its own rate on an earlier day (D4), and nothing tells the accountant that a
  rate was wrong (that is the separate report in `docs/backlog/fiscal.md:982-997`).
- **True size** (estimates from the files named, not from a build; no generated files):

| PR | What | Migration | Tasks | Production | Tests | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| **C1** | An edit is dated from today; a stale draft is refused | none | 5 | +210/−60 (45 of them moved) | +400/−40 | guides +4/−4, docs +10/−8 |
| **C2** | A scheduled change for one product, from the editor | none | 5 | +520/−20 | +650 | guides +6/−2 |
| **C3** | "Change takeaway VAT" on many products from the list | none | 2 | +110/−30 | +260 | guides +4/−2, backlog −4 |

**Order:** C1 → C2 → C3, each stacked on the one before. **No PR rebuilds a starting migration**, so
none queues behind CORRECT-FULL-INVOICE PR 4b, A1642 PR 1 or A1643 PRs 1a/5b.

**First lines:** C1 "FISCAL: a takeaway VAT edit takes effect from today, so a meal that ended
earlier keeps its rate (VAT rates, piece C)". C2 "FISCAL: schedule a product's takeaway VAT change
for a later day (VAT rates, piece C)". C3 "Change the takeaway VAT of many products at once (VAT
rates, piece C)". No reset in any.

## No schema change: why the table's shape is enough

- A row is a product, a start day (null: the beginning of time) and a rate; one row per product per
  day, and one first row (`packages/db/src/schema/menu/product-takeaway-vat-rates.ts:7-31`).
- The reader orders each product's rows oldest first and a variant with no rows takes its parent's
  (`readTakeawayVatSchedules`, `takeaway-vat-rates.ts:100-136`); `rateOn` picks the row in force on
  a calendar day (`packages/shared/src/menu-document/vat-rates.ts:79-94`). Issue rates on the meal's
  day (above). So "from day D, rate R" is one row, and an earlier day's rate is untouched by it.
- **Export and import already carry dated rows.** The import accepts several rows per product, one
  from the beginning (`checkTakeawayVatRates`, `packages/menu/src/configuration-transfer.ts:101-131`),
  and `packages/provisioning/src/configuration-transfer.takeaway-vat-rates.test.ts:78-94` round-trips
  a row dated `2027-01-01`. A scheduled change therefore travels in an export, and an import makes
  it the destination's schedule, past rows included. Nothing to build.
- **Set menus need nothing.** A takeaway set menu's price is divided by its dishes' rates on the
  meal's day (`readLineVatRates`, `apps/server/src/line-vat-rates.ts:96-110`; `issueMoment` calls
  `shareSetMenus(…, on)`, `issue-moment.ts:50`), and `highestRates` merges dated lists day by day
  (`vat-rates.ts:95-104`). A scheduled change reaches a divided set menu at its issue, as piece B
  planned (its S13); its dishes may then differ in rate, which B divides.
- **The one thing the shape cannot say** is "this variant follows its product again from day D": a
  variant either has rows of its own (all of its schedule) or none (all of its product's), and `rate`
  is NOT NULL. D4 handles it without a schema change; its alternative is the only design here that
  would need one.

## Decisions (mine, for the watcher; the plan is written to each default)

- **★ D1. "The moment" an edit is made is the venue's calendar day it is made on.** A changed rate is
  written as a row from today; earlier rows stay; later (scheduled) rows stay. Rates are keyed by day,
  not by time (`rateOn` takes a `YYYY-MM-DD`, `vat-rates.ts:88`). So a meal keeps the old rate when the
  day issue rates it on (its meal's day, above) is before the edit's day, and **a meal whose day is the
  edit's day, ticketed after the edit, takes the new rate**: a takeaway rung up that morning, and also
  a bill the close of day dates by a business day that ended that morning (Monday 22:00's tab, for an
  edit on Tuesday after 05:00). The close normally issues such a bill at the turnover, before anyone
  edits. "Today" is `venueToday` (`takeaway-vat-rates.ts:199-204`): the venue's saved time zone, the
  one issue reads (`readIssueZone`, `packages/fiscal/src/issue-clock.ts:7-13`), on the box's clock.
  Why today rather than tomorrow: an edit is usually a correction, and the owner's rule is that a
  wrong rate "is corrected for future sales" (`docs/backlog/fiscal.md:993`). **Alternatives:** (b)
  from tomorrow: every meal whose day is today keeps the old rate, but a wrong rate cannot be fixed
  for today's remaining sales; (c) date edits by the instant: a `starts_at` column, rating by time
  rather than day, and a core rebuild.
- **★ D2. A stale draft is caught by the rate the editor read.** The editor's save body gains
  `takeawayVatRateWas`: the rate it showed when opened (null for a variant following its product).
  The server checks, in this order: (1) the sent rate equals `takeawayVatRateWas`: rates untouched;
  (2) it equals the rate in force today: untouched (today's rule, `product-editor.ts:233-246`); (3)
  `takeawayVatRateWas` is missing or is not today's rate: refused `product.takeaway_vat_changed`
  `{ productId, field: "takeawayVatRate", rate: string | null }` (409), `rate` being today's; (4)
  otherwise written from today (D1). So an untouched field never writes (the duty's case: a row that
  started since the editor opened is left alone), and a changed field never overwrites a rate that
  moved since. The editor shows the refusal under the field, keeps the person's choice, and takes
  `rate` as the rate it read, so pressing Save again applies the choice. The words say so: "Its
  takeaway VAT changed to 21% while you were editing. Save again to use your choice from today."
- **D3. A variant that starts its own rate copies its product's earlier rows.** A variant with no rows
  of its own, given a rate, gets its product's rows that start before today (the first row
  included) and a row from today at its new rate. Without the copy its own first row would re-rate
  its earlier meals.
- **★ D4. A variant goes back to its product's rate only when that changes no day before today.** Its
  rows are deleted only when its own rate equals its product's on every day before today (compared at
  the first row and each start day of either list before today). Otherwise the save is refused
  `product.takeaway_vat_history` `{ productId, field: "takeawayVatRate", productRate: string }` (409):
  "This variant has sold at its own rate before today, so it keeps a rate of its own. Choose 10% to
  match its product from today." The same day it was set, going back is allowed. **Cost:** a variant
  given its product's rate this way no longer follows the product's later changes, and C3 does not
  change it (D10). **Alternative:** `rate` may be null on a variant's dated row, meaning "its
  product's from this day"; the reader merges the two lists; the import and the schema checks learn
  it; a core rebuild (queued behind the other rebuilds). Worth it only if the owner wants variants to
  re-follow their product.
- **D5. A row equal to the day before is not kept.** Writing "from D, rate R" when R is already the
  rate in force on the day before D removes any row on D instead of writing one. Changing a rate and
  back on one day leaves the schedule as it was.
- **D6. A change from day D leaves later rows alone,** in the editor and in bulk: a change already
  scheduled for after D still happens. **Alternative:** a change from D replaces every later row.
- **D7. Start day: today or later, no upper bound.** In the editor, "Change from" starts tomorrow (the
  field above it is today's rate); in the list, today is allowed and is the default. A day before today
  is refused `product.invalid { field: "takeawayVatFrom" }` (400). The dialog takes "today" from the
  menu-settings answer, which gains `takeawayVatToday` (`readMenuSettingsAnswer`,
  `apps/server/src/menu-api.ts:67-77`), not from the browser's clock, which may be in another zone.
- **D8. A scheduled change is saved at once, from its own small dialog,** never staged in the product
  editor's draft, so no editor draft carries scheduled rows (duty 2 cannot arise for them). Each listed
  change has **Remove**, saved at once with no confirmation (it is undone by scheduling it again). A
  remove names the day and the rate it saw; a change that has started, or whose rate is no longer the
  one shown, is refused `product.takeaway_vat_change_gone` `{ productId, from, reason: "started" |
  "changed" }` (409), and the editor shows the product's rates again.
- **D9. Scheduled changes are shown in the product editor only,** for a product and for a variant with
  its own rate; a variant following its product shows none and has no "Change from". The list is
  unchanged. After midnight an open list still shows yesterday's rate until something reloads it: its
  live query refreshes on writes to the table (`apps/dashboard/src/api/live-queries.ts:325-329`), not at
  midnight. No code for that.
- **D10. In bulk, the products changed are the selected products and the active products in selected
  categories**, as **Mark available** takes them (`#availabilityIds`,
  `apps/dashboard/src/widgets/product-browser.ts:1014-1021`). Variants cannot be selected
  (`rowSelectable`, `apps/dashboard/src/widgets/product-list.ts:1530-1531`); a variant following its
  product changes with it; **a variant with its own rate keeps it**, and the dialog names those
  variants before Save ("Cola zero keeps its own rate"). **Alternative:** change them too.
- **D11. The route refuses** a hidden custom-item product (`product.not_found`: they are left out of
  the list, `packages/menu/src/operations.ts:1036`, and keep their one rate by design,
  `packages/menu/src/custom-item-products.ts:30-31`), a deleted one (`product.deleted`), and a variant
  following its product (`product.invalid { field: "productIds" }`; no screen offers it). One request
  is one transaction: all products change or none.
- **D12. `setTakeawayVatRate` (replace the whole list) stays for test fixtures only** (65 test lines
  call it; `git grep -n setTakeawayVatRate -- '*.test.ts' | wc -l`, run), with a one-line note that no
  product path calls it. `UpdateProductInput.takeawayVatRate` goes (`operations.ts:176-177, 1216`):
  no production caller passes it (`product-editor.ts:219-232` does not; grep, run); its four test
  callers in `packages/menu/src/menu-document.test.ts:685, 1934-1936` switch to the fixture.
- **D13. Who:** the menu permission every product route already uses, `menu.manage`
  (`MENU_WRITE_PERMISSION`, `menu-api.ts:80`, checked by `gated`, `:94-104`). No activity-log entry:
  product edits write none, only deletions (`packages/menu/src/delete.ts:242`).
- **D14. No guard while the box waits for its time.** The edit's day comes from the box's clock;
  while a start waits for its time no record is written (CLAUDE.md §5), and I add no refusal of edits.

## Global Constraints

- **Fiscal gate**, unedited and passing in every task of C1 and C2, and in C3's last:
  `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/inmutabilidad.test.ts src/write-path.e2e.test.ts`.
  The golden huella case (`write-path.e2e.test.ts:573-695`) and `inmutabilidad.test.ts` must not be
  edited; if a task seems to need either changed, stop and report. `computeHuella`, the chain,
  numbering and the record writers do not change.
- **The only writer stays `packages/menu/src/takeaway-vat-rates.ts`** (`scripts/write-path-tables.json:27`);
  run `scripts/write-path-tables.test.ts` in every task that writes rows.
- **Test commands:** `pnpm --filter <pkg> exec vitest run <file>`, never `pnpm test <file> -t`; read the
  `Tests` count. Each task: `pnpm exec prettier --check <changed>`, the changed packages' typecheck,
  the focused suites. Each PR's last task: `pnpm -r typecheck`. Before dashboard browser suites,
  `memory_pressure | grep free`.
- **A test whose rate edit then issues under a pinned past clock** now gets the old rate, because the
  edit is dated from the real day (`venueToday` reads `new Date()`, `takeaway-vat-rates.ts:202`). Fix
  such a test by pinning `Date` to the issue day (`vi.useFakeTimers({ toFake: ["Date"] })`), or by
  the fixture `setTakeawayVatRate` when the test is not about the edit; never by restoring an
  undated edit. Suites that save a rate through the editor: `apps/server/src/menu-api.test.ts`,
  `packages/menu/src/{product-editor,active-available,product-names.db}.test.ts` (grep, run).
- **File size caps** (`scripts/product-file-size-limits.json:21-23`): `product-editor.ts` is 1,996 of
  2,000 lines and `product-browser.ts` 1,232 of 1,250. Make room by moving code out (C1.4, C3.1);
  never raise a cap.
- **Forms:** [design-system.md → Forms](../../developers/design-system.md#forms): required fields
  marked, inline field errors, one bottom message for a request refusal, Save quiet until the draft
  changes (`draftScopeFor`, `saveActionState`), a `*.unsaved.test.ts` for the new dialog.
- **Guards for every PR:** from the root, `scripts/{errors-reachable,english-only,personal-log-params,native-form-fields,product-file-size,no-hardcoded-chrome-views,guide-links,claude-md-pointers}.test.ts`,
  and `apps/server/src/guide-content.test.ts`. Every commit `git commit -s`; English only; tests put
  back any rate they change.

## Review Focus

1. **D1's day:** an edit's row is dated in the zone issue rates by, and a meal whose day is before
   the edit's keeps its rate through every issuing path that dates by an earlier day (close of day,
   deferred close, meal end); the same-day case is stated, not hidden.
2. **D2's order of checks**, and that no editor save can delete or rewrite a row dated today or
   later unless the person changed the field against the rate in force.
3. **D3 and D4 on variants:** no earlier day of a variant's schedule changes.
4. **The route's refusals and its one transaction** (D11), and that `menu.manage` gates it.

---

## PR C1 — an edit is dated from today, and a stale draft is refused

Review: FULL (fiscal), two Codex angles. Order: C1.1, C1.2, C1.3, C1.4, C1.5.

### Task C1.1: The dated writer

**Files:** `packages/menu/src/takeaway-vat-rates.ts`, `packages/menu/src/index.ts`; test
`packages/menu/src/takeaway-vat-rates.test.ts`.

**Produces:**
```ts
/** The venue's calendar day today, as issue reads it (D1). */
export async function takeawayVatDay(tx: Transaction): Promise<string>; // today's private venueToday, exported
/** From `day` on, `productId` is at `rate` (D1, D5); rows on other days are left alone (D6). A variant
 * with no rows of its own first copies its parent's rows that start before `day` (D3). */
export async function setTakeawayVatRateFrom(tx, productId: string, day: string, rate: string, rates?: AreaVatRates): Promise<void>;
/** A variant follows its parent again: its rows go, or `product.takeaway_vat_history` when that would
 * change a day before `day` (D4). */
export async function followParentTakeawayVatRate(tx, variantId: string, day: string): Promise<void>;
```
Register `product.takeaway_vat_history` in `packages/menu/src/errors.ts`.

- [ ] **Failing tests:** from Tuesday at 4% on `[start 10%]` gives `[start 10%, Tue 4%]`; again at 21%
  the same day gives `[start 10%, Tue 21%]`; back to 10% the same day gives `[start 10%]` (D5); with
  `[start 10%, 2999-01-01 21%]`, from Tuesday at 4% keeps the 2999 row (D6); a refused rate writes
  nothing; a variant with no rows set to 21% from Tuesday on a parent `[start 10%, Mon 4%]` gives
  `[start 10%, Mon 4%, Tue 21%]`; following again the same day deletes its rows; following again on
  Wednesday is refused `product.takeaway_vat_history` with `productRate: "4.00"`, rows unchanged; a
  variant whose own rows equal its parent's on every earlier day follows again; `takeawayVatDay` is the
  venue's date, not UTC's (a Madrid venue at 23:30 UTC on the 31st reads the 1st).
- [ ] Run, see them fail (not exported); implement; run the file, `scripts/write-path-tables.test.ts`
  and the fiscal gate; commit.

### Task C1.2: The editor's save uses it, and refuses a stale change

**Files:** `packages/menu/src/product-editor.ts:233-246`, `packages/menu/src/product-editor-input.ts:166`
(`takeawayVatRateWas`: a pickable rate, or null on a variant; optional), `packages/shared/src/menu-document/product-types.ts`
(`ProductEditorSaveBody.takeawayVatRateWas?`, and the `takeawayVatRate` comment at `:176-180`, which
describes the old replacement), `packages/menu/src/operations.ts` (drop `UpdateProductInput.takeawayVatRate`
and `:1216`, D12), `packages/menu/src/takeaway-vat-rates.ts` (the D12 note on `setTakeawayVatRate`),
`packages/menu/src/errors.ts` (`product.takeaway_vat_changed`), `apps/server/src/menu-api-errors.ts`
(both new codes, 409). Tests: `packages/menu/src/product-editor.test.ts`, `product-editor-input.test.ts`,
`menu-document.test.ts:685, 1934-1936`, `apps/server/src/menu-api.test.ts`.

- [ ] **Failing tests** (`product-editor.test.ts`, its `datedRows` and `seedBusinessDay`, with `Date`
  pinned): a save changing 10% to 4% with `takeawayVatRateWas: "10.00"` gives `[start 10%, today 4%,
  2999 21%]`; **the duty's case:** opened at 10% before a row `today 21%` was inserted, saved
  untouched (`takeawayVatRate` and `takeawayVatRateWas` both `"10.00"`): rows unchanged, other fields
  saved; opened at 10%, row `today 21%` inserted, saved as 4%: refused `product.takeaway_vat_changed`
  with `rate: "21.00"`, nothing saved; the same with `takeawayVatRateWas` missing: refused; a variant
  set from its product's to 21% copies (D3); set back the next day: refused `product.takeaway_vat_history`.
  The route answers 409 with the code (`menu-api.test.ts`).
- [ ] **Changed test check:** `product-editor.test.ts:328-338` "replaces a product's dated rows with one
  from the beginning of time when today's rate changes" becomes "dates a changed rate from today,
  keeping earlier and later rows" (the reversal piece A's D4 asked for). List it in the PR body.
- [ ] Run, fail; implement; fix the suites the constraint names; run them, the fiscal gate,
  `errors-reachable` and `personal-log-params`; commit.

### Task C1.3: Issue keeps the old rate for an earlier meal

**Files:** test `apps/server/src/takeaway-vat-rate-at-issue.test.ts` (beside `:335-373`). No
production change expected; if one is needed, stop and report.

- [ ] **Tests**, through `saveProductEditor` with `Date` pinned to the edit's moment, on the timeline
  of `:335-373`: Monday 22:00 tab of Croquettes at 4%; Wednesday 11:00 the editor sets 21%; the close
  issues it Thursday 12:00 → supply day `2026-03-17`, `[400]`; the same with the edit on Tuesday 11:00
  → `[2100]` (D1: its meal's day is Tuesday; the test name says so); a takeaway rung up Wednesday 09:00,
  the edit at 11:00, paid 12:00 → `[2100]`; a variant that took its own 21% on Wednesday, on a Monday
  tab issued at close → its product's 4% (D3).
- [ ] Run them (they pass only with C1.1-C1.2; check by reverting C1.2's call locally: the first case
  must then print `[2100]`); run the fiscal gate; commit.

### Task C1.4: The dashboard sends the rate it read

**Files:** first, in a commit of its own that moves code only, `renderTakeawayTax` and `renderTax`
(`apps/dashboard/src/widgets/product-editor.ts:1411-1451`) into a new
`apps/dashboard/src/widgets/product-editor-vat.ts`, taking the editor's values as arguments. Then
`product-editor-model.ts:27-43` (`productEditorSaveBody` adds `takeawayVatRateWas` from the rate
read), `product-editor.ts` (keeps the rate read; on `product.takeaway_vat_changed` takes its `rate`),
`product-editor-dialog.ts:208-221` (the refusal reaches the field through `#rejectedField`; nothing
else changes), `apps/dashboard/src/i18n/codes.ts` (EN and ES for both codes). Tests
`product-editor.test.ts`, `product-editor-dialog.test.ts`.

- [ ] **Failing tests:** the save body carries `takeawayVatRateWas` equal to the rate loaded, and after a
  successful save the next one carries the saved rate; a 409 `product.takeaway_vat_changed` with
  `rate: "21.00"` shows its words under VAT when taken away, the field keeps 4%, and the next Save sends
  `takeawayVatRateWas: "21.00"`; `product.takeaway_vat_history` shows its words under the field;
  `product-editor.unsaved.test.ts` passes unchanged.
- [ ] Run, fail; implement; run the editor suites, `product-file-size`, `native-form-fields`; commit.

### Task C1.5: Docs

**Files:** `apps/server/src/guide/en/products.md:52-53` and `es/products.md:56-57` ("A change applies
to every takeaway ticket from then on…" becomes "A change applies from today to every takeaway
ticket, open orders included; you do not need to publish the menu."); `docs/developers/products.md:196-199`
(an edit is dated from the venue's day it is made; earlier days keep their rates; `setTakeawayVatRateFrom`);
`docs/backlog/fiscal.md:934-937` (piece C left: scheduled and bulk changes, the two duties done, this
plan linked) and `:996-997` (a wrong rate is corrected on the product from the day of the edit); a
dated pointer under the spec's "The dashboard" naming D1.

- [ ] Check the guide's words against the screen's; run `guide-content`, `guide-links`,
  `claude-md-pointers`; `pnpm -r typecheck`; commit; `/finish-branch`. PR body: the worked example,
  D1's same-day rule in plain words, "Changed test checks" (C1.2's), and "Sale-path read changed:
  none".

---

## PR C2 — a scheduled change for one product

Review: FULL (fiscal), two Codex angles.

### Task C2.1: Scheduling and removing, in the menu package

**Files:** `packages/menu/src/takeaway-vat-rates.ts` (`scheduleTakeawayVatRates(tx, productIds, from, rate)`:
checks each id per D11, `from` per D7, the rate once, then `setTakeawayVatRateFrom` for each;
`removeTakeawayVatChange(tx, productId, from, rate)` per D8; `readTakeawayVatChanges(tx, productId)`:
own rows starting after today), `product-editor.ts` (`readProductEditor` returns `takeawayVatChanges:
{ from: string; rate: string }[]`, empty for a variant following its product), `packages/shared/src/menu-document/product-types.ts`,
`packages/menu/src/errors.ts` (`product.takeaway_vat_change_gone`). Tests `takeaway-vat-rates.test.ts`,
`product-editor.test.ts`.

- [ ] **Failing tests:** three products scheduled 21% from 2999-01-01 each gain that row and nothing
  else; one deleted among them refuses the whole request and writes nothing; a custom-item product
  refused `product.not_found`; a variant following its product refused; yesterday refused
  `product.invalid { field: "takeawayVatFrom" }`; today allowed (the same row as an edit); removing
  `2999-01-01 21%` deletes it; removing it as `10%` refused `changed`; removing a row that starts today
  refused `started`; the editor value lists the 2999 row and not today's.
- [ ] Run, fail; implement; run these, `write-path-tables` and the fiscal gate; commit.

### Task C2.2: The routes and the client

**Files:** `apps/server/src/menu-products-routes.ts` (in `mountMenuProductAvailabilityRoutes`, beside
the availability route at `:87-104` and checking ids the same way: `PUT /management-api/products/takeaway-vat`
`{ productIds, rate, from }` → 204; `DELETE /management-api/products/:id/takeaway-vat-changes/:from?rate=`
→ the product's `{ takeawayVatRate, takeawayVatChanges }`), `apps/server/src/menu-api.ts:67-77`
(`takeawayVatToday`), `menu-api-errors.ts`, `apps/dashboard/src/api/catalog-api.ts` (two methods).
Tests `apps/server/src/menu-api.test.ts`, `apps/dashboard/src/api/client.test.ts`.

- [ ] **Failing tests:** a manager with `menu.manage` schedules and removes; a person without it is
  refused `authorization.not_permitted`; a malformed body is refused `management.request_invalid` per
  field; the menu-settings answer carries `takeawayVatToday` (the venue's date); the client sends the
  bodies and paths above.
- [ ] Run, fail; implement; run these and `errors-reachable`; commit.

### Task C2.3: The dialog

**Files:** new `apps/dashboard/src/widgets/takeaway-vat-change-dialog.ts`
(`dashboard-takeaway-vat-change-dialog`: a heading, a count or the product's name, **Rate** (`wt-combobox`
of the pick list, required) and **From** (`wt-input type="date"`, required, `min` from its `earliest`
property, default `earliest`), Save and Cancel; modelled on `attendance-export-dialog.ts`, with
`draftScopeFor` and `saveActionState`), `apps/dashboard/src/i18n/strings.ts` (EN and ES). Tests
`takeaway-vat-change-dialog.test.ts`, `.unsaved.test.ts`, `.a11y.test.ts` (both themes, its states).

- [ ] **Failing tests:** Save is quiet until both fields are set; a day before `earliest` shows an inline
  error under From and Save stays disabled; Save emits one `save` with `{ rate, from }`; a refusal with a
  field goes under that field, any other refusal as the one bottom message; closing with a draft asks
  to keep or discard (the unsaved test); axe passes empty, filled, refused and busy.
- [ ] Run, fail; implement; run the three, `native-form-fields`, `no-hardcoded-chrome-views`; commit.

### Task C2.4: The editor shows and makes scheduled changes

**Files:** `apps/dashboard/src/widgets/product-editor-vat.ts` (under the takeaway field: each change as
"21% from 1 Jan 2027" with **Remove**, then **Change from…**, which opens the dialog with `earliest`
tomorrow; D9 decides where it shows), `product-editor.ts` (passes the values; the answer replaces the
shown changes and, only if the field is untouched and the change starts today, the field and the rate
read), `product-editor-dialog.ts` (calls the client). Tests `product-editor.test.ts`.

- [ ] **Failing tests:** a product with a change on 2999-01-01 shows it; Remove calls the route and the
  list empties; a `changed` refusal shows its words and the answer's list; Change from saves through the
  route and the new change shows without the product draft changing (Save stays quiet); a variant
  following its product shows neither the list nor the button; none of it shows where the area has no
  takeaway VAT.
- [ ] Run, fail; implement; run the editor suites and `product-file-size`; **open the editor in both
  themes and at phone width and look**; commit.

### Task C2.5: Docs

**Files:** `apps/server/src/guide/{en,es}/products.md` `{#vat}`: one sentence each on **Change from**
("To change the rate from a later day, choose **Change from…**; the change shows here until it
starts"), checked against the screen. Run `guide-content`, `guide-links`; `pnpm -r typecheck`; commit;
`/finish-branch`. PR body: D6, D7, D8.

---

## PR C3 — "Change takeaway VAT" on many products

Review: LIGHT (it uses C2's route; no fiscal code changes). The fiscal gate runs once, in C3.2.

### Task C3.1: The selection bar's action

**Files:** `apps/dashboard/src/widgets/product-list-toolbar.ts:165-181` (`productSelectionBar` gains
**Change takeaway VAT**, shown only where the area has takeaway VAT, disabled with nothing selected),
a new `apps/dashboard/src/widgets/product-takeaway-vat-actions.ts` (opens the dialog with
`earliest` today, saves through C2's route, the success notice "Takeaway VAT for 12 products is 21%
from 1 January 2027", and D10's names of variants that keep their own rate), `product-browser.ts`
(wiring; to stay under 1,250, `#availabilityIds` and `#markAvailability` at `:1014-1040` move into
`ProductAvailabilityActions`, `product-availability-actions.ts`), `strings.ts`. Tests
`product-browser.test.ts`, `product-browser.a11y.test.ts`.

- [ ] **Failing tests:** two products and a category with three more give one request with five ids; a
  variant with its own rate is named in the dialog and not sent; on success the notice shows and the
  selection clears as Mark available's does; a refusal naming a deleted product names it and refreshes
  the list (as `product-availability-actions.ts:63-73`); the button is absent without takeaway VAT;
  availability's existing cases pass unchanged.
- [ ] Run, fail; implement; run the browser suites, `product-file-size`; **look at it at phone width**;
  commit.

### Task C3.2: Docs and the backlog

**Files:** `apps/server/src/guide/en/products.md:27-32`, `es/products.md:29-35` (the Select paragraph
names **Change takeaway VAT**: "choose a rate and the day it starts"); `docs/backlog/fiscal.md:934-937`
(delete the piece C entry); the spec's "The pieces, for planning" C gets a dated "built" pointer.

- [ ] Run `guide-content`, `guide-links`, `claude-md-pointers`, the fiscal gate; `pnpm -r typecheck`;
  commit; `/finish-branch`.

---

## What this plan does not do

- **Date an edit within a day** (D1 (c)): a meal whose day is the edit's day, ticketed after the edit,
  takes the new rate.
- **Let a variant follow its product again after selling at its own rate** (D4's alternative).
- **Change how a meal's day is worked out.** A re-issued credited order still takes the rates of the
  day its new invoice's path names (`sale-day.ts:58-67`), as piece A said (its D4); a dated edit only
  narrows which of those days see the new rate.
- **Record a wrong rate for the accountant** (`docs/backlog/fiscal.md:982-997`); the product is
  corrected from today and earlier tickets stay as filed.
- **Show scheduled changes in the product list, or refresh it at midnight** (D9).
- **Change dine-in rates**: they ship with Waitron (spec, "That rate can change, so it has dates").

## Not established (read, not run)

- That no test outside the four suites named in the Global Constraints changes a rate through the
  editor and then issues under a pinned clock.
- The line estimates.
- Whether the dashboard's `wt-input type="date"` takes a `min`; if not, the dialog checks the day
  itself and shows the inline error (C2.3 tests it either way).

## Questions for the watcher

★ D1 (today, not tomorrow, and the same-day rule), ★ D2 (refuse, then Save again), ★ D4 (refuse a
variant's return to its product rather than rebuild the schema). Defaults as written; every other
decision is mine, approved with the plan unless the watcher says otherwise.
