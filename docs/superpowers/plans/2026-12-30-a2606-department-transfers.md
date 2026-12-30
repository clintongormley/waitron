# A2606 · Move an order to another department

## Reuse search

- `rg -il 'department[ _-]?transfer' apps packages docs/developers DESIGN.md -g '!*.json' -g '!*.sql'` — extend `department-transfer-api.ts`, venue-service’s `department-transfers.ts`, `department-transfer-monitor.ts` and `till-department-transfer-flow.ts`. Keep permissions, one pending request per order, automatic withdrawals and live refresh.
- `rg -l 'inspectTargetTable|beforeCurrentBusinessDay|tableTarget\(|elapsedMinutes\(' apps packages -g '*.ts'` — reuse `move-bill.ts`, `readVenueClock`, `business-day-clock.ts` and table labels. Skip `order-destination.ts` because tapping there acts immediately. Here staff confirm with Accept.

## Current design

- Owner, 30 Dec 2026, 00:14, “Yes, with those changes (Recommended)” (`desk/done/20261229-2322-d-a2606-department-transfers-2.md`). Use `~/waitron-campaign-p/designs/a2606-2/design.md` sheets 1–4 (send 01–13, receive 20–32, More 40–45, failures 50–55) and `builder-notes.md` rules 1–23. Its opening corrections supersede the pictures and older transfer wording.
- Keep DESIGN.md’s Counter c1–c6 (9 Dec), floor a1–a7 (9–12 Dec), More h4/h4b/h4d (11 Dec) and allergy a1–a5 (14 Dec). Rebase PR 1 after A2626 lands so sent dishes hide Cancel order.

## Pieces used

- Order menu and placement use `order-bill-sheet.ts`, `table-party-actions.ts` and `table-action-panel-placement.ts`. Jobs and counts use `floor-job-list.ts`, `floor-bar.ts` and `order-counts.ts`. Names and ages use `counter-paid-settlement.ts`, `table-targets.ts`, `table-signals.ts`, `duration-format.ts` and `i18n/t.ts`.
- Use `packages/ui/src/components/wt-*.ts` for step-sheet (in the order from ⋮, modal elsewhere), menu-row, spinner, answer-row, disclosure, combobox, textarea, form-actions, button and toast. Keep `dialog-heading-back.ts`, `first-list-read.ts`, `first-read-notice.ts`, `empty-read-message.ts`, `form-feedback.ts` and `refusal-box.ts`.

After Claude’s read and watcher clearance, watch each test fail as expected before implementing. Update six till languages and five `table-service.md` guides. Check 390/1280 px headlessly, both themes, English/Spanish/Galician. Show PRs 1 and 2 as partial (old receiving window until PR 2, full notices in PR 3). Each PR records `Design rule change:` for P. P reviews before push. **The owner sees the built screens before the watcher lands them.**

## PR 1 · Ask, withdraw and follow requests (3 hours)

- [ ] `department-transfers.sender.test.ts` — paid and unpaid ⋮ target one order. Put “Move to another department” with icon below Move to a table. Ask closes and confirms once even if live refresh arrives first. Waiting opens Withdraw even after service. Use one fading page toast for send and withdrawal. Retire the Request block, #currentTab and custom row styles. Update pending in codes.ts and its test. Guard taps for 400 ms (`busy-press.ts`).
- [ ] `till-floor-screen.job-list.test.ts` — amber “Move request from Bar” first on Tables and Counter. At three minutes from `createdAt`, without another event, add the sender’s reminder, change ⋮ and count both kinds in More. Either side can still act.
- [ ] Service `department-transfers.test.ts` — replace the 100 limit in `listDepartmentSentTransfers` with the venue’s current business day by `resolvedAt`. Prove 101 answers survive, yesterday’s drop out and overnight pending requests stay. Return received requests answered or withdrawn this business day in a separate `receivedHistory` field for the receiving desk only. Test desk access in `department-transfer-api.test.ts`.
- [ ] `department-transfers.summaries.test.ts` — More always opens both queues. Earlier starts folded and shows sent and received requests answered or withdrawn this business day, newest resolution first. Keep `receivedHistory` separate from `incoming` and `sent`. Test that it adds no job row or More count in `till-app-device-zones.test.ts` and no notice in `department-transfer-monitor.test.ts`. Use department results alone for history and reminders. Test overnight unsent edits before dropping the selected-order read, retaining it separately for recovery if needed.

Keep the 1,000-line limit. Put the order label and waiting text for `till-counter-screen.ts` and `basket.ts` in a new `counter-transfer-menu.ts`. Move the queues and Earlier out of the till’s `department-transfers.ts` into a new `department-transfer-list.ts`.

<details><summary>PR 1 · 1,075 product lines added, 478 removed · 891 test lines added, 490 removed</summary>

```
Land-check:
product: 1075-1075
tests: 891-891
files:
- docs/superpowers/plans/2026-12-30-a2606-department-transfers.md
- packages/venue-service/src/department-transfers*.ts
- packages/module/src/module.ts
- apps/server/src/department-transfer-api.ts
- apps/server/src/department-transfer-api.test.ts
- apps/till/src/widgets/refusal-box.ts
- apps/till/src/i18n/help-strings.ts
- apps/till/src/api/department-transfers*.ts
- apps/till/src/state/department-transfer-monitor*.ts
- apps/till/src/screens/till-department-transfer-flow.ts
- apps/till/src/widgets/department-transfers*.ts
- apps/till/src/widgets/department-transfer-styles.ts
- apps/till/src/widgets/department-transfer-list.ts
- apps/till/src/widgets/order-table-names.test.ts
- apps/till/test/department-transfer.ts
- apps/till/src/screens/counter-transfer-menu.ts
- apps/till/src/screens/counter-bill-actions.ts
- apps/till/src/screens/counter-paid-order.ts
- apps/till/src/screens/till-counter-screen.ts
- apps/till/src/screens/till-counter-screen.test.ts
- apps/till/src/screens/till-counter-floor*.ts
- apps/till/src/screens/order-bill-sheet.ts
- apps/till/src/screens/floor-job-list.ts
- apps/till/src/screens/till-floor-screen.ts
- apps/till/src/screens/till-floor-screen.job-list.test.ts
- apps/till/src/state/floor-jobs*.ts
- apps/till/src/widgets/floor-bar*.ts
- apps/till/src/widgets/floor-menu-layers.ts
- apps/till/src/widgets/table-party-actions.ts
- apps/till/src/widgets/basket.ts
- apps/till/src/widgets/basket.test.ts
- apps/till/src/widgets/till-shell.ts
- apps/till/src/widgets/till-shell-menus.ts
- apps/till/src/widgets/till-shell.test.ts
- apps/till/src/widgets/till-shell.device-zones.test.ts
- apps/till/src/till-app-styles.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-boot-and-counter.test.ts
- apps/till/src/till-app-device-zones.test.ts
- apps/till/src/till-app-floor-layout.test.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/i18n/codes*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/schedule-and-transfers.ts
- apps/till/src/i18n/strings/shifts-eu.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/server/src/guide/*/table-service.md
```

</details>

## PR 2 · Accept or decline (3 hours)

30 Dec 2026 · Part 2 added 623 product lines and 869 test lines at `d54c7f7e65`.
After the Back button checks, `git diff --numstat 8c71c30407 4a408b8828` shows
623 product lines added and 482 removed, 881 test lines added and 337 removed.
These counts include generated files and exclude guides.

- [ ] Watcher, 30 Dec 04:25 and 04:30: land parts 1 and 2 together. Remove the duplicate incoming notices with the old window. Index the current business day’s answers and measure the read before and after on the box’s SQLite (node:26-slim). Report both figures. Earlier keeps the current table so staff can find the order.
- [ ] Schema and service `department-transfers.test.ts` — store missing or blank reasons as NULL, trim text and constrain stored reasons to NULL or nonblank. Retire `reason_required` throughout. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core` and the five schema checks in `.claude/rules/data.md`. Lead the PR with the venue reset and loss of older backup compatibility.
- [ ] `department-transfer-api.test.ts` — only transfer allergy preview and acceptance allow empty or occupied tables awaiting clearing. Allow clearing on joined members through seatMergeMembers too, preserving held and moving checks. Test ordinary moves still refuse. Preserve closed-area confirmation and refuse tables needing moving. `floor-jobs.test.ts` and `floor-today.test.ts` — use the clearing signal for map, details and disabled ordinary choices. Keep Cleared available under other jobs until pressed. Tapping opens occupied orders, including joined tables. Long press keeps Open primary.
- [ ] `department-transfers.actions.test.ts` — replace `transfer-choices.ts` with “Move request from Bar”, folded dishes, required “Destination” and side-by-side Decline/Accept. Named counters first, tables by area, “no table” last for unpaid only. Only a counter’s list preselects it. Test fading destination confirmation, failed reads, revised table_required copy (codes.test.ts), changed orders, optional reason, Back preserving choice and return to remaining requests.

Move `inspectTargetTable` from `move-bill.ts` into a new `move-bill-target.ts` for the clearing rule. Put Destination choices in a new `department-transfer-destination.ts` and pass closed areas from `till-app.ts` for the headings.

<details><summary>PR 2 · 500–850 product lines including generated files, 350–600 test lines</summary>

```
Land-check:
product: 500-850
tests: 350-600
files:
- packages/db/src/schema/venue-service/department-transfers*.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- packages/venue-service/src/department-transfers*.ts
- packages/venue-service/src/errors.ts
- packages/module/src/module.ts
- apps/server/src/department-transfer-api*.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/move-bill.ts
- apps/server/src/move-bill-target.ts
- apps/server/src/floor-today-merges.ts
- apps/server/src/floor-today-table.ts
- apps/till/src/widgets/page-toasts.ts
- apps/till/src/api/department-transfers*.ts
- apps/till/src/screens/till-department-transfer-flow.ts
- apps/till/src/widgets/department-transfers*.ts
- apps/till/src/widgets/department-transfer-styles.ts
- apps/till/src/widgets/department-transfer-destination.ts
- apps/till/src/widgets/transfer-choices.ts
- apps/till/src/widgets/order-table-names.test.ts
- apps/till/src/state/table-precedence*.ts
- apps/till/src/state/floor-jobs*.ts
- apps/till/src/state/floor-today*.ts
- apps/till/src/widgets/table-targets*.ts
- apps/till/src/widgets/floor-table-menu.ts
- apps/till/src/screens/floor-job-list.ts
- apps/till/src/screens/till-floor-table-dialogs.ts
- apps/till/src/screens/till-floor-screen.details.test.ts
- apps/till/src/screens/till-floor-screen.job-list.test.ts
- apps/till/src/screens/till-floor-screen.today-joins.test.ts
- apps/till/src/widgets/order-counts.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-device-zones.test.ts
- apps/till/src/i18n/codes*.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/schedule-and-transfers.ts
- apps/till/src/i18n/strings/shifts-eu.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/server/src/guide/*/table-service.md
```

</details>

## PR 3 · See answers on any page (2½ hours)

30 Dec 2026 · The watcher cleared up to 790 test lines at 08:41 for the review fixes. The
product limit remains 760. The owner still needs to see all three parts together.

30 Dec 2026 · Revised estimate requested by the watcher at 08:09. Allow 760 added product lines
and 710 added test lines in total. At `01bfe0024d`, `git diff --numstat 4a408b8828 01bfe0024d`
shows 604 product and 563 test lines added for retries, live answers, grouped notices and placement
on Tables. The estimate includes the remaining checks on a covered Counter, kitchen Undo, scrolling
the last card clear, live updates and fixes from review.

Put the till’s notice in a new `department-transfer-notice.ts` to keep it out of `department-transfers.ts`.

- [ ] `department-transfer-monitor.test.ts` and `till-app-boot-and-counter.test.ts` — one white notice, newest first. Show incoming with Open only off the lists. Dismiss one or open the rest in More. Sent, withdrawn and destination confirmations fade after eight seconds. Keep answers until dismissal or business-day change. Use state/local-storage.ts for waiting and displayed IDs per venue and department across sign-out and reload. Test that first read suppresses prior answers except those IDs. Remove the old notices section. Each PR drops unused strings per “What goes” after checking consumers. Name both order and department on unsent edits. Check rule 7 spacing above refusals and Undo, last-card access and 400 ms tap protection.
- [ ] `department-transfer-api.test.ts` — verify the caller before revealing `not_pending` details (`outcome`, accepted `tableLabel`). Sender and actions tests distinguish refused presses (red) from automatic closure (white). For all four actions reuse `write-answer.ts`. After silence or `server.internal`, keep choices and reread immediately. A retry of a completed action shows its result once.

<details><summary>PR 3 · 320–550 product lines, 250–480 test lines</summary>

```
Land-check:
product: 320-550
tests: 250-480
files:
- packages/venue-service/src/department-transfers*.ts
- packages/venue-service/src/errors.ts
- apps/server/src/department-transfer-api*.ts
- apps/till/src/state/department-transfer-monitor*.ts
- apps/till/src/screens/till-department-transfer-flow.ts
- apps/till/src/widgets/department-transfers*.ts
- apps/till/src/widgets/department-transfer-styles.ts
- apps/till/src/widgets/department-transfer-notice.ts
- apps/till/src/widgets/order-table-names.test.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-styles.ts
- apps/till/src/till-app-boot-and-counter.test.ts
- apps/till/src/till-app-device-zones.test.ts
- apps/till/src/till-app-close-without-paying.test.ts
- apps/till/src/till-screen-bodies.ts
- apps/till/src/screens/kitchen-undo.ts
- apps/till/src/screens/floor-refusal-box.ts
- apps/till/src/state/local-storage.ts
- apps/till/src/widgets/page-toasts.ts
- apps/till/src/widgets/refusal-box.ts
- apps/till/src/widgets/unsent-extras.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/schedule-and-transfers.ts
- apps/till/src/i18n/strings/shifts-eu.ts
- apps/till/src/i18n/strings/floor*.ts
- apps/server/src/guide/*/table-service.md
```

</details>
