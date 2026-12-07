# A1771 Find a bill refund return test plan

**Goal** — Make the Chromium check wait for the receipt to close when staff choose Find a bill after a completed refund. This gives PR #5403 a reliable landing check.

**Assignment** — The Lane F watcher’s 7 December 09:53 note in `questions.md` assigns a separate small PR from main. The repair lands first. PR #5403 then needs five passing runs on its combined tree. The owner’s 08:51 answer for the Seats and Split PR, recorded in the same file, was “OK, land once green”.

**Evidence** — The existing Find a bill variant failed at the receipt assertion on main at `7c737c02b788aa15b0d9b8c969c18290b03f2f5b` and on the earlier #5403 combined tree. The refund window had closed while the receipt was still mounted. At `d5e47ab4760973d7c3ddc7a5c422c7029e19cdbd`, 0 of 10 fresh runs failed on main and 0 of 10 failed with #5403 applied. A path-limited `git diff --exit-code` confirmed equal test, fixture, dialog and navigation files across those trees. The earlier unmodified-main failure is the reason to repair the shared test first.

**Why wait for the receipt** — Find a bill closes the refund and calls `backFromFoundDocument`, which calls `back` and schedules a browser traversal with `history.go`. The navigation handler then clears the receipt. The test’s `flush` waits for a timer and Lit’s render. The receipt can still be mounted after both finish.

- [ ] In a disposable checkout, briefly delay the real `history.go` at `apps/till/src/till-navigation.ts` in `back` while it still returns true. Run the existing test and confirm the Find a bill variant fails at the receipt check because traversal is late.
- [ ] In `apps/till/src/till-app.test.ts`, in “closes a completed Refund through %s”, use the suite’s `expect.poll` pattern for the receipt presence comparison. Keep both expected values, the refund-window assertion and the original Find a bill element identity assertion. The Close variant checks receipt presence when the refund window has closed.
- [ ] From `apps/till`, run `pnpm exec vitest run src/till-app.test.ts -t "closes a completed Refund through"`. Check that both cases pass with the delay. Then, on the disposable copy only, let `back` return true without calling `history.go`. The Find a bill variant must fail at the receipt check. Restore the original navigation and check that both cases pass again.
- [ ] Finish and land the separate test PR through the normal gates. Before landing #5403, run the focused command five times on its tree combined with updated main and require both cases to pass in every run.

**Size and scope** — About one test line replaced. Zero production lines, no new fixture or helper, and no new test case. Both temporary controls exercise the existing refund navigation.
