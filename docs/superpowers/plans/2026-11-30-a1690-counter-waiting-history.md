# A1690 Keep Counter waiting fast as ticket history grows

Staff can open Counter waiting without the box looking up tickets on collected, settled bills.
Keep placed bills already handed over but still unpaid, and include settled counter bills only
while they have a ticket and are awaiting collection. Existing indexes suffice.

## What the box SQLite measured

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

Counter bill discovery traversed the line index twice across history. A correlated ticket lookup
removed those passes but still searched historical counter bills (9.38 ms). An indexed union of
placed and uncollected settled counter bill IDs, with a ticket count on the existing join, took
0.014 ms. A single uncollected predicate wrongly dropped handed-over unpaid bills in this fixture.

On a file-backed migrated venue in the same image, 15 warm staff ZIP requests held the first
write turn for a median/max of 26.5/28.7 ms with 1,601 menu editions and 12,000 bookings, and
113.8/122.8 ms with 8,005 editions and 60,000 bookings. Synthetic menu documents were 160 kB.
A scratch author index reduced the two medians to 3.5 and 7.9 ms with the same menu file.
Record the box measurement in the existing backlog bundle. An index addition, cold storage and
physical box timings are outside this item. [Previous measurement](https://github.com/clintongormley/waitron/pull/4058)

## Build and check

1. In `apps/server/src/history-read-plans.test.ts`, use the existing history fixture and capture
   helper. Assert that Counter waiting still returns a placed, collected bill and a settled bill
   with a ticket, and excludes collected settled bills and a settled bill without a ticket.
   Its bill query must look up lines by bill ID and avoid a history-wide scan of bills or lines.
   Run this case red for the query plan. The existing Counter handover suite checks the returned
   flags and totals through the route.
2. In `apps/server/src/working-order-counter.ts`, select candidate IDs from placed counter bills
   through `working_orders_status_idx` and uncollected settled counter bills through
   `working_orders_uncollected_idx`. Use the same party restriction in both branches of
   `UNION ALL`. Derive the ticket flag from the existing left join and require a ticket for
   settled rows in `HAVING`. Keep the grouping, totals, sort and later reads as they are.
3. Run the history, Counter handover and pending-discount SQL files. Capture the implemented
   statement and replay it in box SQLite. Compare A1308 protection lists. Update
   `docs/backlog/architecture.md` and `docs/backlog.md` to leave only open work. The PR names
   `GET /api/orders/counter-waiting` under `Sale-path read changed:`.

About 30 product lines and 40 test lines, plus the backlog edit. No migration.
