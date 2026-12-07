# A1771 Find a bill refund return test plan

**Goal** — Make the Chromium check wait for a completed refund to return to the same Find a bill screen. This gives PR #5403 a reliable landing check.

**Assignment** — The Lane F watcher’s 7 December 09:53 instruction assigns a separate small PR from main. The repair lands first. PR #5403 then needs five passing runs on its combined tree.

**Evidence** — The existing Find a bill variant failed at the receipt assertion on main at `7c737c02b788aa15b0d9b8c969c18290b03f2f5b` and on the earlier #5403 combined tree. The refund window had closed while the receipt was still mounted. At `d5e47ab4760973d7c3ddc7a5c422c7029e19cdbd`, ten fresh main runs and ten runs with #5403 applied each passed both variants. A path-limited `git diff --exit-code` confirmed equal test, fixture, dialog and navigation files across those two trees.

**Why wait for the receipt** — Find a bill closes the refund and calls `backFromFoundDocument`, which calls `history.go`. The navigation handler then clears the receipt. The test’s `flush` waits for a timer and Lit’s render. The guard checks the rendered receipt after the browser traversal has had time to finish.

- [ ] In `apps/till/src/till-app.test.ts`, in “closes a completed Refund through %s”, use the suite’s existing `expect.poll` pattern for the receipt presence comparison. Keep the two expected values, the refund-window check and the original Find a bill element identity check. Keep the existing action and close-event handling.
- [ ] From `apps/till`, run `pnpm exec vitest run src/till-app.test.ts -t "closes a completed Refund through"`. The Close case must keep the receipt and Find a bill must remove it. In a disposable checkout, withhold the Find a bill traversal once and verify that the latter case still fails at the receipt check. Restore it and verify both cases pass.
- [ ] Finish and land the separate test PR through the normal gates. Before landing #5403, run the focused command five times on its tree combined with updated main and require both cases to pass in every run.

**Size and scope** — About one test line replaced. Zero production lines, no new fixture or helper, and no new test case. The failing and passing checks exercise the existing refund navigation.
