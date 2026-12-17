# A1844 · Lane H · Drag from the body of a Products row to another tab

## Reuse search

`rg -n 'rowLinkDraggable|dashboard-product-(browser|list)|TreePointerDrag' apps packages -g '!*.test.ts'`
and [Shared pieces](../../developers/shared-pieces.md) show how Departments uses the table’s
per-row callback (`packages/venue-service/src/dashboard/departments-list.ts:606`).
Dashboard paths below start in `apps/dashboard/src/`.

- `screens/products-screen.ts:644` mounts `widgets/product-browser.ts:1050–1067`, which
  passes Select mode to both `selecting` and `reordering`. Switching views clears ticks and
  keeps Select (377–399, 984–997). The bare `widgets/product-list.ts:181–188` defaults to
  Tree with reordering on even when `selecting` is false.
- `widgets/product-list.ts:343–379` skips List, trees without reordering and variants.
  In Tree with Select on, an unticked product moves alone (261–272). Keep
  `widgets/tree-drag.ts:324–356` for primary presses, the Ctrl-mouse exception and the 5 px threshold.

## Current design

Follow the [rollout](2026-12-04-d-a1844-dashboard-item-links.md) and [A1844 §§2, 4.1, 6](../specs/2026-12-04-items-open-as-links-design.md)
(owner, 4 Dec 2026, in words). The watcher’s 8 Dec queue correction supersedes the
[blanket drag setting](2026-12-06-d-a1844-product-row-links.md). Keep the [24 Nov Products
frames](../../../DESIGN.md#current-drawings) `shots/products-mock-b2-list.png` and
`-b2-tree.png` ([§§2, 3, 5](../specs/2026-11-24-products-list-redesign-design.md)).
On phones keep the right half of `products-today-vs-rows.png` (7 Dec) and the
[Tree and variant counts](../../../DESIGN.md#list-rows) (8 Dec, Tree build 10 Dec). No look change.

## Pieces used

Keep `packages/ui/src/components/{wt-data-table,wt-data-table-phone-row,wt-row-actions}.ts`
for rows, counts and ⋮. `packages/ui/src/row-activate.ts:208–233` applies the callback to
the named link only. Keep pinned space, focus, Available, selection cells and Edit intact.
On touch, only the grip starts a move. Keep scrolling and the browser’s long-press menu on the link.

## Test first

After Claude review and watcher clearance, run each file with
`pnpm --filter @waitron/<package> exec vitest run src/<file>`. Watch the new true checks fail.

1. In `widgets/product-browser.test.ts:1203–1226`, extend the view switch test. Use `tableOf`
   to read `draggable` on Cola’s `a.row-activate` in List, with Cola ticked in List, in Tree
   with zero ticks and back in List. Expect true, true, false, true.
   On the final switch to Tree, leave Select and check that Cola’s link becomes draggable again.
2. In `widgets/product-list.test.ts:1043–1116`, expand Bun in the reorderable Tree. Expect
   `draggable` false for Bun and true for Small. Keep both addresses, click and Enter. For Bread, assert
   draggable with reordering off and change only that click from 12 to 2 px (x 8 to 10).
   Keep 3 px with reordering on, one edit, no nonempty drag keys and no drop. Keep real
   moves from both the main and pinned links to Food without editing or selecting text.
3. In `widgets/product-list.ts:1689` give `rowLinkDraggable` a `ListRow` callback returning
   false only for `view === "tree"` with `reordering` on, `kind === "product"` and
   `variant === null`. Keep `navigation.ts`’s `productAddress` and the existing pointer handler.
4. Rerun both suites to green, including touch grip and multi-selection. Reuse
   `packages/ui/src/components/wt-data-table.head-and-cells.test.ts:1384–1437` for mixed
   rows, a 24 px drag carrying the absolute URL without opening, and a 2 px click.
   Run Lane H’s unchanged gates in `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`,
   `apps/server/src/till-api.sell-published.test.ts` (Review Focus 1 and 2) and
   `apps/till/src/till-app-menu-refresh.test.ts`. Stop if the golden hash would change.

Add Products to [A1844’s drag list](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link)
with the exception for products in Tree while Select is on.
Drag from the row body to another tab. Leave the pinned ⋮ cell alone. Try Ctrl/Cmd-click, middle-click, Copy link, phone hold and Back.
Check 390 and 1024 px in English and Spanish, light and dark. Show the source list and
the new tab with its editor open in the PR. Keep pictures out of Git. Run the normal push
hook and check CI on the current head.

**Estimate** · Production +3/−1 lines. Tests +12–19/−1 lines.
