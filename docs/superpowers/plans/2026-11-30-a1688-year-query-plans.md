# A1688 year-volume query plans

Keep the pass board and its coverage warning responsive as collected kitchen tickets accumulate. The [query plans bundle](https://github.com/clintongormley/waitron/blob/82e128129b890a4ebbbf1ca7f1b9fd1fb34a8e57/docs/backlog/architecture.md#bundle-query-plans-and-indexes-measured-on-a-year-of-data) also asks for dish and menu measurements. A760 part 3 is on main ([#2539](https://github.com/clintongormley/waitron/pull/2539)). The pass can use the indexes already on the box and land without a venue reset.

## What the box SQLite measured

Replayed product-test SQL and binds on `node:26-slim` (`v26.13.1`, SQLite `3.54.1`, STAT4 off, no planner statistics). The scratch database copied the table and index definitions and each test's live rows, then added 360 synthetic days with 250 collected bills per day, 450,000 lines with extras and 360,000 fired tickets where the fixture had kitchen tickets. Uncollected bills came only from the test fixtures. Each figure is the median of 31 warm statement executions in memory. The table uses the implemented SQL at `e2d2fc06a4`. Both versions returned the same rows.

| Statement | Without filter and pin | With filter and pin where used |
| --- | ---: | ---: |
| Pass board, every station | 113.55 ms | 0.025 ms |
| Pass board, one station | 59.78 ms | 0.025 ms |
| Pass board, two selected stations | 173.85 ms | 0.027 ms |
| Pass coverage, requested dishes | 24.73 ms | 0.032 ms |
| Dark-pass warning, recent dishes | 25.91 ms | 0.026 ms |

The planning replay at `cb7611b423` added a second station to a capture for one station. The table uses a product test that selected two stations. The planning replay also measured a requested-only index at 0.031 ms for coverage. The board's mixed set of group and bill cards used both line indexes (0.099 ms), and Fire looked up one group or bill (under 0.1 ms).

In the planning replay, `listOrderGroups` used party and group indexes (0.026 ms). Serving and Send used line or bill IDs (0.001–0.014 ms). Both `move-bill` reads used bill IDs (under 0.012 ms), Finish used bill IDs (0.007 ms), and the allergy tick used line IDs (0.003 ms). Removing the unary plus in `listOrderGroups` made SQLite choose the parent index and took 99.8 ms. Keep the existing predicates and leave the unnamed top-level reads open in the bundle.

The author statement scanned 1,605 editions with ~160 kB synthetic documents in 12.6 ms. An author index retrieved the same three rows in 0.006 ms. At 8,009 editions it went from 52.4 to 0.005 ms. Keep the menu entry open for a whole download write-lock measurement on the box, updating it with these statement results. [Prior lock measurement](https://github.com/clintongormley/waitron/pull/4058)

## Build and check

1. Extend `apps/server/src/history-read-plans.test.ts` to check bill-to-line-to-ticket lookups for all and selected pass stations, pass coverage and the dark-pass warning, plus the absence of a ticket scan in the mixed card read. Check that the board still shows a ready counter dish on a settled bill awaiting collection, and that coverage still sees a requested dish. Keep the station queue case for the live-bill boundaries. Run the pass cases red first. Add `listOrderGroups` to the dish-plan check and prove it catches removing the unary plus in a disposable copy.
2. Move only the station queue's uncollected-bill subquery into `kitchen-ticket-state.ts` and reuse it in `working-order-station-queue.ts`, `pass-board.ts` (including `firedPassDishes`) and `pass-coverage.ts`. Keep the visibility filters and the station queue's unary plus. In the station-scoped board name `ticket_items_working_order_line_id_key` with `indexed by`. The bill filter alone still chose the station's historical range.
3. Run the history, pass board, requested, coverage, release, device-pass and station-output suites. Replay the changed statements on the box SQLite and compare the A1308 protection lists. Close the pass entry in `docs/backlog/architecture.md` and `docs/backlog/till.md`. Record the remaining measurements and update the bundle count there and in `docs/backlog.md`. Name `GET /api/expo/board`, `GET /api/device/pass-board` and `GET /api/device/pass-monitor-board` on the PR's `Sale-path read changed:` line.

Allow about 25 product lines and 80 test lines, plus the backlog edit. Claude reviewed the plan, and the watcher cleared it with the changes above on 30 November 2026 at 07:24 CET in Lane E's `questions.md`.
