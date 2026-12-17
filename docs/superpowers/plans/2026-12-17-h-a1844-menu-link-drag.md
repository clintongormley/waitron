# A1844 · Lane H · Drag menu and dish links to another tab

## Reuse search

`rg -n 'rowLinkDraggable|structureProductEditLink|pointerdown|dragstart|touchstart|contextmenu|reordering' apps/dashboard/src packages/ui/src`
turned up **no row drag or hold on any of the three lists**. Dashboard paths below start in
`apps/dashboard/src/`. This corrects the [8 Dec plan](2026-12-08-h-a1844-native-link-drag.md).

- `dashboard-app.ts:3601–3614` mounts Menus and Set menus separately. Its outside press
  closes a panel (3141–3145). `wt-data-table.ts:3148` drags columns in the chooser.
- Dishes sits inside `screens/set-menus-screen.ts:475` → `widgets/set-menu-editor.ts:171–175`.
  The parent listens for saves. Neither it nor `wt-tabs` takes the row press.
- Only **Structure** here enables reordering (`screens/menus-screen.ts:2240`). Its grip starts
  `TreePointerDrag` in `widgets/menu-structure-table.ts:561–563,1227`. Leave Structure unchanged.

## Current design

For this [rollout](2026-12-04-d-a1844-dashboard-item-links.md), follow
[A1844 §§2, 4.1, 6](../specs/2026-12-04-items-open-as-links-design.md) (owner, 4 Dec, in words).
Disable browser drag and the long-press menu only where rows drag or hold (Lane H queue, watcher 8 Dec).
On 16 Dec at 03:43 the watcher confirmed that the spec and queue suffice for this rule.
Keep [both list pages](../specs/2026-11-24-menus-list-tabs-design.md#the-menus-page) as in
[Current drawings](../../../DESIGN.md#current-drawings), `menus-list-tabs-desktop.png` (24 Nov),
[phone rows](../../../DESIGN.md#list-rows) (7 Dec) and #5870 (12 Dec). Keep
[Dishes as built](../../../DESIGN.md#screens-with-no-approved-drawing). No visual change.

## Pieces used

Reuse `packages/ui/src/components/{wt-data-table,wt-data-table-phone-row,wt-row-actions}.ts`
and `packages/ui/src/row-activate.ts:211–233`. The table default lets the browser drag the
named link. Keep pinned space, focus, touch menus, sibling controls and routes unchanged.

## One pull request

After Claude review and watcher clearance, run the three suites below with
`pnpm --filter @waitron/dashboard exec vitest run src/<file>`. Watch each drag check fail first.

1. In `screens/menus-screen.test.ts:1480` and `screens/set-menus-screen.test.ts:257`, expect
   Lunch and Daily’s main links to be draggable. Keep the exact addresses, labels, plain names,
   click, Enter, single history entry and Back checks. In separate pointer cases for Lunch and Daily, reuse
   `packages/venue-service/src/dashboard/departments-list.test.ts:786–806`’s real Chromium drag from (8,12) to (32,12).
   Expect `dragstart`’s `text/uri-list` to equal the absolute Lunch or Daily address. Check zero opens
   and an unchanged list address. Then move 2 px and check the same link opens exactly once.
   Share the movement helper. Report both distances in the PR (watcher 17 Dec 16:48 on
   Departments, where Chromium started a native drag at 3 px). Keep the Enter cases intact.
2. In `widgets/set-menu-dishes.test.ts:20–60`, check each grouped dish link and Bravas’s
   **Edit product** are draggable. Retain one named row link and both product destinations.
3. Remove only the `rowLinkDraggable` overrides in `screens/menus-screen.ts:2092`,
   `screens/set-menus-screen.ts:367` and `widgets/set-menu-dishes.ts:393`. At line 349 use
   `itemEditLink` from `@waitron/ui` directly for Edit product. Keep `edit-product-${dish.menuItemId}`,
   `productAddress(dish.productId)`, label, enabled state and guarded `#openProduct`.
   Leave `widgets/menu-structure-edit-link.ts:24`’s drag restriction in Structure.
4. Rerun to green, plus `widgets/set-menu-dishes.unsaved.test.ts` (Keep/Discard surcharge),
   `screens/menus-screen.set-menu.test.ts` (Back restores the section) and
   `widgets/menu-structure-table.test.ts:805–854` (reordering enabled, move 8 px on Price,
   grip present, open Daily once). Rerun the flat and tree moved clicks in
   `packages/ui/src/components/wt-data-table.head-and-cells.test.ts`.
   Run `scripts/product-file-size.test.ts` and Lane H’s unchanged queue gates
   `packages/fiscal-verifactu/src/{write-path.e2e,inmutabilidad}.test.ts`,
   `apps/server/src/till-api.sell-published.test.ts` (Review Focus 1 and 2) and
   `apps/till/src/till-app-menu-refresh.test.ts`.

Add Menus, Set menus and dish links to [A1844’s drag list](../../backlog/dashboard.md#a1844-every-item-the-dashboard-opens-is-a-real-link).
Try drag to another tab, Ctrl/Cmd-click, middle-click, right-click Copy link and phone hold.
Inspect at 390 and 1024 px, English and Spanish, light and dark. Show one representative
source and destination pair in the PR. Keep pictures out of Git. Use the normal push hook and current-head CI.

**Estimate** · Product +4/−9 lines. Tests +35–45/−2 including shared test support lines.
