# C125-4a · Card-reader alerts in Catalan and Valencian

## Reuse search

- `rg -n '"(reader|device)\.' apps/dashboard/src/i18n/alert-messages.ts` and `rg -n 'alertMessage\(' apps/dashboard/src` found one alert catalogue and one formatter shared by Alerts, the bell, the pop-up and Box status. Extend those. Reuse the reader name and connection wording from `i18n/strings/card-readers.ts` and the low-battery wording from the existing device alert.
- `rg -n 'formatPercent\(' apps/dashboard/src` found the shared formatter in `widgets/reader-list-columns.ts` and `screens/devices-list-presentation.ts`. Use that same `formatPercent` in the alert formatter for both battery alerts. The two Spanish templates use a regular space, which can separate the number and `%` on a narrow screen. The shared formatter gives both alerts the nonbreaking space required by DESIGN.md.

In both staged Dashboard previews, staff can tell which reader is offline, which one Waitron could not check, and how much battery is left. This is one PR in [C125 stage 4, Staff screens and surrounding flows](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), [rollout group 3](2026-12-01-c125-4a-regional-staff.md#pull-requests). The owner chose “Catalan+Valencian first (Recommended)” on 30 November at 19:28 in `desk/done/20261130-1922-K-c125-rollout.md`, as quoted in the spec. The release cut owns the language selector. Alert sources and actions stay in their existing owners.

## Current design

- Use Shell frames `nav-a1606-1` through `-10` and [sidebar spec §7](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md#7-the-banners-buttons), approved 26 November. The shared bell row and the phone and wide Alerts layouts follow [DESIGN.md, List rows](../../../DESIGN.md#list-rows), including the owner’s 13 December choice of the bell row. Box status uses its current layout under the 7 December rule for screens without an approved drawing. [Percentages and VAT rates](../../../DESIGN.md#percentages-and-vat-rates) records the 2 December format.

## Pieces used

- Keep `screens/alerts-screen.ts` for `wt-tabs` and the wide `wt-data-table`, `widgets/alert-row.ts` for shared phone and bell rows, `widgets/alerts-bell.ts` for `wt-row-actions`, `widgets/alert-toast.ts` for the existing `wt-toast` notice, and `screens/box-status-rows.ts` and `box-status-alerts.ts` for Box status. Keep their existing time, severity and area labels and the link to Card readers. Format the battery with `packages/shared/src/percent-format.ts`.

## Build and verification

- [ ] Register `dashboardAlertTopic(/^(reader\.|device\.battery_low$)/)` in `scripts/staff-catalogues.test.ts` to check completeness and slots. Extend the exact-message tests in `apps/dashboard/src/i18n/alerts.test.ts` to the three reader codes in all four locales. Also change the Spanish device expectation to `10\u00a0%` and retain its other assertions. In `packages/dashboard-kit/src/alert-messages.test.ts`, pin `{percent:percent}` to `12%` in English and `12\u00a0%` in Spanish, with a dash for an absent value. Run the three files first and observe the missing regional text, raw Spanish spacing and unresolved slot.
- [ ] Add Catalan for `reader.battery_low`, `reader.status_unavailable` and `reader.offline` in `apps/dashboard/src/i18n/alert-messages.ts`. Share the check-failed and offline sentences with Valencian. Preserve the low-battery warning and its charging advice. Use «caixa» in both previews of the warning and Card readers page, with «per a evitar» in the Valencian warning (watcher, 15 December 03:17, after Lane P's first read). Say only that Waitron could not check the reader in the unavailable message. In `packages/dashboard-kit/src/alert-messages.ts`, document the new percent slot and resolve it through `formatPercent` for a finite number before word-list lookup. Switch both battery messages to the slot in all their catalogue entries. In `docs/backlog/languages.md`, record the staged alerts and remove card readers from the sentence listing untranslated Box status alerts.
- [ ] Rerun the three files and the existing Dashboard `alerts-screen`, `alerts-bell`, `dashboard-app.alerts-text` and `box-status-rows` tests. Reuse the clock-alert capture in Lane K’s receipts with a low-battery and a failed-check alert. For Lane P, capture the bell, pop-up and Box status at 390 px and Alerts at 1280 px in both regional previews. Cover both themes across those views and open an English and Spanish control at phone width. Inspect wrapping and the battery unit before landing.

Expect 15–25 product lines and 30–55 test lines. Budget under three hours to open the PR.
