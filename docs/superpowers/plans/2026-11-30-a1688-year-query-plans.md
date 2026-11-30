# A1688 year-volume query plans

Keep the pass board and its coverage warning responsive as collected kitchen tickets accumulate. The [query plans bundle](../../backlog/architecture.md#bundle-query-plans-and-indexes-measured-on-a-year-of-data) also asks for dish and menu measurements. A760 part 3 is on main ([#2539](https://github.com/clintongormley/waitron/pull/2539)). The pass can use the indexes already on the box and land without a venue reset.

## What the box SQLite measured

Replayed product-test SQL and binds from `cb7611b423` on `node:26-slim` (`v26.13.1`, SQLite `3.54.1`, STAT4 off, no planner statistics). The scratch database copied the table and index definitions and each test's live rows, then added 360 synthetic days with 250 collected bills per day, 450,000 lines with extras and 360,000 fired tickets where the fixture had kitchen tickets. Each figure is the median of 31 warm statement executions in memory. Each candidate returned the same rows.

| Statement | Current year | Candidate year |
| --- | ---: | ---: |
| Pass board, every station | 113.2 ms | 0.027 ms, uncollected bills |
| Pass board, one station | 58.4 ms | 0.026 ms, uncollected bills and named ticket lookup index |
| Pass board, two stations | 118.7 ms | 0.024 ms, same lookup |
| Pass coverage, requested dishes | 27.2 ms | 0.034 ms, uncollected bills |

A requested-only index gave 0.031 ms for coverage. The board also needs fired dishes. Its second statement, for a mixed set of group and bill cards, used both existing line indexes and took 0.099 ms. Fire already starts from one group or bill (under 0.1 ms). The station-output warning's recent-dishes statement is separate and still scanned tickets (26.0 ms).

`listOrderGroups` used party and group indexes (0.026 ms). Serving and Send used line or bill IDs (0.001–0.014 ms). Both `move-bill` reads used bill IDs (under 0.012 ms), Finish used bill IDs (0.007 ms), and the allergy tick used line IDs (0.003 ms). Removing the unary plus in `listOrderGroups` made SQLite choose the parent index and took 99.8 ms. Keep the existing predicates and leave the unnamed top-level reads open in the bundle.

The author statement scanned 1,605 editions with ~160 kB synthetic documents in 12.6 ms. An author index retrieved the same three rows in 0.006 ms. At 8,009 editions it went from 52.4 to 0.005 ms. Keep the menu entry open for a whole download write-lock measurement on the box, updating it with these statement results. [Prior lock measurement](https://github.com/clintongormley/waitron/pull/4058)

## Build and check

1. Extend the capture in `apps/server/src/history-read-plans.test.ts` to run `readScopedPassBoard` for all and several stations and `readPassCoverage` over collected history. Check the candidate bill IDs, the bill-to-line-to-ticket lookups, and the absence of a ticket scan in the mixed card read. Keep a requested dish and a ready dish on a settled, uncollected counter bill visible where each belongs. Check that collected, abandoned and made-here work is excluded. Run the pass case red before changing production. Extend the existing dish-plan check to `listOrderGroups` and prove it catches removing its unary plus in a disposable copy.
2. Move only the station queue's uncollected-bill subquery into `kitchen-ticket-state.ts` and reuse it in `working-order-station-queue.ts`, `pass-board.ts` and `pass-coverage.ts`. Keep the current visibility filters and the station queue's unary plus at its call site. In the station-scoped board name `ticket_items_working_order_line_id_key` with `indexed by`. The bill filter alone still chose the station's historical range. The plans for reading whole cards and Fire are already bounded.
3. Run `src/history-read-plans.test.ts`, `src/pass-board.test.ts`, `src/pass-board.requested.test.ts`, `src/pass-coverage.test.ts`, `src/pass-release.test.ts` and `src/device-api.pass.test.ts` in server. Replay the changed statements on the box SQLite and compare the A1308 protection lists. Close the pass entry in `docs/backlog/architecture.md` and `docs/backlog/till.md`, and update the remaining work and bundle count there and in `docs/backlog.md`. Name `GET /api/expo/board`, `GET /api/device/pass-board` and `GET /api/device/pass-monitor-board` on the PR's `Sale-path read changed:` line.

Allow about 25 product lines and 80 test lines, plus the backlog edit.
