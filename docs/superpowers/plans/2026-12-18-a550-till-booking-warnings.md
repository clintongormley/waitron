# A550 · Booking warnings on the till

## Reuse search

Searched `apps` and `packages` with `rg` at `bcc491e9e3`. App paths start in `apps/<app>/src`.

- **Server** · Share `floor-booking-warnings.ts`’s matching loop and `packages/bookings/src/table-removal.ts`’s `bookingsOnTables`. Dashboard compares saved plans. The till supplies affected live tables.
- **Till** · Keep `getSeatBooking` (server `till-table-routes.ts`) for single-table arrivals and `seatTableRequest` (`state/till-table-opening.ts`) for walk-ins. Multi-table Seat skips the card. Reset asks first. Update writes immediately.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [Till §§9.6–9.7](../specs/2026-11-26-till-handheld-redesign-design.md), `till/u` (owner approved pass 2 on 26 Nov 2026). [29 Nov decision](2026-11-29-till-floor-5h-booking-warnings.md) replaces §9.12’s move.
- [Zone sheet §3](../specs/2026-12-01-till-floor-menu-two-layers-design.md) `#zone`, `#zones2` (1 Dec). Keep `m2b`, `m2e`, `m3a`–`m3f` sheet surfaces (10 Dec) and [room §4](../specs/2026-12-16-a2084-order-first-and-till-bar-design.md) `o1` frame 2 (16 Dec, build approved 17 Dec). No A550-specific drawing listed.

## Pieces used

- Keep Till’s `widgets/seat-dialog.ts` card and footer and `screens/till-floor-map-panel.ts` banner. Reuse Reset’s window and buttons in `widgets/floor-zone-menu.ts` for Update. Use `packages/ui/src/components/wt-{full-screen-panel,card,foot-button-bar,dialog,form-actions,button,notice}.ts`, notices with `duration="0"`.
- Keep Bookings’ local `HH:MM` (DESIGN, confirmed 7 Dec). Share Dashboard’s wording from `i18n/{strings,strings/floor-plan-editor-gl}.ts` via `packages/ui/src/i18n/booking-warnings.ts`. Till uses `i18n/t.ts`’s `fill` and `i18n/{strings,strings/floor}.ts`.

## One build · estimate 120–180 product lines and 80–130 test lines

Watch each case fail, implement, then rerun its file with `pnpm --filter @waitron/<package> exec vitest run src/<file>`.

- [ ] **Schedule** · `packages/venue-service/src/floor-layout-due.db.test.ts` “Seat includes next service at +30 minutes, excludes +31”. Extend `floorBookingWindows` in `floor-layout-due.ts` for Seat only. Keep this service, 30 minutes’ grace, overnight and clock changes, and business-day end without periods.
- [ ] **Server** · `floor-today-api.test.ts` “Update checks Dinner, Reset checks Lunch”. Add `GET /api/zones/:id/today/booking-warnings` in `floor-today-api.ts`. Check Update’s offer against `zoneLayoutsOn` (`floor-layout-due.ts`), Reset against `recordedOnto`. Match `readRoomPlans` (`floor-revision.ts`) to `planOf`/`layoutTables` via `followersOf` (`floor-plan.ts`). Warn only for changed places, names or joins in that service.
- [ ] **Privacy** · `floor-today-seat-api.test.ts` “4 joined to 6 warns once for 4”. Expand Seat selections to live members. Return active `FloorBookingWarning[]` with assigned labels, including booked groups (`no-store`). Assert disabled Bookings returns none and polls and logs omit names. In `till-device-proof.test.ts` and `till-api.profile-{actions,zones}.test.ts` “rejects missing device, missing take-orders or outside table”. Check `requireSession`, `checkZones` and room membership before reading names.
- [ ] **Till** · `api/{floor-api,client.test}.ts` “sends action and offer or selected IDs”. In `screens/{floor-seating,till-floor-table-dialogs}.ts` check on opening Seat, including `withTableIds`. `till-app-parties.test.ts` and `screens/till-floor-screen.today-joins.test.ts` “warns before arrival or walk-in” and “checks both fixed tables”. Above the choices show one line per booking, e.g. **Booking “Garcia” starts on table 4 at 21:30.**
- [ ] **Layout** · `till-app-floor-layout.test.ts` “Cancel writes nothing, confirm sends once”. Connect `screens/till-floor-layout-edits.ts` to the zone menu. Check when Reset opens or Update is tapped. Keep one Reset prompt. Skip Update confirmation only after a clear check. Preserve revisions. Ignore late replies after closing or changing staff or room.

## Finish line

Before writing, show warnings or “Bookings could not be checked.” Staff can continue. Verify assignments stay in Bookings. No new component or changes to automatic resets, standalone Join or Take off.
Update server `guide/{en,es}/table-service.md`. Delete A550 in `docs/backlog.md` and both entries in `docs/backlog/till.md` in the landing PR.
Send Lane P uncommitted pictures of Seat on a live join, Update, Reset and a failed check at 390 and 1440 px, English and Spanish, light and dark.
