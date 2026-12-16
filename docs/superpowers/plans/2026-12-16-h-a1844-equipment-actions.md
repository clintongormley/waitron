# A1844 · Edit devices, profiles and card readers in another tab from ⋮

## Reuse search

- `rg -n 'itemEditLink|rowHref|rowMenuTrigger|#rowMenuButton' apps/dashboard/src` found
  the printer menu’s opener pattern in `screens/printers-screen.ts:2798–2805`. Reuse the
  addresses from the [device and reader](2026-12-05-d-a1844-equipment-row-links.md) and
  [profile](2026-12-05-d-a1844-profiles-printers-links.md) row work.
- The [shared pieces](../../developers/shared-pieces.md) point to `packages/ui/src/item-edit-link.ts`.
  It passes the anchor to `open`. For a busy menu link, `components/wt-row-actions.ts:627–665`
  cancels middle-click during capture. Keep the link directly inside the menu.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), 4 Dec 2026 — Devices `m1`, `m6`, `m7`
  ([A1851 part 4](../specs/2026-12-04-a1851-devices-and-pairing-design.md)), Device profiles
  `list` ([A1849 §4](../specs/2026-12-04-a1849-device-profiles-redesign-design.md)) and Card readers
  `r1`, `r2`, `r5`, `r13` ([A1854 parts 1, 2, 5](../specs/2026-12-04-a1854-card-readers-design.md)).
  Use the 7 Dec [phone rows](../../../DESIGN.md#list-rows) and 13 Dec reader menu decision
  ([DESIGN.md lines 1803–1807](../../../DESIGN.md#L1803), #5947). Keep Delete… last, with no Pair again or Unpair.
- Follow [A1844 §§2, 4, 6](../specs/2026-12-04-items-open-as-links-design.md) (owner, 4 Dec,
  in words) for this [rollout](2026-12-04-d-a1844-dashboard-item-links.md).

## Pieces used

Keep `wt-data-table`, its phone rows and pinned actions, `dashboard-row-actions` (Devices’
`WtRowActions` subclass in `widgets/row-actions.ts`), `wt-row-actions`, `rowActionTail` and
the other `wt-button` commands. Give `itemEditLink` from `@waitron/ui` the same test id and
label. Keep its default `ownClick`, `menu-edit` pencil, native drag and long press.

## Build and checks

Dashboard paths start in `apps/dashboard/src/`. After Claude plan review and watcher clearance, run
`pnpm --filter @waitron/dashboard exec vitest run <src/… files>`. Watch each Edit anchor
check fail on the button, then make the change and rerun. Open ⋮ with `userEvent`. Check the
label, one editor, one `history.pushState` and focus back on that row’s ⋮ after closing.

1. **Devices.** Extend the active device menu and Cancel focus cases in `screens/devices-screen.test.ts`
   for `edit-device-d1` at `/devices/device/d1` and a real click on `edit-device-t1`. In
   `dashboard-app.device-profile-used-by.test.ts` check Edit also links to
   `/devices/profile/dp1/device/d1` and Back keeps the filter. In `screens/devices-screen.ts`
   use `devicesAddress(this.profileFilterId, device.id)`, `action.edit_dialog`, `disabled: false`
   and `#editFromList(device, this.#rowMenuButton(link))`.
2. **Device profiles.** Extend “returns keyboard focus to the row menu that opened Edit” in
   `screens/device-profiles-screen.test.ts`. Press Enter on `edit-p1` at `/device-profiles/profile/p1`.
   In `screens/device-profiles-list.ts` use `deviceProfileAddress(profile.id)`, `action.edit`,
   `disabled: false` and `context.onEdit(profile.id, true)` so Cancel focuses the rebuilt menu.
3. **Card readers.** In `screens/payments-screen.search.test.ts` click `edit-r1` at
   `/payments/reader/r1` and check Close. In `screens/payments-screen.delete.test.ts` check
   `/payments/view/readers/reader/terrace` even for the switched-off reader. In
   `screens/payments-screen.test.ts` extend “does nothing while a save is still finishing”.
   While refresh waits, replace the disabled attribute check at line 3105 with `aria-disabled="true"` on `edit-r-1`. Dispatch cancelable, bubbling,
   composed `click` and `auxclick` (button 1) on the link. Expect both defaults prevented, ⋮ open
   and editor closed. Retain the busy row check and verify Edit works after release.
   Manually check keyboard focus and right-click while busy. Keep the browser’s Open in new tab
   and Copy link available as on the row.
   In `screens/payments-screen.ts` extract the encoded row address including optional `view`.
   Pass the same function to `rowHref` and `ReaderListContext` in `widgets/reader-list-columns.ts`.
   Use `action.edit_dialog`, `disabled: context.busy` and `context.onEdit(reader, link)`. Pass the
   anchor to `rowMenuTrigger` for `#editFromList`. Change that helper to take an element and
   pass the event’s current target for Details and Delete. Leave their callbacks intact.
4. In all three draggable row tests count named links outside the menu, excluding only hidden
   anchors and menu descendants. Keep row labels, Back and focus checks. Count `a[href], wt-button`
   in the Devices, reader QR/NFC and Delete order checks. Rerun the six files, the three screen
   `.a11y.test.ts` suites and UI’s `item-edit-link.test.ts` and `components/wt-row-actions.test.ts`.

Update `apps/server/src/guide/{en,es}/{devices,staff,card-readers}.md` and `docs/backlog.md` A1844.
Run `scripts/product-file-size.test.ts` and Lane H’s unchanged `write-path.e2e.test.ts`,
`inmutabilidad.test.ts`, `till-api.sell-published.test.ts` (Review Focus 1/2) and
`till-app-menu-refresh.test.ts`. Try Ctrl/Cmd-click, middle-click and right-click → Copy link.
Check the original list stays put. Expect the device or reader dialog over its list and the profile
editor on its own page. Closing each returns to its list. Show the open menus and destinations
at 390 and 1024 px, English and Spanish, light and dark, in the PR and to Lane P. Keep images out of Git.

Expect 30–45 added production lines and 65–100 test lines. Stay within Devices 2,370/2,500,
Device profiles list 431/1,000, Payments 2,530/2,750 and reader columns 310/1,000
(`wc -l`, `scripts/product-file-size-limits.json`). Leave routing, shared UI, other item mentions
and Lane D’s screens alone. Keep reader Details in the existing A1844 backlog entry for a later
address and link. Its window has no address in `payments-screen.ts:909–912`.
