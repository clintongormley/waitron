# Clear fully voided dishes from Make now (A1638 PR 2)

The Counter should remove **Make now 1× Hake** when another till fully voids Hake. A moved dish
should stay on the Counter's list. The request is report (3) in Lane D's queue, from #4535.

Two real-route probes with a ready made-here Water ticket returned the same absent dish from the
original bill's `GET /lines`. The server recorded `dish.cancelled` after the full void and
`dish.moved` after the move of that line id. See Lane D's `pr2-current-send-events.log` and
`pr2-order-events-probe.log`. Claude's plan review proposed looking for the ready ticket. The
watcher chose positive cancellation evidence at 17:57 on 28 November in Lane D's questions.md.
The void's event carries a source bill for the zone check. An absent ticket supplies no bill.

- [ ] Add the failing cases “returns only visible full voids for Make now” and “requires a named
  till session for Make now evidence” in `apps/server/src/line-cancel-api.test.ts`. A mixed batch
  must return exactly the full void ids. Include a move, a partial void, a legacy line with no
  cancellation evidence, and a full void outside the profile's zones as controls. Use the real
  send, void and move routes. Add `GET /api/make-now/cancellations` in `line-cancel-api.ts` with
  `requireSession` using `take-orders` and `passive: true`, then `admittedSession` in the read
  transaction. Bound each batch to 50 `lineIds`, validate them as UUIDs and deduplicate them.
  Use `dish.cancelled` for a removed line and `readLineCancellations` for a retained line whose
  full quantity was voided. Join the existing source bill or retained line's bill and apply the
  order zone condition in that transaction. Answer `{ cancelledLineIds: string[] }`. Update the
  profile action, zone, person session and device proof route inventories as applicable.
- [ ] Add the failing browser case “clears only the fully voided Make now card” in
  `apps/till/src/till-app-boot-and-counter.test.ts`. Check that the removal survives reload, a
  legacy card stays, a replay cannot bring a confirmed full void back, and a refusal or late
  answer after a device switch keeps cards it cannot clear. Add the client read in
  `apps/till/src/api/kitchen-api.ts`, chunking pending ids to the server's limit. In `till-app.ts`
  and `state/make-now-controller.ts`, have `queuedLiveRefresh` for `ticket_items` and
  `line_service_cancellations` call the same check as sign-in restore and received cards. Apply
  answers only to the same session, device and cards. Persist removals through the **Done** path.
- [ ] Run the named server and browser files and the route inventories. Measure the existing
  event read before proposing an index. Update the `counter-cancel-item` guide in both languages
  if staff guidance changes.

Estimate about 140 product and 140 test lines. **Done** stays local. Each card clears on evidence
of a full void. The work uses the saved card's line id and existing server records.
