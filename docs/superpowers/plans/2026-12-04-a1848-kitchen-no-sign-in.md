# A1848 — Nobody signs in on a kitchen screen: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Undo A436: a kitchen screen (form factor `kds`) never offers Log in, never signs anyone out
on a timer, and every kitchen action, including Move to station, is recorded against the device.

**Architecture:** Restore the server's refusal of a PIN sign-in on a kitchen device (before the PIN
check and again inside the sign-in transaction), stop the kitchen station-move route reading any
session, refuse job roles and an auto-logout wait on a kitchen profile when a request names them,
and remove the till's compact sign-in panel, its kitchen session state and the kitchen idle timer.
The dashboard's profile editor stops drawing **Who can sign in** and **Auto-logout** on a kitchen
profile. No schema change.

**Tech Stack:** TypeScript, Hono (server), Lit (till and dashboard), Vitest (Node and browser mode),
drizzle on `node:sqlite`.

**Spec:** `docs/superpowers/specs/2026-12-04-a1849-device-profiles-redesign-design.md`, section
"A1848 — kitchen screens: nobody signs in" (and §5 for what lane D's kitchen profile builds on
this). The rest of A1849 is lane D's and is out of scope here.

## What a person can do when this lands

- A cook walks up to a kitchen station screen and works it straight away: there is no **Log in**
  button above the queue and nothing to sign out of. Anyone in front of it can use what it shows.
- When a dish is moved to another station, the receiving station's card says which screen moved it
  ("Moved from Bar · Grill screen · 12:40"), never a cook's name.
- A kitchen screen never signs anyone out after a quiet spell, and keeps the screen awake.
- On the dashboard, a kitchen profile has no **Who can sign in** tab and no **Auto-logout** field.
  Till profiles keep both, unchanged.
- The guide no longer tells staff to sign in on a kitchen screen or managers to set a kitchen
  idle wait.

## Decisions this plan made, with receipts

1. **Refuse a named value, clear the stored one, for job roles and the auto-logout wait on a kitchen
   profile.** How today's code treats other fields a kitchen profile does not use:
   - Department, zones and starting zone: a request naming one is refused
     `device_profile.access_invalid` `{ field, reason: "shared_display" }`
     (`packages/venue-service/src/profile-access.ts:353-357`); a request leaving them out clears
     them (`profile-access.ts:186-217`, base `NO_SCOPE` at :204-205). Pinned by
     `apps/server/src/management-api.device-profiles.test.ts:2491-2558` ("refuses a kitchen display
     … a department, and stores none" and "drops a profile's department when a PUT makes it a
     kitchen display").
   - Payment and drawer actions: refused `device_profile.invalid` `{ reason: "shared_display_action" }`
     (`packages/layouts/src/device-profile.ts:54-56`).
   - Printer lists: cleared on save (`packages/layouts/src/device-profile-store.ts:254-255`) and read
     as empty (`device-profile-store.ts:90`).
   - The wait itself, before #4106: forced to null (`git show 07dfe81805 -- packages/layouts/src/device-profile.ts`).

   The newest and closest precedent (the service scope, a per-profile setting about people and
   places that a kitchen profile has no use for) refuses what is named and clears what is left out,
   and the house's rule for capability flags is "refuse rather than drop"
   (`device-profile.ts:43-44`). This plan follows that: a non-null `inactivityTimeoutSeconds` or a
   non-empty `admittedStaffRoleIds` on a `kds` profile is refused; null, `[]` or leaving them out
   stores none.

   **Reads follow the printer-list precedent too:** a kitchen profile's wait is read as null
   (`toSettings`, `packages/layouts/src/device-profile-store.ts:71-80`, beside the printer mask at
   :90) and its job roles as none (`withProfileAccess`,
   `apps/server/src/management-device-profiles-routes.ts:153-171`; and `profilesLeftEmptyBy`,
   `packages/staffing/src/staff-roles.ts:161-178`, never names a kitchen profile). So a value that
   reached the table without passing the write checks — a development database written before this
   change, a direct seed, or a configuration import (`packages/identity/src/configuration-transfer.ts:30`
   copies `device_profile_admission_roles` rows as they are, and `device_profiles` rows travel with
   their stored wait) — never reaches `GET /api/till`, the dashboard or the job-role delete warning.
   This is the same read-side rule the store already applies to a kitchen profile's printers, not
   data-migration code.

   **Where the job-role rule lives:** in `setProfileAdmission`
   (`packages/identity/src/profile-admission.ts:103-130`), which reads the profile's stored form
   factor inside the same transaction, after the route's create or update has written it — the
   shape the service-scope rule already has (`setProfileServiceScope` reads `liveFormFactor` at
   `profile-access.ts:199-200` and refuses or clears from it). That covers every caller of
   `setProfileAdmission` (the device-profile routes and `apps/server/src/upgrade-sale.ts:90`), not
   only the routes. The route keeps one kitchen-specific line: the copy route does not copy a
   source's roles onto a new kitchen profile (`management-device-profiles-routes.ts:302-305`).
2. **No database constraint is re-added, so no starting-migration rebuild and no venue reset.**
   #4106 removed `device_profiles_kds_timeout_ck`. Every write path now refuses the value
   (Tasks 3a and 3b), reads treat a stored value on a kitchen profile as absent (decision 1), the till never runs an idle timer on a kitchen screen whatever its setup says (Task 5),
   and no backwards-compatibility code is written for rows left in development databases
   (CLAUDE.md §3). The PR's first line therefore says no reset is needed. (Question for the
   watcher below if they would rather have the constraint back.)
3. **The sign-in refusal is `device.forbidden_action` `{ action: "sign_in" }`, given before the PIN
   is checked and again inside the sign-in transaction**, exactly as before #4101
   (`git show dde38c680d -- apps/server/src/till-api.ts`, the removed `refuseKitchenSignIn`). It is
   decided by the device alone, before any person is looked up, so it reads the same for every
   person id and says nothing about whether an account exists (CLAUDE.md §3, login refusals).
4. **A kitchen screen's roster is empty.** `GET /api/staff` from a `kds` device answers `[]`
   whatever admission rows exist, so the device never lists names for a sign-in it refuses.
5. **The kitchen station-move route no longer reads a session at all on a `kds` device**
   (`apps/server/src/device-kitchen-screen.ts:45-47` today reads one and records its person), so
   the move is recorded against the device even if a session cookie and a person header arrive.
   The "named session supplied no actor" marker (`personNotSignedIn`,
   `apps/server/src/device-api.ts:663-665`; till side `apps/till/src/api/client.ts:707-714`,
   `apps/till/src/api/kitchen-api.ts:201`) is removed on both sides.
6. **Kept on purpose (defence in depth, not A436 features):**
   - `GET /api/device/me` (`apps/server/src/device-api.ts:295`) still reads a session on a kitchen
     screen, but only to filter the device's approved profile list, which feeds the profile
     switcher; switching needs a till session (`device-api.ts:426-428`), which a kitchen screen never
     has (`till-session.ts:172`). A leftover session there can only shorten that list. Harmless.
   - `readSessionRow` refusing any session on a kitchen device (`apps/server/src/till-session.ts:172`),
     so a leftover session there authorizes no till action. Only its comment at :171 goes (it
     describes kitchen attribution reading sessions, which stops being true).
   - `endSessionsNotAdmitted` ending every session when a device enters or leaves a kitchen profile
     (`apps/server/src/device.ts:240-252`); only its doc comment is reworded.
   - The full lock screen's "Could not load the kitchen screen." with Retry when a kitchen device's
     board read fails (`apps/till/src/screens/till-lock-screen.ts:587-593`, `kitchenUnavailable`):
     it is what stops a kitchen screen falling back to the full roster and PIN pad.
7. **Demo data follows the rule:** the demo seed stops giving the kitchen profile the Kitchen job
   (`apps/server/scripts/demo-seed/seed-staff.ts:60-67`; it skips the insert for a `kds` profile
   rather than inserting an empty list). **Consequence, accepted by the controller (2026-12-04):**
   the demo cooks Diego Molina and Sofía Navarro, who hold only the Kitchen job
   (`packages/country-es/src/demo/staff.ts:24-36` and the other Casa Delgado data sets), can then
   sign in on no device. That matches how the demo worked before A436 in practice; the kitchen
   profile's Kitchen-job row came from #3021 (A1002 PR7, `f46da9fc0e`). The Kitchen job is **not**
   added to the Counter profile instead, because that would let cooks do on a till whatever their
   permissions allow. The PR states this.

## Security-relevant invariants this plan keeps (full review ceremony: sign-in and permissions)

| Invariant | Where | Test that must still pass unchanged |
| --- | --- | --- |
| A session found on a kitchen device authorizes no till action (`session.required`) | `apps/server/src/till-session.ts:172` | `till-api.profile-actions.test.ts:1478`, `till-api.fiscal-sale-paths.test.ts:968` (setup changes, assertion kept), `tender-refund-api.test.ts:663`, `device-api.test.ts:4194` |
| A kitchen profile allows only prepare, take and hand over | `packages/layouts/src/device-profile.ts:37-40` | `till-api.profile-actions.test.ts` "a shared kitchen display" block |
| A device entering or leaving a kitchen profile keeps no session | `apps/server/src/device.ts:240-252` | `join-e2e.test.ts:941` (its session is written directly, so it keeps passing) |
| The sign-in re-checks the device inside its transaction (`assertDeviceStillProven`) | `apps/server/src/till-session-routes.ts:80` | `join-e2e.test.ts` Delete-overtakes cases |
| A login refusal never reveals whether an account exists | `till-session-routes.ts:49-125` | `till-api.sign-in.test.ts` refusal cases; the new kitchen case asserts the same answer for a known and an unknown person id |
| A till profile's sign-in, admission list and roster are unchanged | `till-session-routes.ts`, `packages/identity/src/profile-admission.ts` | `till-api.fiscal-sale-paths.test.ts:3155`, `join-e2e.test.ts` "a sign-in overtaken by a move onto another till profile still signs in", `till-api.sign-in.test.ts:1052-1095` |
| A till request naming a person is checked against the session | `till-session.ts` `personRefusal` | `till-api.session-person.test.ts` (only BLIND reasons' wording changes) |

## Global Constraints

- No backwards-compatibility or data-migration code; development databases may hold leftover kitchen
  admission rows or a kitchen wait, and nothing reads them as meaningful (CLAUDE.md §3).
- No schema change; `packages/db/drizzle/**` is untouched. The PR's first line: "No venue reset
  needed: no schema change."
- Every commit `git commit -s`.
- Server tests send the till's person header through `apps/server/src/testing/tab-person-setup.ts`
  where a person is named (`.claude/rules/testing.md`).
- Rejected writes assert the domain error code and params, not `toBeInstanceOf(Error)`.
- Guide changes in English and Spanish together; section ids `{#…}` shared (`.claude/rules/ui.md`).
- English-only code and tests; Spanish only in the Spanish guide and `strings.ts` `es` entries.
- `apps/till/src/till-app.ts` has a 19,986-line cap (`scripts/product-file-size-limits.json:34`);
  this plan only shrinks it.
- Browser-mode till and dashboard suites: check `memory_pressure | grep free` first; run one at a
  time beside another session.
- A Vitest run is evidence only when it prints a `Tests` count.

## Review Focus

1. **A till signing in while a manager moves it onto a kitchen profile.** Expected: refused
   `device.forbidden_action` `sign_in`, no session row, no cookie. Owned by Task 1 (restored join-e2e
   case).
2. **A kitchen screen carrying an old session cookie and a person header moves a dish.** Expected:
   200, recorded against the device only, no refusal, no marker in the answer. Owned by Task 2.
3. **Duplicating a kitchen profile from a development database that still holds roles or a wait.**
   Expected: the copy succeeds; the dashboard sends no roles and a null wait. Owned by Task 6.
4. **Changing an existing till profile to a kitchen profile in the editor after typing a wait and
   ticking jobs.** Expected: saves with a null wait and no roles; the server clears the stored
   rows. Owned by Tasks 3a and 3b (server PUT) and 6 (dashboard).
5. **A kitchen screen whose board read fails while staff exist.** Expected: the full lock screen shows
   "Could not load the kitchen screen." and Retry, no roster, no PIN pad; the server roster is empty
   anyway. Owned by Task 1 (roster) and the existing till test kept in Task 4
   (`till-app-boot-and-counter.test.ts:458`).

---

## File map

| File | Change | Task |
| --- | --- | --- |
| `apps/server/src/till-session-routes.ts` | refuse sign-in on a kitchen device; empty roster | 1 |
| `apps/server/src/device-kitchen-screen.ts` | kitchen device never reads a session | 2 |
| `apps/server/src/device-api.ts` | drop `personNotSignedIn` and `PERSON_HEADER` import | 2 |
| `apps/server/src/till-session.ts`, `apps/server/src/device.ts` | comments only | 2 |
| `packages/layouts/src/device-profile.ts`, `errors.ts`, `device-profile-store.ts` | refuse a kitchen wait and read a stored one as none (3a); seed no roles on a kitchen profile (3b) | 3a, 3b |
| `packages/identity/src/profile-admission.ts`, `errors.ts` | refuse/clear a kitchen profile's roles; `admission_invalid` gains `shared_display` | 3b |
| `packages/staffing/src/staff-roles.ts` | `profilesLeftEmptyBy` skips kitchen profiles | 3b |
| `apps/server/src/management-device-profiles-routes.ts` | read a kitchen profile's roles as none; copy none onto one | 3b |
| `apps/server/scripts/demo-seed/seed-staff.ts` | kitchen profile admits nobody | 3b |
| `apps/till/src/screens/till-lock-screen.ts` | remove compact mode | 4 |
| `apps/till/src/till-app.ts`, `till-app-layout-styles.ts` | remove kitchen sign-in state and panel | 4, 5 |
| `apps/till/src/api/client.ts`, `api/kitchen-api.ts` | drop the marker | 4 |
| `apps/till/src/session-activity.ts` | never arm an idle timer on a kitchen screen | 5 |
| `apps/dashboard/src/screens/device-profiles-screen.ts`, `i18n/strings.ts` | no Who/Auto-logout on kitchen | 6 |
| guides, `guide-content.test.ts`, `docs/developers/conventions-ui.md`, `docs/backlog.md`, `docs/backlog/till.md` | docs | 7 |

---

### Task 1: The server refuses sign-in on a kitchen screen and lists nobody for it

**Estimate:** product +12 / −3; tests +70 / −45.

**Files:**
- Modify: `apps/server/src/till-session-routes.ts:49-125` (sign-in), `:169-181` (roster)
- Test: `apps/server/src/join-e2e.test.ts:861-937`, `apps/server/src/till-api.fiscal-sale-paths.test.ts:968-1005` and `:3154`, `apps/server/src/till-api.sign-in.test.ts` (near `:1052`)

**Interfaces:**
- Produces: `function refuseSharedDisplaySignIn(formFactor: FormFactor): void` (module-private in
  `till-session-routes.ts`), throwing `new AppError("device.forbidden_action", { action: "sign_in" })`
  when `isSharedDisplay(formFactor)`.

- [ ] **Step 1: Write the failing tests**

  1. `join-e2e.test.ts:861` — replace the `it.each([["till","kds"],["kds","till"]])` case with the
     pre-#4101 single case "a sign-in overtaken by a move onto a kitchen-screen profile is refused,
     and opens no session" (source: `git show dde38c680d^:apps/server/src/join-e2e.test.ts`, the test
     of that name). Device starts on `seedProfile("pos")`, the `between.pinCheckAndSignIn` hook moves
     it onto the kitchen profile; expect 403, `{ code: "device.forbidden_action", params: { action: "sign_in" } }`,
     no `set-cookie`, `openSessionsOn(deviceId) === 0`.
  2. `join-e2e.test.ts:900` — replace "admits a cook to the kitchen display and refuses a cook
     excluded by its profile" with "a kitchen screen's sign-in is refused before its PIN is checked"
     (pre-#4101 shape): paired kitchen device, a staff person with PIN 4321, `between.pinCheckAndSignIn`
     sets `pinChecked = true`; expect 403 `device.forbidden_action` `{ action: "sign_in" }`, no
     `set-cookie`, `pinChecked === false`, `openSessionsOn(joined.joinId) === 0`. Then, as a second
     sign-in on the same device with a random uuid as `personId`: the same status, code and params
     (same answer for a person who does not exist).
  3. `till-api.fiscal-sale-paths.test.ts`, describe "POST /api/session by device kind" (`:3154`) —
     restore "refuses a kitchen display as device.forbidden_action naming sign_in" from
     `git show dde38c680d^:apps/server/src/till-api.fiscal-sale-paths.test.ts`, asserting status 403,
     the exact error body, and `res.headers.get("set-cookie")` null.
  4. `till-api.fiscal-sale-paths.test.ts:968` "refuses a cash sale even with a kitchen display
     session" — its setup calls `loginSession` (the route), which now refuses. Open the session
     directly as before #4101 (`loginWithPin(tx, { deviceId, personId: operatorId, pin: "5555" })`,
     cookie `${SESSION_COOKIE}=${token}; ${deviceCookie}`; restore the `loginWithPin` and
     `SESSION_COOKIE` imports #4101 removed). Keep the assertions (401
     `session.required`, no fiscal record). Rename it "refuses a cash sale on a kitchen display even
     with a session written there".
  5. `till-api.sign-in.test.ts`, after "GET /api/staff lists only the people the device's profile
     admits" (`:1052`): "GET /api/staff from a kitchen screen lists nobody, whatever its profile
     admits" — seed a `kds` profile with an admitted job held by an active person (the
     `seedDeviceProfiles` fixture role does this by default), enrol a device on it, GET `/api/staff`
     with its cookie: `toEqual([])`; the same request with `?everyone=true` still lists that person.

- [ ] **Step 2: Run them and watch them fail**

  Run: `pnpm --filter @waitron/server exec vitest run src/join-e2e.test.ts src/till-api.fiscal-sale-paths.test.ts src/till-api.sign-in.test.ts`
  Expected: the new kitchen sign-in cases FAIL with status 200 (or 401 `pin.invalid`) where 403 is
  expected; the roster case FAILS listing the person; the cash-sale case PASSES (its direct session).

- [ ] **Step 3: Implement**

  In `POST /api/session`: call `refuseSharedDisplaySignIn(device.formFactor)` right after
  `requireDeviceProof` (`:60-61`) and before `pinThrottle.check` (`:62`), so no PIN work and no
  throttle count happen. Inside the transaction replace the two-way comparison at `:81-82` with
  `refuseSharedDisplaySignIn(current.formFactor)`. In `GET /api/staff` answer `[]` when
  `device !== null && isSharedDisplay(device.formFactor)`, without a database read. Reword the route
  comment at `:166-168` to say a kitchen screen gets an empty list.

- [ ] **Step 4: Run the tests, then the neighbours that must still hold**

  Run: `pnpm --filter @waitron/server exec vitest run src/join-e2e.test.ts src/till-api.fiscal-sale-paths.test.ts src/till-api.sign-in.test.ts src/till-api.session-person.test.ts src/till-api.profile-actions.test.ts src/device-api.test.ts src/tender-refund-api.test.ts`
  Expected: all PASS, with a `Tests` count.

- [ ] **Step 5: Commit** — `git commit -s -m "Refuse sign-in on kitchen screens and list nobody for them (A1848)"`

---

### Task 2: A dish moved from a kitchen screen is recorded against the device

**Estimate:** product +5 / −14; tests +45 / −55.

**Files:**
- Modify: `apps/server/src/device-kitchen-screen.ts:17-51`, `apps/server/src/device-api.ts:7`, `:510`, `:526` and `:649-666`,
  `apps/server/src/till-session.ts:171`, `apps/server/src/device.ts:236-239`
- Test: `apps/server/src/device-api.station-move.test.ts:237-291`, `apps/server/src/till-api.session-person.test.ts:79-100`

**Interfaces:**
- Consumes: Task 1's sign-in refusal on a kitchen device (the new test asserts it).
- Produces: `kitchenScreenOf(tx, c, device, kind): Promise<ResolvedKitchenScreen>` — the screen
  alone. For a `kds` device it reads no session; for any other device it still refuses a request
  with nobody signed in (`session.required`) or naming the wrong person, as today
  (`device-kitchen-screen.ts:48-49`), and discards the person. Its only reader of the person was the
  move route (`device-api.ts:649`), which serves kitchen devices only (`requireKitchenDisplay`,
  `apps/server/src/device-levers.ts:29-37`), so the person it read there was always a kitchen
  screen's. `stationScreenOf` keeps its signature and returns `kitchenScreenOf(…, "station")`.
  `POST /api/device/working-orders/:id/lines/move-station` answers the plain `StationMoveResult`
  (`revision`, `stationId`, `moved`) and nothing else.

- [ ] **Step 1: Write the failing test**

  Replace the `it.each(["signed-out","signed-in","ended"])` case at `device-api.station-move.test.ts:237`
  with `it.each(["no session", "a leftover session"] as const)("records a kitchen screen's move against the device alone (%s)")`.
  For "a leftover session", write a session for `venue.operatorId` on the source display directly
  (`loginWithPin` inside `inTx`, as `device-api.test.ts:3592-3594` does), add its cookie, and send
  `PERSON_HEADER: venue.operatorId`. Assert:
  - `answer.status` 200 and `answer.json` `toEqual({ revision: expect.any(Number), stationId: grill, moved: [{ workingOrderLineId: item.workingOrderLineId, fromStationId: bar }] })`
    (exact keys, so a returning marker fails);
  - the `ticket_item_moves` row `toMatchObject({ movedByDeviceId: source.id, movedByPersonId: null })`;
  - the receiving screen's `lastMove` `toEqual({ fromStationName: "Bar", personName: null, deviceName: label, movedAt: record.movedAt })`.

  Also first try a sign-in through `POST /api/session` on the source display and assert it is 403
  (proves the case cannot be reached by the route; Task 1 makes it so).

- [ ] **Step 2: Run it and watch it fail**

  Run: `pnpm --filter @waitron/server exec vitest run src/device-api.station-move.test.ts`
  Expected: the leftover-session case FAILS on `movedByPersonId` (the operator's id) and on the exact
  answer shape.

- [ ] **Step 3: Implement**

  Change `kitchenScreenOf` as above: a `kds` device returns the screen before `signedInPersonOn`
  is called. Its callers at `device-api.ts:510` and `:526` take the screen directly; the move route
  (`:649`) passes `{ deviceId: device.deviceId, personId: null, kind: "kitchen" }` to
  `moveDishesToStation`, and returns `moved` directly and drop the `PERSON_HEADER` import
  from `device-api.ts:7` if nothing else uses it (today only `:663` does). Delete the comment at
  `till-session.ts:171` (keep the check at :172). Reword `endSessionsNotAdmitted`'s doc comment
  (`device.ts:236-239`) to drop "Kitchen and till sessions have different authority"; say every
  session ends when the device enters or leaves a shared display profile. In
  `till-api.session-person.test.ts`'s `BLIND` list restore the reason "kitchen displays only, where
  nobody can sign in" for the four device routes (`git show dde38c680d -- apps/server/src/till-api.session-person.test.ts`).

- [ ] **Step 4: Run**

  Run: `pnpm --filter @waitron/server exec vitest run src/device-api.station-move.test.ts src/till-api.session-person.test.ts src/device-api.test.ts src/device-api.pass.test.ts src/join-e2e.test.ts`
  Expected: PASS with a `Tests` count.

- [ ] **Step 5: Commit** — `git commit -s -m "Record a kitchen screen's dish move against the device alone (A1848)"`

---

### Task 3a: A kitchen profile has no auto-logout wait

**Estimate:** product +10 / −3; tests +45 / −25.

**Files:**
- Modify: `packages/layouts/src/device-profile.ts:76-87`, `packages/layouts/src/errors.ts:7-14`,
  `packages/layouts/src/device-profile-store.ts:71-80` (`toSettings`), `:170-174`, `:230-232`
- Test: `packages/layouts/src/device-profile.test.ts:157-193`, `packages/layouts/src/device-profile-store.db.test.ts:296-322`,
  `apps/server/src/management-api.device-profiles.test.ts:452-466`, `apps/server/src/till-api.bootstrap.test.ts:500-538`

**Interfaces:**
- Produces:
  - `validateInactivityTimeout(value: number | null, formFactor: FormFactor): number | null` —
    throws `device_profile.invalid` `{ reason: "shared_display_timeout" }` for a non-null value on
    `kds`; otherwise as today.
  - `"device_profile.invalid"` reason union gains `"shared_display_timeout"`.
  - `getDeviceProfile`, `getDeviceProfileWithPrinters` and `listDeviceProfiles` read a `kds`
    profile's `inactivityTimeoutSeconds` as `null` whatever is stored (in `toSettings`, beside the
    printer mask in `toRow`).

- [ ] **Step 1: Write the failing tests**

  1. `device-profile.test.ts` `describe("validateInactivityTimeout")`: pass `"pos"` in the existing
     cases; replace "allows a 30-minute timeout or Never" with "refuses a wait on a kitchen profile and
     accepts Never there": `validateInactivityTimeout(1_800, "kds")` throws `AppError` with code
     `device_profile.invalid` and params `{ reason: "shared_display_timeout" }`;
     `validateInactivityTimeout(null, "kds")` is `null`; `validateInactivityTimeout(1_800, "pos")` is
     `1_800`.
  2. `device-profile-store.db.test.ts:296` — the "Handheld" profile there is `formFactor: "kds"`
     with 300 seconds; make it `"pos"`. Replace the kitchen half: `createDeviceProfile` with
     `formFactor: "kds"`, `inactivityTimeoutSeconds: 1_800` rejects with code
     `device_profile.invalid` and params `{ reason: "shared_display_timeout" }`, and no row named
     "Kitchen" exists afterwards. Add "reads a kitchen profile's stored wait as never": seed a `kds`
     row with `inactivityTimeoutSeconds: 1_800` directly (`seedDeviceProfiles`, which bypasses the
     store's checks — `packages/db/src/schema/device-profiles.scope.test.ts:58` shows the column
     takes it); `getDeviceProfile`, `getDeviceProfileWithPrinters` and `listDeviceProfiles` all read
     `null` for it, and a `pos` row seeded with 300 beside it reads 300.
  3. `management-api.device-profiles.test.ts:452` — replace "creates a kitchen profile with an idle
     sign-out" with "refuses an auto-logout wait on a kitchen profile, on create and on update, and
     stores none": POST `kds` with 1_800 → 400 `device_profile.invalid` `{ reason: "shared_display_timeout" }`;
     POST `kds` with `null` → 201 and `inactivityTimeoutSeconds: null`; PUT that profile with 300 →
     400, and a GET still reads `null`.
  4. `till-api.bootstrap.test.ts:500-538` — the `it.each` rows become `{ formFactor, stored, sent }`:
     the three `pos` rows `42 → 42`, `{ kds, null → null }`, and the `kds` row #4106 added becomes
     `{ kds, 1_800 → null }` (a kitchen device's `GET /api/till` carries no wait, whatever the row
     holds). Assert `toHaveProperty("inactivityTimeoutSeconds", sent)`. Rename it "GET /api/till
     returns the enrolled $formFactor form factor, its readable wait and no canvas data".

- [ ] **Step 2: Run them and watch them fail**

  Run: `pnpm --filter @waitron/layouts exec vitest run src/device-profile.test.ts src/device-profile-store.db.test.ts`
  then `pnpm --filter @waitron/server exec vitest run src/management-api.device-profiles.test.ts src/till-api.bootstrap.test.ts`
  Expected: FAIL — the wait is stored and read back on a kitchen profile; the bootstrap `kds 1_800`
  row receives 1_800.

- [ ] **Step 3: Implement**

  Add the reason. Give `validateInactivityTimeout` the form factor and pass `input.formFactor` from
  both store call sites. In `toSettings` read `inactivityTimeoutSeconds` as `null` when
  `isSharedDisplay(row.formFactor)`.

- [ ] **Step 4: Run** — the two commands above, then
  `pnpm --filter @waitron/provisioning exec vitest run` (provisioning creates the starter profiles
  through `createDeviceProfile`), `pnpm exec vitest run scripts/errors-reachable.test.ts scripts/english-only.test.ts`
  (root) and `pnpm --filter @waitron/server --filter @waitron/layouts --filter @waitron/provisioning typecheck`.
  Expected: all PASS.

- [ ] **Step 5: Commit** — `git commit -s -m "Refuse an auto-logout wait on kitchen profiles (A1848)"`

---

### Task 3b: A kitchen profile has no job roles

**Estimate:** product +25 / −5; tests +95 / −35.

**Files:**
- Modify: `packages/identity/src/profile-admission.ts:103-130` (`setProfileAdmission`),
  `packages/identity/src/errors.ts:54-58`, `packages/layouts/src/device-profile-store.ts:191-198`,
  `packages/staffing/src/staff-roles.ts:161-178` (`profilesLeftEmptyBy`),
  `apps/server/src/management-device-profiles-routes.ts:153-171` (`withProfileAccess`), `:302-305`
  (copy), `:314-316` (comment), `apps/server/scripts/demo-seed/seed-staff.ts:60-67`
- Test: `packages/identity/src/profile-admission.test.ts`, `packages/layouts/src/device-profile-store.db.test.ts`,
  `packages/staffing/src/staff-roles*.test.ts` (the `profilesLeftEmptyBy` cases),
  `apps/server/src/management-api.device-profiles.test.ts:300` and beside `:2547-2558`,
  `packages/provisioning/src/venue-apply.test.ts:1326-1328`,
  `apps/server/src/configuration-transfer.test.ts:5814-5823`,
  `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts:682-689` and `:2768-2789`,
  `apps/server/scripts/demo-seed/seed-staff.test.ts:52`

**Why the rule sits in `setProfileAdmission`:** it reads the profile's form factor as stored in the
same transaction, after create or update has written it, as `setProfileServiceScope` does for the
department and zones (`packages/venue-service/src/profile-access.ts:199-217`). That covers every
caller (both routes and `apps/server/src/upgrade-sale.ts:90`), not only the request the route
parsed. Identity already owns `device_profile_admission_roles`, whose rows reference
`device_profiles`; venue-service reads `deviceProfiles.formFactor` the same way
(`profile-access.ts:324-331`).

**Interfaces:**
- Consumes: Task 3a (nothing by name; both edit `device-profile-store.ts`, different lines).
- Produces:
  - `"device_profile.admission_invalid"` becomes
    `{ field: "admittedStaffRoleIds"; reason: "not_found"; staffRoleId: string } | { field: "admittedStaffRoleIds"; reason: "shared_display" }`.
  - `setProfileAdmission(tx, profileId, input)` (same signature): reads the live profile's
    `formFactor`; for `"kds"` it throws `device_profile.admission_invalid`
    `{ field: "admittedStaffRoleIds", reason: "shared_display" }` when `input.admittedStaffRoleIds`
    is non-empty, and otherwise deletes every admission row for the profile, **including when the
    field is absent**; any other form factor behaves exactly as today.
  - `createDeviceProfile` inserts no admission rows for a `kds` profile.
  - The device-profile read routes answer `admittedStaffRoleIds: []` for a `kds` profile whatever
    rows exist; `profilesLeftEmptyBy` never lists a `kds` profile.

- [ ] **Step 1: Write the failing tests**

  1. `profile-admission.test.ts`, new "a kitchen profile admits no job": seed a `kds` profile with a
     job row directly; `setProfileAdmission(tx, id, { admittedStaffRoleIds: [job] })` rejects with
     the code and params above and leaves the row; `setProfileAdmission(tx, id, {})` and
     `(tx, id, { admittedStaffRoleIds: [] })` each leave no row; on a `pos` profile `{}` leaves its
     rows as they were and `[job]` stores one.
  2. `device-profile-store.db.test.ts`, new "a new kitchen profile admits no job": with a visible
     staff role present, `createDeviceProfile` for `kds` leaves no `device_profile_admission_roles`
     row for it, while a `pos` profile created beside it gets one per visible role.
  3. `management-api.device-profiles.test.ts`, new beside `:2547`: "refuses job roles on a kitchen
     profile and clears them when it becomes one": POST `kds` with `admittedStaffRoleIds: [waiter]` →
     400 `{ code: "device_profile.admission_invalid", params: { field: "admittedStaffRoleIds", reason: "shared_display" } }`
     and no profile of that name; POST `kds` with `[]` and with the field left out → 201 and
     `admittedStaffRoleIds: []` on read; a `pos` profile created with `[waiter]` then PUT as `kds`
     without the field → 200 and `[]`; the copy route from a `pos` source holding `[waiter]` to a
     `kds` body without the field → 201 and `[]`; a `kds` row given a job row directly reads `[]`
     from both GET routes.
  4. `management-api.device-profiles.test.ts:300` — the CRUD test's PUT to `kds` now reads
     `admittedStaffRoleIds: []` instead of `await visibleJobs()`.
  5. `profilesLeftEmptyBy`'s test file: a `kds` profile whose only row is the job being deleted is
     not listed; a `pos` profile in the same state is.
  6. Tests this task changes because the starter kitchen profile and the demo kitchen profile now
     admit nobody (each verified in a throwaway checkout with the store and seed changes applied:
     all four files failed first, then passed with the edits below; `Tests 190 passed (190)` for
     the three server files and `63 passed (63)` for `venue-apply.test.ts`; with the same two product edits and these test edits,
     `packages/layouts`, `packages/identity` and `packages/staffing` passed whole — 441, 875 and
     1,344 (+20 skipped) — and provisioning's three profile-touching files passed 124; provisioning's
     whole suite and the rest of `apps/server` were not run there):
     - `packages/provisioning/src/venue-apply.test.ts:1326-1328` "setup's admin holds the starter job
       role in en/es" — **before:** `canUseDeviceProfile(…)` is `true` for every profile (failed on
       "Kitchen" and "Cocina"). **After:** `.toBe(profile.formFactor !== "kds")`, with the comment
       "nobody signs in on a kitchen profile".
     - `apps/server/src/configuration-transfer.test.ts:5814-5823` "transfers job-role admission, …" —
       **before:** four admission rows including `{ profile: STARTER_PROFILE_NAMES.Kitchen.es, job: Team }`,
       and every profile usable by the admin. **After:** the Kitchen row is gone (three rows) and the
       loop expects `profile.formFactor !== "kds"`, same comment.
     - `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts:682-689` — **before:**
       `admitted.size` 6 and every person admitted somewhere. **After:** 4, and the people admitted
       nowhere are exactly `["Diego Molina", "Sofía Navarro"]` (sorted display names) — decision 7.
       This assertion fails first, before the one the review named.
     - `seed.madrid-baseline.test.ts:2768-2789` — **before:** a kitchen profile ticks `team` plus the
       Kitchen job when seeded, `team` alone otherwise; counts 8 seeded / 3 unseeded. **After:** a
       `kds` profile ticks nothing (`profile.form_factor === "kds" ? [] : [team, …]`); counts 6 / 2
       (three starter profiles: Counter and Waiter keep three rows each when seeded and one each
       otherwise; Kitchen none).
     - `apps/server/scripts/demo-seed/seed-staff.test.ts:52` — **before:** `admitted.size` 6.
       **After:** 4 (the provisioning admin and the three Waiter-job people; Diego and Sofía hold only
       Kitchen, `packages/country-es/src/demo/staff.ts:24-36`).

- [ ] **Step 2: Run them and watch them fail**

  Run: `pnpm --filter @waitron/identity exec vitest run src/profile-admission.test.ts`,
  `pnpm --filter @waitron/layouts exec vitest run src/device-profile-store.db.test.ts`,
  `pnpm --filter @waitron/staffing exec vitest run src/staff-roles` and
  `pnpm --filter @waitron/server exec vitest run src/management-api.device-profiles.test.ts`.
  Expected: the new cases FAIL (roles stored and read on a kitchen profile; the kitchen profile
  seeded with every job; the kitchen profile listed as left empty). The six changed tests in item 6
  FAIL on their new expectations until Step 3.

- [ ] **Step 3: Implement**

  Add the union variant. In `setProfileAdmission` read the live profile's form factor first (a
  `select formFactor from device_profiles where id = ? and retired_at is null`, as
  `liveFormFactor` does), then apply the rule above before the existing early return. In
  `createDeviceProfile` skip the all-roles insert when `input.formFactor === "kds"`. In the copy
  route copy the source's roles only when the new profile is not `kds`. In `withProfileAccess`
  report `admittedStaffRoleIds: []` for a `kds` row. In `profilesLeftEmptyBy` add
  `ne(deviceProfiles.formFactor, "kds")` to the `where`. Update the PUT comment at `:314-316`:
  job-role ticks stay as they were when omitted, except on a kitchen profile, which keeps none. In
  the demo seed `continue` past a `kds` profile before the insert (an empty list would reach
  `.values([])`).

- [ ] **Step 4: Run the tests, the suites that read admission, and the guards**

  Run: the four commands from Step 2, then
  `pnpm --filter @waitron/provisioning exec vitest run`,
  `pnpm --filter @waitron/identity exec vitest run`,
  `pnpm --filter @waitron/server exec vitest run src/configuration-transfer.test.ts src/join-e2e.test.ts src/till-api.sign-in.test.ts scripts/demo-seed/seed-staff.test.ts scripts/demo-seed/seed.madrid-baseline.test.ts`,
  root `pnpm exec vitest run scripts/errors-reachable.test.ts scripts/english-only.test.ts`, and
  `pnpm --filter @waitron/server --filter @waitron/layouts --filter @waitron/identity --filter @waitron/staffing --filter @waitron/provisioning typecheck`.
  Expected: all PASS with `Tests` counts.

- [ ] **Step 5: Commit** — `git commit -s -m "Admit no job roles on kitchen profiles (A1848)"`

---

### Task 4: The till drops the kitchen sign-in panel and its session

**Estimate:** product +4 / −160; tests +45 / −230.

**Files:**
- Modify: `apps/till/src/screens/till-lock-screen.ts` (`:78-81`, `:123-150`, `:332-338`, `:406`,
  `:420-423`, `:439`, `:529-532`, `:570`, `:648-690`, `:743`, `:803`, `:840-851`, `:863-872`),
  `apps/till/src/till-app.ts` (`:1095`, `:1251-1254`, `:1259-1260`, `:1497`, `:3463-3469`,
  `:3542-3543`, `:3636-3660`, `:3672-3676`, `:18746-18760`),
  `apps/till/src/till-app-layout-styles.ts:53`, `apps/till/src/api/client.ts:701-716`,
  `apps/till/src/api/kitchen-api.ts:201`
- Test: `apps/till/src/till-app-boot-and-counter.test.ts:263-264`, `:7068-7085`, `:7088-7171`,
  `:7173-7190`, `:7192-7246`; `apps/till/src/till-app.test.ts:637-638`; `apps/till/src/api/client.test.ts:1909-1935`

**Interfaces:**
- Consumes: nothing from server tasks (the till ignores answer fields it does not know).
- Produces: `TillLockScreen` without `compact`, `compactOperator`, `compactOpen` or the
  `kitchen-sign-out` event; `kitchenUnavailable` and `kitchen-retry` stay.
  `TillApi.deviceMoveDishStation(orderId, body, options): Promise<StationMoveAnswer>` is a plain
  request again; `StationMoveAnswer` loses `personNotSignedIn`.

- [ ] **Step 1: Write the failing tests**

  1. Replace "signs in and out on a kitchen display without replacing its station board"
     (`till-app-boot-and-counter.test.ts:7088`) with "a kitchen station screen offers no Log in
     even when staff are listed": mount `kds` with a station screen, `listStaff` resolving
     `[{ personId: "p1", displayName: "Ana" }]`. Assert `till-station-screen` present,
     `el.shadowRoot!.querySelectorAll("till-lock-screen")` has length 0, and
     `listStaff.mock.calls.filter(([options]) => options?.everyone !== true)` is `[]`. Then emit
     `kitchen-screen-changed` from the station screen with a reloaded identity still on the station
     screen, flush, and assert the same three things again.
  2. Delete `it.each(["profile","screen"])("clears the cook when the station reloads on a changed %s")`
     (`:7192-7246`); the case above covers a reload.
  3. "direct Kitchen mount requires act-as-kds" (`:7068`): replace its last two lines about
     `till-lock-screen[compact]` with `expect(el.shadowRoot!.querySelectorAll("till-lock-screen")).toHaveLength(0)`.
  4. Keep "keeps a kitchen pass as a device board when its profile admits staff" (`:7173`) and
     "a kitchen display whose board read fails offers a retry…" (`:458`) unchanged.
  5. `client.test.ts:1909` "reports the person named by a move that succeeded under the device
     alone": delete it. Extend "deviceMoveDishStation posts the move through the kitchen display's
     route" (`:1883`) to set `api.namePersonFrom(() => ({ personId: "cook-1" }), onRefused)` and,
     with an answer carrying an extra `personNotSignedIn: true`, assert `onRefused` is never called.
  6. Test helpers `lock` at `till-app-boot-and-counter.test.ts:263-264` and `till-app.test.ts:637-638`
     go back to `querySelector<TillLockScreen>("till-lock-screen")`.

- [ ] **Step 2: Run and watch them fail**

  Check headroom (`memory_pressure | grep free`). Run:
  `pnpm --filter @waitron/till exec vitest run src/till-app-boot-and-counter.test.ts src/api/client.test.ts`
  Expected: the new kitchen case FAILS (a compact `till-lock-screen` is present and `listStaff` was
  called); the client case FAILS (`onRefused` called).

- [ ] **Step 3: Implement**

  In `till-lock-screen.ts` remove the compact mode entirely: the `compact` property and every
  branch on it, `compactOperator`, `compactOpen`, `#showCompact`, `#renderCompact`, the `.compact*`
  styles, and the `changed.has("compact")` term in `willUpdate`. `:host` becomes
  `display: flex; flex-direction: column` (the old `:host(:not([compact]))` rule). In
  `till-app.ts` remove `kitchenOperator`, `#onKitchenLogin`, `#onKitchenLogout` and every caller,
  the kitchen branch of `#onPersonRefused`, and the compact `till-lock-screen` in `#kitchenBody`
  (which keeps the switched notice and `#kitchenBoard()`); `#onIdle` becomes `void this.#onLogout()`;
  `#configureSessionActivity`'s `loggedIn` becomes `this.operatorName !== ""`; restore the comment
  at `:1497` to "A kitchen display has no session to save a language to, so it keeps its pick
  itself." In `till-app-layout-styles.ts:53` use `till-lock-screen,`. In `client.ts` drop the person
  capture and the marker check; in `kitchen-api.ts` drop `personNotSignedIn`.

- [ ] **Step 4: Run**

  Run: `pnpm --filter @waitron/till exec vitest run src/till-app-boot-and-counter.test.ts src/api/client.test.ts src/till-app.test.ts src/till-app-person-refusal.test.ts src/screens`
  Run: `pnpm --filter @waitron/till typecheck` and `pnpm exec vitest run scripts/product-file-size.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -s -m "Remove the kitchen screen's sign-in panel from the till (A1848)"`

---

### Task 5: A kitchen screen never signs anyone out on a timer

**Estimate:** product +2 / −12; tests +20 / −110.

**Files:**
- Modify: `apps/till/src/session-activity.ts:115-117`, `apps/till/src/till-app.ts:7228-7237`
- Test: `apps/till/src/session-activity.test.ts:33-61`, `apps/till/src/till-app-setup-refresh.test.ts:1296-1378`

**Interfaces:**
- Consumes: Task 4's `#configureSessionActivity` shape (`loggedIn: this.operatorName !== ""`).

- [ ] **Step 1: Write the failing tests**

  1. `session-activity.test.ts:33` — the `it.each` keeps only `["pos", 300]`. Add "never arms an
     idle timer on a kitchen screen, even when told someone is signed in": configure
     `{ loggedIn: true, kind: "kds_station", timeoutSeconds: 300, onIdle }` with a `setTimer` spy;
     after `start()` and `noteInteraction()`, `setTimer` was never called and `onIdle` never ran;
     the wake lock was requested once.
  2. `till-app-setup-refresh.test.ts:1296-1378` — **delete** the `it.each([null, 1_800])` case "a
     kitchen display signs out with the board open" and add nothing in its place. Chosen over a
     replacement because, once Task 4 lands, nobody is ever signed in on a kitchen screen
     (`loggedIn` is `this.operatorName !== ""`, and a kitchen screen shows no PIN pad), so a
     till-level "no timer armed" test would pass with or without this task's change: it could not
     fail. The rule is pinned where it can fail: case 1 above passes `loggedIn: true` straight to
     `SessionActivity`.
     **Deliberate-break control:** after Step 3, delete `this.#config.kind !== "kds_station" &&`
     from `#shouldRunIdleTimer`, run case 1, and confirm it FAILS with `setTimer` called once;
     restore it. Record the failing line in the task report. Removing the `#followSetup` kitchen
     branch (Step 3) is dead-code removal with no observable effect once that check exists; no test
     pins it. `openKitchen`'s `inactivityTimeoutSeconds` parameter stays only if another case still
     passes one; otherwise remove it.

- [ ] **Step 2: Run and watch them fail**

  Run: `pnpm --filter @waitron/till exec vitest run src/session-activity.test.ts`
  Expected: the new kitchen case FAILS (`setTimer` called).

- [ ] **Step 3: Implement**

  `#shouldRunIdleTimer` returns `this.#config.loggedIn && this.#config.kind !== "kds_station" && this.#config.timeoutSeconds != null`
  (the pre-#4106 form). In `#followSetup` remove the `else if (till.formFactor === "kds")` branch,
  leaving `if (!this.deviceMode) this.#queueProfileSetup(till, asked);`.

- [ ] **Step 4: Run, then the control** — `pnpm --filter @waitron/till exec vitest run src/session-activity.test.ts src/till-app-setup-refresh.test.ts`,
  then the deliberate-break control from Step 1 item 2, then `pnpm --filter @waitron/till typecheck`.
  Expected: PASS; the control FAILS as described and passes again once restored.

- [ ] **Step 5: Commit** — `git commit -s -m "Never sign anyone out on a kitchen screen (A1848)"`

---

### Task 6: The dashboard drops Who can sign in and Auto-logout on kitchen profiles

**Estimate:** product +8 / −30; tests +65 / −90.

**Files:**
- Modify: `apps/dashboard/src/screens/device-profiles-screen.ts` (`:402-406`, `:433`, `:814`,
  `:864-865`, `:872`, `:890`, `:1097-1101`, `:1119-1120`, `:1174`, `:1299`, `:1538-1547`,
  `:1773-1780`, `:1897-1898`, `:1969`, `:1999`, `:2499-2513`, `:2517`),
  `apps/dashboard/src/i18n/strings.ts:3579` and `:8909`
- Test: `apps/dashboard/src/screens/device-profiles-screen.test.ts` (`:251`, `:261-270`, `:938-1018`,
  `:2077-2097`, `:2483-2492`, `:2549`, `:2878-2887`), `apps/dashboard/src/device-profile-setting-search.test.ts:50-54`

**Interfaces:**
- Consumes: Tasks 3a and 3b's server contract (a kitchen profile accepts only a null wait and no roles). The
  dashboard sends neither for a kitchen profile.

- [ ] **Step 1: Write the failing tests**

  1. Tabs (`:251`, `:261-270`): a `kds` profile's tabs are `["general", "kitchen", "capabilities"]`;
     drop `["profile-roles", "who"]` from its placements; add
     `expect(el.shadowRoot!.querySelector("[data-test=profile-inactivity]")).toBeNull()` for `kds`.
  2. Replace the `it.each` "saves kitchen idle sign-out…" (`:938`), "starts with Never when an
     ordering profile becomes a kitchen display" (`:974`) and "keeps the ordering timeout draft
     when switching to kitchen and back" (`:1000`) with:
     - "a kitchen profile has no Auto-logout and saves a null wait, whatever it stored": edit a `kds`
       profile stored with 1_800; no `[data-test=profile-inactivity]`; rename and save;
       `updateDeviceProfile` called with `("p1", <name>, [], "kds", null, NO_PRINTERS)`.
     - "a till profile changed to kitchen saves a null wait and no roles": edit `profiles[0]` with
       300 seconds and `admittedStaffRoleIds: ["job-waiter"]`; type 10 in Auto-logout, select `kds`,
       save; the fifth argument is `null` and the call has no extras argument naming
       `admittedStaffRoleIds`.
     - Its counterpart, "a till profile switched to kitchen and back before saving still sends its
       wait and ticked roles": the same start, type 10, tick Chef, select `kds`, select `pos`, save;
       the fifth argument is `600` and the extras `toEqual({ admittedStaffRoleIds: ["job-chef", "job-waiter"] })`.
       A mask applied by form factor at the wrong moment (on switch rather than at save) fails it.
  3. Delete "saves the roles allowed to sign in on a kitchen display" (`:2483`); at `:2549` expect
     `q(el, "profile-roles")` to be `null`.
  4. Duplicate of a kitchen profile (`:2077-2097` and `:2878-2887`) — counterpart kept unchanged:
     "copies where a profile serves, who signs in and its starting screen when it is duplicated"
     (`:2889`) still sends a till profile's roles on a copy. For the kitchen copies, the extras no longer name
     `admittedStaffRoleIds` (`toEqual({ kitchenScreens: … })` at `:2089`); for `:2878` use a kitchen
     fixture holding `admittedStaffRoleIds: ["job-chef"]` and `inactivityTimeoutSeconds: 1_800` and
     assert `copyDeviceProfile`'s fifth argument is `null` and its seventh is `undefined`.
  5. `device-profile-setting-search.test.ts:50` — `resolve("inactivityTimeout", "general")` lists
     only `p/+`; add `expect((await resolve("admittedStaffRoleIds", "who")).map((r) => r.id)).toEqual(["p/+"])`.

- [ ] **Step 2: Run and watch them fail**

  Run: `pnpm --filter @waitron/dashboard exec vitest run src/screens/device-profiles-screen.test.ts src/device-profile-setting-search.test.ts`
  Expected: FAIL on the tabs, the drawn Auto-logout field, the sent roles and the search results.

- [ ] **Step 3: Implement** (the pre-#4101 and pre-#4106 shapes: `git show dde38c680d 07dfe81805 -- apps/dashboard/src/screens/device-profiles-screen.ts`)

  `profileSettingFields`: `inactivityTimeout` and `admittedStaffRoleIds` take `orderingProfile`.
  `#draftValue`: `inactivityMinutes`, `invalidInactivityText` and `roles` are the draft's only when
  ordering (`null`, `null`, `[]` otherwise). `#shownFields`: `inactivity` and `roles` only when
  ordering. `#ownErrors`: the inactivity error only when ordering. `#editorTabs` and
  `#renderEditor`: `who` only for an ordering profile; the Auto-logout `wt-input` only when
  ordering, with no hint. `#onFormFactor`: just sets the form factor and clears the actions refusal
  (remove `#otherInactivityDraft` and its resets). `#extrasToSend`: roles only in the ordering
  branch. Save: `inactivityTimeoutSeconds` is `null` for a shared display. `#duplicate`: the roles
  extra and the stored wait only for an ordering profile (a kitchen copy sends `null`). Remove
  `device_profiles.kitchen_inactivity_hint` from both locales.

- [ ] **Step 4: Run** — the same command, then
  `pnpm --filter @waitron/dashboard exec vitest run src/screens/device-profiles-screen.unsaved.test.ts src/i18n`
  and `pnpm --filter @waitron/dashboard typecheck`. Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -s -m "Drop job roles and Auto-logout from kitchen profiles in the dashboard (A1848)"`

---

### Task 7: Guides, conventions and backlog

**Estimate:** product 0; tests −1; docs +20 / −75.

**Files:**
- Modify: `apps/server/src/guide/en/kitchen-service.md:170-179`, `apps/server/src/guide/es/kitchen-service.md:193-203`,
  `apps/server/src/guide/en/staff.md:212-232`, `apps/server/src/guide/es/staff.md:228-251`,
  `apps/server/src/guide-content.test.ts:76`, `docs/developers/conventions-ui.md:772-787`, `:815-820`,
  `:1294-1298`, `:2280-2281`, `docs/backlog.md:562-565`, `docs/backlog/till.md:1688-1704`

- [ ] **Step 1: Guide test first** — remove `"kitchen-sign-in"` from the expected id list in
  `guide-content.test.ts:76`. Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`;
  Expected: FAIL while the section still exists.

- [ ] **Step 2: Guides.** Delete the "Sign in on a kitchen display {#kitchen-sign-in}" section in
  both languages. In both `staff.md` files delete the two kitchen paragraphs ("A new kitchen profile
  offers **Log in**…" and "To sign cooks out automatically…" and their Spanish twins), and add one
  sentence at the end of the section's first paragraph: "Nobody signs in on a kitchen screen, so a
  kitchen profile has no **Who can sign in**." / "En una pantalla de cocina no inicia sesión nadie,
  así que un perfil de cocina no tiene **Quién puede iniciar sesión**." Leave the
  "After you change the idle timeout…" paragraph (it is about tills). Grep both guide folders for
  `kitchen-sign-in`, `Auto-logout`, `Cierre de sesión automático` and `cook` in a sign-in sense and
  fix any remaining reference.

- [ ] **Step 3: Run the guide guards.**
  Run: `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts src/guide-box-word.test.ts`
  and `pnpm exec vitest run scripts/guide-links.test.ts`. Expected: PASS.

- [ ] **Step 4: Conventions.** In `docs/developers/conventions-ui.md`:
  `:772-776` — a `kds` profile is a shared display nobody signs in on; restore the pre-#4101 text
  ("with nobody signed in … a till route that needs a session answers `session.required`. Payment
  and the drawer always need a named person"), keeping the current sentence that the session check
  refuses any session on a kitchen device. `:782-785` — the move records the device only.
  `:815-820` — a kitchen screen's roster is empty and its sign-in is refused before the PIN check;
  a kitchen profile holds no job roles. `:1294-1298` — the sign-in refuses a kitchen device before
  the PIN check and again in its transaction (`apps/server/src/till-session-routes.ts`), naming the
  two restored `join-e2e.test.ts` cases. `:2280-2281` — delete the two sentences about a kitchen
  profile's idle timeout. Check every claim against the code as it now stands (CLAUDE.md §1).

- [ ] **Step 5: Backlog.** Delete the A1848 entry from `docs/backlog.md` (a finished entry is
  deleted). In `docs/backlog/till.md`'s A436 section change the dated note to the past tense with
  the PR number once known: "2026-12-04: the owner reversed this … A1848 (#NNNN) removed cook
  sign-in, the kitchen auto-logout and the cook's name on moved dishes." Grep `docs/backlog*` and
  `PRODUCT.md` for "cook sign", "kitchen sign-in" and "A436" and fix any other entry this makes stale.

- [ ] **Step 6: Format and commit.** `pnpm exec prettier --file-info docs/developers/conventions-ui.md`
  (if `"ignored": false`, run `pnpm exec prettier --check` on it), then
  `git commit -s -m "Guide and conventions: nobody signs in on a kitchen screen (A1848)"`.

---

## After the tasks

- The PR body's first line: "No venue reset needed: no schema change." It names the security
  invariants table above and lists each changed test with before and after, as this plan does.
- `/finish-branch` with the full review wave (sign-in and permissions are risk triggers).

## Question for the watcher or owner (does not block building)

- Re-adding the database check that refuses a wait on a kitchen profile
  (`device_profiles_kds_timeout_ck`, removed by #4106) would make a stray value impossible even by a
  direct write, at the cost of rebuilding core's starting migration and a venue reset on every
  development box. This plan does not, because every write path refuses the value and the till
  ignores it on a kitchen screen. Say if you want the check back; it is one schema line plus
  `pnpm --filter @waitron/db db:generate` (which runs `migration-baseline rebuild --set core`), the
  schema guards in `.claude/rules/data.md`, and a PR whose first line says a venue reset is needed.
