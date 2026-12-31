# A2716 — Tell staff when a floor change leaves bookings without a table

Lane E · `~/waitron-campaign-e/queue.md` A2716 · One PR on `feat/e-a2716-booking-notice`, after lane K’s `feat/k-a2630-diary-walk`.

## Reuse search

- `rg -l 'removeLiveTables|settleBookingDays|dining_tables.today' apps/server/src packages/bookings/src` — extend `booking.room`. It returns no losses. `settleRoom().moved` includes successful moves and misses assignments deleted earlier by `table-removal.ts:158–176`.
- `rg -l 'staffNotices|alerts:|alertDestination|bookingHref|dashboardEnrolled' packages/{bookings,composition}/src apps/{dashboard,till}/src` — register both sources. `staffNoticeAlertSource` only detects unavailable checks. Extend `bookings-screen.ts:232–243`, which ignores dates without IDs.

- `git show feat/d-a1013-till-bookings:apps/till/src/screens/till-bookings-screen.ts` at 4c555b0335 exposes a date. Reuse D’s 13b list when joined, keeping its permission and zone checks. This base lacks it.

## Current design

- `DESIGN.md` Counts and Page banner and notices, `docs/superpowers/specs/2026-10-19-a798-degraded-trading-design.md` §§4.2–4.3, pictures 2–3. Owner chose the strip 12 Oct 2026 and the bell row 13 Dec 2026 (`docs/design/dashboard-devices.md`, List rows), with stacked actions 27 Dec.
- `docs/design/{dashboard-menus,till-floor}.md` and `docs/superpowers/specs/2026-12-29-online-booking-design.md`, The diary, approved 30 Dec 2026. Use `mockups/2026-12-29-online-booking/pictures/{10-diary-*,17-diary-any-time-*}`. The native till list (`18-till-bookings-*`) belongs to stage 2.

## Pieces used

31 Dec 2026 · Till strip in `apps/till/src/widgets/notice-strip.ts`, secondary `packages/ui-core/src/components/wt-button.ts`, bell and list actions in `apps/dashboard/src/widgets/{alert-row,alert-format}.ts`, date picker and list in `packages/bookings/src/dashboard/bookings-screen.ts`. No new window, preview, advance count or assignment changes.

## Build and prove

Run each case in its package with `pnpm exec vitest run <file> --maxWorkers=2`. Watch it fail for the stated reason, implement minimally, rerun.

- [ ] **Server** — `booking-room.test.ts` “five move, one loses its table” exercises zone/table deletion, Take off and Update layout. Refusals, edits and successful moves stay quiet. In `booking-room-job.ts` retain the floor trigger across retries, separate from today/future scope. Use the first resource since booking writes also name related tables (`classification.ts:24–26`).
- [ ] **Bookings** — `settle-room.test.ts` “nothing until the last day” covers joins, prior gaps, rollback and retry. Add nullable `floorLoss` to `schema/bookings.ts` (`pnpm --filter @waitron/bookings db:generate`, checks in `.claude/rules/data.md:453–460`). Omit from `bookings.ts` and `booking-rows.ts` public results. In `table-removal.ts` mark automatic bookings pending before release. In `settle-room.ts` mark each day’s unresolved releases and newly lost assignments checked during floor runs. Publish checked rows together only after success. Later releases stay pending. Clear on assignment in `insertTables`.
- [ ] **Sources** — `floor-notice.test.ts` “two days become one, then none” checks reassignment, cancellation and rollover. In `floor-notice.ts` count published, booked rows without live tables from `businessDayAt` today onward. Return one warning `booking.no_table` with count and earliest `businessDay`, or nothing. Export via `index.ts`. `composition.test.ts` “Bookings supplies both” checks `modules.ts` staff notices and ongoing alerts (`booking.manage`, area/screen `bookings`). Add `bookings` to Dashboard `listAlerts` in `api/live-queries.ts` and its refresh test. Keep both timers.
- [ ] **Links** — `bookings-screen.test.ts` “date alone opens the list”, `alert-row.test.ts` “Go to Bookings” and `till-app.notices.test.ts` “strip opens the same night” check `/bookings/date/YYYY-MM-DD` after midnight. Keep the dated prefix in `bookings-address.ts`. Preserve edit links. Use Dashboard’s `alertDestination`. On the till, use the existing leave check and Bookings drill with the first date passed through `found-bill-opening.ts` to the list. Test Manage bookings and restricted zones.
- [ ] **Words** — Register `floor-notice.ts` in both code guards. Check “1 booking has no table.” and “2 bookings have no table.” on both surfaces in English, Spanish, Catalan, Valencian and Galician. Reuse `nav.bookings` for the area. Update both component references. Replace the promise in all five `table-service.md#zone-reset` guides with “If a floor change leaves bookings without a table, open the notice to see the first affected day in **Bookings**.” Run `guide-content.test.ts`. Lane P checks both themes and phone wrapping before push.

```text
Land-check:
product: 100-200
tests: 160-340
files:
- docs/superpowers/plans/2026-12-31-a2716-booking-notice.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- packages/bookings/drizzle/**
- packages/bookings/src/schema/bookings.ts
- packages/bookings/src/*.ts
- packages/bookings/src/dashboard/bookings-*.ts
- packages/bookings/src/dashboard/strings.ts
- packages/composition/src/modules.ts
- packages/composition/src/composition.test.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/server/src/booking-room*.ts
- apps/server/src/guide/*/table-service.md
- apps/dashboard/src/api/live-queries*.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/widgets/alert-row.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/till/src/till-app*.ts
- apps/till/src/widgets/notice-strip.ts
- apps/till/src/i18n/staff-notices.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/recovery.ts
- scripts/staff-notice-codes.test.ts
- scripts/ongoing-alert-codes.test.ts
```
