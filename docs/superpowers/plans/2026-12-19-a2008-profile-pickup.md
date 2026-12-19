# A2008 · Pick up a kitchen profile change within seconds

## Reuse search

Paths below start in `apps/till/src/`. Server files start in `apps/server/src/`.

- `rg -n 'A2008|A1761' docs/superpowers/specs` found the timing requirement and the earlier device decision below. Keep #6450’s switch.
- `rg -n 'REFRESH_MS|getDeviceIdentity|LIVE_STREAM_KINDS' apps/till/src` found 15-second board reads in `screens/till-{station,pass}-screen.ts`. A refused read or tap can trigger a switch. Reuse `kitchen-screen-notice.ts`’s 15-second identity check, currently for missing or unavailable screens only. Keep `state/menu-state-poll.ts` at 15 seconds. Its kitchen tick skips profile settings (`till-app.ts:3947–3956`).
- `rg -n 'device/me|live/events|setProfileKitchenScreens|updateDeviceSettings' apps/server/src` found both routes below. Dashboard assignment writes `devices` under `hardware.manage` (`device-api.ts`). Editing the same profile writes `device_profiles` under `venue.configure` (`management-device-profiles-routes.ts`). Cover both.

## Current design

- **11 Dec 2026.** The owner-approved [A2008 §4 item 3](../specs/2026-12-11-a2008-kitchen-boards-design.md#4-behaviour-the-box-and-the-till-need) calls for pickup when the live update arrives. The demo took up to 18 seconds. Keep [DESIGN.md](../../../DESIGN.md#current-drawings) frames k7 (§3.11) and k19 (all-Watch).
- **1 Dec 2026.** The owner’s [A1761 §3.1](../specs/2026-12-01-a1761-pos-device-design.md#31-live-updates-every-pos-device-gets-the-live-connection-the-box-passed-the-test) decision covered point-of-sale devices only. Kitchen displays stayed on timers. Their connection remains undecided.

## Two ways to detect the change

**Recommend a three-second identity check** for Lane K’s few-seconds target (18 Dec, 05:08). Allow up to one tick plus network and board load time on a healthy display. This adds 20 scheduled `GET /api/device/me` reads per minute per board (four to 20 on a notice). Each checks device proof without staff sign-in and takes the write lock to resolve screens and approved profiles (`device-api.ts:302–340`). Unchanged answers fetch no extra orders.

**Live connection.** After commit, `live-api.ts` publishes the changed types. A dedicated `TillLiveConnection` could subscribe to those two types via `/api/live/events`, check identity immediately on change or reconnect and fall back to timers. `device-live-api.ts` sends no IDs, so other devices’ edits also trigger reads. Each display holds one connection with device proof checked on events and 15-second heartbeats (`live-stream.ts`). Adding kitchens to `layout.ts` alone would start broad subscriptions in `till-box-connection.ts` and extra board reads. If immediate notification is essential, the watcher takes that question to the owner.

## Pieces used

- **19 Dec 2026, #6450.** `till-app.ts`’s `#boot(true)` rereads setup and identity before `screens/till-kitchen-screens.ts` loads the authorised board through `readKitchenScreen`.
- **19 Dec 2026, #6450.** Keep `widgets/kitchen-device-header.ts`’s neutral `wt-banner` and the old board dimmed and inactive until the replacement draws. Pass display stays read-only.

## One PR · about 70 product lines and 100 test lines

1. In server `device-api.test.ts`, first expose a missed permissions-only edit. Return `device.capabilities` (already read in `device-session.ts:139–144`) on kitchen identities only in `device-api.ts`. Type it in `api/device-session-api.ts`. Keep server action checks unchanged.
2. First fail notice recovery in `kitchen-screen-notice.test.ts` and idle Pass → Station at three seconds in `till-app-boot-and-counter.test.ts`. Share one timer across notices and boards in `kitchen-screen-notice.ts` and `screens/till-kitchen-screens.ts`. Compare kind, profile ID, resolved screen scope and permissions with loaded values. Emit `kitchen-screen-changed` once per change. Pause during switches and cancel on disconnect.
3. Rerun those suites. Check all-Watch, same-profile edits, no extra board reads at 3 seconds, normal refresh at 15, late replies, retry after failure and re-enrolment on revocation. Rerun `till-app-live-connection.test.ts` unchanged. No new stream, dashboard or visual changes.
