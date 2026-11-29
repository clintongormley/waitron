# Till Floor 5h booked joins implementation plan

Lane I queue and watcher assignment, 2026-11-29 04:49. Implement 5h after watcher clearance.
[Approved design §9.12, A550](../specs/2026-11-26-till-handheld-redesign-design.md#912-where-the-held-entries-and-the-bar-seat-points-went): “bookings from the change's effective time move to the joined group on save (A550)”.

On `origin/main` at `a3dfc50fc0044eeb4fae16d8d51e26227b0be48f`, `apps/server/src/management-floor-routes.ts` already PUTs the layout through `withVenueAuth` and `saveLayout`.
5h uses that PUT and the existing booking list and seat routes in `packages/bookings/src/routes.ts`.
Separately, 5i (A857) uses booking POST/PATCH to refuse a table the due layout puts away and name that layout.
Both can land independently of Lane F’s till menus and arrangement.

## 1. Move bookings in the floor-plan save

- [ ] In `apps/server/src/management-api.floor-plan-sets.test.ts`, first add **“moves bookings from Dinner’s effective time and returns exactly those moves”**.
  Save at 18:00 venue time with an earlier layout still applied and Dinner starting later. Assert the booking just before Dinner stays, the one exactly at its start and Garcia at 21:00 move, and split-layout, terminal and unrelated bookings stay.
  Assert the booking list shows the group, the live merge is unchanged, a no-op reports zero moves and a stale save changes no booking. Cover Bookings disabled and confirm that `venue.configure` alone sees a count while `booking.manage` also sees names.
- [ ] In `packages/venue-service/src/floor-layout-due.db.test.ts`, first add **“resolves booked wall times around an overnight layout boundary”**. Pin a non-UTC zone and the business-day cutover, include a special-day override and two bookings at the same time. Assert the selected set and inclusive start on each side. Run both focused files and see the missing move and schedule behavior fail.
- [ ] In `apps/server/src/floor-plan.ts`, use `layoutTables`/`placedIdsAsRead` and `followersOf` to compare each affected set before and after the save. Membership is shared across sets, and placing an existing group can also change an anchor’s assignment. Keep the first-save reset and existing-zone reset behavior.
- [ ] In `packages/venue-service/src/{floor-layout-due,service}.ts` and `packages/module/src/module.ts`, add a batch booking-time lookup alongside `VENUE_SERVICE.dueFloorLayouts`.
  Reuse `resolveDepartmentsDays` and `dueRun` with venue-local civil date/time, service-day cutover and no recorded live occurrence. Read the zone, sets and periods once and resolve distinct days together.
  Use the later of the save’s venue-local time and the selected run’s start, inclusive. With a default set and no run, use the save time.
- [ ] Add nullable `joinedPlanTableId` in `packages/bookings/src/schema/bookings.ts`, a foreign key to `floorPlanTables.id` with `ON DELETE SET NULL`.
  Keep `tableId` as the real member anchor for existing consumers, including `packages/bookings/src/floor.ts`. A label changes on rename and the live merge id is recreated by reset.
  In `packages/bookings/src/bookings.ts`, prefer the saved group label on list reads. Wire rename updates through `packages/bookings/src/classification.ts` and `packages/bookings/src/dashboard/live-queries.ts`.
- [ ] Put `moveJoinedBookings` on the existing optional `TableRemoval` contribution in `packages/module/src/module.ts`, with a Bookings implementation in `packages/bookings/src/table-removal.ts`.
  Pass the changed anchors and a batch schedule lookup from `floor-plan.ts`. Bookings supplies candidate wall times and moves only `booked` rows newly grouped in the due set, in the PUT transaction.
  Return `movedBookings` from `management-floor-routes.ts` as a count and, with `booking.manage`, guest name, venue-local date/time and group label for each move. Keep names out of logs and errors.
- [ ] Rebuild the bookings baseline with `migration-baseline rebuild --set bookings` and pin the foreign key in `packages/bookings/src/migrations.test.ts`.
  Run both focused suites, `packages/venue-service/src/service.test.ts` and the schema, trigger and starting-migration checks in `CLAUDE.md`.

## 2. Seat the assigned group through the existing route

- [ ] First add **“seats only the assigned saved group after the live reset”** to `apps/server/src/booking-seat.test.ts`. Before reset, try the anchor alone and in a different live merge. Both must refuse with the booking still booked and no party/tab made. After reset, seat once and assert exactly the intended members. Include rename, deleted-group fallback and explicit reassignment. Run it and see the wrong-seat or missing-assignment assertion fail.
- [ ] In `packages/bookings/src/bookings.ts` pass the saved group id on default seating through `CoreServices.seatTable` in `packages/module/src/module.ts`.
  In `apps/server/src/parties.ts`, after `ensureToday` and before ordinary `seatTable`, use `floorResetTables` to identify the applied group and require exactly its saved members in the anchor’s live merge.
  On mismatch, refuse with a core table error (`apps/server/src/errors.ts`) and localized guidance to apply the layout or edit the booking (`packages/bookings/src/dashboard/strings.ts`).
- [ ] Keep the assignment through a rename or unrelated booking edit. An actual change of table or booking date/time clears it, as does an explicit seat at a different table.
  A surviving group that a later plan splits or takes off stays assigned and uses the same refusal when absent live. A deleted group falls back to its member anchor via the foreign key and existing table-removal rules.
  Run the seat suite and `packages/bookings/src/{routes,table-removal}.test.ts`.

## 3. Show what moved and check the dashboard

- [ ] First add **“shows the saved booking moves even when reread fails”** to `apps/dashboard/src/screens/floor-plan-editor.save.test.ts`. Assert the localized inline status appears from the PUT response, survives a failed reread, and clears on a new save or editor change. Run it and see the missing status fail.
- [ ] Carry the PUT result through `apps/dashboard/src/api/venue-api.ts` and render it near Save in `apps/dashboard/src/screens/floor-plan-editor.ts` using the editor’s request guards and an inline `role="status"`. Add English and Spanish copy in `apps/dashboard/src/i18n/strings.ts`, including “Garcia’s booking at 21:00 moves to 4 + 5”. Run the editor save and API client suites.
- [ ] Update `apps/server/src/guide/{en,es}/table-service.md` beside the existing Floor plan instructions and retire A550 from `docs/backlog.md` and `docs/backlog/till.md`. Leave A857 for 5i.
- [ ] The approved reference folder’s `html/README.md` points to the frame index in spec §12. It lists till seating (`u`) and joining (`x`) and has no matching dashboard frame. Use the current editor and existing dashboard primitives. Capture the actual dashboard after a move at 390 and 1440 px in both themes and languages, with sample names. Show the pictures and disclose the missing frame to Lane P and the owner before review. Keep screenshots outside git.

Run focused files via `pnpm --filter <package> exec vitest run <file>` and check the editor’s recorded file cap. Estimate 220–300 handwritten product lines and 140–200 test lines. Count generated baseline changes separately in the PR. Keep 5h to one assignment field, with no capacity or clash checks, historical reassignment, automatic live resets or 5i refusal. Sign commits with `git commit -s`. Schema or module-contract changes require two run-it reviews during `finish-branch`.

For watcher clearance, confirm that the move happens at save with the proposed cutoff, the later of the saved time or scheduled start. The editor can report the result immediately while seating waits for the matching live group.
