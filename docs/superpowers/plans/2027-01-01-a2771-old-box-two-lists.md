## Reuse search

**A2771 entry 4 · refactor/o-a2771-old-box-lists.** Lines are on `b0f35a6d66`; paths are under
`apps/server/src/` unless named. Ran `rg -n "renderWorkbook|selectTimeRecordExport|workforceHoldings"` and
`git grep -n "old-box-data\|old_box_data\|mainCopy\|copyTime\|emergencyCopyFrom"`.

- **Used:** the venue's own working-time export (`selectTimeRecordExport`, `attendance-export-xlsx.ts`), the
  last-entry answers the boxes already exchange (`workforceHoldings`), today's Invoices tab, the workbook
  code, the old box's page and its sign-in, and `receiptLabelsFor(...).refund` for the demo seed.
- **Not used:** lists drawn on the page; a file needs no new screen.

## What changes

Owner, 1 January 17:57: "Yes, two lists in one place (Recommended)". It replaces the wish of 23 November.

| | Today | After |
| --- | --- | --- |
| Where | old box's page, waiting page, Dashboard's Wipe and remove | the old box's page only |
| File | five tabs, or one after a planned handover | **Invoices** and **Working hours**, after either |
| Invoices | every one until the new box says what it holds, then those it lacks | the same |
| Working hours | entries since the last copy | the days holding entries the new box lacks |

- **Which days:** find the first entry past the new box's last one, then export from the day **before** the
  earliest such entry to the day of the latest. Ran: a shift from 19:00 to 01:30 exported from the second day
  alone shows 0 minutes worked; from the day before, 390. No answer yet, or a different record at that
  position: all days. Nothing lacking: no tab. The tab does not depend on which modules are on.
- **How it looks:** the format the venue already downloads, about 50 columns with code names as headings.
- **The waiting start's copy of this page draws no download.** It has the same title and is drawn when the
  box's own list names another main box (`waiting-start.ts` 222-231).
- Sign-in stays, passkey included (the owner asked for it, #4183), as does one download at a time.

**Lost, and told:** dishes never sent to the kitchen, and who did what. Cash on bills without a receipt is
lost only if the return is refused; otherwise the new box's alert lists up to 20 payments and counts the rest.
**Lost, and not told:** the waiting page's download (the owner's choice, #4177), for good; and cash put in or
taken out, drawer counts and other drawer openings since the last copy, which show nowhere else.

## What goes

About 2,070 product lines and 60 guide lines; whole files are counted, the rest estimated.

- **Whole, 912:** `old-box-data-since.ts` 446, `-download-api.ts` 291, `-peer-api.ts` 154, `-turn.ts` 21.
- **File and page, ~765:** `i18n/old-box-data.ts`, `old-box-data-workbook.ts`, `old-box-data-page.ts`,
  `restricted-page.ts`, `i18n/restricted-page.ts`.
- **Waiting page, ~165:** `waiting-start.ts`, `waiting-page.ts`, `boot-restricted.ts`, `boot.ts`,
  `startup-wait.ts`, `carry-on.ts`.
- **Last-copy time between boxes, ~90:** `emergencyCopyFrom` in `handover-intervals.ts`, `reset-order-api.ts`,
  `reset-order-duty.ts`, `handover-emergency-check.ts`, `replaced-reset-check.ts`, `boot-peer-check.ts`,
  `old-box-holdings.ts`.
- **Dashboard, ~135:** the button, its request, its six refusals and its label in every language.
- **Codes and lists, ~25:** `errors.ts`, two message kinds (`packages/handover/src/envelope.ts`,
  `packages/shared/src/handover-envelope-types.ts`), `packages/db/src/activity-kinds.ts`.
- **Guides:** English `servers.md` 248, 253-256, 332-341, 357-360, 423, 438 and 442-443, and the same passages
  in es, ca, ca-ES-valencia and gl; check 392. Lines 352 and 357 stay true.

**Stays:** the secure-connection, same-site, wipe and attempt-limit checks; `latestTakeoverFrom`
(`reset-order.ts` 217); the boxes' exchange of what each holds; the fiscal reader behind Invoices.
No product file matches `fiscal-paths.txt`, but `counted-refunds.test.ts` and `old-box-data-invoices.test.ts` do
by name, so the gate sends this to the owner.

## Current design

`docs/design/box-plain-pages.md`, approved 2 December (`pB-recovery-1280.png`, `pB-recovery-390.png`). No frame
shows this page, so the built page is the design. No new drawing: the heading becomes "Download invoices and
working hours the new main box may not have" in six languages and the intro goes; the Invoices tab's first line still says which ones it
lists. Lane P reads the page and the open file before the push. The PR carries `Design rule change:` lines for
lines 78, 82, 84 and 85.

## Pieces used

`renderLogoBoxPage`, `boxPageAnswer`, `formLine`, `BOX_FORM_STYLE`, `emailInput`, `codeInput`, `passwordInput`.

## Steps, test first

1. **Tabs** (`old-box-data-page.test.ts`, passing `workforce` and `workforce-es` too, as its default is fiscal
   only): with an entry the new box lacks, sheet names equal `["Invoices", "Working hours"]` after both kinds
   of switch. Fails today with five and one. Then, asserting person and time: the lacking entry is there; one
   from two days earlier, inside today's seven-day margin, is not; a night shift keeps its 390 minutes. Call
   the export on the database handle, never in `withTransaction`, which can write. Give the "logs the working
   hours count" entry an author, or the export refuses it; every current writer does.
2. **Words** (`restricted-page.test.ts`): the new heading, no intro, for both kinds of switch.
3. **Waiting start** (`waiting-start.test.ts`, `boot.start-check.test.ts` 1195): the page titled "This box no
   longer runs the venue" has no `action="/old-box-data"`, and neither has the waiting page. Both have it today.
4. **Dashboard** (`servers-screen.return.test.ts`): no download button; the old box's address still shows.
5. **Routes:** the peer route answers 404; the management route answers 404 on the new box (the old box
   refuses every management request anyway).
6. **Two boxes** (`handover-two-boxes.test.ts` 1576): after a refused return, the invoice and the hours are both
   in the file.
7. Delete the rest. Run `boot.restricted-quiet.test.ts`, the file-size, English-only, wording and guide checks,
   and both typechecks.

**Tests that go, ~3,700 lines:** whole `old-box-data-since` 1,111, `-download-api` 857, `-peer-api` 529,
`-since.payments-off` 90; the cases for removed behaviour in `waiting-start`, `waiting-page`, `guide-pages`,
`handover-two-boxes`, `boot.start-check`, `reset-order-*`, `replaced-reset-check` and Dashboard's
`servers-screen.return`. **Edited:** `i18n/waiting-page`, `public-languages`, `peer-route-limits`, `cloud-remote`,
`seed-sales` 376, `bill-tip-use`, `close-of-day`, `counted-refunds`, `envelope` 82-83; Dashboard `client-routes`
1920-1937, `client` 2893, `servers-screen.a11y` 476-492, `codes` 226-231; `staff-catalogues` 4156, 4184, 4637,
4699; and the route, timing and client-split lists. `boot.restricted` 373 and 420 must still pass.

## Land-check for the one PR

Land-check:
product: 60-200
tests: 120-400
files:
- apps/server/src/old-box-*
- apps/server/src/restricted-*
- apps/server/src/waiting-*
- apps/server/src/carry-on*
- apps/server/src/startup-wait*
- apps/server/src/boot*
- apps/server/src/reset-order-*
- apps/server/src/replaced-reset-check*
- apps/server/src/handover-*
- apps/server/src/attendance-export-xlsx*
- apps/server/src/personal-data-time-record*
- apps/server/src/errors.ts
- apps/server/src/i18n/*
- apps/server/src/guide/*/servers.md
- apps/server/src/guide-pages.test.ts
- apps/server/src/public-languages.test.ts
- apps/server/src/cloud-remote.test.ts
- apps/server/src/bill-tip-use.test.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/counted-refunds.test.ts
- apps/server/src/peer-route-limits.test.ts
- apps/server/scripts/demo-seed/seed-sales*
- apps/server/test/peer-route-inventory.ts
- apps/server/test-durations.json
- apps/dashboard/src/api/*
- apps/dashboard/src/i18n/*
- apps/dashboard/src/i18n/strings/servers*
- apps/dashboard/src/screens/servers-screen*
- packages/handover/src/envelope*
- packages/shared/src/handover-envelope-types.ts
- packages/db/src/activity-kinds.ts
- packages/workforce/src/*
- scripts/dashboard-client-split.json
- scripts/staff-catalogues.test.ts
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2027-01-01-a2771-old-box-two-lists.md

## What this does not do

It changes neither kind of wipe, the return, what the boxes tell each other, nor fiscal code. Entry 5 also edits
`handover-intervals.ts` and the guides: whichever lands second checks both. No push until the watcher lifts the hold.

## Open question

**Tell the owner the two losses above that the card did not name?** Recommend yes, one sentence each, when the
PR reaches the desk.
