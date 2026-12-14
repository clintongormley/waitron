# C125-4a · Card-reader alerts in Catalan and Valencian

## Reuse search

- `rg -n '"(reader|device)\.' apps/dashboard/src/i18n/alert-messages.ts` and `rg -n 'alertMessage\(' apps/dashboard/src` found one alert catalogue and one formatter shared by Alerts, the bell, the pop-up and Box status. Extend those. Reuse the reader name and connection wording from `i18n/strings/card-readers.ts` and the low-battery wording from the existing device alert.
- `rg -n 'formatPercent\(' apps/dashboard/src` found the shared formatter in `widgets/reader-list-columns.ts` and `screens/devices-list-presentation.ts`. Use that same `formatPercent` in the alert formatter. The existing `{percent}%` slot inserts a raw value and cannot format a localized percent by itself. Use the same slot for the reader and device battery alerts.

In both staged Dashboard previews, staff can tell which reader is offline, which one Waitron could not check, and how much battery is left. This is one PR in [C125 stage 4, Staff screens and surrounding flows](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), [rollout group 3](2026-12-01-c125-4a-regional-staff.md#pull-requests). The owner chose “Catalan+Valencian first” in the 30 November picker, recorded in the spec. The release cut owns the language selector. Alert sources and actions stay in their existing owners.

## Current design

- Use Shell frames `nav-a1606-1` through `-10` and [sidebar spec §7](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md#7-the-banners-buttons), approved 26 November. The shared bell row and the phone and wide Alerts layouts follow [DESIGN.md, List rows](../../../DESIGN.md#list-rows), including the owner’s 13 December choice of the bell row. Box status uses its current layout under the 7 December rule for screens without an approved drawing. [Percentages and VAT rates](../../../DESIGN.md#percentages-and-vat-rates) records the 2 December format.

## Pieces used

- Keep `screens/alerts-screen.ts` for `wt-tabs` and the wide `wt-data-table`, `widgets/alert-row.ts` for shared phone and bell rows, `widgets/alerts-bell.ts` for `wt-row-actions`, `widgets/alert-toast.ts` for the existing `wt-toast` notice, and `screens/box-status-rows.ts` and `box-status-alerts.ts` for Box status. Keep their existing time, severity and area labels and the link to Card readers. Format the battery with `packages/shared/src/percent-format.ts`.

## Build and verification

- [ ] Register `dashboardAlertTopic(/^(reader\.|device\.battery_low$)/)` in `scripts/staff-catalogues.test.ts`. In `apps/dashboard/src/i18n/alerts.test.ts`, check that both exact regional tags name the reader in each of the three messages, include the received battery level, and distinguish a failed check from an offline report. In `packages/dashboard-kit/src/alert-messages.test.ts`, check that `{percent:percent}` matches `formatPercent` for a fractional percentage in English and the two regional tags, and gives a dash for an absent value. Run the three files on the starting branch and observe the missing regional text and slot failures.
- [ ] Add Catalan for `reader.battery_low`, `reader.status_unavailable` and `reader.offline` in `apps/dashboard/src/i18n/alert-messages.ts`. Let Valencian inherit shared words. Use «lector de targetes» and «sense connexió» as on Card readers. Preserve the low-battery warning and keep the unavailable message to the fact that Waitron could not check the reader. In `packages/dashboard-kit/src/alert-messages.ts`, resolve the percent slot through `formatPercent` for a finite number. Switch the existing device and reader battery messages to the slot in all their catalogue entries. In `docs/backlog/languages.md`, record the staged alert family.
- [ ] Rerun the three files and the existing Dashboard `alerts-screen`, `alerts-bell`, `dashboard-app.alerts-text` and `box-status-rows` tests. Reuse the clock-alert browser capture in Lane K’s receipts with a low-battery alert and an offline or failed-check alert. Open Alerts, the bell, the pop-up and Box status at 390 and 1280 px in both themes and in both regional previews, with English and Spanish checks alongside. Send the pictures to Lane P before landing.

Expect 15–25 product lines and 30–55 test lines. Budget under three hours to open the PR.
