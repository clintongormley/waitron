# Lane E A1843 mutation headroom

On 4 December, `db` shard 4, `ui-core` shard 4 and `ui` shard 35 were cancelled after 25m15s, 25m16s and 50m16s of elapsed job time. The previous day, `ui` shard 32 was cancelled at 50m16s. The runner logs show mutations still being tested at cancellation. The reported Actions incident ended at 02:30 UTC, before the 4 December run started at 05:05 UTC. The downloaded reports cover 16/4/40 completed db/ui-core/ui shards on 3 December and 15/3/40 on 4 December. [3 December run and reports](https://github.com/clintongormley/waitron/actions/runs/47040256286), [4 December run and reports](https://github.com/clintongormley/waitron/actions/runs/47271291162), [GitHub Actions incident](https://stspg.io/ty2lj8g7ps5q).

Get Claude’s plan review and watcher clearance before starting implementation or a PR. Refresh `packages/{db,ui-core,ui}/mutation-costs.json` from both runs. Use `scripts/mutation-costs.mjs` for db and the documented browser recipes for ui-core and ui. Keep prior weights for eligible files absent from both runs and the byte fallback for files with no known weight. The candidate tables and packing checks are in `~/waitron-campaign-e/receipts/a1843`. [Browser cost recipes](../../developers/ci-and-gates.md#dbs-mutation-shards-are-packed-by-estimated-cost).

| Package | Jobs before → after | Selected files | Highest combined weight in a multi-file job | Files in jobs of their own |
| --- | ---: | ---: | ---: | --- |
| db | 16 → 18 | 179 | 745 → 658 | `sales.ts` (779) |
| ui-core | 4 → 6 | 33 | 1538 → 961 | `wt-input.ts` (1207), `derive.ts` (1099) |
| ui | 41 → 44 | 147 | 5574 → 4201 | `wt-row-actions.ts` (7486), `wt-floor-map.ts` (5336) |

The simulation runs the existing greedy whole-file sharder, whose weights rank work. Keep all selected files, the 30 UI line ranges, the 25/25/50-minute deadlines and the merged score floor of 90. Limit implementation to three matrix count changes in `.github/workflows/mutation.yml`, changed table entries and matching count updates in `scripts/ci-workflow.test.mjs`, affected pins in `scripts/mutation-shard.test.mjs` and current counts in `docs/developers/ci-and-gates.md`.

Run `pnpm exec vitest run scripts/mutation-shard.test.mjs scripts/ci-workflow.test.mjs`. Use `scripts/mutation-shard.mjs` to check that every shard is non-empty and that the selected files and line ranges match the old assignments in aggregate. Dispatch `mutation.yml` on the feature branch with `-f packages=ui,ui-core,db` and check its run names the candidate SHA. After landing, run the same check on `main` at the merge SHA. In both runs require every selected shard and all three merged scores to pass, with elapsed shard job times at most 23/23/48 minutes for db/ui-core/ui. Apply the lane’s GitHub health checks to both measurements. If a hosted run misses, record the exact longest job, its elapsed time and the reason. Use one diagnostic and one fix per attempt.
