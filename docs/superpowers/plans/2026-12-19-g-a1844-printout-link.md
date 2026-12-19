# A1844 · Open a printout over Print queue

## Reuse search

[Rollout](2026-12-04-d-a1844-dashboard-item-links.md) · Paths start in `apps/dashboard/src/` at `ab3d16090c` unless qualified.

- `rg -n 'view-job-|#viewJob|canViewPrintout|shownKeys' screens/{printers-screen,print-queue-preview}.ts`
  found View at `screens/printers-screen.ts:4022`. Extend `PrintQueuePreview`.
  Keep Printout plain and the wide table’s printer link opening printer details.
- `rg -n 'itemEditLink|writeStep' screens/{printers-screen,tax-office-screen}.ts`
  found Printer Edit’s link and Invoices’ guarded history. Reuse both.
  `api/printing-api.ts:476–498` reads paper separately from paged jobs. Carry the page.
  Queue dates serve display and sorting, so omit Invoices’ date range.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · [Printers §1, p4](../specs/2026-12-01-printers-page-design.md#the-print-queue-p4),
  1 Dec 2026. Keep the phone queue on main. The 10 Dec change to p3 covers the printer list. Keep main’s preview and [Round 3 dates](../specs/2026-12-02-one-of-each-ui-design.md#round-3--how-dates-and-times-read-a1801)
  (2 Dec). No look changes.
- [A1844 §§2, 4.2–4.4](../specs/2026-12-04-items-open-as-links-design.md) · 4 Dec 2026,
  §4.4 covers this menu action because it opens one saved item. Open **View printout** in another tab
  with the job over its queue. The original tab stays put.

## Pieces used

- `packages/ui/src/components/wt-{tabs,data-table,row-actions,modal,form-actions,button,icon-button}.ts`
  keep tabs, filters, empty state, menu and controls. `screens/printer-queue-view.ts`
  keeps phone rows and paging. `screens/printer-list-presentation.ts` and `widgets/relative-time.ts`
  keep queued and delivered dates.
- `widgets/{print-job-preview,printer-job-status,print-paper,invoice-preview-pages,dashboard-read-notice}.ts`
  keep status, time, roll, A4 and retry. Keep `screens/panel-retry.ts` and
  `packages/ui/src/list-refusal-actions.ts` for queue failures.

## One pull request

**Red** · Add these checks. Run `pnpm --filter @waitron/dashboard exec vitest run src/navigation.test.ts src/screens/printers-screen.test.ts`.
Expect a lost address, a button and no preview on arrival.

1. `navigation.test.ts` · “The shell keeps the encoded printout and older page”.
2. `screens/printers-screen.test.ts` · Extend “opens the selected job preview and closes it”
   and “steps through the sorted and filtered queue”. Check name, exact link, one push
   and read on click or Enter, arrow destinations, Back, Forward and menu focus.
   Keep date, skipped row, late answer, printer link and **See them** filter checks.
   Add “Retry loads the linked page first and Close stays on that page”, “A saved filter
   hides the row but the link opens it” and “Missing, excluded and forbidden jobs leave
   a clean queue with the reason”. Check preview retry keeps the address and a late
   answer after Back leaves the preview closed. Check a moved job,
   queue access refusal and clearing both words on tab, printer or agent navigation.

**Green**

- In `navigation.ts` add `printout` and `page` to `dashboardPath.children.printers`.
  Build `/printers/view/queue/printout/<id>` with `encodePathSegment`. Append `/page/<n>`
  only for finished jobs when the displayed `completedJobsPage` exceeds zero. Unfinished and failed jobs appear on every page.
  In `screens/printers-screen.ts` move the actions cell and `#viewJob` into `screens/print-queue-preview.ts`.
  Keep Resend unchanged. Use `itemEditLink` with `menu-open`, the same label and test hook.
  Expect about 15 fewer lines in the 5,240-line screen.
  If it would exceed 5,250, move more address handling into the preview. Run `scripts/product-file-size.test.ts`.
- Extend `screens/print-queue-preview.ts` (1,000-line limit). Use `DialogEntryHistory.writeStep`
  to push once before reading and replace on Previous/Next. For Close and Escape use
  `DialogEntryHistory.close(id, ["page"])`. It goes Back after a click
  and removes the suffix in place on direct entry. Back or switching tabs cancels
  pending reads. Clear both words on tab change, printer open and agent open
  or normalisation (`screens/print-agent-address.ts`). Printer and agent links win.
- Start the first `#watchJobs` on the linked page, including on Forward. Accept decimal
  digits with a safe integer offset (page × 100, `apps/server/src/print-jobs-routes.ts:73–83`,
  `print-job-move.ts`). An invalid page opens page zero with the same missing note and no preview. Match by id
  before filtering. Keep search, filters and sort local. Capture `shownKeys()` once
  after render, or just the target if hidden. Preserve live refresh and late reply checks.
- For absent rows or those `canViewPrintout` excludes (drawer, non-invoice A4), skip
  the read. Localise “This printout is missing from this page. It may have moved to an older page.”
  for missing rows and “This job has no viewable printout.” for excluded jobs in `i18n/strings.ts`
  and `i18n/strings/{printers,printers-gl}.ts`. For `print_job.not_found` or
  `authorization.not_permitted` use `i18n/codes.ts`. Show these errors and both notes in the existing
  `jobs-table` refusal slot through `#savedPrinterRefusals` and `ListRefusalActions`.
  Close through history for clicks and strip both words on direct entry. A refused queue
  read keeps its own refusal, clears the suffix and skips the preview. Connection and internal failures keep the link and Try again
  on the failed queue or preview. Leave printing, resend, drawer, permissions, server
  and other screens alone.

Rerun to green with `screens/printers-screen.a11y.test.ts` for accessibility and
`widgets/print-job-preview.test.ts` for paper and retry. Leave gestures and history to
`packages/ui/src/{item-edit-link,app-links,dialog-entry-history}.test.ts`.
Update A1844 in `docs/backlog.md` and `docs/backlog/dashboard.md`, keeping the rollout open,
and `apps/server/src/guide/{en,es,ca,ca-ES-valencia}/printers.md`. Explain there and in the PR
that newer deliveries can move a finished job off the linked page. Never open a substitute.

**PR pictures** · Inspect menu, preview and refusal in English and Spanish, light and dark,
390 and 1440 px. Show the local captures directly and name them in the PR. Keep pictures out of Git and Drive.
Try Ctrl/Cmd-click, middle-click, right-click Open and Copy link, drag to a tab and phone hold.

**Estimate** · Product +120–165/−30–45 lines. Tests +110–155/−0–10.
