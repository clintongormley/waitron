# Move table order reads out of the Till app

## Reuse search

- `rg -n 'TableOrderRead|getTabLines\(|getPartyBills\(|class FloorRead|class TablePrintStatus' apps/till/src` found the existing readers and loading notice. Reuse the Till API, `FloorRead`, `TablePrintStatus` and `TillTableSplit.splitRefusalRead`. `TableOrderRead` in `screens/table-order-loading.ts` drives the loading placeholder through `watchFirstRead`. Keep it on the screen. The Counter and departure readers serve their own flows.

## Scope

Lane F · SPLIT-TILL-APP-REST · PR 59. Allow three hours to open the PR. On 14 December at 19:02 the watcher confirmed the owner’s 1 December 14:34 “go” in the `waitron-4b` transcript. The go covers splitting only. Developers can edit the requests together while the app still decides which bill to show. Staff see the same screens, words and actions. [Owner request](../../backlog/till.md#small-files-in-the-till-after-the-device-screens-redesign-split-till-app-rest-lane-f)

Move these `apps/till/src/till-app.ts` blocks into `TillTableReads` in `apps/till/src/state/till-table-reads.ts`. Keep method arguments, defaults, request order and checks.

1. **Lines and groups** (`6655–6759`, `6780–6794`, `6923–6958`). Move foreground and background reads, group and Current orders application, and the print-only refresh. Move the line and group read numbers, `linesRead`, `groupsUnread` and `groupsReadFor`. Allergy refresh and draft Send recovery still share `nextGroupsRead` and `showGroups`. Keep reprint commands and the unread-group command refusal in the app.
2. **Party bills** (`6817–6861`, `6900–6907`, `6960–7108`). Move the floor snapshot reads, amount reread, timer, own-change hold, reload and combined line-and-bill read. Move the bill and amount read numbers and both hold counters. Preserve the hold’s release and timeout, background deferral, split-refusal handling, and the order of settlement, Pay, split, draft and menu updates. Keep `followBillsRead`, bill choice and `loadBillBalance` in the app as callbacks where needed.

Construct once after `#floorRead`. Pass the app’s reactive fields through the host and use lazy arrow callbacks for private helpers and live state. Redirect direct calls and the opening/navigation, draft/service, split, settlement, Pay and live/print refresh callbacks. At 8048 bind loadPartyBills to the reader (initialise it after 6549 and before the host at 7808), preserving all arguments. Settlement and bill choice share the latest party-bill read number. Move the read-reset tail of `#forgetParty` as one call at its current position so leaving still invalidates outstanding answers before clearing the displayed data.

**Connections.** No templates move. Pass the app directly for its public fields, API, connection, render root and update request. Supply live access to split, print, floor, settlement, draft flow, draft sync, menu offers and order visit. Forward refreshOpenPayLines, tableMenuActive, orderScreenShown, hasLeftOrder, hasLeftParty, sentNow, followBillsRead, loadBillBalance and reloadTables.

Expose refreshTableLines, loadTabLines, showGroups, retakePartyFromFloor, rereadAmounts, rememberOrderParty, rereadOpenTableOrder, rereadBillsOnTimer, ownBillsChange, reloadOrder, loadLinesAndBills, loadPartyBills and the reset. Keep other moved methods private. Redirect shared state in the app at these base lines.

- Lines and group readiness at 2224, 5978, 6645, 6800, 6918, 7958, 11406 and 11600. Allergy and Send recovery share group numbering and flags at 3125–3149, 8159–8163 and 8212.
- Hold count at 1598. Latest bill read counter, amount invalidation and settled state at 1770, 2601–2607, 2837, 6275, 7120, 7879 and 8676. Keep the chosen read in the app. Reset at 8628–8639.


**As built, 15 December 2026.** The reader reuses the app’s navigation host for the API, connection, tables, bills, draft sync, menu offers, visit and screen state. It also reads and sets the party and sets errors through that host. `ReadHost` supplies the remaining connections. The app still updates shared read counters.

## Prove each move

Run the cases before and after with `pnpm --filter @waitron/till exec vitest run <files> --reporter=default -t <case>` and record test counts. On each tree, make each break separately in a disposable checkout under `mktemp -d`. Verify the named failure, restore and rerun. Clean only the checkout and scratch files you created.

- **Lines and groups.** Bypass the success check against `tabLinesCurrent` in `loadTabLines`. In `src/till-app-table-service.test.ts`, “shows the table the waiter opened, not the lines of an earlier order whose read answers later” must lose `Tarta` or revision `2`. Bypass the `groupsShown` check in `showGroups`. In `src/till-app-drafts.test.ts`, “keeps the groups and current orders the recovery read when an older read answers later” must lose the recovered groups or order number `12`. Also run “shows a printing problem an older read answers after a recovery”.
- **Party bills.** In `src/till-app-parties.test.ts`, bypass the success check against `partyBillsRead` in `loadPartyBills`. “keeps the next table's bills when the last table's bills read” must replace `[bill7]` in the success case. Drop the first `amountsReread` comparison in `rereadAmounts`. “an earlier Change's floor read failing after a later Change's re-read has finished changes nothing” must send an extra bills read. Also run the `m1: a 15-second re-read sent before this till's own Move this bill` case and `src/till-app-split-table.reads.test.ts`’s “a late bills answer writes nothing” case.

Use the shared title prefixes for both parameterised pairs. In parties, disable the timeout for “a Move this bill that gets no answer” (expect no switch to wo-4), then separately drop the background start comparison for m1 (look for a wrong notice). The poll is 15 seconds. The hold uses TABLE_REQUEST_LIMIT_MS (150 seconds in state/draft-request.ts). Also try skipping reset against the table-switch cases, bypassing refreshTableLines’ stale check against live-connection and table-service, and dropping the fifth bound argument against till-app-move-dishes.test.ts (look for lost bills on failed open). Record surviving breaks as gaps. Keep existing tests unchanged.

**Files and counts.** At `cda15ab9b6`, the app is 12,613/12,628 lines, the Table Order screen 1,778/1,785 and `apps/till/src/widgets/bill-pay-dialog.ts` 2,500/2,500. Target about 1,000 changed lines as the watcher measured PRs 57 and 58 (15 Dec 01:57 and 05:12). The ranges span 358 lines. Allow for wrapping and redirects. Estimate app 12,303 and new file 455, about +615/−470 product lines, net +145 against 310 lost. Tests and test support each +0/−0. In `scripts/product-file-size-limits.json`, lower the app cap by each section’s measured loss after formatting, keeping 15 spare lines (about 12,318). Keep net product growth under half the app loss. Run `pnpm --filter @waitron/till typecheck` and `pnpm exec vitest run scripts/product-file-size.test.ts` with the new file listed by Git. Report per-file counts and `git diff --numstat` totals. Record the move in `docs/backlog.md` and `docs/backlog/till.md` and keep the split open.
