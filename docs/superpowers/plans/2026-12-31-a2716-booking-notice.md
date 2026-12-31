# A2716 — Tell staff when a floor change leaves bookings without a table

Lane E · `~/waitron-campaign-e/queue.md` A2716 · One PR on `feat/e-a2716-booking-notice`, after lane K’s `feat/k-a2630-diary-walk`.

## Reuse search

- `rg -l 'removeLiveTables|settleBookingDays|dining_tables.today' apps/server/src packages/bookings/src` — extend `booking.room`. It returns no losses. `settleRoom().moved` includes successful moves and misses assignments deleted earlier by `table-removal.ts:158–176`.
- `rg -l 'staffNotices|alerts:|alertDestination|bookingHref|dashboardEnrolled' packages/{bookings,composition}/src apps/{dashboard,till}/src` — use the Dashboard only. `staffNoticeAlertSource` only detects unavailable checks. Extend `bookings-screen.ts:232–243`, which ignores dates without IDs.

- `git show feat/d-a1013-till-bookings:apps/till/src/screens/till-bookings-screen.ts` at 4c555b0335 exposes a date. Excluded by the watcher at 11:00.

- `rg "bill.closed_at_day_end|noteChange" apps/server/src packages` found `day-close-alert.ts` for updating an open incident, `markIncidentHandled` for clearing it and the transaction’s change log for handing released IDs to the job after commit.

## Current design

- `DESIGN.md` Counts and Page banner and notices, `docs/superpowers/specs/2026-10-19-a798-degraded-trading-design.md` §§4.2–4.3, pictures 2–3. Owner chose the strip 12 Oct 2026 and the bell row 13 Dec 2026 (`docs/design/dashboard-devices.md`, List rows), with stacked actions 27 Dec.
- `docs/design/{dashboard-menus,till-floor}.md` and `docs/superpowers/specs/2026-12-29-online-booking-design.md`, The diary, approved 30 Dec 2026. Use `mockups/2026-12-29-online-booking/pictures/{10-diary-*,17-diary-any-time-*}`. The native till list (`18-till-bookings-*`) belongs to stage 2.

## Pieces used

31 Dec 2026 · bell and list actions in `apps/dashboard/src/widgets/{alert-row,alert-format}.ts`, date picker and list in `packages/bookings/src/dashboard/bookings-screen.ts`. No new window, preview, advance count or assignment changes.

## Build and prove

Watcher clearance in Lane E’s questions.md, 31 Dec 2026 at 11:00 and 11:07. At 14:54 the watcher included automatic date and time moves and revised the size estimates below. Leave deliberate table removals silent. No migration or till change.

- Use the existing booking.room job. Retry released IDs after a failed pass. Include losses the arranger finds, including calendar and service changes. Stopping or handing over the box before the alert is recorded can lose pending IDs.
- At the end, recheck those IDs and the IDs in the open alert’s params. Keep only booked parties from today on without a live table. Record or update one Dashboard warning with count and first business day. Clear it when none remain. Staff with booking.manage can mark it handled.
- In booking-room.test.ts exercise successive losses, prior gaps, reassignment and cancellation. Check the permission in composition.test.ts, the dated link and wording in alert-row.test.ts and the list in bookings-screen.test.ts. Check the warning after a zone closes and clears on reopening (watcher, 16:02). Run the alert and guide guards. Lane P checks the existing row before push.

```text
Land-check:
product: 100-150
tests: 100-137
files:
- docs/superpowers/plans/2026-12-31-a2716-booking-notice.md
- packages/bookings/src/*.ts
- packages/bookings/src/dashboard/bookings-*.ts
- packages/composition/src/modules.ts
- packages/composition/src/composition.test.ts
- apps/server/src/booking-room*.ts
- apps/server/src/guide/*/table-service.md
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/widgets/alert-row.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- packages/db/src/schema/incidents.ts
- scripts/alert-codes.test.ts
```
