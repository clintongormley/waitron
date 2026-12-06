# Restore Till statement coverage (A1870)

**Goal.** Check how Counter sends another round when the kitchen routing check cannot answer or staff removes dishes that cannot go to a station. The full Till coverage check must meet the existing thresholds. Aim for about 98.2% statements or higher so the next change has room. The watcher added that target on 6 December at 04:49 and confirmed it at 04:54.

The 6 December scheduled run 47597476667 passed all nine Till shards but covered 49,753 of 50,770 statements, two below 98%. The previous completed Till coverage merge, run 47250663128, reported 98.01%. Lane F's `receipts/a1870-coverage/nightly-uncovered-statements.tsv` lists zero-hit statement starts in `apps/till/src/state/counter-round.ts` at 168, 175, 176 and 201, from the nine merged V8 files. The existing Counter round browser case removes one dish, so it cannot distinguish removal in ascending order from removal in descending order. At 05:59 the watcher directed the lane to use the scheduled report and measure the result in the pull request’s own full run.

- [x] `apps/till/src/state/counter-round.test.ts` uses the real `WorkingOrderStore`. Removing fresh dishes leaves the right dishes and says whether there is anything to send. At the three-second preview limit, either caller choice is respected. Reopening an order discards the old routing reply.
- [x] `apps/till/src/till-app-drafts.test.ts` checks that the selected dishes stay in the draft and staff can send again after the recovery read stalls.
- [x] `apps/till/src/till-app.attendance.test.ts`, `apps/till/src/till-app.hours.test.ts` and `apps/till/src/till-app.hours-approval.test.ts` check lost replies, explicit retry from My hours and the same recorded day, closed sign-ins, leaving the day during refresh, and choosing Edit after another manager answered.
- [x] `apps/till/src/till-app-allergy.editor-recovery.test.ts` and `apps/till/src/widgets/department-transfers.actions.test.ts` check that a pending save keeps its dialog open. Transfers also drop replies after access is lost and clear the refusal when staff choose another receiving zone.
- [x] Run the focused files with V8 coverage and check each added safeguard by deliberately breaking it in a disposable checkout. Compare the focused sample against the scheduled report.
- [ ] Dispatch the full CI workflow on the PR head. After landing, run `ci.yml` manually on `main` and read all nine Till jobs and their coverage merge. Both merges must pass at the existing limits.

The original estimate for the margin work was 0 product lines and about 450–850 test lines. This first group adds about 400 test lines and touches no product code.

**First pull request, 6 December 06:19.** The watcher cleared this group of tests to land once the pull request’s own full Till coverage run clears 98%. Use a separate one-page plan and watcher clearance for the remaining margin before splitting the A1870 suite. Consider the remaining cases from the original plan there, including a newer bill overtaking Send or Change, and leaving the manager’s approval view during a fresh queue read. The flake fixes have their own change.
