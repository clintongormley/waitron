# C125-4a · Dashboard alerts about fiscal record protection

## Reuse search

- `rg -n 'append_only\.triggers_restored|chain\.verification_failed|sif\.identity_change_blocked' apps/dashboard/src` found one catalogue and the shared `alertMessage` path. Extend those three entries. Reuse the producer and installation terms in `i18n/strings/box-status.ts` and «registre de facturació» from `i18n/strings/servers.ts`.
- `rg -n 'alertMessage\(' apps/dashboard/src/{widgets,screens}` found the same formatter behind the bell, pop-up, Alerts and Box status. Extend its existing catalogue parity topic pattern and adapt the browser capture from the [card-reader cut](2026-12-14-k-c125-4a-reader-alerts.md).

In the Catalan and Valencian Dashboard previews, staff can distinguish a protection restored at startup, a problem found when checking the previous invoice record, and a new software producer’s fiscal installation failing to open. This is one PR in [C125 stage 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan), [rollout group 3](2026-12-01-c125-4a-regional-staff.md#pull-requests). The owner chose “Catalan+Valencian first (Recommended)” on 30 November at 19:28 in `desk/done/20261130-1922-K-c125-rollout.md`, as quoted in the spec. Group the tax-agency clock drift with the remaining filing alerts. It carries a duration in seconds and needs the shared [duration format](../../../DESIGN.md#durations) checked when that family is staged. Handover notices and language release also have their own cuts.

## Current design

- Use Shell frames `nav-a1606-1` through `-10` and [sidebar spec §7](../specs/2026-11-26-dashboard-sidebar-and-account-menu-design.md#7-the-banners-buttons), approved 26 November. The bell row and Alerts follow [DESIGN.md, List rows](../../../DESIGN.md#list-rows), including the owner’s 13 December choice of the bell row. Box status uses its current layout under the owner’s 7 December rule for screens without an approved drawing.

## Pieces used

- Keep `widgets/alert-row.ts` for bell and phone rows, `widgets/alerts-bell.ts` for the action row, `widgets/alert-toast.ts` for the notice, `screens/alerts-screen.ts` for tabs and wide table, and `screens/box-status-rows.ts` and `box-status-alerts.ts` for Box status. They supply the time, severity, source, area and action labels. The three messages have no inserted values.

## Build and verification

- [ ] Register the three exact codes with `dashboardAlertTopic` in `scripts/staff-catalogues.test.ts`. In `apps/dashboard/src/i18n/alerts.test.ts`, extend the existing consequence checks for `chain.verification_failed` to both previews. Pin the producer message in both previews, including the failed opening and the pause in taking payments. Run the two files and see the missing catalogue entries and English fallback.
- [ ] Add both regional forms as needed to `apps/dashboard/src/i18n/alert-messages.ts`. The startup message says a missing record protection was restored. The protection also covers sales, tenders and drawer entries (`packages/db/src/classification.ts`). The previous-record message says the check found a problem, the new record was still written, and sales and sending to AEAT continue. The installation message says the server could not open the new producer’s installation and cannot take payments. Use «instal·lació fiscal» and «productor del programari» from Box status. The [owner’s refusal rule](../../developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left) puts actions in controls. Keep the existing Box status destination and Restart the box control. In `docs/backlog/languages.md`, record the three staged alerts and remove the producer change and record protection from the untranslated lists.
- [ ] Run `pnpm exec vitest run scripts/staff-catalogues.test.ts` and `pnpm --filter @waitron/dashboard exec vitest run src/i18n/alerts.test.ts src/screens/box-status-rows.test.ts src/screens/alerts-screen.test.ts src/widgets/alerts-bell.test.ts src/dashboard-app.alerts-text.test.ts`. For Lane P, adapt the reader capture for the bell, full Box status and Alerts. At 390 px show the producer alert in the Sales and Clock rows during the installation wait and check the Restart the box control. Show each record alert as the Tax row text in separate states. Capture the producer and previous-record alerts as separate arrivals for the pop-up. Open both regional previews in both themes at 390 and 1280 px across the views and compare with English and Spanish controls.

Expect 8–16 product lines and 20–40 test lines. Budget under three hours to open the PR.
