# A1849 §4 — Device profiles list and delete

Show what profiles do and which devices use them.
[A1849 §4](../specs/2026-12-04-a1849-device-profiles-redesign-design.md)

## List

- Extract columns and summaries from `apps/dashboard/src/screens/device-profiles-screen.ts` to
  `device-profiles-list.ts` beside it. Keep `wt-data-table`, row links and actions. Add Used by before ⋮.
- Keep kind labels. Name real zones, stations and pass coverage, distinguishing every, empty and unavailable
  scope. Summarize capabilities in editor order and group card methods.
- Reuse Card readers’ `PhoneRows` and `phoneRow`. Put kind and usage above till capabilities or kitchen scope
  in the detail block. Keep ⋮. Use Staff’s slotted `wt-input` and `searchTerm` with the shared matcher to show
  text that matched in a hidden scope or capability until search clears.
- Watch `listDevices` separately so its failure stays in Used by. Count active, undeleted devices by current
  `deviceProfileId` (`device-profile-store.ts:283,350`, `devices.ts:62`). Reuse its live refresh, including on
  equipment changes. Show a linked count, muted Not used for a loaded zero, and separate loading and
  unavailable states.

## Link and delete

- Add `/devices/profile/<id>` in `apps/dashboard/src/navigation.ts`. In
  `apps/dashboard/src/screens/devices-screen.ts`, offer the addressed id with a translated unnamed-profile
  label if needed. Follow Menus’ `chooseFilter` after render with `remember: false`. Check `filterValues`
  before removing the segment in `wt-filter-change`. Keep it through live updates and device detail links.
  Restore the saved choice on leaving unless the person chose another. Extract address handling if Devices
  would pass 2,500 lines.
- In `apps/dashboard/src/dashboard-app.ts`, gate usage on `hardware.manage`. Reuse in-place sign-in for Open
  these devices and recheck `hardware.manage` and destination access. Stop stays on Device profiles.
- Keep `wt-delete-dialog` and use `closeOnly`, `blocked-detail` and `blockedSecondary`. Add an opt-in primary
  style for that action in `packages/ui/src/components/wt-delete-dialog.ts`, used here. The blocked dialog
  names holders and offers **Keep it** and **Open these devices**. The 5 December refusal rule supersedes the
  frame’s instruction sentence.
- Open blocked when holders are known. With zero or unknown usage, ask for confirmation. On
  `device_profile.in_use` from DELETE, block the same dialog until closed, even after a live zero. Use the
  existing generic refusal while names are unavailable. A fresh confirmation uses current usage.
- Localize in `apps/dashboard/src/i18n/strings.ts` and `apps/dashboard/src/i18n/strings/devices.ts`. Update
  `apps/server/src/guide/{en,es}/staff.md` and `docs/backlog.md` for §4.

## Checks

- Start red in `apps/dashboard/src/screens/device-profiles-screen.test.ts` for live reassignment, hidden
  matches, named refusal before DELETE and server refusal surviving a late zero. Keep success and
  double-submit assertions. Check phone layout and focus in `device-profiles-screen.a11y.test.ts`.
- Use `mountProfileApp` in `apps/dashboard/src/dashboard-app.device-profile-used-by.test.ts` for both links
  over a saved filter, reload, Back, permission gating, Stop and sign-in. Check the opt-in action and default
  in `packages/ui/src/components/wt-delete-dialog.test.ts`.
- Compare list, dialogs and filtered Devices at 1440 and 390 px, English and Spanish, light and dark. Use
  approved `list.png` and the `phone.png` reference, then send to lane P and the owner.
- Estimate +600/−235 product and copy, including the move, +410/−75 tests and +8/−6 docs. Keep API, grants and
  storage. Use full branch review for the permission path.
