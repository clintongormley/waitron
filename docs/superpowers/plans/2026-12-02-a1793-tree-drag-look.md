# A1793 · One drag look for trees and zones (PR 2)

Drag a row in **Menus → Structure**, **Products → Tree**, or **Departments and zones**. A tilted
copy of the row’s leading details follows the pointer vertically. A dashed box marks the row’s
old place, a dashed line marks a drop between rows, and a pale blue dashed outline marks a tree
row you can drop into.

The [design](../specs/2026-12-02-one-drag-look-design.md#why) on main at `3b1bc9ee0a` records
“we should use the same style throughout”. In session `waitron-ec`
(`e1c8d813-e58e-4336-9a81-3b4b8557d72c`), the owner answered “y” at 11:31 CET to using the
till’s look everywhere and at 12:00 to the narrower tree copy in `approved-tree-up.png` and
`approved-tree-down.png`. The watcher relayed those answers at 15:03 on 2 December. PR 1
landed the shared paint in #4991. Shortcut tiles and the till’s two drags follow in later PRs.

1. **Start in Chromium.** Adapt the lower-sibling and drop-into cases in
   `apps/dashboard/src/widgets/menu-structure-table.test.ts` to measure the copy’s fixed left edge,
   pointer offset, empty source box and dashed target across the pinned menu cell. In
   `product-list.test.ts`, adapt the category-drag case to check the copy keeps the folder icon
   and leaves out availability controls. In `packages/venue-service/src/dashboard/departments-zones-drag.test.ts`,
   adapt the first grip-drag case to check the copy contains the zone’s name and grip, the source
   box stays in its row and the destination line is dashed. Keep the one-write-on-release and
   keyboard focus assertions. Run each changed case and observe the expected visual assertion fail.
2. **Reuse the shared copy and gap.** Extend `packages/ui/src/components/wt-drag-copy.ts` so the
   copy accepts the caller’s leading content and can sit below the pointer by `--wt-space-5`.
   Keep the list and Customise placement and their existing tests. In the dashboard’s
   `tree-drag.ts`, `menu-structure-table.ts` and `product-list.ts`, use the leading grip, visible
   arrow, photo or folder icon, name and existing muted count or multi-selection label. Keep the
   live square-photo replacement case in `tree-drag.test.ts`. Paint the source box and inset
   target outline across the pinned last cell without changing measured row geometry. Keep the existing
   between-row gap and the marks redrawn by row key after refresh.
3. **Use the copy in Departments and zones.** In venue-service’s `departments-zones-drag.ts` and
   `departments-list.ts`, replace the cloned table row with the zone grip and name, use the
   shared source-box paint and draw the existing destination gap’s line dashed. Keep the
   gathered drop positions, edge scrolling, keyboard position announcements and focus return.
   The keyboard keeps its destination indicator as you step through positions.
4. **Rerun the named suites.** Run each file with its package’s `pnpm --filter <package> exec
   vitest run <files>`, including `wt-drag-copy.test.ts`, `wt-drag-copy.a11y.test.ts`,
   `reorder-table.test.ts` and `wt-data-table.column-arrangement.test.ts`. Capture all three
   real screens mid-drag in light and dark, wide and phone where used, beside the approved
   tree pictures for Lane P and then the owner. Describe the feedback in
   `docs/developers/design-system.md` and the English and Spanish `products.md` and
   `table-service.md` guides.

Estimate 180–260 added product lines, 100–150 added test lines and up to 25 guide lines.
