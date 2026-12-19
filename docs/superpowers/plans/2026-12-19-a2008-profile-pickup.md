# A2008 · Pick up a kitchen profile change within seconds

## Reuse search

Paths below start in `apps/till/src/`. Server files start in `apps/server/src/`.

- `rg -n 'A2008|A1761' docs/superpowers/specs` found the timing requirement and the earlier device decision below. Keep #6450’s switch.
- `rg -n 'REFRESH_MS|getDeviceIdentity|LIVE_STREAM_KINDS' apps/till/src` found 15-second board reads in `screens/till-{station,pass}-screen.ts`. A refused read or tap can trigger a switch. Reuse `kitchen-screen-notice.ts`’s 15-second identity check, currently for missing or unavailable screens only. Keep `state/menu-state-poll.ts` at 15 seconds. Its kitchen tick skips profile settings (`till-app.ts:3947–3956`).
- `rg -n 'device/me|live/events|setProfileKitchenScreens|updateDeviceSettings' apps/server/src` found both routes below. Dashboard assignment writes `devices` under `hardware.manage` (`device-api.ts`). Editing the same profile writes `device_profiles` under `venue.configure` (`management-device-profiles-routes.ts`). Cover both.

## Current design

- **11 Dec 2026.** The owner-approved [A2008 §4 item 3](../specs/2026-12-11-a2008-kitchen-boards-design.md#4-behaviour-the-box-and-the-till-need) calls for pickup when the live update arrives. The demo took up to 18 seconds. Keep [DESIGN.md](../../../DESIGN.md#current-drawings) frames k7 (§3.11) and k19 (all-Watch).
- **1 Dec 2026.** The owner’s [A1761 §3.1](../specs/2026-12-01-a1761-pos-device-design.md#31-live-updates-every-pos-device-gets-the-live-connection-the-box-passed-the-test) decision covered point-of-sale devices only. Kitchen displays stayed on timers. Their connection remains undecided.

## Decision needed

The watcher asked on 18 Dec at 05:08 for a comparison “within a few seconds” (Lane K archive/questions-to-2026-12-18.md:622). Polling would change §4 item 3. Before building, seek clearance for “On a healthy connection the kitchen display checks for a new profile or changed board selection every three seconds and keeps the old board until the replacement draws.” Replies and loading take extra time. If the live notification is required, the watcher takes that choice to the owner.

- **Recommend the existing device read.** Three seconds saves two seconds over five at the cost of 20 instead of 12 scheduled reads per minute. A working board adds 20, a notice goes from four to 20. Each successful `GET /api/device/me` checks device proof and enters the write queue for screens and approved profiles (`device-api.ts:302–340`). At 20 boards that is 400 such entries per minute, an illustration using A1761’s test count, not a measured fleet or capacity. Compare sale and board response times with and without those reads under the same load before landing.
- **Check for changes first.** `LiveEvents.changedSince` in `live-api.ts` could skip unchanged reads. It needs a new authenticated route and a saved position per display. Device proof still costs a read. Prefer reusing the existing route.
- **Immediate notification.** A separate `TillLiveConnection` on `/api/live/events` could wake the identity check on reconnect and changes to `devices`, `device_profiles`, `kitchen_stations` or `floor_zones`. Other devices’ edits also wake it (`device-live-api.ts` sends no IDs). Keep timers for outages. Each board adds a connection beyond the POS load, with proof checks on events and heartbeats. A1761 tested 20 connections. Adding kitchens to `layout.ts` alone also starts broad subscriptions in `till-box-connection.ts`.

## Pieces used

- **#6450, 19 Dec.** Keep `till-app.ts`’s `#boot(true)`, `screens/till-kitchen-screens.ts`’s authorised board read and `widgets/kitchen-device-header.ts`’s neutral `wt-banner` over the dimmed, inactive board.

## One PR · about 60 product lines and 100 test lines

1. First show idle Pass → Station and restored notices still waiting at three seconds in `till-app-boot-and-counter.test.ts`. Move the notice timer cases from `kitchen-screen-notice.test.ts` with their assertions to the new host. Leave notice rendering tests there.
2. In `till-app.ts`, host one `TickingClock` with `onTick` alongside the kitchen poll, replacing the notice clock. Start only in kitchen device mode. Stop and abort on switch, exit and disconnect. Reuse the notice check in `screens/till-kitchen-screens.ts`. Compare form factor, profile ID and resolved board including station and zone selections by value regardless of slot order against the loaded identity. Call `#boot(true)` once on change. Leave permissions-only edits out of faster detection. Identity lacks permissions and setup already supplies them. No API or visual change.
3. Rerun both suites for same-profile board edits, all-Watch, late replies, retry, revocation and no extra board reads before the usual 15-second refresh. Run `till-app-live-connection.test.ts` unchanged. Update only the pickup entry in `docs/backlog.md`.
