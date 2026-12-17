## Reuse search

Lane D · A1799-CONVERT · PR 4. From `packages/`, `rg -n 'FirstListRead|firstReadNotice|emptyReadMessage|readError|role="(alert|status)"' {media,adjustments,staffing,workforce,fiscal-verifactu}/src/dashboard workforce/src/hours-ui` and `rg -n 'retry-attendance|hours-refresh|retryRead' workforce/src/hours-ui ../apps/dashboard/src`. Keep [A1799’s existing states](../../backlog/architecture.md#a1799-one-of-each-round-2-loading-couldnt-load-nothing-here). Extend the reads below so you can retry in place without losing edits. Omit a new loader.

## Current design

[DESIGN.md](../../../DESIGN.md#loading) and [round 2](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799), approved 2 Dec 2026. Use A in `mockups/2026-12-02-load-empty-error/option-{L,F,E}.png`. Keep [Image library](../specs/2026-11-28-image-library-design.md) f1–f11 including f7’s welcome (28 Nov), [Calendar](../specs/2026-11-29-calendar-redesign-design.md) s2/s4 (29 Nov), round 10 painter rows and round 13 My hours `hX-dash-my-hours-1440.png` (2 Dec). Elsewhere keep current layouts.

## Pieces used

In `packages/ui/src/`, use `first-list-read.ts` (FirstListRead), `first-read.ts` (watchFirstRead), `first-read-notice.ts` (listReadShapes, firstReadNotice, keptRead), `i18n/read-state-strings.ts` (readStateCopy), `empty-read-message.ts` (emptyReadMessage) and `components/wt-data-table.ts` (loading, emptyMessage, readError). Follow `packages/venue-service/src/dashboard/periods-list.ts` for one panel. Pass original errors from `packages/dashboard-kit/src/query-controller.ts` to readFailure in `codes.ts`.

## Dashboard modules · [original plan, row 9](2026-12-02-a1799-load-empty-error.md)

Budget three hours and 150–400 changed lines per PR, counting additions and deletions. Names take `.ts` under `packages/<area>/src/dashboard/`. **Bold** names also identify sibling `.test.ts` suites. Workforce uses `packages/workforce/src/hours-ui/` and its Dashboard callers use `apps/dashboard/src/`. Localise messages in each module’s `strings.ts` and fiscal’s `strings-gl.ts`.

| PR | Production / tests | Files and checks |
|---|---:|---|
| 4a media | 175 / 145 | **image-library**, image-read-feedback, **photo-framing-dialog**. Share loading, failure and empty states for the list of uses in preview and edit. Retry the photo separately. Keep crops and ignore late replies. |
| 4b adjustments | 155 / 125 | **reasons-screen**, reason-tables, reasons-screen-styles. Test reasons and limit pending or failing together, empty versus filtered groups, one Add per heading and unsaved limits. |
| 4c adjustments | 170 / 135 | **adjustment-report-screen**, adjustment-report-presentation. Centre zero adjustments and no reasons. Retry report and entries. Preserve filters, paged rows, cursor and Show more errors. |
| 4d staffing | 175 / 145 | staffing-painter-base, painter-parts, **staffing-special-day-painter**, **staffing-season-painter**. Combine grid and role outages. Test no areas, no dates and edits made while refreshing after Save. |
| 4e staffing | 100 / 100 | **staffing-month**, **staff-roles-screen**. Retry selected month or roles table. Keep newer live rows and action errors. |
| 4f staffing | 145 / 140 | **rota-view**, **open-slots-menu**, **slot-picker**, **publish-dialog**. Retry week and warnings. Test confirmed empty warnings, slots and holders. Keep Everyone and Another shift. |
| 4g workforce | 145 / 145 | **attendance-questions**, **hours-day-dialog**, **widgets/my-hours-panel**. Keep questions during refresh. Use shared day shapes and centre `attendance.no_times` only after an empty reply. Retry page and window together. |
| 4h workforce | 115 / 130 | **hours-approval-queue**, **attendance-correction-dialog**, state/manager-day-editor, **screens/hours-approval-screen**, **screens/attendance-corrections-screen**, widgets/my-hours-panel. Test focus after queue and correction retries. Preserve drafts and never resend answers. |
| 4i fiscal-verifactu | 115 / 110 | **fiscal-filing-screen**, **certificate-card**. Keep filing shapes and empty history. Add certificate shapes. Retry each read without exporting or installing. |

## Checks per PR

Run `pnpm --filter @waitron/<package> exec vitest run <named suites>` first failing, then passing. Check silence until 300 ms, shapes then waiting at 5 s, cancellation on exit and centred, unannounced empties only after success. Keep headings, controls and passive refreshes.

An HTTP 500 gets a local panel naming what failed. A lost connection gets one pale red panel across page and window (owner, 7 and 10 Dec). Grey retained content. **Try again** repeats only failed reads, once each. Return the read promise to the panel, including via optional Dashboard callbacks in 4g–h. Press Enter. Expect focus back on retry after failure or on the window or page heading after success, unless moved elsewhere (watcher, 14 Dec).

Run `pnpm exec vitest run scripts/{read-state-pieces,read-error-retry,product-file-size,guide-links}.test.ts`. Shorten A1799 in `docs/backlog/architecture.md`. Update affected `apps/server/src/guide/{en,es}/{content-and-images,table-service,sales,opening-hours,staff,fiscal-filing,aeat-certificate}.md`. Give P uncommitted pictures of each changed view loading, empty and failed beside A, English and Spanish, both themes, 390 and 1440 px.

Exclude cell status, action progress, lookup results, writes, public recovery, setup, till, Access roles, Floor plan editor and Box status. Reserve Sales including drawer close history, Email, Printers and SumUp for the last part.
