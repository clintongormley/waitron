# Move the till’s device-zone flow into Device Settings

## Reuse search

- `rg -n 'TillDeviceSettings|state/device-zones|page-notices|deviceZone|DeviceZones' apps/till/src apps/dashboard/src` found the till’s `DeviceSettings` class. Extend it so the live read and the editor share their existing API, session and request checks. Use `state/device-zones.ts` for navigation and `widgets/page-notices.ts` for the pending message as they stand.
- `rg -n -i 'choose zones|device settings|staff notices|no zones|zone picker|page notices|restricted zones|till zone|zone selection' DESIGN.md docs/developers/shared-pieces.md docs/developers/design-system.md` found the existing notice and sheet patterns. Keep the Floor zone sheet and Counter `c4` in [Current drawings](../../../DESIGN.md#current-drawings) and the zone rules in [A1761 §3.4](../specs/2026-12-01-a1761-pos-device-design.md#34-zones-and-where-a-device-opens). Reuse `emptyZones` and `zoneReadNotice` in `screens/till-device-settings.ts`, `packages/ui/src/first-read-notice.ts` for read failures, and `widgets/device-zones-dialog.ts` for Choose zones. Preserve the wording, controls, markup and placement.

## Move one flow

This move is smaller than 1,000 lines because the neighbouring identity and clocking code serves the whole app.
The zone read in `readStartingOffers` stays in the app because sign-in needs the selection before it chooses the opening tab and loads offers, and handles a failed read differently on a handheld.


Lane F · SPLIT-TILL-APP-REST · PR 55. Move the code mechanically and preserve its behavior. Allow three hours to open the PR, with 45 minutes each for the baseline and move, checks, review, and fixes and push. Get the lane’s plan review before building.

1. Move the zone methods in `apps/till/src/till-app.ts` (6103–6256), queued selection and setup, and their reset into `apps/till/src/screens/till-device-settings.ts`. Keep `DeviceSettings(host, callbacks)`. Extend the existing callbacks object without unpacking it. Use closures because navigation, time and Floor initialise later. Use live getters and setters for the app’s reactive fields. Keep setup numbering, general profile setup and sign-in in the app. Preserve the poll and the order of reconciliation at basket changes, request completion and `updated`. After each await check abort, connection, session, API, device, profile, editor opening and write. Keep the unchanged-scope shortcut and retry a failed setup read on the next tick. A save replaces the queued selection and clears its setup. Sign-out clears both. Apply setup, payment mode and navigation in order when the basket, table and outgoing requests allow it. Block new picks in a narrowing zone and let the holding table send or remove only while its zone remains on the profile.
2. Move the zone branches at 12304–12371 and the page notice render into the same class. Keep the sign-in loading view, tab body and box connection check in the app. Use the existing menu refresh for notice Retry and same-person sign-in for empty-view Retry. Keep the newest Retry’s busy state and the wide till’s Settings button. Suppress the zone read failure when the box connection notice takes over.

**Connections.** The app calls `deviceZoneAllows` at its nine current checks, `choosesZones` at sign-in, `reconcileSavedDeviceZones` at 824, 1485 and 3284, `readLiveDeviceZones` at 2018, `resetPendingZones` at 9514, `handheldWithoutZones` in the tab and shell, `emptyZoneView(handheld: boolean)` after the tab choice and the two notice renderers at 13091–13101. Keep separate template positions. Move both Retry flags and the retry number into the class, requesting a host update on flag changes. Read the opening and write counters directly and make `refreshOpenZones` private. Remove the callbacks for choosing, hiding, checking the table profile and accepting a selection. Retain `showZoneNotice` for the app’s reactive notice.

**Callback count.** Counting the declarations at `till-device-settings.ts:100–122` gives 21. Keep 17 (`api`, `deviceId`, `operatorName`, `operatorSession`, `closeSettings`, `zoneSelection`, `requestsOut`, `showZoneNotice`, `readIdentity`, `activeProfileId`, `approvedProfiles`, `hasOpenOrder`, `leaveCoordinator`, `basketOwner`, `draftSync`, `recordProfileSwitch`, `enterSwitchedProfile`). Add 18 (`formFactor`, `counterHasItems`, `counterServiceZoneId`, `partylessLines`, `tableZoneId`, `orderScreenShown`, `nextSetupNumber`, `queueProfileSetup`, `applySelection`, `zonesUnread`, `zoneNotice`, `handheld`, `floorLoadedWithoutTables`, `deviceNavigation`, `activeTab`, `hasDrill`, `noBoxSpeaks`, `refreshContext`) plus `retrySignIn` and `openSettings` for 37 total. Check the actual counts in the PR.

Once unblocked, call `applySelection(selection, setup)` once. The app applies any setup with its original number, sets the profile, then keeps lines 6236–6255 together (selection, payment mode, zone list, tab, Floor and Counter). The retry callback keeps the current sign-in arguments together. The watcher cleared this smaller cut on 14 December at 14:26.

## Prove the move

Before and after, run `pnpm --filter @waitron/till exec vitest run <files> --reporter=default` and record counts. The files below are under `apps/till/src/`.

- `till-app-device-zones.test.ts`. Live narrowing keeps basket identity and price, a late poll leaves the saved Counter at Bar, a departed operator’s pending scope leaves the next operator free to edit, and a table whose zone left the profile keeps its draft with Send disabled. Failed-read Retry recovers the Floor and overlapping Retry never mounts it early.
- `till-app-setup-refresh.test.ts`. A changed zone applies new courses and an older reply leaves them in place. Run `till-app.no-box-notices.test.ts` for a single box notice and recovery, `till-app-floor-empty.test.ts` for empty Floor and the empty-zone cases in `till-app-boot-and-counter.test.ts`.

In a disposable checkout under `mktemp -d`, make these breaks separately. Cases are in `till-app-device-zones.test.ts` on d6391f8f52 except the last.

- Drop opening and write checks → 489 “an old poll cannot overwrite a successful own save or repaint its newer editor” (Bar at 516–517). Line 486 checks “aborts a disconnected read and refuses its late scope after reconnecting” (467).
- Skip pending reset → 368 “drops the departed operator's pending scope before allowing the new operator's zone”.
- Drop the holding table’s profile check → 3716 “the table whose zone left the profile cannot send its dishes, and leaving it applies the waiting narrowing (%s)” (Send disabled).
- Remove newest-Retry check → 2910 “a second Retry keeps the section while its read is out, even when the first read answers first”.
- Remove the box check at 12348 → `till-app.no-box-notices.test.ts:540` “says only Can't reach the box, %s, and the zones notice returns once a box answers”.

Restore each change, rerun and remove only your scratch files. Run `pnpm --filter @waitron/till typecheck` and `pnpm exec vitest run scripts/product-file-size.test.ts`. Check CI on the PR head.

**Size and backlog.** Estimate about 210 lines moved in one flow. `wc -l` gives 13,470 for the app and 454 for Device Settings. Expect about 13,320 and 674 respectively, allowing about 60 app wiring lines and 20 callback declarations offset by retired callbacks and getters. Product about +310/−240, net +70 against a target of 75. Tests and test support each +0/−0. Device Settings fits under 1,000 and the app still needs later cuts. Lower the 13,493 cap in `scripts/product-file-size-limits.json` by the measured app loss to preserve 23 lines of room, about 13,343. List each touched file’s before and after counts in the PR. Record the move in `docs/backlog.md`, link this plan in `docs/backlog/till.md` and keep the split open.
