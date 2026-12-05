# Shared print-delivery refresh (A1794)

Staff keep seeing print and email delivery progress in the Till and Dashboard. Move both
five-second timers onto the existing `TickingClock` as requested by [A1794 item 8](../specs/2026-12-02-one-of-each-ui-design.md#a1794--consolidations-with-no-look-to-decide).
Keep the current delivery rules, live updates and screen wording. The other server polls,
kitchen-board read deadlines and arrow keys have their own slices.

## Implementation

- **Dashboard** (`apps/dashboard/src/widgets/order-detail-dialog.ts`). Use a `TickingClock`
  with `startOnConnect: false`. Its tick calls `#readDeliveries()` so the existing passive
  `getOrder` query still refreshes through `LiveData`. Start on a queued or sending snapshot.
  Stop when the order changes or the attempt ends. Let the controller stop on disconnect.
- **Till** (`apps/till/src/screens/till-document-delivery.ts`). Register a manual-start
  `TickingClock` on the existing Lit host. In `#scheduleDeliveryReread`, cancel the previous
  tick, keep the existing `shouldRereadDelivery` decision and retain the callback with its
  target, session and visit. On the first tick, take the callback and stop the clock before
  invoking it. The callback keeps `#ticketIsCurrent` and the existing paired reads. Their
  outcomes can schedule the next tick, including a late failure of the receipt-print read.
  Call `stopDeliveryReread()` when the sale view closes so the clock and callback are both cleared.
  `liveGate` runs on a fixed interval, while this delay restarts after each result that needs
  another read. Record
  the one-tick use in the `TickingClock` entry in `docs/developers/shared-pieces.md`.
- In `docs/backlog.md`, remove both delivery views from the remaining work once they share
  the clock. Estimate about 30 product lines added and 20 removed, and 25 test and guard
  lines added and 15 removed, plus about 25 lines for the Dashboard bill-switch case below.
  Budget three hours to an open PR.

## Verification

1. Start red with `pnpm exec vitest run scripts/shared-display-clocks.test.ts`. Remove the
   Dashboard dialog's interval exception and extend the Till check to reject literal
   `setTimeout` in `till-document-delivery.ts`. Expect each old call to fail its check.
   The Till timeout check reads that one file. Both checks read source text and miss aliases
   and indirect calls.
2. Repeat that guard after the change. Run the existing Dashboard
   `src/widgets/order-detail-dialog.delivery.test.ts` cases for passive reads, live events,
   errors, terminal status and detach. Switch from a queued bill before its first tick and
   assert the new bill reads only after its own five seconds. Advancing past the old deadline
   must produce no passive read.
3. In `src/till-app.test.ts`, add interval and clear-interval to the existing `soldF1` fake
   timers. Run its `a full invoice's delivery on the sale view` block to check the 4,999 ms and
   5,000 ms boundary, close, retries and handover. In `src/till-app.invoice-printer-choice.test.ts`
   and `src/till-app.document-printer-choice.test.ts`, point the existing five-second timer shims
   at intervals. Run both files and keep their assertions for disconnected retries, late
   receipt-print failure and live recovery. Both suites pay cash, so the five-second interval shim
   does not advance a pending card-payment check. In a disposable checkout, remove the clock stop
   from `stopDeliveryReread()`, verify the sale-view close test fails, and restore it.
4. Run unchanged `write-path.e2e.test.ts`, `inmutabilidad.test.ts`, `till-api.sell-published.test.ts`
   and `till-app-menu-refresh.test.ts`. Review the branch and use the normal hook and current-head
   CI before landing.
