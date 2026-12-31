# A2737 — Setup and cleanup inside a shift

## Reuse search

Searched `packages`, `apps` and docs for `readPlannedServiceGuides`, `slotsForDay`, `plannedMinutes` and `formatScheduledShift`. Extend the painter, Fill and schedule reads. Keep last orders in Periods and Calendar’s full period for early stops ([November design §7](../specs/2026-11-24-last-orders-per-station-design.md#7-worked-out-station-hours), `station-service-times.test.ts:193–220`).

## Current design

The owner approved [Setup and cleanup time](../specs/2026-12-31-rota-planner-design.md#setup-and-cleanup-time) and frames 02–02c on 31 December 2026 (“yes”, spec opening). Keep [today’s Rota](../../design/dashboard.md#the-rota-dashboard) with #8100’s stretch, night and contract warnings. Leave Year and planning to A2738 and A588.

Design rule change: In the staffing block and shift windows, pair Setup time and Cleanup time with a note each. Show each noted range in grey on Person and Role cards and on the person’s own Dashboard and till schedules (rules-check.md, item 9).

## Pieces used

Keep both compact editors and their errors. Use `packages/ui/src/components/wt-{modal,combobox,input,form-actions}.ts`. Share the rows below From and To in `dashboard/shift-work-fields.ts`. Follow `venue-service/src/dashboard/period-dialog.ts` for inheritance and use `formatDayLength` from `shared/src/duration-format.ts` for “↳ None”, “↳ Last 1 h 30 min” and “Last 1 h”.

## One free PR after A2696 parts 6 and 7

No Cloud or country rules. **18:30–01:00** includes 30 min setup and 1 h cleanup. If the venue deducts a 30 min unpaid break over five hours, that’s 6 h planned and €72 base pay at €12/h. Clock those times and take that break for 6 h worked. Labels change neither hours nor cost (`contract-hours.ts` → `workforce-api.ts` → `week-cost.ts`).

Start in `packages/staffing/src`. Watch each named test fail first, then pass. Validate durations on writes without new SQL constraints. Count generated migration lines separately from the estimates below.

- [ ] **Store** minutes and optional notes at each end in `packages/workforce/src/schema/{staffing/staffing,shifts}.ts`. On blocks null inherits, zero overrides. Hand-added shifts start at None. Shifts never show ↳. Update `scripts/transferred-fields.ts` and workforce’s `personal-data.ts` with `personal-data{,.coverage}.test.ts`. Run `pnpm --filter @waitron/server migration-baseline rebuild --set workforce` and the migration checks in `.claude/rules/data.md`. Flag the venue reset first in the PR.
- [ ] **Paint.** In `packages/venue-service/src/planned-service-guides.ts` show early stops for Staffing only. Test both sides of closing in `station-service-times.test.ts`. In `paint.ts`, `slots.ts` and `block-model.ts` use the faint hours for seasons and special dates. Inherit only time inside the block before first service or after final department close or station last orders. `paint.test.ts` covers split services, changed hours, overrides and no service (zero). In `dashboard/{staffing-painter-base,staffing-block-dialog}.ts` cover note-only edits and restoring inheritance with `staffing-season-painter.unsaved.test.ts`.
- [ ] **Fill and edit.** Before Fill, `readRotaWeek` resolves the lengths with each date’s service guides. Test season staffing on a special day closing early in `rota.test.ts`. Month needs no extra read. Copy the selected slot’s lengths and notes to each assignee through `staffing-types.ts`, `dashboard/{live-queries,rota-view,shift-edit-dialog}.ts`, `routes.ts`, `rota.ts` and `rota-data.ts`. Check nonnegative quarter hours and combined fit in `paint-rules.ts`. Test automatic cutover trimming in `block-model.test.ts` (keep only the parts inside the shortened block, preserve inheritance). Reject shortening below the sum, including drag and partial edits (`block-model.test.ts`, workforce’s `clocking.ts` and `scheduling.test.ts`). Include both lengths and notes in `sameSlotFields`. Test picker closure on a note-only or length-only refresh, both Fill paths and independent edits in `rota-view.test.ts` and `shift-edit-dialog.test.ts`. In `rota.test.ts` verify repaint, Change this week (whole row) and Copy previous week (pass fields explicitly) preserve shift values and breaks. Compare costs in `apps/server/src/workforce-api.test.ts`.
- [ ] **Publish.** Extend workforce’s `schedule-reads.ts` and both `MyShift` types with optional details. Test notes on the person’s own published shifts only in `schedule-reads.test.ts`. Share `formatTimeRange` labels via `hours-ui/time.ts` and `dashboard-modules/src/index.ts`. Show “Cleanup time 00:00–01:00 · Bring the terrace in” in `rota-cards.ts` and both schedule lists, outside the cover picker’s shared `#shiftLabel`. Test midnight and hide lines for zero lengths or blank notes in `rota-view.test.ts` (both layouts), `my-schedule-screen.test.ts` and `till-schedule-screen.test.ts`. Update `dashboard/strings.ts`, `hours-ui/strings.ts` (Montaje, Limpieza), both guides in five languages and both UI references. Remove A2737 from both backlogs. Check 390 and 1280, both themes, English, Spanish and Galician before Lane P.

```
Land-check:
product: 440-750
tests: 320-570
files:
- packages/venue-service/src/planned-service-guides.ts
- packages/venue-service/src/station-service-times.test.ts
- packages/staffing/src/*.ts
- packages/staffing/src/dashboard/*.ts
- packages/staffing/src/testing/rota-fixture.ts
- packages/workforce/src/schema/staffing/staffing.ts
- packages/workforce/src/schema/shifts.ts
- packages/workforce/src/*.ts
- packages/workforce/src/hours-ui/*.ts
- packages/workforce/drizzle/**
- scripts/migration-baseline-epoch.json
- scripts/transferred-fields.ts
- packages/dashboard-modules/src/index.ts
- apps/dashboard/src/api/staff-api.ts
- apps/dashboard/src/screens/my-schedule-screen*.ts
- apps/till/src/api/attendance-api.ts
- apps/till/src/screens/till-schedule-screen*.ts
- apps/server/src/workforce-api.test.ts
- apps/server/src/guide/*/opening-hours.md
- apps/server/src/guide/*/staff.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog.md
- docs/backlog/workforce.md
```
