# A1624 server · The menu’s next service period

**Goal.** Give Lane C the next period of the order zone’s department on the menu-state poll and
the offers read that supplies the dropdown on first load and after a refresh.
See [the design](../specs/2026-11-27-till-menu-period-dropdown-design.md#3-what-it-shows).
The dropdown, till files, and database changes are outside this slice.

**Now.** Use `service.periodName` and `service.keepOpen.endsAt` while `keepOpen.running` is true.
A1626 removed zone extensions (#4594, `7cd8a72ac3`). The `keepOpen` field still describes the
current or last department run. On a readable clock, a gap has no period and gives
“Closed · no period on”, even if the zone is open. If a zone closes during a department run,
Now still gives the department’s end and Next still follows its timetable. `zoneOpen` reports
the zone separately. An unreadable clock can give `open: true` with no known period.

**Implementation**

- [ ] Extend `packages/venue-service/src/menu-timetable.test.ts` for the first run, an exact
  change from Lunch to Afternoon, a gap, and a run starting after midnight. With a schedule
  also placed tomorrow, check that the last run and the time after it give null. Use the moved
  changeover fixtures in `packages/venue-service/src/business-day-schedule.test.ts` to check the
  shortened day ends the search. Check an unreadable clock returns null.
- [ ] In `apps/server/src/till-api.service-periods.test.ts`, check the same Next name and times
  on the existing paired menu-state and offers reads. With a zone closure covering both the
  current and next run, check `zoneOpen: false` alongside the department’s Now and Next.
  Keep the existing exact assertions on the service shape, adding its new field in those
  fixtures, `packages/venue-service/src/operations.test.ts`, and the server’s
  `src/testing-zone-offers.test.ts` and `src/till-api.sell-published.test.ts`.
- [ ] Run the new timetable and wire assertions first and observe failure on the missing field.
  In `packages/venue-service/src/menu-timetable.ts`, take the first merged run whose
  `rangeSpanInDay` start is after `moment.minute` and before its effective end.
  The loaded periods give its name. Return the scheduled local clock times, the same convention
  as the current run’s end. Return null when there is no next run or the clock is unreadable.
- [ ] Add shared `NextServicePeriod` (`name`, `startsAt`, `endsAt`, all strings) in
  `packages/shared/src/menu-document/menu-document-types.ts` and export it in
  `packages/shared/src/index.ts`. Use it in `packages/venue-service/src/menu-timetable-types.ts`
  and `ZoneMenuState.service` in `packages/module/src/module.ts`. Keep the field optional in
  the till-facing `MenuState.service` type so existing till fixtures still compile. Project
  `nextPeriod` through `menuState` and `listZoneOffers` in
  `packages/venue-service/src/operations.ts`. Both routes serialize that service. Use null for
  no department, the untimed pricing read, and the empty offers literal in
  `apps/server/src/working-order-pricing.ts`.
- [ ] Run every changed test file with `pnpm --filter @waitron/venue-service exec vitest run`
  or `pnpm --filter @waitron/server exec vitest run` and its path. Typecheck the affected
  packages and till. Update `docs/backlog.md` to show the server dependency served and the
  dropdown still open. After landing, tell Lane C its poll needs to compare the Next name and
  times so a future period’s edit alone can trigger its offers refresh.

Estimated size is 40 production lines and 90 test lines.
