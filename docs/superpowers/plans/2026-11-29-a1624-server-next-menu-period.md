# A1624 server · The menu’s next service period

**Goal.** Lane C can show the order zone’s department schedule in the menu dropdown using
`GET /api/menu-state`. This is the server half of [the approved design](../specs/2026-11-27-till-menu-period-dropdown-design.md#3-what-it-shows).
The dropdown, till files, and any database changes are outside this slice.

**Now.** The running period is `service.periodName`, with its local end in
`service.keepOpen.endsAt` while `service.keepOpen.running` is true. A null period name is the
“Closed · no period on” case on a readable clock, even if `zoneOpen` is true or `keepOpen` still
describes the period that ended. An unreadable clock can give `open: true` with no known period.
A1626 removed extensions (#4594, `7cd8a72ac3`). For example, in the gap after Lunch, a zone can
still report `zoneOpen: true` and the last run’s end. Next follows the department’s schedule.

- [ ] In `packages/venue-service/src/menu-timetable.test.ts`, extend the department fixture to
  assert Next before first service, at an adjacent start, in a gap, and after midnight within the
  same business day. Test a final run with another day scheduled and the unreadable-clock case.
  In `apps/server/src/till-api.service-periods.test.ts`, pin the wire names and local times on
  the existing Lunch read, `open: false` with `zoneOpen: true` and Next during the gap, and
  `nextPeriod: null` on the Night read. Keep the menu and ended-period assertions.
- [ ] Run each changed test file with `pnpm --filter @waitron/venue-service exec vitest run src/menu-timetable.test.ts`
  and `pnpm --filter @waitron/server exec vitest run src/till-api.service-periods.test.ts`.
  The new Next checks fail on the missing field.
- [ ] In `packages/venue-service/src/menu-timetable.ts`, take the first merged run whose
  `rangeSpanInDay` start exceeds `moment.minute`, from the already sorted `serviceRuns`. Look up
  its name with the loaded periods and return its local `startsAt` and `endsAt`. The closed
  fallback has `nextPeriod: null`, including when there is no readable clock.
- [ ] Add `NextServicePeriod` (`name`, `startsAt`, `endsAt`, all strings) in
  `packages/shared/src/menu-document/menu-document-types.ts` and export it in
  `packages/shared/src/index.ts`. Use `NextServicePeriod | null` in
  `packages/venue-service/src/menu-timetable-types.ts` and `ZoneMenuState.service` in
  `packages/module/src/module.ts`. The shared `MenuState.service` field is optional because
  the till also uses that type for its initial offers response. Keep the module’s `ZoneOffers`
  service at its current shape. Pass the value through `menuState` in
  `packages/venue-service/src/operations.ts`, using null without a department. The route already
  serializes that service. Update `docs/backlog.md` to show the server dependency served and
  the dropdown still open.
- [ ] Rerun both files, typecheck the affected packages and till, and commit with sign-off.
  Finish and land through the lane workflow, then tell Lane C in its questions file.

Estimated size is 35 production lines and 65 test lines.
