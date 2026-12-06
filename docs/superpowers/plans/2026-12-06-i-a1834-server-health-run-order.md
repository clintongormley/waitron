# A1834 · Count recent server starts before raising a stall alarm

Server health should leave a waiting run out of the alarm when recent job starts cover the free slots. A pool with free slots and no recent starts still raises the alarm. The watcher assigned this follow-up in Lane I’s questions on 6 December at 01:47 and cleared the counting rule at 02:33 after Claude’s plan review.

[Health run 47588927209](https://github.com/clintongormley/waitron/actions/runs/47588927209) saw 12 of 13 slots occupied. Run 47587178843 was created at 00:19:59 UTC and its waiting jobs were created at 00:28:29. The five minutes before the check contained 14 starts from run 47586939517 (created 00:17:16, jobs created 00:29:23) and four from run 47587041694 (created 00:18:24, jobs created 00:28:05). The check compared job creation times across runs and raised the alarm despite the starts.

- In `scripts/ci-server-health.test.mjs`, add the 12-of-13 replay with 18 starts from two runs. Watch it raise `SERVER STUCK` before changing the check. Keep the tests for free slots with no recent starts and for fewer starts than free slots. Suppress the alarm in a disposable copy under `mktemp -d` and show those two assertions fail. Update the cases that expect the alarm based on job creation order.
- In `scripts/ci-server-health.mjs`, remove the job-order comparison and `oldestWaiting` bookkeeping. Keep the capacity, job age, inventory and duplicate-job checks. Report how many starts covered the free slots and which runs are still waiting. Routing, planner rescue, probes and controller scheduling are outside this change.
- Update `docs/developers/ci-and-gates.md` to describe the counting rule and when a skipped run raises the alarm once starts stop. `docs/backlog.md` has no open A1834 entry. Run the server health, hosted route, server-first and workflow suites. Finish the reviewed PR, check its CI and land it.

Expected size is about 15 changed production lines, 40–70 changed test lines and one CI guide paragraph.
