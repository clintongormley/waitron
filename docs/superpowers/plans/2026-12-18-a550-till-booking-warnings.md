# A550 · Booking warnings on the till

## Reuse search

Searched `apps` and `packages` for `floorBookingWarnings`, `floorBookingWindows`, `getSeatBooking` and `updateLayoutToday` with `rg` at `bcc491e9e3`. App paths start in `apps/<app>/src`.

- **Server** · Share `floor-booking-warnings.ts`’s matching loop and `packages/bookings/src/table-removal.ts`’s `bookingsOnTables`. Dashboard compares saved plans. The till supplies affected live tables.
- **Till** · Keep `getSeatBooking` (server `till-table-routes.ts`) for single-table arrivals and `seatTableRequest` (`api/floor-api.ts`, called by `state/till-table-opening.ts`) for walk-ins. Multi-table Seat skips the card. Reset asks first. Update writes immediately.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [Till §§9.6–9.7](../specs/2026-11-26-till-handheld-redesign-design.md), `till/u` (owner approved pass 2 on 26 Nov 2026). [29 Nov decision](2026-11-29-till-floor-5h-booking-warnings.md) replaces §9.12’s move.
- [Zone sheet §3](../specs/2026-12-01-till-floor-menu-two-layers-design.md) `#zone`, `#zones2` (1 Dec). Keep `m2b`, `m2e`, `m3a`–`m3f` sheet surfaces (10 Dec) and [room §4](../specs/2026-12-16-a2084-order-first-and-till-bar-design.md) `o1` frame 2 (16 Dec, build approved 17 Dec). No A550-specific drawing listed.

## Pieces used
- Keep Till’s `widgets/seat-dialog.ts` card and footer, `screens/till-floor-map-panel.ts` banner and `widgets/floor-zone-menu.ts` Reset dialog. Reuse `packages/ui/src/components/wt-{full-screen-panel,card,foot-button-bar,dialog,form-actions,button,notice}.ts` with persistent warnings. On failure use `widgets/first-read-notice.ts` with “Bookings could not be loaded.”, Try again and the original actions still available.
- Use Bookings’ local `HH:MM` (DESIGN, 7 Dec). Follow Dashboard’s table and group wording in Till’s four languages via `i18n/{strings,strings/floor}.ts` and `i18n/t.ts`’s `fill`. Leave Dashboard’s catalogue alone.

## Three independently usable slices

Run each named case red, implement, then rerun the file with `pnpm --filter @waitron/<package> exec vitest run src/<file>`.

**1. Seat (140–190 product lines, 80–120 test lines)**

- [ ] In `packages/venue-service/src/floor-layout-due{.db.test,}.ts` reuse service runs and local times independently of layout sets. Test “no plan, current service plus next service at +30 minutes, excludes +31”. Keep 30 minutes’ grace, overnight and repeated-hour handling and business-day end without periods.
- [ ] Extract the booking lookup from server `floor-today-edits.ts`’s `refuseBooked` for Take off, Seat and Update/Reset. Take off keeps its window and already refuses a booked table, so needs no warning. Extend the private `seat-booking` read in `till-table-routes.ts` and `api/{floor-api,client.test}.ts` to return the card and active warnings together. Check every selected table and live member with `checkZones` and room membership. In `floor-today-seat-api.test.ts` test “4 joined to 6 names 4 once”, disabled Bookings, unchanged assignments and no names in polls or logs. Keep the assigned group label for a booked group.
- [ ] In `screens/{floor-seating,till-floor-table-dialogs}.ts` wait for that read including `withTableIds`. In `till-app-parties.test.ts` and `screens/till-floor-screen.today-joins.test.ts` check both fixed tables and **Booking “Garcia” starts on table 4 at 21:30.** before seating. For the matching booking ID put the assigned table on the card instead of repeating it.

**2. Update layout and Reset to plan (150–210 product lines, 80–130 test lines)**

- [ ] Add a private zone warning read in `floor-today-api.ts` and the same till client. Test “Update checks offered Dinner, Reset recorded Lunch” in `floor-today-api.test.ts` using server `floor-layout-due.ts`’s `zoneLayoutsOn` or `recordedOnto`. Export `followersOf` in `floor-plan.ts` to map `planOf`/`layoutTables` to `floor-revision.ts`’s `readRoomPlans`. Reuse `affectedTables` with an option to skip position. Compare presence, effective label and group members by physical ID. Ignore position and rotation alone.
- [ ] In a new `screens/floor-layout-warnings.ts` called by `screens/till-floor-layout-edits.ts`, check on opening Reset or tapping Update. Keep one Reset prompt. Mark Update busy and proceed directly only if clear. Otherwise use `openPlanAction` with “Update layout”, Cancel and primary Update. Test “Cancel writes nothing, confirm sends once with original revision” in `till-app-floor-layout.test.ts`.

### 3. Join

Watcher clearance (Lane F questions, 21 Dec 2026 at 06:59). Seat skips occupied tables.
For Join, add a warnings-only option to the same read. Keep session, zone and room checks.
Return no arrival card. Keep the occupied Seat privacy case unchanged and test the exact
warnings-only response, client query and warning after a successful Join with guests.

Watcher clearance (Lane F questions, 21 Dec 2026 at 07:13). Include the free-table
merge and the order screen's Join in this slice. Reuse the same strips, retry and Close
in the order header beside existing warnings. A later move must leave the warning visible.
Test free-table Join on the floor and occupied Join in the order screen, with pictures of both screens.

Land-check:
product: 25-140
tests: 15-140
files:
- apps/server/src/till-table-routes.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/api/client.test.ts
- apps/till/src/screens/*floor*.ts
- apps/till/src/screens/table-bill-actions.ts
- apps/till/src/screens/till-table-order-screen.ts
- apps/till/src/screens/table-order-screen-styles.ts
- apps/till/src/till-app-table-service.test.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog*.md
- docs/backlog/till.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-18-a550-till-booking-warnings.md


- [ ] After a successful Join in `screens/till-floor-layout-edits.ts`, show the same warnings for the joined tables without another step. Check that the warning follows success in `screens/till-floor-screen.today-joins.test.ts`.

**Access** · For Seat add only the joined member outside permitted zones in `till-api.profile-zones.test.ts`. Only the new layout read adds device, take-orders and zone cases in `till-device-proof.test.ts` and `till-api.profile-{actions,zones}.test.ts`. Use no-store. Ignore replies after dismissal or staff or room changes. Update server `guide/{en,es}/table-service.md` and narrow then remove A550 in `docs/backlog{,/till}.md`. Automatic resets gain no warnings. Assignments stay in Bookings.

For each slice send Lane P uncommitted pictures including failed reads at 390 and 1440 px in English and Spanish, light and dark. Wait for the owner’s picture decision before landing.
