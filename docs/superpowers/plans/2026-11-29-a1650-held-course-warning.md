# Name the course that is due to fire (A1650 2a)

Staff see **Fire the {course}** when a held group is due. They can fire it or snooze five minutes
from the order. The held-dishes chip still counts down before the warning is due. This is the
held-course part of [A1650 §5.3 and §6](../specs/2026-11-28-a1650-table-warnings-design.md).
No order yet and Quiet table are the next part of slice 2. Service steps and their editor go in
slice 3. This part uses the existing course settings and `order_groups.remind_at`.

- [ ] In `apps/server/src/current-orders.test.ts`, first prove that a snoozed first held group with
  no earlier completion stays undated, an early snooze cannot advance the due time, and the first
  course in a mixed group supplies its name on both reads. In `order-group-reads.ts`, use the same
  earliest course for the name and minutes. Keep `ReleaseReminder`'s `groupId` and `dueAt`, with
  `courseName` when a course is known. Set `dueAt` to the later of the natural due time and snooze
  once earlier work is complete. Keep the effective completion rule for charged cancellations
  and the existing action, group ordering and Off rules. Merged parties already move their groups
  into the surviving party's sequence via `moveGroupsToParty`.
- [ ] In `apps/server/src/table-signals.test.ts`, pin `release_due` absent before the threshold, due
  at it, hidden by a five-minute snooze, and gone after firing. Keep the existing coverage of
  ready drinks and bill requests coexisting with a due reminder by making the fixture genuinely
  due with a different fired group still unserved after it. Gate `release_due` in `table-signals.ts`.
  Keep future countdown times in `party.reminder` and Current orders.
- [ ] In the till, carry `courseName` through `api/kitchen-api.ts`. Format the named cue in
  `state/release-reminder.ts` from the existing reminder, with the generic cue when there is no
  named course. Use it in `state/floor-look.ts`, `screens/till-floor-screen.ts`,
  `widgets/table-details-sheet.ts` and `widgets/sent-orders.ts` with EN/ES strings. Keep the amber
  icon, Fire rank and existing buttons. In `state/floor-look.test.ts` and the floor screen's
  `till-floor-screen.signals.test.ts`, check the named due job and its elapsed minutes. In
  `till-table-order-screen.current-orders.test.ts`, check the named due row and its snooze action.
- [ ] Run the focused server and till files above, `line-service-operations.test.ts` for completion
  by cancellation, and the guide checks. Check the affected views at phone and till widths in
  EN/ES and both themes. Update both Table service and Kitchen service guides and the A1650
  backlog entry. Send the built views and Spanish wording through the lane's picture review.

Estimate 75–135 product lines, 90–160 test lines and up to 30 guide and backlog lines.
