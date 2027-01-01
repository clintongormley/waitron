# A2780 · Drawer and floats · Lane H supplement

## Reuse search

`rg 'assignedDrawers|drawerOpens|settleWaiterFloat|typedMoney|assertStillSignedIn' apps packages scripts` → extend Sales, More and Settle. Reuse Close’s Open drawer. Save separately because drawers append entries and floats update one row. Follow the [spec](../specs/2027-01-01-a2780-simpler-drawer-and-floats-design.md) with the watcher’s 1 Jan 19:31 corrections.

## Current design

[Till §§7.14–15](../specs/2026-11-26-till-handheld-redesign-design.md#714-pass-3-clocking-in-and-out-hours-the-cash-drawer-and-a-waiters-float), [cd and ce](../../design/till-staff.md) (27 Nov 2026), with [Number entry](../../../DESIGN.md#number-entry) replacing cd's old fields (14–15 Dec). [More → Cash](../../design/till-floor.md) uses m1e (10 Dec), with the bar as built 17 Dec. Refusal line t-r4/t-r5 (13 Dec), Access roles 6b–6e (30 Dec). Lane P edits `docs/design/till-staff.md` and `till-floor.md`.

## Pieces used

`apps/till/src/widgets/{floor-bar,till-shell-menus,till-waiter-float-menu,first-read-notice,till-amount-entry}.ts` for rows, sheets, card, retry and keypad. Keep `clockTime` in `i18n/t.ts`, `formatMoney`, `packages/ui/src/components/wt-{dialog,full-screen-panel,top-bar,card,choice-tile,input,foot-button-bar,button,toast}.ts` and `packages/ui-core/src/components/wt-form-actions.ts` refusals.

Run new cases failing then passing. Keep incoming checks and unaffected assertions. Update guides and words in every language. Lane P checks visible changes. Full review for 6, 3 and 4. Show the owner pictures of 3 and 4 before landing.

## 6 · Open drawer and shared schema

The watcher cleared 6 first on 1 January at 19:53 for one core rebuild. Removing approval columns earlier would lose the approver still written by `receipt-print.ts` and read by `personal-data-actions.ts`. Share the reset with A2774/A2775 if ready. Do not wait. Name each new column’s use and flag the reset and older backup loss in the PR.

For 1, index `drawer_entries.first_count_id` and both `waiter_float_id` columns. For 4, add nullable `waiter_floats.counted_by` referencing persons. Classify it in `personal-data-actions.coverage.test.ts`. DB `schema/bill-payments.test.ts` checks the trigger permits later recounts but protects the first count and settled rows.

Remove `cash.drawer`, drawer PIN, `/api/drawer/authorizers` and three permission messages with Log out. Reset covers stored roles. Reuse `/api/adjustment-approvers` for refund, unpaid departure and service day (watcher, 1 January 21:37). Remove the three separate addresses. Add only `venue.configure` to the allowed permissions. Keep the tests for anonymous requests, unknown permissions and each list of people. Remove both fields from `receipt-print.ts`, `print-printers-routes.ts` and `personal-data-actions.ts` with the columns and approver key. Keep who opened and when, refund approval on refunds and Cash from.

Identity `permissions.test.ts` and Dashboard `access-roles-screen.test.ts` check removal. Server `till-api.receipt.test.ts` queues `/api/drawer/open` behind sign-out. **`assertStillSignedIn` inside the transaction** prevents both row and job. Keep device proof, printer and `open-cash-drawer` checks (`till-api.profile-actions.test.ts`). `print-api.test.ts` checks `hardware.manage` alone, `personal-data-actions.test.ts` the opener alone. Browser `till-app-sale-documents.test.ts` checks direct opening.

```
Land-check:
product: 110-310
tests: 150-390
files:
- docs/superpowers/plans/2027-01-01-a2780-drawer-and-floats.md
- packages/db/src/schema/drawer-entries.ts
- packages/db/src/schema/bill-payments.ts
- packages/db/src/schema/waiter-floats.ts
- packages/db/src/schema/bill-payments.test.ts
- packages/db/triggers/core.sql
- packages/identity/src/permissions*.ts
- packages/identity/src/staff.list-active-with-permission.test.ts
- packages/db/src/schema/drawer-opens*.ts
- packages/db/src/schema/columns.test.ts
- packages/db/drizzle/*
- scripts/migration-baseline-epoch.json
- scripts/schema-constraints.test.ts
- scripts/staff-catalogues.test.ts
- apps/dashboard/src/i18n/permissions*.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/users-and-access-roles*.ts
- apps/dashboard/src/screens/access-roles-screen.test.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/testing/cancel-invoice-venue.ts
- apps/server/src/*.test.ts
- apps/server/src/till-drawer-and-reopen-routes.ts
- apps/server/src/till-api.ts
- apps/server/src/drawer-api.ts
- apps/server/src/receipt-print.ts
- apps/server/src/print-printers-routes.ts
- apps/server/src/personal-data-actions.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/tender-refunds.ts
- apps/server/src/give-back.ts
- apps/server/src/booking-advance-outcome.ts
- apps/server/src/invoice-correction-cash.ts
- apps/server/src/adjustments-api.ts
- apps/server/src/bill-discounts-api.ts
- apps/server/src/line-cancel-input.ts
- apps/server/src/put-back-api.ts
- apps/server/src/till-request-fields.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/i18n/personal-data-readme.ts
- apps/server/src/i18n/personal-data-readme-gl.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/api/kitchen-api.ts
- apps/till/src/widgets/station-today.test.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/screens/close-without-paying.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/unpaid-departure-api.ts
- apps/server/src/station-today-api.ts
- apps/server/src/guide/*/staff.md
- apps/server/src/guide/*/till-notices.md
- apps/server/src/guide/*/data-protection.md
- apps/till/src/api/drawer-api.ts
- apps/till/src/api/client.test.ts
- apps/till/src/screens/till-*drawer*.ts
- apps/till/src/screens/till-waiter-float*.ts
- apps/till/src/till-app*.ts
- apps/till/src/state/late-send.test.ts
- apps/till/test/till-app-fixture.ts
- apps/till/src/i18n/strings*
- docs/backlog.md
- docs/backlog/fiscal.md
- docs/developers/conventions-data.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-11-27-a1628-cash-in-or-out.md
- docs/backlog/printers.md
- docs/backlog/till.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-11-28-i-a240-waiter-float.md
```

## 1 · Drawer history

In `drawer-close-report.ts` start from finishes in range and pending counts since each drawer’s last finish. Check inherited history, dates and reprints in `drawer-close-report.test.ts`. Time the same day over 30, 60 and 120 days with the box’s SQLite. Investigate any growth.

```
Land-check:
product: 45-130
tests: 25-85
files:
- apps/server/src/drawer-close-report*.ts
```

## 2 · Cards and assigned drawers

DB `drawer-closes.test.ts` and server `drawer-close-api.test.ts` check Finish and retry after a card, one slip including it. Use the last non-card sequence for confirmation and retry. Cash or another count still interrupts Finish. Cash and other counts still interrupt. Browser `till-drawer-close.test.ts` explains cash moved, keeps the typed amount and refreshes For the bank. Server `drawer-close-report.test.ts` checks profile defaults and exclusions via `assignedDrawers`. Dashboard `live-queries.test.ts` checks Sales refreshes on `device_profiles` changes.

```
Land-check:
product: 25-70
tests: 70-160
files:
- packages/db/src/drawer-closes*.ts
- apps/server/src/drawer-close-*.ts
- apps/dashboard/src/api/live-queries*.ts
- apps/till/src/screens/till-drawer-close*.ts
- apps/till/src/i18n/strings*
- apps/server/src/guide/*/table-service.md
```

## 3 · Drawer count

**1 January 2027, 23:35, watcher correction to §3.** Show the signed cash movement when you reopen a count. If more cash went out than you counted, show that line in red above **Count again** in the footer. The amount warning below applies only when you enter too much to leave in the drawer.

**Drawer Finish** keeps `confirmSequence` (watcher, 1 January 2027 at 23:14, replacing the two amount checks for drawers). A later count or cash movement changes that number. Refresh before confirming again.

**Float Finish** sends the displayed `counted` and `expected`. Check both inside the transaction, against saved figures on retry. Refuse either mismatch, including €50 replaced by €0 with unchanged expected cash. Follow §4 for what the person sees.

DB `drawer-closes.test.ts` checks `saveDrawerCount` records concurrent counts in order, saves identical amount and `startSequence` only once and refuses starts before the last finish. Server `drawer-close-api.test.ts` checks refusal of an older sequence on first and repeated Finish, `drawer-close-report.test.ts` first and last counts. Drop `/recount`, its error and stale hints. Browser `till-drawer-close.test.ts` keeps Count again after matches and beside “The amount exceeds the cash available.”

```
Land-check:
product: 55-135
tests: 130-280
files:
- packages/db/src/drawer-closes*.ts
- packages/db/src/errors.ts
- packages/db/src/index.ts
- apps/server/src/drawer-api.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/till-api.profile-*.test.ts
- apps/server/src/drawer-close-*.test.ts
- apps/server/src/testing/drawer-history-fixture.ts
- apps/server/scripts/bench/trading-day.ts
- apps/server/src/booking-advance.test.ts
- apps/server/src/daily-report-mail.test.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/server/src/report-api.deferred-close.test.ts
- apps/till/src/api/drawer-api.ts
- apps/till/src/api/client.test.ts
- apps/till/src/screens/till-drawer-close*.ts
- apps/till/src/till-app.clock.test.ts
- apps/till/src/i18n/strings*
- apps/till/test/till-app-fixture.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog/till.md
- docs/developers/conventions-ui.md
```

## 4 · Settle a float

On 1 January 2027 the owner said “don't list all the staff with floats in the menu - choose the person from a drop down”. The watcher recorded this at 20:14 and the owner’s “Yes, build it as drawn (Recommended)” at 21:48 in Lane H’s questions. Lane P’s drawing A2780-2 replaces the list in the spec’s §4.

Reuse `floorMoreRow` in the Cash menu, `packages/ui/src/components/wt-combobox.ts` for the person, `packages/ui/src/empty-read-message.ts` for an empty list and the existing Settle page for everyone.

**More → Cash.** Browser `till-waiter-float.test.ts` and `till-shell.device-zones.test.ts` check one **Settle a float** row last, even with no open floats. The menu makes no new read. Show Take, Add and both Settle controls like Close (`drawerPrinterId != null`). Keep your own float’s box on More’s first page, including “You should hold” on phones during a clock stop, Add and Settle. Hide Take while yours is open. Take and Add queue the audited opening only when the printer is on. Otherwise reuse the key notice from Cash in or out.

**Step 1.** Both Settle entries open `till-waiter-float`. Start with **Whose float**, a required boxed `wt-combobox` with `label-above` and `search="never"`. List open floats by display name, yours included. Preselect yours by matching the float ID from More when you have one. Otherwise show only the drop-down until you choose. Check the loading shape, `firstReadNotice` and Try again, and “Nobody has a float open.” alone for an empty list.

Read the chosen float before using Close’s ordinary Open drawer, once per page. Show the key note if opening fails or the printer is off. Show the note, amount, keypad and Save the count under the drop-down. Changing person clears the amount without reopening the drawer. A count saved at this drawer resumes at step 2 without opening it. Another drawer starts blind at step 1.

**Step 2.** After saving, hide the drop-down and show the name in the wrapping title, cash taken, guests’ cash, expected cash, count and difference. Use the words table in Lane P’s A2780-2 design.md, including the shared step 1 title, key note and zero wording. Count again returns to step 1 with the drop-down until Finish. If only expected cash changed, show the new figures and say cash moved (`waiter_float.cash_moved`). Ask for Finish again. If the count or drawer changed or another till settled the float, keep the page unchanged and show the drawing’s refusal above the button (`waiter_float.changed` on Settle). Keep `waiter_float.changed` for Take/Add. At €0 say that nothing goes into the drawer. Omit the difference sentence when the count matches. Close on success without another screen. Show the owner named and zero counts at phone and till widths, long names and the sideways layouts at 844 and 640 px.

**Server.** `waiter-float-api.test.ts` checks only signed-in staff with an allowed assigned drawer can list, read and settle floats. Return only open float IDs and display names, including your own. Before a count at this drawer return only `{ count: null }` for the chosen float. Keep More’s own summary separate. Take/Add stay personal. Keep assignment checks. Remove the printer-on requirement and test Take, Add, Count and Finish with the printer off. Keep clock checks on fresh Take/Add, Count and Finish, after replay. Check both displayed amounts on Finish and retry as in §3, including €50 replaced by €0 with unchanged expected cash. A repeated Finish returns the same answer with one deposit. Drop Start, its press ID, separate recount and the original-drawer refusal.

**Database.** `waiter-floats.test.ts` checks `settleWaiterFloat` saves `settlement_drawer_id` and `counted_by` with every count, preserves the first count, blocks Add and accepts a third count after €5 arrives. Only the last counted drawer can finish. Record the difference against the waiter and keep who counted. At €0 record the full shortage, deposit nothing and leave bills paid.

```
Land-check:
product: 195-440
tests: 270-590
files:
- packages/db/src/waiter-floats*.ts
- packages/db/src/errors.ts
- packages/db/src/index.ts
- apps/server/src/drawer-api.ts
- apps/server/src/receipt-print.ts
- apps/server/src/waiter-float-api.test.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/till-api.profile-*.test.ts
- apps/server/src/till-api.session-person.test.ts
- apps/server/src/daily-report-mail.test.ts
- apps/till/src/api/waiter-float-api.ts
- apps/till/src/api/client.waiter-float.test.ts
- apps/till/src/screens/drawer-dialog*.ts
- apps/till/src/screens/till-waiter-float*.ts
- apps/till/src/till-app.ts
- apps/till/src/widgets/floor-menu-layers.ts
- apps/till/src/widgets/till-waiter-float-menu.ts
- apps/till/src/widgets/till-shell-menus.ts
- apps/till/src/widgets/till-shell.device-zones.test.ts
- apps/till/src/i18n/codes*.ts
- apps/till/src/i18n/strings*
- apps/till/test/till-app-fixture.ts
- apps/server/src/guide/*/table-service.md
- docs/developers/conventions-ui.md
- docs/superpowers/plans/2026-11-28-i-a240-waiter-float.md
```

## 8 · One set of controls

Share frame, figures and refusals in `drawer-dialog.ts`. Browser `till-drawer-close.test.ts` checks repeated Finish shows figures without a slip line. `amount-field.test.ts` and `till-amount-entry.test.ts` check `typedMoney` accepts “412.” and money ignores a third decimal. Keep twelve whole digits here, nine by default and quantities unchanged. Share the press check in `drawer-entries.ts` and reuse `moneyField` from `till-request-fields.ts`. DB `waiter-floats.test.ts` and server `drawer-close-api.test.ts` reject changed details, malformed amounts and zero withdrawals. Drop unused `expectedPrinterId`, retaining assignment checks.

```
Land-check:
product: 100-225
tests: 55-150
files:
- packages/db/src/drawer-entries*.ts
- packages/db/src/waiter-floats*.ts
- packages/db/src/index.ts
- apps/server/src/drawer-api.ts
- apps/server/src/drawer-close-api.test.ts
- apps/server/src/waiter-float-api.test.ts
- apps/server/src/till-drawer-and-reopen-routes.ts
- apps/server/src/errors.ts
- apps/till/src/api/drawer-api.ts
- apps/till/src/api/client.test.ts
- apps/till/src/screens/drawer-dialog*.ts
- apps/till/src/screens/till-drawer-*.ts
- apps/till/src/screens/till-waiter-float*.ts
- apps/till/src/state/cash-amounts*.ts
- apps/till/src/widgets/till-amount-entry*.ts
- apps/till/src/widgets/cash-pay*.ts
- apps/till/src/widgets/guest-tip-steps.ts
- apps/till/src/i18n/strings*
- packages/ui/src/bill-money/amount-field*.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
```
