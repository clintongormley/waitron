# A2796 part 2 · Give Waiter the first department

## Reuse search

- `rg 'deviceProfiles\.starter|setProfileServiceScope' apps packages` found Counter’s setup. Reuse it. Pairing (`device-api.ts:256`) and setup scripts (`seed-floor.ts:188`, `seed.ts:85`, `dev-setup.ts:313`) still read the mark.
- `profile-access.ts`, `conventions-ui.md:866` distinguish all zones from no department. Keep no-department handling for kitchen displays and existing unscoped profiles. Keep every request check.

## Current design

Keep A1849 §4 `list.png` (4 Dec 2026, `docs/design/dashboard-devices.md`) with 05b’s names over 05 (owner, 2 Jan 2027, 01:04). “I think it's one department at a time” (10:52, lane I `questions.md`, watcher clearance 10:54). Drop **Every department**. Keep the form and **Move to another department** unchanged.

## Pieces used

`device-profiles-list.ts` keeps `wt-data-table`, search, phone rows, placeholders and actions. In `scopeSummary`, prefix `zonesSummary` in sentence mode with the department name.

## One pull request

- [ ] First reproduce `device_profile.access_invalid` in `management-api.device-profiles.test.ts` with “rename provisioned Waiter” (PUT 200) and “Duplicate provisioned Waiter” (POST copy 201). Use Waiter’s own settings from `provisionTestVenue`. Read both back.
- [ ] Fail “Waiter shares Counter’s department, every zone and start” in `provisioning.test.ts` and `venue-apply.test.ts`. Update the setup summary at line 30. Remove the exception, comment and starter read in `provisioning.ts:145–164` and the null override in `seed.madrid-baseline.test.ts:3588`. Check the profile supplies the start in `boot.setup-routes.test.ts`. Check “preserves every Madrid seed row” with `apps/till/src/state/device-zones.test.ts`. Expect Tables for the demo’s Dining room and Counter for counter-only setup. Add a table zone in the boot test and check both zones are offered with Counter still the profile start. With Starts on set to Tables and no device override, this changes the home screen after adding tables from Tables to Counter. Explain how to choose the room as **Starting zone** in the five table-service guides.
- [ ] Fail “shows the saved serving scope” and “keeps the profile link” in the Dashboard suites below. Port only #8341’s named rows and phone search checks (“Restaurant: every zone”, Terrace, deleted and empty zones). Preserve Kitchen and unavailable names.
- [ ] Revise [A2796](../specs/2027-01-01-a2796-simpler-devices-and-profiles-design.md) intro, decision 1, §2, §8 and Order, superseding A1761 §3.3 (1 Dec). Align conventions, backlog and five guide languages. One department per till profile. Duplicate and edit for another, then switch profiles on the device.

About 60 guide and documentation lines besides this plan. Rerun each suite after its fix, plus `guide-content.test.ts`, singly with `--maxWorkers=2`. Close #8341 explaining why and delete its branch before filing. Report changed checks and `Design rule change:`. Lane P checks wide and phone in both themes. Watcher lands.

```text
Land-check:
product: 3-8
tests: 35-100
files:
- packages/venue-service/src/provisioning.ts
- packages/venue-service/src/provisioning.test.ts
- packages/provisioning/src/venue-apply.test.ts
- apps/server/src/management-api.device-profiles.test.ts
- apps/server/src/boot.setup-routes.test.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/dashboard/src/screens/device-profiles-list.ts
- apps/dashboard/src/screens/device-profiles-screen.test.ts
- apps/dashboard/src/screens/device-profiles-screen.a11y.test.ts
- apps/server/src/guide/*/devices.md
- apps/server/src/guide/*/staff.md
- apps/server/src/guide/*/table-service.md
- docs/developers/conventions-data.md
- docs/developers/conventions-ui.md
- docs/backlog.md
- docs/superpowers/specs/2026-12-01-a1761-pos-device-design.md
- docs/superpowers/specs/2027-01-01-a2796-simpler-devices-and-profiles-design.md
- docs/superpowers/plans/2027-01-02-i-a2796-first-department.md
```
