# A2716 — Tell staff when a floor change leaves bookings without a table

Lane E · `~/waitron-campaign-e/queue.md` A2716 · One PR on `feat/e-a2716-booking-notice`, after lane K’s `feat/k-a2630-diary-walk` and D’s A1013 part 13b.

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

- [ ] **Server** — `booking-room.test.ts` “five move, one loses its table” covers zone and table deletion, Take off and Update layout. Refusals, ordinary edits, prior gaps and successful moves stay quiet. Reuse the job’s wake and retry. Confirm with the watcher whether a calendar change making a table unusable counts too.
- [ ] **Bookings** — `settle-room.test.ts` “nothing until the last day” covers joins, intervening edits, restart and retry. Once released, an assignment looks like one that never existed. Add nullable internal `floorLoss` in `schema/bookings.ts`, excluded from `bookings.ts` and `booking-rows.ts` public reads. Rebuild with `pnpm --filter @waitron/bookings db:generate` and check the migration per the data rules. In `table-removal.ts` mark affected booked rows released before removing assignments. In `settleRoom` do the same for any non-requested booking losing its last live table. Clear on assignment in `insertTables`. Include outstanding release days even on today-only passes. At successful job end mark only processed, still released and unassigned IDs lost together. An interrupted pass leaves releases for retry.
- [ ] **Sources** — `floor-notice.test.ts` “two days become one, then none” checks reassignment, cancellation and rollover. In `floor-notice.ts` count lost, booked rows without live tables through the end of their business day. Return one warning `booking.no_table` with count and earliest day, or nothing. Export via `index.ts`. Check both registrations in `composition.test.ts` against `modules.ts` (ongoing alert with `booking.manage`, area and screen `bookings`). Add bookings to `listAlerts` in Dashboard’s `api/live-queries.ts` and test refresh. In `box-status-rows.ts` and its test count the alert only once when both sources report it.
- [ ] **Links** — `bookings-screen.test.ts` and `alert-row.test.ts` “open the first day twice” cover `alertDestination` and `/bookings/date/YYYY-MM-DD` via `bookings-address.ts`. Clear stale dates on picker change and keep edit close returning to the list. In `till-app.notices.test.ts` check the same business day after midnight. Show the venue count to signed-in staff, the action only to those allowed Bookings. Use the leave check and pass the day through `found-bill-opening.ts` to D’s list. Keep its department and wanted-zone filtering even if that hides an affected row.
- [ ] **Words** — Check “1 booking has no table.” and “2 bookings have no table.” in English, Spanish, Catalan, Valencian and Galician plus Basque staff catalogues (`scripts/staff-catalogues.test.ts:1953`). Run both code guards. Replace the promise in all five `table-service.md#zone-reset` guides with “If a floor change leaves bookings without a table, the notice shows how many.” Run `guide-content.test.ts`. Lane P checks both themes and phone wrapping before push.

Estimate below excludes generated baseline SQL, snapshot and journal changes. Report those separately.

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
- apps/dashboard/src/screens/box-status-rows*.ts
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
