# A2513 · Skip finished kitchen tickets at handout

## Reuse search

- `rg 'claimInvoicePrintJobs|claimPrintJobs'` → agent, long poll and demo share `invoice-print.ts:201`. Extend that transaction, preserving invoice expiry and tokens.
- `rg 'kitchenPrintJobLines|kitchenWork|kitchenJobsNotWaiting'` → reuse `kitchen-ticket-enqueue.ts` links, split copies and `kitchen-ticket-state.ts:35` on each current bill. The alert check cannot identify cancellation sources.

## PLAN FOR APPROVAL · Lane I · 27 December 2026

Owner 11:24 “Yes, skip those (Recommended)” (queue A2513). Watcher 12:45 requested revision after `receipts/a2513/{one,two}.md`. **Open the PR with “Changes the starting database. Venues reset and earlier backups cannot be restored.”** Wait for the watcher’s rebuild slot. Count generated schema separately.

- [ ] **Reproduce first.** In `kitchen-print.claim.test.ts`, **split reprint and resend both print** must return both copies. **Folded slip needs every source** keeps it for a missing match, wrong station or one of two tickets handed out. In `pass-release.test.ts`, **Fire, Undo Fire, cancel before pull** expects neither printer to print. Retain the live retry ordering case.
- [ ] **Pick once.** In `runtime.ts` pass the first 1,024 ordered IDs to a server callback using the existing printer visibility, invoice, drawer, label and retry rules. Include due retries and expired claims. Keep later documents behind a delayed retry on that printer. In `kitchen-ticket-claim.ts` replace the rollback loop with **one bounded update** returning skipped IDs. Use `claimRows` by ID for the first survivor only. An empty batch yields to the next poll. No timer or setting.
- [ ] **Decide together.** Exempt resends and any job with a reprint link. Compute finished originals first within that statement. Any ready, held, split or partly served dish with `kitchenWork()` keeps the whole ticket unchanged. Before deletion save IDs matching every folded VOID, RECALLED or HOLD CANCELLED line by station and printer. For FIRE CANCELLED use `enqueueFireCorrections`’ exact Fire ID. Skip only complete, nonempty slips whose sources all skipped now or earlier without handout.
- [ ] **Finish as `skipped`.** Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Drop the temporary `KITCHEN_SKIPPED` error and exceptions. Preserve claims and failures, clear retry time, add no delivery or attempt. Exclude skips from pull searches, dashboard lists, alerts, split warnings and resends. Keep receipt states unchanged. [Clear bytes after one week](../../backlog/printers.md#decisions-and-deliberate-limits).
- [ ] **Backlog stays responsive.** Record each pull (target <250 ms) for 600 served tickets, then ten live jobs with 4,000 retained skips and without. Check IDs, empty follow-up and a slip across the batch boundary. Run both suites, `runtime`, `print-api`, `invoice-print-api`, `housekeeping` and [schema checks](../../developers/conventions-data.md#a-schema-change-rebuilds-the-sets-one-starting-migration) singly with `--maxWorkers=2`. Typecheck affected packages.

**Landing limits.** Active claims stand. Handed-out tickets can still print, so keep cancellations after lost reports, refusals or exhausted retries. A switched-off network printer can print a cancellation alone. MOVED and EXTRA CANCELLED can also arrive alone. Collected or abandoned orders count as finished. Undo Served restores no skipped ticket or warning. Connection faults can persist until success. Keep only the late-paper check in all five kitchen guides.

Land-check:
product: 100-180
tests: 180-280
files:
- apps/server/src/invoice-print.ts
- apps/server/src/kitchen-ticket-claim.ts
- apps/server/src/kitchen-ticket-corrections.ts
- apps/server/src/kitchen-ticket-document.ts
- apps/server/src/kitchen-ticket-links.ts
- apps/server/src/print-jobs-routes.ts
- apps/server/src/receipt-print.ts
- apps/server/src/housekeeping.ts
- apps/server/src/kitchen-print.claim.test.ts
- apps/server/src/pass-release.test.ts
- apps/server/src/guide/*/kitchen-service.md
- packages/printing/src/runtime.ts
- packages/db/src/schema/print-jobs.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- docs/superpowers/plans/2026-12-27-i-a2513-kitchen-tickets.md
