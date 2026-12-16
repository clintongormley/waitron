# A1912-DASH · Show Dashboard refusals where staff acted

## Reuse search

Searching Dashboard and package views at `fdec0e7bf5` for `.error`, `data-local-error`, `role="alert"` and `refusal` found alerts the selector guard misses. From `docs/developers/{shared-pieces,design-system}.md`, extend [A1912 forms](2026-12-10-a1912-shared-form-messages.md) and reuse [Purchases](2026-12-12-a1912-purchases-list-refusal.md) after close. Exclude unrelated reads (A1799), shell notices (A2037), Till, Setup, boards and business logic.

### Current design

- [A2037 §The rule](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule) and [Refusal line](../../../DESIGN.md#refusal-line), owner 13 Dec 2026. Use `e3` above buttons, retiring `e2`. Keep the floating list box (8 Dec, frames r7b/r9/r10/r14/r16 approved 9 Dec) and [Couldn't load](../../../DESIGN.md#couldnt-load) (round 2, 2 and 7 Dec).
- Retain [current layouts](../../../DESIGN.md#dashboard), including Devices `m7` and Profiles `list` (A1851/A1849, 4 Dec), menu editor 6/7/9 (24 Nov) and Calendar §3 (29 Nov).

### Pieces used

- Under `packages/`, keep `ui-core/src/field-styles.ts` beside fields. Use `ui/src/form-feedback.ts` and `ui-core/src/components/wt-form-actions.ts` (`.error` or `formMessage` with `formMessageStyles` above custom rows).
- Under `packages/ui/src/`, reuse `list-refusal-actions.ts` with `components/wt-banner.ts` below headings (`components/wt-data-table.ts`, `row-refusal`) or atop a scrolling body without buttons. Use `readError` or Dashboard’s `widgets/dashboard-read-notice.ts` for reads, `empty-read-message.ts` for empty results.

## Three-hour PRs

Build after watcher clearance and #6054 lands. Confirm header placements with the watcher before Menus and Calendar. Keep fiscal changes strictly to Dashboard presentation.

Names pair `.ts` with `.test.ts` in `apps/dashboard/src/screens/`, **Widgets** in `../widgets/`, bold packages in `packages/<name>/src/dashboard/`. Parentheses mark source only, + tests only.

| PR | Files and browser tests | Placement and behaviour to prove | Code / test lines |
|---|---|---|---|
| Devices | devices-screen, device-profiles-screen (both .styles) | Float missing-item and copy refusals below headings. Keep existing table read panels. Put other failed reads at their content, using keptRead to float over and grey retained content. One outage panel retries failed reads only. Edit retries that profile. | 130/110 |
| Menus | menus-screen +menus-screen.heading (menu-editor-heading, menu-list-layout), **Widgets** (menu-structure-refusal) menu-preview, menu-publications, set-menu-dishes, menu-patch-dialog (menu-patch-dialog-styles) | Keep stale or failed Publish above header buttons through refresh. Drop “Open its editor” in both i18n/strings.ts and i18n/strings/menu-editor.ts under Dashboard src. Keep success and warnings in Preview. Float late, structure and dish refusals. Patch retains Try again for failed reads and “never published” for empty results. | 150/120 |
| Products | products-screen, **Widgets** add-to-menus, product-browser (product-list-action-feedback, product-availability-actions, product-editor-vat) +product-editor.takeaway-vat-correction | Add to menus retries only the read. Keep the existing ul/li of failed places and reasons as ordinary details, those places selected. Put the saved-product refusal once in the Add footer. Float availability refusals. | 155/110 |
| Backups and receipts | backup-screen +backup-screen.archive-destination +backup-read-group, stream-settings-panel, (department-receipt-editor) +department-receipt-editor.preview, **Widgets** backup-settings-evidence | Show refusals above Run now, Turn off or administrator sign-in. Keep one outage panel. Keep saved-but-not-applied status pending watcher placement. Retry unchanged previews in place, retaining paper and Save errors. | 140/115 |
| Venue | **venue-service** department-settings, service-settings-fields, seasons-window, departments-list, prep-stations-screen, floor-plans-screen | Mark switches and dates inline. Float move, missing station and default refusals without shifting rows. | 110/85 |
| Calendar and rota | **venue-service** painter-frame, paint-grid-parts, season-painter, special-day-painter (special-day-details), opening-hours-screen, **staffing** rota-view, slot-picker, open-slots-menu, staffing-season-painter, staffing-special-day-painter | Check Save above header and phone footer buttons, separate column marks and refresh notices, Copy and fill inside pickers, late refusals over the rota. | 130/95 |
| People | staff-screen +staff-screen.personal-data, profile-screen +profile-screen.personal-data (profile-screen.styles), access-roles-screen, approvals-screen, my-schedule-screen, hours-approval-screen, attendance-corrections-screen +attendance-corrections-screen.export (attendance-corrections-screen.styles), **Widgets** my-hours-panel +my-hours-panel.export, **staffing** staff-roles-screen | Float row and late export refusals. Reuse the approval queue’s Dashboard slot. Preserve sign-in and download controls. | 180/135 |
| Equipment | printers-screen (printers-screen.styles), payments-screen (payments-screen.styles), modules-screen +modules-screen.disconnect, servers-screen +servers-screen.joins, **payments-sumup** sumup-add-reader | Show printer, reader, disconnect and join refusals once. Preserve Bluetooth warnings and pairing retries. | 155/110 |
| Box and alerts | box-status-screen (box-status-styles), diagnostics-screen, cloud-services-screen, email-screen, business-day-start-editor, alerts-screen, **Widgets** alerts-bell | Keep Box status’s line above its read panel. Float refused alert actions separately from system alerts. | 150/105 |
| Sales and forms | dashboard-sales-screen, tax-office-screen, **Widgets** drawer-close-history, copied-bills-list, invoice-customer-dialog, order-detail-dialog +order-detail-dialog.delivery, **bookings** bookings-screen, **adjustments** reasons-screen (reasons-screen-styles), **media** image-library (image-library-styles), **fiscal-verifactu** conflict-recovery, fiscal-filing-screen | Float failed drawer prints. Check exports, delivery, reorder, late deletion, seating in phone dialog versus desktop list and field associations. Delete only Dashboard’s A1912 text in `docs/backlog.md`. | 195/155 |

Before closing each group, trace plain alerts too (alerts-screen:334, order-detail-dialog:607). Record file, line and destination in the PR. Leave unrelated reads and their guard counts to A1799 (units-screen, demo-printer-screen, venue-details-panel clock preview, dashboard-overview-screen, planned-actual-screen, drawer-close-history read, print-job-preview, photo-framing-dialog, calendar-day-box, certificate-card). Remove unused styles only with their forms. Keep unrelated allowances for recovery-pack-card, email-settings-panel, venue-defaults-panel, venue-privacy-panel and hours-record.

Run placement tests before and after each change with `pnpm --filter @waitron/<package> exec vitest run <files>`. Expect failure then success. Check one factual alert without advice, “Request unsuccessful, please try again.” for unknown causes, drafts, Close focus and read recovery preserving action refusals. Remove obsolete allowances, prove restored selectors fail and run `pnpm exec vitest run scripts/shared-refusal-lines.test.ts`. For each PR send Lane P before/after pictures against DESIGN.md at 390 and 1440 px, English and Spanish, both themes.
