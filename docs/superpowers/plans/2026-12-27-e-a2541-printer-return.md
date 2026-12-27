# A2541 · Waiting kitchen tickets print when the printer returns

## Reuse search

- `rg 'MAX_DELIVERY_ATTEMPTS|nextAttemptAt|claimInvoicePrintJobs' packages/printing/src apps/server/src` → reuse the queue shared by agent pulls, long polls and demo.
- `rg 'reprintOrderTickets|printedOrResent|endMovedPrintJob|moveStuckPrintJobs' apps/server/src` → till Reprint adds a job. Keep single and bulk **Print on another printer** moves ending the source and queuing its replacement in one transaction.
- `git show 6b1d6a0c45:apps/server/src/kitchen-ticket-claim.ts` → follow A2513 (`fix/i-a2513-kitchen-tickets`). Use its landed skip state. This snapshot uses `KITCHEN_SKIPPED`.

## Lane E queue A2541 · Owner, 27 December 16:44, “Yes, by themselves (Recommended)”

- [ ] After each failed original kitchen ticket send (saved document builder `kitchen_ticket`, `kitchen-ticket-enqueue.ts:18`, no `resend_of` or `parts[0].reprintedAt`), requeue the same row with `next_attempt_at` 60 seconds ahead, indefinitely. Preserve failure details, count, bytes and ticket time. Honour that deadline and clock rollback on both pulls. One ticket per printer at a time, oldest first (`created_at`, then `rowid`). Other printers proceed. Other documents keep their rules. Never retry drawers.
- [ ] Keep **Kitchen ticket not printed** and **Reprint** after two minutes. Match later Reprints by printer, station and every live line, including splits. Inside each claim or move transaction, hold covered originals while the replacement waits, letting it pass before the 1,024 limit. Release on exhaustion. Only confirmed delivery (`printedOrResent`, including resends) retires them in `skipFinished`. Keep unrelated rounds and other printers’ copies. A lost report after printing can still cause duplicates.
- [ ] Resume saved deadlines after restart. Respect active 60-second claims. No midnight expiry. At each handout, including after day close, reuse A2513’s `kitchenWork()`. Skip originals once all work is served, cancelled, collected or abandoned. Keep whole partly live tickets and A2513’s correction and manual-copy rules. No UI, setting, schema or new timer.

**Fail first, then pass** singly with `--maxWorkers=2`. Add “minute six” (`runtime.retry`, 59,999/60,000 ms, drawer once), “eight after ten minutes” (`kitchen-print.claim`, restart, two agents, ordered IDs and bytes, day close), “held pull wakes after five failures” (`print-api`), “only a delivered Reprint clears the warning” (`print-problems`, partial, failed and successful, pull again), “single and bulk moves leave no second pull” (`print-job-reprint`).

Land-check:
product: 75-175
tests: 120-260
files:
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
