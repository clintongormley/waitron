# A2541 · Waiting kitchen tickets print when the printer returns

## Reuse search

- `rg 'MAX_DELIVERY_ATTEMPTS|nextAttemptAt|claimInvoicePrintJobs' packages/printing/src apps/server/src` → reuse the queue shared by agent pulls, long polls and demo.
- `rg 'reprintOrderTickets|printedOrResent|endMovedPrintJob|moveStuckPrintJobs' apps/server/src` → till Reprint adds a job. Keep single and bulk **Print on another printer** moves ending the source and queuing its replacement in one transaction.
- `git show 6b1d6a0c45:apps/server/src/kitchen-ticket-claim.ts` → follow A2513 (`fix/i-a2513-kitchen-tickets`). Use its landed skip state. This snapshot uses `KITCHEN_SKIPPED`.

## Lane E queue A2541 · Owner, 27 December 16:44, “Yes, by themselves (Recommended)”

**Proposed scope for watcher clearance.** After A2513 lands, check its final claim and skip rules before building. The owner chose automatic recovery in the 27 December printer decision. The following limits are proposals.

- [ ] **Wait in order.** For an original kitchen ticket (saved builder `kitchen_ticket`, no reprint time), its corrections (`correction_slip`) and order notices (`kitchen_notice`), keep the same bytes, ticket time, count and error. The printout kind alone misses originals (`kitchen-ticket-enqueue.ts:18`). After `could_not_connect` or `connection_refused`, set the row to `queued` with `next_attempt_at` 60 seconds ahead, however many attempts. Keep five tries for uncertain sends (`stopped_answering` or `delivery_failed`) and explicit copies. A lost report can still duplicate paper. Never retry drawers.
- [ ] **Pull.** Honour the saved deadline and clock rollback on immediate and waiting pulls. One kitchen job out per printer, oldest first by creation time then rowid. Only later kitchen paper waits behind the extended retries. Preserve receipt recovery and other printers. Restart resumes deadlines and expired claims. Keep the two-minute warning and Reprint. An overnight retry changes print_jobs and may prevent upgrade rollback (`copy.mjs:130–135`).
- [ ] **Replace once.** Allow single and bulk moves even for a visible printer after five failures. End the waiting source and queue the replacement together. For till Reprint, match every live line and station on the same printer, including splits. Exclude covered originals from moves, selection and blocking before A2513’s claim batch limit while the copy waits. Release on exhaustion. Retire on confirmed delivery through `printedOrResent` and `skipFinished`. Respect live claims.
- [ ] **Day close.** Reuse A2513’s handout check and correction rules. Skip originals with no `kitchenWork()` left (served, cancelled, collected or abandoned). One live portion keeps the whole ticket, even next morning. No new setting, timer, screen or schema.

**Fail first, then pass** singly with `--maxWorkers=2`. In `runtime.retry` check 59,999/60,000 ms beyond five attempts, uncertain sends, drawer once and shared receipts. In `kitchen-print.claim` recover eight tickets after ten minutes, restart and two agents, checking IDs, bytes, cancellation and allergy order and day close. Check a sleeping pull in `print-api`, partial, failed and successful Reprint then another pull in `print-problems`, and single and bulk moves including visible USB in `print-job-reprint`. Update both guides in five languages and run `guide-content`.

Land-check:
product: 100-220
tests: 150-320
files:
- apps/server/src/guide/*/till-notices.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/print-job-move.ts
- packages/printing/src/outbox.ts
- packages/printing/src/runtime.ts
- packages/printing/src/runtime.retry.test.ts
- apps/server/src/invoice-print.ts
- apps/server/src/kitchen-ticket-claim.ts
- apps/server/src/kitchen-ticket-problems.ts
- apps/server/src/print-api.ts
- apps/server/src/print-job-reprint.ts
- apps/server/src/print-jobs-routes.ts
- apps/server/src/kitchen-print.claim.test.ts
- apps/server/src/print-api.test.ts
- apps/server/src/print-problems.test.ts
- apps/server/src/print-job-reprint.test.ts
- docs/superpowers/plans/2026-12-27-e-a2541-printer-return.md
