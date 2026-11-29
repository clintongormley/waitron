# Floor 5h. Move bookings when you save joined tables

[The approved design, §9.12](../specs/2026-11-26-till-handheld-redesign-design.md#912-where-the-held-entries-and-the-bar-seat-points-went) says which bookings move and what Save says. A manager saves a joined table, sees each move and finds the booking under the group’s name. The confirmation lists future bookings affected from the change’s effective time.

The watcher assigned this work in Lane I’s `questions.md` on 2026-11-29 at 04:49 CET: “5e goes back to lane F; you take 5h and 5i instead (FLOOR-5H-5I)”. The next line says, “The split table says each lands separately. Plan 5h first (one page), then 5i.” Both use the dashboard routes already on main at `a3dfc50fc0`: the floor-plan PUT for 5h and the booking POST/PATCH for 5i. Lane F’s till work supplies neither route. The watcher clears this plan before implementation.

## Save and booking reads

- In `packages/venue-service/src/floor-layout-due.ts` and `service.ts`, resolve due sets for civil booking dates and times in the venue’s clock. Reuse `resolveDepartmentsDays`, `dueRun` and `localTimeOccurrences`. Test the due set before **Update layout**, a future set, a gap, default, a special day and a skipped clock time in `floor-layout-due.db.test.ts`.
- Expose the booking-time lookup through the core floor service. Match the physical table’s saved parent to a placement in the due set. In `packages/bookings/src/bookings.ts` and `routes.ts`, use the group label when listing a booked table in a placed group after that period starts. Check the list’s label and physical id through the real route in `booking-seat.test.ts`. Keep the booking row, seating and removal rules as they are.
- In `apps/server/src/floor-plan.ts` and `management-floor-routes.ts`, use the existing table-removal contribution to read future booked rows for tables whose group can change and compare the groups before and after the save within the same transaction. Report joins and splits. Only report changes for bookings from the save instant onward. In `management-api.floor-plan-sets.test.ts`, check the report, including a split and an unchanged layout, and that a stale save changes nothing. Use the same access as floor deletion impact for booking names. Keep names out of logs.

## Save confirmation

- In `apps/dashboard/src/api/venue-api.ts`, `screens/floor-plan-editor.ts` and `i18n/strings.ts`, show today’s moves without a date, date later moves and count the rest after the first four. `floor-plan-editor.save.test.ts` checks that the confirmation shows after a save even if rereading fails.
- Update both table service guides and retire A550 from the backlog. Spec §12 has till frames. Capture the existing dashboard editor with the new confirmation at 390 and 1440 px in English and Spanish, light and dark, for Lane P’s finish review and the owner’s picture decision before landing.

Claude reviewed the preceding version. The watcher cleared the read-time label and save report at 05:08 CET on 2026-11-29, then confirmed the label before a period starts and the confirmation details at 05:26 CET in Lane I’s questions. Run the focused files with `pnpm --filter <package> exec vitest run <file>`. Estimate 180–260 product lines and 140–200 test lines. Keep 5i separate and reuse the lookup there.
