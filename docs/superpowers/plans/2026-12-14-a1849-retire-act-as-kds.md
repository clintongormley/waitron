# A1849-KDS — Retire the unused `act-as-kds` profile flag

## Reuse search

- `git grep -n -Ei 'act[-_]?as[-_]?kds|shows the kitchen board on the till' e171da0411` found 133
  lines. Use it to remove declarations, labels and fixture values. Outside Dashboard, the till's
  production literal is a type in `apps/till/src/layout.ts:49`.
  `packages/layouts/src/device-types.ts:17,49` declares it and `device-profile.ts:123` defaults it.
  Fresh provisioning carries the default through `packages/provisioning/src/venue-plan.ts:222–226`
  and `venue-apply.ts:576–580`. `apps/server/scripts/demo-seed/seed.ts:60–70` validates the seeded list
  and adds `run-the-pass`. `apps/server/scripts/dev-setup.ts:302,336–337` copies it to demo passes.
- `rg -n 'CAPABILITY_FLAGS|validateCapabilities|profileAllows|assertProfileAction\(' apps packages`
  traced the validator (`packages/layouts/src/device-profile.ts:42–57`) and the paths that carry the whole list
  (`packages/layouts/src/device-profile-store.ts:77,171,225`,
  `apps/server/src/management-device-profiles-routes.ts:230,259,292,350`, `device-session.ts:143,161`,
  `till-session-routes.ts:243–254`, `apps/till/src/till-app.ts:6326`). A till uses `show-station` or
  `show-expo` with its configured board (`till-app.ts:11796–11807`). A dedicated display opens
  its configured board at 3628–3640. Kitchen routes check scope and named actions
  (`apps/server/src/device-api.ts:527,543,563–564,582,611,617`, `pass-release.ts:45–46`). Printing
  checks `print-receipt` and `open-cash-drawer` (`receipt-print.ts:109,233–235`,
  `printer-delete.ts:140–142`, `drawer-close-reminders.ts:70`). The kitchen print occurrence is a
  fixture (`kitchen-print.concurrency.test.ts:169`).
- `rg -n 'capabilities' apps packages -g '!*.test.*'` found two whole-list checks. Keep both
  (watcher, 14 Dec 20:39). Explain in the PR that the first saved edit removing the flag can
  invalidate an open Zones choice (`device_zones.changed`). A fresh read and save worked
  (`apps/till/src/widgets/device-zones-dialog.ts:232`, `apps/server/src/device-api.ts:356–370`,
  `packages/venue-service/src/device-zone-selection.ts:88,132–134`). The same edit
  can trigger one ordinary menu refresh (`apps/server/src/till-setup.ts:61,138,165`, `till-menu-routes.ts:148`,
  `apps/till/src/state/till-menu-offers.ts:543,603–613`, `state/last-orders-read.ts:92–95`,
  `till-app.ts:6229–6254`).

## Current design

- `DESIGN.md:1524–1527` lists the 4 Dec 2026 drawings for `2026-12-04-a1849-device-profiles-redesign-design.md`.
  Section 1 (`caps`) shows “Shows the kitchen board on the till” and asks what it controls.
  Section 4 (`list`) covers search. Only §5 (`kitchen`) drops the kitchen display switch.
- No till, server or print action found uses this flag. Keep the Station and Pass choices from
  #5247 and #5525. The owner's #5525 approval covered that selector. The watcher settled the
  drawing difference on 14 Dec at 20:58. Omit the separate till switch in §1 because it would
  control no action. Explain the difference in the PR. The retirement comes from
  the backlog and `2026-12-07-d-a1849-kitchen-profile.md:17`. Keep the 11 Dec approved `k11`
  wording (`2026-12-11-a2008-kitchen-boards-design.md` §3.14).

## Pieces used

- Keep search in `wt-data-table`, Duplicate under `wt-row-actions` and Save in `wt-form-actions`
  (`apps/dashboard/src/screens/device-profiles-list.ts:247–261,380`, `device-profiles-screen.ts:2687`).
- Keep Station and Pass in `renderTillKitchenChoice` and its `wt-segmented-control`
  (`apps/dashboard/src/widgets/device-profile-kitchen.ts:203`, `2026-12-08-d-a1849-kitchen-pick-one.md`).

## Finish line

Dashboard search stops matching the old label. New profiles omit the flag.
An otherwise valid management API request to create, copy or update a profile with the flag
gets `device_profile.invalid` with `bad_capabilities`. Existing rows keep their stored list until
saved. The editor reads back only known flags and a normal Save writes that list. Duplicate copies
only known flags, preserving their order and the source row. Station and Pass still open and enforce
the same actions.

## Build and check

1. **Dashboard.** In `apps/dashboard/src/screens/device-profiles-screen.test.ts`, use a stored till
   profile with `close-deferred`, `act-as-kds`, `take-orders`, `run-the-pass` in that order and no
   Pass choice. First watch the old-label search and exact Save and Duplicate checks fail. Keep
   a positive search. Duplicate must preserve all three supported values in source order.
   Remove the flag from `apps/dashboard/src/device-profile-types.ts`, `i18n/strings.ts` and
   `i18n/strings/devices.ts`. Reuse the known flags for list search
   (`screens/device-profiles-list.ts:208,236,356`) and editor read-back and Save
   (`screens/device-profiles-screen.ts:1638,2110–2147`). At 2218 filter the stored list by
   `CAPABILITY_FLAGS` for Duplicate (watcher, 14 Dec 20:39). Check `api/client.test.ts` and
   `device-profile-types.parity.test.ts` after the layouts change.
2. **Layouts and server.** Pin the retired value's refusal in `packages/layouts/src/device-profile.test.ts`
   before removing it from `device-types.ts` and `device-profile.ts`. Keep the other flags and
   existing validator. Check `device-types.test.ts`, `device-profile-store.db.test.ts` and
   `apps/server/src/management-api.device-profiles.test.ts` for create, save and copy. Keep the
   read and action assertions in `till-api.profile-actions.test.ts:1224,2020–2071`,
   `device-api.pass.test.ts` and `kitchen-print.concurrency.test.ts`. Use `run-the-pass` to keep testing a
   known screen flag that cannot be a starting screen. Keep `shared_display_action` for forbidden
   actions. At 2021 give the display `take-orders` and `hand-over-orders` so only preparation is missing.
   Check flag order and the full-list users in `receipt-print.test.ts` and `department-transfer-api.test.ts`.
   In the same profile actions suite, sign in and take an order with a profile stored directly
   with both `act-as-kds` and `take-orders` (watcher, 14 Dec 20:58).
3. **Till and defaults.** Remove the type member in `apps/till/src/layout.ts`. Update `till-app.test.ts`,
   `till-app-boot-and-counter.test.ts` and `apps/till/test/equipment-app.ts:121`. Run
   `till-app.pass-screen.test.ts:191–198,484,502,545`, `till-app-setup-refresh.test.ts` and
   `packages/venue-service/src/device-zone-selection.test.ts:468`. Check the defaults in
   `packages/provisioning/src/venue-plan.test.ts`, `venue-apply.test.ts`,
   `apps/server/scripts/dev-setup.test.ts` and `demo-seed/seed.test.ts`. In
   `demo-seed/seed.ts`, keep only known flags from saved kitchen and waiter lists before adding
   the Demo actions so a Demo made before the change can be seeded (watcher, 14 Dec 20:58).
   In `demo-seed/seed.madrid-baseline.test.ts:3313`, remove the flag only from the expected Cocina profile
   lists after the original capture checks at 998 and 1017. Run both languages. Keep the full row
   and seed-change comparisons at 3963 and 3996.

Update remaining fixtures and run every changed test file. Check `rg act-as-kds apps packages`
for the frozen Madrid captures, the expected Madrid rows and tests of refusal, stored inputs
and the absent switch. Check the selected packages and types in CI.

## Exclusions and size

Keep shared permissions, fiscal assertions, Madrid captures and manifests intact. Keep the plain JSON
column (`packages/db/src/schema/device-profiles.ts:47–57`), with no schema rebuild, venue reset or backfill.
Dashboard Duplicate filters the saved list before sending it. Demo seeding filters kitchen displays
and active Waiter starter profiles. Both keep only known flags (watcher, 14 Dec 20:39 and 20:58).
Delete A1849 from `docs/backlog.md` in the same PR. The search found 111 lines in `*.test.ts`
under apps and packages. Estimate +4/−10 production, +120/−115 tests and +1/−1 test support.
