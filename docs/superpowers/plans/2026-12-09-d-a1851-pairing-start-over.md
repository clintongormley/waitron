# A1851 · Start over on the waiting and ended pairing screens

## Current design

- [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings) lists `mockups/2026-12-04-devices-pairing/{d1,d2,d3,d5}.png`, approved 4 December. Use “pairing/paired/to pair” per [decision 6 and Part 2][spec]. Remove d3's Dashboard link now that Start over will withdraw the ask ([number plan](2026-12-05-d-a1851-pairing-number.md)). Keep d5's reason and **Try again**. Omit the pictured next-step sentence under the [5 December refusal rule](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left).

## Pieces used

- Keep the name field and shared input error in `apps/till/src/screens/till-enrol-screen.ts`. Use `wt-button` and the existing `device.join_start_over` wording in `apps/till/src/i18n/strings.ts`. Use `packages/ui/src/components/wt-foot-button-bar.ts` on d1, d2, d3 and d5, with d1’s full-width **Ask to pair** and its Cancel slot in the chooser, and primary **Try again** above secondary **Start over** on d5. Keep the 52 px shared buttons (44 px in the frames). Use the footer part to remove the line and band and align the buttons with the text. Reuse d2’s heading, text and spacing on d3 and d5. Raise `--wt-till-enrol-number-size` for d3. Use its message slot with `formMessage` and `formMessageStyles` from `packages/ui-core/src/components/wt-form-actions.ts`. Check the footer also fits when the chooser embeds it in **Pair another device** (`till-device-chooser.ts`).

## Build and check

- [ ] Start with `apps/server/src/device-api.test.ts` for missing or malformed proof, a different fresh request id and the full-disk gate. In `join-e2e.test.ts` check the manager's list, a checked ask withdrawn before Pair, approval first, repeat withdrawal and a returning device before and after its first status read. Ensure the returning cookie is untouched, the same device can ask again, and an old cookie leaves a replacement's claim intact. Run the new cases and see them fail before editing product code. [Returning-device fixtures][e2e]
- [ ] In `apps/server/src/device-api.ts`, add `POST /api/device/join/withdraw` with JSON `joinId`, the id the screen already holds. Require the parsed cookie's candidate. A missing or malformed cookie gets 401 and an id mismatch answers `ended` before database access. Keep the cookie untouched, including the previous proof for a returning device. The knock reply stays as it is. [Knock][knock] · [Request creation][requests] · [Cookie parser][cookie]
- [ ] In `apps/server/src/join-requests.ts`, delete only the matching node, id, device kind and candidate hash in `withTransaction`. Clear the number check only on a matched delete in that write turn, as the returning knock does. A rollback leaves the ask available for another check. On a miss, reuse the [active-device token check][approval] to answer `approved` if approval won, otherwise `ended`. Return the result as `status`. The [change feed][feed] refreshes the [Dashboard pending list][live] on commit.
- [ ] Keep the device mount and origin check. Admit withdrawal through `DEVICE_OPEN_WHILE_DISK_FULL` and pin it in `device-api.test.ts`, as for starting a request. Write errors still use the existing handler. Record the pending-cookie proof in `till-api.profile-actions.test.ts` and add the route to `BLIND` in `till-api.session-person.test.ts`. Device-record writes, new records, migrations, manager permissions and the other pairing screens are outside this cut. [Boot gates][boot] · [Disk gate][disk]
- [ ] First extend `apps/till/src/api/client.test.ts` and `apps/till/src/screens/till-enrol-screen{,.unsaved,.a11y}.test.ts`. Cover d3 edit and ask again, approval, a lost reply followed by `not_approved`, an expired cookie, draft discard during withdrawal and late replies after teardown. Replace the old d3 link assertion with a Start over assertion. Cover d5 reset and same-name retry. In `apps/till/src/till-app.test.ts`, remove the superseded link navigation check and preserve the native leave assertions for edits, reverts and submissions.
- [ ] Add `withdrawJoin(joinId, options)` to `apps/till/src/api/device-session-api.ts`. Pause polling during the bounded withdrawal and ignore earlier replies with the request generation. Draft discard still cancels a knock. `approved` enters d4. `ended` or `device.unauthorized` returns to the focused name field with the submitted name as the draft baseline. A transport failure restores the d3 action and polling with the [existing generic refusal][copy]. If polling then sees `not_approved`, return to the name. Once a poll confirms it is still pending, a later end shows d5 and focuses its heading. **Try again** submits the same name and d5 **Start over** returns to the name field without a server call. Keep an edit delivered while the ask was being sent as a draft. Hold keyboard focus during the write with the shared button’s loading state, and focus the number step’s heading when it opens. d2 **Start over** also keeps the name. Update the existing reset test.
- [ ] Re-run the named tests and `apps/server/src/guide-content.test.ts`. Add a sentence on editing the name with **Start over** to the existing pairing steps in [English][guide] and [Spanish][guide-es]. Add a dated pointer for the omitted d5 sentence in the [spec][spec] and update the [A1851 backlog entry](../../backlog.md#the-till-devices-and-table-service). Compare d1, d2, d3 and d5 at 390 and 1440 px in English and Spanish, light and dark. Record differences and check the Dashboard row disappears without a reload. Have Lane P read the built pictures before the owner. The PR’s `Design rule change:` line records that the pairing footer has no top line or band.

Estimate 90–125 product lines and 120–175 test lines. Drafted by Codex GPT-6.2 Sol high, amended after Claude's plan review. The watcher cleared the d2, styling and picture changes on 9 December at 22:38. On 10 December at 00:31 the watcher cleared the reviewed draft, focus and typography fixes, including building the approved d1 name screen in this PR. At 00:41 the watcher also cleared the later-denial correction.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-2--the-devices-screens-frames-d1-d3-d4-d5
[e2e]: ../../../apps/server/src/join-e2e.test.ts#L1249
[cookie]: ../../../apps/server/src/device-session.ts#L58
[requests]: ../../../apps/server/src/join-requests.ts#L139
[approval]: ../../../apps/server/src/join-requests.ts#L451
[knock]: ../../../apps/server/src/device-api.ts#L230
[boot]: ../../../apps/server/src/boot.ts#L1236
[disk]: ../../../apps/server/src/device-api.ts#L933
[feed]: ../../../packages/db/src/tenancy.ts#L6
[live]: ../../../apps/dashboard/src/api/live-queries.ts#L164
[copy]: ../../../apps/till/src/i18n/codes.ts#L1192
[guide]: ../../../apps/server/src/guide/en/table-service.md#L1747
[guide-es]: ../../../apps/server/src/guide/es/table-service.md#L1862
