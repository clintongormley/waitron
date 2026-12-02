# A1793 · One drag look for lists (PR 1)

Drag a row in a dashboard reorderable list or a table’s Customise dialog. A tilted copy of its
grip and name follows the pointer vertically from the list’s left edge, stopping at its top or
bottom. A dashed box marks where the row will land. Other rows slide aside, or move at once with
reduced motion. When released, the row appears in its settled slot.

The [design](../specs/2026-12-02-one-drag-look-design.md#why) on main at `3b1bc9ee0a` quotes the owner: “we should use the same style throughout”. In session `waitron-ec`
(`e1c8d813-e58e-4336-9a81-3b4b8557d72c`), the owner answered “y” to using the till’s look throughout
at 11:31 CET, the narrow tree copy at 12:00, the simple list mock-up at 12:01, the tile gap at 12:02
and the sent-group drag at 12:26 on 2 December. The watcher recorded these at 15:03 and cleared
this plan at 15:05 after Claude’s review. Trees and
Departments and zones, shortcut tiles and the till are later slices. The till keeps its own
painting until its slice, which waits for #4942. Floor-plan placement and photo cropping are
outside A1793.

1. **Start with two failing Chromium cases.** In `packages/ui/src/reorder-table.test.ts`, adapt
   “moves the dragged row by exactly as far as the pointer has moved” to measure a centred copy
   following the pointer between rows while the gap stays in the layout. Check its computed dashed
   outline and cross a row to check the gap moves to the new slot. In
   `packages/ui/src/components/wt-data-table.column-arrangement.test.ts`,
   open Customise and drag M1 into the lower quarter of M3. Check that the copy’s rendered parents
   reach the open native modal and the copy centres on the pointer while the dashed gap begins
   at the shifted M3’s bottom. The copy has only grip and name, lets hits through and leaves
   focus alone. Assert the order and saved value change once on release and never while held.
   See both cases fail on the missing copy or gap before writing production code.
2. **Share the paint.** A plain helper in `packages/ui/src/components/wt-drag-copy.ts` draws the decorative copy
   from the existing grip icon and row label and shares the gap CSS. Use the spec’s token styles
   and `-1.5deg` tilt. Keep the copy inert, hidden from assistive technology and transparent to
   pointer hits. Mount the fixed copy inside the editor's modal when the editor owns one, or in the
   reorder host’s shadow root for other lists. In Customise, mount it beside `.columns-list` as a
   child of the `wt-dialog`. Remove it through existing drag cleanup.
   Size the copy to the grip and name columns and the height of the grabbed row. The dashed gap
   ends at the outline of the cells, including when a table stretches its rows farther.
   `wt-drag-copy.test.ts` checks token overrides and `wt-drag-copy.a11y.test.ts` checks the
   active copy in light and dark.
3. **Keep the ordering paths.** In `packages/ui/src/reorder-table.ts`, keep `model.move` at each
   crossing. Paint the gap with a positioned `::after` on the keyed row and make `#follow` move the
   copy. Set dragged cells’ opacity to zero to keep their dimensions and current focus. In
   `packages/ui/src/components/wt-data-table.ts`, keep the 5 px threshold, resting hit boxes
   and neighbour shifts. Position the gap at the target’s top when moving up or its bottom less
   the dragged row’s height when moving down. The gap updates as soon as the target changes and
   returns to the source outside the targets. Keep `#moveColumn` on valid release only. Retain
   edge scrolling, pointer cancellation, Escape and keyboard moves. Remove the release slide
   and the raised-row paint. Remove old paint overrides from
   `apps/dashboard/src/widgets/{variant-table,product-editor}.ts` and
   `packages/adjustments/src/dashboard/reason-tables.ts`. Keep the existing hover exclusions
   and the data table’s size cap.
4. **Run green and show the result.** Rerun the touched suites with each package’s
   `pnpm --filter <package> exec vitest run <files>`. Preserve the existing scroll, release,
   reduced-motion, cancel and cleanup assertions in `reorder-table.test.ts` and
   `wt-data-table{,.column-arrangement,.a11y}.test.ts`. Replace release-animation assertions with
   the row settling in its slot. In the variant and product editors, check that each screen’s hover
   and focus fill stays off the gap row. Capture each affected list and Customise mid-drag
   against `approved-list.png`, across both themes and at phone width where used. Save the
   pictures in lane receipts for Lane P and the owner. Update the lifted-surface, primitive and
   Customise passages in `docs/developers/design-system.md` and the Motion and Neutral sections in
   `DESIGN.md` for PR 1.

**Estimate.** 150–210 production lines, 170–240 test lines and up to 25 documentation lines.
