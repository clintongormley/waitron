# A1793 · One drag look for trees and zones (PR 2)

Drag a row in **Menus → Structure**, **Products → Tree**, or **Departments and zones**. A tilted
copy of the row’s leading details follows the pointer vertically. A dashed box marks the row’s
old place, a dashed line marks a drop between rows, and a pale blue dashed outline marks a tree
row you can drop into.

The [design](../specs/2026-12-02-one-drag-look-design.md#why) on main at `3b1bc9ee0a` records
“we should use the same style throughout”. In session `waitron-ec`
(`e1c8d813-e58e-4336-9a81-3b4b8557d72c`), the owner answered **“y”** at 11:31 CET to “Should I go
ahead with the till's look everywhere?” and **“y”** at 12:00 to “Does this look right for the
trees, with the copy narrowed to the name column?” The watcher recorded both answers and named
`approved-tree-up.png` and `approved-tree-down.png` in Lane D’s `questions.md` at 15:03 on 2 December.
PR 1 landed the shared paint in #4991. The tiles and till drags follow in later PRs.

1. **Start in Chromium.** Adapt the lower-sibling and drop-into cases in
   `apps/dashboard/src/widgets/menu-structure-table.test.ts` to measure the copy’s fixed left edge,
   pointer offset, empty source box and dashed target across the pinned menu cell. In
   `product-list.test.ts`, adapt the category-drag case to check the copy keeps the folder icon
   and leaves out availability controls. In `packages/venue-service/src/dashboard/departments-zones-drag.test.ts`,
   adapt the first grip-drag case to check the narrow copy follows the pointer, the source box
   stays in its row and the destination line is dashed. Test the pointer offset in the shared copy
   suite. Keep the one-write-on-release and keyboard
   focus assertions. Observe the visual assertions fail before changing production code.
2. **Reuse the copy and gap in `wt-drag-copy.ts`.** In dashboard `tree-drag.ts`,
   `menu-structure-table.ts` and `product-list.ts`, replace `dragGhost`, its placement and its CSS
   with the shared paint and a Lit copy template. Let the screen render and remove it so
   `liveMediaImage` unsubscribes. Keep the grip, visible arrow, photo or folder icon, name and
   muted count. For a group, keep the first item’s icon or photo and the “N items” label, and
   draw a source box for each marked row. Anchor the natural-width copy to the row’s left edge,
   cap it at the name column width and place its top at pointer Y plus `--wt-space-5` (24 px).
   In `tree-drag.test.ts`, keep the live photo replacement assertion and check the new placement.
3. **Paint without moving hit areas.** Hide source cells with opacity and draw the shared box on
   a positioned row pseudo-element above the pinned cell. Tint drop-into cells, replace their
   solid shadows and start ring with one inset dashed outline above the pinned cell, and keep the
   between-row gap and repaint by key. In venue-service’s `departments-zones-drag.ts` and
   `departments-list.ts`, replace `zone-row-lift` and the clone with `createDragCopy` using the
   zone name and use the shared below-pointer placement in both trees and zones. Use the source
   row’s height for the existing gap. Draw its line dashed and remove the copy on release. On
   keyboard moves, show the destination line and keep the focused grip visible without creating a
   copy. Remove the zone landing fade. Retain the move path, announcements and edge scrolling.
4. **Verify the named suites.** Run `pnpm --filter <package> exec vitest run <files>` for all changed
   tests, including `product-browser.test.ts`, `menus-screen.test.ts`, `menu-structure-table.a11y.test.ts`
   in both themes and the shared copy, reorder and column-arrangement suites. Compare all three real
   screens mid-drag with the approved pictures, in both themes and at wide and phone widths where
   used, for Lane P and then the owner. Update `design-system.md`, `shared-pieces.md` and the
   affected English and Spanish guide sections with one sentence on where to release the row.

Estimate 180–260 added product lines, 120–180 added test lines and up to 25 guide lines.
