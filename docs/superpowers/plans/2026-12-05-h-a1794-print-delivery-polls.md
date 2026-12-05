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
  Keep `stopDeliveryReread()` clearing both the clock and the callback.
- In `docs/backlog.md`, remove both delivery views from the remaining work once they share
  the clock. Estimate about 30 product lines added and 20 removed, and 25 test and guard
  lines added and 15 removed. Budget three hours to an open PR.

## Verification

1. Start red with `pnpm exec vitest run scripts/shared-display-clocks.test.ts`. Remove the
   Dashboard dialog's interval exception and extend the Till check to reject literal
   `setTimeout` in `till-document-delivery.ts`. Expect each old call to fail its check.
   The guard reads source text and misses aliases and indirect calls.
2. Repeat that guard after the change. Run the existing Dashboard
   `src/widgets/order-detail-dialog.delivery.test.ts` cases for passive reads, live events,
   errors, terminal status, close and detach. Run Till `src/till-app.invoice-printer-choice.test.ts`,
   `src/till-app.document-printer-choice.test.ts` and `src/screens/ticket-delivery.test.ts`.
   Point the two Till suites' five-second timer shims at the interval used by `TickingClock`.
   Keep their assertions for disconnected retries, late receipt-print failure and live recovery.
3. Run the queue's unchanged fiscal and published-menu checks. Review the branch and use the
   normal hook and current-head CI before landing.
