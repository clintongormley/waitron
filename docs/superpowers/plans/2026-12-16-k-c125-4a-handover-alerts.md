# C125-4a · Dashboard handover alerts

## Reuse search

- `rg -n 'chain\.set_aside_on_reset|recordsMissing' apps/{dashboard,server}/src` found one warning with two messages. `apps/server/src/reset-order-api.ts` distinguishes records that differ from records missing here. `reset-alert.ts` raises the warning when the old box acknowledges the order. The wipe may still be ahead.
- `rg -n 'alertMessage\(' apps/dashboard/src/{widgets,screens}` and the [record-alerts plan](2026-12-15-k-c125-4a-record-alerts.md) point to the same formatter and browser fixtures. Reuse «servidor principal anterior», «registres de facturació» and «hores treballades» from `apps/dashboard/src/i18n/strings/servers.ts`.
- The Servers reset dialog in the same file supplies the closest words. Use `servers.reset_loss_warning` for databases kept apart and no longer used, `servers.reset_download_no_address` for data missing here and `servers.reset_download_button` for the download. Keep the warning in the past tense for the order and the future for the wipe.

**Usable result.** In both Dashboard previews, staff can tell why the old main box must be kept and what happens to its data. Part of the next alert PR in [stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), [group 3](2026-12-01-c125-4a-regional-staff.md#pull-requests). Allow 8–12 product lines and 16–24 test lines for handover within the three-hour PR budget.

**Omissions.** Plan filing alerts separately for the same PR. Leave recovery refusals, guides, mail, server behaviour and handover controls unchanged. No new workflow. Keep both language choices staged until all surfaces, including the till, pass release checks.

## Current design

Keep the [Shell drawings](../../../DESIGN.md#current-drawings) `nav-a1606-1` through `-10` and [sidebar spec §7](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md#7-the-banners-buttons), approved 26 November. Use the existing [list rows](../../../DESIGN.md#list-rows) for the bell and Alerts. Keep Box status as built under the 7 December rule for screens without an approved drawing. This warning refuses nothing. The owner said “Keep the instructions” (Lane K questions.md, 15 December, 14:02).

## Pieces used by file

Under `apps/dashboard/src/`, keep `widgets/alert-format.ts` and `widgets/alert-row.ts` for the shared row in `widgets/alerts-bell.ts` and `screens/alerts-screen.ts`. The latter keeps its wide `wt-data-table`. Use `widgets/alert-toast.ts` for the single arrival and `screens/box-status-rows.ts` with `screens/box-status-alerts.ts` for the Tax row (`packages/db/src/alerts.ts` assigns `chain.` to fiscal).

## Red, green and Lane P pictures

- [ ] **Red.** In `scripts/staff-catalogues.test.ts`, add “Catalan and Valencian Dashboard handover alerts” with `dashboardAlertTopic(/^chain\.set_aside_on_reset$/)`. In `apps/dashboard/src/i18n/alerts.test.ts`, extend “shows the differing-records words, and the missing-records words when recordsMissing is true”. Pin both full messages for `ca-ES` and `ca-ES-valencia`, retaining English and Spanish. Run the two commands below and see missing base and variant keys and English fallback.
- [ ] **Wording.** In `apps/dashboard/src/i18n/alert-messages.ts`, use «aquest servidor» and Valencian «este servidor». Match «les seves … al servidor anterior … es tornin» with «les seues … en el servidor anterior … es tornen» and «un cop» with «una vegada» where needed. For `false`, invoice records or working hours differ. For `true`, the replacement message says some are missing here, the old databases stay unused and local backups are removed. Both say the old box was told to set its databases aside on wiping. Keep the box. After the wipe its page no longer offers the data for download. In `docs/backlog/languages.md`, mark just this warning staged and retain recovery refusals.
- [ ] **Green.** Rerun `pnpm exec vitest run scripts/staff-catalogues.test.ts` and `pnpm --filter @waitron/dashboard exec vitest run src/i18n/alerts.test.ts`. Check passing counts. Also run `pnpm --filter @waitron/dashboard exec vitest run src/widgets/alerts-bell.test.ts src/screens/alerts-screen.test.ts src/dashboard-app.alerts-text.test.ts src/screens/box-status-rows.test.ts src/screens/box-status-screen.test.ts`.
- [ ] **Lane P.** Show both messages in Alerts at 1280 px and the bell at 390 px. Show the longer missing-records version in the single pop-up and Box status Tax row at 390 px. Cover both regional previews and themes and compare English and Spanish controls. Check the final download warning and buttons stay visible without sideways scrolling. Keep pictures local.
