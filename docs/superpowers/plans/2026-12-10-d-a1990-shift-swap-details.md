# A1990 · Show the shifts in an offer

Managers can see which shifts they are deciding on in Approvals. Staff can see the same dates and hours on both My schedule screens before accepting an offer. Use the existing swap rows and reads. Leave accepting, approving and changing assignments on the rota to their existing actions.

## Current design and pieces used

- Approvals and both My schedule screens have no entry in DESIGN.md’s Current drawings. Use the existing screens as the owner chose on 7 Dec (“Yes, until a look change”). Follow Formats’ **Business day** (owner, 7 Dec “Use these”) and **Time range** (owner, 8 Dec “Yes to both”). Lane P’s first read requires keeping the date whole and the hours together with their next-day marker on a phone.
- Reuse the lists, names, statuses, empty states and `wt-button` actions in `approvals-screen.ts`, `my-schedule-screen.ts` and `till-schedule-screen.ts`. Use `formatBusinessDate` and `formatTimeRange` from `packages/shared/src/date-time.ts` with `storedAttendanceTime` and `shortAttendanceLabel` from `packages/workforce/src/hours-ui/time.ts`. Follow `.time-range` in `hours-approval-queue.ts` so the row can break between the date and the clock range. No new UI component or format.

## Data and rendering

1. In `packages/workforce/src/{shift-swaps,schedule-reads}.ts`, share the existing Approvals query’s selection of the offered shift and nullable return shift. Keep the two existing filters and orders. Staff still get only their requests and offers addressed to them, with the same direction. Extend existing timing fields to both staff routes through that query. The server handlers and their session checks stay in place.
2. In `packages/workforce/src/hours-ui/time.ts`, add `formatScheduledShift(shift, locale)` returning the two labels `{ date, timeRange }` from the saved offsets. Re-export it from `packages/dashboard-modules/src/index.ts` for Dashboard. Replace the three screens’ local shift formatting with it, retaining the descriptions in My schedule’s upcoming shifts and pickers. Use those same labels in the three swap rows. Show the offered shift and any return shift. Keep the return line labelled and absent when the return is null. Use the Dashboard and till API timing shapes in `apps/dashboard/src/api/staff-api.ts` and `apps/till/src/api/attendance-api.ts` and the existing app string catalogues. Update the staff guide in English and Spanish and the two shared-piece entries under `docs/developers/`.

## Checks and size

- Test first in `schedule-reads.test.ts`: a participant’s returned offer and optional return shift have distinct saved starts, ends and offsets, and an uninvolved person still sees no row. Keep the manager order and one-sided assertions in `shift-swaps.test.ts`. Run both and the focused management and till schedule-route suites, including the existing cross-person checks.
- Test first in the existing Approvals, My schedule and Till schedule browser files: rows show the same weekday and hours, including `lun 7 dic 22:00–02:00 (+1)` for an overnight shift. The UI distinguishes a return shift from a one-sided offer. Add the Approvals stream assertion that shift edits can refresh dates. Update existing typed fixtures as needed and run the changed files.
- Repeat the eight Approvals pictures at 390 and 1440 px with full names and an absence, and capture the two staff screens. At 390 px check that the date and the hours each occupy one line, and that both manager buttons fit. Lane P reviews the pictures before the owner sees them. The PR names the weekday, time range and `(+1)` rule for DESIGN.md.

One PR, around 140 added product lines and 125 added test and fixture lines in total, plus the small guide and shared-piece entries. Most additions are the staff read and its three screen fixtures. No migration or new endpoint.
