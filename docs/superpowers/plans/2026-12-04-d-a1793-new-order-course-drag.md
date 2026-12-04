# A1793 PR 5 New order course-heading drag plan

When you drag a course by its grip in New order, its title follows your finger inside the order
list. The heading leaves an empty dashed box, its dishes stay visible and a dashed blue line
shows where the course will move. The [one-drag design](../specs/2026-12-02-one-drag-look-design.md)
sets the look. The watcher's 4 December 10:51 note in Lane D's `questions.md` applies the sent-group
look to New order after #5166 and #5097. Both have landed. Reuse the current grip, scrolling,
keyboard move, timing and drop paths.

## Show the course move before release

- [ ] In `apps/till/src/screens/till-table-order-screen.new-order.test.ts`, extend the whole split-course
      move with a title-only copy, dashed heading gap, visible source dishes and a dashed line before
      the target. Check cleanup on release alongside the existing order and timing assertions. At phone
      width, check the copy fits the list and clears the target dishes. In a separate cancellation case,
      check that returning to the source clears the line. Drag below a valid group again and press
      Escape while the line is visible. Assert the copy, gap and line clear and the order stays put.
- [ ] Run `pnpm --filter @waitron/till exec vitest run src/screens/till-table-order-screen.new-order.test.ts`.
      The title-copy assertion should fail on current main.
- [ ] Extract the copy and styling from `apps/till/src/widgets/sent-heading-drag.ts` and
      `sent-orders-styles.ts` into `apps/till/src/widgets/course-heading-drag-paint.ts`. Both callers
      pass the heading, title span, group bounds and target dishes' top. The shared paint owns the
      title's computed lettering, the inset and tilt, the clearance above dishes, and copy and gap
      cleanup. Reuse the CSS from `wt-drag-copy.ts` for copy, gap and line. Keep the sent reminder as
      its before marker when present.
- [ ] In `apps/till/src/screens/draft-course-heading.ts`, wrap the existing title in a span so the
      copy can read its computed style. Put the gap on `wt-course-heading`. The grip and any selection
      checkbox stay visible beside it. In `draft-drag.ts`, use the shared paint in the screen's render
      root and clear it in `end()`. Use the existing `#courseTarget` for both feedback and release, and
      point its line at the next group's top edge or the last group's bottom edge. Keep the line clear
      of the grip. The shared copy and marks let pointer hits through and add no focus stops.
- [ ] Rerun the same browser file, `till-table-order-screen.drag.test.ts`, `.drag.a11y.test.ts`,
      `.grip-drag.test.ts`, `sent-orders.reorder.test.ts` and `.reorder.a11y.test.ts`, then typecheck
      Till. Update `docs/developers/design-system.md` and `shared-pieces.md`. Tell staff to let go at
      the dashed line in both `apps/server/src/guide/{en,es}/table-service.md` editions. Run
      `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts` and
      `pnpm exec vitest run scripts/guide-links.test.ts`.
- [ ] Compare before and after at 390 and 1280 px in English and Spanish, light and dark. Show the
      copy, source gap and a line above and below a group beside the sent-group look from #5166. Send
      the comparison to the watcher for the owner's decision before landing. Commit with sign-off.

Allow 65–100 product additions and up to 55 removals, 35–55 test additions and up to 12 doc lines.
