# A1974 · One alert per table: build plan

**What staff get** ([backlog A1974](../../backlog/till.md#a1974-one-alert-per-table-in-its-own-zone-naming-its-bill);
owner, 9 Dec: "don't show multiple alerts for the same table", "less is more"): each table appears once in
the floor list with its most urgent job; lateness reads one word in one colour everywhere ("Late 12 min" in
amber, "Forgotten 23 min" in red); a room's page shows only that room's jobs; "Check the table" offers
**Snooze 5 min** and **Checked**, and Checked clears the warning and restarts the department's full
quiet-table countdown; an alert from another bill names that bill on the order screen.

Drawings: `~/waitron-campaign-shared/mockups/2026-12-09-one-alert-per-table/` (frames `a1`–`a7`, its
`NOTES.md`). Mock-ups are never committed.

## Who builds which part of the drawings

Read on `origin/main` at 92929515b3 and on the open PRs' branches on 11 Dec, with every `file:line` rechecked
at 5f95b090a2 (which adds #5707); read, not run, except where a command is named.

| Part of the drawings | Where it stands | Left for A1974 |
| --- | --- | --- |
| The zone loop starting at All zones, one dot per page, the arrows beside the dots on every phone floor view (a1, a2, a2b at 390) | Built: A1977 (#5664) and A1987 (#5682). The owner moved the arrows to the dots line on every phone view on 10 Dec 13:49, after a2 was drawn with them at the map's sides; #5682 built that (`apps/till/src/screens/floor-zone-paging.ts:211`). | Nothing |
| The map's Key and its button (a2d) | Built with today's words: A1985 (#5688). | Its words, colours and swatches change with the map (PR 2); the Icons line comes with the list's icons (PR 3) |
| The zone list's coloured dot, Seating and Counters groups, "2 ready" (a7) | Being built: A1988 PR 2a, #5762 (lane F). | Nothing. See open question 4 on the dot's size |
| The Counter's own alert on its late order's row, no band on its list (a6) | List built (#5692, which already hides the other-zones line while the list shows, `apps/till/src/widgets/floor-bar.ts:255-264`); the late row is A1988 PR 2b, planned in #5762's plan. | Nothing |
| The floor's red refusal box (a1d) | A1976 PR 3 (lane B), after #5709. | Checked fails through the same path as Snooze, so it gets the box when the floor does |
| The unsent-order pencil on a table's corner, the "Other jobs" heading, the Demo strip, the till's text-size scale | A1975 (lane B, owner "Build it as drawn", 10 Dec 15:59), whose plan follows this one. | Only the list row's sizes, which PR 3 draws anyway; A1975 does not redo them |
| The order screen: lateness on the course heading (a3, a3b), another bill's line (a4, a4b), Check the table's line (a5, a5b) | Claimed by A1984 PR 5 ("Alerts and safe taps") in lane K's plan, committed on #5766's branch (`docs/superpowers/plans/2026-12-11-k-a1984-quieter-order.md`). | See open question 2; scope below in case it comes here |
| Checked | Not built. | PR 1 |
| One word and colour per lateness state; nothing from another zone on a room's page | Not built. | PR 2 |
| One row per table | Not built. | PR 3 |
| A Counter order sent to a table becomes that table's bill (owner, 10 Dec 15:57) | Not built. | See open question 3; scope below |

## What the code does today

- **Where the alerts come from.** The box sends each table's state: its timing band (fresh, warm, overdue,
  forgotten) with the oldest late dish's sent time and station, and its signals, among them "no order yet"
  and "quiet table" (`apps/server/src/working-order-table-state.ts`, `apps/server/src/table-warnings.ts`).
  The till ranks a table's jobs by one order (`apps/till/src/state/table-precedence.ts`, widened for the map
  in `apps/till/src/state/floor-look.ts`), which feeds the map, the list, the All zones headers, the zone
  list and the order screen's band.
- **The floor list** gives one row per job, so one table can take several rows
  (`apps/till/src/state/floor-jobs.ts`, drawn by `apps/till/src/screens/floor-job-list.ts`). A row says the
  job and its time, then the table's name, guests, amount still to pay and, for an unsent order, whose it is.
  Overdue says "Running late", forgotten "Chase the {station}".
- **The map** says "Late 10′" in a red ring for an overdue table and draws food on its way in a thin amber
  ring (`packages/ui/src/floor-ring.ts`). The NOTES record that a forgotten table shows no words;
  I did not run that.
- **The line under a room** names another zone's most urgent job, on a phone's map and list alike
  (`floorOtherZone`, `apps/till/src/widgets/floor-bar.ts`, drawn through the floor screen's
  `otherZoneLine`).
- **The order screen** draws a band in the table's colour with its top job, a second band for Check the
  table with Snooze, and a pop-up ("Forgotten order") on opening
  (`apps/till/src/widgets/table-status.ts`). Both read every bill of the party, which is why a forgotten
  dish on Bill 2 shows on Bill 1 without naming it. The order screen has no per-course lateness today: no
  band or threshold reaches its course headings.
- **Snooze** posts `/api/tables/:id/warnings/:kind/snooze` with the deadline the till showed; the box acts
  only if that warning is still the one due, and hides it for 5 minutes (`apps/server/src/table-warnings.ts`,
  route in `apps/server/src/till-table-routes.ts`). Snooze is offered on the list row, on a table card's chip
  (the card grid a tablet shows in List), in the floor table menu's band and in the order screen's band.
  _2026-12-12: the whole till never draws that card grid, at any width; there the warning is a row in the
  jobs list. Removing the grid is in [A1974's backlog entry](../../backlog/till.md#a1974-one-alert-per-table-in-its-own-zone-naming-its-bill)._

## Checked needs a request, not a migration

A party already stores when it was last active for the quiet-table countdown (`quiet_activity_at`,
`packages/db/src/schema/parties.ts:40`); serving and asking for the bill move it forward. The countdown runs
from the latest of that time, the last order, the last fire and the last payment, plus the department's
quiet minutes. Setting it to the moment of the check restarts the full countdown, so Checked needs one new
request beside Snooze's and no new column. Nothing else reads that column (searched with
`rg -n "quietActivityAt|quiet_activity_at" apps packages`). Checked is offered on Check the table only;
Take the order keeps Snooze alone, as drawn.

## Room in each file touched

Product files hold 1,000 lines unless `scripts/product-file-size-limits.json` names a cap; translation files
and guides are not counted. Measured with `wc -l` on 92929515b3 and again on 5f95b090a2, with the same counts.

| File | Lines / cap | Note |
| --- | --- | --- |
| `apps/till/src/screens/till-floor-screen.ts` | 1364 / 1364 | **No room.** Change lines in place, or move code out first. #5762 and #5734 also change it |
| `apps/till/src/till-app.ts` | 13470 / 13493 | 23 lines on main, but open #5762 adds 8 net and #5709 10 net, leaving 5 |
| `apps/till/src/screens/till-table-order-screen.ts` | 3795 / 3889 | Only touched by the order-screen part |
| `packages/ui/src/components/wt-floor-map.ts` | 1228 / 1250 | Not expected to change |
| `apps/till/src/api/floor-api.ts` | 894 / 1000 | |
| `apps/till/src/screens/floor-job-list.ts` | 711 / 1000 | |
| `apps/till/src/widgets/floor-bar.ts` | 660 / 1000 | Shrinks in PR 2. #5762 also changes it |
| `apps/till/src/screens/floor-overview.ts` | 162 / 1000 | PR 2. #5762 also changes it |
| `apps/server/src/till-table-routes.ts` | 699 / 1000 | |
| `packages/ui/src/floor-map-caption.ts` | 588 / 1000 | Only if PR 2's diamond check fails |
| `apps/till/src/state/floor-look.ts` | 547 / 1000 | |
| `apps/server/src/working-order-table-state.ts` | 525 / 1000 | |
| `apps/till/src/widgets/floor-bar-styles.ts` | 406 / 1000 | |
| `apps/till/src/widgets/table-status.ts` | 318 / 1000 | #5709 also changes it |
| `apps/till/src/widgets/floor-key.ts` | 203 / 1000 | |
| `apps/till/src/widgets/step-chip.ts` | 199 / 1000 | |
| `packages/ui/src/floor-ring.ts` | 157 / 1000 | |
| `apps/server/src/table-warnings.ts` | 140 / 1000 | |
| `apps/till/src/state/floor-jobs.ts` | 125 / 1000 | |
| `apps/till/src/state/floor-key.ts` | 55 / 1000 | |

Open #5762, #5734 and #5766 all change `apps/server/src/guide/en/table-service.md` and
`apps/server/src/guide/es/table-service.md`, which Task 5 edits.

## The cut

1. **PR 1 · Checked** (~110 product lines, ~150 test lines). Detailed below.
2. **PR 2 · One word and one colour per lateness state, on the map, the list, the Key and the All zones
   headers; nothing from another zone on a room's page** (~130 added, ~70 removed).
3. **PR 3 · One row per table** (~160 product lines), with the late course's name from the box and the
   Key's Icons line.

PR 1 stands alone. PR 3 follows PR 2 (its rows use PR 2's words). Each leaves main working and gives staff
something they can use. The order-screen part and the Counter-to-table change are scoped at the end, pending
open questions 2 and 3.

---

## PR 1 · Checked

Staff who have checked on a quiet table press **Checked**: the warning goes and does not come back until
the department's full quiet time has passed again. Offered wherever Snooze 5 min is offered for Check the
table today: the floor list row, the floor table menu's band and the order screen's band; the table card's
chip waits on open question 5.

**Current design**

- `a1` (D2's row: Check the table, then Snooze 5 min and Checked on a second line, left-aligned under the
  words, 44 px buttons), `a1b` (after Checked: the warning gone, the row shows the table's next job), `a1c`
  (after Snooze, the same look). NOTES "The frames" and the rule line "Check the table has two answers". The
  owner approved this look on 10 Dec 15:59, answering "Build it as drawn" on A1975's redraw, whose
  `compare/floor-04-list.png` (`~/waitron-campaign-shared/mockups/2026-12-09-calmer-phone-till/`) shows `f4`,
  the same picture as `a1`. The 9 Dec 21:50 answers settled the four questions only, not the pictures (the
  watcher's correction to its 21:50 note).
- `a5` / `a5b` for the order screen's band: the same two buttons on a second line under "Check the table",
  and nothing after Checked. Shown to the owner only on 9 Dec 21:45 (picture 5); not yet approved (open
  question 1). The band itself is today's, which A1984 PR 5 replaces with the line under the title (A1984
  spec §2, approved 9 Dec).
- The owner's words for Checked: 9 Dec, "if you check and they don't want anything, there is nothing to say
  'ok, reset the countdown'" (backlog A1974).
- Set aside: none for this PR (A1974 NOTES "Current design" lists the older floor drawings it sets aside).

**Pieces used**

| Thing on screen | Piece that draws it |
| --- | --- |
| The row and its words | `row()` in `apps/till/src/screens/floor-job-list.ts` |
| Snooze 5 min and Checked on the row | `action()` in the same file (`wt-button variant="secondary"`, default size, 44 px) |
| The order screen's and the floor table menu's band, with its buttons | `warningStrip` in `apps/till/src/widgets/table-status.ts` (`till-table-warning-band`; the floor table menu draws it through `tableWarningBand`, `apps/till/src/widgets/floor-table-menu.ts:149`) |
| A failed Checked | the same refusal path as Snooze (`tableWarningError`, `apps/till/src/state/refusal-errors.ts`), drawn as the floor draws it until A1976 PR 3 |
| The words | the till's translations (`apps/till/src/i18n/strings.ts`; Catalan and Valencian in `apps/till/src/i18n/strings/floor.ts`) |

No new piece. Search run: `rg -n "snooze|Snooze" apps/till/src --glob '!*.test.ts'`, which lists every place
Snooze 5 min is offered.

**Words.** "Checked" / "Revisada" (NOTES "Words": "Hecho" already names Done on the order screen). Catalan
and Valencian "Revisada", for lane H (C125) to confirm. The guide's Check the table section, English and
Spanish, gains one sentence: Checked when you have seen the guests, and the warning returns after the full
quiet time. Where it says Checked is offered follows open question 5's outcome (with or without the table
card).

### Task 1 · The box: Checked restarts the quiet countdown

Failing tests first (`pnpm --filter @waitron/server exec vitest run <files>`; read the `Tests` count):

1. `apps/server/src/table-signals.test.ts`, in `describe("Check the table")`: a party ordered at 20:00 with
   10 quiet minutes shows Check the table due 20:10; at 20:25 Checked with that deadline; the warning is
   absent at 20:30 (the moment Snooze would bring it back: this is what tells Checked from Snooze), still
   absent at 20:34:59.999, and back at 20:35:00 with that deadline.
2. Same file: Checked with a deadline that is no longer the one due changes nothing (the warning is still
   there).
3. Same file: on two joined tables (the existing "shares … Snooze across joined tables" case), Checked on one
   clears both and both return together.
4. Same file: Checked after an earlier Snooze. Ordered 20:00, 10 quiet minutes; Snooze at 20:12 hides it
   until 20:17; at 20:18 Checked with deadline 20:17; absent at 20:27:59.999, back at 20:28:00 with that
   deadline. The leftover snooze end does no harm because a snooze ends at most 5 minutes ahead and the
   shortest quiet setting is 10 minutes (the larger of the two wins, `apps/server/src/table-warnings.ts:78-92`;
   settings, `packages/shared/src/table-signals.ts:2`).
5. Same file: Checked never moves the party's quiet activity time backwards: with the stored time later
   than the moment of Checked, it stays as it was. The route's "still the warning due" check already refuses
   every such case, so this test calls the step that moves the time directly; otherwise deleting the "never
   backwards" part would leave it green.
6. `apps/server/src/till-api.table-warnings.test.ts`: the request answers 204 and the floor read loses the
   warning; a deadline it cannot read is refused as the Snooze case there is.
7. `apps/server/src/till-api.profile-actions.test.ts`: the new request needs the right to take orders (one
   `ordering(…)` row). `apps/server/src/till-api.profile-zones.test.ts`: a row in its table of routes and the
   refusal for a table outside the device's zones.

Then: a function beside `snoozeTableWarning` in `apps/server/src/table-warnings.ts`, sharing its "is this
still the warning due" check, that moves the party's quiet activity time to now (never backwards); and
`POST /api/tables/:id/warnings/quiet_table/checked` beside the Snooze route in
`apps/server/src/till-table-routes.ts`, with the same session right, zone check and body.

Then run the tests that walk every route and add the new one where a list names routes:
`till-api.disk-full-gate.test.ts`, `till-api.session-person.test.ts`, `boot.mirror-surface.test.ts`,
`peer-route-limits.test.ts`.

### Task 2 · The till: the request and the app's answer

Failing tests first (`pnpm --filter @waitron/till exec vitest run <files>`):

1. `apps/till/src/api/client.test.ts`: the new call posts to the path above with the party and the shown
   deadline.
2. `apps/till/src/till-app-table-warnings.test.ts`: pressing Checked on a quiet table's row sends Checked
   once with the table, party and deadline, reads the floor again, and the row is gone; the refusal cases
   that exist for Snooze run for Checked too (an `it.each` over both answers), each saying the same as
   Snooze's and reading the floor again.

Then: the call in `apps/till/src/api/floor-api.ts`; the warning event carries which answer was pressed, and
the app's existing Snooze handler sends Snooze or Checked by it (two or three lines; `till-app.ts` has 5 left
once #5762 and #5709 land).

### Task 3 · The floor list row: two answers under the words

Failing tests first:

1. `apps/till/src/screens/till-floor-screen.job-list.test.ts` (browser), at 390 px: a quiet table's row
   shows Snooze 5 min, then Checked; both sit below the row's words, their left edges level with the words',
   each at least 44 px tall; with the box offline both are disabled. Pressing each sends the warning event
   with its answer.
2. Take the order's row shows Snooze 5 min alone, where a row's single button sits today: at the row's end,
   as Fire and Pay do (no drawing shows this row; the test pins it so moving Check the table's buttons does
   not move this one).
3. The same rows at 1024 px in the till's jobs column keep the same layout.

Then: `apps/till/src/screens/floor-job-list.ts` draws both buttons on the row's second line; the floor
screen passes the answer through its existing Snooze callback **without adding a line to
`till-floor-screen.ts`** (at its cap).

### Task 4 · The order screen's band and the floor table menu

Failing tests first:

1. `apps/till/src/screens/till-table-order-screen.table-menu.test.ts` and
   `apps/till/src/widgets/table-details-sheet.actions.test.ts`: on a quiet table the band shows Snooze 5 min
   and Checked on a second line under its words, and Checked sends the warning event with its answer; Take
   the order's band shows Snooze alone.
2. `apps/till/src/widgets/table-details-sheet.a11y.test.ts`: the band with both buttons passes in both
   themes.

Then: `warningStrip` in `apps/till/src/widgets/table-status.ts` (the band's buttons move from its right end
to a second line, as `a5` draws). Checked is the shared `wt-button` (`variant="secondary"`, as the list row's
`action()` draws it), not another hand-made `<button>` like today's Snooze
(`apps/till/src/widgets/table-status.ts:140-156`); Snooze moves to `wt-button` too unless that changes more
than its tests' selector, and the PR says why if it stays.

### Task 5 · Words, guide and pictures

Add the words above; add the guide sentence to `apps/server/src/guide/en/table-service.md` and
`apps/server/src/guide/es/table-service.md` (section `{#quiet-table}`); run
`apps/server/src/guide-content.test.ts`, `scripts/guide-links.test.ts`, `scripts/english-only.test.ts` and
`apps/till/src/i18n/help-strings.test.ts`. Update the A1974 backlog entry: Checked done, and the order-screen
points (lateness on the course, another bill's line, Check the table's line) moved to lane K's A1984 PR 5
and its box read, as open question 2 settles.

**Test checks known to change, and why.** `till-app-table-warnings.test.ts` (new answer; its helper takes
the row's first button, which stays Snooze); `till-floor-screen.a11y.test.ts` and
`table-details-sheet.a11y.test.ts` (a second button); `till-floor-screen.steps.test.ts` if it counts the
row's buttons; `till-api.profile-actions.test.ts` and `till-api.profile-zones.test.ts` (one more route);
any route-walking test above that lists routes by name.

**Pictures** (to lane P, then the owner): D2's row before Checked, after Checked and after Snooze, at 390
and 1024, English and Spanish, light and dark, beside `a1`, `a1b`, `a1c`. Tell lane P these will differ from
`a1`, `a1b` and `a1c` everywhere except the two buttons: those frames are drawn with PR 2's words and colours
and PR 3's one row per table, which PR 1 does not build; the order screen's band with both
buttons at 390 (both languages and themes) beside `a5`; the floor table menu's band at 390.

**Review weight.** A new route behind a permission and zone check: the full ceremony (per-task reviews and
the full `/finish-branch` wave).

**Design rule change:** "Check the table has two answers, Snooze 5 min and Checked, on a second line under
its words, 44 px buttons. Checked clears the warning and restarts the department's full quiet-table
countdown." (NOTES rule line.)

---

## PR 2 · One word and one colour per lateness state; only this zone's jobs (~130 added, ~70 removed)

_2026-12-12, as built, where this section is out of date. The owner answered open question 7 ("Yes, the
line goes"): `floorOtherZone` goes whole, the Counter's ready notice with it; the zone list, All zones and the
Counter's own screen still show ready orders. The diamond D5 does not spill at 390 or 360, so no caption
changes. The floor and the All zones list also show late Counter orders now, and they take the same words.
`till-app-table-service.test.ts`, `till-app-floor-job-list.test.ts`, `found-bill-reopen.test.ts` and
`wt-floor-map.compact.test.ts` needed no change. Three files missing from the list below do:
`apps/till/src/widgets/table-status.test.ts` and `till-floor-screen.steps.test.ts` ("ago" goes from Check the
table's time), and `packages/ui/src/components/wt-floor-map.test.ts` (a late table's pulse is amber)._

**Scope.**

- **Words.** Late reads "Late" / "Retraso" and Forgotten "Forgotten" / "Olvidado" on the map, the list, the
  All zones headers and the zone list's spoken words; "Running late", "Chase the {station}" and the Spanish
  "Olvidada" go. A lateness label and Check the table's time say how long ("Late 12 min", "Check the table ·
  14 min") through the shared `formatDayLength`; every other job keeps "ago" ("Food on its way · 9 min
  ago"). A small map table says "Late 12′", "Forgotten 23′"; a forgotten table shows its words. The signal
  chips (table details sheet) use the same words.
- **Colours.** A late table's ring turns amber; food on its way's thin ring and its row's edge and time turn
  grey; forgotten stays red. The chips' Late tone turns amber. (12 Dec: the
  chip for food on its way says the list's words in grey, not "Waiting" in amber.)
- **The Key** (same PR, watcher 9 Dec 22:21): its Late, Forgotten and Food on its way rows take the map's
  words, rings and colours; only Free keeps the 1 px grey edge; "Ocupada, sin tareas"; 44 px rows with 14 px
  words; lines between rows full width (NOTES, lane P read 5). The Key's grouping is not changed (owner, 10
  Dec 15:46: still under discussion).
- **Only this zone's jobs.** The line under a room's map and list that names another zone's job goes, with
  nothing in its place (owner, 9 Dec 21:50, "It goes"). A1988 §3 removes the same line on a Counter, which
  hides it today only while its list shows; with the line's code gone, no Counter screen draws it. The same
  code draws two more things that go with it:
  - the line at the top of the till's jobs column at 1024 (`till-floor-screen.ts:1305` passes it to
    `floorColumns`, `apps/till/src/screens/floor-overview.ts:55-64`);
  - the table floor's notice that a Counter has orders ready (its name and how many), drawn by the same
    function when no other zone has a job (`apps/till/src/widgets/floor-bar.ts:586-596`). Without it, the
    table floor says a Counter has orders ready only inside the zone menu, on that Counter's row
    (`floor-bar.ts:477-479`). The owner's "It goes" answered the question about another zone's job only, so
    losing this notice is open question 7, answered before PR 2 is built.
- **A caption stays inside its shape.** First draw the diamond D5 with "Food on its way · 6 min ago" at 390
  and 360 on main (A1991, #5718, changed small tables' captions on 10 Dec); change the caption only if it
  still spills.
- Catalan and Valencian copies of every key whose English changes change with it (proposed "Retard",
  "Oblidat"; lane H to confirm). Both guides' floor sections.

**Order of work.** Words and times in `apps/till/src/state/floor-look.ts` with failing cases in
`floor-look.test.ts`; rings in `packages/ui/src/floor-ring.ts` (`floor-ring.test.ts` first); list colours in
`floor-job-list.ts`; the Key (`apps/till/src/state/floor-key.ts`, `apps/till/src/widgets/floor-key.ts`);
removing `floorOtherZone` (only its other-zone part if open question 7 keeps the Counter notice) and its
styles from `floor-bar.ts` and `floor-bar-styles.ts`, the floor screen's
`otherZoneLine` (in place, no new line in `till-floor-screen.ts`) and `floorColumns`' slot for it and its
styles in `apps/till/src/screens/floor-overview.ts`; guides.

**Current design.** `a2` (map: late amber, forgotten red with its words, food on its way grey, no line under
the map; its side arrows are replaced by #5682's), `a2b` at 1024 (All zones headers "Forgotten 23 min",
"Late 11 min"), `a2d` (the Key), `a1` (list colours). Owner 9 Dec 21:50 (questions 1 and 3: "It goes",
"Grey"); 10 Dec 15:57 ("the key is fine too"); the pictures themselves are not yet approved (open
question 1). NOTES rule lines "Lateness, one word and one colour
everywhere", "How long ago gains one more exception", "Food on its way is grey", "A map caption never leaves
its shape", "One zone chosen: nothing from another zone", the Key lines. Set aside: `till/ag` frame 1's and
`floor-plan.html#phone`'s line under the map; `a2c`.

**Pieces used.** Map words: `floorJob` / `kindCue` (`floor-look.ts`) through `wt-floor-map`'s captions
(`packages/ui/src/floor-map-caption.ts`). Rings: `renderFloorRing` (`packages/ui/src/floor-ring.ts`), which
also draws `wt-table-token`'s ring (`packages/ui/src/components/wt-table-token.ts`), so unplaced tables
change with the map. Length of time: `formatDayLength` (`packages/shared/src/duration-format.ts`). Short
minutes: `floor.cue_minutes`. List edge and time colour: `floor-job-list.ts`'s row colour. All zones header:
`zoneMark` (`floor-bar.ts`, `wt-lozenge` tint). The Key: `till-floor-key`. Chips: `signalChips`
(`apps/till/src/widgets/signal-chips.ts`). No new piece; the one new format is the length-of-time label,
already a `Design rule change:` line in NOTES.

**Test checks known to change, and why.** `floor-look.test.ts` (words and times);
`packages/ui/src/floor-ring.test.ts`, `wt-table-token.test.ts`, `wt-table-token.a11y.test.ts`,
`till-floor-screen.precedence.test.ts` ("rings an overdue card in red": now amber); `wt-floor-map.compact.test.ts`
(words); `apps/till/src/state/floor-key.test.ts`, `widgets/floor-key.test.ts`, `widgets/floor-key.a11y.test.ts`,
`till-floor-screen.key.test.ts` (labels, swatches, row height); `till-floor-screen.zone-cues.test.ts`,
`till-floor-screen.map.test.ts`, `till-app-device-zones.test.ts`, `till-app-table-service.test.ts`,
`till-app-floor-job-list.test.ts`, `found-bill-reopen.test.ts` (they read the other-zone line);
`till-floor-screen.signals.test.ts`, `table-details-sheet.test.ts` (chip words and tone). `packages/ui` is
mutation-tested at 90: run `pnpm --filter @waitron/ui mutation` on `floor-ring.ts` if its tests change.

**Pictures.** `a2` at 390 and 360 and 1024, `a2b` at 1024, `a2d` at 390 and 1024, the phone list's colours,
a room with another zone's alert (no line under its map or list, nothing at the top of the 1024 jobs
column), a room while a Counter has orders ready (as open question 7 decides); both languages and themes.

**Review weight.** Light path (no risk trigger): per-task reviews skipped, `/finish-branch` as usual.

---

## PR 3 · One row per table (~160 product lines)

**Scope.** Each table (a joined party once) has one row in Other jobs: its name, its most urgent job by the
map's order (two of the same rank: the one waiting longest), and its other jobs as small grey icons at the
row's end. No guests, amount, bill, person's name or zone, with one zone or with All zones. A late or
forgotten row names its course ("Mains · Late 12 min"); a table with dishes to collect keeps its row under To
collect, by station (6 Dec rule), and its Other jobs row shows its next job. The row keeps one height with or
without an icon. Only the row's own job keeps its button (Fire, Pay, Cleared, Snooze and Checked, Move the
delivery, Move the booking). Row words 14 px, names 16 px (A1975's scale, drawn here so A1975 does not redo
it). The Key gains its Icons line (Held, Not sent). Applies to the phone list, All zones and the till's jobs
column.

**The course name needs the box.** The table's state names the late dish's station, not its course. Add the
waiting dish's course name, as the order screen names that course, to the table state the box sends (an
additive field in `apps/server/src/working-order-table-state.ts` and its till type in
`apps/till/src/api/floor-api.ts`). With no course, the row says "Late 12 min" alone.

**Order of work.** Box field with a failing case in `apps/server/src/table-signals.test.ts` or the table-state
tests; `floorJobs` (`apps/till/src/state/floor-jobs.ts`, `floor-jobs.test.ts` first: one entry per table, its
top job and the rest as marks); the row (`floor-job-list.ts`, `till-floor-screen.job-list.test.ts` first,
including row height with and without an icon); the Key's Icons line (`floor-key.test.ts`); guides.

**Approvals (watcher, 14 Dec 10:14, from `~/waitron-campaign-shared/desk/done/`).** `a2b` and `a2d`'s Icons line:
`20261212-0150-b-a1974-pr2-drawings.md`, owner 12 Dec 12:07, "Yes, the line goes (Recommended)" (build as drawn),
and `20261209-2313-b-a1974-redraws.md`, owner 10 Dec 15:57, "the key is fine too". `a1`: the same 10 Dec question
("Build it as drawn?"), and A1975's redraws, owner 10 Dec 15:59, "1" (Build it as drawn).

**Current design.** `a1`, `a1b` (list), `a2b` at 390 (All zones list) and 1024 (the jobs column), `a2d`'s
Icons line. Owner 9 Dec 21:50 (question 2, "Bare icon + key line"); 10 Dec 15:57; A1975's `f4` (same file as
`a1`) 10 Dec 15:59. NOTES rule lines "Floor jobs list: one row per table", "No zone on a row", "To collect
stays its own section", "A list row keeps one height". Set aside: `till/aa`'s "Rows are jobs, not tables, so
one table can appear twice".

**Pieces used.** Row: `row()` (`floor-job-list.ts`), its edge from the row colour. Marks: the floor's cue
icons `FLOOR_CUE_ICONS` (`packages/ui/src/floor-chips.ts`), bare, muted. "1 table seated…", "1 table free":
`tableCount()` (`wt-disclosure`). The Key: `till-floor-key`, one more group. No new piece.

**Test checks known to change, and why.** `floor-jobs.test.ts` (one entry per table, not per job);
`till-floor-screen.job-list.test.ts`, `till-floor-screen.ready-jobs.test.ts`, `till-app-floor-job-list.test.ts`,
`till-app-drafts.test.ts`, `till-app-meal-end.test.ts`, `till-floor-screen.refresh.test.ts`,
`till-floor-screen.a11y.test.ts`, `till-app-device-zones.test.ts` (they find rows by job, or read the details
line or zone name); the Key tests (one more group).

**Pictures.** `a1`, `a1b` at 390 and 1024, `a2b` at 390 and 1024, the Key with its Icons line; both languages
and themes.

**Review weight.** The box sends a new field to the till: a change to the box–till contract, so the full
ceremony.

---

## The order screen (A1984 §2), if it comes to A1974

Lateness on the course it is about ("Mains · Late 12 min" amber, "Forgotten 23 min" red, beside Serve all),
another bill's alert as one line under the title that opens that bill ("Bill 2 · Drinks · Forgotten 16 min
›"), Check the table as one line under the title with Snooze 5 min and Checked; the two bands and the pop-up
go. It needs, from the box, each open bill's late courses with their band and sent time. The lateness
thresholds are set per kitchen station on the box (`apps/server/src/working-order-table-state.ts:229-232`),
and the order screen's course data carries no lateness state; only the pass board's items do
(`apps/till/src/api/kitchen-api.ts:330-332`). So it is two PRs: the box's read (~120 lines, a box–till
contract change, full ceremony) and the screen (~150). Frames `a3`, `a3b`, `a4`, `a4b`, `a5`, `a5b`; A1984 boards `b1` frames 1 and 3, `b3`
frame 12, `b6`. Pieces: A1984's course heading (`wt-course-heading`) and the alert line A1984 PR 5 draws,
replacing `till-table-warning-band` and `till-table-status`.

## A Counter order sent to a table (owner, 10 Dec 15:57), if it comes to A1974

The transfer's destination table picker attaches the bill to that table: a free table gets a new party, a
seated one adds the bill to its party; the bill keeps its payments, and a paid bill shows as paid with food
still to serve, its receipt kept and nothing left to pay. These orders then use the floor's ordinary kitchen
states, and the Key's "Or dishes to deliver" note on Not sent goes once this works. Today accepting a
transfer sets the bill's delivery table (`packages/venue-service/src/department-transfers.ts:411-414`) and
refuses a bill that already has a party (`department_transfer.structure_unsupported`, the same file,
386-387); deliveries feed the map's "delivery" state, the floor's Move delivery, Find a bill and the
handover return (`rg -n "deliveryTableId|delivery_table_id"` lists them). Changing how bills move is a risk
trigger: the full ceremony and two run-it reads. Rough size ~250 product lines, before deciding what happens
to deliveries already open when it ships.

## Open questions

1. **Which pictures still need the owner's approval.** PR 1's floor-list look is approved: on 10 Dec 15:59
   the owner answered "Build it as drawn" on A1975's redraw, whose `compare/floor-04-list.png` shows `f4`,
   the same picture as `a1`. The 9 Dec 21:50 answers settled the four questions, not the pictures: the
   watcher's correction to its 21:50 note says the pictures come back to the owner. On 10 Dec 15:57 the owner
   approved the zone chooser and found the Key's look fine, with its groupings and words still under
   discussion (15:46). Still not approved: `a5`, the order screen's Check
   the table line with Snooze 5 min and Checked, shown only once (9 Dec 21:45, picture 5); and PR 2's map
   (`a2`), Key (`a2d`) and All zones (`a2b`) pictures. Recommend: PR 1 goes ahead on the 15:59 approval;
   `a5` goes to the owner beside PR 1's picture of the order screen's band with both buttons; PR 2's map,
   Key and All zones pictures go to the owner before PR 2 is built.
2. **Who builds the order screen's alerts.** Lane K's A1984 plan (PR 5, on #5766's branch) claims them. Recommend:
   lane K builds them, using PR 1's Checked and PR 2's words, and A1974 plans no order-screen work. Tell lane
   K two things. First, PR 5 also needs the box to send each course's lateness: the thresholds are set per
   kitchen station on the box (`apps/server/src/working-order-table-state.ts:229-232`), and the order
   screen's course data carries no lateness state, only the pass board's items do
   (`apps/till/src/api/kitchen-api.ts:330-332`). That box read is its own PR with the full review, since it
   changes what the box sends the till. Second, A1974's wording replaces A1984 spec §2's example ("Bill 2 ·
   Drinks · Forgotten 16 min", not "Bill 2 · Drinks forgotten 12 min",
   `docs/superpowers/specs/2026-12-09-phone-order-screen-quieter-design.md:108-109`). Task 5's backlog
   update records that these points moved to lane K.
3. **The Counter-to-table change.** It is about how bills move, not alerts, and carries a risk trigger.
   Recommend: no new item; rewrite the parked entry "Counter delivery to a table" in `docs/backlog/till.md`
   with the scope above (it already records the owner's 1 Dec decision that the transfer's table picker
   stays, which the 10 Dec answer builds on), built after PR 3. The Key's "Or dishes to deliver" note stays
   until that change lands and goes with it.
4. **The zone list's dot size in #5762.** It draws the dot at `--wt-space-2` (8 px,
   `apps/till/src/widgets/floor-zone-dot.ts` on `feat/f-a1988-1-counter-zones`); the owner asked for bigger
   dots and a7 draws 12 px (9 Dec 21:50, "accept, but make the dots bigger"). Recommend: the watcher tells
   lane F to draw 12 px in #5762.
5. **Checked on the table card's chip** (the card grid a tablet shows in List, `apps/till/src/screens/floor-list-cards.ts:303-315`),
   which has no drawing. Recommend: yes, beside Snooze, in PR 1, with a picture to lane P, since the owner's
   words apply wherever Snooze is offered.
6. **A due booking on a seated table** has its own row with Move the booking today. With one row per table it
   becomes a grey icon whenever a higher job is on the table, and its button goes with it. The approved rule
   is "one row per table, never two" (NOTES; approved with A1975's frames, 10 Dec 15:59, "Build it as
   drawn"), so only the owner can make an exception. Recommend: ask the owner, with a picture of a seated
   table whose booking is due drawn both ways (the booking as an icon on the table's row, and as a row of
   its own); PR 3 builds the approved rule unless the owner chooses otherwise.
   **Answered (owner, 14 Dec 10:44, `~/waitron-campaign-shared/desk/done/20261214-0910-b-a1974-q6-booking-row.md`): "Own
   row, Move button"** — the owner's exception to one row per table: a due booking on a seated table keeps its own row
   with Move the booking, below every other job (frame `q6b`). PR 3 builds it (`dueBookingKeepsItsRow`).
7. **The table floor's notice that a Counter has orders ready.** Removing the other-zone line in PR 2 also
   removes the line naming a Counter and how many of its orders are ready, under a room's map and list
   and at the top of the 1024 jobs column
   (`apps/till/src/widgets/floor-bar.ts:586-596`); after that, the table floor says so only inside the zone
   menu, on the Counter's row. The owner's "It goes" (9 Dec 21:50) answered the question about another
   zone's job only. Recommend: it goes too, since the NOTES rule "One zone chosen: nothing from another
   zone" covers it and the zone list's "2 ready" (`a7`, approved 10 Dec 15:46) still says it; the owner
   sees PR 2's picture of a room while a Counter has orders ready before PR 2 is built.

## Where the drawings or answers and the code disagree

- `a2` draws the zone arrows at the map's sides; main draws them beside the dots on every phone view
  (`apps/till/src/screens/floor-zone-paging.ts:211`), as the owner asked on 10 Dec 13:49. The drawing is out
  of date; nothing to build.
- NOTES "Pieces used" says the Key exists only on A1985's branch; it is on main (#5688,
  `apps/till/src/widgets/floor-key.ts`), with Late as "Overdue" in a red ring and food on its way as
  "Waiting" in amber (`apps/till/src/state/floor-key.ts:41-50`), as the watcher expected (9 Dec 22:21).
- The owner's "separate blue Counter delivery entry" in the Key is not a row of its own on main: it is the
  note "Or dishes to deliver" under the blue Not sent row, which also stands for deliveries
  (`apps/till/src/state/floor-key.ts:22-27`).
- NOTES "How the Counter chooses its alerts today" (read at 1e3472743d) has the Counter drawing the
  other-zones line; main skips it while the Counter's list is on screen
  (`apps/till/src/widgets/floor-bar.ts:255-264`).
- #5762 draws the zone list's dot at 8 px against a7's approved 12 px (question 4).
- A1984 spec §2's example wording for another bill's line differs from A1974's (question 2).
