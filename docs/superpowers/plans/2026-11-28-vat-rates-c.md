# VAT rates, piece C: dated takeaway-rate edits, scheduled changes and changing many products at once — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Every implementer is `subagent_type: "implementer"`.

**Goal:** A manager can schedule a product's takeaway VAT rate change for a later day, and can select
many products in the product list and change their takeaway VAT from a chosen day. Before either, an
edit of a product's takeaway rate stops rewriting the rate "from the beginning of time": it takes
effect from the day it is made, so **a meal whose day is before the edit's day keeps its rate**, and a
stale editor draft can never erase or overwrite a dated rate.

**Architecture:** No schema change. `product_takeaway_vat_rates` already holds one row per product
per start day, and issue already picks the row in force on the meal's day. Every write becomes one
dated function in `packages/menu/src/takeaway-vat-rates.ts`: "from day D, rate R", which touches only
the row on day D. The server works out D from its own clock, as issue does, and refuses every
takeaway-rate write while the box waits to confirm its time. The editor's save sends the rate it
read, so the server can tell an untouched field from a real change and refuse a change made against
a rate that has moved since. A scheduled change is saved at once through one route, used by the
product editor (one product) and by the product list (many).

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
label columns and `defaultProductVatClass`. Of the files this plan changes, B5 touches (its
`git diff --stat`, run; its diff, read):
- `packages/menu/src/operations.ts` (11 lines) and `product-editor-input.ts` (2): the label fields;
- `packages/shared/src/menu-document/product-types.ts` (5 lines, including the `ProductEditorInput`
  block C1.3 edits);
- tests: `packages/menu/src/product-editor.test.ts`, `product-editor-input.test.ts`,
  `apps/server/src/menu-api.test.ts`, `apps/dashboard/src/widgets/product-browser.test.ts`,
  `product-editor.unsaved.test.ts`, and `apps/server/src/takeaway-vat-rate-at-issue.test.ts` (28
  lines: the describe this plan cites at `:335-373` becomes "…ticketed on a later day" at about
  `:309-347`).

Start C1 from `main` after #4599 lands, and **re-cite every line number in this plan against that
`main`** before C1.1 (the first implementer's first step; the reads below were made on `72986f1428`).

**Lane and landing:** lane L, fiscal: every PR here changes the rate takeaway tickets are filed at.
**Every PR takes the full review path, with two Codex angles, and the owner lands every PR.** Read on
`main` at `72986f1428`; statements about the code come from reading it, except the commands named,
which were run. **Nobody has approved this plan yet.** First fresh read:
`~/waitron-campaign-l/receipts/vat-rates-c-plan-read.md` (0 Critical, 5 Important, 8 Minor), folded
in under "Changed after the read".

## The two duties (watcher, 2026-11-22 21:36, from two Codex findings rated Critical on #4091)

1. **Date an edit from the moment it is made**, so a takeaway meal that ended before the edit but is
   ticketed after it keeps the old rate.
2. **Never let a stale editor draft erase a dated rate**: an editor opened before a scheduled rate
   exists or starts, and saved after, must not delete or overwrite the scheduled row.

On `main` they are recorded in `docs/backlog/fiscal.md:934-937` and piece A's D4. D1 meets duty 1 for
every meal whose day is before the edit's day; the same-day cases it leaves are named in D1.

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
(`apps/server/src/takeaway-vat-rate-at-issue.test.ts:335-373`; the read ran it: 1 passed). C1.5 adds
the edit in front of it.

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
  list's selection, C2's route and C2's dialog; its one server change is a flag on listed variants
  (C3.1).
- **What stays unavailable:** a variant cannot go back to following its product once it has sold at
  its own rate, or while it has scheduled changes (D4); a variant following its product cannot be
  given a scheduled change of its own (D9); the list does not show scheduled changes (D9); the
  same-day cases of D1; and nothing tells the accountant that a rate was wrong (that is the separate
  report in `docs/backlog/fiscal.md:982-997`).
- **True size** (estimates from the files named, not from a build; no generated files):

| PR | What | Migration | Tasks | Production | Tests | Docs |
| --- | --- | --- | --- | --- | --- | --- |
| **C1** | An edit is dated from today on the server's clock, refused while the time waits; a stale draft is refused | none | 7 | +280/−65 (45 of them moved) | +560/−45 (about 40 of them the menu API's test mounts) | guides +4/−4, docs +12/−8 |
| **C2** | A scheduled change for one product, from the editor | none | 5 | +570/−20 | +720 | guides +6/−2 |
| **C3** | "Change takeaway VAT" on many products from the list | none | 3 | +150/−30 | +330 | guides +4/−2, backlog −4 |

**Order:** C1 → C2 → C3, each stacked on the one before. **No PR rebuilds a starting migration**, so
none queues behind CORRECT-FULL-INVOICE PR 4b, A1642 PR 1 or A1643 PRs 1a/5b.

**First lines:** C1 "FISCAL: a takeaway VAT edit takes effect from today, so a meal whose day is
before the edit's day keeps its rate (VAT rates, piece C)". C2 "FISCAL: schedule a product's takeaway
VAT change for a later day (VAT rates, piece C)". C3 "FISCAL: change the takeaway VAT of many products
at once (VAT rates, piece C)". No reset in any.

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
  a row dated `2027-01-01` (the read ran it: 8 passed). A scheduled change therefore travels in an
  export, and an import makes it the destination's schedule, past rows included. Import runs only at
  provisioning (`apps/server/src/boot.ts:1682`, per the read), so it never replaces a trading venue's
  rows. Nothing to build.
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

- **★ D1. "The moment" an edit is made is the venue's calendar day it is made on, read from the
  server's clock.** A changed rate is written as a row from today; earlier rows stay; later
  (scheduled) rows stay. Rates are keyed by day, not by time (`rateOn` takes a `YYYY-MM-DD`,
  `vat-rates.ts:88`). "Today" is the calendar day, in the venue's saved time zone, of the same clock
  issue reads (`tillClock`, `apps/server/src/boot.ts:2398`, read through `issueClockIn`,
  `packages/fiscal/src/issue-clock.ts:22-31`; the zone as `readIssueZone` reads it, `:7-13`), worked
  out by the server route and passed to the menu writers, never `new Date()` inside them (today's
  `venueToday`, `takeaway-vat-rates.ts:199-204`, stays for display only). **Every takeaway-rate write
  is refused `clock.unconfirmed` while the start waits for its time** (D14).
  - **What it guarantees:** a meal whose day (the day issue rates it on, above) is before the edit's
    day keeps its rate.
  - **What it does not, said plainly:** a meal whose day is the edit's day, ticketed after the edit,
    takes the new rate. That is, besides a takeaway rung up that morning:
    - **last night's tab still open after a held close.** A bill the close of day dates by a
      business day that ended this morning (Monday 22:00's tab, for an edit on Tuesday after 05:00)
      is rated as of today. The close issues it at the turnover, but not while the start waits for
      its time (`stopBeforeBill` answers "hold", `apps/server/src/close-of-day.ts:349-350`), and it
      retries while money is still moving. D14 refuses edits during the wait; once the time is
      confirmed, an edit made before the close's next pass still reaches that tab.
    - **a bill the close left open because it owed nothing** (`left_open: "owes_nothing"`,
      `close-of-day.ts:112-113`), later closed by staff: if it is issued today, today's rate.
    - **a card sale found later by recovery**, dated by its checkout's start or its latest
      acceptance (`cardSaleMoment`, `sale-day.ts:37-41`; `datedByLatestAcceptance`,
      `apps/server/src/bill-payment-settlement.ts:308-313`): a card taken earlier on the edit's day
      takes the new rate.
  - Why today rather than tomorrow: an edit is usually a correction, and the owner's rule is that a
    wrong rate "is corrected for future sales" (`fiscal.md:993`).
  - **Alternative (b), from tomorrow:** the row starts the day after the edit. Every meal that ended
    before the edit has a meal day on or before today, so (b) never reaches one: it meets duty 1
    exactly, with no same-day cases. **Cost:** a correction waits a day, so a wrong rate keeps
    filing for the rest of today's sales, and the editor's field shows tomorrow's rate as "from
    tomorrow" beside today's. **(c)** date edits by the instant: a `starts_at` column, rating by time
    rather than day, and a core rebuild.
- **★ D2. A stale draft is caught by the rate the editor read.** `readProductEditor` returns
  `takeawayVatRateWas`, equal to the `takeawayVatRate` it read (the rate in force today; null for a
  variant following its product), and the save body carries it back, so a body built from a read
  carries it whether the dashboard or a test built it. On an **update** (never a create, which
  ignores it) the server checks, in this order: (1) the sent rate equals `takeawayVatRateWas`: rates
  untouched; (2) it equals the rate in force today: untouched (today's rule,
  `product-editor.ts:233-246`); (3) `takeawayVatRateWas` is missing or is not today's rate: refused
  `product.takeaway_vat_changed` `{ productId, field: "takeawayVatRate", rate: string | null }`
  (409), `rate` being today's; (4) otherwise written from today (D1). `takeawayVatRateWas` is
  accepted as any well-formed rate (`stringToBasisPoints`, `packages/shared/src/scales.ts:101`)
  or null, not only a pickable one, so a rate that has left the pick list still compares. So an
  untouched field never writes (the duty's case), and a changed field never overwrites a rate that
  moved since. The editor shows the refusal under the field, keeps the person's choice, and takes
  `rate` as the rate it read, so pressing Save again applies the choice. The words: "Its takeaway VAT
  changed to 21% while you were editing. Save again to use your choice from today." Callers this
  breaks: an update body built from scratch, not from a read, that changes the rate. Candidates
  (grep, not run): `apps/server/src/menu-api.test.ts:3324-3333` and
  `packages/menu/src/product-names.db.test.ts:395-404`; C1.3 runs the four suites named in the Global
  Constraints and lists every body that gains `takeawayVatRateWas`.
- **D3. A variant that starts its own rate copies its product's earlier rows.** A variant with no rows
  of its own, given a rate, gets its product's rows that start before today (the first row
  included) and a row from today at its new rate. Without the copy its own first row would re-rate
  its earlier meals.
- **★ D4. A variant goes back to its product's rate only when that changes no day before today and
  drops no scheduled change.** Its rows are deleted only when (a) its own rate equals its product's on
  every day before today (compared at the first row and each start day of either list before today)
  and (b) it has no row after today. Otherwise the save is refused `product.takeaway_vat_history`
  `{ productId, field: "takeawayVatRate", reason: "sold_at_own_rate" | "scheduled_changes",
  productRate: string }` (409). Words: "This variant has sold at its own rate before today, so it
  keeps a rate of its own. Choose 10% to match its product from today." and "This variant has
  scheduled VAT changes. Remove them first, then choose its product's rate." (b) closes the stale-draft
  hole: a scheduled row added by someone else after the editor opened can never be deleted by a
  "follow its product" save, shown or not. The same day it was set, going back is allowed. **Cost:**
  a variant given its product's rate this way no longer follows the product's later changes, and C3
  does not change it (D10). **Alternative:** `rate` may be null on a variant's dated row, meaning "its
  product's from this day"; the reader merges the two lists; the import and the schema checks learn
  it; a core rebuild (queued behind the other rebuilds). Worth it only if the owner wants variants to
  re-follow their product.
  _2026-11-29, as built in PR C1: the reason `sold_at_own_rate` is named `own_rate_before_today`,
  since the check compares rates and reads no sales, and its words are "This variant had a takeaway
  VAT rate of its own before today, so it keeps one. Choose {rate} to match its product from today;
  it will not follow the product's later changes." The rest of this plan keeps the old name._
- **D5. A row equal to the day before is not kept.** Writing "from D, rate R" when R is already the
  rate in force on the day before D removes any row on D instead of writing one. Changing a rate and
  back on one day leaves the schedule as it was.
- **D6. A change from day D leaves later rows alone,** in the editor and in bulk: a change already
  scheduled for after D still happens. **In bulk, a row already on day D is replaced** (or removed,
  by D5) without being shown; the dialog says so ("A change already set for that day is replaced").
  The editor's "Change from…" does not do that (D8). **Alternative:** a change from D replaces every
  later row.
- **D7. Start day: today or later, no upper bound.** In the editor, "Change from…" starts tomorrow
  (the field above it is today's rate); in the list, today is allowed and is the default. A day before
  today is refused `product.invalid { field: "takeawayVatFrom" }` (400). The dialog takes "today" from
  the menu-settings answer, which gains `takeawayVatToday`, worked out from the server's clock as D1
  does (`readMenuSettingsAnswer`, `apps/server/src/menu-api.ts:67-77`), not from the browser's clock,
  which may be in another zone. **The date field has no minimum to set:** `wt-input` takes no `min`
  (grep of `packages/ui/src/components/wt-input.ts` and `packages/ui-core/src/components/wt-input.ts`,
  run by the read), so the dialog checks the day itself and shows the inline error; the shared
  primitive is not changed.
  _2026-11-30, C2 review fix: a request naming `seen` (the editor's) is refused the same way for
  today too, since the editor works "tomorrow" out from a day it read earlier, which can be today once
  the venue's midnight has passed._
- **D8. A scheduled change is saved at once, from its own small dialog,** never staged in the product
  editor's draft, so no editor draft carries scheduled rows. **The editor's request names what it
  showed on that day**: `seen: string | null`, the rate of the change it listed on that day, or null
  for none. If the stored row on that day is not `seen` (another manager scheduled, changed or
  removed it meanwhile), the request is refused `product.takeaway_vat_change_gone` `{ productId,
  from, reason: "started" | "changed" }` (409) with reason `changed`, and the editor shows the
  product's rates again. Each listed change has **Remove**, saved at once with no confirmation (it is
  undone by scheduling it again); a remove names the day and the rate it saw, and a change that has
  started, or whose rate is no longer the one shown, is refused with the same code. The bulk request
  sends no `seen` (D6).
- **D9. Scheduled changes are shown in the product editor only,** for a product and for a variant with
  its own rate; a variant following its product shows none and has no "Change from…". The list is
  unchanged. After midnight an open list still shows yesterday's rate until something reloads it: its
  live query refreshes on writes to the table (`apps/dashboard/src/api/live-queries.ts:325-329`), not at
  midnight. No code for that.
- **D10. In bulk, the products changed are the selected products and the active products in selected
  categories**, as **Mark available** takes them (`#availabilityIds`,
  `apps/dashboard/src/widgets/product-browser.ts:1014-1021`). Variants cannot be selected
  (`rowSelectable`, `apps/dashboard/src/widgets/product-list.ts:1530-1531`); a variant following its
  product changes with it; **a variant with its own rate keeps it**, and the dialog names those
  variants before Save ("Cola zero keeps its own rate"). The list cannot tell that today: a listed
  variant carries only `effective.takeawayVatRate` (`ListedVariant`,
  `packages/shared/src/menu-document/product-types.ts:82-93`), and comparing it with its product's
  misses an own rate equal to the product's. So C3.1 adds `ownTakeawayVatRate: boolean` to
  `ListedVariant`, set by `listProducts` (`packages/menu/src/operations.ts:1030-1052`) from one
  `readOwnTakeawayVatSchedules` query over the variant ids (`takeaway-vat-rates.ts:140-161`).
  Cheaper than naming them in the bulk answer, and shown before Save as D10 wants. **Alternative:**
  change those variants too.
- **D11. The route refuses** a hidden custom-item product (`product.not_found`: they are left out of
  the list, `packages/menu/src/operations.ts:1036`, and keep their one rate by design,
  `packages/menu/src/custom-item-products.ts:30-31`), a deleted one (`product.deleted`), and a variant
  following its product (`product.invalid { field: "productIds" }`; no screen offers it). One request
  is one transaction: all products change or none. **The bulk writer is batched as Mark available's
  is** (`setProductAvailability`, `packages/menu/src/product-items.ts:124-135`, with `batches`,
  `packages/menu/src/batches.ts:5`): one read of every product's own rows
  (`readOwnTakeawayVatSchedules` takes a list), then the deletes and inserts in batches; no query per
  product.
- **D12. `setTakeawayVatRate` (replace the whole list) stays for test fixtures only** (65 test lines
  call it; `git grep -n setTakeawayVatRate -- '*.test.ts' | wc -l`, run, and run again by the read),
  with a one-line note that no product path calls it. `UpdateProductInput.takeawayVatRate` goes
  (`operations.ts:176-177, 1216`): no production caller passes it (`product-editor.ts:219-232` does
  not; grep, run); its four test callers in `packages/menu/src/menu-document.test.ts:685, 1934-1936`
  switch to the fixture. That removal is its own task, C1.4.
- **D13. Who:** the menu permission every product route already uses, `menu.manage`
  (`MENU_WRITE_PERMISSION`, `menu-api.ts:80`, checked by `gated`, `:94-104`; refusal
  `authorization.not_permitted`). No activity-log entry: product edits write none, only deletions
  (`packages/menu/src/delete.ts:242`).
- **D14. Every takeaway-rate write is refused while the start waits for its time:** an editor save
  that would write a rate (D2 step 4, D3, D4), a scheduled change, a remove, a bulk change. The close
  of day holds while the time waits (`close-of-day.ts:349-350`), so last night's bills are still
  unissued and rated as of today; and an unconfirmed clock could date the row on a wrong day, a day
  early re-rating that day's meals, a day late turning a correction into a scheduled change, and the
  row would stay after the time is confirmed. The refusal is the server's existing `clock.unconfirmed`
  (`apps/server/src/errors.ts:1969`, thrown the same way at `start-clock-gate.ts:41` and
  `module-record-generation.ts:28`), 409 as in `till-api-errors.ts:58`, and the dashboard's existing
  words for it, which say how to confirm the time (`apps/dashboard/src/i18n/codes.ts:2061-2064`). The
  menu API takes the check as it takes nothing today (`MenuApiDeps`,
  `apps/server/src/menu-api-deps.ts:7-15`): it gains `clock: TrustedClock` and `clockUnconfirmed: () =>
  boolean`, wired at `boot.ts:3343-3352` from `tillClock` (`:2398`) and `startClockHolds` (`:2411`).
  An editor save that writes no rate is not refused.

## Global Constraints

- **Fiscal gate**, unedited and passing, **named in every task's own run line below**:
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
- **A test that edits a rate then issues under a pinned clock** now gets the old rate unless the edit
  is dated on the issue's day. The edit's day comes from the menu API's `clock` (D1), so such a test
  hands the menu API the same clock it issues with (`clockAtIso`, as `:335-373` issues), or uses the
  fixture `setTakeawayVatRate` when it is not about the edit; never an undated edit. Suites that save
  a rate through the editor: `apps/server/src/menu-api.test.ts`,
  `packages/menu/src/{product-editor,active-available,product-names.db}.test.ts` (grep, run).
- **File size caps** (`scripts/product-file-size-limits.json:21-23`): `product-editor.ts` is 1,996 of
  2,000 lines and `product-browser.ts` 1,232 of 1,250. Make room by moving code out (C1.6, C3.2);
  never raise a cap.
- **Forms:** [design-system.md → Forms](../../developers/design-system.md#forms): required fields
  marked, inline field errors, one bottom message for a request refusal, Save quiet until the draft
  changes (`draftScopeFor`, `saveActionState`), a `*.unsaved.test.ts` for the new dialog.
- **Guards for every PR:** from the root, `scripts/{errors-reachable,english-only,personal-log-params,native-form-fields,product-file-size,no-hardcoded-chrome-views,guide-links,claude-md-pointers}.test.ts`,
  and `apps/server/src/guide-content.test.ts`. Every commit `git commit -s`; English only; tests put
  back any rate they change.

## Review Focus

1. **D1's day and D14's refusal:** the edit's row is dated from the clock and zone issue uses; no
   rate write gets past a start waiting for its time; a meal whose day is before the edit's keeps its
   rate through every issuing path that dates by an earlier day (close of day, deferred close, meal
   end); the same-day cases are those D1 names and no others.
2. **D2's order of checks**, and that no editor save can delete or rewrite a row dated today or
   later unless the person changed the field against the rate in force.
3. **D3 and D4 on variants:** no earlier day of a variant's schedule changes, and no scheduled row is
   lost to a "follow its product" save.
4. **D8's `seen` and D6's bulk overwrite**, the route's refusals and its one batched transaction
   (D11), and that `menu.manage` gates it.

---

## PR C1 — an edit is dated from today, and a stale draft is refused

Review: FULL (fiscal), two Codex angles. Order: C1.1 to C1.7. PR body: the worked example, D1's
"what it does not" list in plain words, "Changed test checks" (C1.3's) and "Sale-path read changed:
none".

### Task C1.1: The dated writer

**Files:** `packages/menu/src/takeaway-vat-rates.ts`, `packages/menu/src/index.ts`; test
`packages/menu/src/takeaway-vat-rates.test.ts`.

**Produces** (every writer takes the day from its caller, D1):
```ts
/** From `day` on, `productId` is at `rate` (D1, D5); rows on other days are left alone (D6). A variant
 * with no rows of its own first copies its parent's rows that start before `day` (D3). */
export async function setTakeawayVatRateFrom(tx, productId: string, day: string, rate: string, rates?: AreaVatRates): Promise<void>;
/** A variant follows its parent again: its rows go, or `product.takeaway_vat_history` when that would
 * change a day before `day` or drop a row after it (D4). */
export async function followParentTakeawayVatRate(tx, variantId: string, day: string): Promise<void>;
```
Register `product.takeaway_vat_history` in `packages/menu/src/errors.ts`.

- [ ] **Failing tests:** from Tuesday at 4% on `[start 10%]` gives `[start 10%, Tue 4%]`; again at 21%
  the same day gives `[start 10%, Tue 21%]`; back to 10% the same day gives `[start 10%]` (D5); with
  `[start 10%, 2999-01-01 21%]`, from Tuesday at 4% keeps the 2999 row (D6); a refused rate writes
  nothing; a variant with no rows set to 21% from Tuesday on a parent `[start 10%, Mon 4%]` gives
  `[start 10%, Mon 4%, Tue 21%]`; following again the same day deletes its rows; following again on
  Wednesday is refused `sold_at_own_rate` with `productRate: "4.00"`, rows unchanged; **a variant
  whose rows equal its parent's before today but hold a 2999 row is refused `scheduled_changes`, and
  the 2999 row stays** (D4 (b)); a variant whose own rows equal its parent's on every earlier day and
  hold none later follows again.
- [ ] Run, see them fail (not exported); implement; run the file, `scripts/write-path-tables.test.ts`,
  `errors-reachable` and the fiscal gate; commit.

### Task C1.2: The menu API gets the server's clock

**Files:** `apps/server/src/menu-api-deps.ts:7-15` (`clock: TrustedClock`, `clockUnconfirmed: () =>
boolean`), a new `apps/server/src/takeaway-vat-day.ts` (`takeawayVatDay(tx, deps)`: throws
`clock.unconfirmed` while `clockUnconfirmed()`; else the venue's calendar day of `deps.clock.now()`,
D1), `apps/server/src/boot.ts:3343-3352` (passes `tillClock` and `startClockHolds`),
`apps/server/src/menu-api-errors.ts` (`clock.unconfirmed`: 409), `menu-api.ts:67-77`
(`takeawayVatToday`, from the clock with no refusal: display only); the menu API's test mounts (20
files call `mountMenuApi`, `git grep -ln "mountMenuApi(" -- apps/server/src | wc -l`, run) gain
`clock: systemClock(), clockUnconfirmed: () => false`. Test `apps/server/src/takeaway-vat-day.test.ts`.

- [ ] **Failing tests:** the day of a Madrid venue at 23:30 UTC on the 31st is the 1st; a clock pinned by
  `clockAtIso` gives its day, whatever `Date` says; `clockUnconfirmed` true refuses `clock.unconfirmed`;
  the menu-settings answer carries `takeawayVatToday` while the time waits.
- [ ] Run, fail; implement; run the file, `menu-api.test.ts` and the fiscal gate; typecheck; commit.

### Task C1.3: The editor's save uses it, and refuses a stale change

**Files:** `packages/menu/src/product-editor.ts:104-131` (`readProductEditor` returns
`takeawayVatRateWas`) and `:233-246` (D2's checks against the day handed in, then
`setTakeawayVatRateFrom` or `followParentTakeawayVatRate`); `saveProductEditor` takes `rateDay: () =>
Promise<string>` and calls it only when a rate will be written (D14); `packages/menu/src/product-editor-input.ts:166`
(`takeawayVatRateWas`: any well-formed rate or null; optional; read on updates only),
`packages/shared/src/menu-document/product-types.ts` (`ProductEditorValue.takeawayVatRateWas`,
`ProductEditorSaveBody.takeawayVatRateWas?`, and the `takeawayVatRate` comment at `:176-180`, which
describes the old replacement), `apps/server/src/menu-products-routes.ts:119-201` (both editor routes
hand `() => takeawayVatDay(tx, deps)`), `packages/menu/src/takeaway-vat-rates.ts` (the D12 note on
`setTakeawayVatRate`), `packages/menu/src/errors.ts` (`product.takeaway_vat_changed`),
`menu-api-errors.ts` (both new codes, 409). Tests: `packages/menu/src/product-editor.test.ts`,
`product-editor-input.test.ts`, `apps/server/src/menu-api.test.ts`.

- [ ] **Failing tests** (`product-editor.test.ts`, its `datedRows` and `seedBusinessDay`): a save
  changing 10% to 4% with `takeawayVatRateWas: "10.00"` on day D gives `[start 10%, D 4%, 2999 21%]`;
  **the duty's case:** opened at 10% before a row `D 21%` was inserted, saved untouched
  (`takeawayVatRate` and `takeawayVatRateWas` both `"10.00"`): rows unchanged, other fields saved;
  opened at 10%, row `D 21%` inserted, saved as 4%: refused `product.takeaway_vat_changed` with `rate:
  "21.00"`, nothing saved; the same with `takeawayVatRateWas` missing on an update: refused; a create
  ignores it; `takeawayVatRateWas: "5.00"` (well formed, not pickable) compares rather than being
  refused as invalid; a variant set from its product's to 21% copies (D3); set back the next day:
  refused `product.takeaway_vat_history`; a save that writes no rate does not call `rateDay`, and one
  that does fails `clock.unconfirmed` when `rateDay` throws it. The route answers 409 with each code
  (`menu-api.test.ts`), and a round trip of a read with a changed rate (`menu-api.test.ts:2836-2840`)
  still answers 200.
- [ ] **Changed test check:** `product-editor.test.ts:328-338` "replaces a product's dated rows with one
  from the beginning of time when today's rate changes" becomes "dates a changed rate from today,
  keeping earlier and later rows" (the reversal piece A's D4 asked for). List it in the PR body, with
  every update body that gained `takeawayVatRateWas` (D2's candidates).
- [ ] Run, fail; implement; fix the suites the constraint names; run them, the fiscal gate,
  `errors-reachable` and `personal-log-params`; commit.

### Task C1.4: `updateProduct` stops writing a takeaway rate

**Files:** `packages/menu/src/operations.ts:176-177, 1216` (drop `UpdateProductInput.takeawayVatRate`,
D12); tests `packages/menu/src/menu-document.test.ts:685, 1934-1936` (switch to `setTakeawayVatRate`).

- [ ] Remove the field; typecheck shows its callers; move them to the fixture; run `menu-document.test.ts`,
  `operations.test.ts`, `write-path-tables` and the fiscal gate; commit.

### Task C1.5: Issue keeps the old rate for an earlier meal

**Files:** test `apps/server/src/takeaway-vat-rate-at-issue.test.ts` (beside the describe at
`:335-373`). No production change expected; if one is needed, stop and report.

- [ ] **Tests**, saving through the editor route with the menu API handed the clock the test issues
  with, on the timeline of `:335-373`: Monday 22:00 tab of Croquettes at 4%; Wednesday 11:00 the editor
  sets 21%; the close issues it Thursday 12:00 → supply day `2026-03-17`, `[400]`; the same with the
  edit on Tuesday 11:00 → `[2100]` (D1: its meal's day is Tuesday; the test name says so); a takeaway
  rung up Wednesday 09:00, the edit at 11:00, paid 12:00 → `[2100]`; a variant that took its own 21% on
  Wednesday, on a Monday tab issued at close → its product's 4% (D3).
- [ ] **The held close** (I-1): Tuesday 05:10, the start waiting for its time (`clockUnconfirmed`
  true): the close holds Monday's tab (`issueDue`, `close-of-day.ts:355`, stops at `stopBeforeBill`'s hold), and an editor save setting 21% is
  refused `clock.unconfirmed` with the rows unchanged; the time is then confirmed, the close issues
  the tab → `[400]`; the edit, made after, writes `Tue 21%`.
- [ ] Run them; check them by reverting C1.3's call locally (the Wednesday case must then print
  `[2100]`) and by passing `clockUnconfirmed: () => false` in the held case (the edit then writes
  before the close, and the tab files `[2100]`); run the fiscal gate; commit.

### Task C1.6: The dashboard sends the rate it read

**Files:** first, in a commit of its own that moves code only, `renderTakeawayTax` and `renderTax`
(`apps/dashboard/src/widgets/product-editor.ts:1411-1451`) into a new
`apps/dashboard/src/widgets/product-editor-vat.ts`, taking the editor's values as arguments. Then
`product-editor-model.ts:27-43` (`productEditorSaveBody` keeps `takeawayVatRateWas` from the value
read; it is not a field anyone edits), `product-editor.ts` (on `product.takeaway_vat_changed`, sets
the draft's and the baseline's `takeawayVatRateWas` to the refusal's `rate`, keeping the field's
choice), `product-editor-dialog.ts:295-312` (`#rejectedField` gives `product.takeaway_vat_changed`
and `product.takeaway_vat_history` their own words through `refusalText`, as it does for
`product.offered_as_extra` and `product.name_taken`, instead of `editor.field_rejected`; and hands
the refused `rate` to the editor), `apps/dashboard/src/i18n/codes.ts` (EN and ES for both codes; and
both reasons of the second). Tests `product-editor.test.ts`, `product-editor-dialog.test.ts`.

- [ ] **Failing tests:** the save body carries `takeawayVatRateWas` equal to the rate loaded, and after a
  successful save the next one carries the saved rate; a 409 `product.takeaway_vat_changed` with
  `rate: "21.00"` shows **its own words** under VAT when taken away (not "The box rejected this
  value"), the field keeps 4%, and the next Save sends `takeawayVatRateWas: "21.00"`;
  `product.takeaway_vat_history` shows the words of its reason under the field; `clock.unconfirmed`
  shows its existing words as the bottom message; `product-editor.unsaved.test.ts` passes unchanged.
- [ ] Run, fail; implement; run the editor suites, `product-file-size`, `native-form-fields` and the
  fiscal gate; commit.

### Task C1.7: Docs

**Files:** `apps/server/src/guide/en/products.md:52-53` and `es/products.md:56-57` ("A change applies
to every takeaway ticket from then on…" becomes "A change applies from today to every takeaway
ticket, open orders included; you do not need to publish the menu."); `docs/developers/products.md:196-199`
(an edit is dated from the venue's day it is made, on the server's clock, and refused while the time
waits; meals of earlier days keep their rates; `setTakeawayVatRateFrom`); `docs/backlog/fiscal.md:934-937`
(piece C left: scheduled and bulk changes, the two duties done as D1 states, this plan linked) and
`:996-997` (a wrong rate is corrected on the product from the day of the edit); a dated pointer under
the spec's "The dashboard" naming D1 and D14.

- [ ] Check the guide's words against the screen's; run `guide-content`, `guide-links`,
  `claude-md-pointers` and the fiscal gate; `pnpm -r typecheck`; commit; `/finish-branch`.

---

## PR C2 — a scheduled change for one product

Review: FULL (fiscal), two Codex angles. PR body: D6, D7, D8.

### Task C2.1: Scheduling and removing, in the menu package

**Files:** `packages/menu/src/takeaway-vat-rates.ts`:
- `scheduleTakeawayVatRates(tx, productIds, from, rate, { today, seen? })`: checks each id per D11,
  `from` per D7 against `today`, the rate once; reads every product's own rows in one
  `readOwnTakeawayVatSchedules`; with `seen` (one product only), refuses `changed` when the row on
  `from` is not `seen` (D8); then deletes and inserts in `batches` (D11), D5 applied per product;
- `removeTakeawayVatChange(tx, productId, from, rate, today)` per D8;
- `readTakeawayVatChanges(tx, productIds, today)`: own rows starting after `today` (deleted in
  review, 2026-11-30: nothing called it; `readTakeawayVatRatesOf` in `product-editor.ts` answers one
  product's changes).

`product-editor.ts` (`readProductEditor` returns `takeawayVatChanges: { from: string; rate: string
}[]`, empty for a variant following its product), `packages/shared/src/menu-document/product-types.ts`,
`packages/menu/src/errors.ts` (`product.takeaway_vat_change_gone`). Tests `takeaway-vat-rates.test.ts`,
`product-editor.test.ts`.

- [ ] **Failing tests:** three products scheduled 21% from 2999-01-01 each gain that row and nothing
  else; **600 products in one request** (more than one batch) all gain it, with no query per
  product (count the statements if the store offers a hook; otherwise assert one read of own rows
  and the writes going through `batches`); one deleted among them refuses the whole request and writes nothing;
  a custom-item product refused `product.not_found`; a variant following its product refused; yesterday
  refused `product.invalid { field: "takeawayVatFrom" }`; today allowed (the same row as an edit) _(2026-11-30: without `seen` only; see D7)_;
  with `seen: null` on a day that now holds another manager's 10% row: refused `changed`, row kept;
  with `seen: "10.00"` on that day: replaced; without `seen` (bulk): replaced (D6); removing
  `2999-01-01 21%` deletes it; removing it as `10%` refused `changed`; removing a row that starts today
  refused `started`; the editor value lists the 2999 row and not today's.
- [ ] Run, fail; implement; run these, `write-path-tables`, `errors-reachable` and the fiscal gate;
  commit.

### Task C2.2: The routes and the client

**Files:** `apps/server/src/menu-products-routes.ts` (in `mountMenuProductAvailabilityRoutes`, beside
the availability route at `:87-104` and checking ids the same way: `PUT /management-api/products/takeaway-vat`
`{ productIds, rate, from, seen? }` → 204, `seen` accepted with one product id only (review fix,
2026-11-30: a request naming one product id answers 200 with the DELETE's three fields instead);
`DELETE /management-api/products/:id/takeaway-vat-changes/:from?rate=` → the product's
`{ takeawayVatRate, takeawayVatRateWas, takeawayVatChanges }`; both take `today` from
`takeawayVatDay`, so both refuse `clock.unconfirmed` while the time waits, D14), `menu-api-errors.ts`,
`apps/dashboard/src/api/catalog-api.ts` (two methods). Tests `apps/server/src/menu-api.test.ts`,
`apps/dashboard/src/api/client.test.ts`.

- [ ] **Failing tests:** a manager with `menu.manage` schedules and removes; a person without it is
  refused `authorization.not_permitted`; a malformed body is refused `management.request_invalid` per
  field; `seen` with two ids is refused; with `clockUnconfirmed` true both routes answer 409
  `clock.unconfirmed` and write nothing; the client sends the bodies and paths above.
- [ ] Run, fail; implement; run these, `errors-reachable` and the fiscal gate; commit.

### Task C2.3: The dialog

**Files:** new `apps/dashboard/src/widgets/takeaway-vat-change-dialog.ts`
(`dashboard-takeaway-vat-change-dialog`: a heading, a count or the product's name, **Rate** (`wt-combobox`
of the pick list, required) and **From** (`wt-input type="date"`, required, default its `earliest`
property; the dialog itself refuses a day before `earliest`, D7), an optional note line (D6's and
D10's), Save and Cancel; modelled on `attendance-export-dialog.ts`, with `draftScopeFor` and
`saveActionState`), `apps/dashboard/src/i18n/strings.ts` (EN and ES). Tests
`takeaway-vat-change-dialog.test.ts`, `.unsaved.test.ts`, `.a11y.test.ts` (both themes, its states).

- [ ] **Failing tests:** Save is quiet until both fields are set; a day before `earliest` shows an inline
  error under From and Save stays disabled; Save emits one `save` with `{ rate, from }` (renamed
  `takeaway-vat-save`, and its close `takeaway-vat-close`, in C2's review, 2026-11-30); a refusal
  with a field goes under that field; `product.takeaway_vat_change_gone` and `clock.unconfirmed` show **their
  own words** (`codes.ts`) as the one bottom message, never a generic sentence; closing with a draft
  asks to keep or discard (the unsaved test); axe passes empty, filled, refused and busy.
- [ ] Run, fail; implement; run the three, `native-form-fields`, `no-hardcoded-chrome-views` and the
  fiscal gate; commit.

### Task C2.4: The editor shows and makes scheduled changes

**Files:** `apps/dashboard/src/widgets/product-editor-vat.ts` (under the takeaway field: each change as
"21% from 1 Jan 2027" with **Remove**, then **Change from…**, which opens the dialog with `earliest`
tomorrow and sends `seen`, the change it lists on the chosen day or null; D9 decides where it shows),
`product-editor.ts` (passes the values; the answer replaces the shown changes and, only if the field
is untouched and the change starts today, the field and `takeawayVatRateWas`), `product-editor-dialog.ts`
(calls the client; as built, 2026-11-30: the client is called from `TakeawayVatSchedule` in
`product-editor-vat.ts`). Tests `product-editor.test.ts`.

- [ ] **Failing tests:** a product with a change on 2999-01-01 shows it; Remove calls the route and the
  list empties; a `changed` refusal (from Remove or from Change from…) shows its words and the
  product's rates again; Change from… on a day the list shows empty sends `seen: null`, on a listed
  day its rate; it saves through the route and the new change shows without the product draft changing
  (Save stays quiet); a variant following its product shows neither the list nor the button; none of
  it shows where the area has no takeaway VAT.
- [ ] Run, fail; implement; run the editor suites, `product-file-size` and the fiscal gate; **open the
  editor in both themes and at phone width and look**; commit.

### Task C2.5: Docs

**Files:** `apps/server/src/guide/{en,es}/products.md` `{#vat}`: one sentence each on **Change from…**
("To change the rate from a later day, choose **Change from…**; the change shows here until it
starts"), checked against the screen. Run `guide-content`, `guide-links` and the fiscal gate;
`pnpm -r typecheck`; commit; `/finish-branch`.

---

## PR C3 — "Change takeaway VAT" on many products

Review: FULL (fiscal), two Codex angles. PR body: D6 and D10.

### Task C3.1: Listed variants say whether their rate is their own

**Files:** `packages/shared/src/menu-document/product-types.ts:82-93` (`ListedVariant.ownTakeawayVatRate:
boolean`), `packages/menu/src/operations.ts:1030-1052` (`listProducts`: one `readOwnTakeawayVatSchedules`
over the listed variants' ids) and `:1087-1115` (`groupListedVariants` sets it); the dashboard's
fixtures that build listed variants (`apps/dashboard/src/testing/menu-product-fixture.ts` and those
typecheck finds). Tests `packages/menu/src/product-editor.test.ts` (beside "lists the rate in force on
the venue's date today", `:267-279`).

- [ ] **Failing tests:** a variant following its product lists `false`; one with its own rate equal to
  its product's today lists `true`; one with its own different rate lists `true`; `listProducts`
  makes one more query, not one per variant.
- [ ] Run, fail; implement; run the menu suites, typecheck the dashboard, and the fiscal gate; commit.

### Task C3.2: The selection bar's action

**Files:** `apps/dashboard/src/widgets/product-list-toolbar.ts:165-181` (`productSelectionBar` gains
**Change takeaway VAT**, shown only where the area has takeaway VAT, disabled with nothing selected),
a new `apps/dashboard/src/widgets/product-takeaway-vat-actions.ts` (opens the dialog with `earliest`
today and D6's note, names the selected products' variants whose `ownTakeawayVatRate` is true (D10),
saves through C2's route with no `seen`, then the notice "Takeaway VAT for 12 products is 21% from 1
January 2027"), `product-browser.ts` (wiring; to stay under 1,250, `#availabilityIds` and
`#markAvailability` at `:1014-1040` move into `ProductAvailabilityActions`,
`product-availability-actions.ts`), `strings.ts`. Tests `product-browser.test.ts`,
`product-browser.a11y.test.ts`.

- [ ] **Failing tests:** two products and a category with three more give one request with five ids; a
  variant with its own rate, equal to its product's, is still named in the dialog and not sent; on
  success the notice shows and the selection clears as Mark available's does; a refusal naming a
  deleted product names it and refreshes the list (as `product-availability-actions.ts:63-73`);
  `clock.unconfirmed` shows its own words; the button is absent without takeaway VAT; availability's
  existing cases pass unchanged.
- [ ] Run, fail; implement; run the browser suites, `product-file-size` and the fiscal gate; **look at
  it at phone width**; commit.

### Task C3.3: Docs and the backlog

**Files:** `apps/server/src/guide/en/products.md:27-32`, `es/products.md:29-35` (the Select paragraph
names **Change takeaway VAT**: "choose a rate and the day it starts"); `docs/backlog/fiscal.md:934-937`
(delete the piece C entry); the spec's "The pieces, for planning" C gets a dated "built" pointer.

- [ ] Run `guide-content`, `guide-links`, `claude-md-pointers` and the fiscal gate; `pnpm -r typecheck`;
  commit; `/finish-branch`.

---

## What this plan does not do

- **Date an edit within a day** (D1 (c)): a meal whose day is the edit's day, ticketed after the edit,
  takes the new rate, in the cases D1 names.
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
  editor and then issues under a pinned clock, or sends an update body built from scratch with a
  changed rate.
- The line estimates.
- Whether the store offers a statement-count hook for C2.1's query-count test (the task says what to
  do without one).
- The read's reference to `boot.ts:1682` for import running only at provisioning (cited from the
  read, not re-read).

## Questions for the watcher

★ D1 (today on the server's clock, refused while the time waits, with the same-day cases named; or
(b) from tomorrow), ★ D2 (refuse, then Save again), ★ D4 (refuse a variant's return to its product,
and refuse it while it has scheduled changes, rather than rebuild the schema). Defaults as written;
every other decision is mine, approved with the plan unless the watcher says otherwise.

## Changed after the read

`~/waitron-campaign-l/receipts/vat-rates-c-plan-read.md`, with lane L's rulings:

- **I-1:** D14 now refuses every takeaway-rate write while the start waits for its time; the day comes
  from the server's clock (`tillClock`) through the menu API (C1.2); D1 names the remaining same-day
  cases and keeps today as the default with "from tomorrow" as the ★ alternative and its cost; C1.5
  adds the held-close case.
- **I-2:** the Goal and C1's first line now say "a meal whose day is before the edit's day keeps its
  rate".
- **I-3:** D4 (b): a variant's return to its product is refused while it has rows after today; tested
  in C1.1.
- **I-4:** C3 takes the full path with two Codex angles and a "FISCAL:" first line, as C1 and C2
  do.
- **I-5:** C3.1 adds `ownTakeawayVatRate` to listed variants; "C3 adds no server code" is gone; C3
  resized.
- **M-1:** C1.6 changes `#rejectedField` for the two codes and hands the refused rate back; C2.3 and
  C3.2 test the codes' own words.
- **M-2:** D7 decides it: no `min` on `wt-input`, the dialog checks the day itself.
- **M-3:** D2 says `readProductEditor` returns `takeawayVatRateWas`, check (3) is for updates only, any
  well-formed rate compares, and names the raw-body callers C1.3 lists.
- **M-4:** every task's run line names the fiscal gate.
- **M-5:** the #4599 note lists `product-types.ts`, the at-issue test (its describe's new name and
  place) and `product-editor-input.test.ts`, and asks for line numbers to be re-cited after it lands.
- **M-6:** D8's `seen`: the editor's Change from… is refused when that day holds a change it did not
  show; D6 states the bulk overwrite and the dialog says it.
- **M-7:** D11 and C2.1: one read of own rows, writes in `batches`, a 600-product test.
- **M-8:** the `UpdateProductInput` removal is its own task, C1.4.
