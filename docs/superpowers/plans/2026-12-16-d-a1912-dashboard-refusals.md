# A1912-DASH · Show Dashboard refusals where staff acted

## Reuse search

Searching Dashboard and package views at `fdec0e7bf5` for `.error`, `data-local-error`, `role="alert"` and `refusal` found alerts the selector guard misses. Shared pieces below come from `docs/developers/{shared-pieces,design-system}.md`.

### Current design

- **Used** — [A2037 §The rule](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule) and [Refusal line](../../../DESIGN.md#refusal-line), owner 13 Dec 2026. Use `e3` above form buttons. Keep the floating list box (8 Dec, frames r7b/r9/r10/r14/r16 approved 9 Dec) and [Couldn’t load](../../../DESIGN.md#couldnt-load) (round 2, 2 and 7 Dec).
- **Used** — Retain [current layouts](../../../DESIGN.md#dashboard), including Devices `m7` and Profiles `list` (A1851/A1849, 4 Dec), menu editor 6/7/9 (24 Nov) and Calendar §3 (29 Nov).
- **Used** — Reuse the Box status red line’s position under the heading (`DESIGN.md, Couldn’t load, Box status`) and the painter’s refusal slot under the top bar or above phone footer buttons (`painter-frame.ts:334,342`). Lane P checks both placements in the pictures. No new drawing.
- **Not used** — Retired `e2`, local error styles and `wt-notice` for refusals. Unrelated reads (A1799), shell notices (A2037), Till, Setup, boards and business logic stay out of scope.

### Pieces used

- **Used** — Extend [A1912 forms](2026-12-10-a1912-shared-form-messages.md). Under `packages/`, keep `ui-core/src/field-styles.ts` beside fields. Use `ui/src/form-feedback.ts` and `ui-core/src/components/wt-form-actions.ts` (`.error` or `formMessage` with `formMessageStyles` above custom rows).
- **Used** — Follow [Purchases](2026-12-12-a1912-purchases-list-refusal.md) after close. Under `packages/ui/src/`, use `list-refusal-actions.ts` with `components/wt-banner.ts` below headings (`components/wt-data-table.ts`, `row-refusal`) or atop a scrolling body without buttons.
- **Used** — In every group, if a related read or Edit fails, show `dashboardReadNotice` (`widgets/dashboard-read-notice.ts`) inline under the page heading as in Approvals. Keep the rows usable. Use the table’s `readError` panel only when the list itself fails. For an outage, show one panel with one **Try again** that retries only the failed reads (Lane D watcher, 16 Dec 2026, 23:51).
- **Used** — Keep `empty-read-message.ts` for empty results. A1799 now owns the Devices and Device profiles list reads that A1912 forms left with A1915. Keep the panels from #6088.

## Three-hour PRs

The watcher cleared this plan on 16 Dec. Use the shared line from #6054. Keep fiscal changes strictly to Dashboard presentation.

Names pair `.ts` with `.test.ts` in `apps/dashboard/src/screens/`, **Widgets** in `../widgets/`, bold packages in `packages/<name>/src/dashboard/`. Parentheses mark source only, + tests only.

| PR | Files and browser tests | Placement and behaviour to prove | Code / test lines |
|---|---|---|---|
| Devices | devices-screen, device-profiles-screen (both .styles) | Float missing-item and copy refusals below headings. Keep existing table read panels. If Edit fails, **Try again** reloads only that profile. | 130/110 |
| Menus | menus-screen +menus-screen.heading (menu-editor-heading, menu-list-layout), **Widgets** (menu-structure-refusal) menu-preview, menu-publications, set-menu-dishes, menu-patch-dialog (menu-patch-dialog-styles) | Keep the red line for a stale or failed Publish under the heading through refresh. Drop “Open its editor” in both i18n/strings.ts and i18n/strings/menu-editor.ts under Dashboard src. Keep success and warnings in Preview. Float late, structure and dish refusals. Patch retains Try again for failed reads and “never published” for empty results. | 150/120 |
| Products | products-screen, **Widgets** add-to-menus, product-browser (product-list-action-feedback, product-availability-actions, product-editor-vat) +product-editor.takeaway-vat-correction | Add to menus retries only the read. Keep the existing ul/li of failed places and reasons as ordinary details, those places selected. Put the saved-product refusal once in the Add footer. Float availability refusals. | 155/110 |
| Backups and receipts | backup-screen +backup-screen.archive-destination +backup-read-group, stream-settings-panel, (department-receipt-editor) +department-receipt-editor.preview, **Widgets** backup-settings-evidence | Show refusals above Run now, Turn off or administrator sign-in. Keep one outage panel. While `reloadErrorCode` is set, show “Saved, but the box could not load the new settings.” and the detail from `#reloadFailedDetail` with `formMessage` in the status card directly above Run now / Edit settings / Turn off. Add no retry or `wt-notice` for that line. Retry unchanged previews in place, retaining paper and Save errors. | 140/115 |
| Venue | **venue-service** department-settings, service-settings-fields, seasons-window, departments-list, prep-stations-screen, floor-plans-screen | Mark switches and dates inline. Float move, missing station and default refusals without shifting rows. | 110/85 |
| Calendar and rota | **venue-service** painter-frame, paint-grid-parts, season-painter, special-day-painter (special-day-details), opening-hours-screen, **staffing** rota-view, slot-picker, open-slots-menu, staffing-season-painter, staffing-special-day-painter | Show the Save refusal under the top bar or directly above the buttons in a phone footer. Keep column marks and refresh notices separate, Copy and fill inside pickers, late refusals over the rota. | 130/95 |
| People | staff-screen +staff-screen.personal-data, profile-screen +profile-screen.personal-data (profile-screen.styles), access-roles-screen, approvals-screen, my-schedule-screen, hours-approval-screen, attendance-corrections-screen +attendance-corrections-screen.export (attendance-corrections-screen.styles), **Widgets** my-hours-panel +my-hours-panel.export, **staffing** staff-roles-screen | Float row and late export refusals. Reuse the approval queue’s Dashboard slot. Preserve sign-in and download controls. | 180/135 |
| Equipment | printers-screen (printers-screen.styles), payments-screen (payments-screen.styles), modules-screen +modules-screen.disconnect, servers-screen +servers-screen.joins, **payments-sumup** sumup-add-reader | Show printer, reader, disconnect and join refusals once. Preserve Bluetooth warnings and pairing retries. | 155/110 |
| Box and alerts | box-status-screen (box-status-styles), diagnostics-screen, cloud-services-screen, email-screen, business-day-start-editor, alerts-screen, **Widgets** alerts-bell | Keep Box status’s line above its read panel. Float refused alert actions separately from system alerts. | 150/105 |
| Sales and forms | dashboard-sales-screen, tax-office-screen, **Widgets** drawer-close-history, copied-bills-list, invoice-customer-dialog, order-detail-dialog +order-detail-dialog.delivery, **bookings** bookings-screen, **adjustments** reasons-screen (reasons-screen-styles), **media** image-library (image-library-styles), **fiscal-verifactu** conflict-recovery, fiscal-filing-screen | Float failed drawer prints. Check exports, delivery, reorder, late deletion, seating in phone dialog versus desktop list and field associations. In `docs/backlog.md`, add the excluded reads and their guard allowances to A1799 before deleting only Dashboard’s part of A1912. | 195/155 |

Before closing each group, trace plain alerts too (alerts-screen:334, order-detail-dialog:607). Record file, line and destination in the PR. Remove unused styles only with their forms. Keep unrelated allowances for recovery-pack-card, email-settings-panel, venue-defaults-panel, venue-privacy-panel and hours-record.

Before the last PR, recheck the excluded reads against `scripts/shared-refusal-lines.test.ts`. At `adb8e1796f`, `units-screen.ts`, `dashboard-overview-screen.ts`, `drawer-close-history.ts` (read only), `photo-framing-dialog.ts`, `calendar-day-box.ts` and `certificate-card.ts` each have one `.error` allowance. Hand only outstanding reads and their current allowances to A1799. Demo printer, venue details, Planned vs actual and print job preview no longer have those allowances.

Run placement tests before and after each change with `pnpm --filter @waitron/<package> exec vitest run <files>`. Expect failure then success.

Test appearance and `role="alert"` once at `formMessage`, `wt-form-actions` and `ListRefusalActions`, and the unknown-cause sentence “Request unsuccessful, please try again.” once at `codeMessage`. Each screen checks only placement, factual wording without advice and that a successful read leaves the action refusal visible. Check the fallback there only if the screen chooses the words itself. Keep existing draft and Close focus checks.

Remove obsolete allowances, prove restored selectors fail and run `pnpm exec vitest run scripts/shared-refusal-lines.test.ts`. For each PR send Lane P before/after pictures against DESIGN.md at 390 and 1440 px, English and Spanish, both themes.
