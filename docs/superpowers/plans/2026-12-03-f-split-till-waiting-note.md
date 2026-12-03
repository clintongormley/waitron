# Move the Waiting list kitchen note (Lane F)

**SPLIT-TILL-APP-REST.** The owner wrote, “i can wait until the review, but i don't want this task to be forgotten. after the redesign we should reach a happy state with small files, so anything left that is big should be refactored”. [Backlog](../../backlog.md)
On 2 December at 13:05 the watcher said, “the next plan moves a whole screen flow at a time (its data, actions and display together), with spare room left in the caps — use these two PRs' timing to size it.”

The trial (#4261) moved 95 lines in about 81 minutes. The next two PRs were #4970 (104 lines, 16m50s) and #5016 (89 lines, 14m08s). [Predecessor plan](2026-12-02-f-split-till-app-core.md)
Those times run from slice start to PR opening and exclude CI. Budget roughly 30–60 minutes to open this single flow, with room under the three-hour limit. Record actual time and lines moved in the lane log.

## Move the flow

- [ ] Run the two browser suites below for a baseline. The supplied hunk check found this scope clear in #5028, #5027, #5025, #5010 and #4983.
  Refresh the open PR file lists and compare hunks with the current source before moving the flow.
- [ ] Extract `apps/till/src/till-app.ts` lines 7045–7177 into `apps/till/src/screens/waiting-kitchen-note.ts`. Move the read generation, editor data, read and save actions, and template together. Preserve existing behavior.
- [ ] Follow `CopiedBillQuestion` in `state/copied-bill-question.ts`. Expose only `WaitingKitchenNote(host, callbacks)`, `open(event)` and `render()`. Give the controller a host with `isConnected`, `requestUpdate`, `updateComplete` and `shadowRoot`.
  Pass live getters and callbacks for the API, operator session, shell and visible uncollected row check, Waiting refresh and reporting a `CounterError` on the host.
  Read `orderVisit`, store `loadGeneration`, `activeTabKey`, `drill` and `#counterSends` live when checking the captured view.
- [ ] Wire `render()` at line 24218 in the same slot and shadow root. Route `edit-waiting-kitchen-note` to `open(event)` at line 24301. Keep event propagation and the app’s leave coordination.
  Limit `TillApp` edits to that wiring, the live inputs, removing moved state and dropping the unused `KitchenNoteSnapshot` import. Keep private APIs intact.
  Reuse `TillOrderKitchenNote`, `counterError` and `codeMessage`. Keep the Counter basket, party note handlers, widget, server, API and design outside this move.
- [ ] Preserve every guard and update in order. Check that the read still belongs to this view before setting editor data and again after `updateComplete`. Clear only that read’s editor if it goes stale. Request host updates where editor state changes triggered them before.
  Set pending before the write, reuse the submission ID for the same note on retry and send the same note and order or party revisions. Clear pending on the original editor in `finally` and leave any newer editor alone after success or refusal.
  Call `closeEditor()` before clearing state because it dispatches the close event synchronously. Keep the refresh on success and the host error on a stale write.
  Return focus after `updateComplete` with the original session and connected-button checks. Keep other save refusals in the editor.

## Verify and open the PR

- [ ] Run the same browser suites before and after the move and record the passing test counts. Keep every assertion and all test and support files as they are.
  `pnpm --filter @waitron/till exec vitest run src/till-app-kitchen-note.test.ts src/widgets/counter-waiting.test.ts --reporter=default`
  Check the existing cases for a paid order’s note with the basket intact, retry after a lost response, and a read invalidated before the editor renders.
  Also check the newer editor after an older save succeeds or fails, the Waiting bill’s party revision and stale edit, and focus returning to the real row action after Cancel.
- [ ] Expect about +170/−135 product TypeScript lines and over 100 net lines off the app. It has 25,102 lines against a 25,146 cap. Lower its entry in `scripts/product-file-size-limits.json` by the measured net reduction to preserve the 44 spare lines. Recalculate against main’s count and cap if the row conflicts.
- [ ] Stage the new module with the move and inspect `git diff --cached --color-moved=dimmed-zebra --color-moved-ws=allow-indentation-change` for changes in guards, ordering and markup.
  Run `pnpm --filter @waitron/till typecheck` and `pnpm exec vitest run scripts/product-file-size.test.ts --reporter=default` after staging the module.
- [ ] Keep SPLIT-TILL-APP-REST open and update its pointer in `docs/backlog.md` in the implementation PR. Use `finish-branch` with two Claude run-it reads because the move includes guards for work that overlaps in time. Verify CI on the PR’s current head.
