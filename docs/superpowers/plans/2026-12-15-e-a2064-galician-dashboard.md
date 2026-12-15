# A2064 · Dashboard staff screens in Galician

## Reuse search

- `rg -n 'gl-ES|checkWords|dashboardDevice|dashboardSales' scripts/staff-catalogues.test.ts packages/dashboard-kit/src/i18n.ts apps/dashboard/src/i18n` finds staged topic checks and the shared registry. Extend those checks, `registerCatalogue`, `pickLocale` consumers and the existing refusal and alert maps. [Till staging](2026-12-14-e-a1998-galician-final.md) · [Dashboard Catalan staging](2026-12-01-c125-4a-regional-staff.md)
- `rg -n 'contentLanguageNames|readStateGalician|hoursViewGalician|usesRegionalAllergens|registerCatalogue' apps/dashboard packages` finds the shared Galician language names (including the Xunta list), read states, Hours, allergen names and module owners. Reuse those maps and the Till’s sourced terms. [C125 wording and stage 4](../specs/2026-11-30-c125-regional-languages.md) · [Schedule terms](2026-12-14-e-a1998-schedule-transfers.md)

**Current design.** Use sidebar `nav-a1606` 1–10 (26 Nov), Account `d1`–`d4` (11 Dec, with 14 Dec temporary-password wording), Devices `d1`–`d5` and `m1`–`m7` (4 Dec, with 6 Dec number prompt), and report tables and filters (2 Dec, updated 7–8 Dec). For each preview follow its current drawing or the 7 Dec rule for undrawn screens. [Current drawings](../../../DESIGN.md#current-drawings)

**Pieces used.** Reuse `wt-language-chooser`, `wt-data-table`, `wt-date-range-filter`, `period-stepper.ts`, `wt-dialog`, `wt-combobox`, `wt-form-actions`, `dashboard-read-notice.ts`, pairing cards and fields, and shared formats. [Shared pieces](../../developers/shared-pieces.md)

## Batches

Each row lands one PR within three hours and expands the staged preview. At `df3b9dbb08`, loading the actual catalogues and counting missing `gl-ES` entries by English key found 4,817 Dashboard keys (including Kit’s 14), 1,965 in the `dashboard/strings.ts` maps of Adjustments, Bookings, VeriFactu, Media, Stripe, SumUp, Staffing, Venue Service and Workforce, and 35 module labels. The audit also counted 526 refusals and 231 alert entries. Total estimate for 22 PRs is 10,045 product and 970 test lines. Estimates include name tables, inline wording, help and accessible names. Add Dashboard maps in `i18n/strings/*-gl.ts` and compose them in `i18n/strings.ts`. Add Galician entries in shared module files. Coordinate new shared map or check layouts with Lane K before editing, including Media and both payment providers. Shared files include core `i18n/{strings,codes,domain,alert-messages}.ts`, Kit’s `i18n.ts`, `strings.ts` and contribution `contract.ts`, module catalogues and `scripts/staff-catalogues.test.ts`.

| PR and area | Owners and representative cases | Keys | Refusals and alerts | Product + test lines |
| --- | --- | ---: | ---: | ---: |
| 1. Shell, sign-in, Account and shared controls | `sign-in-shell`. Kit registry and preloaded table words, core `regionalDashboardCatalogues` and parity helpers accept `gl-ES`. `login-screen`, Kit `i18n` and `table-strings`. | 287 | 33 | 400 + 60 |
| 2. Overview, Orders and Adjustments | `overview`, `orders` and Adjustments strings. `adjustment-report-screen`, `orders-screen`. | 388 | 15 | 530 + 45 |
| 3. Sales & takings and Till help | `sales` and Till `i18n/help-strings.ts`. `dashboard-sales-screen` and the existing correction-help case. | 100 | 3 | 175 + 35 |
| 4. Users and access roles | `users-and-access-roles`, `domain.ts`, `permissions.ts`. `staff-screen`, `access-roles-screen`. | 158 | 35 | 240 + 35 |
| 5. Attendance, schedule, rota and Staff roles | Core Hours keys, Workforce and Staffing `dashboard/strings.ts`. `my-schedule-screen`, `rota-screen`. | 387 | 19 | 550 + 55 |
| 6. Devices and profiles | `devices`, domain and equipment names. `devices-screen`, `device-profiles-screen`. Compare Galician pairing labels in `staff-catalogues.test.ts`. | 358 | 28 | 500 + 50 |
| 7. Printers and print queue | `printers`, UI `printer-detail.ts`. `printers-screen` queue and calibration cases. | 461 | 27 | 630 + 45 |
| 8. Servers, handover intervals and Backups | `servers`, `handover-intervals`, `backups`, `backup-recovery`. `servers-screen.joins`, `backup-screen`. | 394 | 119 | 550 + 40 |
| 9. Box status, Alerts and Diagnostics | Topic maps plus `i18n/{codes,alert-messages}.ts` and Kit alerts. `box-status-screen`, `alerts-screen`, `diagnostics-screen`. | 295 | 249 | 790 + 60 |
| 10. Cloud services and Email | Core `cloud.*`, `members.*` and `email.*`. `cloud-services-screen`, `email-screen`. | 236 | 36 | 320 + 35 |
| 11. Venue settings, receipts and Translations | `venue-settings`, `language-settings`. `venue-languages-panel`. | 336 | 24 | 470 + 40 |
| 12. Appearance | `appearance`, shared sample product naming. `theme-words`. | 232 | 2 | 310 + 30 |
| 13. Products, catalogue dialogs and image library | `products`, `product-dialogs`, `catalogue-pages`, Media strings. Route `domain.ts` allergens to shared names. `products-screen`, `image-library`. | 558 | 37 | 740 + 60 |
| 14. Menus, publishing and Set menus | `menu-structure`, `menu-editor`, `menu-publishing`, `set-menus`. `menus-screen`, `set-menus-screen`. | 327 | 34 | 470 + 40 |
| 15. Guest-menu controls, previews and prices | `menu-editor` and core `customer_menu.*`, `menu_preview.*`, `menu_prices.*`. `menus-screen.customer-preview`, `menu-customer-style-dialog`. | 236 | 6 | 350 + 35 |
| 16. Card readers and Check card payments | `card-readers`, `payment-checks`, Stripe and SumUp strings. `payments-screen.bill-recovery` and provider panel tests. | 322 | 23 | 500 + 50 |
| 17. Invoices, Tax office, VAT and Purchases | `invoices`, `vat-return` and core Purchasing terms. `tax-office-screen`, `handover-intervals-screen` and `purchases-screen`. | 251 | 24 | 370 + 45 |
| 18. Fiscal filing, certificate and conflict | Fiscal Dashboard strings and `conflict-recovery-strings.ts`. `fiscal-filing-screen`, Dashboard `conflict-recovery`. | 311 | 4 | 500 + 50 |
| 19. Floor plans, zones and Bookings | Core floor keys, Venue Service and Bookings strings. `floor-plans-screen`, `bookings-screen`. | 247 | 28 | 360 + 40 |
| 20. Calendar and seasons | Venue Service strings, `day-name-words.ts`, `painter-labels.ts` and Kit `calendar-colour-names.ts`. `calendar-grid`, `calendar-day-names`. | 204 | 0 | 315 + 35 |
| 21. Opening hours and periods | Venue Service strings. `opening-hours-screen`, `periods-list`. | 453 | 1 | 580 + 45 |
| 22. Prep stations, routes and Modules | Venue Service prep and routing keys, `dashboard-modules/src/i18n/module-labels.ts`. `prep-stations-screen`, `modules-screen`. | 276 | 10 | 395 + 40 |

**Cross-screen checks.** Compare Till `device.join_approval_link`, `device.join_dashboard_add` and `device.join_waiting_pair` against the Dashboard’s composed hardware and Devices labels, `devices.add` and `devices.pair`. Exercise pairing through the number and confirmation. After Shell lands, match `sales.title` to `nav.sales` and quote `nav.sales` and `sales.export_accountant` in Galician `help.deferred_close`. Make the correction-help test compare `gl-ES` labels, and remove that completed dependency from the language backlog. The watcher’s 14 Dec A1998 schedule-transfer clearance keeps the four built-in role names with Lane K. Users shows the existing English fallback for those names until Lane K stages them. Lane K also owns same-name role work. Verify the four names and seed identical custom names in the release candidate to check lists, filters and pickers. [Till release checks](2026-12-11-h-a1998-galician-till.md) · [Language backlog](../../backlog/languages.md)

**Release.** Start each cut with failing catalogue and screen checks. Reuse `checkWords` for missing keys, refusals, alert variants, plurals, placeholders, markup and links. Send Lane P Galician pictures at 390 and 1440 px in both themes. Land each cut after Lane P clears the pictures and current-head CI is green. Update the backlog. Before handoff, check whole-catalogue parity and guide anchors. In the release candidate check Dashboard sign-in, a setting, locale persistence and stale replies, date and plural wording, and Till pairing, sign-in, reload and a sale. Galician setup remains a release dependency for watcher placement. Lane K owns the shared offer, guide publication, server mail and export wording, and cross-surface release after Catalan and Valencian.
