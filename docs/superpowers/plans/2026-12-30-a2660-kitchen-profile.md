# A2660 — Open the assigned kitchen board without reloading

The watcher cleared the board change on 30 December at 12:55 and included Pass and View only at 14:09. Pairing stays as it is.

## Reuse search

- **Devices first.** `apps/dashboard/src/screens/devices-screen.ts:2079–2106` already offers Kitchen after matching the number (`widgets/device-pairing-fields.ts`) and under Edit → Device profile. Keep both. Staff switching offers only other point-of-sale profiles (line 169). No new step.
- **Grill** (lane F `receipts/a2650/walk.md:11,14`). `api/live-connection.ts` → `screens/till-lock-screen.ts:264,825` refreshes names on device changes. Kitchen gets an empty list by design (`till-session-routes.ts:232`). Reload runs `till-startup.ts:345` and opens the board. `till-kitchen-screens.ts` watches identity only once the board loads. Extend the sign-in equipment read, already triggered by device changes and every 15 seconds (`state/equipment-poll.ts`).
- **Pairing.** A2650 used `wa-wt onboarding` (lane F progress, 10:02). `dev-onboard.ts:72` sets `WAITRON_ENV=dev`. This alone enables automatic Counter assignment (`config.ts:345`, `boot.ts:2345`, `device-api.ts:218–268`, A1761 §3.7). `till-enrol-screen.ts:281` shows the returned number until status confirms approval. Non-dev Preparation, Demo and Live require the pairing window, number and manager’s profile choice (`join-api.ts`). Demo shares the dev chooser (`boot.ts:1643`).

## Current design

- `DESIGN.md:4785` — A1851 parts 1–4, d1–d5 and m3–m6, owner approved 4 Dec 2026, number wording 6 Dec.
- `DESIGN.md:4708–4734` — chooser p2 (10 Dec), A2010 §1–4 s1 and A2008 §3 k1, k7–k9 (11 Dec 2026), owner approved. Keep layouts, formats and controls.

## Pieces used

- Keep the lock screen’s roster and `packages/ui/src/empty-read-message.ts`. Reuse `screens/till-station-screen.ts` and `widgets/{kitchen-device-header,station-queue,kitchen-card}.ts` for Grill and its orders.

## Failing tests first, then fixes

- [ ] **“Grill opens Station on a devices change”** in `till-app-live-connection.test.ts`. Start at the staff list with `liveReadFixture` and supply `getDeviceEquipment` in the test. Send the subscribed change instead of synthesising `kitchen-screen-changed`. Expect Pat’s dish without login or reload. Keep the subscription and reverse-switch assertions. An empty Counter stays at sign-in. Cover a signed-in device after the session ends and a failed first `getTill` followed by a successful poll.
- [ ] **“Equipment reports the assigned form factor”** in `device-api.test.ts`. See both failures, then include the authenticated device’s `formFactor` on equipment GET. In `till-device-equipment.ts` and `till-app.ts`, use optional `DeviceEquipmentRead.formFactor` on GET only. A current reply for this device with `kds` on lock, empty operator name and no login pending calls `boot()` even if setup already says Kitchen. This replaces any working-hours visit. Check that Pass and View only open in their assigned modes. Restart the PIN poll if still connected and signed out on lock after failure.
- [ ] Rerun changed suites individually with `pnpm --filter @waitron/<package> exec vitest run <file> --maxWorkers=2`, plus `till-enrol-screen.test.ts` and `join-e2e.test.ts`. Repeat the two-device walk headlessly in both themes at phone and desktop widths in English, Spanish and Galician. Lane P reads before push. Request landing after its pass.

Land-check:
product: 40-85
tests: 60-125
files:
- apps/server/src/device-api.ts
- apps/server/src/device-api.test.ts
- apps/till/src/api/device-session-api.ts
- apps/till/src/state/equipment-poll.ts
- apps/till/src/state/live-gate.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-live-connection.test.ts
- apps/till/src/screens/till-device-equipment.ts
- docs/superpowers/plans/2026-12-30-a2660-kitchen-profile.md
