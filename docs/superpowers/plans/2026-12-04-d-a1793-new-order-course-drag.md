# A1793 PR 5 New order course-heading drag plan

When you drag a course by its grip in New order, its title follows your finger inside the order
list. The heading leaves an empty dashed box, its dishes stay visible and a dashed blue line
shows where the course will move. The [one-drag design](../specs/2026-12-02-one-drag-look-design.md)
sets the look. The watcher's 4 December 10:51 note in Lane D's `questions.md` applies the sent-group
look to New order after #5166 and #5097. Both have landed. The grip, timing controls, eligible drop
positions, scrolling, keyboard moves and order submission keep their current behavior.

## Show the course move before release

- [ ] Extend the whole split-course move in `apps/till/src/screens/till-table-order-screen.new-order.test.ts`.
      During the existing pointer move, assert a title-only copy, a dashed heading gap and visible dishes
      at the source, plus a dashed line before the target group. After release, assert the feedback clears
      and keep the order and timing assertions. Add a cancel case that drags to a valid gap below a group,
      returns to its own slot to clear the line, then presses Escape and checks the heading is restored
      and the draft order is intact. Check copy containment at phone width.
- [ ] Run `pnpm --filter @waitron/till exec vitest run src/screens/till-table-order-screen.new-order.test.ts`.
      Expect the new check to fail at the missing title copy while the existing move still succeeds.
- [ ] In `apps/till/src/screens/draft-drag.ts`, use `createDragCopy` with `grip: false` and
      `placeDragCopyBelowPointer` for the course grip, aligning and insetting the copy with the source
      heading so the tilt fits the list. Paint the title text using the same tokens as the heading.
      Set and clear the source heading's visual state with the course copy in the existing begin,
      move and end paths. Keep the same `#courseTarget` and `#moveCourse` for hit testing and release.
      In `apps/till/src/screens/draft-course-heading.ts`, reuse `dragCopyStyles`, `dragGapStyles` and
      `dragTargetBorder`. Cover only the source heading with the slot, and replace the solid target
      shadow with a dashed line at the existing marker edge. The copy and the marks let pointer hits
      through and add no focus stops.
- [ ] Rerun the same browser file, `till-table-order-screen.drag.test.ts`, `.drag.a11y.test.ts` and
      `.grip-drag.test.ts`, then typecheck Till. The existing arrow-key case checks focus on the moved
      grip. Update `docs/developers/shared-pieces.md` and the English and Spanish `table-service.md`
      instructions in `apps/server/src/guide/` to tell staff when to let go, and run the guide checks.
- [ ] Capture before and after at 390 and 1280 px in English and Spanish, light and dark. Compare the
      lifted heading, source gap and landing line above and below a group against the sent-group look
      from #5166. Send the comparison to the watcher for the owner before landing. Commit with sign-off.

Allow 55–80 product lines, 35–55 test lines and up to 10 documentation lines beyond this plan.
