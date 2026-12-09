# A1851 · Start over on the waiting and ended pairing screens

## Current design

- [DESIGN.md, Current drawings](../../../DESIGN.md#current-drawings) lists `mockups/2026-12-04-devices-pairing/{d3,d5}.png`, approved 4 December. Use “pairing/paired/to pair” per [decision 6 and Part 2][spec]. Remove d3's Dashboard link now that Start over will withdraw the ask ([number plan](2026-12-05-d-a1851-pairing-number.md)). Keep d5's reason and **Try again**. Omit the pictured next-step sentence under the [5 December refusal rule](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left).

## Pieces used

- Keep the form column and name field in `apps/till/src/screens/till-enrol-screen.ts`. Use `wt-button` and the existing `device.join_start_over` wording in `apps/till/src/i18n/strings.ts`. Reuse `packages/ui/src/components/wt-foot-button-bar.ts` for full-width secondary **Start over** on d3 and below primary **Try again** on d5. Use its message slot with `formMessage` from `packages/ui-core/src/components/wt-form-actions.ts`.

## Build and check

- [ ] First extend `apps/server/src/join-e2e.test.ts` and `device-api.test.ts`. Watch the new cases fail. Withdraw fresh and number-checked asks, and returning asks before and after status first runs. Assert list removal, claim removal, no `Set-Cookie` and return under the same device id. Cover missing or wrong proof, repeat withdrawal and both orders of approval and withdrawal. Send a stale reference with both old and new cookies after a replacement is checked and prove the replacement still pairs. [Returning-device fixtures][e2e]
- [ ] In `apps/server/src/device-api.ts`, add an `askRef` to the knock reply by hashing the random candidate token with a fixed withdrawal prefix. This names one ask even if its id or timestamp repeats. `POST /api/device/join/withdraw` matches the JSON `askRef` against the parsed cookie's candidate. A missing or malformed cookie gets 401. A stale reference answers `ended` before database access. Preserve both proofs in the cookie. Fresh asks get separate rows, returning asks replace by id, and [status can advance the saved proof][status]. [Knock][knock] · [Request creation][requests] · [Cookie parser][cookie]
- [ ] In `apps/server/src/join-requests.ts`, delete only the matching node, id, device kind and candidate hash in `withTransaction`. Clear the number check only on a matched delete in that write turn, as the returning knock does. A rollback leaves the ask available for another check. On a miss, reuse the [active-device token check][approval] to answer `approved` if approval won, otherwise `ended`. Return the result as `status`. The [change feed][feed] refreshes the [Dashboard pending list][live] on commit.
- [ ] Keep the device mount, origin and default full-disk gates. Withdrawal uses pending-cookie proof without a pairing hold, knock quota or operator sign-in. Record it in `apps/server/src/till-api.profile-actions.test.ts` and in `BLIND` and `BODIES` in `till-api.session-person.test.ts`. Scope out device-record writes, new records, migrations, manager permission changes and the remaining Dashboard and print-agent designs. [Boot gates][boot] · [Disk gate][disk]
- [ ] First extend `apps/till/src/api/client.test.ts` and `apps/till/src/screens/till-enrol-screen{,.unsaved,.a11y}.test.ts`. Cover d3 success, edit and ask again, approval during withdrawal, transport failure and retry, and late answers after teardown or a new ask. Cover d5's local reset and same-name retry, keeping the d2 reset and d4 assertions.
- [ ] Add `askRef` and `withdrawJoin` to `apps/till/src/api/device-session-api.ts`. On d3, prevent duplicate presses, pause polling during the bounded request and use the screen's request generation to ignore late replies. `approved` enters d4. `ended` and d5 Start over return to the focused, editable name with the submitted name kept. A failed send keeps d3 and Start over, resumes polling and shows the [existing generic refusal][copy].
- [ ] Re-run the named tests and `apps/server/src/guide-content.test.ts`. Add the **Start over** instruction for editing the name to the Demo pairing steps in [English][guide] and [Spanish][guide-es]. Update [the A1851 backlog entry](../../backlog.md#the-till-devices-and-table-service) after verification. Compare both frames at 390 and 1440 px in English and Spanish, light and dark. Record differences and check the Dashboard row disappears without a reload.

Estimate 90–125 product lines and 120–175 test lines. Next, the driver checks the draft and submits it to the Claude seat before building. Draft by Codex GPT-6.2 Sol high.

[spec]: ../specs/2026-12-04-a1851-devices-and-pairing-design.md#part-2--the-devices-screens-frames-d1-d3-d4-d5
[e2e]: ../../../apps/server/src/join-e2e.test.ts#L1249
[cookie]: ../../../apps/server/src/device-session.ts#L58
[requests]: ../../../apps/server/src/join-requests.ts#L139
[status]: ../../../apps/server/src/join-requests.ts#L406
[approval]: ../../../apps/server/src/join-requests.ts#L451
[knock]: ../../../apps/server/src/device-api.ts#L230
[boot]: ../../../apps/server/src/boot.ts#L1236
[disk]: ../../../apps/server/src/device-api.ts#L933
[feed]: ../../../packages/db/src/tenancy.ts#L6
[live]: ../../../apps/dashboard/src/api/live-queries.ts#L164
[copy]: ../../../apps/till/src/i18n/codes.ts#L1192
[guide]: ../../../apps/server/src/guide/en/table-service.md#L1747
[guide-es]: ../../../apps/server/src/guide/es/table-service.md#L1862
