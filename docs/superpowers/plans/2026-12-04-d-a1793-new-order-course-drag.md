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
      width, check the copy fits the list and clears the dishes when you hover their heading. Over the
      last dish of a long course, check the copy stays within its own height plus the pointer gap of
      the finger and clears the line below. In a separate cancellation case, check that returning to
      the source clears the line. Drag below a valid group again and press
      Escape while the line is visible. Assert the copy, gap and line clear and the order stays put.
      Keep the sent-order checks for lettering, size, tilt and cleanup unchanged. The New order
      case checks its own gap, line, long-course clearance and cancellation, and checks that its
      copy clears the dishes under a hovered heading.
- [ ] Run `pnpm --filter @waitron/till exec vitest run src/screens/till-table-order-screen.new-order.test.ts`.
      The title-copy assertion should fail on current main.
- [ ] Extract the copy and styling from `apps/till/src/widgets/sent-heading-drag.ts` and
      `sent-orders-styles.ts` into `apps/till/src/widgets/course-heading-drag-paint.ts`. Both callers
      pass the heading, title span, group bounds and optional lower edge. The shared paint owns the
      title's computed lettering, the inset and tilt, the clearance above dishes, and copy and gap
      cleanup. Reuse the CSS from `wt-drag-copy.ts` for copy, gap and line. Keep the sent reminder as
      its before marker when present.
- [ ] In `apps/till/src/screens/draft-course-heading.ts`, wrap the existing title in a span so the
      copy can read its computed style. Mark the full-width header with `data-course-drag-source`.
      Hide the grip and checkbox visually so the gap stays empty and the grip can keep focus. Include
      the shared styles in `draftCourseHeadingStyles`. Use
      `data-drop-position` for the dashed line and remove the old solid shadow rules. Position the
      draft section so the line can sit on its edge above the grip. The paint lets pointer hits through
      and adds no focus stops.
- [ ] In `draft-drag.ts`, update the copy in the screen's render root through `#light` on pointer
      moves, edge scrolling and render. Clear it in `end()`. Use `#courseTarget` for the same drop and
      preview. Draw the line at the next group's top edge or the last group's bottom edge. Keep the
      copy clear of the hovered group's dishes while the pointer is over its heading. Over its dishes,
      keep the copy by the pointer and raise it just enough to expose the line if the copy covers it.
      As cleared by the watcher at 20:55 on 4 December, redraw in `hostUpdated` while any drag is
      held. Keep the public `dragging` flag for dish drags so the New course box and row drag marks
      stay off during course drags.
      At 23:13 the watcher cleared Lane P's two visual fixes: the gap fills the full heading, and
      over a heading where the course will land above it, the copy hangs 8 px clear of the line.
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
