# A1845 · Recognise a full server runner pool

Server health should list waiting runs without raising `SERVER STUCK` when every reported server
slot was busy at the start of the queue scan. A waiting run with spare capacity and no recent start
in that run should still raise the alarm after five minutes.

[The failed check](https://github.com/clintongormley/waitron/actions/runs/47327206279/job/145021478623)
used a count of 11 of 13 at 11:41:14 UTC. Two more shards in
[the earlier run](https://github.com/clintongormley/waitron/actions/runs/47325757620) started at
11:41:53. The controller's turn history and GitHub's job timing put 13 jobs on 13 distinct slots
for the whole 11:42:17–11:42:34 check. Neither host had the memory to admit a waiting main job.
[The flagged run](https://github.com/clintongormley/waitron/actions/runs/47326382947) began server
work at 11:44:28, after the first controller job exit at 11:42:42. The 12-slot workflow snapshot
was a separate reading. The log timestamps put the variable's observation at 11:40:44 and its
occupancy sample at 11:41:14. The check used that earlier count.

1. In `scripts/ci-server-health.test.mjs`, add “defers the queue alarm when GitHub shows a full
   pool at scan start”. Use the existing `healthCommand("check", …)` fixture with 13 slots, 11
   occupied, zero promised, and the observation 109 seconds old. Put 13 running server jobs in the
   preceding run and an old unassigned job in the other run. Expect the full-pool report to name
   the waiting run. Use the same fixture to keep the alarm when only 12 runner IDs are distinct,
   a job completed before its read, a replacement started during the scan, or a newer controller
   occupancy sample shows room. Run the new cases and see the incident fail first.
2. In `scripts/ci-server-health.mjs`, return the scan time and a count of distinct runner IDs for
   server jobs still in progress that started before the scan's first second. The whole-second
   boundary keeps a later start rounded to the same second out of the count. Reuse
   `currentServerCapacity` for a usable, recent slot total. If the controller shows room and its
   occupancy sample predates the scan, defer when the GitHub count reaches the reported total.
   Use `observedAt` for a publisher without a separate occupancy timestamp. Report the GitHub
   count and scan time when this is the reason for deferring. The five-minute same-run pickup rule,
   planner recovery, routing and idle probes keep their existing inputs. This requires no new reads.
3. Describe this decision under the `check` command in `docs/developers/ci-and-gates.md`. GitHub
   can still show a lost runner's job in progress after its slot clears. A newer controller sample
   takes precedence. Run `pnpm exec vitest run scripts/ci-server-health.test.mjs scripts/ci-hosted-route.test.mjs scripts/ci-server-first.test.mjs --reporter=default`.
   After landing, dispatch Server health on `main` and verify the check step on its reported commit.
   The regression test exercises the full-pool decision even if the manual run has an idle pool.

The watcher cleared two limits after the branch review at 14:02 on 4 December. The GitHub count
must also contain enough distinct runners that started after the controller count to fill the gap.
Only a live capacity read supplies the slot total for this inference. When the live read fails,
keep using the snapshot's own count. Check that the alarm still fires when all jobs started before
the controller count, when only one pickup explains a two-slot gap and when only the fallback
snapshot reports a smaller pool.

Estimate about 45 added product lines, 100 test lines and eight lines in the CI guide. The routing
qualification backlog remains open for its existing live evidence.
