# Floor 5g.1 — Seat a booking

Open seating at a free table, see its booking, then seat and link the booked party in one tap. The order opens with its menu up. The walk-in choices remain below. Use [§9.7 and frame u 2](../specs/2026-11-26-till-handheld-redesign-design.md#97-seating-a-party) and the existing walk-in screen (#4880). Show the guest count without a booking source because the booking record has no source field. Flag that drawing difference for Lane P and the owner.

## Read and seat

- Add optional seating methods to the enabled `FloorAnnotator` in `packages/{module,bookings}/src/{module,floor}.ts` (respectively). Keep the Floor stream's `{ time }`. For a free table, read one booked reservation today due in the next 30 minutes. Frame u 2 also shows a 21:30 booking at 21:42. Propose falling back to the most recently due booking within the existing 30-minute grace period when there is no upcoming one. Use the venue wall clock.
- In `apps/server/src/till-table-routes.ts`, add `GET /api/tables/:id/seat-booking`. Check the signed-in person and device can take orders in the table's zone. Return `null` for a held or taken-off table or disabled Bookings, otherwise only `{ id, time, name, partySize, note }` with `Cache-Control: no-store`. This gives eligible floor staff access to the note when opening seating.
- Accept `bookingId` on the existing seat POST. In the same transaction require that booking to be booked today on the chosen table. Refuse an unavailable booking, disabled module or extra tables in the request. Pass its saved count and name to the existing seat path. Trim the party name to the existing size limit without splitting a character. Keep the original display name in the card. Use the existing kitchen-note input for any carried draft note. In `packages/bookings/src/bookings.ts`, share the booking-to-tab update with dashboard seating. The Till write checks status and assigned table and returns the saved party name and count. Keep the closed-zone confirmation and taken-off checks.

## Show the choice

In `apps/till/src/{api/floor-api,screens/till-floor-screen,widgets/seat-dialog,state/floor-job-actions,state/till-table-opening,i18n/strings,i18n/codes}.ts`, read only on opening single-table seating. Discard a late reply after leaving the screen. Keep the walk-in form open through loading or failure. Use the shared card, reserved colour token and button. Carry the selected ID through a closed-zone retry. Seed the opened party from the saved reply. Keep the booking note in the seating card.

## Verify and finish

Start with failing checks in Bookings `floor.test.ts` for date, window, table and status, Server `floor-today-seat-api.test.ts` for exact private response and cache header, held or excluded tables, linking the returned tab with the saved party (including a long name), stale or other-table IDs and disabled Bookings, and Till `seat-dialog.test.ts` and `till-app-parties.test.ts` for booking choice, late reply, closed-zone retry and walk-in. Assert the Floor response still exposes only the time and a walk-in leaves the booking in place. Update both table-service guides and the redesign backlog. Two Claude run-it reads. Compare frame u 2 at phone and till widths, both orientations, languages and themes, for Lane P and owner review. Estimate 300–400 product and 180–250 test lines, plus guides.

**5g.2:** Add the due-on-occupied job and reuse one **Move the booking** action there and in the Take off refusal from #5413, as directed by the watcher in Lane F `questions.md` at 00:32 on 7 December. Plan the move and its permission separately. The existing refusal states what failed until that control ships.
