# Every dashboard table row opens from a click anywhere on it

Status: plan, 2026-12-03. Branch `table-rows-open-anywhere`, worktree
`~/workspace/worktrees/waitron-table-rows-open-anywhere`.

## The owner's request (2026-12-03)

> it seems that some tables open the edit action wherever you click on the row (other than links
> that are contained within the table), while other rows only open on (eg) the first cell in each
> row. please check all these tables and make them work in the same way

**The rule this plan builds:** in a dashboard table whose rows have one clear open or edit
action, a click anywhere on the row does that action. A link, button, switch, input or row menu
inside the row keeps its own action; a click on the blank space around it opens the row.

This reverses A813 (owner, 2026-10-17, commit `4be612b238`): "a click on blank space beside the
Unpublished changes link must not open the menu". The request above is the newer decision. The
summary to the owner names the reversal.

## What was measured

A Playwright probe on the demo stack (slot 2) visited every dashboard screen and tab, and for the
first clickable row of each `wt-data-table` asked `shadowRoot.elementFromPoint` what a click 6px
inside each cell's end edge would hit. A failing cell (one that would not open the row) prints
`td`; a working one prints the row's `.row-activate` button.

- Whole row works: Access roles, Device profiles, Devices, Orders, Prep stations, Units,
  Departments and zones.
- Dead columns, from `activatesRow: false`: Menus (Status, Online, Starts, Staff; only Name opens),
  Set menus (Offered on), Products (Available), Extras and Options (Used by). By code reading:
  the menu structure table (Price) and both narrow layouts' Name column.
- No whole-row click at all: listed in Tasks 3–5.

## How `wt-data-table` opens a row today

`rowClick` makes each row draw a transparent `.row-activate` button, absolutely positioned over
the whole `tr.clickable` (`packages/ui/src/components/wt-data-table.ts`, styles near line 350).
Controls in cells (`button, a, input, select, label, wt-button, wt-row-actions, wt-relative-time`)
are lifted above it, so they keep their own action. A column with `activatesRow: false` is lifted
above it too (`td[data-row-activate="false"]`), which is what makes the dead columns. A click on a
pinned cell's blank space opens the row through `#openFromPinnedCell`.

## Focus return

A screen whose row click opens a dialog takes the dialog's return-focus element from the table's
`shadowRoot.activeElement` (the row button just pressed), as `units-screen.ts` `#openEdit` does
when called without an event. `rowClick` is called with the row only, never with an event; a
method that needs an event gets an event-free path, never a fake event.

## Tasks

Every task runs in the worktree above. Test first: write the failing case, run it, watch it fail
for the stated reason, then change the code. Run focused tests with
`pnpm --filter <pkg> exec vitest run <file>` (never `pnpm test <file> -t`, which drops `-t`), and
read the `Tests` count. Run the package's `typecheck` and `format:check` (or `pnpm exec prettier
--check <files>`) for the files touched. Commit with `git commit -s`, in plain English.

A "row click" test uses a real `userEvent.click` on a cell that is NOT the first one, at a point
in its blank space (away from any control), and asserts the same outcome the row's Edit/Open item
gives (the same dialog, address or event). Each table also gets one case proving a control inside
the row still does only its own action (the row did not open as well).

### Task 1. Remove the dead columns from the screens

Remove every `activatesRow: false` from screen code, and replace the tests that pin the old
behaviour with tests of the new one:

- `apps/dashboard/src/screens/menus-screen.ts` (four, including the narrow Name column).
  `menus-screen.test.ts`: "opens nothing from a click on its Status cell…" (≈line 1290) and the
  `it.each` "opens nothing from a click on the %s cell's blank space beside its link" (≈2280)
  become "opens the menu from a click on the %s cell's blank space beside its link", same points;
  the link itself still opens only Preview (an existing case covers it: keep it passing).
- `apps/dashboard/src/screens/set-menus-screen.ts` (two).
- `apps/dashboard/src/screens/modifiers-screen.ts` (Used by). The cell's button keeps its action.
- `apps/dashboard/src/widgets/menu-structure-table.ts` (Price). The price control keeps its action.
- `apps/dashboard/src/widgets/product-list.ts` (Available), and the code that existed only for
  that opt-out: the `rowActivate === "false"` check in `#pointerDown`, `#clickAvailableCell` and
  its `@click` binding, and the `activatesRow` pass-through in the column mapping.
  `product-list.test.ts`: "opens and closes a category from the blank Available cell" must still
  pass (the row button now covers that cell). "allows a category drag from the Available cell and
  keeps product availability out of drag": a press on a product's Available **switch** still
  starts no drag (keep that assertion, pressing the switch rather than the cell); a press on the
  blank space of a product's Available cell now behaves like any other blank space of that row.

Grep `activatesRow` afterwards: only `packages/ui` may still name it.

### Task 2. Remove `activatesRow` from `wt-data-table`

With no user left, delete the option so no table can opt a column out again:

- `DataTableColumn.activatesRow` and its doc comment, `data-row-activate` on cells
  (`wt-data-table.ts`, `wt-data-table-report.ts`), the `td[data-row-activate="false"]` style, the
  `column.activatesRow !== false` checks (activator column, pinned-cell click). The activator is
  drawn in the first shown column.
- The `rowClick` doc comment that mentions it.
- Tests in `wt-data-table.test.ts`, `wt-data-table.tree-expansion.test.ts` and
  `wt-data-table.head-and-cells.test.ts` that set `activatesRow` test a removed option: delete
  them, unless a case's assertion also covers something that stays (for example a control in a
  cell keeping its own action, or the pinned cell's blank space opening the row); keep that
  assertion in a case without the option.
- `docs/developers/design-system.md`: the `columns` description in the component table (≈1180),
  the paragraph at ≈2163 ("Set a `wt-data-table` column's `activatesRow: false`…"): replace with
  the rule in this plan's opening (a click anywhere on a clickable row opens it; the listed
  controls are lifted above the row's button and keep their own actions; there is no per-column
  opt-out). Grep the file for `activatesRow`, `data-row-activate`, "blank space" and "opens
  nothing" and fix every sentence the change makes false, including any Menus/Set menus/Products
  paragraph describing the old dead columns.

This task changes a shared package's public type: `pnpm --filter @waitron/ui typecheck` and the
dashboard's and every other dependent's typecheck must pass. It gets a per-task review.

### Task 3. Add row click to six tables whose action needs no event

Each sets `.rowClick` and `.rowClickLabel` (an accessible name like the Edit item's, naming the
row: reuse an existing string such as `action.edit` + name where one exists; add English and
Spanish strings only if none fits).

- `apps/dashboard/src/widgets/staff-list.ts`: dispatch the same `edit-person` event as the Edit
  item (`#edit`), without an event. Test in `staff-list.test.ts`.
- `packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts` (Filing cases): `this.#open(row)`
  as View does. Test in `fiscal-filing-screen.test.ts`.
- `apps/dashboard/src/screens/themes-card.ts`: only while `canEdit`; `rowActivation` answers
  `"none"` for a row whose `view` is `null` (the built-in theme), `"click"` otherwise; the click
  calls `this.#edit({ id: view.id })`. Tests in `themes-card*.test.ts`: a custom theme row opens
  the editor; the built-in row draws no row button; without `canEdit` no row button.
- `apps/dashboard/src/screens/units-screen.ts` (the "in use" products table in the in-use
  dialog): dispatch `wt-edit-product` as the row's Edit button does. While `selectingProducts`
  the row click must not also edit (check what the table's selection does with `rowClick`; if a
  click there toggles selection, keep that and leave `rowClick` unset in selection mode).
- `apps/dashboard/src/screens/tax-office-screen.ts` (Invoices): `void this.#open(invoice)`, as the
  number button does. The number button stays.
- `apps/dashboard/src/screens/content-languages-screen.ts`: `this.#open(code, true)` (Edit all).

### Task 4. Add row click to five tables whose action takes an event today

- `apps/dashboard/src/screens/payments-screen.ts` (Card readers): `this.#openEditor(reader, "edit")`;
  do nothing while `this.busy` (the menu items are disabled then). Focus return per "Focus
  return" above.
- `apps/dashboard/src/screens/printers-screen.ts`, Printers table: the same as the name button,
  `#showPrinterStatus(printerRowId(r), opener)` with the opener from the table's active element.
  Print agents table: what the Edit item does (reset `formAttempted` and `errorKey`, remember the
  opener, `#editAgent(agent)`). Leave the print queue and discovered-printers tables alone.
- `apps/dashboard/src/screens/modules-screen.ts`: card-provider rows that have a settings panel
  open `#configure` (give it an event-free path that takes the opener element); every other row
  answers `"none"` from `rowActivation`.
- `apps/dashboard/src/widgets/menu-publications.ts`: Move (`#openSchedule(edition)` after
  remembering the opener); `#rememberRowMenu` needs `closest("wt-row-actions")`, so add an
  event-free path rather than calling it without an event.
- `apps/dashboard/src/widgets/set-menu-dishes.ts`: a dish with variants opens `showVariants(dish)`;
  a dish without answers `"none"`. The surcharge price input and the dish link keep their actions.

### Task 5. The two hand-built tables that open only from a name or a menu

Follow the product editor's attached-lists table (`apps/dashboard/src/widgets/product-editor.ts`,
`.row-activate` at ≈1867, styles and its "attached row" tests in `product-editor.test.ts`): a
transparent `button.row-activate` over the row, controls lifted above it, the same hover paint.

- `apps/dashboard/src/widgets/course-list.ts`: the row does what its name button does
  (`#open(course.id, course.name)`). The name button may become plain text if the row button
  replaces it, provided keyboard users keep one focus stop that opens it.
- `packages/adjustments/src/dashboard/reason-tables.ts` (rendered from `reasons-screen.ts`): the row
  does what the menu's Edit does (`#open({ reason }, opener)`), the opener being the row button.

### Task 6. Guard, rule and docs

- A guard `scripts/table-rows-open.test.ts`: every non-test `.ts` file under `apps/` and
  `packages/*/src` that renders `<wt-data-table` and has a row-menu item with
  `icon="menu-edit"` or `icon="menu-open"` also sets `.rowClick=`. It reads text, so it is weaker
  than its name (one file, several tables). Prove it by deletion: remove one screen's `.rowClick`
  and watch it fail naming that file.
- `.claude/rules/ui.md`, under the `wt-data-table` lines: "**A table row with an open or edit
  action opens from a click anywhere on it; only the controls inside it keep their own action, and
  no column opts out** (owner, 2026-12-03, reversing A813). Guard: `scripts/table-rows-open.test.ts`,
  weaker than its name: it reads one file's text, not each table." The rules file's guard pointer
  test (`scripts/claude-md-pointers.test.ts`) must pass.
- Guides (`apps/server/src/guide/en|es`): change only a sentence the change makes false. Opening a
  row by clicking it is found by trying, so no new guide sentence.
- `docs/backlog.md`: delete any entry this finishes (grep "row", "click", "A813").

## Out of scope

Read-only reports (sales, top sellers, backup audit, handover intervals, adjustment entries,
invoice customer search), Servers (only administrative actions), Alerts ("Go to" exists on some
rows only and is navigation), the devices pairing list, the print queue, discovered printers,
grids and calendars whose actions are per cell, and tables outside the dashboard.
