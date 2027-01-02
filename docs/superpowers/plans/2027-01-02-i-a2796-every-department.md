# A2796 §2 · Every department

## Reuse search

- `rg -l 'setProfileServiceScope|readProfileZones|checkZones' apps packages` and `conventions-ui.md:822`. Keep `provisioning.ts`’s unrestricted Waiter, staff permissions and profile actions. Extend save and Duplicate for any till, phone or tablet.
- Keep `till-table-routes.ts` and `till-menu-routes.ts` using `zone-access.ts` (null allows every zone). `till-table-opening.ts` requests the table’s zone. In `operations.ts`, `listZoneOffers` uses `zonePeriodMembership` to match that zone’s department to menu periods.
- Reuse `calendar-show.ts`’s fixed first option. Its fixed value is `"all"`. Here blank must never grant access.

## Current design

The owner chose [Every department, §2](../specs/2027-01-01-a2796-simpler-devices-and-profiles-design.md#2-every-department) on 1 January 2027 and approved `~/waitron-campaign-p/designs/a2796/pictures/` 01–04 and 05b over 05 on 2 January at 01:04 (“Build it as drawn (Recommended)”, lane I queue, A2796). Keep A1849 elsewhere (4 December, `docs/design/dashboard-devices.md`).

## Pieces used

- `screens/device-profile-editor-sections.ts` tabs and phone disclosures, `widgets/device-profile-where.ts` wt-combobox, wt-help-tooltip and wt-switch, `widgets/device-profile-switch-group.ts` errors.
- `screens/device-profiles-screen.ts` FormFeedback and wt-form-actions, `widgets/dashboard-read-notice.ts` retry, `screens/device-profiles-list.ts` wt-input search, wt-data-table, placeholders, phone rows and wt-row-actions.

## One pull request

Before each fix run `pnpm --filter @waitron/<package> exec vitest run <file> -t '<name>'`. Confirm the expected failure, then rerun the whole file after fixing.

- [ ] `management-api.device-profiles.test.ts` “creates and copies explicit null and renames starter Waiter”. Move the required-field check to authorised non-kitchen create/copy in `management-device-profiles-routes.ts`. Omitted `departmentId` still gives `device_profile.access_invalid` and rolls back.
- [ ] `profile-access.test.ts` “clears all three fields and preserves omitted fields”. In `profile-access.ts`, let `setProfileServiceScope` accept null `departmentId`, `allowedZoneIds` and `startingZoneId` together. Keep `checkedScope` rejecting supplied or retained zones/start without a department and enforcing kitchen limits. Correct `module.ts`’s contract.
- [ ] `till-api.profile-zones.test.ts` “Two tables each offer their own menu”. Create a third department with a table zone, table and separate published menu via `offerMenuThroughZone` only for this case. Isolate it from the shared setup (R1 and D1 share “Test offers”). With `plain`, read R1 and the new table from `/api/tables/state`. Check each `/api/service-zones/:zoneId/offers` includes its own menu ID and excludes the other. Expect this to pass already. Keep Restaurant-only refusal.
- [ ] `device-profiles-screen.test.ts` “blank marks only Department”, “Every saves and duplicates three nulls”, “Opens on follows active zones”. Pin Every first with a distinct draft value. Hide and skip zone validation for blank or Every. Send three nulls for Every in `#extrasToSend` and Duplicate. Resolve Every before waiting for names in Duplicate and the list. Keep sole-department preselection, Cancel and renames when names fail to load. Returning to one selects all zones and starts at the first. For Every, mirror `device-zones.ts`. Default to Tables with any active table zone, otherwise Counter.
- [ ] Same suite, “names each department’s zones”. Show “Every department” for null, “Department unavailable” for missing IDs. Reuse `zonesSummary` in sentence mode (“Restaurant: every zone”, “Restaurant: Terrace”). Keep phone rows unchanged and check matched text in `device-profiles-screen.a11y.test.ts`.
- [ ] `device-profile-setting-search.test.ts` “Starting zone only for named departments” covers `profileSettingFields`. Translate “Every department” and “Where a device with this profile can take orders” in all dictionaries. Correct only the mandatory starting-zone sentence in five staff guides. Run `guide-content.test.ts`. Trim §2 from the backlog.

Update old checks in the suites above (lines at 8fce5c640c). Service 569,654 accepts null and preserves it on omission. API 2375 keeps omitted create refused and 2399 refuses the retained starting zone. Dashboard 2952,3640–67 marks only Department on blank and allows a rename on Every even without names. At 5033 expect Every after Cancel and retry. Remove the unused starting-zone message in every language once only named departments with loaded zones validate that field. Record changed assertions in the PR.

Exclude subsets of departments, schema and G/H’s parts. Second to land rebases. Two Claude access reviews, PR `Design rule change:` line, EN/ES pictures plus Galician for wrapping at 390/1280 in both themes. File with watcher after P passes, attaching its report. Owner sees pictures before landing. Lane I never merges.

Land-check:
product: 45-105
tests: 105-210
files:
- docs/superpowers/plans/2027-01-02-i-a2796-every-department.md
- docs/backlog.md
- packages/module/src/module.ts
- packages/venue-service/src/profile-access.ts
- packages/venue-service/src/profile-access.test.ts
- apps/server/src/management-device-profiles-routes.ts
- apps/server/src/management-api.device-profiles.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/guide/*/staff.md
- apps/dashboard/src/screens/device-profiles-screen.ts
- apps/dashboard/src/screens/device-profiles-screen.test.ts
- apps/dashboard/src/screens/device-profiles-screen.a11y.test.ts
- apps/dashboard/src/screens/device-profiles-list.ts
- apps/dashboard/src/widgets/device-profile-where.ts
- apps/dashboard/src/device-profile-setting-search.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/devices*.ts
