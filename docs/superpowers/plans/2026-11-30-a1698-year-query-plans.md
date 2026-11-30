# A1698 Keep bill search, table warnings and the staff download fast

Staff can find a bill and see table warnings with a year of past service. The staff download
holds the database write lock for less time while preparing the same files.

## Pass rule before the first replay

- Use one `node:26-slim` image digest for both revisions. Record Node, SQLite, STAT4 and the
  absence of planner statistics. Drop one warmup and report the median and maximum of 15 samples.
- Reuse A1690/A1691's SQL capture and synthetic 90,000-bill year. Add 90 old unpaid departures
  with issued sales, including part payments and corrections. For warnings include 60,000
  past parties with table links, 180,000 order events and 600 historical merges. Keep live
  no-order and quiet warnings and one live party with a merged predecessor in both fixtures.
- Time the combined reads for Find a bill's default page and text search (10 ms median each),
  by-id read and table warnings (5 ms each). Record timings before adding history too. On the
  year fixture compare complete ordered results between base and candidate. Include permitted
  and refused zones, a paid Counter bill awaiting handover, and a ticketed deferred-payment
  closure that stays out. Unrelated history alone must leave the results equal.
- Reuse the A1690 file-backed ZIP fixture with 1,601 and 8,005 editions at about 160 kB each
  and 12,000 and 60,000 bookings. Time the first write-lock callback inside the real staff
  download with a fresh administrator session. Run with the target authoring 2.5% and 95% of
  editions. At both shares require medians at most 8 ms and 15 ms respectively and at least
  twice as fast as the same route on the base at each size. At a fixed clock compare every
  unpacked file, including the target's editions and cancellations and the exclusion of peers'
  editions. Leave all export parts present for timings.

## Build and check

1. Replay `find-bill-bills.ts` and `table-warnings.ts`. Fix only a measured miss. Use existing
   indexes to limit the input to the slow read. For Find Bills, reuse Counter waiting's union of
   live statuses and the settled branch with A1691's literal index conditions. Keep the zone,
   ticket and deferred-payment predicates with their existing meaning. Keep ordering and money.
   For each changed read, add a failing product-query plan and result check in
   `history-read-plans.test.ts`. Run `find-bill-bills.test.ts` or `till-api.table-warnings.test.ts`
   for the affected behavior.
2. In `packages/db/src/schema/menu/publication.ts`, add one index on `menu_versions(created_by)`.
   If the author-heavy replay still misses, use a single covering index on
   `(created_by, created_at, menu_id, number)` so SQLite can read all selected version data from
   it. First catch the scan in the real preparation query in `packages/menu/src/personal-data.test.ts`.
   Keep its existing per-person file assertions. Rebuild the core starting migration with
   `migration-baseline rebuild --set core`, name the venue reset on the PR's first line, and run
   the schema, trigger, starting-migration and unchanged `inmutabilidad` guards.
3. Replay the candidate and compare `pnpm protection-list` before and after from `apps/server`.
   Expect one extra index. Delete the bundle and its index entries from `docs/backlog.md` and
   `docs/backlog/architecture.md`. Point the A1688 historical link at the old bundle at this
   plan's base. Record timing receipts and any `Sale-path read changed:` line in the PR.

Budget about 40 handwritten product lines and 60 test lines, plus generated schema and docs.
Physical-box and cold-storage timings stay under A1308 closeout, as the watcher cleared at
12:05 CET on 30 November. The slice reuses the existing download flow and tables.

At 12:52 CET the watcher cleared landing the default-page and staff-download improvements if
one text-search trial still missed 10 ms. On the same year fixture, the existing indexed query
took 22.02 ms and the explicit table-result trial took 24.29 ms. The trial left the 91 ranked
matches and their scores equal. The branch keeps the indexed query.
