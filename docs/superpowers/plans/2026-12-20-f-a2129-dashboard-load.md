# A2129 · One Try again on Email and in Printers windows

## Reuse search

Searched `apps/dashboard/src` and `packages/{dashboard-kit,ui}/src` for `onConnectionFailure`, `PanelRetry`, `panelReadFailure` and `holdRetryFocus`. Checked [A1799](https://github.com/clintongormley/waitron/blob/caecc8748987cf065349571cbcbb51fb02a23284/docs/backlog/architecture.md#a1799-one-of-each-round-2-loading-couldnt-load-nothing-here), its [original plan](2026-12-02-a1799-load-empty-error.md) and [Lane D’s split](2026-12-18-d-a1799-final-retries.md).

- Follow `screens/venue-settings-screen.ts` and `venue-details-panel.ts`. Let the settings card report connection loss, retry and recovery to Email. Keep other errors in their sections.
- Both printer windows already draw the shared notice. Extend Printers’ use of `screens/panel-retry.ts` to follow the button into either window. Use `panelReadFailure` from `packages/dashboard-kit/src/codes.ts` only here, where failures share a panel regardless of cause.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), owner approvals in December 2026. [Round 2, decisions 1–3](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799), option A in `option-{L,F,E}.png` (2 Dec). [Shared panel](../../../DESIGN.md#couldnt-load) (7 Dec), one per page (10 Dec), button wrapping (19 Dec). Keep Email’s layout on main. It has no separate frame listed.
- [Printers §1](../specs/2026-12-01-printers-page-design.md#1-decisions), queue p4 and agents p5 (1 Dec). Phone rows (7 Dec) supersede p3 (10 Dec). The watcher’s 16 Dec request changes the Email placement and the two separate window panels described in DESIGN.md.

## Pieces used

- In `apps/dashboard/src/`, keep `api/query-controller.ts`, `widgets/{first-list-read,dashboard-read-notice,device-pairing-fields,relative-time}.ts` and `date-utils.ts`. Keep Printers’ own number buttons for their spinner.
- In `packages/ui/src/`, reuse `{first-read-notice,empty-read-message,i18n/read-state-strings}.ts` for focus and wording, `components/wt-{placeholder,button,tabs,data-table,modal,dialog,form-actions}.ts` for shapes, controls, rows, windows and refusals.

## One pull request · about 310 product lines and 305 test lines, additions plus deletions

Use Lane D’s estimates (Email 135/150, Printers 175/155 including about 110 moving the window). The watcher cleared one PR on 20 Dec at 04:25. If it is not open in three hours, submit Email first and Printers separately. Lane F lands after review and CI. Write each browser case first, see it fail, then rerun the named suites after the change. Files below are in `screens/` unless marked.

- **Email** (`email-screen.ts`, `email-settings-panel.ts` and their `.test.ts` suites). Show one “Can't reach the box.” panel immediately below the heading, before the optional guide link. Retry only affected reads together via settings’ background `#load`, inbox `#load`, passive `#observeFailures` and `#open` for the failed message ID. Import the type VenueConnectionFailure from venue-settings-screen.ts or its new home if moved. Test without settings access, without captured mail access, one and all four offline, a separate local error, switching messages mid-retry and losing access. Keep drafts, usable rows and Resume feedback. Hide **Couldn't deliver** when it would stand alone. Never resend or save.
- **Printers** (`printers-screen.ts`, `print-queue-preview.ts`, `widgets/print-job-preview.ts`, `printers-screen.test.ts`). In a separate commit preserving behaviour, move the numbers window markup into `print-agents-view.ts` to target 5,240 lines (5,248 less 54, allowing 46 for wiring). Ask the watcher before moving agent section rendering if over 5,250. Include dashboard-print-job-preview in PanelRetry’s selector to reach its shadow root. Run widgets/print-job-preview.test.ts too. Show one panel above the pairing choices or below the preview job summary. Suppress duplicate notices in the tab, empty table and Add an agent. Prefer connection loss, then the window’s error. Combine the existing list retry when needed with the failed job’s `PrintQueuePreview.show` or request’s `#readNumbers`. Test each window alone and with a list failure, partial recovery and late replies. Restore outstanding list failures on close. Keep cached numbers and refusals. Never pair or reprint.
- **Keyboard** — return the combined promise to `firstReadNotice`. Press Enter and delay the last reply and check focus before and after it, replacing the early-focus expectation at `email-screen.test.ts:899`. Check heading focus once per screen in email-screen.test.ts and printers-screen.test.ts. In the latter check the preview retry is busy inside its shadow root. Leave repeat failures and moved focus to first-read-notice.test.ts and button tracking to panel-retry.test.ts.

Run `scripts/product-file-size.test.ts`. Remove these two exceptions from A1799 in `docs/backlog/architecture.md`. Check both Email and all four Printers guides for changed steps. No edit expected. Send Lane P uncommitted pictures of loading, confirmed empty where applicable, failure and recovery in English and Spanish, both themes, 390/1440 px. Replace DESIGN.md:1011 and 1018, listing Email under the heading and preview under its summary, under `Design rule change:` in the PR.

Exclude daily reports, Orders, Device profiles, Access roles, Floor plan editor, Box status and Lane J’s A2127 message link. Whoever lands second rebases.
