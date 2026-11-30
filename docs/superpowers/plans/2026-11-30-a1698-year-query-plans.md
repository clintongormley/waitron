# A1698 Keep bill search, table warnings and the staff download fast

Staff can find a bill and see table warnings with a year of past service. The staff download
holds the database write lock for less time while preparing the same files. This closes the
[query-plan bundle](../../backlog/architecture.md#bundle-query-plans-and-indexes-measured-on-a-year-of-data).

## Pass rule before the first replay

- Use the same `node:26-slim` image digest for both revisions. Record Node, SQLite, STAT4 and
  the absence of planner statistics. Drop one warmup and take 15 samples per case. Report
  median and maximum. The sample sizes below describe synthetic venues.
- Reuse Lane E's A1690/A1691 product SQL capture and 90,000-bill history fixture. Include old
  collected bills and paid bills with no tickets, plus recent open, placed and paid counter
  bills and a paid ticket still awaiting handover in both fixtures. Compare complete results
  before and after adding unrelated history. On the year fixture, the median for each read must be at most 10 ms for
  Find a bill's default page and text search, and at most 5 ms for its by-id read and table
  warnings. Time each case's combined database reads. Include no-order and quiet tables,
  one merged party and unrelated historical party activity. Use a fixed clock and scoped bill
  cases with a permitted and a refused zone.
- Reuse the A1690 file-backed probe with 1,601 and 8,005 editions at about 160 kB each and
  12,000 and 60,000 bookings. Measure inside the first write-lock callback of the real staff
  ZIP route with a fresh administrator session. Require medians at most 8 ms and 15 ms,
  respectively, and at least twice as fast as the same route on the base at each size. Compare
  the complete unpacked ZIP files at a fixed clock. Seed another author's editions to verify
  their exclusion alongside the target's authored and cancelled editions. The same hold includes all export parts.

## Build and check

1. Replay `find-bill-bills.ts` and `table-warnings.ts`. If a read misses its target, use the
   emitted plan to limit its input with an existing index. Find Bills can use the status index
   for open and placed bills and A1691's partial index for settled, ticketed Counter bills.
   Preserve zone filtering, ordering, money and the deferred-payment exclusion. Add a failing
   plan and result check in `history-read-plans.test.ts` for each changed read. Run the existing
   `find-bill-bills.test.ts` or `till-api.table-warnings.test.ts` for the affected behavior.
2. Add the measured `menu_versions(created_by)` index in
   `packages/db/src/schema/menu/publication.ts`. In `packages/menu/src/personal-data.test.ts`,
   first catch the scan in the real preparation query's plan. Keep its existing per-person file
   assertions for authored and cancelled editions. Rebuild the core starting migration with
   `migration-baseline rebuild --set core`. The PR first line names the venue reset. Run the
   schema, trigger, starting-migration and unchanged `inmutabilidad` guards.
3. Replay on the candidate and run the `pnpm protection-list` before/after comparison from
   `apps/server`. Report the measured index as the expected schema addition and inspect any
   other differences. Delete the bundle from `docs/backlog.md` and `docs/backlog/architecture.md`.
   Keep timing receipts in the PR and name any affected selling request under `Sale-path read changed:`.

Budget about 40 handwritten product lines and 60 test lines, plus generated schema and docs.
A new table, a new export flow, physical-box timing and cold-storage timing are outside this slice.
