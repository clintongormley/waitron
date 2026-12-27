# A2541 · Waiting kitchen tickets print when the printer returns

## Reuse search

- `rg 'MAX_DELIVERY_ATTEMPTS|nextAttemptAt|claimInvoicePrintJobs' packages/printing/src apps/server/src` → reuse the queue shared by agent pulls, long polls and demo.
- `rg 'reprintOrderTickets|endMovedPrintJob|moveStuckPrintJobs' apps/server/src` → reuse the transactions that queue Reprint and single or bulk moves.
- A2513 (`0f366ec9af`) → reuse `skipFinished` and the `skipped` status in `apps/server/src/kitchen-ticket-claim.ts`.

## Lane E queue A2541 · Owner, 27 December 16:44, “Yes, by themselves (Recommended)”

**The watcher cleared these limits on 27 December at 17:22.** No new setting, timer, screen or schema.

- [ ] **Retry connection failures.** Apply the same rule to kitchen tickets (`kitchen_ticket`), corrections (`correction_slip`), notices (`kitchen_notice`) and their copies. Only a failure to connect (`could_not_connect` or `connection_refused`), including an absent USB or Bluetooth printer, has no attempt limit. Wait 5, 15 and 30 seconds, then 60 seconds after each further failure. Keep the job `queued` with its own `next_attempt_at`, bytes, ticket time, count and error. Keep the five-attempt limit when paper may have printed (`stopped_answering` or `delivery_failed`). A lost report can still duplicate paper. Never retry the cash drawer.
- [ ] **Print oldest first.** Hand out one kitchen job per printer at a time, ordered by creation time then rowid. Only later kitchen paper on that printer waits behind it. Preserve receipt recovery. Honour saved deadlines and clock rollback on immediate and waiting pulls. Resume deadlines and expired claims after restart. Keep “Kitchen ticket not printed” and **Reprint** available after two minutes while the ticket waits.
- [ ] **Replace once.** When **Reprint** or **Print on another printer** queues copies that together cover every dish still to be made on a waiting original, end that original in the same transaction. Check lines and stations across splits. Keep a partly covered original in full, even if a dish appears twice. Each copy waits under the same retry rules. The original stays ended even if the copy fails. No outcome tracking or exclusion list. Respect active claims. Allow single and bulk moves even for a visible printer after five failures.
- [ ] **Skip finished work and stop at close.** Before handing out paper, reuse A2513’s correction rules and skip originals with no `kitchenWork()` left (served, cancelled, collected or abandoned). At day close give up all remaining kitchen paper for that day, including copies, even if a dish is still outstanding. Those retries must neither delay the overnight update nor print the next morning.

**Fail first, then pass** singly with `--maxWorkers=2`. In `rfcomm` and `transport` distinguish an absent printer from an uncertain send. In `runtime.retry` check the three short waits, 59,999/60,000 ms beyond five attempts, the five-try limit for uncertain sends, drawer once and shared receipts. In `kitchen-print.claim` use two agents to recover eight tickets after ten minutes and a restart, checking IDs, bytes, cancellations and allergy order. Check a sleeping pull in `print-api`. In `print-problems` and `print-job-reprint` check that only fully covered originals stop immediately and stay stopped if a copy fails. Check copy retries and single and bulk moves including visible USB. In `close-of-day-job` check that no waiting kitchen paper from the closed day prints next morning. Update both guides in five languages and run `guide-content`.

Land-check:
product: 100-220
tests: 150-320
files:
- apps/print-agent/src/rfcomm.ts
- apps/print-agent/src/rfcomm-send.py
- apps/print-agent/src/rfcomm.test.ts
- packages/print-agent/src/transport.ts
- packages/print-agent/src/transport.test.ts
- apps/server/src/guide/*/till-notices.md
- apps/server/src/guide/*/table-service.md
- apps/server/src/close-of-day.ts
- apps/server/src/close-of-day-job.test.ts
- apps/server/src/print-job-move.ts
- packages/printing/src/outbox.ts
- packages/printing/src/runtime.ts
- packages/printing/src/runtime.retry.test.ts
- apps/server/src/invoice-print.ts
- apps/server/src/kitchen-ticket-claim.ts
- apps/server/src/kitchen-ticket-problems.ts
- apps/server/src/kitchen-ticket-reprint.ts
- apps/server/src/print-api.ts
- apps/server/src/print-job-reprint.ts
- apps/server/src/print-jobs-routes.ts
- apps/server/src/kitchen-print.claim.test.ts
- apps/server/src/print-api.test.ts
- apps/server/src/print-problems.test.ts
- apps/server/src/print-job-reprint.test.ts
- docs/superpowers/plans/2026-12-27-e-a2541-printer-return.md
