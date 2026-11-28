# Clear fully voided dishes from Make now (A1638 PR 2)

The Counter should remove **Make now 1× Hake** when another till fully voids Hake. A moved dish
should stay on the Counter's list. The request is report (3) in Lane D's queue, from #4535.

Two real-route probes with a ready made-here Water ticket returned the same absent dish from the
original bill's `GET /lines`. The server recorded `dish.cancelled` after the full void and
`dish.moved` after the move of that line id. See Lane D's `pr2-current-send-events.log` and
`pr2-order-events-probe.log`. Claude's plan review proposed looking for the ready ticket. The
watcher chose positive cancellation evidence at 17:57 on 28 November in Lane D's questions.md.
The void's event carries a source bill for the zone check. An absent ticket supplies no bill.
The watcher cleared this plan with the changes below at 18:22. Build after PR 1 lands.

- [ ] Add the failing cases “returns only visible full voids for Make now” and “requires a named
  till session for Make now evidence” in `apps/server/src/line-cancel-api.test.ts`. A mixed batch
  must return exactly the full void ids. Include a move, a partial void, a legacy line with no
  cancellation evidence, and a full void outside the profile's zones as controls. Use the real
  send, void and move routes. Add `GET /api/make-now/cancellations` in `line-cancel-api.ts` with
  `requireSession` using `take-orders` and `passive: true`, then `admittedSession` in the read
  transaction. Bound each batch to 50 `lineIds`, validate them as UUIDs and deduplicate them.
  Use `readLineCancellations` for a retained line whose full quantity was voided. Read
  `dish.cancelled` only for ids whose line is gone. Join the source bill or retained line's bill
  and apply the order zone condition in that transaction. Answer `{ cancelledLineIds: string[] }`.
  Update the profile action, zone, person session and device proof route inventories as applicable.
- [ ] In `apps/server/src/made-here.test.ts`, show that the answer omits a fully cancelled made-here
  line and still includes a live one. Filter full cancellations in `readMadeHereItems` in
  `made-here.ts`, so a payment replay cannot send a card for a line already fully voided.
- [ ] Add the failing browser case “clears only the fully voided Make now card” in
  `apps/till/src/till-app-boot-and-counter.test.ts`. Check that the removal survives reload, a
  card the server leaves out stays, and a refusal or an answer after a device switch leaves the
  current cards alone. Add the client read in `apps/till/src/api/kitchen-api.ts`, chunking pending
  ids to the server's limit. In `till-app.ts` and `state/make-now-controller.ts`, have
  `queuedLiveRefresh` for `ticket_items` and
  `line_service_cancellations` call the same check as sign-in restore. Skip the read with no
  pending cards. Apply answers only to the same session, device and cards. Persist removals
  through the **Done** path.
- [ ] Run the named server and browser files and the route inventories. Measure the existing
  event read. If it needs an index, take the starting migration rebuild to the watcher as a
  deviation and wait for Venue 3. Update the `counter-cancel-item` guide in both languages if
  staff guidance changes.

Estimate about 140 product and 140 test lines. **Done** stays local. Record in the PR that a
partly voided weighed dish keeps its quantity, and outside-zone voids and old cards with no
record stay until **Done**.
