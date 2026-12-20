# A2135 · Dashboard modules in Catalan and Valencian

## Reuse search

- `rg 'registerCatalogue|registerCodeMessages|resolveNameTable|hoursText'` found the module lookups in `packages/dashboard-kit/src/{i18n,codes}.ts`. Extend their catalogues. Keep `packages/shared/src/staff-catalogue.ts` and the kit’s lookup order — sparse `ca-ES-valencia` overrides, shared `ca-ES`, then English.
- `rg 'hoursView|dashboardHours|providerReaderTopic|localizedCodeText'` in the app catalogues and `scripts/staff-catalogues.test.ts` found both Hours translations and reader Add/Pair wording. Keep them. Follow `apps/dashboard/src/i18n/strings/hours-gl.ts` for Dashboard-only headings and failures.

## Current design

- Keep [Current drawings, Formats and Patterns](../../../DESIGN.md#current-drawings). Owner approvals cover sidebar `nav-a1606-1…10` (§§1–5, 26 Nov), Cancellations and discounts `c1–c6` (§3, 29 Nov, current single-choice controls), Staff roles `list-desktop` and `dialog-no-places` (Works in §1, 1 Dec). Phone rows (7 Dec, Staff roles 12 Dec) replace `list-390`.
- Keep `option-report-A`, `option-filters-A`, `option-dates-A` and `hX-dash-my-hours-1440` (one-of-each rounds 11–13, approved 2 Dec, daily Planned vs actual rows from 4 Dec). Undrawn views keep main (7 Dec).

## Pieces used

- Lists, filters, states and dialogs keep `packages/ui/src/{period-stepper,phone-row-layout,first-read-notice,empty-read-message}.ts` and `packages/ui/src/components/wt-{data-table,date-range-filter,row-actions,card,lozenge,notice,dialog,combobox,switch}.ts`.
- Fields, buttons and refusals keep `packages/ui-core/src/components/wt-{input,button,form-actions}.ts`. Dates and amounts keep `packages/shared/src/{date-time,money-format}.ts`, approvals and times `packages/workforce/src/hours-ui/{hours-approval-queue,time}.ts`.

## Three staging PRs

Extend each module’s `packages/<module>/src/dashboard/strings.ts` and refusals. Dashboard paths start at `apps/dashboard/src/i18n/`. Estimates include copy. Allow three hours each.

| PR | Product changes | Product lines | Test lines |
|---|---|---:|---:|
| 7 | `staffing` roles, rota and counts, `workforce` navigation. Compose new `strings/hours.ts` in `strings.ts` for Hours, approvals, schedule and export controls. Reuse matching `packages/workforce/src/hours-ui/strings.ts` entries via `hoursText` from `packages/dashboard-modules/src/hours-ui.ts`. Reuse scheduling refusals from `codes.ts` and the [stage 4 terms](../specs/2026-11-30-c125-regional-languages.md) for shifts, absences and offers («Torn», «Permís sense sou», «Ofereix»/«Oferix»). | 480–620 | 15–20 |
| 8 | `adjustments` reasons, report and action, kind, total and stage names. Extend `bookings` beyond «Reserves» to forms, guest counts and statuses. Allow regional entries in `BOOKINGS_CODE_MESSAGES`. Preserve English, Spanish and Galician. Reuse Dashboard’s regional wording for shared actions and matching refusals. Dashboard’s `codes.ts` supplies the deletion wording for `table.booked`. Translate the module’s own “upcoming booking” message for `table.booked`, and copy the Dashboard’s Catalan and Valencian word for word for `table.not_found`. | 360–500 | 10–20 |
| 9 | Complete `payments-stripe` and `payments-sumup` connection forms, rejected keys and SumUp merchant choice. Export the registered map in `packages/dashboard-modules/src/i18n/module-labels.ts`. Fill `payments.disconnect` and `payments.disconnect_confirm` in `strings/card-readers.ts` for `apps/dashboard/src/screens/modules-screen.ts`. | 100–150 | 10–20 |

Check inherited Valencian too. Follow Lane K’s `c125-4a-{dashboard-menu,menu-editor}/fixes-report.md` — «este/esta», «teua», «Afig», «Busca», «Obri», «Trau», «Introduïx», «Guarda», «en el servidor» and «per a» for purpose. Use «servidor» for the box and «ubicació de la còpia de seguretat» for backup storage. Avoid «equipo» for the box and «bucket» or «contenidor» in sentences. Refusals say only what failed, beside the same fields.

## Checks and finish line

- **Catalogues.** Register each group against English, including names and refusals. In PR 9 expand reader subsets to full provider maps, register module labels as a group and include both Disconnect keys in `dashboardCardReaders`. Run `pnpm exec vitest run scripts/staff-catalogues.test.ts` before translating to see missing keys fail, then again to pass. Only this suite checks missing or blank entries, plurals, placeholders, tags and links.
- **Existing screens.** Run `apps/dashboard/src/screens/hours-approval-screen.test.ts` for stale requests (7), `packages/adjustments/src/dashboard/adjustment-report-screen.test.ts` for filters and totals and `packages/bookings/src/dashboard/bookings-screen.test.ts` for seating and refusals, plus its sibling `index.test.ts` for navigation and existing refusal wording (8). Catalogue checks suffice for 9. Add no screen tests.
- **Pictures.** Preview with `setLocale` in existing browser fixtures. Give Lane P uncommitted pictures of Staff roles, Hours, Adjustment report, Bookings and both provider forms on Modules in both locales, light and dark, at 390 and 1280 px. Check clipping and fallback text. Built-in role names may remain English until K’s PR 5.

Reviewers can read each group in both previews. Update [language progress](../../backlog/languages.md) and land each PR after picture review and passing checks on its final commit. Under [stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) and the [staff rollout](2026-12-01-c125-4a-regional-staff.md), K keeps [the remaining work and release](2026-12-19-k-c125-4a-remaining.md), including `packages/shared/src/locales.ts`. Staff choices stay unchanged. Leave Help to I, email to G, and exports, fiscal rules, payments and layouts unchanged.
