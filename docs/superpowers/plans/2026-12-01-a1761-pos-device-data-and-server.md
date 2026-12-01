# One kind of staff device: data and server (A1761 slice 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge the till, phone and tablet device types into one stored kind, the POS device, with
the starter profiles, dashboard, joining and zone rules that go with it (design §5.2), and move the
till app's address from `/till/` to `/pos/` (owner, 2026-12-01, in the planning session).

**Architecture:** Five pull requests, each green on its own. **PR A** changes behaviour that does
not need the merge (where a device opens, the zone for a new counter order, "made here" stations).
**PR B** adds the stored value `pos` beside the old ones and moves every product path onto it.
**PR C** moves the tests off the old values. **PR D** removes the old values and words. **PR E**
moves the address and can land at any point. Until slice 3 removes the till app's ~150 "till or
handheld?" branches, the till turns a `pos` device into one of its two existing presentations by the
size of the device's screen (Task B4).

**Tech Stack:** TypeScript, Drizzle on SQLite (`node:sqlite`), Hono server, Lit (till and
dashboard), Vitest (Node and browser mode).

**Spec:** `docs/superpowers/specs/2026-12-01-a1761-pos-device-design.md`

**Gate:** The design says the data-and-server slice starts only after A1761-0 (the 20-connection
test on the box at 192.168.10.10) passes. PR B onwards follows that, because PR B gives every POS
device the live connection (design §3.1). PR A changes no stored type and nothing about live
connections, and PR E is an address change; the watcher decides whether either starts earlier.
A1761-0 passed on the box on 2026-12-01 (design §3.1).

**Correction to the design (§4, "Generated files"):** the files under
`packages/country-es/test-fixtures/demo/` that name `phone-portrait` are frozen captures, not
generated files: `docs/developers/testing-guide.md` (the Madrid seed baseline paragraph) says "do
not regenerate the capture". The plan changes the expected values in
`apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts` instead.

## Global Constraints

- Stored kinds after PR D: `pos` and `kds` (`kds` keeps its value). Derived kinds
  (`kindOfFormFactor`): `pos` → `"pos"`, `kds` → `"kds_station"`.
- Dashboard names (design §3.2): English "POS device", Spanish "Dispositivo TPV"; the kitchen
  display stays "Prep station display" / "Pantalla de estación".
- Starter profiles (design §3.3): "Counter" unchanged (department-limited, starting on Counter);
  "Handheld" becomes "Waiter" — es "Camarero", ca "Cambrer", gl "Camareiro", eu "Zerbitzaria" — with
  no department limit. Both keep today's permission lists and 300-second timer.
- Demo (design §3.3): "Waiter" limited to the Restaurant department, starting on the dining room;
  "Counter" renamed "Deli till", limited to the Deli department, starting on the deli counter;
  devices "Waiter 1" (Waiter) and "Deli till" (Deli till).
- A new profile made on the dashboard still starts with no permissions ticked.
- The till app's address is `/pos/` (its sub-paths follow: `/pos/tabs`, `/pos/manifest.webmanifest`,
  `/pos/offline-worker.js`), and the box's links use `?app=pos`. The source folder `apps/till`, the
  package `@waitron/till`, the `till` app-surface id and `WAITRON_TILL_APP_DIR` keep their names.
  No redirect from `/till/` (CLAUDE.md §3, no compatibility code before go-live).
- Kitchen display rules, the server's profile checks and card readers are unchanged (design §4).
- Pre-go-live: no data-migration code. A schema change rebuilds the core starting migration with
  `migration-baseline rebuild --set core` (CLAUDE.md §3; invocation in
  `docs/developers/conventions-data.md`).
- `apps/till/src/till-app.ts` (25,242 lines, cap 25,250 on 2026-12-01) and
  `apps/till/src/widgets/till-shell.ts` are at their size caps: every task that touches them
  removes at least as many lines as it adds.
- Screen changes update their guide in English and Spanish. Every behavioural assertion in a moved
  test is kept; a test that pinned the handheld-only side now pins the merged side, named in the PR
  body.
- Every task's verification includes `pnpm -r typecheck` when it changes a type another package or
  a test file reads (the till's typecheck includes its `src` tests).

## Review Focus

1. **A fresh venue has one zone, Counter, and no floor.** The Waiter starter (no limit, no starting
   zone) opens on Counter, not an empty floor. Pinned in Tasks A2 (unit) and B2 (provisioned venue).
2. **A profile's stored starting zone that has since been switched off** reads back as the first
   allowed zone (`readProfileZones`). That is a fallback, not a named zone, so the device opens on
   the floor. Pinned in Task A1.
3. **A device's saved starting zone that the profile no longer allows** does not count as named by
   the device. Pinned in Task A1.
4. **A phone started, or reloaded, in landscape** still gets the handheld presentation, and a
   tablet gets the till's whichever way it is held. Pinned in Task B4.
5. **A device that carried "made here" stations from an earlier till profile** keeps suppressing
   their kitchen tickets once moved to another POS profile, and the dashboard shows that it does.
   Pinned in Task A4.

Also pinned, beyond the five: dev-mode joining in Catalan or after "Counter" is renamed (B3), and a
POS device's approved profiles offering both Counter and Waiter (B5).

## Branches found and how each is resolved (design §3.9)

The watcher confirms these before PR A is built. The first three are ones a person could notice.

| Branch | Today | Proposal |
| --- | --- | --- |
| Till's interim presentation of a `pos` device (Task B4) | n/a | A device whose screen's shorter side is under 600 px → today's handheld; otherwise → today's till. Read once per page from `screen`, so rotating changes nothing. A phone acts as a handheld; a tablet or counter screen whose shorter side is 600 px or more acts as a counter till until slice 3. |
| Approved profiles a device may switch to (`devices-screen.ts` ~136, `device.ts` `approveDeviceProfiles`) | Same form factor only, so a till could not switch to Handheld | Any POS profile, so a device may be approved for both Counter and Waiter. Follows from the merge; the till keeps the presentation it started with. |
| "Made here" stations (`apps/server/src/made-here.ts`, `station-delete.ts`, dashboard `devices-screen.ts` ~145, ~645, ~2138) | Tills only | Every POS device. A device moved from a till profile keeps any stations it had (saving without the field leaves them alone, `device-api.ts` ~816), so from PR A they suppress its kitchen tickets and the dashboard shows and edits them. |
| No named start and no floor zone visible (Task A2) | Handheld: empty floor; till: first zone | First counter zone. |
| Default form factor for a device with no profile (`apps/server/src/till-setup.ts:147`, `?? "till"`) | `till` | `pos` (PR B). |
| Handheld re-read timers that stand in for the live connection (`#startPendingReread`, the presented-bill sheet) | Handhelds only | The design (§3.1) says they go once the device holds the connection, which PR B gives every POS device. They live in the paying screens a redesign lane is rebuilding, so the plan proposes removing them in slice 3's paying area: until then a phone holds the connection and still re-reads, which costs extra reads and changes nothing anyone sees. |
| The till's own words naming the old types (design §3.2: "phone Wi-Fi", "this till's printer") | Chosen by type | Slice 3, with the screens that show them; this slice changes only words naming the device kind (Task D2). |

---

## PR A — behaviour that does not need the merge

Branch `feat/a1761-2a-zones`. Every task here keeps the four stored values.

### Task A1: The server says where the starting zone came from

**Files:**
- Modify: `packages/module/src/module.ts` (`DeviceZoneSelection`, ~567)
- Modify: `packages/venue-service/src/device-zone-selection.ts`, `packages/venue-service/src/profile-access.ts`
- Modify: every `DeviceZoneSelection` literal in tests and helpers
  (`rg -l "selectedZoneIds" apps packages -g '*.test.ts' -g '**/testing/**' -g '**/test/**'`),
  including the till's `selection()` helper in `apps/till/src/till-app-device-zones.test.ts` (~72)
- Test: `packages/venue-service/src/device-zone-selection.test.ts` (exists)

**Interfaces:**
- Produces: `DeviceZoneSelection.startingZoneFrom: "device" | "profile" | null` (required).
  `"device"` when `startingZoneId` is the device's saved choice; `"profile"` when it is the
  profile's stored starting zone and that zone is still allowed; `null` when `startingZoneId` is
  only a fallback, or null. `startingZoneId` keeps its current value and fallbacks.
- `readProfileZones`, `readProfileServiceAccess` and the module interface's declaration
  (`module.ts` ~1157) do not change. `profile-access.ts` gains an unexported
  `readProfileZonesNamed(tx, profileId)` returning the same answer plus `startingZoneNamed: boolean`
  (true only when the stored `orderStartingZoneId` is in `allowedZoneIds`); `readProfileZones`
  calls it and drops the flag; `readDeviceZoneSelection` calls it directly.
- The till's `selection()` test helper takes a `startingZoneFrom` argument and every existing call
  passes the value matching what the test already set up (saved selection → `"device"`), so no
  existing till test changes meaning.

- [ ] **Step 1: Write the failing tests** (through `useVenueDb`, seeding through
  `setProfileServiceScope` and `setDeviceZoneSelection`):
  - `startingZoneFrom is "device" for a saved start` — saved [A, B], start B → `B`, `"device"`.
  - `startingZoneFrom is "profile" for the profile's start` — nothing saved, profile limited to a
    department starting on A → `A`, `"profile"`.
  - `startingZoneFrom is null for an unlimited profile` — `startingZoneId` is the first zone as
    today, `startingZoneFrom: null`.
  - `a switched-off profile start is a fallback` — profile starts on A, then A is deactivated →
    the first allowed zone, `startingZoneFrom: null` (Review Focus 2).
  - `a saved start the profile no longer allows is not the device's` — saved [A, B] start A, then
    the profile's zones narrow to [B] → `startingZoneFrom` is `"profile"` or `null` per the
    profile, never `"device"` (Review Focus 3).
- [ ] **Step 2: Run them and see them fail.**
  `pnpm --filter @waitron/venue-service exec vitest run src/device-zone-selection.test.ts`
  Expected: FAIL — `startingZoneFrom` is undefined.
- [ ] **Step 3: Implement**, leaving the snapshot hash alone (the new field derives from what it
  already hashes), and add the field to every literal listed above.
- [ ] **Step 4: Verify.** The suite above plus `src/profile-access.test.ts` and
  `src/service-delete-settings.test.ts` (which pin `readProfileZones` with `toEqual`), then
  `pnpm -r typecheck`. Expected: PASS, with a `Tests` count.
- [ ] **Step 5: Commit** (`git commit -s`).

### Task A2: Every POS device opens by one rule

**Files:**
- Modify: `apps/till/src/state/device-zones.ts` (`deviceZoneNavigation`)
- Modify: `apps/till/src/till-app.ts` (`#homeScreen` ~3210, `#resolveScreen` ~3218, one condition
  in the starting read ~4957)
- Test: `apps/till/src/state/device-zones.test.ts` (exists), `apps/till/src/till-app-device-zones.test.ts`

**Interfaces:**
- Consumes: `DeviceZoneSelection.startingZoneFrom` (A1).
- Produces: `deviceZoneNavigation(formFactor, selection)` keeps its signature and return shape. For
  every form factor but `kds`: `startingZoneId` = the selection's `startingZoneId` when
  `startingZoneFrom !== null` and that zone is visible, else `null`; then, with no starting zone,
  `home` is `"floor"` if any floor zone is visible, else the first visible counter zone becomes
  `startingZoneId` and `home` is `"counter"`; `home` is `null` only when nothing is visible. With a
  starting zone, `home` follows its mode. `kds` unchanged.

Scope of the till-app edit, and what it leaves alone: only what the till does once the zone
selection is read changes. Each presentation keeps, until slice 3, how it handles a failed zone
read (the till retries the first read; a handheld shows `device_zones.read_failed` and carries on),
where its zone list comes from (`selection.zones` on a till, the offers' zones on a handheld), and
how it restores the counter tab from the address.

- [ ] **Step 1: Write the failing unit tests** in `device-zones.test.ts`, each for both `"till"`
  and `"phone-portrait"`:
  - saved start on counter zone Bar (`"device"`) → `{ startingZoneId: Bar, home: "counter" }`;
  - profile start on Bar (`"profile"`) → `{ startingZoneId: Bar, home: "counter" }` (a handheld
    gives `null`/`"floor"` today);
  - unlimited profile (`null`), floor and counter zones visible → `{ startingZoneId: null, home:
    "floor" }` (a till gives the first zone today);
  - unlimited profile, only the Counter zone (fresh venue) → `{ startingZoneId: Counter, home:
    "counter" }` (Review Focus 1);
  - `kds` → no zones, `home: null` as today.
- [ ] **Step 2: Run them and see the handheld and till cases fail.**
  `pnpm --filter @waitron/till exec vitest run src/state/device-zones.test.ts`
- [ ] **Step 3: Implement the rule in `deviceZoneNavigation`**, dropping the `handheld` local.
- [ ] **Step 4: Make the till app follow it.**
  - `#homeScreen()` returns `this.#deviceNavigation()?.home ?? undefined` for every form factor but
    `kds`, which keeps `homeScreenFor`.
  - `#resolveScreen(null)` returns `#homeScreen()` for both presentations.
  - The skip condition at ~4957 becomes: skip the default counter offers when
    `navigation !== null && navigation.counterZoneIds.length === 0`, for both presentations. A
    handheld whose zone read failed (`navigation === null`) still asks the server, which reads the
    selection itself (Task A3).
  - Add nothing else to `till-app.ts`.
- [ ] **Step 5: Write the app-level tests** in `till-app-device-zones.test.ts`:
  - a phone-portrait device whose profile starts on counter zone Bar opens on Counter showing Bar's
    offers;
  - a till device with an unlimited profile on a venue with a floor opens on Floor;
  - a phone-portrait device whose zone read fails still shows the notice and Floor, as today (the
    existing case at ~2384 keeps passing).
  Update the existing cases there that pinned the old handheld or till opening, naming each in the
  PR body.
- [ ] **Step 6: Verify.**
  `pnpm --filter @waitron/till exec vitest run src/state/device-zones.test.ts src/till-app-device-zones.test.ts src/till-app-boot-and-counter.test.ts src/widgets/till-shell.device-zones.test.ts`
  and `pnpm --filter @waitron/till typecheck`. Expected: PASS; `wc -l src/till-app.ts` not above
  its count before the task.
- [ ] **Step 7: Commit.**

### Task A3: One rule for the zone of a new counter order

**Files:**
- Modify: `apps/server/src/till-menu-routes.ts` (`GET /api/default-service-zone/offers`, ~51–86)
- Test: the suite that covers this route (`rg -l "default-service-zone" apps/server/src`)

**Interfaces:**
- Produces: for every device but `kds`, the counters are the selected zones that are not
  `table_tab`, and the zone is the one matching `selection.startingZoneId`, else the first; none →
  `device_profile.no_service_zone`, as the till path answers today. `kds` keeps
  `VENUE_SERVICE.resolveNewOrderZone`.

- [ ] **Step 1: Write the failing tests:** a `phone-portrait` device with selected zones [Floor A,
  Bar, Terrace counter] starting on Terrace counter gets Terrace counter's offers and `zones` =
  [Bar, Terrace counter]; the same device with only floor zones selected gets
  `409 device_profile.no_service_zone`.
- [ ] **Step 2: Run and see them fail** (today the handheld path ignores the selection).
- [ ] **Step 3: Implement** by dropping the `formFactor !== "till"` arm of the filter and the
  `formFactor === "till"` branch, keeping `resolveNewOrderZone` only for `kds`.
- [ ] **Step 4: Verify** that suite plus `src/till-api.profile-zones.test.ts` and
  `src/device-zones-api.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task A4: "Made here" stations on every POS device

**Files:**
- Modify: `apps/server/src/made-here.ts` (`readMadeHereStations`, `listMadeHereStations` and their
  doc comments, which say "fixed till"), `apps/server/src/station-delete.ts` (~117)
- Modify: `apps/dashboard/src/screens/devices-screen.ts` (~145, ~645, ~2138)
- Test: `apps/server/src/made-here.test.ts`, `apps/server/src/station-delete.test.ts`,
  `apps/dashboard/src/screens/devices-screen.test.ts`

**Interfaces:**
- Produces: the three server reads filter `formFactor <> 'kds'` instead of `= 'till'`; the
  dashboard shows the made-here section and sends `madeHereStationIds` for every profile that is
  not a shared display.

- [ ] **Step 1: Write the failing tests:**
  - a `phone-portrait` device with made-here station Bar suppresses Bar's kitchen ticket;
  - a device given station Bar on a till profile, then moved to a phone-portrait profile through
    the dashboard's save (which sends no `madeHereStationIds` today), still suppresses Bar's ticket,
    and the dashboard's editor for it shows Bar ticked (Review Focus 5);
  - deleting station Bar lists that device in the refusal;
  - the dashboard device editor shows the made-here section for a phone-portrait profile.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify** the three suites. Expected: PASS.
- [ ] **Step 5: Commit**, then `/finish-branch` on PR A.

---

## PR B — the `pos` value joins, and every product path uses it

Branch `feat/a1761-2b-pos-kind`; A1761-0 passed on 2026-12-01. The old three values stay valid in the
database and the types, so tests that still name them compile and pass until PR C moves them.

### Task B1: The stored value, its dashboard label, and the starter mark

**Files:**
- Modify: `packages/layouts/src/device-types.ts`, `packages/layouts/src/device-profile.ts`
- Modify: `packages/db/src/schema/device-profiles.ts` (enum, new column)
- Regenerate: `packages/db/drizzle/0000_baseline.sql`, `packages/db/drizzle/meta/0000_snapshot.json`
- Modify: `apps/dashboard/src/device-profile-types.ts` and `apps/dashboard/src/api/devices-api.ts`
  (local copies; `device-profile-types.parity.test.ts` holds the first to `FORM_FACTORS` in order),
  `apps/dashboard/src/i18n/strings.ts` (`device_profiles.form_factor.pos`: "POS device" /
  "Dispositivo TPV"), and the till's `apps/till/src/layout.ts` type copy (wire values only; Task B4
  does the rest)
- Test: `packages/layouts/src/device-types.test.ts`, `packages/layouts/src/device-profile.test.ts`,
  `packages/db/src/schema/device-profiles.starter.test.ts` (new, beside
  `device-profiles.inactivity.test.ts`)

**Interfaces:**
- Produces: `FORM_FACTORS = ["pos", "kds", "till", "phone-portrait", "tablet-landscape"]` (the last
  three removed in PR D). `DeviceKind = "pos" | "kds_station" | "till" | "handheld"`;
  `kindOfFormFactor("pos") === "pos"`.
- Produces: `DEFAULT_PROFILE_CAPABILITIES.pos` = today's `till` list.
- Produces in `device-profile.ts`: `export const STARTER_PROFILES = ["counter", "waiter"] as const;
  export type StarterProfile = (typeof STARTER_PROFILES)[number];`. `DefaultDeviceProfile` gains
  `starter?: StarterProfile`.
- Produces: column `device_profiles.starter` (nullable text, values `STARTER_PROFILES`, CHECK by
  `enumCheck`, a unique index on `starter` among rows where `retired_at is null and starter is not
  null`). No route or `createDeviceProfile` input sets it: only provisioning's seed (Task B2) writes
  it. Configuration exports carry it like any other column; an import replaces every profile row
  (`packages/provisioning/src/configuration-transfer.ts` ~897–905), so a box set up from an export
  holds the exporter's marks.

- [ ] **Step 1: Write the failing tests:** `kindOfFormFactor("pos")` is `"pos"`; the dashboard's
  label for `pos` is "POS device" (en) and "Dispositivo TPV" (es); a second live row with
  `starter = 'counter'` is refused by the unique index, and a retired one is not.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, then run `migration-baseline rebuild --set core`.
- [ ] **Step 4: Verify** the layouts and db tests above, the dashboard's parity and strings tests,
  and from the root project `scripts/schema-constraints.test.ts`,
  `scripts/starting-migrations.test.ts`, `scripts/append-only-triggers.test.ts`,
  `scripts/behavioural-triggers.test.ts` and `scripts/id-columns-are-references.test.ts`; then
  `pnpm -r typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task B2: Provisioning seeds the new starters

**Files:**
- Modify: `packages/layouts/src/device-profile.ts` (`DEFAULT_DEVICE_PROFILES`)
- Modify: `packages/provisioning/src/venue-plan.ts` (the seed action carries `starter`),
  `packages/provisioning/src/venue-apply.ts` (`seedDeviceProfiles` ~550 writes the mark after
  `createDeviceProfile`), `packages/provisioning/src/starter-content.ts`
- Modify: `packages/venue-service/src/provisioning.ts` (~142–162)
- Modify, because they find the seeded till by form factor and would find nothing once Counter is
  `pos`: `apps/server/src/boot.setup-routes.test.ts` (~1200), `apps/server/src/configuration-transfer.test.ts`
  (~226), `apps/server/src/testing/stream-pause-scenario.ts` (~351), `apps/server/scripts/dev-setup.ts`
  (`profileFor` ~301–316: find profiles by `starter` mark, not form factor) and its test. Search
  for others with `rg -n 'formFactor, "till"|formFactor === "till"|"phone-portrait"' apps/server packages -g '*.ts'`
  and fix every one that reads a SEEDED starter.
- Test: `packages/layouts/src/device-profile.test.ts`, `packages/provisioning/src/venue-plan.test.ts`,
  `packages/provisioning/src/venue-apply.test.ts`, `packages/venue-service/src/provisioning.test.ts`

**Interfaces:**
- Consumes: B1's `pos`, `StarterProfile`, the `starter` column.
- Produces: `DEFAULT_DEVICE_PROFILES` = Counter (`pos`, today's till list, 300 s,
  `starter: "counter"`), Kitchen (`kds`, no mark), Waiter (`pos`, today's phone list, 300 s,
  `starter: "waiter"`). `STARTER_PROFILE_NAMES.Waiter = { es: "Camarero", ca: "Cambrer", gl:
  "Camareiro", eu: "Zerbitzaria" }`; `Handheld` goes. The scoping step keeps its loop over unscoped
  ordering profiles and skips the live row marked `waiter`.

- [ ] **Step 1: Update the failing tests:**
  - `DEFAULT_DEVICE_PROFILES` names are `["Counter", "Kitchen", "Waiter"]`, form factors
    `["pos", "kds", "pos"]`, and Waiter's permission list equals today's phone list exactly (copy it
    into the test);
  - `venue-apply.test.ts`'s expectation (~706–714): Counter limited to the department starting on
    Counter, Waiter with no department and no starting zone, names in es/ca/gl/eu as above, Counter
    and Waiter marked;
  - a provisioned venue's Waiter device opens on Counter (Review Focus 1, end to end; put it where
    the server's boot or till suites already provision a venue).
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement**, and fix the starter lookups listed above.
- [ ] **Step 4: Verify** the four suites, the server files listed, and `pnpm -r typecheck`.
  Expected: PASS.
- [ ] **Step 5: Commit.**

### Task B3: Server paths use `pos`; joining finds Counter by its mark

**Files:**
- Modify: `apps/server/src/device-api.ts` (~249, the dev-mode accept), `apps/server/src/till-setup.ts`
  (~147), `apps/server/src/upgrade-sale.ts` (~80), `apps/server/scripts/bench/bench-venue.ts` (~442),
  `packages/db/src/testing/seed.ts` (~256), and the `apps/server/src/testing/*.ts` helpers that create
  a `"till"` profile → `"pos"`
- Test: `apps/server/src/device-api.test.ts`, `apps/server/src/join-e2e.test.ts`

**Interfaces:**
- Produces: dev-mode joining accepts with the live profile marked `counter`; none →
  `device_profile.not_found` as today. `GET /api/till` answers `formFactor: "pos"` for a device
  with no profile. (`management-device-profiles-routes.ts` already accepts `pos` through
  `FORM_FACTORS`.)

- [ ] **Step 1: Write the failing tests:** in dev mode, a venue provisioned in Catalan joins a new
  device to Counter ("Taulell"), not Waiter ("Cambrer"); after an administrator renames Counter it
  still joins Counter; with Counter retired it refuses `device_profile.not_found`.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.** When done,
  `rg -n '"till"|phone-portrait|tablet-landscape' apps/server/src packages -g '!*.test.ts'` shows
  no product line choosing between till and handheld (test files move in PR C).
- [ ] **Step 4: Verify** the suites above, plus every test file of the helpers changed, and
  `pnpm -r typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task B4: The till takes `pos`, opens the live connection for it, and picks a presentation by screen size

**Files:**
- Modify: `apps/till/src/layout.ts`
- Modify: `apps/till/src/api/device-session-api.ts` (`TillInfo.formFactor`, the identity type)
- Modify: `apps/till/src/till-app.ts` (`#applyProfileSetup` ~10650, the live check ~4130–4142)
- Modify: `apps/till/src/i18n/device-label.ts`, `apps/till/src/i18n/strings.ts` (`device.type.pos`:
  en "POS device", es "Dispositivo TPV", and the till's other languages if it has them)
- Modify: the till test boot helper(s) that answer `getTill` (find with
  `rg -l "formFactor:" apps/till/src/widgets/test-helpers.ts apps/till/test`)
- Test: `apps/till/src/layout.test.ts` (exists), `apps/till/src/till-app-live-connection.test.ts`,
  `apps/till/src/till-app-boot-and-counter.test.ts`

**Interfaces:**
- Produces in `layout.ts`: `export type WireFormFactor = "pos" | "kds" | "till" | "phone-portrait" |
  "tablet-landscape"` (PR D narrows it to `"pos" | "kds"`); `FormFactor` stays the till's
  presentation type, `"till" | "phone-portrait" | "tablet-landscape" | "kds"` until PR D drops
  `"tablet-landscape"`; `export const SMALL_SCREEN_MAX_SIDE = 599`;
  `export function presentationOf(wire: WireFormFactor, smallScreen: boolean): FormFactor` (`pos`
  → smallScreen ? `"phone-portrait"` : `"till"`; other values unchanged);
  `LIVE_STREAM_KINDS = ["pos", "till"]` (PR D: `["pos"]`); `kindOfFormFactor("pos") === "pos"`.
- Produces on `TillApp`: a public field `smallScreen: boolean | undefined`, set in
  `#applyProfileSetup` by `this.smallScreen ??= Math.min(screen.width, screen.height) <=
  SMALL_SCREEN_MAX_SIDE` and never re-read in the same page.
- Produces in the till test helpers: the boot helper sets `smallScreen` explicitly from an option
  that defaults to `false`. Browser tests run at Vitest's default 414 × 896 viewport
  (`resolved.browser.viewport.width ??= 414`), so an unset value would make every test a handheld.

- [ ] **Step 1: Write the failing tests:**
  - `presentationOf("pos", true)` is `"phone-portrait"` and `presentationOf("pos", false)` is
    `"till"`;
  - a booted app answered `formFactor: "pos"` with `smallScreen = true` shows the handheld top bar,
    and with `false` the till's;
  - with `smallScreen` unset, a screen of 844 × 390 (a phone in landscape) gives the handheld
    presentation, and 1180 × 820 and 820 × 1180 (a tablet) the till's (Review Focus 4; set the
    viewport the way the till's existing `setViewport` tests do, and stub `screen` if the viewport
    does not change it);
  - a `pos` device opens the live connection (the live-connection suite's till case, run with
    `pos`);
  - the device chooser labels a `pos` device "POS device".
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.** `#applyProfileSetup` sets `this.formFactor = presentationOf(...)`; the
  live check reads the wire value. `till-app.ts`'s line count must not rise: take the lines from
  the till/handheld split nearest these edits.
- [ ] **Step 4: Verify** the three suites, `pnpm --filter @waitron/till typecheck`, and
  `wc -l apps/till/src/till-app.ts`. Expected: PASS, not above the count before the task.
- [ ] **Step 5: Commit.**

### Task B5: Dashboard editor, approved profiles and the demo

**Files:**
- Modify: `apps/dashboard/src/screens/device-profiles-screen.ts` (the form-factor field ~2458 offers
  `pos` and `kds` only, `pos` the default for a new profile; an existing profile with an old value
  still shows its label)
- Modify: the demo seed's profile setup in `apps/server/scripts/demo-seed/` (beside `seed-floor.ts`,
  using `setProfileServiceScope` and the `starter` marks, never names) and `seedDemoDevices` in
  `apps/server/scripts/dev-setup.ts`
- Modify: `apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts`: the new `form_factor`, the
  `starter` column, the profile renames and scopes and the device names become expected-value
  changes in its existing `device_profiles` and `devices` rewrites (~1071, ~2694, ~2981). Never
  regenerate `packages/country-es/test-fixtures/demo/`.
- Modify: the guide passages on a profile's form factor and on adding a device, English and Spanish
  (`rg -n "Form factor|Formato|Handheld phone|Teléfono de mano|Cash register|Caja registradora" apps/server/src/guide`)
- Test: `apps/dashboard/src/screens/device-profiles-screen.test.ts`,
  `apps/dashboard/src/screens/devices-screen.test.ts`, `apps/server/scripts/dev-setup.test.ts`, the
  demo suite that reads profiles, `apps/server/src/guide-content.test.ts`

**Interfaces:**
- Consumes: B1's `pos` and label, B2's starters and marks.
- Produces: demo profiles Waiter (Restaurant department, starting on the dining room, every
  Restaurant zone allowed) and Deli till (renamed from Counter; Deli department, starting on the
  deli counter); devices "Waiter 1" → Waiter, "Deli till" → Deli till, "Station screen" unchanged.

- [ ] **Step 1: Write the failing tests:**
  - the profile editor's form-factor choices are exactly "POS device" and "Prep station display"
    (en) / "Dispositivo TPV" and "Pantalla de estación" (es), and a new profile still starts with
    no permission ticked;
  - a device on the Counter profile is offered Waiter among its approved profiles;
  - the demo has the two profiles and the devices above, with those scopes.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement**, and rewrite the guide passages in English and Spanish.
- [ ] **Step 4: Verify** the suites above, `seed.madrid-baseline.test.ts`, and
  `scripts/guide-links.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**, then `/finish-branch` on PR B, with pictures of the profile editor in
  both languages in the PR.

---

## PR C — tests move to `pos`

Branch `feat/a1761-2c-tests`. Mechanical, but every behavioural assertion stays.

- A server, package or dashboard test that set `"till"`, `"phone-portrait"` or `"tablet-landscape"`
  sets `"pos"`. Parameterised cases that ran once per old type and asserted the same thing collapse
  to one `pos` case.
- A till-app test that answered `getTill` with `"till"` answers `"pos"` and leaves `smallScreen` at
  the helper's `false`; one that answered `"phone-portrait"` answers `"pos"` with
  `smallScreen: true`; one that answered `"tablet-landscape"` answers `"pos"` with
  `smallScreen: false` and its assertions change to the counter presentation, named in the PR body.
- `till-shell` tests set the presentation directly and keep `"till"` / `"phone-portrait"`; only
  their `"tablet-landscape"` cases move, to `"till"`.

### Task C1: Server and package tests

**Files:** `rg -l 'phone-portrait|tablet-landscape|formFactor: "till"|formFactor, "till"' apps/server packages -g '*.test.ts'`.
The guards `apps/server/src/till-api.profile-actions.test.ts` and `till-api.profile-zones.test.ts`
keep every refusing case.

- [ ] **Step 1:** Move the files. **Step 2:** Run each package's changed files
  (`pnpm --filter <pkg> exec vitest run <files>`), reading the `Tests` count. **Step 3:** Commit.

### Task C2: Dashboard tests

**Files:** the dashboard's matches for the same search, and
`apps/dashboard/src/testing/device-settings-fixture.ts`. Same three steps.

### Task C3: Till tests, part 1 — `till-app*.test.ts`

**Files:** `rg -l 'phone-portrait|tablet-landscape|formFactor: "till"' apps/till/src -g 'till-app*.test.ts'`.
Same three steps.

### Task C4: Till tests, part 2 — widgets, screens and `apps/till/test/`

**Files:** the rest of the till's matches, including `apps/till/test/equipment-app.ts` (its
`formFactor: "handheld"` is a wire value: make it `pos`). Same three steps, then `/finish-branch` on
PR C.

---

## PR D — the old values go

Branch `feat/a1761-2d-contract`.

### Task D1: Remove the old values

**Files:** `packages/layouts/src/device-types.ts` (`FORM_FACTORS = ["pos", "kds"]`, `DeviceKind =
"pos" | "kds_station"`), `packages/layouts/src/device-profile.ts` (capability defaults no longer
keyed by old values), `packages/db/src/schema/device-profiles.ts` (enum `["pos", "kds"]`), baseline
rebuild, the dashboard's two local copies, `apps/till/src/layout.ts` (`WireFormFactor = "pos" |
"kds"`, `FormFactor = "till" | "phone-portrait" | "kds"`, `LIVE_STREAM_KINDS = ["pos"]`),
`apps/till/src/built-in-screens.ts`, `apps/till/src/state/device-zones.ts`, and every
`"tablet-landscape"` comparison left in the till.

- [ ] **Step 1:** `rg -n 'tablet-landscape|"handheld"' apps packages scripts -g '!**/guide/**'` and
  a typecheck with the narrowed types list every remaining site; remove or move each.
- [ ] **Step 2:** `pnpm -r typecheck`, the root schema guards listed in B1,
  `seed.madrid-baseline.test.ts`, and the focused suites of each package touched. Expected: PASS.
- [ ] **Step 3:** Commit.

### Task D2: Words

**Files:** dashboard strings (remove `device_profiles.form_factor.{till,phone-portrait,tablet-landscape}`),
till strings (`device.type.till`, `device.type.handheld` and their `KIND_LABEL` entries), the
guides' sentences that list "tills and handhelds" or "a till or a handheld" as a set of devices
without describing a behaviour that still differs (those wait for slice 3, with the behaviour), the
setup app's finish string (`apps/setup/src/i18n/strings/finish.ts:72`),
`scripts/english-only-still-to-clean.ts` if it names an old value, and
`docs/developers/design-system.md` "Fixed device screens", rewritten for one POS kind (design §4).

- [ ] **Step 1:** Make the changes in English and Spanish. **Step 2:** Run
  `apps/server/src/guide-content.test.ts`, `scripts/guide-links.test.ts`, the strings suites of the
  dashboard, till and setup, and `scripts/english-only.test.ts`. **Step 3:** Commit, update
  `docs/backlog.md`'s A1761 entry to say slice 2 is done and slice 3 is next, then `/finish-branch`
  on PR D.

---

## PR E — the till app's address becomes `/pos/`

Branch `feat/a1761-2e-pos-address`. Independent of PRs A–D. Owner, 2026-12-01: "btw the path
should probably change from /till/ to /pos/".

### Task E1: Move the address

**Files:** find them with
`rg -n '(^|[^s/a-z_.-])/till(/|"|'"'"'|\x60|\?|$)|app=till|\?app=|"till"\) \?' apps packages scripts deploy -g '!*.test.*'`.
On 2026-12-01 that is: the till app (`vite.config.ts` `base`, `index.html`, `src/manifest.ts`,
`src/offline-worker.ts`, `src/register-offline-worker.ts`, `src/navigation.ts`,
`src/screens/till-device-chooser.ts`, `src/till-app.ts`, `src/api/device-session-api.ts`); the
server (`spa-api.ts`, `config.ts`, `handover-gate.ts`, `spare-read-gate.ts`, `restricted-page.ts`,
`waiting-page.ts`, `connection-bootstrap.ts`, `landing-app.ts`, `boot.ts` ~3170,
`till-session-routes.ts`, `till-setup.ts`, `boot-peer-check.ts`, `allowed-origins.ts`); links in
`apps/dashboard/src/dashboard-app.ts` (~2593), `apps/setup/src/screens/done-screen.ts` (~674) and
`handover-screen.ts` (~2041); `scripts/dev-server-proxy.ts`; `apps/server/scripts/dev-setup.ts`'s
printed addresses; `deploy/waitron.sh` (~735, label "POS"); the two guide lines in
`apps/server/src/guide/{en,es}/servers.md`; and the test files that name the address.

**Interfaces:**
- Produces: the till app served at `/pos/` with `/pos/tabs` as its navigation path; `?app=pos` in
  the links the box hands out (the server accepts only `pos`); `/till/` answers as any unknown path.

- [ ] **Step 1: Write the failing tests:** the server serves the till app at `/pos/` and
  `/pos/tabs/...`, and `/till/` is not served; `connection-bootstrap` and the landing page with
  `?app=pos` send the browser to `/pos/`; the waiting, restricted, handover and spare gates let
  `/pos/` through as they did `/till/`; the till's manifest and offline worker use `/pos/`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** across the files above, and move every test that names the old address.
- [ ] **Step 4: Verify** each package's changed test files, `scripts/bundle-smoke.test.mjs`,
  `scripts/dev-cross-app-links.test.ts`, `pnpm -r typecheck`, and open `/pos/` on Claude's own
  `wa-wt` stack to see the till load and install as an app. Expected: PASS and the till loads.
- [ ] **Step 5: Commit**, then `/finish-branch`. The PR body says home-screen shortcuts saved at
  `/till/` must be added again once; device sign-in survives (the device cookie's path is `/`).
