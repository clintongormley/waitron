# Share the calendar grid's arrow keys (A1794)

Staff using the keyboard can continue moving a day left or right and a week up or down in
Calendar and Rota Month. The stacked Calendar still moves a day per arrow. Both use the same
day offsets and focus stays in the displayed dates. This covers the calendar grid clause of
[A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).
The server polls are a separate slice.

- [ ] Add `scripts/shared-calendar-keys.test.ts` in the root Vitest project. Reuse
  `sourceFilesIn`. Scan production TypeScript under `apps/*/src` and `packages/*/src`. Refuse
  an object with the four literal arrow keys mapped to -1, 1, -7, 7 outside
  `packages/venue-service/src/dashboard/calendar-grid.ts`. State its limits. First run
  `pnpm exec vitest run scripts/shared-calendar-keys.test.ts` and see both old maps named.
- [ ] In `packages/venue-service/src/dashboard/calendar-grid.test.ts`, pin the four day offsets,
  single-column Up and Down (-1 and 1), and an unrelated key (undefined). See each new test
  fail before implementing `calendarArrowOffset(key: string, singleColumn?: boolean): number
  | undefined` in the existing `calendar-grid.ts` module, already exported to Staffing.
- [ ] In `packages/venue-service/src/dashboard/day-picking.ts` and
  `packages/staffing/src/dashboard/staffing-month.ts`, replace the local maps with the helper.
  The Calendar still looks up a rendered date, handles click and keyboard selection, and lets
  a stacked edge arrow scroll. Rota Month still indexes its ordered dates and moves focus
  without selecting a day. Keep each caller's current default handling at the edges.
- [ ] Run the shared unit and source tests plus the existing Venue Service `day-picking.test.ts`
  (Shift ranges and Enter/Space), `opening-hours-month.test.ts` (stacked arrows) and Staffing
  `staffing-month.test.ts` (roving Tab stop, adjacent weeks and focus at the ends). In a temporary
  checkout, restore the former maps and copy the shared map into one caller to prove the guard
  catches both forms. The photo frame's arrow map passes. Run both package typechecks and the
  lane's unedited fiscal and published-sale checks.
- [ ] List the helper in `docs/developers/shared-pieces.md` and leave the remaining server polls
  in `docs/backlog.md`. Sign off and finish the branch with the two Claude run-it reads for
  the package contract, then land after current-head CI passes.

Expect about 17 product lines added and 8 removed. Allow about 50 test lines for the helper
and source check. Keep the existing browser assertions.
