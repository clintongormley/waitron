# A2225 · Dashboard loading, empty lists and refusals

## Reuse search

At `14c243cba3`, `rg` across `apps/dashboard/src`, `packages/*/src/dashboard` and Dashboard kit/modules covered watches, catches, retry keys, empty branches, alerts, status text, styles and table bindings. I traced callers against [shared pieces](../../developers/shared-pieces.md) and [design system](../../developers/design-system.md#loading-placeholders). Extend callers using Approvals’ grouped retry and Purchases’ list feedback. Skip the till wrapper’s till-specific words.

**Current design** · [Owner approvals, December 2026](../../../DESIGN.md#current-drawings) · [Round 2](../specs/2026-12-02-one-of-each-ui-design.md#round-2--loading-couldnt-load-nothing-here-a1799) option-L/F/E, A (2 Dec). One pale red panel per outage per page (7/10 Dec), **Try again** on the right (19 Dec). [Refusals](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-rule) state only what failed, above buttons (e3, 13 Dec) or floating over lists (r7b/r9/r10/r14/r16, 9 Dec).

The lane I queue assigns A1912. Its backlog gives no owner wording. The owner chose the shared look in A2037 on 13 Dec, “one look for each kind of error”.

**Pieces used** · `packages/ui/src/first-list-read.ts` (grey shapes at 300 ms, waiting at 5 s), `first-read-notice.ts` (`keptRead`), `empty-read-message.ts` (centred grey sentence after success, one Add in heading), `list-refusal-actions.ts`, `components/wt-{placeholder,data-table,delete-dialog,card,button,modal,dialog,form-actions}.ts` (`formMessage`). Use Dashboard widgets `first-list-read.ts` and `dashboard-read-notice.ts`, modules’ `packages/dashboard-kit/src/codes.ts` (`readFailure`, `panelReadFailure`). Distinguish unreachable box from failed reads. Return retry promises for keyboard focus. Staff keep rows and edits while retrying only failed reads, never writes.

## Remaining sites and files

Under `apps/dashboard/src`, S means screens and W widgets. Modules use `packages/<name>/src/dashboard`. Omit `.ts`. Open PR 1 within three hours. PRs 2 through 4 need separate watcher clearance. At the cited lines, replace blank waits or loading text with FirstListRead, local read errors with dashboardReadNotice (modules use firstReadNotice), empty list text with emptyReadMessage and action errors with formMessage or list-refusal-actions according to placement.

### PR 1 · Lists and reports

The watcher split the work on 22 December at 01:02. Cover Overview, Sales printers, Translations including suggestions, Menus list and editor publication checks, Sales and VAT handover checks and attendance export options. Keep invoice filter validation and retry Invoices More and Adjustments Show more with the same filters and cursor. Show one reset reason for grouped menu failures. Remove only the invoice More backlog sentence for A1799. Include A2223 per the watcher on 21 December at 23:09. Raise the root Node minimum to 26 and remove its backlog entry, bundle and index line. Leave published manifests alone.

The watcher clarified on 22 December at 01:22 that the handover check stays quiet while pending. Explain possibly missing takings in the shared Sales outage or the VAT failure panel. Name translation suggestions in every staff language. Keep paging failures next to Show more.

Design rule change: None. Apply the existing list, read and refusal patterns.

```
Land-check:
product: 220-310
tests: 240-340
files:
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/hours-gl.ts
- apps/dashboard/src/i18n/strings/hours.ts
- apps/dashboard/src/i18n/strings/invoices.ts
- apps/dashboard/src/i18n/strings/language-settings-gl.ts
- apps/dashboard/src/i18n/strings/language-settings.ts
- apps/dashboard/src/i18n/strings/menu-structure-gl.ts
- apps/dashboard/src/i18n/strings/menu-structure.ts
- apps/dashboard/src/i18n/strings/sales-gl.ts
- apps/dashboard/src/i18n/strings/sales.ts
- apps/dashboard/src/i18n/strings/tax-gl.ts
- apps/dashboard/src/screens/content-languages-screen.test.ts
- apps/dashboard/src/screens/content-languages-screen.translate-all.test.ts
- apps/dashboard/src/screens/content-languages-screen.ts
- apps/dashboard/src/screens/dashboard-overview-screen.test.ts
- apps/dashboard/src/screens/dashboard-overview-screen.ts
- apps/dashboard/src/screens/dashboard-sales-screen.test.ts
- apps/dashboard/src/screens/dashboard-sales-screen.ts
- apps/dashboard/src/screens/menu-list-cells.ts
- apps/dashboard/src/screens/menus-screen.heading.test.ts
- apps/dashboard/src/screens/menus-screen.test.ts
- apps/dashboard/src/screens/menus-screen.ts
- apps/dashboard/src/screens/tax-office-screen.test.ts
- apps/dashboard/src/screens/tax-office-screen.ts
- apps/dashboard/src/widgets/attendance-export-dialog.test.ts
- apps/dashboard/src/widgets/attendance-export-dialog.ts
- apps/dashboard/src/widgets/content-suggestions-bar.test.ts
- apps/dashboard/src/widgets/content-suggestions-bar.ts
- apps/dashboard/src/widgets/handover-report-warning.test.ts
- apps/dashboard/src/widgets/handover-report-warning.ts
- docs/backlog.md
- docs/backlog/architecture.md
- docs/backlog/dependencies.md
- docs/superpowers/plans/2026-12-21-i-a2225-dashboard-states.md
- package.json
- packages/adjustments/src/dashboard/adjustment-report-screen.a11y.test.ts
- packages/adjustments/src/dashboard/adjustment-report-screen.test.ts
- packages/adjustments/src/dashboard/adjustment-report-screen.ts
- packages/adjustments/src/dashboard/strings.ts
```

### PR 2 · People, catalogue and search

Use shared loading and retry for W person-edit:581,681 (languages, staff and access roles) and fresh-sign-in:270 (profile). Cover failed reads in W product-browser:893 folder impact, product-editor:1582 and unit-form:580,599 usage, S modifiers-screen:903 and W extra-list-form:1041 lookups. Keep the conflict refusal and Reload button in W menu-patch-dialog:915 and media/image-library:1178. Only a subsequent failed read gets the panel. Use shared empty messages for dashboard-app:3521 navigation search (keep live region), W invoice-customer-dialog:335 results and menu-patch-dialog:1052 matches. Use shared feedback for W menu-online-save:750 copy.

Move menu patch refusal formatting and copy feedback to the listed siblings. Extract product browser and modifier styles and image library refusal helpers if needed to keep the size limits.

Design rule change: None. Apply the existing list, read and refusal patterns.

```
Land-check:
product: 170-400
tests: 100-240
files:
- apps/dashboard/src/dashboard-app.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/dashboard-app.styles.ts
- apps/dashboard/src/screens/modifiers-screen.ts
- apps/dashboard/src/screens/modifiers-screen.test.ts
- apps/dashboard/src/widgets/person-edit.ts
- apps/dashboard/src/widgets/person-edit.test.ts
- apps/dashboard/src/widgets/fresh-sign-in.ts
- apps/dashboard/src/widgets/fresh-sign-in.test.ts
- apps/dashboard/src/widgets/product-browser.ts
- apps/dashboard/src/widgets/product-browser.test.ts
- apps/dashboard/src/widgets/product-editor.ts
- apps/dashboard/src/widgets/product-editor.test.ts
- apps/dashboard/src/widgets/unit-form.ts
- apps/dashboard/src/widgets/unit-form.test.ts
- apps/dashboard/src/widgets/extra-list-form.ts
- apps/dashboard/src/widgets/extra-list-form.test.ts
- apps/dashboard/src/widgets/menu-patch-dialog.ts
- apps/dashboard/src/widgets/menu-patch-dialog.test.ts
- apps/dashboard/src/widgets/invoice-customer-dialog.ts
- apps/dashboard/src/widgets/invoice-customer-dialog.test.ts
- apps/dashboard/src/widgets/menu-online-save.ts
- packages/media/src/dashboard/image-library.ts
- packages/media/src/dashboard/image-library.test.ts
- apps/dashboard/src/widgets/menu-patch-refusals.ts
- apps/dashboard/src/widgets/product-browser-styles.ts
- apps/dashboard/src/widgets/menu-online-copy-status.ts
- apps/dashboard/src/screens/modifiers-screen-styles.ts
- packages/media/src/dashboard/image-library-refusals.ts
- docs/backlog/dashboard.md
```

### PR 3 · Settings, equipment and module windows

- **Loading and failure** · S cloud-services-screen:262,1074 (recovery, billing, emergency, people), diagnostics-screen:417 descriptions, servers-screen:857 handover profile, box-wifi-dialog:133 scan, floor-plan-editor:1468 opening and refresh, printers-screen:4711 / W printer-add-purpose:223 choices, daily-report-mail-form:187, theme-logo-print:172. **Loading** · S device-profiles-list:286 scope and usage, devices-screen:2269 printer choices, W equipment-qr-label:248 printers. **Failures** · S upgrade-settings-dialog:116, payments-screen:2167 discovery, venue-printers-box:180 reread, W equipment-profile-picker:141.
- **venue-service** · opening-hours-screen:1741 with calendar-now:214 and calendar-selection:281 (current month and selected date), special-day-painter:1832 / painter-frame:335 item failure, department-settings:1152 transfer loading, prep-stations-screen:1342 Pass coverage failure and :1265 empty preview. Use wt-delete-dialog’s `readErrorKeepsImpact` as in period-delete-dialog:337 for season-delete-dialog:111 loading (retain `prep.delete_loading` for station-delete-copy:112) and failed impact, preserving Delete when effects are unknown.
- **Empty** · Wi-Fi :236, W reader-used-by:56, print-job-reprint-dialog:137. **Refusals** · S device-profiles-screen:2581 unavailable target, floor-plan-editor:1464 missing zone, email-settings-panel:381 Cloud actions, W equipment-qr-label:205 copy, equipment-nfc-sticker:199 write/lock. Keep CSS in PR 1. In PR 3 remove together the unused Dashboard `.error` selectors and guard allowances (S menu-list-layout, email-settings-panel, recovery-pack-card, venue-defaults-panel, venue-privacy-panel and W hours-record).

Move opening-hours-screen’s inline styles to opening-hours-screen-styles within the current cap.

Design rule change: Retire the Cloud services recovery read failure’s red-line exception. Use the shared failed-read panel and retry only the read.

```
Land-check:
product: 450-700
tests: 230-390
files:
- apps/dashboard/src/screens/cloud-services-screen.ts
- apps/dashboard/src/screens/cloud-services-screen.test.ts
- apps/dashboard/src/screens/diagnostics-screen.ts
- apps/dashboard/src/screens/diagnostics-screen.test.ts
- apps/dashboard/src/screens/servers-screen.ts
- apps/dashboard/src/screens/servers-screen.test.ts
- apps/dashboard/src/screens/box-wifi-dialog.ts
- apps/dashboard/src/screens/box-wifi-dialog.test.ts
- apps/dashboard/src/screens/floor-plan-editor.ts
- apps/dashboard/src/screens/floor-plan-editor.test.ts
- apps/dashboard/src/screens/printers-screen.ts
- apps/dashboard/src/screens/printers-screen.test.ts
- apps/dashboard/src/screens/device-profiles-list.ts
- apps/dashboard/src/screens/devices-screen.ts
- apps/dashboard/src/screens/devices-screen.test.ts
- apps/dashboard/src/screens/upgrade-settings-dialog.ts
- apps/dashboard/src/screens/upgrade-settings-dialog.test.ts
- apps/dashboard/src/screens/payments-screen.ts
- apps/dashboard/src/screens/payments-screen.test.ts
- apps/dashboard/src/screens/venue-printers-box.ts
- apps/dashboard/src/screens/venue-printers-box.test.ts
- apps/dashboard/src/screens/device-profiles-screen.ts
- apps/dashboard/src/screens/device-profiles-screen.test.ts
- apps/dashboard/src/screens/email-settings-panel.ts
- apps/dashboard/src/screens/email-settings-panel.test.ts
- apps/dashboard/src/screens/cloud-services-screen.owner-recovery.test.ts
- apps/dashboard/src/widgets/printer-add-purpose.ts
- apps/dashboard/src/widgets/daily-report-mail-form.ts
- apps/dashboard/src/widgets/daily-report-mail-form.test.ts
- apps/dashboard/src/widgets/theme-logo-print.ts
- apps/dashboard/src/widgets/theme-logo-print.test.ts
- apps/dashboard/src/widgets/equipment-qr-label.ts
- apps/dashboard/src/widgets/equipment-qr-label.test.ts
- apps/dashboard/src/widgets/equipment-profile-picker.ts
- apps/dashboard/src/widgets/reader-used-by.ts
- apps/dashboard/src/widgets/print-job-reprint-dialog.ts
- apps/dashboard/src/widgets/print-job-reprint-dialog.test.ts
- apps/dashboard/src/widgets/equipment-nfc-sticker.ts
- apps/dashboard/src/widgets/equipment-nfc-sticker.test.ts
- apps/dashboard/src/dashboard-app.reader-used-by.test.ts
- packages/venue-service/src/dashboard/opening-hours-screen.ts
- packages/venue-service/src/dashboard/opening-hours-screen.test.ts
- packages/venue-service/src/dashboard/calendar-now.ts
- packages/venue-service/src/dashboard/calendar-now.test.ts
- packages/venue-service/src/dashboard/calendar-selection.ts
- packages/venue-service/src/dashboard/special-day-painter.ts
- packages/venue-service/src/dashboard/special-day-painter.test.ts
- packages/venue-service/src/dashboard/painter-frame.ts
- packages/venue-service/src/dashboard/painter-frame.test.ts
- packages/venue-service/src/dashboard/department-settings.ts
- packages/venue-service/src/dashboard/department-settings.test.ts
- packages/venue-service/src/dashboard/prep-stations-screen.ts
- packages/venue-service/src/dashboard/prep-stations-screen.test.ts
- packages/venue-service/src/dashboard/season-delete-dialog.ts
- packages/venue-service/src/dashboard/season-delete-dialog.test.ts
- packages/venue-service/src/dashboard/opening-hours-screen-styles.ts
- apps/dashboard/src/screens/menu-list-layout.ts
- apps/dashboard/src/screens/recovery-pack-card.ts
- apps/dashboard/src/screens/venue-defaults-panel.ts
- apps/dashboard/src/screens/venue-privacy-panel.ts
- apps/dashboard/src/widgets/hours-record.ts
- scripts/shared-refusal-lines.test.ts
- docs/backlog.md
- docs/backlog/architecture.md
- docs/backlog/dashboard.md
```

### PR 4 · Fiscal Dashboard only

Use the shared empty sentence for fiscal-filing-screen:426 warnings and shared action feedback for certificate-diagnosis:181 copy failure. Check both in their browser suites. Leave the invoice, filing and certificate guides alone unless their words become wrong, then name the affected guides here before editing.

Design rule change: None. Apply the existing empty and refusal patterns.

```
Land-check:
product: 4-35
tests: 8-55
files:
- packages/fiscal-verifactu/src/dashboard/certificate-diagnosis.ts
- packages/fiscal-verifactu/src/dashboard/certificate-diagnosis.test.ts
- packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts
- packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.test.ts
```

**Checks** · Fail then pass sibling `.test.ts` browser cases. Cover waiting → failure → empty in dashboard-overview-screen, retained rows without duplicates in tax-office-screen and adjustment-report-screen, one reset reason in menus-screen, retry focus in fresh-sign-in, no repeated approval in cloud-services-screen.owner-recovery and unchanged Delete choices in season-delete-dialog. Run affected suites and `scripts/{read-error-retry,shared-refusal-lines}.test.ts`.

**Limits and landing** · Keep image-library:1317 (approved f7, 28 Nov), box-status-screen:982 (refused press), opening-hours-year:519 (month note), content-translations-dialog:1124 (More suggestions already uses readError), hours-record:196 daily no-times text, field and row validation, profile-screen passkey value, menu-document-tree root note, menu-preview version, conflict-recovery outcome, missing-order wording, sign-in Read again and command progress. Exclude row links, first setup, apps/setup, till, workforce/hours-ui and the My hours question and day window (lane H). Remove only finished Dashboard lines from A1799/A1912. Compare each changed screen loading, failed and empty beside its option-*.png. Submit each head to the gate with lane P’s pass (390/1440 px, English/Spanish, light/dark). Flag fiscal files for owner review.
