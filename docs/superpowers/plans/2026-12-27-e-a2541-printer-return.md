# A2541 · Waiting kitchen tickets print when the printer returns

## Reuse search

- `rg 'MAX_DELIVERY_ATTEMPTS|nextAttemptAt|claimInvoicePrintJobs' packages/printing/src apps/server/src` → reuse the queue shared by agent pulls, long polls and demo.
- `rg 'reprintOrderTickets|endMovedPrintJob|moveStuckPrintJobs' apps/server/src` → reuse the transactions that queue Reprint and single or bulk moves.
- A2513 (`0f366ec9af`) → reuse `skipFinished` and the `skipped` status in `apps/server/src/kitchen-ticket-claim.ts`.

## Lane E queue A2541 · Owner, 27 December 16:44, “Yes, by themselves (Recommended)”

**The watcher cleared these limits on 27 December at 17:22.** No new setting, timer, screen or schema.

- [ ] **Retry connection failures.** Apply the same rule to kitchen tickets (`kitchen_ticket`), corrections (`correction_slip`), notices (`kitchen_notice`) and their copies. Only a failure to connect (`could_not_connect` or `connection_refused`), including an absent USB or Bluetooth printer, has no attempt limit. Wait 5, 15 and 30 seconds, then 60 seconds after each further failure. Keep the job `queued` with its own `next_attempt_at`, bytes, ticket time, count and error. Keep the five-attempt limit when paper may have printed (`stopped_answering` or `delivery_failed`). A lost report can still duplicate paper. Never retry the cash drawer.
- [ ] **Print oldest first.** Hand out one kitchen job per printer at a time, ordered by creation time then rowid. Only later kitchen paper on that printer waits behind it. Preserve receipt recovery. Honour saved deadlines and clock rollback on immediate and waiting pulls. Resume deadlines and expired claims after restart. Keep “Kitchen ticket not printed” and **Reprint** available after two minutes while the ticket waits.
- [ ] **Replace once.** **Print on another printer** replaces the selected waiting job. **Reprint** ends waiting paper per station printer when copies together cover every dish still to be made for that printer, or its station no longer uses it and another printer covers the work. Check lines and stations across splits. Keep a partly covered original in full, even if a dish appears twice. Each copy waits under the same retry rules. The original stays ended even if the copy fails. No outcome tracking or exclusion list. Respect active claims. Allow single and bulk moves even for a visible printer after five failures.
- [ ] **Skip finished work and stop at close.** Before handing out paper, reuse A2513’s correction rules and skip originals with no `kitchenWork()` left (served, cancelled, collected or abandoned). At day close end old paper, including copies, when all linked bills have closed. Keep paper for open bills. Use the paper date alone when there is no bill. Accept a live report without another retry.

**Fail first, then pass** singly with `--maxWorkers=2`. In `rfcomm` and `transport` distinguish an absent printer from an uncertain send. In `runtime.retry` check the three short waits, 59,999/60,000 ms beyond five attempts, the five-try limit for uncertain sends, drawer once and shared receipts. In `kitchen-print.claim` use two agents to recover eight tickets after ten minutes and a restart, checking IDs, bytes, cancellations and allergy order. Check a sleeping pull in `print-api`. In `print-problems` and `print-job-reprint` check that only fully covered originals stop immediately and stay stopped if a copy fails. Check copy retries and single and bulk moves including visible USB. In `close-of-day-job` check that a closed bill’s old paper stops and an open bill’s paper survives. Update both guides in five languages and run `guide-content`.

## Review decisions (watcher, 27 December)

- 21:59. A ticket follows its bill at close. An open bill keeps its paper. A live print can finish. After an offline restart yesterday’s paper can print before the clock is confirmed.
- 22:05. Check coverage per station printer, and check again after a live claim. Skip a waiting replacement after service, preserving deliberate resends of printed tickets. The upgrade rollback check stays unchanged.
- 22:37. Remember a lost or uncertain send on the saved ticket so a later refusal cannot hide a needed cancellation.
- 23:14. Use lane P’s replacement wording, including the exact Galician check, for printed and emailed copies. Show a day-close reason instead of a retry count and offer no move. Check USB and Bluetooth connection failures like network failures. Retry a requested resend even when a different printer printed the earlier copy.
- 23:10. A requested Reprint gets its first attempt even after service. After a connection failure, skip a replacement for work already served. Keep the warning until a copy prints and keep cancellation slips when an earlier send is uncertain.

## Dashboard follow-up (watcher, 27 December 22:05)

- **Current design.** No separate print queue frame found in DESIGN.md. Keep the queue on main, including its phone rows and the saved printer name (Formats, Device, box and printer names, 8 December). Keep the queued status and show the existing attempt sentence once. A replacement can use the same printer.
- **Pieces used.** Searching for `jobHasFailedSend` and `print_job.moved` found the existing badge and details in `apps/dashboard/src/screens/printer-queue-view.ts`, the status helper in `widgets/printer-job-status.ts` and the reason in `i18n/codes.ts`. Reuse those and the existing printer screen tests for both widths.

Lane P passed the Dashboard at 464f99cfac on 27 December. Since then, the documentation changed and the server now calculates the kitchen warning cutoff before building the SQL query. The Dashboard is unchanged.

Land-check:
product: 100-360
tests: 150-680
files:
- apps/dashboard/src/widgets/printer-job-status.ts
- packages/printing/src/errors.ts
- apps/dashboard/src/screens/printer-queue-view.ts
- apps/dashboard/src/screens/printers-screen.test.ts
- scripts/staff-catalogues.test.ts
- apps/server/src/guide/*/printers.md
- apps/dashboard/src/i18n/codes.ts
- apps/print-agent/src/linux-devices*.ts
- apps/server/src/kitchen-ticket-state.ts
- apps/server/src/kitchen-language.boundaries.test.ts
- apps/server/src/kitchen-print.allergy.test.ts
- apps/server/src/order-kitchen-note.corrections.test.ts
- packages/printing/src/index.ts
- packages/print-agent/src/index.ts
- docs/backlog.md
- docs/backlog/printers.md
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
