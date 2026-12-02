# A1793 · One drag look for lists (PR 1)

Drag a row in a dashboard reorderable list or a table’s Customise dialog. A tilted copy of its
grip and name follows the pointer vertically from the list’s left edge. A dashed box marks where
the row will land. Other rows slide aside, or move at once with reduced motion.

The owner said “we should use the same style throughout” in waitron-ec on 2 December, recorded
in the [design](../specs/2026-12-02-one-drag-look-design.md#why) on main at `3b1bc9ee0a`.
Trees and Departments and zones, shortcut tiles and the till are later slices. The till slice
waits for #4942. Floor-plan placement and photo cropping are outside A1793.

1. **Start with two failing Chromium cases.** In `packages/ui/src/reorder-table.test.ts`, adapt
   “moves the dragged row by exactly as far as the pointer has moved” to measure a centred copy
   following the pointer between rows while the gap stays in the layout. Cross a row and check the
   gap moves to the new slot. In `packages/ui/src/components/wt-data-table.column-arrangement.test.ts`,
   open the real Customise dialog and drag M1 into the lower quarter of M3. Check that the copy is
   visible in the modal and centred at the pointer while the gap begins at the shifted M3’s bottom.
   Check that the copy contains only grip and name, lets hits through and leaves focus alone.
   Assert the order and saved value change once on release and never while held. Run both cases
   and see them fail on the missing copy or gap before writing production code.
2. **Share the paint.** `packages/ui/src/components/wt-drag-copy.ts` draws the decorative copy
   from the existing grip icon and row label and shares the gap CSS. Use the spec’s token styles
   and `-1.5deg` tilt. Keep the copy inert, hidden from assistive technology and transparent to
   pointer hits. Use `renderedParent` to mount the fixed copy inside the nearest native modal,
   outside its scroller, or in the list’s shadow root next to its scroller. Remove it through the
   existing drag cleanup. `wt-drag-copy.test.ts` checks token overrides and `wt-drag-copy.a11y.test.ts`
   checks the active copy in light and dark.
3. **Keep the ordering paths.** In `packages/ui/src/reorder-table.ts`, keep `model.move` at each
   crossing. Paint the gap on the keyed row in its live slot and make `#follow` move the copy.
   Hide the row’s contents visually while keeping its dimensions and current focus. In
   `packages/ui/src/components/wt-data-table.ts`, keep the 5 px threshold, resting hit boxes
   and neighbour shifts. Position the gap at the target’s top when moving up or its bottom less
   the dragged row’s height when moving down. Outside the targets it stays at the source. Keep
   `#moveColumn` on valid release only. Retain the current edge scrolling, pointer cancellation,
   Escape, keyboard moves and release slide, with the copy supplying the release position.
   Remove old raised-row styles in `apps/dashboard/src/widgets/{variant-table,product-editor}.ts`
   and `packages/adjustments/src/dashboard/reason-tables.ts`. Keep the data table within its cap.
4. **Run green and show the result.** Rerun the touched suites with each package’s
   `pnpm --filter <package> exec vitest run <files>`. Preserve the existing scroll, release,
   reduced-motion, cancel and cleanup assertions in `reorder-table.test.ts` and
   `wt-data-table{,.column-arrangement,.a11y}.test.ts`. Update the dashboard variant and product
   editor tests where they pin the lifted row. Capture each affected list and Customise mid-drag
   against `approved-list.png`, across both themes and at phone width where used. Save the
   pictures in lane receipts for Lane P and the owner. Update the lifted-surface, primitive and
   Customise passages in `docs/developers/design-system.md` and Motion in `DESIGN.md` for PR 1.

**Estimate.** 150–210 production lines, 170–240 test lines and up to 25 documentation lines.
