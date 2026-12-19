# A2008 · Pick up a kitchen profile change within seconds

## Reuse search

Paths below start in `apps/till/src/`. Server files start in `apps/server/src/`.

- `rg -n 'A2008|A1761' docs/superpowers/specs` found the timing requirement and the earlier device decision below. Keep #6450’s switch.
- `rg -n 'REFRESH_MS|getDeviceIdentity|LIVE_STREAM_KINDS' apps/till/src` found 15-second board reads in `screens/till-{station,pass}-screen.ts`. A refused read or tap can trigger a switch. Reuse `kitchen-screen-notice.ts`’s 15-second identity check, currently for missing or unavailable screens only. Keep `state/menu-state-poll.ts` at 15 seconds. Its kitchen tick skips profile settings (`till-app.ts:3947–3956`).
- `rg -n 'device/me|live/events|setProfileKitchenScreens|updateDeviceSettings' apps/server/src` found both routes below. Dashboard assignment writes `devices` under `hardware.manage` (`device-api.ts`). Editing the same profile writes `device_profiles` under `venue.configure` (`management-device-profiles-routes.ts`). Cover both.

## Current design

- **11 Dec 2026.** The owner-approved [A2008 §4 item 3](../specs/2026-12-11-a2008-kitchen-boards-design.md#4-behaviour-the-box-and-the-till-need) calls for pickup when the live update arrives. The demo took up to 18 seconds. Keep [DESIGN.md](../../../DESIGN.md#current-drawings) frames k7 (§3.11) and k19 (all-Watch).
- **1 Dec 2026.** The owner’s [A1761 §3.1](../specs/2026-12-01-a1761-pos-device-design.md#31-live-updates-every-pos-device-gets-the-live-connection-the-box-passed-the-test) decision covered point-of-sale devices only. Kitchen displays stayed on timers. Keep that choice.

## Timing

On 19 Dec at 21:03 the owner chose “3-second check (Recommended)” (desk 20261219-2056-k-a2008-pickup-timing). This replaces §4 item 3’s live trigger. Requests and drawing take extra time. Permission-only edits retain the existing 10–18 second delay. The watcher cleared this plan with the 20:52 changes for implementation after A2106 lands.

Move the device read in `device-api.ts` to A2106’s `withReadTransaction` so checks do not queue behind sales. Use `readDuringWrite` in `device-api.test.ts` to prove the route answers while a writer holds the lock.

## Pieces used

- **#6450, 19 Dec.** Keep `till-app.ts`’s `#boot(true)`, `screens/till-kitchen-screens.ts`’s authorised board read and `widgets/kitchen-device-header.ts`’s neutral `wt-banner` over the dimmed, inactive board.

## One PR · about 60 product lines and 100 test lines

1. First show idle Pass → Station and restored notices still waiting at three seconds in `till-app-boot-and-counter.test.ts`. Move the notice timer cases from `kitchen-screen-notice.test.ts` with their assertions to the new host. Leave notice rendering tests there.
2. In `till-app.ts`, host one `TickingClock` with `onTick` alongside the kitchen poll, replacing the notice clock. Start only in kitchen device mode. Stop and abort on switch, exit and disconnect. Reuse the notice check in `screens/till-kitchen-screens.ts`. Compare form factor, profile ID and resolved board including station and zone selections by value regardless of slot order against the loaded identity. Call `#boot(true)` once on change. Leave permissions-only edits out of faster detection. Identity lacks permissions and setup already supplies them. Only the three-second check sends `?passive=1` on `GET /api/device/me` through `api/device-session-api.ts` (watcher 21:23). Test that it skips a due sighting while ordinary identity and board reads still record one. No visual change.
3. In `till-app-boot-and-counter.test.ts` check the three-second timer, identity comparison and single reboot for same-profile board edits, all-Watch, late replies, retry, revocation and no extra board reads before the usual 15-second refresh. Run `till-app-live-connection.test.ts` unchanged. Update only the pickup entry in `docs/backlog.md`.
