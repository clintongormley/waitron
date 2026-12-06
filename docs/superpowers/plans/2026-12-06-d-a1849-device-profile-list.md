# A1849 §4 — Device profiles list and delete

Show what profiles do and which devices use them. [A1849 §4](../specs/2026-12-04-a1849-device-profiles-redesign-design.md)

## List and usage

- Move the list presentation from `apps/dashboard/src/screens/device-profiles-screen.ts` to a new
  sibling `device-profiles-list.ts`, keeping the screen below 2,750 lines. Reuse `wt-data-table` and
  connected row links. Show Name, Kind of device, Where it serves, What it can do, Used by and ⋮.
- Keep the kind labels. Use the existing department, zone, station and kitchen mapping reads for
  named scope, including Station and Pass. Keep all, empty and unavailable scope distinct.
  Summarize enabled capabilities in editor order, for example Orders · Cash · Cards · Receipts · Pass.
- Use Card readers’ `PhoneRows` and `phoneRow` for bold name, muted kind and usage, then concise
  till capabilities or kitchen scope. Keep the end-pinned Edit, Duplicate and Delete menu usable.
- Keep the table’s search and ranking. Use a slotted `wt-input` with `searchTerm`, as on Staff.
  If the shared matcher finds a row through hidden words, show its full matching scope or
  capability text, including on phone. Clear the extra detail when the search clears.
- Watch `listDevices` passively. Count current `deviceProfileId` only. `packages/layouts/src/device-profile-store.ts`
  lines 264 and 328 check active holders and list active, undeleted devices. `packages/db/src/schema/devices.ts:62`
  makes deleted rows inactive. Show a linked count or muted Not used once loaded, and unavailable on failure.

## Link and delete

- Add `/devices/profile/<id>` in `apps/dashboard/src/navigation.ts`. In `apps/dashboard/src/screens/devices-screen.ts`,
  offer that id even without rows or names, then call `chooseFilter` with `remember: false` after options render.
  Keep the segment through updates and device edits. Restore the saved filter on Back. Manual changes clear the segment.
- In `apps/dashboard/src/dashboard-app.ts`, gate usage on `hardware.manage`. Profile reads and DELETE need `venue.configure`.
  Reuse in-place sign-in for Open these devices. Recheck destination access after sign-in. Stop stays on the source page.
- For known use, `wt-dialog` names the profile and devices as the reason and offers **Keep it** and **Open these devices**.
  Keep `wt-delete-dialog` for zero or unknown usage. On `device_profile.in_use` from DELETE, show the refusal with generic
  wording until current names are available. Keep focus return and one submit per confirmation.
- Localize in `apps/dashboard/src/i18n/strings.ts` and `apps/dashboard/src/i18n/strings/devices.ts`.
  Update `apps/server/src/guide/en/staff.md`, `apps/server/src/guide/es/staff.md` and `docs/backlog.md` for §4.

## Checks and size

- Start red in `apps/dashboard/src/screens/device-profiles-screen.test.ts`. Cover live reassignment, a revealed search match,
  phone actions and focus, named refusal before DELETE and generic refusal after a stale zero. Keep success and double-submit checks.
- Add `apps/dashboard/src/dashboard-app.device-profile-used-by.test.ts` using `mountProfileApp`.
  Follow Used by and Open these devices past a stale saved filter. Reload, go Back and remove the last match live.
  Check no usage read or names without hardware rights, Stop, and continuation after allowed sign-in.
- Compare the list, delete dialogs and linked Devices view with `list.png` and `phone.png` where
  applicable at 1440 and 390 px, English and Spanish, light and dark. Send pictures to lane P, then the owner.
- Estimate added/removed lines. Product and copy 330/155 (at most 45 net in Devices, cap 2,500).
  Tests 175/35. Guide and backlog 8/6. Keep existing API, grants and storage.
