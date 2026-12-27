# A2513 · Skip finished kitchen tickets when the printer returns

## Reuse search

- `rg 'claimInvoicePrintJobs|claimPrintJobs'` · Agent, long poll and demo share
  `apps/server/src/invoice-print.ts:201`. Extend it. The picker in
  `packages/printing/src/runtime.ts:147–182` checks delivery eligibility only.
  Lane I saw 419’s served dishes and 422’s cancelled prawns print (`receipts/a2503/walk.md` §1).
- `rg 'kitchenPrintJobLines|kitchenWork|kitchenJobsNotWaiting'` · Reuse the dish links
  in `kitchen-ticket-enqueue.ts:18–28` and their split copies in `kitchen-ticket-links.ts:162–175`.
  The alert check in `kitchen-ticket-problems.ts:366–380` treats uncovered corrections as waiting.

## Current design

- [Bills](../../../DESIGN.md#current-drawings) · [A2084 §8](../specs/2026-12-16-a2084-order-first-and-till-bar-design.md#8-bills-the-list-all-zones-or-one), owner 16 Dec 2026, phone rows 17 Dec. No frame. Set aside `o4` frame 11.
- Counter `c1`, [A1988 §3](../specs/2026-12-09-counter-on-the-new-order-column-design.md#3-the-counter-opens-on-its-list), owner 9 Dec. [Notice strip](../../../DESIGN.md#page-banner-and-notices), A798 §4.2 picture 2 and §6 item 4, owner 12 Oct.

## Pieces used

- `apps/till/src/` · Share `sectionFor` from `state/counter-zone-summaries.ts:34` with
  `screens/floor-overview.ts`. Keep `screens/till-counter-floor.ts`’s heading keys,
  `screens/floor-list-cards.ts` and `widgets/counter-floor-row.ts`’s amounts and minutes.
- `widgets/notice-strip.ts` already precedes Bills in `widgets/till-shell.ts:439–445`.
  `widgets/floor-bar-styles.ts:157–161` pulls the heading over it.

## Kitchen paper only · Lane I queue A2513 (1), 27 Dec

The owner chose “Yes, skip those (Recommended)” on 27 Dec at 11:24
(Lane I questions.md, watcher at 11:24). The limits below await watcher clearance.

- [ ] In `apps/server/src/kitchen-print.claim.test.ts`, first see **skip served and cancelled
  tickets in one pull** return a stale ID. Reuse `kitchen-print.corrections.test.ts:290–320`,
  `testing/serve-line.ts` and `testing/venue-printing.ts`’s network printer, agent and `claimJobs`.
- [ ] Corrections link only to bill and station. Deleting a line drops its ticket links
  (`packages/db/src/schema/kitchen-print-job-lines.ts:19–30`). In `kitchen-ticket-corrections.ts:818–889`,
  collect every line folded into a `VOID`, `RECALLED` or `HOLD CANCELLED` slip before deletion.
  Batch-match tickets by line, station and printer. Save source job IDs per printer in
  the saved slip in `kitchen-ticket-document.ts` only for complete matches. Keep the printed bytes unchanged.
- [ ] In `invoice-print.ts`, check the selected job inside the claim transaction. No timer or setting.
  In `kitchen-ticket-claim.ts`, skip an original linked ticket if no carried line has
  `kitchenWork()` (`kitchen-ticket-state.ts:35`) on its current bill, including when all
  lines were cancelled. One ready, held or partly served dish keeps the whole ticket.
  Leave explicit reprints, resends, other notices, receipts and drawers alone.
- [ ] Skip one of those slips only for a nonempty set of sources all skipped before handout. Keep uncertain
  matches and cancellations for any copy that may have printed. **A ticket already handed
  out can still print.** Leave active claims alone. Recheck retries and expired claims.
  Keep a cancellation after even a failed handout, including exhausted retries. A printer
  that refused every connection may get a cancellation alone. The latest failure cannot
  rule out an earlier lost report (`packages/printing/src/runtime.ts:197–214`).
- [ ] Use `withRecoverableWrite` to undo only the skipped claim, preserving earlier claim
  stamps. Keep the row (`docs/backlog/printers.md:327`) as `failed` at `MAX_DELIVERY_ATTEMPTS`
  with a distinct skip reason and no retry or delivery stamp. Pull again immediately.
  Exclude skips from `printJobInTrouble`, `recentFailedPrintJobs` and `canResendPrintJob`.
- [ ] Run `pnpm --filter @waitron/server exec vitest run kitchen-print.claim invoice-print-api print-job-trouble print-job-reprint kitchen-print.portions line-recall --maxWorkers=2`.
  Expect the live ID then empty, no false delivery, alert or resend. Check split and partial
  tickets byte for byte. Of two printers, only the one handed the original gets the folded
  cancellation, even if its report is lost. Cover a refused connection and exhausted retries.
  Skip a recall or HOLD cancellation with its unseen ticket. Keep a recall for live work.

**Limits for the watcher.** Staff-requested copies still print. Undoing Served after a skip
does not restore the paper or its warning (`working-order-serving.ts:347–357`). If all jobs
are skipped, the last connection failure can still show until a successful print
(`printer-job-summaries.ts:37–43`).

**Joint PR** · Check Sam appears once under Ready to hand over and the warning ends above
Bills at 390 and 1024 px. Send both fixes’ pictures to lane P for a pass before requesting landing.
Both `*invoice*` and `*correction*` route this PR to the owner (`landing/fiscal-paths.txt:23–25`).

Land-check:
product: 55-120
tests: 90-220
files:
- apps/server/src/invoice-print.ts
- apps/server/src/kitchen-ticket-claim.ts
- apps/server/src/kitchen-ticket-document.ts
- apps/server/src/kitchen-ticket-corrections.ts
- apps/server/src/kitchen-print.claim.test.ts
- apps/server/src/print-job-trouble.ts
- apps/server/src/print-job-move.ts
- packages/printing/src/outbox.ts
- packages/printing/src/index.ts
- apps/till/src/state/counter-zone-summaries.ts
- apps/till/src/screens/floor-overview.ts
- apps/till/src/screens/till-floor-screen.all-zones-map.test.ts
- apps/till/src/widgets/floor-bar-styles.ts
- apps/till/src/widgets/till-shell.test.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/kitchen-service.md
- docs/developers/design-system.md
- docs/developers/shared-pieces.md
- docs/superpowers/plans/2026-12-27-i-a2513-kitchen-tickets.md
