# One kind of staff device: the POS device (A1761) — design

Status: **decided with the owner on 2026-12-01, and this write-up approved by the owner the same day.**

## 1. What and why

Today a device profile names one of four form factors: `till`, `phone-portrait`,
`tablet-landscape` and `kds` (`packages/layouts/src/device-types.ts`). Phone and tablet are grouped
as "handheld". The till app asks "is this a till or a handheld?" on about 150 code lines, most of
them in `till-app.ts`, `bill-pay-dialog.ts` and `till-shell.ts`. The server asks in a few more
places. About 106 test files name the two handheld type values.

The owner asked whether the till and handheld profiles really differ, or could become one interface
that follows the screen's width. The redesign already decided the layout half (redesign spec
§2.2, [2026-11-26-till-handheld-redesign-design.md](2026-11-26-till-handheld-redesign-design.md):
"The layout follows the screen's width, not the device's type"). The owner then decided to merge the
types (2026-12-01): **till, phone and tablet become one kind, the POS device.** The kitchen display
stays separate.

Floor service and counter service stay distinct, as kinds of zone. Any POS device can serve either
(owner: "a handheld could equally be used for counter service").

**Success:** a phone, a tablet and a counter screen given the same profile behave the same. They
differ only in layout, which follows width. Every difference that remains comes from the profile or
from the zones chosen on the device.

**Non-goals.**

- Changing the kitchen display or what it may do.
- Redesigning any screen. The redesign spec owns how screens look; this design only removes the
  type split underneath them.
- Changing what permissions exist or what they allow.

**Anti-goals** (failure even if it works):

- Phone and tablet left in the code or database as dead names (approach B, rejected).
- A new setting that only restates the old type under another name, such as "is a till: yes/no".
- An increase in how long a sale takes on the box because every device now holds a live
  connection (§3.1).

## 2. Approaches

- **A. Remove the type properly, in slices (chosen by the owner, 2026-12-01).** The stored type list
  becomes two values. Each place that asks "till or handheld?" turns into a width check (layout),
  a profile or zone rule, or nothing (both behave the same). Venues are reset, which the pre-go-live
  rule allows. The work is sequenced around the redesign lanes (§5).
- **B. Keep the stored types but treat them the same.** Quicker, but leaves phone and tablet as
  names that mean nothing. Rejected: every future reader has to discover they are dead.
- **C. Fold the merge into the redesign slices already under way.** Each slice would remove the check
  in its own area. Rejected: nobody owns the data and server half, and areas the redesign never
  touches keep the split.

## 3. Decisions

### 3.1 Live updates: every POS device gets the live connection (the box passed the test)

**27 December 2026 — [A2489 kitchen display trial](../plans/2026-12-27-a2489-live-kitchen.md).**
The decision below covered POS devices. A2489 also connects kitchen displays and keeps their
15-second checks. On a shared Mac at `d3c404fdec`, a copy of the A1761 script measured the delay
from publishing a change until the server’s next turn. Each group had 30 seconds idle and 15
cash sales five seconds apart. The campaign stopped the longer run before the last group.

| Connections | Median | 95th percentile | Maximum | Increase in maximum |
| --- | ---: | ---: | ---: | ---: |
| None | 11.75 ms | 20.35 ms | 72.42 ms | — |
| 20 tills | 21.47 ms | 42.98 ms | 113.69 ms | 41.26 ms |
| 20 tills and 6 kitchen displays | 18.96 ms | 236.13 ms | 237.26 ms | 123.58 ms |

Both increases exceeded 20 ms. All 34 readings above the 20-till maximum in the last
group began within 100 ms of each other.

The watcher asked for three more pairs on the shared Mac at `ee1c40e55f`, with the same
sales schedule. The connections counted messages. None of these measurements included
the board reads a display makes in response, including when a device check-in publishes
a change to `devices`. Each pair kept 20 till connections open and added six Station displays
for the second group. Each row covers 604 publications.

2 January 2027, A2796: a check-in now publishes `devices.seen`, which displays do not hear.

| Pair | Connections | Median | 95th percentile | Maximum |
| --- | --- | ---: | ---: | ---: |
| 1 | 20 tills | 21.02 ms | 60.42 ms | 180.21 ms |
| 1 | 20 tills and 6 displays | 24.83 ms | 48.62 ms | 105.83 ms |
| 2 | 20 tills | 19.20 ms | 33.99 ms | 120.21 ms |
| 2 | 20 tills and 6 displays | 24.79 ms | 291.77 ms | 292.70 ms |
| 3 | 20 tills | 36.78 ms | 508.38 ms | 509.53 ms |
| 3 | 20 tills and 6 displays | 25.89 ms | 253.74 ms | 254.37 ms |

Only pair 2 slowed on both measures the watcher chose, the median and the 95th percentile.
It also failed the original maximum delay check. These readings include other server work
and leave the cost of the extra displays on the box unresolved.

**Original assessment, 1 December 2026.** Today only tills hold the box's live connection (`LIVE_STREAM_KINDS` in `apps/till/src/layout.ts`).
Handhelds and kitchen displays re-read on timers. The reason is the box's capacity, not battery. On
11 November a test with 20 open connections (A1308 jr11 "measure 6", #2786) checked four limits:
20 MB of added memory, 1 percentage point of added processor, 20 ms of summed session-check time,
and 20 ms for the server's delay before its next turn after publishing a change. The first three
passed. The last measured about 53 ms (and 56 ms in the fan-out histogram) and failed. That run was
on a Mac, not the box, and the PR says the delay "include[s] other server work, so this does not
isolate streaming as the cause". The watcher took the tills-only fallback. That measuring code was
not committed; A1761-0 rebuilt it as `apps/server/scripts/a1761/`.

**Decision (owner, 2026-12-01, option A):** every POS device gets the live connection. No battery or
plugged-in setting. If the test passes, the live connection applies to the POS device kind. If it
fails, the work stops and the result goes back to the owner; nothing invents a limit. The kitchen
display stays on timers; this decision does not cover it.

**The test (Claude's calls).**

- **Where it runs:** on the owner's box at 192.168.10.10, which the owner made available at once
  (owner, 2026-12-01: "192.168.10.10 and you can run it now"). The lane runs the build it is
  testing there and leaves the box running the release it found.
- **What runs:** the same scenario twice, once with no connections open and once with 20 simulated
  device connections. The cost is on the box, so browsers are not needed.
- **Passing:** memory, processor and session-check time stay within the first three limits. The
  delay after publishing is no more than 20 ms worse with the 20 connections than without them. The
  increase is used, not the absolute value, because #2786 could not separate streaming from other
  server work.

**Result (lane A, 2026-12-01): passed.** Run on the box (Intel i5-6400T, 4 cores, Node 26.11.1)
by `apps/server/scripts/a1761/run.sh`. The box's installed release (58fb5ef590) was left running and
untouched. The build under test, main d444016483 plus the script (the lane's note; the two reports
name commits f0b19aa093 and 2ec6cfd8bc, which a later rebase replaced), ran from source beside it on a
disposable demo venue, with the script's probe (`live-measure-probe.mjs`) loaded into the server's
process; it was not installed on the box as a release. Each scenario had 5 idle minutes and 5
minutes with a cash sale every 20 seconds. The 20 connections each used their own enrolled device
and asked for the till's types.

| Limit | Measured | Result |
| --- | ---: | --- |
| Added memory ≤ 20 MB | 10.1 MB idle; 9.2 MB during sales | pass |
| Added processor ≤ 1 percentage point | 0.12 points idle (0.29 % → 0.40 % of one core, rounded); 0.32 points during sales | pass |
| Summed session-check time for 20 checks ≤ 20 ms | 7.7 ms, worst of 200 rounds | pass |
| Delay after publishing, increase ≤ 20 ms | 11.3 ms (worst 113.0 → 124.3 ms; median 12.6 → 24.0 ms) | pass |

The box run's own report read "overall FAIL", on one row: the 20 keepalives of one 15-second round
took up to 35 ms in total, each timed from its start to the event loop's next turn, against the 20 ms
session-check limit. That row also counted the keepalive writes and any other work in those turns.
The 20 session checks were then timed on their own: 200 rounds of the real check
(`checkDeviceStillProven`) for the 20 devices, in a process of its own with no measured server running (`run.sh` with
`LIVE_MEASURE_MODE=checks`). The script now shows the keepalive row as information only. Review then
found that the box run's report judged memory and processor on the idle windows only and rounded the
delays before subtracting them (11.35 ms). The run saved each window's length but not when it began,
so the sales-window figures and the 11.3 ms come from placing the windows by the sale times in the
saved samples and passing them through the corrected report; placed that way, the idle rows come out
exactly as the box report gave them. No publication fell after either sales window's end. Each connection received 121 change messages
during its window's 15 sales.

**2027-01-02, A2796 part 3d.** The box timing above describes the December check.
Live connections and `apps/server/scripts/a1761/live-measure.ts` now use `assertDeviceStillProven`,
which also reads the device profile. On an Apple M5 Pro, `LIVE_MEASURE_MODE=checks` with
`apps/server/scripts/a1761/run.sh` took at most 15.572 ms per round of 20 devices over 200 rounds.
The first round took 3.452 ms. The 95th percentile of the remaining rounds was 5.236 ms.
The limit is 20 ms per round. We have not repeated this measurement on the box with the new check.

**It runs first, and the merge waits for it** (Claude's call, from the reviewer's question). Once
the stored types merge, the till can no longer tell which devices used to be tills. Without the
result, the counter tills would either lose their live updates or every device would get one
untested. So the data-and-server slice that merges the types starts only after the test passes. If
it fails, the merge waits for the owner's answer. It passed on 2026-12-01.

Where a handheld today re-reads on a timer to make up for having no live connection, the timer goes
once the device holds the connection. Examples are the bill re-read every few seconds while a card
payment is pending (`#startPendingReread`) and the presented-bill sheet's re-read. A timer that also
guards against a dropped connection follows what the till does today.

### 3.2 Device kinds and their names

The stored form factor becomes two values: the POS device and the kitchen display. The internal
names are the builder's call; the existing `kds` value can stay.

Dashboard names (owner, 2026-12-01):

| Kind | English | Spanish |
| --- | --- | --- |
| POS device | POS device | Dispositivo TPV |
| Kitchen display | Prep station display (unchanged) | Pantalla de estación (unchanged) |

Spanish already calls the till app "el TPV" in the dashboard's strings, and card readers are
"lector de tarjetas" or "datáfono", so "Dispositivo TPV" sits beside them without clashing.

Every screen word that names the old types follows. Two examples are the till's own words ("phone
Wi-Fi" against "till network"; "your phone's printer" against "this till's printer") and the
dashboard's device list. Where a sentence needs a word for this device, it says "this device"
("este dispositivo"), or the device's own name where one is shown.

### 3.3 Profiles stay; the starter profiles become two POS profiles

A profile keeps its name, permissions, zones, starting zone, printers, card readers and sign-out
timer. Only its form factor narrows. The starter profiles ("Counter" and "Handheld",
`DEFAULT_DEVICE_PROFILES` in `packages/layouts/src/device-profile.ts`) become two POS device profiles.
Each keeps today's permission list and timer. This is Claude's proposal; the owner raised no
objection.

Today provisioning puts both starters in the venue's one department, starting on its one zone,
Counter (`packages/provisioning/src/venue-apply.test.ts`). After the merge (owner, 2026-12-01,
agreeing to Claude's proposal):

- **Counter** stays as it is: limited to the venue's department, starting on Counter.
- **"Handheld" is renamed "Waiter"**: "Camarero" (es), "Cambrer" (ca), "Camareiro" (gl),
  "Zerbitzaria" (eu), in `packages/provisioning/src/starter-content.ts`. It is seeded **without a
  department limit**, so under §3.4 it opens on the floor with every zone showing.

**2027-01-02.** [A2796 part 2](2027-01-01-a2796-simpler-devices-and-profiles-design.md#2-one-department-per-till-profile) supersedes Waiter’s initial department and starting zone above.

**The demo venue (owner, 2026-12-01: "in the demo data, we can have a waiter POS profile for the
restaurant and bar, and a till profile for the deli").** The demo reshapes the two starters rather
than adding profiles, since profile names must be unique:

- **Waiter** is limited to the Restaurant department. That department holds the dining room,
  terrace, downstairs bar, bar seating and upstairs bar (`apps/server/scripts/demo-seed/seed-floor.ts`).
  It starts on the dining room.
- **Counter** is renamed **Deli till** and limited to the Deli department (the deli counter),
  starting on the deli counter.

The demo's "Handheld 1" device takes Waiter and its "Counter" device takes Deli till; the device
names follow the profiles (`apps/server/scripts/dev-setup.ts`). The name "Deli till" and the device
names are Claude's call. A department limit needs a starting zone: with none, the profile reads as
unlimited (`readProfileZones`, `packages/venue-service/src/profile-access.ts`). That is why the
demo's Waiter starts on the dining room rather than the floor with all zones.

The tablet's empty default permission list goes with its type. A new profile made on the dashboard
still starts with nothing ticked, as today (`draftCapabilities = []`,
`apps/dashboard/src/screens/device-profiles-screen.ts`). The default lists stay for seeding only
(Claude's call: pre-ticking 13 permissions, the cash drawer among them, would be a visible change
nobody asked for).

### 3.4 Zones and where a device opens

Both kinds already see every zone their profile allows until someone narrows the choice on the
device (`readDeviceZoneSelection`, `packages/venue-service/src/device-zone-selection.ts`). They differ
in where they open. A till opens on the device's saved starting zone, then the profile's, then its
first zone. A handheld ignores the profile's starting zone and opens on the floor
(`deviceZoneNavigation`, `apps/till/src/state/device-zones.ts`).

**Decision (Claude's proposal, uncontested by the owner):** a POS device opens on the zone saved on
the device. If none is saved, it opens on the profile's starting zone. If the profile names none, it
opens on the floor with all its zones showing. An administrator can then make a counter profile open
straight onto the bar counter and leave a waiter's profile opening on the floor.

Today the server never answers "no starting zone" while any zone is selected:
`readDeviceZoneSelection` falls back to the first selected zone
(`packages/venue-service/src/device-zone-selection.ts`), and `readProfileZones` falls back to the
first allowed zone (`profile-access.ts`). So the server's answer has to say whether the starting zone
was named by the device or the profile, or was only a fallback. Only a named one opens directly. A
profile can name a starting zone only together with a department limit (a department limit needs
one, `checkedScope`), so in practice "opens on the floor" means a profile with no department limit.

The server's choice of zone for a new counter order (`/api/default-service-zone/offers`,
`apps/server/src/till-menu-routes.ts`) uses one rule for every POS device: the selected counter
zones, starting from the device's starting zone. The handheld's use of `resolveNewOrderZone` on that
route goes. The kitchen display keeps it, and so do that function's other callers.

### 3.5 Paying

- **Card readers stay as they are.** Every profile already has a list of readers with a default. A
  device can choose another in its equipment settings, and the pay screen opens that setting when the
  reader cannot be reached. The owner asked for exactly this; it applies to every POS device
  unchanged.
- **"Whole bill" is offered on every device's pay screen**, as the redesign spec's pay screen already
  lists it first (redesign spec §7). Today only a handheld's offers it (`till-app.ts`, "Only a handheld's pay
  window offers the whole bill").
- The handheld-only refinements around a reader (closing a €0 refunded bill on the reader, naming the
  reader while a card is out, the "reader lost" path) apply to every POS device. The builder confirms
  each is safe on a counter device and raises any that is not.

### 3.6 After sending an order, every device goes back to the floor

Owner, 2026-12-01. Today a till returns to the floor and a handheld stays on the table.

### 3.7 Joining

Joining without approval happens only in dev mode (`deps.devMode`, `apps/server/src/device-api.ts`).
Such a device gets the starter "Counter" POS profile, found by a stable mark rather than by name.
Today the first till profile by name is chosen, and with two POS starters a name sort picks
differently by language: in Catalan "Mòbil" sorts before "Taulell". How the profile is marked is
the builder's call.

### 3.8 Layout follows width

Anything that only changes how the screen is laid out is decided by width, at the redesign spec's
breakpoint (about 800 pixels: menu and order side by side; narrower: the phone layout). Examples are
the top bar against the More menu, the strip of held tables, and which panels sit side by side.

The till already has several width checks that disagree: `PHONE_WIDTH` at 40rem (about 640 pixels,
`apps/till/src/widgets/chooser-styles.ts`), `min-width: 800px` in three sheets, and
`DRAFT_SIDE_BY_SIDE_MIN_WIDTH = 720` (`table-action-panel-placement.ts`). The plan lists each one.
A check that replaces a till-or-handheld branch uses the redesign's 800-pixel breakpoint. Existing
checks that mean the same thing are brought onto it, and one that means something else stays
(Claude's call).

### 3.9 Everything else: one behaviour, decided case by case, never silently

The till app has more "till or handheld?" branches than this design names. For each one the plan
finds that is neither layout nor covered above:

1. If the redesign spec describes the behaviour, the spec wins on every device.
2. Otherwise the plan lists it with both behaviours and a proposal. The watcher decides, asking the
   owner where a person would notice the difference.

No branch is resolved by quietly keeping one side.

## 4. Constraints

- **Pre-go-live:** venues are reset; no data-migration code (CLAUDE.md §3, "No backwards-compatibility
  or data-migration code until Waitron is in production"). The schema change rebuilds the core set's
  starting migration (CLAUDE.md §3, "A schema change rebuilds the set's one starting migration").
- **The kitchen display's rules are untouched:** it is a shared display, nobody signs in on it, and it
  is refused every action but its own (`profileAllows`, `device-profile.ts`).
- **The server's profile checks are unchanged:** a device's profile and the signed-in person must both
  allow an action. The guards in `apps/server/src/till-api.profile-actions.test.ts` and
  `till-api.profile-zones.test.ts` keep passing with their cases updated for the two kinds.
- **Guides:** every screen change updates its guide in English and Spanish (CLAUDE.md §3).
  `docs/developers/design-system.md` "Fixed device screens" is rewritten for one POS kind.
- **File-size caps:** `till-app.ts` (25,242 lines against a cap of 25,250 on 2026-12-01) and
  `till-shell.ts` (1,747 against 1,750) are at their caps. Every till slice removes lines before it
  adds any.
- **Generated files:** the core set's starting migration and its snapshot are rebuilt. The Spanish
  demo fixtures under `packages/country-es/test-fixtures/demo/` name `phone-portrait` and are
  regenerated.
- **Test fixtures:** about 100 test files name `phone-portrait` or `tablet-landscape`. They move to
  the POS kind, keeping every behavioural assertion. A test that pinned handheld-only behaviour now
  pins the merged behaviour, and the change is named in the PR.

## 5. Order of work

1. **The live-connection test on a real box** (§3.1). It passed on 2026-12-01, so the work below may start.
2. **Data and server:** the two kinds, starter profiles, the dashboard profile editor and its words,
   joining, the zone rule for new counter orders and where a device opens (§3.2–3.4, §3.7). These
   touch none of the screens the redesign lanes are rebuilding. Because the stored types merge here,
   the till app's live-connection check moves to the POS kind in the same slice.
3. **The till app, area by area**: floor and zones, order and send, paying, the top bar and menus.
   Each area is queued with the watcher behind the redesign slice rebuilding the same area, so the
   two never race in `till-app.ts` or `till-shell.ts`. (A1709, Counter on handhelds, has already
   landed: #4800 and #4812.)

## 6. Left to the builder

- The internal value names and how the till's local copy of the types (`apps/till/src/layout.ts`)
  follows.
- How each slice is cut, within the order above.
- The full list of branches (§3.9). The plan names every one before building.
- Whether a width check lives in the shell, the screen or a shared controller.

