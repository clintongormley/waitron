# Clear fully voided dishes from Make now (A1638 PR 2)

The Counter should remove **Make now 1× Hake** when another till fully voids Hake. A moved dish
should stay on the Counter's list. The watcher cleared planning this follow-up at 16:53 on
28 November in Lane D's questions.md.

Two real-route probes with a ready made-here Water ticket returned the same absent dish from the
original bill's `GET /lines`. The server recorded `dish.cancelled` after the full void and
`dish.moved` after the move of that line id. The earlier grouped fixture had no event.
See Lane D's `pr2-current-send-events.log` and `pr2-order-events-probe.log`. A ready ticket is
deleted with its line. The Counter's existing **Done** clears its own saved instructions and sends
no server command. Use the server's cancellation evidence to end a card already shown.

- [ ] Add the failing cases “returns only visible full voids for Make now” and “requires a named
  till session for Make now evidence” in `apps/server/src/line-cancel-api.test.ts`. A mixed batch
  must return exactly the full void ids and leave out a move, a partial void, an old deletion
  without evidence, and a void outside the profile's zones. Use the real send, void and move
  routes. Add a batched `GET /api/working-orders/make-now-cancellations` in `line-cancel-api.ts`
  with `requireSession`. Validate and deduplicate its `lineIds`. Use `dish.cancelled` for a
  removed line and `readLineCancellations` for a retained line whose full quantity was voided.
  Check the cancellation's existing source bill or the retained line's bill with
  `visibleOrders`. Answer only `{ cancelledLineIds: string[] }`. Update the profile and session
  route inventories as required.
- [ ] Add the failing browser case “clears only the fully voided Make now card” in
  `apps/till/src/till-app-boot-and-counter.test.ts`. Check that the removal survives reload, an
  old saved card is still read, and a refusal or late response after a device switch keeps cards
  it cannot clear. Add the client read in `apps/till/src/api/kitchen-api.ts`. In `till-app.ts`
  and `state/make-now-controller.ts`, check pending ids on the existing device stream's order
  and cancellation changes, on restore after sign-in, and when a signed-in till receives a
  card. Reuse `queuedLiveRefresh` and apply only to the same session, device and pending cards.
  Persist removals through the same controller that handles **Done**.
- [ ] Run the named server and browser files and the route inventories. Check the cost of
  querying existing order events by line id before proposing an index. Update the existing
  `counter-cancel-item` guide section in both languages if staff guidance changes.

Estimate about 140 product and 140 test lines. Leave **Done**, partial quantities, payment and
charging alone. This plan uses the saved card's line id and the existing server records.
