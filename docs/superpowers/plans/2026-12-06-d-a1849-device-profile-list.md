# A1849 §4 — Device profiles list and delete

Show what profiles do and which devices use them. The watcher’s 6 December 21:23 clearance splits
[A1849 §4](../specs/2026-12-04-a1849-device-profiles-redesign-design.md) into two pull requests.

## 4a. Read the profile list at a glance

- Start red in `apps/dashboard/src/screens/device-profiles-screen.test.ts`. Check named till zones
  and kitchen station/pass coverage, capability order and grouped card methods, and a search
  that shows the hidden match until cleared. Retain the passive-read and unavailable-scope cases.
  In `device-profiles-screen.a11y.test.ts`, check a phone row fits at 390 px and keeps its link and ⋮.
- Move list columns and summaries from `device-profiles-screen.ts` to `device-profiles-list.ts`.
  Keep `wt-data-table`, real edit links and row actions. Use the existing zone, station and
  profile kitchen reads. Omit department names. Distinguish every, empty and unavailable scope.
  Summarize capabilities in the editor’s order and show connected and hand-keyed cards as Cards.
- Use Card readers’ `PhoneRows` and `phoneRow`. Show kind and the short till capability or
  kitchen scope under the name. Keep the menu. Use Staff’s slotted `wt-input` and `searchTerm`
  with the shared matcher to show text that matched in a hidden scope or capability.
- Localize in `apps/dashboard/src/i18n/strings.ts` and `strings/devices.ts`. Update the matching
  `apps/server/src/guide/{en,es}/staff.md` sections and `docs/backlog.md`. No new reads. Estimate
  +390/−160 product and copy, +125/−35 tests and +8/−6 docs.

## 4b. Open the devices that use a profile

- Watch `listDevices` separately and only with `hardware.manage`. Count active devices by current
  profile (`device-profile-store.ts:283,350`, `devices.ts:62`). Show linked counts, muted Not used
  for a loaded zero, and separate loading and unavailable states. Hide Used by without permission.
- Add `/devices/profile/<id>` in `navigation.ts` and follow Menus’ `chooseFilter` with `remember:
false` in `devices-screen.ts`. Use a translated fallback label and preserve the segment through
  refresh and device detail links. Restore the saved choice on leaving unless staff chose another.
  Keep address handling in a separate file if Devices would pass 2,500 lines.
- Give Device profiles a callback from `dashboard-app.ts` that exposes the existing permission
  continuation. Put the `hardware.manage` check, in-place sign-in and recheck in
  `device-profile-used-by.ts`, with the callback and current permissions supplied by the app.
  Keep the app within its 4,000-line cap. Stop leaves staff on Device profiles.
- Reuse `wt-delete-dialog` with an opt-in primary action. Open blocked when holders are known and
  keep their names if the count later drops to zero. A fresh Delete reads current usage. For zero
  or unknown usage, ask for confirmation. A `device_profile.in_use` answer blocks that dialog until
  closed. Use the existing refusal while names are unavailable or `hardware.manage` is absent.
  **Open these devices** offers in-place sign-in when required. An in-use answer offers **Keep it**
  and **Open these devices** without the frame’s instruction sentence, per the 5 December rule.
- Start red in the profile screen and `dashboard-app.device-profile-used-by.test.ts` (reuse
  `mountProfileApp`) for live reassignment, a blocked dialog after a live zero, both links over a
  saved filter, reload, Back, permission gating, Stop and sign-in. Keep success and double-submit
  checks. Pin the opt-in action and default in `wt-delete-dialog.test.ts`. Estimate +250/−85
  product and copy, +315/−40 tests and +8/−6 docs. Use the full review for the permission path.

For each pull request, run its changed test files. Compare affected views at 1440 and 390 px in
English and Spanish, light and dark. Use approved `list.png` and the `phone.png` reference, then
send through lane P to the owner.
