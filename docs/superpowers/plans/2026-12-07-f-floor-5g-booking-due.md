# Floor 5g.2 — Move a booking when its table is taken

Staff see “Booking due at 21:30 · Table 8 taken” in **Other jobs** and can move that reservation. **Take off** opens the same picker once #5413 lands. Moving a booking changes its assigned table only.

Lane F `questions.md`, watcher, 7 December 06:47. “Splitting the due job, Move the booking and the control for #5413's refusal into 5g.2 is cleared.”

- **Current design.** [Till redesign §§9.3, 9.6, 9.7 and 14.3](../specs/2026-11-26-till-handheld-redesign-design.md#97-seating-a-party), approved 26 November. Use `ag` 3 and `ai` for the job row (`ai` confirmed 6 December in [Current drawings](../../../DESIGN.md#current-drawings)), `ab` 3 for Take off and §9.6 for its refusal. §9.7 also restricts names and party sizes to the seating read. Keep them out of the Floor poll and take any exception to the owner through the watcher.
- **Pieces used.** `screens/floor-job-list.ts` supplies the existing reservation row, outlined action and job grouping. `packages/bookings/src/floor.ts` supplies the existing 24-hour time. Share the target-choice and confirmation layout from `widgets/floor-move-delivery.ts`, using `wt-step-sheet`, its refusal line and `widgets/table-targets.ts`. Use `widgets/supervisor-override-dialog.ts` for approval and #5413’s existing pink banner for Take off.

## Due job and move

- [ ] In `packages/{module,bookings}/src/{module,floor}.ts` (respectively), mark the existing reservation time due with the venue clock through the 30-minute grace. Pass the flag through `working-order-table-state.ts` and `api/floor-api.ts`. In `state/floor-jobs.ts` and `screens/floor-job-list.ts`, reword the existing row when a party holds the table. The next Floor poll updates it.
- [ ] Add scoped open and move calls in `till-table-routes.ts` and `api/floor-api.ts`, with an optional Bookings hook in those module files. Opening uses table and displayed time. Return the exact booking ID, name and size with `Cache-Control: no-store`. Keep the note and phone in their existing views. Submit the booking ID, source, time and target. Inside the write, require `take-orders`, both zones and `booking.manage`, with `authorize` and the existing PIN flow. Use `listActivePersonsWithPermission` for the scoped roster. Check booking status and assignment again. Offer free tables in the device’s zones. Refuse a taken-off, held, uncleared or same-minute booked destination, and reuse `updateBooking` with `bookingTableOffLayout`. Keep existing capacity policy. Connect the picker from `till-floor-screen.ts` and refresh after saving.
- [ ] Fail first in Bookings `floor.test.ts` for timing and status. Server `floor-today-state.test.ts` checks the Floor payload and `floor-today-seat-api.test.ts` or its sibling checks a changed booking, a conflicting target and a successful booking-only write. Add both routes to the profile inventories and prove refused source, destination and permission alongside a valid approval. Till `till-app-floor-job-list.test.ts` covers the row, Back, refusal and refresh. Re-run the existing delivery move case unchanged. Estimate 400–500 product and 190–260 test lines.

## Take off entry point

- [ ] After #5413 lands, surface the exact refused booking from `packages/bookings/src/table-removal.ts` and open the same picker. Clear with the watcher how the control handles future bookings. Check a replacement against the booking’s scheduled layout. The existing Take off browser suite proves the control opens that booking and leaves Take off for a new tap. Estimate 35–60 product and 25–45 test lines for the hookup.

Update both table-service guides and the redesign backlog per slice. Record the 30-minute display window in the guide. Run the changed tests and permission guards, then two Claude run-it reads. Send phone and till captures in both languages and themes to Lane P and the owner. Scope excludes schema changes, booking scheduling and new grants.
