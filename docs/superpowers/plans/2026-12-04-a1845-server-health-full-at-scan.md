# A1845 · Recognise a full server runner pool

Server health should list waiting runs without raising `SERVER STUCK` when every reported server
slot was busy at the start of the queue scan. A waiting run with spare capacity and no recent start
in that run should still raise the alarm after five minutes.

[The failed check](https://github.com/clintongormley/waitron/actions/runs/47327206279/job/145021478623)
read 11 of 13 slots, with zero promises at 11:41:14 UTC. Two more shards in
[the earlier run](https://github.com/clintongormley/waitron/actions/runs/47325757620) started at
11:41:53. GitHub lists 13 distinct disposable runners active at the 11:42:17 scan start. All four
server jobs in [the flagged run](https://github.com/clintongormley/waitron/actions/runs/47326382947)
were queued for six minutes by then and started after earlier jobs completed. The 12-slot workflow
snapshot was a separate reading. The alarm used the fresh read of the older 13-slot observation.

1. In `scripts/ci-server-health.test.mjs`, add “defers the queue alarm when GitHub shows a full
   pool at scan start”. Use the existing `healthCommand("check", …)` fixture with 13 slots, 11
   occupied, zero promised, and the observation 109 seconds old. Put 13 running server jobs in the
   preceding run and an old unassigned job in the other run. Expect the full-pool report to name
   the waiting run. The same setup with 12 distinct active runners must still alarm. Include a
   control with a replacement job that started after the scan began, so mixing observations across
   reads cannot create a full-pool finding. Run the new cases and see the incident fail first.
2. In `scripts/ci-server-health.mjs`, reuse the standalone check’s existing job inventory and scan
   timestamp. Count distinct runner IDs for server jobs in progress whose start time is at or
   before that timestamp. Every inventory page is fetched after that common instant. Keep
   `currentServerCapacity` as the source for a usable, recent slot total. If the controller shows
   room and the GitHub count reaches that total, use the existing full-pool decision and report
   the job count and its scan time. Keep planner recovery, routing, idle probes and the five-minute
   same-run pickup rule as they are. Add no reads to the check.
3. Describe this decision under the `check` command in `docs/developers/ci-and-gates.md`. Run
   `pnpm exec vitest run scripts/ci-server-health.test.mjs scripts/ci-hosted-route.test.mjs scripts/ci-server-first.test.mjs --reporter=default`.
   After landing, dispatch Server health on `main` and verify the check step on the landed commit.
   The incident test exercises the full-pool decision even if the manual run has an idle pool.

Estimate about 20 added product lines, 60 test lines and five lines in the CI guide. The routing
qualification backlog remains open for its existing live evidence.
