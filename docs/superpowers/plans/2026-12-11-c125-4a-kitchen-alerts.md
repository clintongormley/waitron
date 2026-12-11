# C125-4a · Dashboard kitchen alerts

In the Catalan and Valencian Dashboard previews, staff can read why a dish stayed at a closed station or was held for an unanswered allergy question, and whether a printer, station screen or Pass display has fallen silent. This is one batch of [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) and [rollout group 3](2026-12-01-c125-4a-regional-staff.md#pull-requests). The owner chose “Catalan+Valencian first (Recommended)” on 30 November (picker `desk/done/20261130-1922-K-c125-rollout.md:21`). This batch stages alert copy. The kitchen notice contract, other catalogues and public language choices are later cuts.

## Current design

- Use Alerts, its bell and its toast as they are on main under the owner's undrawn-screens decision of 7 December. The bell uses `nav-a1606` and [spec §7](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md#7-the-banners-buttons), approved 26 November. The list uses the `option-filters-A.png` table pattern, approved 2 December. Keep the existing layout and action destinations.

## Pieces used

- `apps/dashboard/src/screens/alerts-screen.ts` uses `wt-data-table`, `wt-tabs` and `wt-button`. `apps/dashboard/src/widgets/alerts-bell.ts` uses `wt-row-actions`, `wt-count-badge`, `wt-button` and shared read states. `apps/dashboard/src/dashboard-app.ts` uses `wt-toast`. Keep date and action link handling in `apps/dashboard/src/widgets/alert-format.ts` and alert text and named slots in the existing `alertMessage` formatter.

## Build and verification

1. Register `dashboardAlertTopic(/^(station|kitchen_screen|route)\./)` in `scripts/staff-catalogues.test.ts`. Run `pnpm exec vitest run scripts/staff-catalogues.test.ts --reporter=default`. Expect missing Catalan keys for nine alerts and `route.dish_not_sent.allergyUnanswered`. This check owns complete coverage and matching named slots in Catalan and any Valencian overrides.
2. In `apps/dashboard/src/i18n/alerts.test.ts`, add regional cases for `route.dish_not_sent` using order 42 and dishes `Steak`. The ordinary case explains that there was no destination, and the `allergyUnanswered: true` case gives the unanswered table allergy question as the reason. Assert both keep the order number and dish name and that each uses its own reason. Run `pnpm --filter @waitron/dashboard exec vitest run src/i18n/alerts.test.ts --reporter=default --maxWorkers=1` and observe the English fallback fail both locale cases.
3. In `apps/dashboard/src/i18n/alert-messages.ts`, add Catalan text and Valencian forms only where they differ. Keep English and Spanish copy, alert codes, supplied names and order numbers, and the distinction between advice on an ongoing incident and the reason for a refused send. Preserve the differences between default and other stations, an interactive Pass and a view-only display, waiting and already released dishes, and how sides follow their dish. Match the staged wording for «Estacions de preparació» in `apps/dashboard/src/i18n/strings/printers.ts` and «Mou a una altra estació…» in Till `strings/order.ts`. Confirm the Pass and Fire terms with Lane H's staged catalogue before release through the existing C125 bundle.
4. Rerun steps 1 and 2, `scripts/alert-codes.test.ts`, and Dashboard `src/screens/alerts-screen.test.ts`, `src/widgets/alerts-bell.test.ts` and `src/dashboard-app.alerts-text.test.ts`. Prove the parity check catches a removed allergy variant in a disposable checkout. Reuse the Dashboard shell test fixture for a station alert and an allergy-held order. Inspect the Alerts list, bell and toast at 390 px and desktop in both regional languages, with both themes across the set. Send Lane P the pictures and record the staged alert batch in `docs/backlog/languages.md`.

Estimate 35–55 lines of copy and 28–48 lines of tests. One pull request within the three-hour budget.
