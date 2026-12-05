# A1854 Part 2 — Card readers: the list, matched to Devices (plan)

Status: written for the watcher's approval. Spec:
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
- **2b — phone rows and Other card machines** (Tasks 5–6).

Each leaves `main` working on its own. 2b starts after 2a lands.

## What stays until Part 5

The "Settings" heading, the tips switch, its Save bar and the Prepare-box test-accounts switch
(`payments-settings-panel.ts`) stay where they are: the spec moves tips to Venue settings in Part
5, and removing them here would leave venues with no way to turn tips on. Part 2's "The sticky Save
bar no longer floats over the reader table" is met for Other card machines (Task 6); the settings
panel's own sticky bar goes with Part 5.

## Task 1 — title row and Add a card reader (2a)

`payments-screen.ts` `render()`/`#renderReaders()`: the `<h1>` and `#renderAddReader()` share one
row, the title on the left and the button on the right, using the Printers page's
`.page-heading` rule (`screens/printer-list-presentation.ts:48-60`) — move that rule to a shared
style both screens import rather than copying it. The simulator banner follows the title row. The
`.reader-tools` box above the table goes. The button reads "Add a card reader"
(`payments.add_reader`, today "Add reader"; Spanish "Añadir un lector de tarjetas", Catalan
following the dashboard's existing Catalan for the same words — the implementer reads
`apps/dashboard/src/i18n/strings/*` for the house terms). When no provider is connected the link
shown today in the button's place stays (Part 3 replaces it).

Test: the heading and the button are in one row element; the button's text.

## Task 2 — tools only past eight rows (2a)

New `apps/dashboard/src/widgets/table-tools.ts` exporting `TABLE_TOOLS_FROM_ROWS = 9` and
`showsTableTools(rowCount)` (true from 9 rows: "past about 8"). Card readers passes `searchable`,
each column's `filter` and `choosable`, and `viewKey` only when it is true. Without `viewKey` a
column hidden in an earlier visit cannot stay hidden with no chooser to bring it back; the
implementer confirms that by test (a saved view hiding Battery, then 3 rows: Battery shows).

Test: 8 readers, no search field, no filter button, no column chooser; 9 readers, all three.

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
- **Battery:** "82%"; below 20 the warning dot before it; a muted "—" when there is no reading.
- **Used by:** see Task 4. Each device in reading order: a chosen device in ordinary text, a
  profile device as a muted "↳ {name}", comma-separated, wrapping, every name shown (no "+1", no
  `title` tooltip). A muted "None" when nothing uses it. Sorted by how many use it, as today.
  Under the table, muted, only when a "↳" is shown: "↳ the device takes it from its profile."
- **Last seen:** from the status's `lastSeenAt` (SumUp's `last_activity`,
  `packages/payments-sumup/src/sumup-client.ts:442`), drawn with the dashboard's
  `relativeTime("{time}", at, { calendar: true })` (`widgets/relative-time.ts`, as the Menus
  preview uses it), which updates by itself; a muted "—" when there is none (Stripe, or a status
  not loaded). See Q1 for how its words differ from the frame. Sortable by the timestamp.

"In use by" becomes "Used by" (`payments.reader_col_in_use_by`, EN/ES/CA). The muted "—"/"None"
and the "↳" mark reuse the style Devices' edit dialog draws for an inherited value (the
implementer finds it; if none is shareable, the new `reader-list-columns.ts` holds it).

Tests (`payments-screen.test.ts` or a new `reader-list-columns.test.ts`): each status word with its
dot tone; 14% shows the warning dot and 82% none; no battery shows "—"; Used by with one chosen and
one profile device draws "Waiter 2, ↳ Deli till" with the second muted and the note under the
table; no profile device, no note; nothing uses it, "None"; three devices all shown; Provider
column absent with one connected provider and present with two; Last seen absent shows "—".

## Task 4 — the server splits Used by (2a)

`GET /management-api/payments/readers` (`apps/server/src/payments-readers-routes.ts:52-90`)
returns `deviceNames` and `deviceCount`, counting a device that chose the reader and one taking
its profile's default together. It returns instead `usedBy: { name: string; fromProfile: boolean
}[]` (ordered by device label, then id, as today), `fromProfile` true when the device has no
`cardReaderId` of its own. `deviceNames` and `deviceCount` go: their only reader is the Card
readers list (`rg deviceNames` finds `payments-screen.ts` and the dashboard fixture
`testing/reader-settings-fixture.ts` only). `ReaderRow` (`apps/dashboard/src/api/payments-api.ts:38`)
follows.

Test (`apps/server/src/payments-api.test.ts`, beside the existing list cases): a device choosing
reader A, a device whose profile defaults to A, an inactive device choosing A, a device choosing B
whose profile defaults to A → A's `usedBy` is the first two with `fromProfile` false then true, B's
the fourth with false. The existing `deviceNames` assertions change to `usedBy` (named in the PR's
"Changed test checks").

## Task 5 — phone rows (2b)

New `apps/dashboard/src/widgets/phone-rows.ts`, a `dashboard-phone-rows` element Devices can reuse
for frame m7: given rows, a key, an href and a click handler like `wt-data-table`'s `rowHref` /
`rowClick`, and three render callbacks (`title`, `end`, `detail`), it draws a list of links, each a
white row with a bottom border, 12 × 16 px padding, the title bold on the left, `end` on the right,
`detail` muted 13 px under them. A tap opens the row as the table's row click does.

`wt-data-table` is not extended: it is 3,494 lines against its 3,500 cap
(`scripts/product-file-size-limits.json:55`). The Card readers screen shows the phone rows and
hides the table below the dashboard's narrow width (`max-width: 48rem`, the shell's own breakpoint,
`dashboard-app.ts:232`), by a media query in the screen's styles — a `packages/ui` file may hold no
literal breakpoint, an `apps/dashboard` one may. The frame draws no row menu (⋮) on a phone row, but
the edit dialog has only Name, the slip switch, Cancel and Save (`#renderEditor`), so Details,
Remove and the label items exist only in the row menu: each phone row keeps the table's ⋮ at its
end (Q3).

Card readers fills it: title the name; end the status dot and word, then " · 82%" when there is a
battery reading; detail "Seen {last seen} · {used by}" ("not used" when nothing uses it, the "↳"
kept), "Seen …" left out when there is no last seen. The "↳" note follows the rows. Loading,
failed load and empty use the table's existing states (the table stays in the page for them, or
the phone rows show the same message — the implementer picks the one that keeps one source of the
words).

Tests: below 48 rem the rows show and the table does not; above, the reverse; a row's three parts
for a reader with battery, used by a profile device, and one with nothing; tapping a row opens its
editor; keyboard: each row is a link in the tab order. Pictures at 390 wide, light and dark.

## Task 6 — Other card machines in its own box (2b)

`screens/other-card-machines-panel.ts`: under the heading and intro, the rows and buttons sit in
one bordered surface box; **Add a machine** at the box's bottom left and **Save** at its bottom
right, inside the box and not sticky — the panel stops using `wt-form-actions`' sticky footer (the
implementer checks how other in-page forms place a non-sticky Save, and uses that; error text stays
where `wt-form-actions` puts it today). Intro: "Card machines that don't connect to Waitron. Staff
record their payments by hand at the till." (EN; ES and CA translated alike, avoiding any
next-step sentence).

Test: Save and Add a machine are inside the box; the footer is not sticky (computed `position`).

## Pictures and checks

Each PR shows its screens beside r1, r1-dark and r2 (1280 and 390, light and dark) with the
differences listed. Focused tests: the changed dashboard test files, `payments-api.test.ts`'s list
cases, `scripts/english-only.test.ts` (new strings), `apps/dashboard/src/i18n/box-word.test.ts`.
Backlog: the A1854 entry's Part 2 line goes when 2b lands.

## Questions for the watcher

- **Q1 — Last seen words.** The frame shows "Now", "25 min ago", "Yesterday", "3 Nov". The shared
  `relativeTime(…, { calendar: true })` prints "0 min ago" under a minute, "25 min ago", and from
  a day on the date with its time ("Yesterday 23:14", "3 Nov 09:12"). Options: (a) use it as it is
  and list the difference beside the frame; (b) change the shared formatter to "Now" under a minute
  and the day alone from a day on, which also changes the Menus preview's "Published" time.
  **Recommend (a)**: no other screen changes, and Devices reuses the same call in A1851.
- **Q2 — two PRs.** 2a the table and server split, 2b phone rows and the Other card machines box.
  **Recommend yes** (each is a full CI run's worth; one PR would exceed a small item's size).
- **Q3 — a phone row keeps ⋮.** The frame draws none, but Details, Remove and the label items
  are only in the row menu today (the edit dialog has Name, the slip switch, Cancel and Save), so
  without it a phone user could not remove a reader. **Recommend:** keep the same ⋮ at each phone
  row's end, listed as a difference beside r2; Devices' m7 meets the same question in A1851.
