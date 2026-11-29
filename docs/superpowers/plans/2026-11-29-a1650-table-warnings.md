# Warn when a table needs attention (A1650 2b)

Staff see **Take the order**, then **Check the table** in the next slice, on the floor and in table
details, with elapsed minutes and **Snooze 5 min**. Each department sets the warning timings on
**Tables** as the warnings become available.
[A1650 design §§5.2–5.3 and §6](../specs/2026-11-28-a1650-table-warnings-design.md)

The watcher cleared this split on 29 November at 05:33 CET within the owner's design approval
(session `2b00948c`, line 817). Build on #4644 and rebase after it lands. Floor 5b.2 reuses these jobs.

## 2b-1 — Take the order

- **Timings and Tables.** Add nullable `noOrderWarnMinutes` (2, 5, 10, 15, default 5) and
  `quietWarnMinutes` (10, 15, 20, 30, 45, 60, default 20) to `packages/db/src/schema/venue-service/service.ts`.
  Null means Off. Use venue-service's operations, routes, configuration transfer and dashboard draft
  and Save for No order yet. Omitted fields keep their values. Show the warning group with a Courses
  link and then Needs clearing. Remove the timeline and its dashboard draft wiring (watcher, 05:40
  CET). Keep the standalone editor, server settings and data for slice 3. Test separate saves, Off,
  invalid inputs, configuration transfer and dashboard edit/reload.
- **Signal.** Add shared `no_order_yet` with ISO `dueAt`. Use seating, the current department and
  placed orders across the family, including held orders and the existing bill-arrival rule. A draft
  leaves the clock alone. Batch facts once for `working-order-table-state.ts` and Snooze through
  `table-warnings.ts`. In `apps/server/src/table-signals.test.ts`, pin the due boundary, Off, move,
  merge and placed order versus draft.
- **Snooze.** Add `noOrderSnoozedUntil` to `packages/db/src/schema/parties.ts`. In
  `till-table-routes.ts`, POST `/api/tables/:id/warnings/:kind/snooze` with `{ partyId, dueAt }`.
  Require take-orders and zone access. Match holder and occurrence in the write transaction. Return
  204 and refresh even for stale taps. Snooze for five minutes from acceptance. Test stale and
  duplicate taps, the boundary and the action, zone and session-person inventories.
- **Till.** Replace step chips with the amber warning below Bill. Keep the old Done route and data
  through slice 3. Move chip drawing out of `screens/till-floor-screen.ts` to `widgets/step-chip.ts`
  to keep the screen below its 3,250-line cap. Reuse floor polling, minute redraw and the step chip
  layout. Wire the tap through `api/floor-api.ts` and `till-app.ts`. Pin rank and time, the chip,
  and the tapped tuple and refresh in the existing floor and table details suites.

## 2b-2 — Check the table

- Add the Quiet table timing to Tables alongside the active warning (watcher, 06:18 CET).
- Add `quietActivityAt`, `quietSettledAt` and `quietSnoozedUntil` to parties. Use the latest seating,
  placement, serving increase, first bill request or received payment, including advances. Stamp
  serving and bill requests in `working-order-serving.ts` and `bill-request.ts`. The two settlement
  callers of `clearBillRequestIfPaid` stop Quiet for good once a real bill family is fully paid.
  Unpaid departure and empty bills do not settle it. On merge keep the surviving party's stop.
- A due No order or Fire warning keeps Quiet hidden through snoozes. If No order is enabled, Quiet
  waits for an order. Reuse the same warning and Snooze seams. `apps/server/src/table-signals.test.ts`
  owns the activity and settlement cases. The till tests the chip and the other displayed states.

For each slice, rebuild core, run the schema guards and start the PR with **Resets venues**. Update
both guides and the backlog. Check EN/ES, both themes and widths. Lane P and the owner read the
pictures before landing. Estimate 2b-1 at 280–390 product and 200–310 test lines, 2b-2 at 120–190
product and 130–200 test lines. Count generated schema and guide edits separately.
