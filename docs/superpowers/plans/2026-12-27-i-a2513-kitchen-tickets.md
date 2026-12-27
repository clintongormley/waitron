# A2513 · Skip finished kitchen tickets at handout

## Reuse search

- `rg 'claimInvoicePrintJobs|claimPrintJobs'` → agent, long poll and demo share `invoice-print.ts:201`. Extend that transaction, preserving invoice expiry and tokens.
- `rg 'kitchenPrintJobLines|kitchenWork|kitchenJobsNotWaiting'` → reuse `kitchen-ticket-enqueue.ts` links, split copies and `kitchen-ticket-state.ts:35` on each current bill. The alert check cannot identify cancellation sources.

## PLAN FOR APPROVAL · Lane I · 27 December 2026

Owner 11:24 “Yes, skip those (Recommended)” (queue A2513). Watcher 12:45 requested revision after `receipts/a2513/{one,two}.md`. **Open the PR with “Changes the starting database. Venues reset and earlier backups cannot be restored.”** Wait for the watcher’s rebuild slot. Count generated schema separately.

- [ ] **Reproduce first.** In `kitchen-print.claim.test.ts`, split, rejoin, serve and pull. Expect the staff reprint and resend. Keep a folded cancellation for a missing match, wrong station or one of two tickets handed out. In `pass-release.test.ts`, Fire, Undo Fire and cancel before pull. Expect neither printer to print. Retain retry order in `runtime.history.test.ts:211`.
- [ ] **Pick once.** In `runtime.ts` pass the first 1,024 ordered IDs to a server callback using the existing printer visibility, invoice, drawer, label and retry rules. Include due retries and expired claims. Keep later documents behind a delayed retry on that printer. In `kitchen-ticket-claim.ts` replace the rollback loop with **one bounded update** returning skipped IDs. Use `claimRows` by ID for the first survivor only. An empty batch yields to the next poll. No timer or setting.
- [ ] **Decide together.** Exempt resends and reprints by saved `parts[0].reprintedAt` because rejoining can replace the reprint link (`kitchen-ticket-links.ts:78–103`). Compute finished originals first within that statement. Any ready, held, split or partly served dish with `kitchenWork()` keeps the whole ticket unchanged. Before deletion save IDs matching every folded VOID, RECALLED or HOLD CANCELLED line by station and printer. For FIRE CANCELLED use `enqueueFireCorrections`’ exact Fire ID. Skip only complete, nonempty slips when every source is skipped now or earlier and every source has null `claimed_at`.
- [ ] **Finish as `skipped`.** Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Drop the temporary `KITCHEN_SKIPPED` error and exceptions. Preserve claims and failures, clear retry time, add no delivery or attempt. Exclude skips from pull searches, dashboard lists, alerts, split warnings and resends. Keep receipt states unchanged. [Clear bytes after one week](../../backlog/printers.md#decisions-and-deliberate-limits).
- [ ] **Backlog stays responsive.** Record each pull (target <250 ms) for 600 served tickets, then ten live jobs with 4,000 retained skips and without. With 4,000 skips and 600 live jobs, time first and later pulls too. Check IDs, empty follow-up and a slip across the batch boundary. In `invoice-print-api.test.ts` check the queue omits skips. In `housekeeping.test.ts` check seven-day clearing keeps the row. Run changed suites, `runtime`, `print-api` and [schema checks](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration) singly with `--maxWorkers=2`. Typecheck affected packages.

**Landing limits.** Active claims stand. Handed-out tickets can still print, so keep cancellations after lost reports, refusals or exhausted retries. A switched-off network printer can print a cancellation alone. MOVED and EXTRA CANCELLED can also arrive alone. Collected or abandoned orders count as finished. Undo Served restores no skipped ticket or warning. Connection faults can persist until success.

**Watcher, 27 December 13:11.** Include dish changes with the same handout evidence and no live dish. Keep uncertain and order-wide notices. Name remaining lone notices in all five kitchen guides.

**Watcher, 27 December 19:13.** For a shared printer, each dish needs a match at its current station. Count all tickets for those dishes on that printer when checking handout, including earlier stations and resends. Undo Served still needs Reprint after a skip. A late success report after a skip stays refused.

**A2515, same PR.** Owner, 27 December 16:11, “Yes, as drawn (Recommended)”. Use lane P’s A2515 drawing and builder notes. Reuse the kitchen ticket writer, its clock and wrapping. Put table, order, party and station beside the time. Keep station names over sections on shared printers. Combine the two places or names when they fit. Keep dish, extra, note and allergy lines and the final feed. Check the paper at both widths and keep the kitchen byte checks. Watcher 16:50 combined the limits of 280 product and 360 test additions for A2513 with 110 and 500 for A2515.

Land-check:
product: 100-390
tests: 180-860
files:
- apps/server/src/collect-at-counter.test.ts
- apps/server/src/finish-party-service.test.ts
- apps/server/src/guide/*/kitchen-service.md
- apps/server/src/housekeeping.test.ts
- apps/server/src/housekeeping.ts
- apps/server/src/invoice-print-api.test.ts
- apps/server/src/invoice-print.ts
- apps/server/src/kitchen-language.look.test.ts
- apps/server/src/kitchen-print.claim.test.ts
- apps/server/src/kitchen-print.concurrency.test.ts
- apps/server/src/kitchen-print.language.test.ts
- apps/server/src/kitchen-print.shared-printers.test.ts
- apps/server/src/kitchen-print.test.ts
- apps/server/src/kitchen-request.alerts.test.ts
- apps/server/src/kitchen-request.hold-paper.test.ts
- apps/server/src/kitchen-request.send.test.ts
- apps/server/src/kitchen-ticket-bill.test.ts
- apps/server/src/kitchen-ticket-claim.ts
- apps/server/src/kitchen-ticket-corrections.ts
- apps/server/src/kitchen-ticket-document.test.ts
- apps/server/src/kitchen-ticket-document.ts
- apps/server/src/kitchen-ticket-links.ts
- apps/server/src/kitchen-ticket.kitchen-note.test.ts
- apps/server/src/kitchen-ticket.language.test.ts
- apps/server/src/kitchen-ticket.paper.test.ts
- apps/server/src/kitchen-ticket.test.ts
- apps/server/src/kitchen-ticket.ts
- apps/server/src/move-merge.test.ts
- apps/server/src/order-group-hold-paper.test.ts
- apps/server/src/order-group-release.test.ts
- apps/server/src/order-kitchen-note.corrections.test.ts
- apps/server/src/party-arriving-dishes.test.ts
- apps/server/src/party-bill-actions.test.ts
- apps/server/src/party-move-bill.test.ts
- apps/server/src/party-name-paper.test.ts
- apps/server/src/pass-release.test.ts
- apps/server/src/print-job-move.ts
- apps/server/src/print-job-trouble.ts
- apps/server/src/print-jobs-routes.ts
- apps/server/src/print-problems.test.ts
- apps/server/src/receipt-print.ts
- apps/server/src/split-bill.test.ts
- apps/server/src/station-move.test.ts
- apps/server/src/testing/decode-ticket.ts
- apps/server/src/testing/order-groups.test-support.ts
- apps/server/src/till-api.move-dishes.test.ts
- apps/server/src/today-names.test.ts
- apps/server/src/waiting-course-copy.test.ts
- docs/backlog.md
- docs/backlog/kitchen.md
- docs/superpowers/plans/2026-12-27-i-a2513-kitchen-tickets.md
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- packages/db/src/schema/print-jobs.ts
- packages/printing/src/index.ts
- packages/printing/src/outbox.ts
- packages/printing/src/runtime.ts
- scripts/migration-baseline-epoch.json
