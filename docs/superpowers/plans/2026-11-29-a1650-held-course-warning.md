# Name the course that is due to fire (A1650 2a)

Staff see **Fire the {course}** when a held group is due. In Current orders, **Fire** sends the group
and **Snooze 5 min** puts the warning off. The held-dishes chip counts down until it is due. This is the
held-course part of [A1650 §5.3 and §6](../specs/2026-11-28-a1650-table-warnings-design.md).
No order yet, Quiet table and their priority among table signals are the next part of slice 2.
Service steps and their editor go in slice 3. Reuse the course settings and `order_groups.remind_at`.

- [ ] Start with `apps/server/src/current-orders.test.ts`. A snoozed first held group with no earlier
  completion stays undated. In the existing merged-snooze case, T(40) wins over the saved T(20).
  Keep the later-snooze and charged-cancellation assertions. An early snooze can still push a due
  time later, as the existing API permits. Pin the natural deadline from the actual served time in
  `till-api.groups.test.ts`. Use ordinary dishes for the mixed-course name check across both reads.
- [ ] In `order-group-reads.ts`, add the name to the existing course lookup and return `courseName`
  when known, using the same earliest course for the name and minutes. Set `dueAt` to the later of
  the natural due time and snooze only after earlier work is complete. Keep existing group order,
  Off, cancellation and snooze write rules. Groups move into the survivor's sequence on merge.
  Recheck every exact reminder assertion, including `line-service-{operations,projections,removal}`,
  `history-read-plans`, `kitchen-request.readers`, `order-groups.fire-now-course`,
  `unpaid-departure-kitchen`, `waiting-course-copy` and `table-signals` server tests.
- [ ] In the till, carry `courseName` through `api/kitchen-api.ts`. Format the named cue in
  `state/release-reminder.ts` from the existing reminder, with the generic cue when there is no
  named course. Use it in `state/floor-look.ts`, `screens/till-floor-screen.ts`,
  `widgets/table-details-sheet.ts` and `widgets/sent-orders.ts`. Lowercase the first letter of the configured course name inside the phrase
  in **Fire the {course}** and **Marchar {course}**. Keep the amber icon, Fire rank and buttons.
  When a linked tile has several due reminders, use the earliest due one for both name and age.
  Use `jobMinuteStart` for elapsed floor minutes, the same elapsed minute in Current orders and
  the name alone in the order status pin. Keep naming and minutes in `release-reminder.ts` and
  `floor-look.ts`. Change only a few lines in `till-floor-screen.ts` within its 3,250-line cap.
  `release-reminder.test.ts` checks configured names in both languages and the unnamed fallback.
  `floor-look.test.ts` checks due-time minutes and the earliest due reminder on linked tables.
  `till-floor-screen.signals.test.ts` checks that the floor shows the named job.
  `till-table-order-screen.current-orders.test.ts` checks the named row and its snooze action.
- [ ] Run the focused server and till files above, `line-service-operations.test.ts` for completion
  by cancellation, and the guide checks. Check the affected views at phone and till widths in
  EN/ES and both themes. Update both Table service and Kitchen service guides and the A1650
  backlog entry. Send the built views through Lane P and the Spanish words and pictures to the
  owner through the watcher before landing.

Estimate 75–135 product lines, 120–220 test lines and up to 30 guide and backlog lines.
