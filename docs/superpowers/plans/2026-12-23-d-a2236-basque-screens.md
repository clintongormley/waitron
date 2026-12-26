# A2236 · Lane D · Twelve Basque staff screen previews

## Reuse search

- `rg 'eu-ES|gl-ES' apps/{till,dashboard,setup}/src/i18n` → extend [T1 (#6768)](2026-12-22-k-a2236-basque.md) via `packages/shared/src/staff-catalogue.ts`. Follow Galician’s catalogue layout. Keep T1, the four card messages and `i18n/nutrition-names.ts` staff allergy terms.
- Reuse topic selectors and `checkWords` in `scripts/staff-catalogues.test.ts`. Compare with English. At `7dca2bb3d4`, D’s `receipts/a2236/catalogues.txt` shows 8,267 missing entries (till 2,531, Dashboard 4,857, Setup 879).
- Share the fallback selection in `packages/shared/src/galician-format.ts` with separate Basque locale data and `packages/ui/src/i18n/{read-state-strings,box-time}.ts` in place. Reuse pairing, sign-in, sale, clock and restore flows. Separate Setup’s on-screen wording from paper selection in `master-key-words.ts`.

## Current design

Follow [Current drawings](../../../DESIGN.md#current-drawings) and later decisions. Owner approvals below are from 2026. Keep undrawn screens as built on main (7 Dec).

- Till redesign §9 Jobs `f1/f3/f4` (10 Dec), A2084 §§3–4 `o1/o6` (16–17 Dec, counters first), A2037 refusals `e1b/e3` (13 Dec). Order §§1–2, 5, 7, 10 `b1/b3/b5/b6` and A1988 Counter `c1–6` (9 Dec), Allergies `a1–5` (14 Dec), A2008 §3 `k1–9/k12–19` (11 Dec). Till §7 Pay `o/q/r`, Find `be/bf` (26 Nov), hours and drawer `ca–ce` (27 Nov), refund §4 `1–8` (8 Dec).
- Dashboard sidebar `nav-a1606` (26 Nov), A2010 §§5–6 `d1–4` (11 Dec, revised 14 Dec), roles `list-desktop` and printers `p1–9` (1 Dec), A1851 `d1–5/m1–7` and A1854 `r1–7/r9–14` (4 Dec). Languages §4 `2–9` (28 Nov), Appearance `f1–10` and Calendar §3 `q1b–q4b` (29 Nov), Products `b2` and Menu editor `6/7/9` (24 Nov).
- One-of-each rounds 11–13 `option-report-A/option-filters-A/pB-recovery` (2 Dec), A2158 Review through pack `1–5` (20 Dec, pack sequence updated 22 Dec), A1612 restore check and waiting (13–14 Dec).

## Pieces used

Keep [Formats](../../../DESIGN.md#formats) and [Patterns](../../../DESIGN.md#patterns) with the [shared pieces](../../developers/shared-pieces.md) and [their inputs](../../developers/design-system.md).

- Under `packages/`, use `shared/src/{date-time,money-format,percent-format,duration-format,list}.ts` and `ui/src/{period-stepper,first-read-notice,empty-read-message}.ts` for values, periods and list states.
- `ui/src/components/wt-{placeholder,banner,data-table,date-range-filter,language-chooser,sheet,dialog,box-time-dialog}.ts` keep loading, notices, rows, filters, choices and windows. `ui-core/src/components/wt-{input,button,form-actions}.ts` keep fields, actions and refusal lines.
- Under `apps/`, reuse `till/src/widgets/{numeric-pad,notice-strip,order-foot,refusal-box,kitchen-allergy-block}.ts` and the box page renderers in `server/src/guide-pages.ts`.

## One plan read, then one routine PR per row

**Local previews only.** The watcher’s 23 Dec 02:20 handoff in `~/waitron-campaign-d/questions.md` replaces K’s T2 hold and grouping. Leave `SUPPORTED_LOCALES`, detection, choosers, public Help, guest menus, mail, print, downloads, guides, legal text and fiscal behaviour unchanged. The watcher asked for “twelve pull requests, one family each, T2 first”. Include only code needed for each preview in its PR. Native review remains open. Only the owner can release Basque.

| PR | Family | Preview and prove |
|---|---|---|
| 1 | T2 · Shared dates and loading | Jobs (one/many), yesterday, waiting, failed and empty lists. In English and Spanish Chromium check Basque fallbacks for dates, times, durations, relative time, lists, counts, money, percentages and decimal input. Check the long date against «2026(e)ko urt. 15(a)» where the same style applies (docs/backlog/languages.md:137). Check the five direct Intl sites listed below and reuse shared formatters where they fall back incorrectly. Compare native results where supported, preserve Galician and cite Basque data in the Unicode CLDR notice. |
| 2 | T3 · Till recovery | Offline reload in another browser language honours saved Basque only in the test list offering it. Check trust, clock and staff notices. |
| 3 | T4–5 · Order service | Hold, Send, late send, stale draft, parked Counter order and matching help. Change an allergy and compare personal and shared warnings on Station, Pass and display. |
| 4 | T6–8 · Settlement and shift close | Cash, card shortfall, discounts, Find, refunds, deferred bills, invoice delivery, hours, transfers and drawer close. Compare a saved €43.50 sale and date on venue tablets (A2109). Check all till keys. |
| 5 | D1–2 · Access and sales | Login refusal, Account, Overview, Orders, adjustments, Sales, hours, rota and Users. Check four built-in roles against same-name custom roles for qualifier, status, sort order and selected IDs. |
| 6 | D3 + D9 · Hardware | Match pairing to T1. Check profiles, printers, queue, Stripe and SumUp pairing, card checks and bill recovery refusal. |
| 7 | D4–5 · Box management | Spare join, switch, backups, Cloud and email settings. Match Box status to Alerts. Verify Diagnostics, Invoices, Tax office and Purchases totals and substitutions. |
| 8 | D6 · Venue settings | Receipt preview, Appearance and Translations. Distinguish Valencian from Catalan in the picker (A419). Preserve defaults. |
| 9 | D7–8 · Catalogue | Products, modifiers, images, menus, set menus, prices and publishing. Match diets and allergens to T1. Preserve venue names and guest language. |
| 10 | D10–12 · Modules | Filing, certificate, anonymous conflict recovery, key, clock, bookings, floor plans, Calendar, holidays, seasons, hours, periods, departments, stations and routes. Check every Dashboard and module key. |
| 11 | S1–2 · Setup and restore | Owner, venue, language, Review, clock, pack screen, replacement, emergency switch and Finish. Match D4 actions. Check every Setup key. Test that the server still refuses a Basque declaration and records the selected supported language. |
| 12 | S3–4 · Public box pages | Trust, connection, callback, declaration frame, print setup, waiting, restricted, spare and recovery. Extend `WaitingUiLocale` with all tables together. Offer Basque only in the test fixture for `BOX_LANGUAGES` and pass the locale to the renderer. Verify public detection still excludes it. Switching language preserves the answer and return link without resubmitting. |

**Stop after PR 3, before T6.** Take start and end readings of time and allowance for each family and isolate its sessions from concurrent work. Report hours and allowance spent on each of the first three families separately, including drafting and reading, with receipts. Wait for the watcher.

- [ ] Recount against current English. Use drafting subagents and one independent wording reader per family, working through PRs 4, 7 and 10 in topic batches. Check Spanish context and `~/waitron-campaign-shared/basque-words.md`. Flag **Read** rows and uncertainties for native review. Refusals state what failed, preserving [exceptions](../../developers/conventions-ui.md#refusals-name-a-self-service-next-step).
- [ ] Watch missing words or wrong formatting fail first. Fill the owning maps. Rerun `pnpm exec vitest run scripts/staff-catalogues.test.ts` and `pnpm --filter @waitron/<package> exec vitest run <suite>` below. Check counts, raw keys before fallback, plurals, substitutions, tags, links, help, accessible names and rendered controls.
- [ ] Give P local pictures of each row including errors at 390 and 1280 px, both themes, Basque alongside English and Spanish. After `finish-branch` and P’s “ready for the owner”, file D/A2236 in `~/waitron-campaign-shared/landing/requests/<PR>` with absolute plan and report paths and the exact heading below. Mark ready-to-land. Only the watcher lands.

<details>
<summary>Landing checks · added lines by family from K’s receipts/a2236/full-plan.md and the topic estimates at 511c100d54</summary>

### 01 T2 · Shared dates and loading

    Land-check:
    product: 350-650
    tests: 100-180
    files:
    - packages/ui/src/components/wt-combobox-picked-values.ts
    - packages/adjustments/src/dashboard/reason-tables.ts
    - packages/bookings/src/dashboard/booking-payment-dialog.ts
    - apps/till/src/widgets/booking-payments-pay.ts
    - apps/dashboard/src/screens/email-screen.ts
    - scripts/staff-catalogues.test.ts
    - packages/shared/src/date-time*.ts
    - packages/shared/src/duration-format*.ts
    - packages/shared/src/galician-format.ts
    - packages/shared/src/number-format.ts
    - packages/shared/src/money-format.test.ts
    - packages/shared/src/percent-format*.ts
    - packages/shared/src/list*.ts
    - packages/shared/src/i18n/form-counts*.ts
    - packages/shared/src/i18n/*-date-format*.ts
    - packages/shared/src/i18n/relative-time-format*.ts
    - packages/ui/src/i18n/*formats.test.ts
    - packages/ui/src/i18n/read-state-strings*.ts
    - packages/ui/src/i18n/box-time.ts
    - packages/ui/src/components/wt-box-time-dialog.languages.test.ts
    - packages/ui/src/components/wt-relative-time.ts
    - packages/ui-core/src/decimal-input*.ts
    - apps/till/src/i18n/strings.ts
    - apps/till/src/i18n/codes.ts
    - apps/till/src/i18n/help-strings.ts
    - deploy/third-party/unicode-cldr/README.md
    - docs/developers/shared-pieces.md
    - docs/developers/design-system.md
    - docs/backlog/languages.md

### 02 T3 · Till recovery

    Land-check:
    product: 185-350
    tests: 25-65
    files:
    - scripts/staff-catalogues.test.ts
    - apps/till/src/i18n/strings.ts
    - apps/till/src/i18n/codes.ts
    - apps/till/src/i18n/help-strings.ts
    - apps/till/src/i18n/strings/recovery.ts
    - apps/till/src/i18n/offline-strings.ts
    - apps/till/src/i18n/staff-notices.test.ts
    - apps/till/src/offline-navigation.test.ts
    - apps/till/src/trust-instructions.test.ts
    - docs/backlog/languages.md

### 03 T4–5 · Order service

`till-station-board.ts` uses the shared list formatter for merged station names.
`till-station-screen.test.ts` checks the Basque conjunction in the Columns window.
`till-pass-screen.allergy.test.ts` checks shared allergy warnings on Pass and the monitor.

    Land-check:
    product: 865-1325
    tests: 55-145
    files:
    - apps/till/src/i18n/strings/floor-eu.ts
    - apps/till/src/i18n/strings/table-allergies.ts
    - apps/till/src/i18n/strings/recovery.ts
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md
    - apps/till/src/screens/till-station-board.ts
    - apps/till/src/screens/till-station-screen.test.ts
    - apps/till/src/screens/till-pass-screen.allergy.test.ts
    - scripts/staff-catalogues.test.ts
    - apps/till/src/i18n/strings.ts
    - apps/till/src/i18n/codes.ts
    - apps/till/src/i18n/help-strings.ts
    - apps/till/src/i18n/strings/order-eu.ts
    - apps/till/src/i18n/strings/kitchen.ts
    - apps/till/src/widgets/kitchen-allergy-block.ts
    - apps/till/src/screens/till-table-order-screen.current-orders.test.ts
    - apps/till/src/screens/till-counter-screen.test.ts
    - apps/till/src/screens/till-station-screen.allergy.test.ts
    - apps/till/src/screens/till-pass-screen.test.ts
    - docs/backlog/languages.md

### 04 T6–8 · Settlement and shift close

    Land-check:
    product: 1800-2615
    tests: 95-245
    files:
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md
    - apps/till/src/i18n/codes.test.ts
    - packages/ui/src/i18n/bill-money-strings.ts
    - packages/ui/src/i18n/bill-money-strings.test.ts
    - packages/ui/src/i18n/booking-payment-strings.ts
    - packages/ui/src/booking-payment-line.test.ts
    - packages/ui/src/i18n/printer-detail.ts
    - packages/ui/src/i18n/printer-detail.test.ts
    - scripts/staff-catalogues.test.ts
    - apps/till/src/i18n/strings.ts
    - apps/till/src/i18n/codes.ts
    - apps/till/src/i18n/help-strings.ts
    - apps/till/src/i18n/strings/*-eu.ts
    - apps/till/src/i18n/strings/discounts.ts
    - apps/till/src/i18n/strings/hours-and-drawer.ts
    - apps/till/src/i18n/strings/schedule-and-transfers.ts
    - apps/till/src/widgets/cash-pay.test.ts
    - apps/till/src/widgets/guest-bill.test.ts
    - apps/till/src/till-app-guest-bill.test.ts
    - apps/till/src/widgets/bill-refund-dialog.test.ts
    - apps/till/src/widgets/give-back-dialog.test.ts
    - apps/till/src/screens/till-find-bill-screen.test.ts
    - apps/till/src/screens/till-hours-screen.test.ts
    - apps/till/src/screens/till-drawer-close.test.ts
    - packages/workforce/src/hours-ui/strings.ts
    - packages/workforce/src/hours-ui/question-history.test.ts
    - docs/backlog/languages.md

### 05 D1–2 · Access and sales

    Land-check:
    product: 1630-2220
    tests: 145-300
    files:
    - scripts/staff-catalogues.test.ts
    - apps/dashboard/src/i18n/strings.ts
    - apps/dashboard/src/i18n/strings/*-eu.ts
    - apps/dashboard/src/i18n/codes.ts
    - apps/dashboard/src/i18n/domain*.ts
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md
    - apps/dashboard/src/screens/dashboard-overview-screen.test.ts
    - apps/dashboard/src/screens/dashboard-sales-screen.test.ts
    - apps/dashboard/src/screens/orders-screen.test.ts
    - apps/dashboard/src/screens/login-screen.test.ts
    - apps/dashboard/src/screens/access-roles-screen.test.ts
    - apps/dashboard/src/screens/staff-screen.test.ts
    - apps/dashboard/src/widgets/person-edit.access-roles.test.ts
    - apps/dashboard/src/widgets/order-detail-dialog.test.ts
    - apps/till/src/i18n/help-strings.ts
    - apps/till/src/i18n/strings/shifts-eu.ts
    - packages/dashboard-kit/src/i18n*.ts
    - packages/dashboard-kit/src/strings.ts
    - packages/dashboard-kit/src/table-strings.test.ts
    - packages/ui/src/i18n/table-strings*.ts
    - packages/ui/src/i18n/search*.ts
    - packages/adjustments/src/dashboard/strings.ts
    - packages/adjustments/src/dashboard/adjustment-report-screen.test.ts
    - packages/shared/src/i18n/person-list-labels*.ts
    - packages/identity/src/staff.paging.test.ts
    - packages/workforce/src/dashboard/strings.ts
    - packages/workforce/src/hours-ui/strings.ts
    - packages/staffing/src/dashboard/strings.ts
    - packages/staffing/src/dashboard/rota-screen.test.ts
    - packages/dashboard-modules/src/hours-ui.ts
    - docs/backlog/languages.md

Later families reuse the shared labels at the start of `orders-eu.ts` for online orders,
payment checks and refund reasons, phone numbers, publication dates and times, opening
invoices, allergens and diets. Keep each key in one place.

### 06 D3 + D9 · Hardware

The extra tests distinguish pending requests from confirmed payments and refunds,
match each choice to its confirmation, and check provider refusals, pairing expiry
with one second left and the last-seen time on a phone.

    Land-check:
    product: 1270-1795
    tests: 80-245
    files:
    - scripts/staff-catalogues.test.ts
    - apps/dashboard/src/i18n/strings.ts
    - apps/dashboard/src/i18n/strings/*-eu.ts
    - apps/dashboard/src/i18n/codes.ts
    - apps/dashboard/src/screens/devices-screen.test.ts
    - apps/dashboard/src/i18n/domain.ts
    - apps/dashboard/src/i18n/domain.test.ts
    - apps/dashboard/src/screens/printers-screen.search.test.ts
    - apps/dashboard/src/screens/payments-screen.bill-recovery.test.ts
    - apps/dashboard/src/screens/payments-screen.test.ts
    - apps/dashboard/src/widgets/reader-list-columns.ts
    - packages/ui/src/i18n/printer-detail*.ts
    - packages/payments-*/src/dashboard/strings.ts
    - packages/payments-*/src/dashboard/*-add-reader.test.ts
    - docs/backlog/languages.md
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md

### 07 D4–5 · Box management

    Land-check:
    product: 1725-2350
    tests: 95-200
    files:
    - scripts/staff-catalogues.test.ts
    - apps/dashboard/src/i18n/strings.ts
    - apps/dashboard/src/i18n/strings/*-eu.ts
    - apps/dashboard/src/i18n/codes.ts
    - apps/dashboard/src/i18n/domain.ts
    - apps/dashboard/src/i18n/domain.test.ts
    - apps/dashboard/src/i18n/alert*.ts
    - apps/dashboard/src/screens/servers-screen.joins.test.ts
    - apps/dashboard/src/screens/backup-configuration-export.test.ts
    - apps/dashboard/src/screens/backup-screen.test.ts
    - apps/dashboard/src/screens/email-screen.test.ts
    - apps/dashboard/src/screens/box-status-screen.test.ts
    - apps/dashboard/src/screens/tax-office-screen.test.ts
    - apps/dashboard/src/screens/purchases-screen.test.ts
    - packages/dashboard-kit/src/alert-messages.ts
    - packages/dashboard-kit/src/strings.ts
    - packages/shared/src/i18n/reset-box.ts
    - packages/shared/src/bytes-format*.ts
    - docs/backlog/languages.md
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md

### 08 D6 · Venue settings

    Land-check:
    product: 620-930
    tests: 35-90
    files:
    - apps/dashboard/src/i18n/strings/language-settings-gl.ts
    - apps/server/src/receipt-ticket.test.ts
    - packages/country-es/src/receipt-labels.ts
    - docs/developers/products.md
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md
    - scripts/staff-catalogues.test.ts
    - apps/dashboard/src/i18n/strings.ts
    - apps/dashboard/src/i18n/strings/*-eu.ts
    - apps/dashboard/src/i18n/codes.ts
    - apps/dashboard/src/screens/content-languages-screen.test.ts
    - apps/dashboard/src/screens/venue-languages-panel.test.ts
    - apps/dashboard/src/widgets/theme-words.test.ts
    - packages/country-es/src/content-language-names.ts
    - packages/country-es/src/spain*.ts
    - packages/ui/src/content-languages.test.ts
    - deploy/third-party/unicode-cldr/README.md
    - docs/backlog/languages.md

### 09 D7–8 · Catalogue

    Land-check:
    product: 1320-1860
    tests: 70-175
    files:
    - scripts/staff-catalogues.test.ts
    - apps/dashboard/src/i18n/strings.ts
    - apps/dashboard/src/i18n/strings/*-eu.ts
    - apps/dashboard/src/i18n/codes.ts
    - apps/dashboard/src/i18n/domain*.ts
    - apps/dashboard/src/screens/products-screen.test.ts
    - apps/dashboard/src/screens/set-menus-screen.test.ts
    - apps/dashboard/src/screens/menus-screen.customer-preview.test.ts
    - apps/dashboard/src/widgets/menu-customer-style-dialog.test.ts
    - packages/media/src/dashboard/strings.ts
    - packages/media/src/dashboard/image-library.test.ts
    - docs/backlog/languages.md

### 10 D10–12 · Modules

    Land-check:
    product: 1910-2865
    tests: 125-305
    files:
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md
    - scripts/staff-catalogues.test.ts
    - apps/dashboard/src/i18n/strings.ts
    - apps/dashboard/src/i18n/strings/floor-plan-editor-eu.ts
    - apps/dashboard/src/i18n/codes.ts
    - apps/dashboard/src/public-module-page.test.ts
    - apps/dashboard/src/screens/floor-plan-tables-panel.ts
    - apps/dashboard/src/screens/floor-plan-tables-panel.test.ts
    - packages/shared/src/date-time.ts
    - packages/shared/src/i18n/galician-date-format.ts
    - packages/shared/src/date-time.test.ts
    - packages/venue-service/src/dashboard/date-runs.ts
    - packages/venue-service/src/dashboard/date-runs.test.ts
    - packages/venue-service/src/dashboard/seasons-window.ts
    - packages/venue-service/src/dashboard/seasons-window.test.ts
    - apps/dashboard/src/screens/modules-screen.test.ts
    - packages/dashboard-kit/src/contract.ts
    - packages/dashboard-kit/src/i18n/calendar-colour-names*.ts
    - packages/fiscal-verifactu/src/dashboard/strings*.ts
    - packages/fiscal-verifactu/src/dashboard/conflict-recovery*.ts
    - packages/fiscal-verifactu/src/dashboard/export-guides.ts
    - packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.test.ts
    - packages/fiscal-verifactu/src/dashboard/certificate-card.test.ts
    - packages/fiscal-verifactu/src/custodian/strings*.ts
    - packages/fiscal-verifactu/src/file-input-copy.ts
    - packages/fiscal-verifactu/src/setup/clock-wait.ts
    - packages/recovery-pack/src/i18n/master-key-field*.ts
    - packages/bookings/src/dashboard/strings.ts
    - packages/bookings/src/dashboard/booking-form.test.ts
    - packages/venue-service/src/dashboard/strings.ts
    - packages/venue-service/src/dashboard/hours-view.ts
    - packages/venue-service/src/dashboard/opening-hours-day.test.ts
    - packages/venue-service/src/dashboard/opening-hours-month.test.ts
    - packages/venue-service/src/dashboard/opening-hours-year.test.ts
    - packages/venue-service/src/dashboard/opening-hours-day.ts
    - packages/venue-service/src/dashboard/special-day-painter*.ts
    - packages/venue-service/src/dashboard/clock-change-conflict*.ts
    - packages/venue-service/src/dashboard/paint-grid-add-hours.ts
    - packages/venue-service/src/dashboard/paint-grid.keyboard.test.ts
    - packages/venue-service/src/dashboard/periods-list.test.ts
    - packages/venue-service/src/dashboard/station-delete-copy.test.ts
    - packages/venue-service/src/holiday-naming*.ts
    - packages/country-es/src/data/holiday-names-eu.ts
    - packages/country-es/src/holidays.test.ts
    - packages/country-es/src/index.ts
    - packages/country-packs/src/registry.ts
    - packages/dashboard-modules/src/i18n/module-labels.ts
    - docs/backlog/languages.md

### 11 S1–2 · Setup and restore

    Land-check:
    product: 1320-1875
    tests: 90-210
    files:
    - scripts/staff-catalogues.test.ts
    - apps/setup/src/i18n/strings.ts
    - apps/setup/src/i18n/strings.test.ts
    - apps/setup/src/i18n/strings/*-eu.ts
    - apps/setup/src/i18n/initial-*-strings.ts
    - apps/setup/src/i18n/master-key-words.ts
    - apps/setup/src/api/client.ts
    - apps/setup/src/screens/handover-screen.ts
    - apps/setup/src/screens/recovery-reset.ts
    - apps/setup/src/screens/review-screen.test.ts
    - apps/setup/src/screens/done-screen.recovery-pack.test.ts
    - apps/setup/src/setup-app-first-fiscal.test.ts
    - apps/server/src/handover-emergency-declare.test.ts
    - packages/fiscal-verifactu/src/setup/strings*.ts
    - packages/fiscal-verifactu/src/setup/check-venue.ts
    - packages/fiscal-verifactu/src/setup/clock-wait.ts
    - packages/fiscal-verifactu/src/setup/first-hour*.ts
    - packages/fiscal-verifactu/src/setup/recovery-hour-words.ts
    - packages/fiscal-verifactu/src/setup/device-invoices-words.ts
    - docs/backlog/languages.md

### 12 S3–4 · Public box pages

    Land-check:
    product: 910-1535
    tests: 75-195
    files:
    - docs/superpowers/plans/2026-12-23-d-a2236-basque-screens.md
    - apps/print-agent/src/setup-page.ts
    - apps/server/src/waiting-start.test.ts
    - scripts/staff-catalogues.test.ts
    - apps/server/src/i18n/trust-page.ts
    - apps/server/src/i18n/connection-bootstrap-page.ts
    - apps/server/src/i18n/cloud-sign-in-callback.ts
    - apps/server/src/i18n/declaration-page.ts
    - apps/server/src/guide-pages.ts
    - apps/server/src/trust-page.test.ts
    - apps/server/src/handover-gate.test.ts
    - apps/server/src/public-languages.test.ts
    - apps/server/src/connection-bootstrap-page.test.ts
    - apps/print-agent/src/i18n/setup-page.ts
    - apps/print-agent/src/i18n/address-label.ts
    - apps/print-agent/src/setup-page.test.ts
    - apps/server/src/i18n/waiting-page*.ts
    - apps/server/src/i18n/start-clock-waiting.ts
    - apps/server/src/i18n/spare.ts
    - apps/server/src/i18n/removed-spare.ts
    - apps/server/src/i18n/restricted-page*.ts
    - apps/server/src/i18n/old-box-data.ts
    - apps/server/src/i18n/recovery-actions.ts
    - apps/server/src/i18n/recovery-page*.ts
    - apps/server/src/i18n/start-again-page.ts
    - apps/server/src/recovery-surface-languages.test.ts
    - docs/backlog/languages.md

</details>
