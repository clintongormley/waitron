## Reuse search

**A2771 entry 4 · refactor/o-a2771-old-box-lists · PLAN FOR APPROVAL.** Lines are on `b0f35a6d66`.
Commands: `rg -n "renderWorkbook|WorkbookSheet" apps/server/src`, `rg -n "selectTimeRecordExport"`,
`git grep -n "old-box-data\|old_box_data\|oldBoxData"`, `git grep -n "mainCopy\|copyTime\|lastChangeAtMs"`,
`git grep -n "mainHoldings\|unreturned"`.

- **Used:** the working-time record the venue already downloads. `selectTimeRecordExport` with
  `attendance-export-xlsx.ts` gives the legal record as one sheet, and `personal-data-time-record.ts`
  already works out first day to last day. Our own hours reader, columns and words go.
- **Used:** today's Invoices tab, `renderWorkbook` / `workbookDownloadHeaders` (`xlsx-workbook.ts`), and
  the old box's page with its sign-in.
- **Used:** `receiptLabelsFor(...).refund` (`packages/country-es`) for the demo seed, which borrows a
  word from the file's word list today.
- **Not used:** lists drawn on the page. That is new screen code; a file needs none.

## What people see

Owner, 1 January 17:57: "Yes, two lists in one place (Recommended)". This replaces the wish of 23 November.

| | Today | After |
| --- | --- | --- |
| Where | the old box's page, the waiting page, Dashboard's Wipe and remove | only the old box's page, "This box no longer runs the venue" |
| File | one .xlsx: five tabs after an emergency switch, one after a planned handover | one .xlsx with two tabs, **Invoices** and **Working hours**, after either |
| Invoices | the invoices the new box does not hold, with what the tax agency answered | the same |
| Working hours | entries since the last copy | the venue's whole working-time record, in the format it already downloads |

Sign-in (password and code, or passkey) is unchanged. With the working-time module off there is no
Working hours tab.

**Lost, and the owner was told:** dishes never sent to the kitchen in the last seconds, cash taken for
them, and who did what.

**Lost, and the owner was not told:**

1. **A box stuck on the waiting page offers no download.** The owner had this added on 23 November
   (#4177) for an old box that cannot reach the new one. It will offer the file only once it learns
   that it was replaced.
2. Card payments, part payments, refunds and drawer openings since the last copy. The card said only
   "cash taken for them".

Not a loss, but new: the file now holds everybody's whole hours. The same people can open it.

## What goes

About 2,070 product lines and 60 guide lines. Whole files are counted; the rest are estimates from reading.

- **Whole files, 912 lines:** `old-box-data-since.ts` 446, `-download-api.ts` 291, `-peer-api.ts` 154,
  `-turn.ts` 21. All paths are under `apps/server/src/` unless named.
- **The file and its page, about 765:** `i18n/old-box-data.ts` ~440, `old-box-data-workbook.ts` ~205,
  `restricted-page.ts` ~45, `i18n/restricted-page.ts` ~40, `old-box-data-page.ts` ~35.
- **The waiting page, about 165:** `waiting-start.ts` ~95, `waiting-page.ts` ~20, `boot-restricted.ts` ~20,
  `boot.ts` ~17, `startup-wait.ts` ~7, `carry-on.ts` ~6.
- **Passing the last-copy time between boxes, about 90:** `handover-intervals.ts` ~25, `reset-order-api.ts`
  ~17, `handover-emergency-check.ts` ~15, `replaced-reset-check.ts` ~14, `reset-order-duty.ts` ~8,
  `boot-peer-check.ts` ~6, `old-box-holdings.ts` ~5.
- **Error codes and shared lists, about 25:** six `handover.old_box_data_*` codes and
  `handover.old_box_unreachable` in `errors.ts`; two message kinds in `packages/handover/src/envelope.ts` and
  `packages/shared/src/handover-envelope-types.ts`; `packages/db/src/activity-kinds.ts` ~10.
- **Dashboard, about 135:** the button in `screens/servers-screen.ts` ~45, `api/servers-api.ts` 8,
  `i18n/codes.ts` 72, and `servers.reset_download_button` in every language, Basque included.
- **Guides:** `guide/{en,es,ca,ca-ES-valencia,gl}/servers.md`. "Before you wipe the box you won't use,
  download its data" goes or points to the old box's page. There is no Basque guide.
- **Lists that name these:** `test/peer-route-inventory.ts`, `test-durations.json`,
  `scripts/dashboard-client-split.json`, `scripts/staff-catalogues.test.ts`, `cloud-remote.test.ts`,
  Dashboard's `codes.test.ts`, `docs/backlog/replication-cloud.md` 743-749.

**What stays, and why.** The secure-connection, same-site, wipe and attempt-limit checks: they guard the
one route left. One download at a time, now a flag beside that route. The boxes' exchange of what each
holds: the return of records uses it. The fiscal reader for the Invoices tab: it is the only place a
refused invoice shows. The wipe dialog's tick and its link to the old box.

**Fiscal paths:** no product file matches `fiscal-paths.txt`. Two test files do by name,
`counted-refunds.test.ts` and `old-box-data-invoices.test.ts`, so the landing gate sends this to the owner.

## Current design

`docs/design/box-plain-pages.md`, "The box's plain pages", approved 2 December (frames
`pB-recovery-1280.png`, `pB-recovery-390.png`). No frame shows this page itself, so the built page is the
design. Its layout stays; one heading ("Download this box's invoices and working hours") replaces the
present one and its intro sentences, in six languages. **No new drawing is needed:** this only takes
things away. Lane P reads the built pictures, both themes and phone width, before the push. The PR carries
`Design rule change:` lines for lines 78, 82, 84 and 85, which describe Download on the waiting page.

## Pieces used

`renderLogoBoxPage`, `boxPageAnswer`, `formLine`, `BOX_FORM_STYLE` (`guide-pages.ts`); `emailInput`,
`codeInput` (`carry-on.ts`); `passwordInput` (`recovery-start-again.ts`). The Dashboard dialog only loses a button.

## Steps, test first

1. **Two tabs.** `old-box-data-page.test.ts`: after an emergency switch and after a planned handover the
   sheet names equal `["Invoices", "Working hours"]`. Fails today with five and one. Then: an entry from
   before the last copy is present, and the sheet's rows equal the venue's own export.
2. **Page words.** `restricted-page.test.ts`: one heading and no intro, same for both kinds of switch.
   Fails on today's two sentences.
3. **Waiting page.** `waiting-start.test.ts`: no `action="/old-box-data"`, and a POST there answers 404.
   `boot.start-check.test.ts` 1195 asserts the opposite today and flips.
4. **Dashboard.** `servers-screen.return.test.ts`: no download button; the link to the old box still shows.
5. **Between boxes.** The peer and management routes answer 404; the peer inventory no longer lists one.
6. **Two real boxes.** `handover-two-boxes.test.ts` 1576: when the return cannot complete, the refused
   invoice and the hours are both in the file. Keep its wipe and alert assertions.
7. **Delete the rest**, then run `boot.restricted-quiet.test.ts` (a download writes nothing), the file-size,
   English-only, staff-wording, guide-content and guide-link checks, and both typechecks.

**Tests that go because their behaviour goes, about 3,700 lines:** whole files `old-box-data-since.test.ts`
1,111, `-download-api.test.ts` 857, `-peer-api.test.ts` 529, `-since.payments-off.test.ts` 90. In part:
`waiting-start` ~380, `servers-screen.return` ~215, `old-box-data-page` ~129, `handover-two-boxes` ~110,
`waiting-page` ~50, `boot.start-check` 44, and the last-copy cases in the `reset-order-*` and
`replaced-reset-check` tests. `bill-tip-use`, `close-of-day` and `counted-refunds` lose only their
`readPaymentsSince` lines; their money assertions stay.

## Land-check for the one PR

One PR: the places share the code that goes, so a split would leave half of it without a caller.

Land-check:
product: 60-200
tests: 120-300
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
- scripts/dashboard-client-split.json
- scripts/staff-catalogues.test.ts
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2027-01-01-a2771-old-box-two-lists.md

## What this does not do

It does not change either kind of wipe, the return of records, what the boxes tell each other they hold,
or any fiscal code. Entry 5 also edits `handover-intervals.ts` and the `servers.md` guides: whichever
lands second checks both. Build locally; do not push until the watcher lifts the hold on entries 4 and 5.

## Open questions

1. **Every invoice, or those the new box lacks?** The request was every invoice the old box holds. Today's
   tab lists every one until the new box has said what it holds, then only those it lacks, which includes
   each one it refused for good. **Recommend: keep that.** Measured on this Mac, drawing the file took
   1.8 GB of memory at 200,000 invoices and failed at 400,000. A full list would cut about 70 more lines,
   25 of them fiscal, and make that failure usual at a busy venue after a few years; today it can only happen
   before the new box has answered.
2. **Is losing the download on the waiting page accepted?** **Recommend: yes**, as "one place" says, but
   tell the owner in one sentence, since it was their choice on 23 November.
3. **Keep passkey sign-in here?** **Recommend: yes.** The owner asked for it (#4183), and nobody has asked
   them to drop it.
4. **Whole working-time record, or only since the last copy?** **Recommend: whole.** It reuses the legal
   format and deletes our own. Measured: three years for 12 people took 12 seconds and 1.2 GB of memory.
   An entry that does not say who made it fails that export, and would fail this file with it. By reading,
   every place that writes an entry says who (`appendToChain`'s callers), so **add no special handling**;
   the builder checks those callers again first.
