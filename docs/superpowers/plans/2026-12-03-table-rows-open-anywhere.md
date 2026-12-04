# Every dashboard table row opens from a click anywhere on it

Status: plan, 2026-12-03, revised after its fresh-context review. Branch `table-rows-open-anywhere`,
worktree `~/workspace/worktrees/waitron-table-rows-open-anywhere`.

## The owner's request (2026-12-03)

> it seems that some tables open the edit action wherever you click on the row (other than links
> that are contained within the table), while other rows only open on (eg) the first cell in each
> row. please check all these tables and make them work in the same way

**The rule this plan builds:** in a dashboard table whose rows have one clear open or edit
action, a click anywhere on the row does that action. A link, button, switch, input or row menu
inside the row keeps its own action; a click on the blank space around it opens the row.

**One exception, the owner's answer of 2026-12-03:** the Products list's Available cell keeps its
blank space out of row opening, as the owner-approved Products spec says
(`docs/superpowers/specs/2026-11-24-products-list-redesign-design.md`, §3: "Nothing in the
Available cell opens the product: with today's row a click 3 px beside the switch did"). Asked
whether that or the new rule wins, the owner chose "Keep the exception". So `activatesRow: false`
stays in `wt-data-table`, with that column as its only user.

**This reverses A813** (owner, 2026-10-17, commit `4be612b238`): "a click on blank space beside
the Unpublished changes link must not open the menu". The request above is the newer decision and
explicitly excepts only links. The summary to the owner names the reversal.

## What was measured

A Playwright probe on the demo stack (slot 2) visited every dashboard screen and tab, and for the
first clickable row of each `wt-data-table` asked `shadowRoot.elementFromPoint` what a click 6px
inside each cell's end edge would hit. A cell that would not open the row printed `td`; one that
would printed the row's `.row-activate` button. Both answers appeared.

- Whole row works: Access roles, Device profiles, Devices, Orders, Prep stations, Units,
  Departments and zones.
- Dead columns, from `activatesRow: false`: Menus (Status, Online, Starts, Staff; only Name
  opens), Set menus (Offered on), Products (Available — stays), Extras and Options (Used by). By
  code reading: the menu structure table (Price) and both narrow layouts' Name column.
- No whole-row click at all: the tables in Tasks 4–7.

## How `wt-data-table` opens a row today

`rowClick` makes each row draw a transparent `.row-activate` button, absolutely positioned over
the whole `tr.clickable` (`packages/ui/src/components/wt-data-table.ts`, styles near line 350).
Controls in cells (`button, a, input, select, label, wt-button, wt-row-actions, wt-relative-time`)
are lifted above it, so they keep their own action. A column with `activatesRow: false` is lifted
above it too. A click on a pinned cell's blank space opens the row through `#openFromPinnedCell`.
`rowClick` is called with the row only. `selectable` does not change whether a row clicks
(`wt-data-table.ts` ≈3250); the Products list keeps its row click while selecting.

## How every task tests

Test first: write the failing case, run it, watch it fail for the stated reason, then change the
code. Run focused tests with `pnpm --filter <pkg> exec vitest run <file>` (never
`pnpm test <file> -t`, which drops `-t`), and read the `Tests` count. Run the package's
`typecheck` and prettier on the touched files. Commit with `git commit -s`, in plain English.

**A row-click case** follows `apps/dashboard/src/screens/menus-screen.test.ts` ≈2298–2305: pick a
point in the blank space of a cell that is NOT the first one; assert that
`table.shadowRoot.elementFromPoint(x, y)` at that point is the row's `.row-activate` button; then
`userEvent.click(cell, { position, force: true })` (a plain click times out, because the row
button intercepts it — measured by the plan review). Assert the same outcome the row's Edit/Open
item gives (the same dialog, address or event), exactly once. (Later on 2026-12-03 these steps
moved into `rowBlankSpot` and `clickRowBlank` in `packages/ui/src/test-helpers.ts`, which every
row-click case now calls.)

**A control case:** one control inside the row (its link, button or menu) still does only its own
action, and the row did not open as well.

**A focus case**, for every row click that opens a dialog: after the dialog closes, focus is on
that row's `.row-activate` button. It must fail if the opener is dropped (for example payments
falling back to its `h1`).

**File-size caps** (`scripts/product-file-size-limits.json`, default 1,000 lines) are near for
`printers-screen.ts` (5745 of 5750), `wt-data-table.ts` (3453 of 3500), `menu-publications.ts`,
`units-screen.ts` (962 of 1000). Where new code does not fit, move existing code into a new file
in the same change; never raise a cap (that needs the watcher's or owner's approval).

## Tasks

### Task 1. `rowClick` passes the row's button as the opener (packages/ui)

`rowClick` becomes `(row: Row, opener: HTMLElement) => void`: the second argument is the row's
`.row-activate` button, both when that button is clicked and when a pinned cell's blank space
opens the row. Existing callers that take one argument keep working. Reading the focused element
instead is not reliable: WebKit does not focus a button on click (believed, not tested; the
argument removes the question). Tests in `wt-data-table.test.ts`: the opener passed is the row's
button, for a click on the button and on a pinned cell's blank space, flat and tree. Update the
`rowClick` doc comment and `docs/developers/design-system.md`'s `wt-data-table` entry. Keep
`wt-data-table.ts` within its cap. **Per-task review**: this changes a shared package's public
type; every dependent's typecheck must pass.

### Task 2. Menus and Set menus lose their dead columns

Remove every `activatesRow: false` from `apps/dashboard/src/screens/menus-screen.ts` (four,
including the narrow Name column) and `set-menus-screen.ts` (two). In `menus-screen.test.ts`:

- "opens nothing from a click on its Status cell…" (≈1290) and the `it.each` "opens nothing from a
  click on the %s cell's blank space beside its link" (≈2280) become "opens the menu from a click on
  the %s cell's blank space beside its link", same points, asserting the menu opens once; the
  link itself still opens only Preview (keep that case passing).
- ≈2314 "keeps the focus on a row's open button when the list narrows…": its assertion that the
  activator moved to another cell (≈2327) changes to the first cell; keep the focus assertion.
- ≈2336 "opens the menu once from a real click on the phone-width Actions cell's blank space":
  adjust only what asserted the activator's cell.

Set menus: a row-click case on the Offered on cell.

### Task 3. Extras/Options and the structure table lose theirs; the guard

- `apps/dashboard/src/screens/modifiers-screen.ts` (Used by). Tests ≈845 and ≈898 in
  `modifiers-screen.test.ts` ("keeps an unused … Used by cell outside row activation") become
  row-click cases on that cell's blank space; the cell's button keeps its action (control case).
- `apps/dashboard/src/widgets/menu-structure-table.ts` (Price): row-click case on the Price
  cell's blank space; the price control keeps its action.
- New guard `scripts/row-opt-out.test.ts`: outside `packages/ui/src/components/wt-data-table*`
  and tests, `activatesRow` appears only in `apps/dashboard/src/widgets/product-list.ts`. Prove it
  by deletion: add `activatesRow: false` to another screen temporarily and watch it fail naming
  that file. It reads text, so a spelling it does not search for escapes it.

### Task 4. Row click on Staff, Filing cases and Invoices

Each sets `.rowClick` and `.rowClickLabel` (an accessible name like the Edit/View item's, naming
the row; reuse existing strings where they fit, add English and Spanish only if none does).

- `apps/dashboard/src/widgets/staff-list.ts`: dispatch the same `edit-person` event as the Edit
  item, without an event. Tests in `staff-list.test.ts` (row click; the Edit item still opens once).
- `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts` (Filing cases): `this.#open(row)`
  as View does; give the `case-details` modal the row's opener for focus return (focus case).
- `apps/dashboard/src/screens/tax-office-screen.ts` (Invoices): `void this.#open(invoice)`, as the
  number button does; the number button stays (control case: it opens the invoice once).

### Task 5. Row click on Appearance themes and Translations

- `apps/dashboard/src/screens/themes-card.ts`: only while `canEdit`; `rowActivation` answers
  `"none"` for a row whose `view` is `null` (the built-in theme), `"click"` otherwise; the click
  calls `this.#edit({ id: view.id })`. Tests: a custom theme row opens the editor; the built-in row
  draws no row button; without `canEdit` no row button.
- `apps/dashboard/src/screens/content-languages-screen.ts`: `this.#open(code, true)` (Edit all),
  in both layouts. The Missing translations button keeps its own action (control case).

### Task 6. Row click on Card readers and the Units in-use list

- `apps/dashboard/src/screens/payments-screen.ts` (Card readers): `this.#openEditor(reader, "edit")`
  with the opener from Task 1 (add an opener parameter or an event-free path; the method already
  accepts no event, `payments-screen.ts` ≈424/950); do nothing while `this.busy`, when the menu's
  items are disabled. Focus case.
- `apps/dashboard/src/screens/units-screen.ts`, the in-use products table in the in-use dialog:
  dispatch `wt-edit-product` as the row's Edit button does (`#editProduct` takes an event only to
  stop propagation: give it an event-free path). The row keeps its click while selecting
  products, as the Products list does; the selection box keeps its own action (control case).
  Keep the file within its cap.

### Task 7. Row click on Printers, Print agents and Modules

- `apps/dashboard/src/screens/printers-screen.ts`. Printers table: the same as the name button,
  `#showPrinterStatus(printerRowId(r), opener)`. Print agents table: what the Edit item does
  (reset `formAttempted` and `errorKey`, remember the opener, `#editAgent(agent)`). Focus cases.
  The file has 5 lines to spare: move existing code into a new file first to make room. Leave
  the print queue and discovered-printers tables alone.
- `apps/dashboard/src/screens/modules-screen.ts`: card-provider rows with a settings panel open
  `#configure` with the opener (an event-free path); every other row answers `"none"`.

### Task 8. A shared row button for hand-built tables, and its first users

Four hand-built tables need the same "button over the row" (two have it already, copied by hand).
Add one shared piece to `packages/ui` (a style block and a template for the button, beside other
shared table helpers such as `ReorderController`): the button covers its `tr`, the listed controls
are lifted above it, and a hovered or focused row paints `--wt-color-surface-lifted` (the page
colour `wt-data-table` uses), overridable through one custom property. Add it to
`docs/developers/shared-pieces.md` if that file exists, and the design-system catalogue. A new
`wt-*` element would need a token-painting test and an axe test in both themes; a plain helper
needs its own tests.

First users, in this task:

- `apps/dashboard/src/widgets/course-list.ts`: the row does what its name button does
  (`#open(course.id, course.name)`), keeping one keyboard stop that opens it.
- `packages/adjustments/src/dashboard/reason-tables.ts` (rendered from `reasons-screen.ts`): the row
  does what the menu's Edit does (`#open({ reason }, opener)`), the opener being the row button.

### Task 9. Move the two existing hand copies onto it

`apps/dashboard/src/widgets/product-editor.ts` (≈372 styles, ≈1722 button) and
`apps/dashboard/src/widgets/variant-table.ts` (≈145–160, ≈365) use the shared piece, keeping their
dialog colour `--wt-color-bg` through its custom property (`variant-table.ts` ≈145 says why). Their
existing "attached row" and row tests must pass unchanged.

### Task 10. Rule and docs

- `.claude/rules/ui.md`, under the `wt-data-table` lines: "**A table row with an open or edit
  action opens from a click anywhere on it; only the links and controls inside it keep their own
  action** (owner, 2026-12-03, reversing A813). The one column whose blank space opens nothing is
  the Products list's Available (owner, 2026-11-24 spec §3, kept 2026-12-03). Guard:
  `scripts/row-opt-out.test.ts`, weaker than its name: it covers only the opt-out, by text; nothing
  checks that a table with an Edit item opens on a row click." `scripts/claude-md-pointers.test.ts`
  must pass.
- `docs/developers/design-system.md`: the paragraph at ≈2163 ("Set a `wt-data-table` column's
  `activatesRow: false`…") says the option is for the Available cell only, and why. Grep the file
  for `activatesRow`, `data-row-activate`, "blank space" and "opens nothing" and fix every
  sentence the change makes false, including Menus/Set menus/Extras paragraphs describing dead
  columns.
- Guides (`apps/server/src/guide/en|es`): change only a sentence the change makes false. Opening a
  row by clicking it is found by trying, so no new guide sentence.
- `docs/backlog.md`: delete any entry this finishes (grep "row", "click", "A813").

## Out of scope

Read-only reports (sales, top sellers, backup audit, handover intervals, adjustment entries,
invoice customer search, the menu document tree), Servers (only administrative actions), Alerts
("Go to" exists on some rows only and is navigation), the devices pairing list, the print queue,
discovered printers, Menu publications (Move and Cancel weigh the same, and only queued rows have
either), Set-menu dishes (the dish link opens the product, so a row click beside it would do
something different), grids and calendars whose actions are per cell, and tables outside the
dashboard.
