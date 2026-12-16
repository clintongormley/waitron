# A1844 · Open menus and edit products from the ⋮ menu in another tab

## Reuse search

- `rg -n 'itemEditLink|rowHref|addressCategoryId' apps/dashboard/src packages/ui/src` found
  Open and Edit in `apps/dashboard/src/widgets/variant-table.ts`. Reuse the helper with each
  list’s row address.
- `packages/ui/src/components/wt-row-actions.ts` handles focus and dismissal for directly
  slotted anchors. `packages/ui/src/item-edit-link.ts` owns ordinary clicks and leaves new-tab
  gestures to the browser. Keep both unchanged. Products excludes ⋮ from row dragging
  (`widgets/product-list.ts:343–365`), so leave native drag and long press on all three actions.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), approved 24 Nov 2026, pair
  `menus-list-tabs-desktop.png` with [the two list pages](../specs/2026-11-24-menus-list-tabs-design.md#the-menus-page)
  and `products-mock-b2-list.png` / `-b2-tree.png` with [Products §§2–3](../specs/2026-11-24-products-list-redesign-design.md#2-the-row-the-same-in-both-views).
  Use the 7 Dec phone rows (Products right half, Devices m7) and #5870 (12 Dec) in place of the old phone tabs.
- Follow [List rows](../../../DESIGN.md#list-rows) and [A1844 §§2, 4, 6](../specs/2026-12-04-items-open-as-links-design.md)
  (owner, 4 Dec, in words) for this [rollout](2026-12-04-d-a1844-dashboard-item-links.md).

## Pieces used

- Use `itemEditLink` from `packages/ui/src/item-edit-link.ts` with `icon: "menu-open"` for
  Open in Menus and Set menus. Keep its default pencil (`menu-edit`) for Edit in Products.
- Keep `wt-data-table.ts` and `wt-data-table-phone-row.ts` in `packages/ui/src/components/`
  for rows and pinned actions, `wt-row-actions.ts` for ⋮ and `rowActionTail`, and `wt-button.ts`
  for commands. Keep names, formats, dividers and one row link outside the popup.

## Build and checks

Dashboard paths start in `apps/dashboard/src/`. For each group run
`pnpm --filter @waitron/dashboard exec vitest run <src/… files>` and watch the link checks
fail on buttons. Slot `itemEditLink` from `@waitron/ui` directly into ⋮ (`disabled: false`,
default `ownClick`, same `edit-${id}` test id), then rerun to green.

1. In `screens/menus-screen.test.ts` and `screens/set-menus-screen.test.ts`, open ⋮ and check
   `a[data-test="edit-menu-lunch"]` and `a[data-test="edit-daily"]` against `LUNCH_PATH` and
   `/set-menus/menu/daily`. Click Open in Menus and press Enter on Open in Set menus. Expect the named editor and
   one history push. In `screens/menus-screen.ts` use `tabAddress(menu.id, "structure")` and in
   `screens/set-menus-screen.ts` use `setMenuAddress(menu.id)`. Both keep `menus.open`, `menu-open`
   and `#open(menu.id)`.
2. Extend `widgets/product-list.test.ts`’s Edit/Delete cases for bread and variant small.
   Check the Edit anchors against `/products/product/bread` and, with `addressCategoryId` set to `c1`,
   `/products/product/small/category/c1`. Keep menu closure and exactly one matching event.
   Keep the drop and Available checks. Separately cover the queue’s slight movement case on
   the unchanged row link. With reordering on, use `userEvent.dragAndDrop` on
   `tr[data-row-key="bread"] a.row-activate` from x 8 to 11, below 5 px (`widgets/tree-drag.ts:344`).
   Expect one bread edit, no nonempty `drag-items` and no `drop-items`. Allow the empty selection
   sent on release (`widgets/product-list.ts:292–299`). This check can pass before the menu edit.
   In `widgets/product-list.ts` use `productAddress(id, this.addressCategoryId)` with
   `(row.variant ?? row.product).id`, `edit-product`, `menu-edit` and the existing phone/desktop labels.
3. Count `a[href], wt-button` in Menus’ Copy order check, `widgets/product-browser.test.ts`’s
   phone availability case and both order and bounds checks in `widgets/product-list.a11y.test.ts`.
   Check Copy’s variant on the button selected by `duplicate-menu-lunch` (`menus-screen.test.ts:3214`). Rerun all five files, plus
   `screens/products-screen.test.ts` (category Back), `screens/menus-screen.set-menu.test.ts`
   (direct entry) and `packages/ui/src/item-edit-link.test.ts` (Ctrl/Cmd). Run
   `scripts/product-file-size.test.ts` and Lane H’s unchanged `write-path.e2e.test.ts`,
   `inmutabilidad.test.ts`, `till-api.sell-published.test.ts` (Review Focus 1/2) and
   `till-app-menu-refresh.test.ts`.

Update `apps/server/src/guide/{en,es}/products.md` and `docs/backlog.md` A1844. Try Ctrl/Cmd-click,
middle-click and right-click → Copy link. Check the original list stays put and the new tab
opens the menu page or editor over Products. Show open menus and destinations at 390 and 1024 px,
English and Spanish, light and dark, in the PR and to Lane P. Keep images outside Git.

Expect 25–35 added production lines and 50–80 test lines. Stay within Menus 3,335/3,500,
Set menus 509/1,000 and Product list 1,717/1,750 (`wc -l`, `scripts/product-file-size-limits.json`).
Leave category commands, row activators, routing, other item mentions and Lane D’s screens alone.
