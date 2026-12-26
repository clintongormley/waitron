## Reuse search

Lane D · A1799-CONVERT · PR 4. From `packages/`, `rg -n 'FirstListRead|firstReadNotice|emptyReadMessage|readError|role="(alert|status)"' {media,adjustments,staffing,workforce,fiscal-verifactu}/src/dashboard workforce/src/hours-ui` and `rg -n 'retry-attendance|hours-refresh|retryRead' workforce/src/hours-ui ../apps/dashboard/src`. Keep [A1799’s existing states](https://github.com/clintongormley/waitron/blob/caecc8748987cf065349571cbcbb51fb02a23284/docs/backlog/architecture.md#a1799-one-of-each-round-2-loading-couldnt-load-nothing-here). Extend the reads below so you can retry in place without losing edits. The screen inventory is in Lane D’s receipts/a1799-pr4/ledger.md.

Searching for `readFailure|firstReadNotice|keptRead|dashboardReadNotice|#failure` in dashboard-kit, ui, the Dashboard widgets and venue-service found four reusable parts.

- Use `readFailure` unchanged in modules to distinguish a lost connection from a refused read.
- Use `firstReadNotice` and `keptRead` unchanged for retry, focus and retained content.
- Use `apps/dashboard/src/widgets/dashboard-read-notice.ts` (`dashboardReadNotice`) unchanged in app callers. Modules use dashboard-kit to avoid depending on the app.
- In 4d move the choice from `periods-list.ts#failure` beside `readFailure` in `packages/dashboard-kit/src/codes.ts`. Prefer an unreachable box, then the first failure. Switch Periods to it, document it in `docs/developers/shared-pieces.md` and reuse it in 4d, 4e and 4g. Test priority once in dashboard-kit and run the Periods suite.

## Current design

[DESIGN.md](../../../DESIGN.md#loading) and [round 2](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799), approved 2 Dec 2026. Use A in `~/waitron-campaign-shared/mockups/2026-12-02-load-empty-error/option-{L,F,E}.png`. Keep [Image library](../specs/2026-11-28-image-library-design.md) f1–f11 including f7’s welcome (28 Nov), [Calendar](../specs/2026-11-29-calendar-redesign-design.md) s2/s4 (29 Nov), round 10 painter rows and round 13 My hours `hX-dash-my-hours-1440.png` (2 Dec). Elsewhere keep current layouts.

## Pieces used

In `packages/ui/src/`, use `first-list-read.ts` (FirstListRead), `first-read.ts` (watchFirstRead), `first-read-notice.ts` (listReadShapes, firstReadNotice, keptRead), `i18n/read-state-strings.ts` (readStateCopy), `empty-read-message.ts` (emptyReadMessage) and `components/wt-data-table.ts` (loading, emptyMessage, readError). Follow `packages/venue-service/src/dashboard/periods-list.ts` for one panel. Pass original errors from `packages/dashboard-kit/src/query-controller.ts` to readFailure in `codes.ts`.

## Dashboard modules · [original plan, row 9](2026-12-02-a1799-load-empty-error.md)

Row 9 allowed 390 lines. The survey found independent reads in windows, tables and editors as well as pages. Split by screen group within each module to keep each PR near the queue’s 150–400 changed lines and three hours. Count additions and deletions. Names take `.ts` under `packages/<area>/src/dashboard/`. **Bold** names also identify sibling `.test.ts` suites. Workforce uses `packages/workforce/src/hours-ui/` and its Dashboard callers use `apps/dashboard/src/`. Localise messages in each module’s `strings.ts` and fiscal’s `strings-gl.ts`. Dashboard copy belongs in `apps/dashboard/src/i18n/`.

| PR | Production / tests | Files and checks |
|---|---:|---|
| 4a media | 175 / 120 | **image-library**, image-read-feedback, **photo-framing-dialog**. Share loading, failure and empty states for the list of uses in preview and edit. Retry the photo separately. Keep crops and ignore late replies. |
| 4b adjustments | 155 / 95 | **reasons-screen**, reason-tables, reasons-screen-styles. Test reasons and limit pending or failing together, empty versus filtered groups, one Add per heading and unsaved limits. |
| 4c adjustments | 170 / 105 | **adjustment-report-screen**, adjustment-report-presentation. Centre zero adjustments and no reasons. Retry report and entries. Preserve filters, paged rows, cursor and Show more errors. |
| 4d staffing | 195 / 130 | staffing-painter-base, painter-parts, **staffing-special-day-painter**, **staffing-season-painter**. Combine grid and role outages. Test no areas, no dates and edits made while refreshing after Save. |
| 4e staffing | 175 / 140 | **staffing-month**, **staff-roles-screen**, **staff-role-dialog**. Retry month, roles, People and Works in areas. Keep live rows, drafts and field errors. |
| 4f staffing | 145 / 110 | **rota-view**, **open-slots-menu**, **slot-picker**, **publish-dialog**. Retry week and warnings. Test confirmed empty warnings, slots and holders. Keep Everyone and Another shift. |
| 4g workforce | 145 / 115 | **attendance-questions**, **hours-day-dialog**, **widgets/my-hours-panel**. Keep questions during refresh. Use shared day shapes and centre `attendance.no_times` only after an empty reply. Retry page and window together. |
| 4h workforce | 115 / 105 | **hours-approval-queue**, **attendance-correction-dialog**, state/manager-day-editor, **screens/hours-approval-screen**, **screens/attendance-corrections-screen**, widgets/my-hours-panel. After 4g, test focus after queue and correction retries. Preserve drafts and never resend answers. |
| 4i fiscal-verifactu | 115 / 85 | **fiscal-filing-screen**, **certificate-card**. Keep filing shapes and empty history. Add certificate shapes. Retry each read without exporting or installing. |

## Checks per PR

Run `pnpm --filter @waitron/<package> exec vitest run <named suites>` first failing, then passing. Leave the delay, waiting message and cancellation to ui’s `first-read.test.ts` and `first-list-read.test.ts`. Check which reads each screen hands off, what stays usable and that centred empty messages appear only after success. Keep headings, controls and passive refreshes.

The owner chose “One shared panel” on 7 Dec and one panel per page on 10 Dec. An HTTP 500 names the failed read. For a lost connection show one pale red panel across page and window (watcher’s Calendar decision, 16 Dec 22:25, [DESIGN.md](../../../DESIGN.md#couldnt-load)).

Float the panel over retained content by default. Greying changes opacity only. Before building each group, show the watcher pictures of any still-usable grey controls and any covered action for a decision on the ungreyed exception. Check crop edits (4a, outside Uses, with zoom disabled while the photo is missing), limit edits (4b), Show more (4c), painter edits (4d), role drafts (4e), Everyone and Another shift (4f), attendance questions (4g), correction drafts (4h) and export and install (4i). Keep existing permissions and disabled states. Name exceptions for Lane P in the PR.

**Try again** repeats only failed reads, once each. Return the read promise to the panel, including via optional Dashboard callbacks in 4g–h. Press Enter. Expect focus back on retry after failure or on the window or page heading after success, unless moved elsewhere (watcher, 14 Dec).

Use `--filter @waitron/dashboard` for Dashboard callers. Preserve till events in 4g–h. Run `@waitron/till` suites `till-app.hours.test.ts` and `till-app.attendance.test.ts` and capture any changed till view.

Run `pnpm exec vitest run scripts/{read-state-pieces,read-error-retry,product-file-size,guide-links}.test.ts`. Shorten A1799 in `docs/backlog/architecture.md`. Update affected `apps/server/src/guide/{en,es}/{content-and-images,table-service,sales,opening-hours,staff,fiscal-filing,aeat-certificate}.md`. Give P uncommitted pictures of each changed view loading, empty and failed beside A, English and Spanish, both themes, 390 and 1440 px.

Exclude cell status, action progress, lookup results, writes, public recovery, setup, till changes, Access roles, Floor plan editor and Box status. Reserve Sales including drawer close history, Email, Printers and SumUp for the last part, along with focus checks on menu preview and Menus’ publish-status table.
