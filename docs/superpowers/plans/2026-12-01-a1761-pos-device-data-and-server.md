# One kind of staff device: data and server (A1761 slice 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge the till, phone and tablet device types into one stored kind, the POS device, with
the starter profiles, dashboard, joining and zone rules that go with it (design §5.2).

**Architecture:** Four pull requests, each green on its own. **PR A** changes behaviour that does
not need the merge (where a device opens, the zone for a new counter order, "made here" stations).
**PR B** adds the stored value `pos` beside the old ones and moves every product path onto it.
**PR C** moves the tests off the old values. **PR D** removes the old values and words. Until
slice 3 removes the till app's ~150 "till or handheld?" branches, the till turns a `pos` device into
one of its two existing presentations by the screen's width when the app starts (Task B4).

**Tech Stack:** TypeScript, Drizzle on SQLite (`node:sqlite`), Hono server, Lit (till and
dashboard), Vitest (Node and browser mode).

**Spec:** `docs/superpowers/specs/2026-12-01-a1761-pos-device-design.md`

**Gate:** PR B onwards starts only after A1761-0 (the 20-connection test on the box at
192.168.10.10) passes, because PR B gives every POS device the live connection (design §3.1). PR A
does not depend on that result; the watcher decides whether it starts earlier.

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
- Width breakpoint: 800 px (wide is `min-width: 800px`; narrow is anything less).
- Kitchen display rules, the server's profile checks and card readers are unchanged (design §4).
- Pre-go-live: no data-migration code. A schema change rebuilds the core starting migration with
  `migration-baseline rebuild --set core` (CLAUDE.md §3).
- `apps/till/src/till-app.ts` and `apps/till/src/widgets/till-shell.ts` are at their size caps:
  every task that touches them removes at least as many lines as it adds.
- Screen changes update their guide in English and Spanish; every behavioural assertion in a moved
  test is kept, and a test that pinned the handheld-only side now pins the merged side, named in
  the PR body.

## Review Focus

1. **A fresh venue has one zone, Counter, and no floor.** The Waiter starter (no limit, no starting
   zone) must open on Counter, not an empty floor. Pinned in Task A2.
2. **A profile's stored starting zone that has since been switched off** reads back as the first
   allowed zone (`readProfileZones`). That is a fallback, not a named zone, so the device opens on
   the floor. Pinned in Task A1.
3. **A device's saved starting zone that the profile no longer allows** must not count as named by
   the device. Pinned in Task A1.
4. **A phone rotated after the app started** keeps the presentation it started with until reload,
   so screens do not swap halfway through an order. Pinned in Task B4.
5. **Dev-mode joining in Catalan, or after an administrator renamed "Counter",** still lands on the
   Counter starter; with that profile retired it refuses `device_profile.not_found` as today.
   Pinned in Task B3.

## Branches found and how each is resolved (design §3.9)

The watcher confirms these before PR A is built; the first two are ones a person could notice.

| Branch | Today | Proposal |
| --- | --- | --- |
| Till's interim presentation of a `pos` device (Task B4) | n/a | Narrower than 800 px when the app starts → today's handheld; otherwise → today's till. A tablet in landscape therefore behaves as a counter till until slice 3. |
| "Made here" stations (`apps/server/src/made-here.ts`, `station-delete.ts`, dashboard `devices-screen.ts`) | Tills only | Every POS device. A handheld's list is empty, so nothing changes until someone fills it. |
| No named start and no floor zone visible (Task A2) | Handheld: empty floor; till: first zone | First counter zone. |
| Default profile for a device with no profile (`apps/server/src/till-setup.ts:147`, `?? "till"`) | `till` | `pos` (PR B). |
| Handheld re-read timers that stand in for the live connection (`#startPendingReread`, the presented-bill sheet) | Handhelds only | Kept through this slice: from PR B a narrow device holds the live connection and still re-reads, which costs extra reads but changes nothing anyone sees. Slice 3's paying area removes them (design §3.1). |

---

## PR A — behaviour that does not need the merge

Branch `feat/a1761-2a-zones`. Every task here keeps the four stored values.

### Task A1: The server says where the starting zone came from

**Files:**
- Modify: `packages/module/src/module.ts` (`DeviceZoneSelection`, line ~567)
- Modify: `packages/venue-service/src/device-zone-selection.ts`
- Modify: `packages/venue-service/src/profile-access.ts` (`readProfileZones`)
- Test: `packages/venue-service/src/device-zone-selection.test.ts` (create if absent; else the suite
  that covers `readDeviceZoneSelection`)

**Interfaces:**
- Produces: `DeviceZoneSelection.startingZoneFrom: "device" | "profile" | null`. `"device"` when
  `startingZoneId` is the device's own saved choice; `"profile"` when it is the profile's stored
  starting zone and that zone is still allowed; `null` when `startingZoneId` is only a fallback or
  is null. `startingZoneId` keeps its current value and fallbacks, so no existing reader changes.
- Produces: `readProfileZones(...)` gains `startingZoneNamed: boolean` — true only when the stored
  `orderStartingZoneId` is itself in `allowedZoneIds`.

- [ ] **Step 1: Write the failing tests** (each through `useVenueDb`, seeding through the product
  writers `setProfileServiceScope` and `setDeviceZoneSelection`):
  - `startingZoneFrom is "device" for a saved start` — saved selection [A, B], start B →
    `startingZoneId: B`, `startingZoneFrom: "device"`.
  - `startingZoneFrom is "profile" for the profile's start` — no saved selection, profile limited
    to a department starting on A → `A`, `"profile"`.
  - `startingZoneFrom is null for an unlimited profile` — no department → `startingZoneId` is the
    first zone as today, `startingZoneFrom: null`.
  - `a switched-off profile start is a fallback` — profile starts on A, then A is deactivated →
    `startingZoneId` is the first allowed zone, `startingZoneFrom: null` (Review Focus 2).
  - `a saved start the profile no longer allows is not the device's` — saved [A, B] start A, then
    the profile's zones narrow to [B] → `startingZoneFrom` is `"profile"` or `null` per the
    profile, never `"device"` (Review Focus 3).
- [ ] **Step 2: Run them and see them fail.**
  `pnpm --filter @waitron/venue-service exec vitest run src/device-zone-selection.test.ts`
  Expected: FAIL — `startingZoneFrom` is undefined.
- [ ] **Step 3: Implement.** `readProfileZones` returns `startingZoneNamed`; in
  `readDeviceZoneSelection`, "device" requires `stored !== undefined` and
  `stored.startingZoneId === startingZoneId`; "profile" requires `scope.startingZoneNamed` and
  `scope.startingZoneId === startingZoneId`. Leave the snapshot hash alone (the new field is derived
  from what it already hashes).
- [ ] **Step 4: Run the venue-service tests that read zones and see them pass.**
  `pnpm --filter @waitron/venue-service exec vitest run src/device-zone-selection.test.ts src/profile-access.test.ts`
  plus `pnpm --filter @waitron/venue-service typecheck`. Expected: PASS, with a `Tests` count.
- [ ] **Step 5: Commit** (`git commit -s`).

### Task A2: Every POS device opens by one rule

**Files:**
- Modify: `apps/till/src/state/device-zones.ts` (`deviceZoneNavigation`)
- Modify: `apps/till/src/till-app.ts` (`#homeScreen` ~3210, `#resolveScreen` ~3218, the starting
  read ~4935–4976)
- Test: `apps/till/src/state/device-zones.test.ts` (create if absent),
  `apps/till/src/till-app-device-zones.test.ts`

**Interfaces:**
- Consumes: `DeviceZoneSelection.startingZoneFrom` (Task A1). The till's copy of the selection type
  comes from `@waitron/venue-service`, so it follows automatically.
- Produces: `deviceZoneNavigation(formFactor, selection)` keeps its signature and return shape. Its
  rule, for every form factor but `kds`: `startingZoneId` = the selection's `startingZoneId` when
  `startingZoneFrom !== null` and that zone is visible, else `null`. `home` = `"floor"` or
  `"counter"` by the starting zone's mode; with no starting zone, `"floor"` if any floor zone is
  visible, else the first counter zone becomes the starting zone and `home` is `"counter"`; `null`
  only when nothing is visible.

- [ ] **Step 1: Write the failing unit tests** in `device-zones.test.ts`, each run for both
  `"till"` and `"phone-portrait"`:
  - saved start on counter zone Bar → `{ startingZoneId: Bar, home: "counter" }`;
  - profile start on Bar, nothing saved → `{ startingZoneId: Bar, home: "counter" }` (today a
    handheld gives `null`/`"floor"`);
  - unlimited profile, floor and counter zones visible → `{ startingZoneId: null, home: "floor" }`
    (today a till gives the first zone);
  - unlimited profile, only the Counter zone (fresh venue) → `{ startingZoneId: Counter, home:
    "counter" }` (Review Focus 1);
  - `kds` → no zones, `home: null` as today.
- [ ] **Step 2: Run them and see the handheld and till cases fail.**
  `pnpm --filter @waitron/till exec vitest run src/state/device-zones.test.ts`
- [ ] **Step 3: Implement the rule in `deviceZoneNavigation`.** Drop the `handheld` local.
- [ ] **Step 4: Make the till app follow it.** `#homeScreen()` returns
  `this.#deviceNavigation()?.home ?? undefined` for every form factor but `kds` (which keeps
  `homeScreenFor`). `#resolveScreen(null)` goes to `#homeScreen()` for both presentations. In the
  starting read, skip the default counter offers whenever `!navigation?.counterZoneIds.length`,
  whatever the presentation (this replaces the two-armed condition at ~4957), and a handheld
  presentation loads the counter offers for `navigation.startingZoneId` when it is a counter zone,
  as a till does. Remove the till/handheld split in those lines; add nothing else to `till-app.ts`.
- [ ] **Step 5: Write the app-level tests** in `till-app-device-zones.test.ts`: a phone-portrait
  device whose profile starts on counter zone Bar opens on Counter with Bar's offers; a till device
  with an unlimited profile on a venue with a floor opens on Floor with every zone. Update existing
  cases there that pinned the old handheld or till opening, naming each in the PR body.
- [ ] **Step 6: Run the till's zone and boot suites.**
  `pnpm --filter @waitron/till exec vitest run src/state/device-zones.test.ts src/till-app-device-zones.test.ts src/till-app-boot-and-counter.test.ts src/widgets/till-shell.device-zones.test.ts`
  and `pnpm --filter @waitron/till typecheck`. Expected: PASS; `wc -l src/till-app.ts` not above
  its count before the task.
- [ ] **Step 7: Commit.**

### Task A3: One rule for the zone of a new counter order

**Files:**
- Modify: `apps/server/src/till-menu-routes.ts` (`GET /api/default-service-zone/offers`, lines
  ~51–86)
- Test: `apps/server/src/till-api.profile-zones.test.ts` (or the suite that covers this route; find
  it with `rg -l "default-service-zone" apps/server/src`)

**Interfaces:**
- Produces: for every device but `kds`, the counters are the selected zones that are not
  `table_tab`, and the zone is the one matching `selection.startingZoneId`, else the first; none →
  `device_profile.no_service_zone` as the till path does today. `kds` keeps
  `VENUE_SERVICE.resolveNewOrderZone`.

- [ ] **Step 1: Write the failing tests:** a `phone-portrait` device with selected zones [Floor A,
  Bar, Terrace counter] and starting zone Terrace counter gets Terrace counter's offers and
  `zones` = [Bar, Terrace counter]; the same device with only floor zones selected gets
  `409 device_profile.no_service_zone`.
- [ ] **Step 2: Run and see them fail** (today the handheld path ignores the selection).
- [ ] **Step 3: Implement** by dropping the `formFactor !== "till"` arm of the filter and the
  `formFactor === "till"` branch, keeping `resolveNewOrderZone` only for `kds`.
- [ ] **Step 4: Run** `pnpm --filter @waitron/server exec vitest run <that suite> src/till-api.profile-zones.test.ts src/device-zones-api.test.ts`.
  Expected: PASS.
- [ ] **Step 5: Commit.**

### Task A4: "Made here" stations on every POS device

**Files:**
- Modify: `apps/server/src/made-here.ts` (`readMadeHereStations`, `listMadeHereStations`),
  `apps/server/src/station-delete.ts` (~117)
- Modify: `apps/dashboard/src/screens/devices-screen.ts` (~145 and ~645)
- Test: `apps/server/src/made-here.test.ts`, `apps/server/src/station-delete.test.ts`,
  `apps/dashboard/src/screens/devices-screen.test.ts`

**Interfaces:**
- Produces: the three server reads filter `formFactor <> 'kds'` instead of `= 'till'`; the
  dashboard shows and sends `madeHereStationIds` for every profile that is not a shared display.

- [ ] **Step 1: Write the failing tests:** a `phone-portrait` device with made-here station Bar
  suppresses Bar's kitchen ticket; deleting station Bar lists that device in the refusal; the
  dashboard device editor shows the made-here field for a phone-portrait profile.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement**, and update the one-line doc comments on the two `made-here.ts`
  functions, which say "fixed till".
- [ ] **Step 4: Run** the three suites. Expected: PASS.
- [ ] **Step 5: Commit**, then `/finish-branch` on PR A.

---

## PR B — the `pos` value joins, and every product path uses it

Branch `feat/a1761-2b-pos-kind`, after A1761-0 passes. The old three values stay valid in the
database and the types so that tests still compile until PR C moves them.

### Task B1: The stored value and the starter mark

**Files:**
- Modify: `packages/layouts/src/device-types.ts`, `packages/layouts/src/device-profile.ts`
- Modify: `packages/db/src/schema/device-profiles.ts` (enum, new column)
- Modify: `packages/db/src/schema/columns.ts` only if a new column helper is needed (use an
  existing one)
- Regenerate: `packages/db/drizzle/0000_baseline.sql`, `packages/db/drizzle/meta/0000_snapshot.json`
  via `migration-baseline rebuild --set core`
- Modify: `apps/dashboard/src/device-profile-types.ts`, `apps/dashboard/src/api/devices-api.ts`
  (their local copies of the type list)
- Test: `packages/layouts/src/device-types.test.ts`, `packages/layouts/src/device-profile.test.ts`,
  `packages/db/src/schema/device-profiles.inactivity.test.ts` (or a new
  `device-profiles.starter.test.ts` beside it)

**Interfaces:**
- Produces: `FORM_FACTORS = ["pos", "kds", "till", "phone-portrait", "tablet-landscape"]` (the last
  three removed in PR D). `DeviceKind = "pos" | "kds_station" | "till" | "handheld"`;
  `kindOfFormFactor("pos") === "pos"`.
- Produces: `DEFAULT_PROFILE_CAPABILITIES.pos` = today's `till` list; the `phone-portrait` list
  becomes the Waiter starter's list (kept on `DEFAULT_DEVICE_PROFILES`, no longer keyed by form
  factor once PR D lands).
- Produces: `DEFAULT_DEVICE_PROFILES` = Counter (`pos`, till list, 300 s, `starter: "counter"`),
  Kitchen (`kds`, `starter: "kitchen"`), Waiter (`pos`, today's phone list, 300 s,
  `starter: "waiter"`). `DefaultDeviceProfile` gains `starter: StarterProfile`.
- Produces: `export const STARTER_PROFILES = ["counter", "kitchen", "waiter"] as const;
  export type StarterProfile = (typeof STARTER_PROFILES)[number];` in `device-profile.ts`.
- Produces: column `device_profiles.starter` (nullable text, values `STARTER_PROFILES`, CHECK by
  `enumCheck`), with a unique index on `starter` among rows where `retired_at is null and starter
  is not null`. Not editable through any route. Configuration exports carry it like any other
  column; check `scripts/id-columns-are-references.test.ts` and
  `scripts/schema-constraints.test.ts` still pass.

- [ ] **Step 1: Write the failing tests:** `kindOfFormFactor("pos")` is `"pos"`;
  `DEFAULT_DEVICE_PROFILES` names are `["Counter", "Kitchen", "Waiter"]` with form factors
  `["pos", "kds", "pos"]` and starters `["counter", "kitchen", "waiter"]`; Waiter's permission list
  equals today's phone list exactly (copy it into the test); a second live row with
  `starter = 'counter'` is refused by the unique index, and a retired one is not.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement**, then run `migration-baseline rebuild --set core` (see
  `docs/developers/conventions-data.md` for the exact invocation).
- [ ] **Step 4: Run** the layouts and db tests above, plus `scripts/schema-constraints.test.ts`,
  `scripts/starting-migrations.test.ts`, `scripts/append-only-triggers.test.ts`,
  `scripts/behavioural-triggers.test.ts` and `scripts/id-columns-are-references.test.ts` from the
  root project, and `pnpm -r typecheck`. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task B2: Provisioning seeds the new starters

**Files:**
- Modify: `packages/provisioning/src/venue-plan.ts` (seed action carries `starter`),
  `packages/provisioning/src/venue-apply.ts` / wherever `seedDeviceProfiles` writes rows,
  `packages/provisioning/src/starter-content.ts` (`STARTER_PROFILE_NAMES.Waiter`, drop `Handheld`)
- Modify: `packages/venue-service/src/provisioning.ts` (~142–162)
- Test: `packages/provisioning/src/venue-plan.test.ts`, `packages/provisioning/src/venue-apply.test.ts`,
  `packages/venue-service/src/provisioning.test.ts`

**Interfaces:**
- Consumes: `DEFAULT_DEVICE_PROFILES[].starter` (B1).
- Produces: `STARTER_PROFILE_NAMES.Waiter = { es: "Camarero", ca: "Cambrer", gl: "Camareiro", eu:
  "Zerbitzaria" }`. The scoping step limits only the live row with `starter = 'counter'` and no
  department yet (to the counter's department, starting on the counter zone); Waiter stays
  unlimited.

- [ ] **Step 1: Update the failing tests:** `venue-apply.test.ts`'s expectation (~706–714) becomes
  Counter limited to the department starting on Counter, Waiter with no department and no
  starting zone; names in es/ca/gl/eu as above; every row's `starter` set; a profile an
  administrator adds before scoping runs is left unscoped.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the three suites. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task B3: Server paths use `pos`; joining finds Counter by its mark

**Files:**
- Modify: `apps/server/src/device-api.ts` (~249, the dev-mode accept),
  `apps/server/src/till-setup.ts` (~147), `apps/server/src/management-device-profiles-routes.ts`
  (accepts `pos`), `apps/server/scripts/demo-seed/seed-staff.ts` (unchanged logic; check),
  `apps/server/src/testing/*.ts` helpers that create a `"till"` profile → `"pos"`
- Test: `apps/server/src/device-api.test.ts`, `apps/server/src/join-e2e.test.ts`,
  `apps/server/src/management-api.device-profiles.test.ts`

**Interfaces:**
- Produces: dev-mode joining accepts with the live profile whose `starter = 'counter'`; none →
  `device_profile.not_found` as today. `GET /api/till` answers `formFactor: "pos"` for a device
  with no profile.

- [ ] **Step 1: Write the failing tests:** in dev mode, a venue provisioned in Catalan joins a new
  device to Counter ("Taulell"), not Waiter ("Cambrer"); after an administrator renames Counter
  it still joins Counter; with Counter retired it refuses `device_profile.not_found`
  (Review Focus 5). The management route creates a `pos` profile.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.** `rg -n '"till"|phone-portrait|tablet-landscape' apps/server/src -g '!*.test.ts'`
  must show no product line choosing between till and handheld when done (the testing helpers
  move to `pos`; tests themselves move in PR C).
- [ ] **Step 4: Run** the suites above. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task B4: The till takes `pos`, opens the live connection for it, and picks a presentation by width

**Files:**
- Modify: `apps/till/src/layout.ts`
- Modify: `apps/till/src/api/device-session-api.ts` (`TillInfo.formFactor`, the identity type)
- Modify: `apps/till/src/till-app.ts` (`#applyProfileSetup` ~10650, the live check ~4130–4142)
- Modify: `apps/till/src/i18n/device-label.ts`, `apps/till/src/i18n/strings.ts` (`device.type.pos`:
  en "POS device", es "Dispositivo TPV", and the till's other languages if it has them)
- Test: `apps/till/src/layout.test.ts` (create if absent), `apps/till/src/till-app-live-connection.test.ts`,
  `apps/till/src/till-app-boot-and-counter.test.ts`

**Interfaces:**
- Produces in `layout.ts`: `export type WireFormFactor = "pos" | "kds" | "till" | "phone-portrait" |
  "tablet-landscape"` (the wire; PR D narrows it to `"pos" | "kds"`); `FormFactor` stays the till's
  presentation type, `"till" | "phone-portrait" | "tablet-landscape" | "kds"` until PR D drops
  `"tablet-landscape"`; `export function presentationOf(wire: WireFormFactor, narrow: boolean):
  FormFactor` (`pos` → narrow ? `"phone-portrait"` : `"till"`; other values unchanged);
  `LIVE_STREAM_KINDS = ["pos", "till"]` (PR D: `["pos"]`); `kindOfFormFactor("pos") === "pos"`.
- Produces on `TillApp`: a public field `narrowAtStart: boolean | undefined`, read in
  `#applyProfileSetup` as `this.narrowAtStart ??= !matchMedia("(min-width: 800px)").matches` and
  never re-read in the same page, so tests set it before boot.

- [ ] **Step 1: Write the failing tests:** `presentationOf("pos", true)` is `"phone-portrait"` and
  `presentationOf("pos", false)` is `"till"`; a booted app answered `formFactor: "pos"` with
  `narrowAtStart = true` shows the handheld top bar and with `false` the till's; a `pos` device
  opens the live connection (the existing live-connection suite's till case, run with `pos`);
  after boot with `narrowAtStart` unset at a 390 px viewport, a profile-setup refresh after the
  viewport widens to 844 px keeps the handheld presentation (Review Focus 4); the device chooser
  labels a `pos` device "POS device".
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.** `#applyProfileSetup` sets
  `this.formFactor = presentationOf(till.formFactor, this.narrowAtStart ??= …)`; the live check
  reads the wire value. Net line count of `till-app.ts` must not rise: take the lines from the
  till/handheld split nearest these edits.
- [ ] **Step 4: Run** the three suites plus `pnpm --filter @waitron/till typecheck`. Expected:
  PASS.
- [ ] **Step 5: Commit.**

### Task B5: Dashboard editor and words; the demo

**Files:**
- Modify: `apps/dashboard/src/screens/device-profiles-screen.ts` (the form-factor field ~2458 offers
  `pos` and `kds` only; an existing profile with an old value still shows its label)
- Modify: `apps/dashboard/src/i18n/strings.ts` (`device_profiles.form_factor.pos`: "POS device" /
  "Dispositivo TPV")
- Modify: `apps/server/scripts/dev-setup.ts` (`seedDemoDevices`, `profileFor`), the demo seed's
  profile scoping (in `apps/server/scripts/demo-seed/`, beside `seed-floor.ts`, using
  `setProfileServiceScope`)
- Regenerate: `packages/country-es/test-fixtures/demo/` with the command its README or test names
- Modify: `apps/server/src/guide/en/*.md` and `es/*.md` sections on device profiles and adding a
  device (find them with `rg -n "Form factor|Formato|Handheld phone|Teléfono de mano" apps/server/src/guide`)
- Test: `apps/dashboard/src/screens/device-profiles-screen.test.ts`,
  `apps/server/scripts/dev-setup.test.ts`, `apps/server/scripts/demo-seed/seed-floor.test.ts` (or
  the demo suite that reads profiles), `apps/server/src/guide-content.test.ts`

**Interfaces:**
- Consumes: B1's `pos`, B2's starters (`starter` marks find them; never by name).
- Produces: demo profiles Waiter (Restaurant department, starting on the dining room, every
  Restaurant zone allowed) and Deli till (renamed from Counter; Deli department, starting on the
  deli counter); devices "Waiter 1" → Waiter, "Deli till" → Deli till, "Station screen" unchanged.

- [ ] **Step 1: Write the failing tests:** the profile editor's form-factor choices are exactly
  "POS device" and "Prep station display" (en) / "Dispositivo TPV" and "Pantalla de estación"
  (es), and a new profile still starts with no permission ticked; the demo has the two profiles
  and devices above with those scopes.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement**, regenerate the Spanish demo fixtures, and rewrite the guide passages
  about choosing a profile's form factor in English and Spanish.
- [ ] **Step 4: Run** the suites above plus `scripts/guide-links.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**, then `/finish-branch` on PR B. Pictures of the profile editor in both
  languages go in the PR.

---

## PR C — tests move to `pos`

Branch `feat/a1761-2c-tests`. Mechanical, but every behavioural assertion stays. A test that set
`"till"` now sets `"pos"` (wide); one that set `"phone-portrait"` or `"tablet-landscape"` sets
`"pos"`, and in the till app also `narrowAtStart = true`, or for a tablet `false` with its
assertions changed to the counter presentation and named in the PR body. Parameterised cases that
ran once per old type collapse to one `pos` case where the cases asserted the same thing.

### Task C1: Server and package tests

**Files:** the non-till test files `rg -l "phone-portrait|tablet-landscape" -g '*.test.ts' -g '!apps/till/**' -g '!apps/dashboard/**'`
lists, plus the server and package tests and helpers creating `formFactor: "till"`
(`rg -l 'formFactor: "till"' apps/server packages`). Guards `apps/server/src/till-api.profile-actions.test.ts`
and `till-api.profile-zones.test.ts` keep every refusing case.

- [ ] **Step 1:** Move the files. **Step 2:** Run each package's changed files
  (`pnpm --filter <pkg> exec vitest run <files>`), reading the `Tests` count. **Step 3:** Commit.

### Task C2: Dashboard tests

**Files:** the dashboard test files and `apps/dashboard/src/testing/device-settings-fixture.ts`.
Same three steps.

### Task C3: Till tests, part 1 — `till-app*.test.ts`

**Files:** `rg -l "phone-portrait|tablet-landscape|formFactor: \"till\"" apps/till/src -g 'till-app*.test.ts'`.
Same three steps; set `narrowAtStart` where the old type was a handheld.

### Task C4: Till tests, part 2 — widgets, screens and `apps/till/test/`

**Files:** the rest of the till's matches, including `apps/till/test/equipment-app.ts` (its
`formFactor: "handheld"` is a wire value: make it `pos`). `till-shell` tests set the presentation
directly and keep `"till"`/`"phone-portrait"`; only `"tablet-landscape"` cases move (to
`"phone-portrait"` or `"till"` by the width each one renders at). Same three steps, then
`/finish-branch` on PR C.

---

## PR D — the old values go

Branch `feat/a1761-2d-contract`.

### Task D1: Remove the old values

**Files:** `packages/layouts/src/device-types.ts` (`FORM_FACTORS = ["pos", "kds"]`, `DeviceKind =
"pos" | "kds_station"`), `packages/layouts/src/device-profile.ts` (capability defaults no longer
keyed by old values), `packages/db/src/schema/device-profiles.ts` (enum `["pos", "kds"]`; the
comment at line ~21 still names `FORM_FACTORS`), baseline rebuild, the dashboard's two local
copies, `apps/till/src/layout.ts` (`WireFormFactor = "pos" | "kds"`, `FormFactor = "till" |
"phone-portrait" | "kds"`, `LIVE_STREAM_KINDS = ["pos"]`), `apps/till/src/built-in-screens.ts`,
`apps/till/src/state/device-zones.ts`, and every `"tablet-landscape"` comparison left in the till.

- [ ] **Step 1:** `rg -n "tablet-landscape|\"handheld\"" apps packages scripts -g '!**/guide/**'`
  and a typecheck with the narrowed types list every remaining site; each is removed or moved.
- [ ] **Step 2:** `pnpm -r typecheck`, the root schema guards listed in B1, and the focused suites
  of each package touched. Expected: PASS.
- [ ] **Step 3:** Commit.

### Task D2: Words

**Files:** dashboard strings (remove `device_profiles.form_factor.{till,phone-portrait,tablet-landscape}`),
till strings (`device.type.till`, `device.type.handheld` and `KIND_LABEL` entries), the guides'
sentences that list "tills and handhelds" or "a till or a handheld" as a set of devices without
describing a behaviour that still differs (those wait for slice 3, with the behaviour), the setup
app's finish string (`apps/setup/src/i18n/strings/finish.ts:72`), `scripts/english-only-still-to-clean.ts`
if it names an old value, and `docs/developers/design-system.md` "Fixed device screens", rewritten
for one POS kind (design §4).

- [ ] **Step 1:** Make the changes in English and Spanish. **Step 2:** Run
  `apps/server/src/guide-content.test.ts`, `scripts/guide-links.test.ts`, the strings suites of the
  dashboard, till and setup, and `scripts/english-only.test.ts`. **Step 3:** Commit, update
  `docs/backlog.md`'s A1761 entry to say slice 2 is done and slice 3 is next, then `/finish-branch`
  on PR D.
