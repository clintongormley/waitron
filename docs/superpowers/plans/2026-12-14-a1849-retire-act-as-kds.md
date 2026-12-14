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
  `till-session-routes.ts:243–254`, `apps/till/src/till-app.ts:6326`). The board opens from its
  configuration (`till-app.ts:3628–3640`). Kitchen routes check scope and named actions
  (`apps/server/src/device-api.ts:527,543,563–564,582,611,617`, `pass-release.ts:45–46`). Printing
  checks `print-receipt` and `open-cash-drawer` (`receipt-print.ts:109,233–235`,
  `printer-delete.ts:140–142`, `drawer-close-reminders.ts:70`). The kitchen print occurrence is a
  fixture (`kitchen-print.concurrency.test.ts:169`).
- `rg -n 'capabilities' apps packages -g '!*.test.*'` found two whole-list checks. The watcher on
  14 December 2026 at 20:39 said “Keep the zone-save check unchanged.” An open Zones choice can
  get `device_zones.changed` after a save removes the flag. Reading again and saving works
  (`apps/till/src/widgets/device-zones-dialog.ts:232`, `apps/server/src/device-api.ts:356–370`,
  `packages/venue-service/src/device-zone-selection.ts:88,132–134`). The watcher also said “Keep the
  ordinary refresh when the setup code changes.” Note in the PR body that affected tills can read
  the menu again once (`apps/server/src/till-setup.ts:61,138,165`, `till-menu-routes.ts:148`,
  `apps/till/src/state/till-menu-offers.ts:543,603–613`, `state/last-orders-read.ts:92–95`,
  `till-app.ts:6229–6254`).

## Current design

`DESIGN.md:1524–1527` names `list`, `caps` and `kitchen`, approved 4 December 2026. Sections 1, 4 and 5 of
`2026-12-04-a1849-device-profiles-redesign-design.md` give “Shows the kitchen board on the till” and
remove the old switch. Keep the Pass wording in `k11`, approved 11 December 2026 in
`2026-12-11-a2008-kitchen-boards-design.md` §3.14.

## Pieces used

- Keep search in `wt-data-table`, Duplicate under `wt-row-actions` and Save on its existing button
  (`apps/dashboard/src/screens/device-profiles-list.ts:247–261,380`, `device-profiles-screen.ts:2687`).
- Keep Station and Pass in `renderTillKitchenChoice` and its `wt-segmented-control`
  (`apps/dashboard/src/widgets/device-profile-kitchen.ts:203`, `2026-12-08-d-a1849-kitchen-pick-one.md`).

## Finish line

Dashboard search stops matching the old label. New profiles omit the flag. API writes that supply
it get `device_profile.invalid` with `bad_capabilities`. Existing rows keep their stored list until
saved. The editor reads back only known flags and a normal Save writes that list. Duplicate copies
only known flags, preserving their order and the source row. Station and Pass still open and enforce
the same actions.

## Build and check

1. **Dashboard.** In `apps/dashboard/src/screens/device-profiles-screen.test.ts`, use a stored till
   profile with the retired flag and a surviving action. First watch the old-label search and exact
   Save and Duplicate payload expectations fail. Keep the positive search for the surviving action.
   Remove the flag from `apps/dashboard/src/device-profile-types.ts`, `i18n/strings.ts` and
   `i18n/strings/devices.ts`. Reuse the known flags for list search
   (`screens/device-profiles-list.ts:208,236,356`) and editor read-back and Save
   (`screens/device-profiles-screen.ts:1638,2110–2147`). At line 2218 pass a filtered copy
   of the stored list. The watcher on 14 December 2026 at 20:39 said “Include Dashboard Duplicate alongside the
   cleared save path.” Rerun the screen tests and `device-profile-types.parity.test.ts`.
2. **Layouts and server.** Pin the retired value's refusal in `packages/layouts/src/device-profile.test.ts`
   before removing it from `device-types.ts` and `device-profile.ts`. Keep the other flags and
   existing validator. Check `device-types.test.ts`, `device-profile-store.db.test.ts` and
   `apps/server/src/management-api.device-profiles.test.ts` for create, save and copy. Keep the
   read and action assertions in `till-api.profile-actions.test.ts:1224,2020–2071`,
   `device-api.pass.test.ts` and `kitchen-print.concurrency.test.ts`. Use `run-the-pass` to keep testing a
   known screen flag that cannot be a starting screen. Keep `shared_display_action` for forbidden
   actions. Update the remaining fixtures from the search and run every changed test file.
3. **Till and defaults.** Remove the type member in `apps/till/src/layout.ts`. Run
   `till-app.pass-screen.test.ts:484,502,545`, `till-app-setup-refresh.test.ts` and
   `packages/venue-service/src/device-zone-selection.test.ts:468`. The driver's Chromium and server
   checks at `e171da0411` already exercised board access and actions. Check the defaults in
   `packages/provisioning/src/venue-plan.test.ts`, `venue-apply.test.ts`,
   `apps/server/scripts/dev-setup.test.ts` and `demo-seed/seed.test.ts`. In
   `demo-seed/seed.madrid-baseline.test.ts:3313`, remove the flag only from the expected Cocina profile
   lists after the original capture checks at 998 and 1017. Run both languages. Keep the full row
   and seed-change comparisons at 3963 and 3996.

## Exclusions and size

Keep shared permissions, fiscal assertions, Madrid captures and manifests intact. Keep the plain JSON
column (`packages/db/src/schema/device-profiles.ts:47–57`), with no schema rebuild, venue reset,
backfill or compatibility path. Delete A1849 from `docs/backlog.md` in the same PR. The search found 111 lines in `*.test.ts`
under apps and packages. Estimate +4/−10 production, +120/−115 tests and +1/−1 test support.
