# Pay device-sheet test close wait

The late equipment reply test should still check which reader stays selected when Chromium takes longer to close the first Pay window. The Lane F watcher's assignment of 4 December 2026 at 19:28 calls for a small test repair and a before-and-after run with Back delayed.

- [ ] In a disposable checkout, hold for 300 ms and then forward the real `history.go` call during the existing "an earlier Pay's equipment answer" case. Run `pnpm --filter @waitron/till exec vitest run src/till-app-till-device-sheet.test.ts -t "an earlier Pay's equipment answer" --reporter=default`. The current case should fail at the first dialog removal assertion while Back is held.
- [ ] In `apps/till/src/till-app-till-device-sheet.test.ts`, reuse `closeBillPay(el)` from `apps/till/test/bill-pay-app.ts` before reopening Pay. It emits the same close event and waits until the app has removed the dialog. Keep both reader assertions and the order of the equipment replies. Run the same delayed-Back case on the fixed test, then run the whole test file with no delay.
- [ ] Remove the resolved open incident from `docs/backlog/ci.md`, as the backlog requires. Carry its #5027 evidence into the PR with A1809, #5175, #5180 and the delayed-Back comparison. Keep #5175's historical shard-deadline note, whose separate stall remains open. Run finish-branch and land this test-only PR once its current-head checks pass.

Expected change: zero product lines, about two test lines added and three removed, and the deleted incident paragraph. The delayed-Back probe stays outside the branch.
