# A1688 year-volume query plans

The pass board and its coverage warning should read current kitchen work without paying for collected bills. A staff data download should find the person's menu editions without scanning everyone else's stored menu documents. The three asks are in the [query plans bundle](../../backlog/architecture.md#bundle-query-plans-and-indexes-measured-on-a-year-of-data).

## What the box SQLite measured

Replayed SQL and arguments from the current product tests at `cb7611b423` on `node:26-slim` (`v26.13.1`, SQLite `3.54.1`, STAT4 off, no planner statistics). The scratch database copied the current table and index definitions and the tests' live rows. It added 360 synthetic days with 250 collected bills per day, 450,000 lines including extras and 360,000 fired tickets spread over fixture stations. Each figure is the median of 31 warm executions of one statement. Each candidate returned the same rows. These figures cover the statements, with the database in memory.

| Statement | Current year | Candidate year |
| --- | ---: | ---: |
| Pass board, every station | 113.2 ms | 0.027 ms, uncollected bills |
| Pass board, one station | 58.4 ms | 0.026 ms, uncollected bills and named ticket lookup index |
| Pass coverage, requested dishes | 27.2 ms | 0.034 ms, uncollected bills |
| Menu editions by author, 1,605 editions with ~160 kB synthetic documents | 12.6 ms | 0.006 ms, author index |

The requested-only ticket index gave 0.031 ms for coverage, while the board also needs fired dishes. Fire already starts from a group or bill (under 0.1 ms in the replay). The top-level-dish reads stayed bounded. `listOrderGroups` used party and group indexes (0.026 ms). Working-order serving and send reads used line or bill IDs (0.001–0.014 ms). Both `move-bill` reads used bill IDs (under 0.012 ms), finish used its bill IDs (0.007 ms), and the allergy tick used line IDs (0.003 ms). Removing the unary plus in `listOrderGroups` made SQLite choose the parent index and took 99.8 ms. Keep the existing predicates. The author query still scanned at five years (52.4 ms with 8,009 editions), while the index found the three matching editions in 0.005 ms. The earlier whole-lock-turn receipt is in [#4058](https://github.com/clintongormley/waitron/pull/4058).

## Build and check

1. In `apps/server/src/history-read-plans.test.ts`, use the existing SQL capture and historical fixture with `readScopedPassBoard` (all stations and one station) and `readPassCoverage`. Start with a requested live dish and collected history. Check that both reads keep their current results, and that their emitted SQL looks up lines by bill from the uncollected index and produces only the expected candidate bill IDs. Run that test red on the current code. Keep the existing pass cases for fired and held dishes and station scope. In `packages/menu/src/personal-data.test.ts`, check the author download's actual SQL uses a `created_by` lookup, alongside the existing assertions that each person receives their own editions. Run it red on the current code.
2. Lift the station queue's uncollected-bill subquery into `apps/server/src/kitchen-ticket-state.ts` and reuse it in `working-order-station-queue.ts`, `pass-board.ts` and `pass-coverage.ts`. Keep the pass's current filters for service, party, station and request status. Have the station-scoped board name `ticket_items_working_order_line_id_key` with `indexed by`. The bill filter alone still chose the station's historical range in the replay. Leave Fire and the ticket schema as they are.
3. Add `menu_versions_created_by_idx` on `createdBy` in `packages/db/src/schema/menu/publication.ts`. Rebuild core with `pnpm --filter @waitron/server migration-baseline rebuild --set core`. A760 part 3 is on main at `eed41cc3c02b7b0406963c662ede0183f59aed15` ([#2539](https://github.com/clintongormley/waitron/pull/2539)). The baseline rebuild resets venues. Put that first in the PR. Keep the download's existing fields, permissions and write-lock turn.
4. Run the red cases green with `src/history-read-plans.test.ts`, `src/pass-board.test.ts`, `src/pass-board.requested.test.ts`, `src/pass-coverage.test.ts`, `src/pass-release.test.ts` and `src/device-api.pass.test.ts` in server, and `src/personal-data.test.ts` in menu. Run the schema, append-only, behavioural-trigger and starting-migration guards and fiscal `inmutabilidad` from the house rules. Compare the before and after protection lists and explain any difference. Rerun the changed reads on the box SQLite. Remove the completed entries from `docs/backlog.md`, `docs/backlog/architecture.md` and `docs/backlog/till.md` after recording the result. The PR names `GET /api/expo/board` and `GET /api/device/pass-board` on its `Sale-path read changed:` line.

Allow about 25 product lines and 75 test lines, plus generated core files and the backlog edit. Keep the migration and pass fixes together so the bundle closes in one PR.
