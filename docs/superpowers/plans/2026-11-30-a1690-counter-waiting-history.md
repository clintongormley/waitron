# A1690 Keep Counter waiting fast as ticket history grows

Keep Counter waiting from scanning historical tickets while it holds the venue write lock.
Keep placed bills already handed over but still unpaid. Show settled counter bills only while
they have a ticket and await collection. Use the existing indexes.

## What the box image's SQLite measured

Product-test SQL and binds replayed on `node:26-slim` (Node 26.13.1, SQLite 3.54.1, STAT4 off, no
planner statistics). The in-memory scratch replay retained each test's live rows and added
90,000 settled and collected bills, 450,000 lines and 360,000 tickets. The discount case also
added 18,000 adjustments. Each figure is a median of 15 executions with matching result rows.

| Read | Year median |
| --- | ---: |
| Transfer: copy a group, its active lines, or arriving dishes | 0.013–0.020 ms |
| Release: Fire one line, find held work, or clear lines without active work | 0.001–0.020 ms |
| Edits: move a dish or split it into units | 0.014–0.017 ms |
| Meal end: unserved dishes | 0.046 ms |
| Discount ending: adjustments on edited dishes | 0.028 ms |
| Counter waiting: discover bills / read their dishes | 255.483 ms / 0.018 ms |
| Group records: identify emptied groups | 0.002 ms |

Counter discovery traversed the line index twice across history. The table above has all
historical bills collected. In two added scenarios, 10% or 30% of counter and table bills had
no tickets or collection stamp. Another 29 or 21 old, ticketed counter bills still awaited
handover. The original and candidate both returned those bills and excluded unticketed settled
ones. An indexed union narrows the bills first and checks each settled candidate for a ticket.
It took 0.014 ms with all history collected, 13.21 ms with 10% unticketed (original 236.44 ms)
and 28.69 ms with 30% unticketed (original 228.05 ms). The partial index still contains old
unticketed bills, so the remaining work grows with their number. These shares are scenarios,
not measurements of a venue's mix. A collection filter on both statuses dropped unpaid bills.

On a file-backed migrated venue in the same image, 15 warm staff ZIP requests held the first
write turn for a median/max of 26.5/28.7 ms with 1,601 menu editions and 12,000 bookings, and
113.8/122.8 ms with 8,005 editions and 60,000 bookings. Synthetic menu documents were 160 kB.
A scratch author index reduced the two medians to 3.5 and 7.9 ms with the same menu file.
Keep the menu performance entry open with the box image figures. The queue specifies no schema
change. Physical box and cold-storage timings remain open. [Previous measurement](https://github.com/clintongormley/waitron/pull/4058)

## Build and check

1. In `apps/server/src/history-read-plans.test.ts`, use the existing history fixture and capture
   helper. Assert the same Counter waiting result after adding collected history. Assert the
   partial-index lookup, bill-keyed line searches and absence of full bill or line scans. Run this case
   red for the plan. Counter handover covers which bills appear, handover flags and totals.
2. In `apps/server/src/working-order-counter.ts`, select candidate IDs from placed counter bills
   through `working_orders_status_idx` and uncollected settled counter bills through
   `working_orders_uncollected_idx`. Use the same party restriction in both branches of
   `UNION ALL`. Require a ticket through a bill-keyed `EXISTS` in the settled branch before
   grouping. Derive the ticket flag from the existing left join. Keep the totals, sort and
   later reads as they are.
3. Run the history, Counter handover and pending-discount SQL files. Capture the implemented
   statement and replay it on the box image. Run the before and after
   [protection list](../../developers/testing-guide.md#the-protection-list) and check for
   `EQUAL`. In `docs/backlog/architecture.md` and `docs/backlog.md`, keep the open menu
   performance question and the unmeasured Find a bill and table warning reads. Remove the seven
   measured reads from the open entries. The PR names
   `GET /api/orders/counter-waiting` under `Sale-path read changed:`.

About 30 product lines and 40 test lines, plus the backlog edit. No migration.

Claude reviewed the plan on 30 November 2026. The watcher cleared it at 08:25 CET with the test
scope and backlog changes above, and queued A1691 for the remaining cost of old unticketed bills.
