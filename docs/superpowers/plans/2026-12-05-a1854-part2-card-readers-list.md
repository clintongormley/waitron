# A1854 Part 2 — Card readers: the list, matched to Devices (plan)

Status: cleared by the watcher 2026-12-06 00:54 for 2a and 2b's Other card machines box (Q1 (c), Q2 yes; Q3 with the owner, so 2b's phone rows wait for that answer); the watcher's plan read's four changes (`~/waitron-campaign/receipts/watcher-plan-reads/2026-12-06-a2.md`) are folded in below. Task 6 and the watcher's 20%-or-below battery dot (2026-12-06 02:36) ship first, on their own; Task 5 follows in its own PR once Q3 is answered. Spec:
[2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md), Part 2
(frames `r1.png`, `r1-dark.png`, `r2.png` in
`~/waitron-campaign-shared/mockups/2026-12-04-a1854-card-readers/`; the owner's answer to frame
question 5 was "Yes, as drawn (Recommended)"). Part 1 landed as #5270, #5273 and #5285. Not
fiscal; no migration; no money path, sign-in or permission change: the light review path.

**What a manager can do when this lands:** see each card reader's status as a coloured dot and a
word, a low battery marked amber, every device that uses it (with the ones that take it from their
profile marked "↳"), and when SumUp last saw it; add a reader from a button beside the page title;
on a phone, read one row per reader instead of a table that scrolls sideways; and edit "Other card
machines" in its own box whose Save no longer floats over the reader table.

## Devices has not built its half yet

The spec says Part 2's row-count threshold, "↳" note and Last seen wording "follow A1851's build
where it has landed". It has not: A1851 Parts 2–6 are `pending` in lane D's queue, and today's
Devices page has none of the three (`devices-screen.ts` always passes `searchable`, prints Last
seen with `formatRecentMinute`, and has no phone rows). So this PR builds each piece once, in its
own file under `apps/dashboard/src/widgets/`, for Devices to reuse when A1851 Part 4 is built; it
does not change the Devices page. Lane D's A1851 entry gets one line naming the three files.

## Cut: two pull requests

- **2a — the table** (Tasks 1–4): title row, toolbar threshold, columns, Used by split on the
  server, Last seen.
- **2b — Other card machines** (Task 6), with the battery dot at 20% or below. Phone rows (Task 5)
  follow in a pull request of their own once the owner answers Q3.

Each leaves `main` working on its own. 2b starts after 2a lands.

**Sizes (estimates, lines added):**

| PR | Production | Tests | Test support | Docs |
| -- | ---------- | ----- | ------------ | ---- |
| 2a | ~330 (≈150 of it moved out of `payments-screen.ts`, so ≈180 net): title-row style 30, `table-tools.ts` 15, `inherited-mark.ts` 45, day-only mode in `wt-relative-time` 40, `reader-list-columns.ts` 170, server 20, strings and API type 15 | ~330: `wt-relative-time` 110, `table-tools` 25, `inherited-mark` 40, card readers 120, server 35 | ~40 changed lines (the `deviceNames`/`deviceCount` fixtures renamed to `usedBy`) | ~25 (`shared-pieces.md`, lane D's A1851 line) |
| 2b | ~110: `phone-row.ts` 50, card readers phone columns 40, Other card machines box 20 | ~110 | none | ~10 |

## What stays until Part 5

The "Settings" heading, the tips switch, its Save bar and the Prepare-box test-accounts switch
(`payments-settings-panel.ts`) stay where they are: the spec moves tips to Venue settings in Part
5, and removing them here would leave venues with no way to turn tips on. Part 2's "The sticky Save
bar no longer floats over the reader table" is met for Other card machines (Task 6); the settings
panel's own sticky bar goes with Part 5.

## Task 1 — title row and Add a card reader (2a)

`payments-screen.ts` `render()`/`#renderReaders()`: the `<h1>` and `#renderAddReader()` share one
row, title left, button right, as Devices' m1. Devices already draws that row with its own
`.heading` rule (`devices-screen.ts:321-328`: wraps, wider gap); Staff and Purchases (`.header`),
Device profiles (`.list-heading`) and Printers (`.page-heading`, `printer-list-presentation.ts:48`,
shared there with `.agent-actions`) each hold a near copy. Task 1 moves Devices' rule to one shared
style in `apps/dashboard/src/widgets/` and puts Card readers and Devices on it; the other screens'
copies are left for a sweep (one line in the PR thread). The simulator banner follows the title
row. The `.reader-tools` wrapper above the table goes; the `.reader-tools` rule stays, because the
provider-choice dialog still uses the class. The button reads "Add a card reader"
(`payments.add_reader`, today "Add reader"; Spanish "Añadir un lector de tarjetas"). The dashboard
has no Catalan or Valencian `payments.*` strings (`strings.ts`), so every new or changed string in
this plan is English and Spanish only. When no provider is connected the link shown today in the
button's place stays (Part 3 replaces it).

Test: the heading and the button are in one row element; the button's text.

## Task 2 — tools only past eight rows (2a)

**7 Dec 2026.** The owner replaced the row threshold. See [Tables and their filters](../../../DESIGN.md#tables-and-their-filters) for the current rule.

New `apps/dashboard/src/widgets/table-tools.ts` exporting `TABLE_TOOLS_FROM_ROWS = 9` and
`showsTableTools(rowCount)` (true from 9 rows: "past about 8"). Card readers passes `searchable`,
each column's `filter` and `choosable`, and `viewKey` only when it is true. Without the tools,
`viewKey` would still bring back a saved column order and a saved sort (`wt-data-table.ts`
`#orderedColumns`, lines 1449–1455) with no control to change them; saved filters already do
nothing once a column offers no choices (`#offered`, 1841–1843).

Tests: the 8-versus-9 cut-off is tested ONCE, in `table-tools.test.ts` (8 false, 9 true). Card
readers tests only that it uses it: with 9 readers the search field, filter button and column
chooser are there, with 3 none is; a saved column order (Battery first) with 3 readers draws the
default order (fails if `viewKey` is still passed); a live update from 9 readers to 3 drops the
tools and draws the default order.

## Task 3 — columns (2a)

`payments-screen.ts` is 2,683 lines against its 2,750 cap, so the reader columns move to a new
`apps/dashboard/src/widgets/reader-list-columns.ts` (a function taking what the cells read:
statuses, provider names, the busy flag and the row-menu handlers), and grow there.

Order: Name · Provider · Status · Battery · Used by · Last seen · ⋮.

- **Provider** only while more than one card provider is connected (`this.providers`, state
  `connected`).
- **Status:** `dashboard-status-dot` (from #5285) with `readerStatusTone`, then the word; the cell
  does not wrap (`white-space: nowrap`). Tones already match the spec: Online success, Offline
  warning, Unknown/Unpaired hollow, Pairing… the spinner.
- **Battery:** "82%"; at 20% or below (2026-12-06, watcher: the box's low-battery alert's
  threshold; was "below 20"), the warning dot before it; a muted "—" when there is no reading.
- **Used by:** see Task 4. Each device in reading order: a chosen device in ordinary text, a
  profile device as a muted "↳ {name}", comma-separated, wrapping, every name shown (no "+1", no
  `title` tooltip). A muted "None" when nothing uses it. Sorted by how many use it, as today.
  Under the table, muted, only when a "↳" is shown: "↳ the device takes it from its profile."
  The mark and the note are one shared piece (see below), not drawn by Card readers itself.
- **Last seen:** from the status's `lastSeenAt` (SumUp's `last_activity`,
  `packages/payments-sumup/src/sumup-client.ts:442`; Stripe's, `packages/payments-stripe/src/card-provider.ts:254-256`),
  in the words Q1 settles; a muted "—" when there is none. Sortable by the timestamp. Two frame
  rows cannot be met with the data the page has, and are listed as differences: an Unpaired reader
  shows "—" (statuses are fetched only for active readers, `payments-screen.ts:831-832`; the frame
  shows "3 Nov"), and an Unknown reader shows "—" (SumUp did not answer, so there is no
  `lastSeenAt`; the frame shows "Yesterday").

"In use by" becomes "Used by" (`payments.reader_col_in_use_by`, EN and ES).

**The shared "↳" piece.** The dashboard has no "↳" style today (the watcher's read searched and
found none). New `apps/dashboard/src/widgets/inherited-mark.ts` exports `inheritedMark(name)`
(the muted "↳ {name}"), `inheritedNote(sentence)` (the muted note under a table, its sentence
passed in, because Devices' wording differs: "comes from the device's profile.") and the styles
both need. Card readers uses both; Devices takes them in A1851 Part 4. The muted "—" and "None"
use the dashboard's existing muted text colour token.

**The day-only Last seen words (Q1 (c)).** Built once in the shared `wt-relative-time`
(`packages/ui/src/components/wt-relative-time.ts`) as an opt-in boolean, `day-only`, with
`relativeTime(…, { dayOnly: true })` in `apps/dashboard/src/widgets/relative-time.ts`: "Now" under
a minute, "N min ago" and "N h ago" within the same calendar day (in the selected zone), then the
day alone from the previous calendar day ("Yesterday", "3 Nov", from `formatRecentDate`,
`packages/shared/src/date-time.ts:107`). No other screen changes; Devices' m1 takes the same mode in
A1851. Its "Now" and "N h ago" words come from `Intl.RelativeTimeFormat` where the runtime has them,
so no language's words are hard-coded beside the existing ones.

**Which layer tests what.**
- `wt-relative-time.test.ts` (once): the day-only words — under a minute "Now", minutes, hours,
  the midnight boundary (23:59 yesterday reads "Yesterday", not "N min ago"), "Yesterday", an
  older day ("3 Nov"), Spanish, and that the words change when the clock crosses midnight.
- `table-tools.test.ts` (once): the 8-versus-9 cut-off.
- `inherited-mark.test.ts` (once): the mark is muted and starts "↳", the note prints the sentence
  it is given.
- Card readers (`payments-screen.test.ts` or a new `reader-list-columns.test.ts`) tests only that
  it uses those pieces, plus its own cases: each status word with its dot tone; 14% shows the
  warning dot and 82% none; no battery shows "—"; Used by with one chosen and one profile device
  draws "Waiter 2" then an inherited mark for "Deli till" and the note under the table; no profile
  device, no note; nothing uses it, "None"; three devices all shown; Provider column absent with
  one connected provider and present with two; Last seen passes `day-only` to `wt-relative-time`;
  no `lastSeenAt` shows "—"; an unpaired reader shows "—".

## Task 4 — the server splits Used by (2a)

`GET /management-api/payments/readers` (`apps/server/src/payments-readers-routes.ts:52-90`)
returns `deviceNames` and `deviceCount`, counting a device that chose the reader and one taking
its profile's default together. It returns instead `usedBy: { name: string; fromProfile: boolean
}[]` (ordered by device label, then id, as today), `fromProfile` true when the device has no
`cardReaderId` of its own. `deviceNames` and `deviceCount` go: their only reader is the Card
readers list (`rg deviceNames` finds `payments-screen.ts` and the dashboard fixture
`testing/reader-settings-fixture.ts` only). `ReaderRow` (`apps/dashboard/src/api/payments-api.ts:38`)
follows.

No product code besides the Card readers columns reads the two fields: the list is also loaded by
Devices, Device profiles, `reader-setting-search.ts`, `device-profile-setting-search.ts` and
`modules-screen.ts`, none of which reads them. About 16 dashboard test fixtures set them
(`devices-screen.test.ts`, `device-profiles-screen.a11y.test.ts`, `modules-screen.disconnect.test.ts`,
`device-edit.unsaved.test.ts`, the `payments-screen.*` files and others; the implementer lists
them with `rg -l "deviceNames|deviceCount" apps/dashboard/src`); each changes `deviceNames` /
`deviceCount` to `usedBy`, a fixture change with no assertion changed, named in the PR.

Test: extend the existing list case at `apps/server/src/payments-api.test.ts:829-886`, which
already has a device taking the profile default, a device choosing the reader and an inactive
one; add a device choosing B whose profile defaults to A. A's `usedBy` lists the chosen and the
profile device with `fromProfile` false and true; B's lists the new device with false. The
existing `deviceNames` assertions change to `usedBy` (the PR's "Changed test checks").

## Task 5 — phone rows (2b)

Inside `wt-data-table`, as the Products list already draws its phone layout without changing the
table (`product-list.ts:642` measures its width; `product-list-row-parts.ts` styles the parts).
`wt-data-table` itself is not extended (3,476 lines against its 3,500 cap,
`scripts/product-file-size-limits.json:55`).

Below the dashboard's narrow width (48 rem, `dashboard-app.ts:232`; the screen measures its own
width as the Products list does, a `packages/ui` file may hold no literal breakpoint), Card readers
passes two columns instead of six: one summary cell and the pinned ⋮. The table keeps its own
loading, failed-load and empty states, its row link (`rowHref`) and row click, and its row menu, so
the row link and the ⋮ sit together exactly as they do on the wide table today. The column header
row is hidden visually (`::part(table-head)`), kept for assistive technology.

As built (2026-12-06, after review): on a phone the screen keeps the six columns and adds the summary,
hiding the six by layout (`layoutHiddenColumns`) so search, filters and sort carry across widths,
and sets `wrap-to-fit` so a long name wraps.

New `apps/dashboard/src/widgets/phone-row.ts` exports the summary cell, for Devices' m7 to reuse:
given `title`, `end` and `detail`, it draws the title bold on the left, `end` on the right, `detail`
muted 13 px under them, with the row's 12 × 16 px padding. Card readers fills it: title the name;
end the status dot and word, then " · 82%" when there is a battery reading; detail "Seen {last
seen} · {used by}" ("not used" when nothing uses it, the "↳" kept), "Seen …" left out when there is
no last seen. The "↳" note follows the rows.

The frame draws no ⋮ on a phone row, but the edit dialog has only Name, the slip switch, Cancel and
Save (`#renderEditor`), so Details, Remove and the label items exist only in the row menu: the ⋮
stays (Q3), listed as a difference beside r2.

Tests: at 390 px wide the table has the summary and ⋮ columns only, above 48 rem the six; a row's
summary for a reader with battery and a profile device, and for one used by nothing; a click on a
phone row opens its editor; the ⋮ opens the row menu without opening the editor. Pictures at 390
wide, light and dark.

## Task 6 — Other card machines in its own box (2b)

`screens/other-card-machines-panel.ts`: under the heading and intro, the rows and buttons sit in
one bordered surface box drawn with `settingsCardStyles` (`widgets/settings-card.ts:4`); **Add a
machine** at the box's bottom left and **Save** at its bottom right, inside the box and not sticky,
using `wt-form-actions`' `--wt-form-actions-in-place: true` (`packages/ui-core` `wt-form-actions.ts:100-110`),
which keeps its error text where it is today. Intro: "Card machines that don't connect to Waitron.
Staff record their payments by hand at the till." (EN and ES).

Test: Save and Add a machine are inside the box; the footer's computed `position` is not `sticky`.

## Pictures and checks

Each PR shows its screens beside r1, r1-dark and r2 (1280 and 390, light and dark) with the
differences listed. Focused tests: the changed dashboard test files, `payments-api.test.ts`'s list
cases, `scripts/english-only.test.ts` (new strings), `apps/dashboard/src/i18n/box-word.test.ts`.
Backlog: the A1854 entry's Part 2 line goes when 2b lands.

**`docs/developers/shared-pieces.md`** gains, in the PR that builds each: the title-row style,
`table-tools`, the "↳" mark and note, and `wt-relative-time`'s day-only mode (2a); `phone-row` (2b).

## Questions for the watcher

- **Q1 — Last seen words.** The frame shows "Now", "25 min ago", "Yesterday", "3 Nov". Nothing in
  the dashboard prints that: Devices and the reader's Details print a date and time
  (`formatRecentMinute`, "Today 14:05", `devices-screen.ts:1126`, `reader-details-dialog.ts:105`),
  and `relativeTime(…, { calendar: true })` prints "0 min ago", "10 h 12 min ago", and "Yesterday
  23:14" only from 24 hours on (`duration-format.ts:37-47`, `wt-relative-time.ts:164`). Options:
  (a) `relativeTime` as it is, differences listed; (b) change it for every screen, which also
  changes the Menus preview's "Published" time; (c) an opt-in day-only mode on the shared relative
  time: "Now" under a minute, "N min ago" and "N h ago" within today, then the day alone from the
  previous calendar day ("Yesterday", "3 Nov", from the existing `formatRecentDate`,
  `packages/shared/src/date-time.ts:107`), no other screen changed, Devices free to take it in
  A1851. **Recommend (c)**: the frames are owner-approved and built screens match their frames. The
  phone row writes "Seen yesterday" in lower case, as the frame does.
- **Q2 — two PRs.** 2a the table and server split, 2b phone rows and the Other card machines box.
  **Recommend yes** (each is a full CI run's worth; one PR would exceed a small item's size).
- **Q3 — a phone row keeps ⋮.** The frame draws none, but Details, Remove and the label items
  are only in the row menu today (the edit dialog has Name, the slip switch, Cancel and Save), so
  without it a phone user could not remove a reader. **Recommend:** keep the same ⋮ at each phone
  row's end, listed as a difference beside r2; Devices' m7 meets the same question in A1851.
  Answered by the owner 2026-12-06: "Keep ⋮ (Recommended)"; Task 5 was built with it.
