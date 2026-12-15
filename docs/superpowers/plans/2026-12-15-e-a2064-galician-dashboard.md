# A2064 · Dashboard staff screens in Galician

## Reuse search

- `rg -n 'gl-ES|checkWords|dashboardDevice|dashboardSales' scripts/staff-catalogues.test.ts packages/dashboard-kit/src/i18n.ts apps/dashboard/src/i18n` finds staged topic checks and the shared registry. Extend those checks, `registerCatalogue`, `pickLocale` consumers and the existing refusal and alert maps. [Till staging](2026-12-14-e-a1998-galician-final.md) · [Dashboard Catalan staging](2026-12-01-c125-4a-regional-staff.md)
- `rg -n 'contentLanguageNames|readStateGalician|hoursViewGalician|usesRegionalAllergens|registerCatalogue' apps/dashboard packages` finds the shared Galician language names (including the Xunta list), read states, Hours, allergen names and module owners. Reuse those maps and the Till’s sourced terms. [C125 wording and stage 4](../specs/2026-11-30-c125-regional-languages.md) · [Schedule terms](2026-12-14-e-a1998-schedule-transfers.md)

**Current design.** Use sidebar `nav-a1606` 1–10 (26 Nov), Account `d1`–`d4` (11 Dec, with 14 Dec temporary-password wording), Devices `d1`–`d5` and `m1`–`m7` (4 Dec, with 6 Dec number prompt), and report tables and filters (2 Dec, updated 7–8 Dec). For each preview follow its current drawing or the 7 Dec rule for undrawn screens. [Current drawings](../../../DESIGN.md#current-drawings)

**Pieces used.** Reuse `wt-language-chooser`, `wt-data-table`, `wt-date-range-filter`, `period-stepper.ts`, `wt-dialog`, `wt-combobox`, `wt-form-actions`, `dashboard-read-notice.ts`, pairing cards and fields, and shared formats. [Shared pieces](../../developers/shared-pieces.md)

## Batches

Each row lands one PR within three hours and expands the staged preview. At `df3b9dbb08`, loading the actual catalogues and counting missing `gl-ES` entries by English key found 4,817 in Dashboard (including Kit’s 14) and 1,965 in nine module maps. Counts below cover those 6,782 keys. Line estimates also allow for refusals, inline wording, help and accessible names. Use Galician topic files in Dashboard `i18n/strings/` and add Galician entries in shared module files. Coordinate any new map or check layout with Lane K before its first edit, especially rows 3, 8, 14 and 18–22. Shared files include core `i18n/{strings,codes,domain,alert-messages}.ts`, Kit’s `i18n.ts`, `strings.ts` and contribution `contract.ts`, module catalogues and `scripts/staff-catalogues.test.ts`.

| PR and area | Owners and representative cases | Keys | Product + test lines |
| --- | --- | ---: | ---: |
| 1. Shell, sign-in, Account and shared controls | `sign-in-shell`. Kit registry and preloaded table words, core `regionalDashboardCatalogues` and parity helpers accept `gl-ES`. `login-screen`, Kit `i18n` and `table-strings`. | 287 | 400 + 60 |
| 2. Users and access roles | `users-and-access-roles`, `domain.ts`, `permissions.ts`. `staff-screen`, `access-roles-screen`. | 158 | 240 + 35 |
| 3. Attendance, schedule, rota and Staff roles | Core Hours keys, Workforce and Staffing `dashboard/strings.ts`. `my-schedule-screen`, `rota-screen`. | 387 | 550 + 55 |
| 4. Devices and profiles | `devices`, domain and equipment names. `devices-screen`, `device-profiles-screen`. | 358 | 500 + 50 |
| 5. Printers and print queue | `printers`, UI `printer-detail.ts`. `printers-screen` queue and calibration cases. | 461 | 630 + 45 |
| 6. Servers, handover intervals and Backups | `servers`, `handover-intervals`, `backups`, `backup-recovery`. `servers-screen.joins`, `backup-screen`. | 394 | 550 + 40 |
| 7. Box status, Alerts and Diagnostics | Topic maps plus `i18n/{codes,alert-messages}.ts` and Kit alerts. `box-status-screen`, `alerts-screen`, `diagnostics-screen`. | 295 | 550 + 60 |
| 8. Cloud services and Email | Core `cloud.*`, `members.*` and `email.*`. `cloud-services-screen`, `email-screen`. | 236 | 320 + 35 |
| 9. Venue settings, receipts and Translations | `venue-settings`, `language-settings`. `venue-languages-panel`. | 336 | 470 + 40 |
| 10. Appearance | `appearance`, shared sample product naming. `theme-words`. | 232 | 310 + 30 |
| 11. Products, catalogue dialogs and image library | `products`, `product-dialogs`, `catalogue-pages`, Media strings. Route `domain.ts` allergens to shared names. `products-screen`, `image-library`. | 558 | 740 + 60 |
| 12. Menus, publishing and Set menus | `menu-structure`, `menu-editor`, `menu-publishing`, `set-menus`. `menus-screen`, `set-menus-screen`. | 327 | 470 + 40 |
| 13. Guest-menu controls, previews and prices | `menu-editor` and core `customer_menu.*`, `menu_preview.*`, `menu_prices.*`. `menus-screen.customer-preview`, `menu-customer-style-dialog`. | 236 | 350 + 35 |
| 14. Overview, Orders and Adjustments | `overview`, `orders` and Adjustments strings. `adjustment-report-screen`, `orders-screen`. | 388 | 530 + 45 |
| 15. Sales & takings and Till help | `sales` and Till `i18n/help-strings.ts`. `dashboard-sales-screen` and the existing correction-help case. | 100 | 175 + 35 |
| 16. Card readers and Check card payments | `card-readers`, `payment-checks`, Stripe and SumUp strings. `payments-screen.bill-recovery` and provider panel tests. | 322 | 500 + 50 |
| 17. Invoices, Tax office, VAT and Purchases | `invoices`, `vat-return` and core Purchasing terms. `tax-office-screen`, `handover-intervals-screen` and `purchases-screen`. | 251 | 370 + 45 |
| 18. Fiscal filing, certificate and conflict | Fiscal Dashboard and linked custodian words. `fiscal-filing-screen`, Dashboard `conflict-recovery`. | 311 | 500 + 50 |
| 19. Floor plans, zones and Bookings | Core floor keys, Venue Service and Bookings strings. `floor-plans-screen`, `bookings-screen`. | 247 | 360 + 40 |
| 20. Calendar and seasons | Venue Service strings, `day-name-words.ts`, `painter-labels.ts`. `calendar-grid`, `calendar-day-names`. | 204 | 315 + 35 |
| 21. Opening hours and periods | Venue Service strings. `opening-hours-screen`, `periods-list`. | 453 | 580 + 45 |
| 22. Prep stations, routes and Modules | Venue Service prep and routing keys, `dashboard-modules/src/i18n/module-labels.ts`. `prep-stations-screen`, `modules-screen`. | 241 | 350 + 40 |

**Cross-screen checks.** Compare Till `device.join_approval_link`, `device.join_dashboard_add` and `device.join_waiting_pair` against the Dashboard’s composed hardware and Devices labels, `devices.add` and `devices.pair`. Exercise pairing through the number and confirmation. After Shell lands, match `sales.title` to `nav.sales` and quote `nav.sales` and `sales.export_accountant` in Galician `help.deferred_close`. Make the correction-help test compare `gl-ES` labels, and remove that completed dependency from the language backlog. Lane K owns the four Galician built-in role names and same-name role work. Verify the four names and seed identical custom names in the release candidate to check lists, filters and pickers. [Till release checks](2026-12-11-h-a1998-galician-till.md) · [Language backlog](../../backlog/languages.md)

**Release.** Start each cut with failing catalogue and screen checks. Reuse `checkWords` for missing keys, refusals, alert variants, plurals, placeholders, markup and links. Send Lane P Galician pictures at 390 and 1440 px in both themes. Land each cut on green current-head CI and update the backlog. Before handoff, check whole-catalogue parity and guide anchors. In the release candidate check Dashboard sign-in, a setting, locale persistence and stale replies, date and plural wording, and Till pairing, sign-in, reload and a sale. Galician setup remains a release dependency for watcher placement. Lane K owns the shared offer, guide publication, server mail and export wording, and cross-surface release after Catalan and Valencian.
