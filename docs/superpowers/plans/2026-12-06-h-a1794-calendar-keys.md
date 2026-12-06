# Share the calendar grid's arrow keys (A1794)

Share the day offsets across Opening hours (Week, Month, Year), Add dates and Rota Month.
Left and Right still move a day. Up and Down move a week in seven-column grids and a day
in the stacked Calendar. Focus stays on a displayed date. This is the calendar grid clause of
[A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).
The server polls are a separate slice.

- [ ] Add a second case to `scripts/shared-tab-keys.test.ts` in the root Vitest project.
  Reuse its source file list and filter. Refuse an object with the four literal arrow keys mapped to -1, 1, -7, 7
  in product TypeScript under `apps/*/src` or `packages/*/src` outside
  `packages/venue-service/src/dashboard/calendar-grid.ts`. First run
  `pnpm exec vitest run scripts/shared-tab-keys.test.ts` and see both old maps named.
- [ ] In `packages/venue-service/src/dashboard/calendar-grid.test.ts`, pin the four day offsets
  and an unrelated key (undefined). See the tests fail before implementing
  `calendarArrowOffset(key: string): number | undefined` in the existing `calendar-grid.ts`
  module, already exported to Staffing.
- [ ] Replace the local maps in `packages/venue-service/src/dashboard/day-picking.ts` and
  `packages/staffing/src/dashboard/staffing-month.ts`. DayPicker keeps its one-day step on the
  stacked Calendar, its date lookup and its selection and scrolling behavior. Rota Month keeps
  indexing its ordered dates and moves focus without selecting. The callers still stop at the
  ends of their displayed dates.
- [ ] Run the shared unit and source tests plus Venue Service's `day-picking.test.ts`,
  `opening-hours-month.test.ts`, `opening-hours-year.test.ts` and `add-dates-calendar.test.ts`
  and Staffing's `staffing-month.test.ts`. Keep the Shift, stacked-arrow, focus and edge
  assertions. The first source run must report both old maps. On the final source run,
  photo framing, the device preview and the floor map remain in the scan and must pass.
- [ ] In `docs/developers/shared-pieces.md`, list the helper and name the guard as weaker
  than its name. It reads literal object entries and skips tests, computed values and other
  control flow. Leave the remaining server polls in `docs/backlog.md`.
  Run both typechecks and the queue gates `write-path.e2e.test.ts`, `inmutabilidad.test.ts`,
  `till-api.sell-published.test.ts` and `till-app-menu-refresh.test.ts`.
  Sign off, finish with one Claude run-it read, and land after current-head CI passes under
  the owner's authorization in the Lane H firing prompt. Claude read the plan and the watcher
  cleared it with these changes at 04:39 CET on 6 December in Lane H's questions.

Expect about 12 product lines added and 8 removed. Allow about 45 test lines for the helper
and source check. Keep the existing browser assertions.
