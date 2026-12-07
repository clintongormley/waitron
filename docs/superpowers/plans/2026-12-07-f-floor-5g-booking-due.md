# Floor 5g.2 — Move a booking when its table is taken

Staff see “Booking due at 21:30 · Table 8 taken” in **Other jobs** and can move that reservation. **Take off** opens the same picker once #5413 lands. Moving a booking changes its assigned table only.

Lane F `questions.md`, watcher, 7 December 06:47. “Splitting the due job, Move the booking and the control for #5413's refusal into 5g.2 is cleared.”

- **Current design.** [Till redesign §§9.3, 9.6, 9.7 and 14.3](../specs/2026-11-26-till-handheld-redesign-design.md#97-seating-a-party), approved 26 November. Use `ag` 3 and `ai` for the job row (`ai` confirmed 6 December in [Current drawings](../../../DESIGN.md#current-drawings)), `ab` 3 for Take off and §9.6 for its refusal. No frame draws the Move sheet, so its current design is the delivery-move sheet on main. Design rule change: none. §9.7 also restricts names and party sizes to the seating read. Keep them out of the Floor poll and take any exception to the owner through the watcher.
- **Pieces used.** `screens/floor-job-list.ts` supplies the existing reservation row, outlined action and job grouping. `packages/bookings/src/floor.ts` supplies the existing 24-hour time. Share the target-choice and confirmation layout from `widgets/floor-move-delivery.ts`, using `wt-step-sheet`, its refusal line and `widgets/table-targets.ts`. Use `widgets/supervisor-override-dialog.ts` for approval and #5413’s existing pink banner for Take off.

## Due job and move

The watcher cleared this slice with the changes below at 19:40 on 7 December in Lane F `questions.md`. The job keeps time-only wording while the owner considers the name.

- [ ] In `packages/module/src/floor-annotations.ts` and `packages/bookings/src/floor.ts`, mark the existing reservation time due with the venue clock through the 30-minute grace. Pass the flag through `working-order-table-state.ts` and `api/floor-api.ts`. In `state/floor-jobs.ts` and `screens/floor-job-list.ts`, reword the existing row when a party holds the table. The next Floor poll updates it.
- [ ] Add scoped open and move calls in `floor-booking-move-api.ts`, mounted by `till-table-routes.ts`, and `api/floor-api.ts`, with an optional Bookings hook in those module files. Opening uses table and displayed time. Return the exact booking ID, name and size with `Cache-Control: no-store`. Keep the note and phone in their existing views. Submit the booking ID, source, time and target. Inside the write, require `take-orders`, both zones and `booking.manage`, with `authorize` and the existing PIN flow. Use `listActivePersonsWithPermission` for the scoped roster. Check booking status and assignment again. Offer free tables in the device’s zones. Refuse a taken-off, held, uncleared or same-minute booked destination, and reuse `updateBooking` with `bookingTableOffLayout`. Reuse §9.6’s join warning for a later booking that day without refusing the move. Keep existing capacity policy. Document the shared target and confirmation layout in `docs/developers/shared-pieces.md` and `docs/developers/design-system.md`. Connect the picker from `till-floor-screen.ts` and refresh after saving.
- [ ] Fail first in Bookings `floor.test.ts` for timing and status. Server `floor-today-state.test.ts` checks the Floor payload and `floor-today-seat-api.test.ts` or its sibling checks the successful booking-only write, occupied, taken-off and uncleared tables, zones and permission alongside a valid approval. Test the changed booking status and table and the same-minute clash once in Bookings `floor.test.ts`. Add both routes to the profile inventories. Till `till-app-floor-job-list.test.ts` covers the row, Back, refusal and refresh. Re-run the existing delivery move case unchanged. Estimate 400–500 product and 190–260 test lines.

## Take off entry point

- [ ] After #5413 lands, surface the exact refused booking from `packages/bookings/src/table-removal.ts` and open the same picker. Offer Move for bookings today. A future-date refusal keeps its current wording. Check a replacement against the booking’s scheduled layout. The existing Take off browser suite proves the control opens that booking and leaves Take off for a new tap. Estimate 35–60 product and 25–45 test lines for the hookup.

Update both table-service guides and the redesign backlog per slice. Record the 30-minute display window in the guide. Run the changed tests and permission guards, then two Claude run-it reads. Send phone and till captures in both languages and themes to Lane P and the owner. Scope excludes schema changes, booking scheduling and new grants.

The watcher’s 20:06 review decision includes the destination’s first booking within the existing
arrival window or later that day in the warning. A booking in the same minute still prevents the
move. The 20:12 visual review keeps the due job to the existing two-line layout and places the
warning in the existing Move sheet message area above the summary. Use the real till for the
retakes, including a full table list and the refusal states.

## 7 December, 21:58 — Name the guest in the warning

The owner chose “Name it, as drawn (Recommended)” in the 21:58 picker, relayed in Lane F
`questions.md`. This replaces the time-only job above. In **Other jobs**, staff see
“Garcia (4) due 21:30” and “**Table 8** taken”. The watcher says to fetch the name and size only
for this warning and keep booking names out of the floor plan’s own read.

- **Current design.** Use the same `ag` 3 and `ai` job rows, approved 26 November and confirmed
  for wide Floor 6 December, with the warning copy in redesign §9.7 as confirmed at 21:58.
  The paired confirmation sheet still follows Move delivery and the §9.6 warning. The
  1 December map and the `u` 2 seat card keep their existing purposes.
- **Pieces used.** `screens/floor-job-list.ts` draws the same two-line job, bold table name
  and outlined action. Keep the existing 24-hour time slot. Use the saved guest name with
  the group's size in parentheses. A long name can shorten visually so the time remains
  visible, with the full name in the row’s accessible text. Keep `floor-move-steps.ts`,
  `wt-step-sheet` and the existing PIN approval for the move.
- **Separate read.** In `apps/server/src/floor-booking-move-api.ts`, reuse the current
  `GET /api/tables/:id/move-booking` with `view=warning` and the shown minute. Reuse its
  authenticated `take-orders` and source zone checks and the Bookings due/occupied lookup.
  This view returns only `{ name, partySize }` or `null`, with the existing `Cache-Control:
no-store`. Leave `/api/tables/state`, the move picker response and the write alone.
- **Show it only on the warning.** Add `getDueBookingWarning(tableId, time, options)` to
  `apps/till/src/api/floor-api.ts`. On `screens/till-floor-screen.ts`, read only the due
  occupied rows actually in the displayed jobs list, through a small helper in
  `state/floor-booking-warning.ts`. Reuse the current list and operator session as the
  scope. Refresh on a new successful floor snapshot. Match table, minute and current
  session before displaying a response. Clear labels when the row, jobs view or session
  goes away. On a missing or failed summary, show the current time and table fallback.
  Keep profiles without `take-orders` on that fallback unless the watcher directs otherwise.
- **Prove it first.** In Server’s `floor-today-seat-api.test.ts`, assert the scoped view
  only returns name and size for a due held table, with a non-due or released table as
  a control. Extend the existing source-zone refusal in `till-api.profile-zones.test.ts`
  to the warning view. Keep the exact existing `/api/tables/state` check for private fields.
  In Till’s `till-app-floor-job-list.test.ts`, show the name on the correct due row and
  drop a delayed response for a row that has disappeared. Run the existing row layout and
  move tests and take new real-till pictures in English and Spanish.
- **Size and scope.** About 100–130 added product lines and 50–70 added test lines, on top
  of 603 and 309 respectively. If the screen would cross its current cap, move any new
  read state into the helper. No changes to bookings storage, move permission, the map or
  Take off. The Take off link still waits for #5413.
