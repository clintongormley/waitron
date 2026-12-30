# A2621 · Mark a kitchen ticket printed again

## Reuse search

At `5667405515`, searched `rg 'reprintOrderTickets|reprintedAt|reprintJobOn|resendPrintJob|printedOrResent' apps packages`. Server files below are in `apps/server/src/`.

- Table, station and pass use `reprintOrderTickets` in `kitchen-ticket-reprint.ts`. Reuse its formatter. Rebuilding the current order would lose the queue’s saved wording.
- Queue row and preview share `apps/dashboard/src/widgets/print-job-reprint-dialog.ts`. Extend `reprintJobOn` where `print-jobs-routes.ts` (either printer) and `print-job-move.ts` (batch) converge. Dashboard Orders prints sale documents (`orders-reprint.ts`).

## Current design

- [Kitchen paper](../../../DESIGN.md#the-kitchen-ticket-paper), A2515 drawing approved 27 December 2026. [Service §4](../specs/2026-09-20-service-ordering-and-billing-design.md#print-at-fire-time-by-default) approved 26 September, [both times](../../backlog/kitchen.md) 6 November. [Print queue p4, §1](../specs/2026-12-01-printers-page-design.md#the-print-queue-p4) approved 1 December, unchanged.

## Pieces used

- `kitchen-ticket.ts` supplies `formatKitchenTicket`, `emitMarkedHeading`, `hhmm`, `emitHead` and `joinKitchenTickets`. Keep `i18n/kitchen-ticket.ts` wording, saved venue zone, allergy and HOLD/FIRE marks, and the chosen printer’s roll settings.

**Finish line.** Lane E recorded identical network bytes for Sol #422 (`receipts/a2619/walk.md`). Match [the staff guide](../../../apps/server/src/guide/en/kitchen-service.md#reprints) on either printer. Each part shows one fresh `*** REPRINT 15:20 ***` above its original send time at right. Use a reported success as the dividing line. If a printer stops answering, paper may have come out even without success (packages/printing/src/runtime.ts:268–304). Keeping that retry unmarked risks a second dish. Confirm this choice with the watcher.

## One pull request

- [ ] In `print-job-reprint.test.ts`, **“Dates each finished copy”** sends `kitchenTicket(at80)` at 15:05 Madrid time. Fake only Date as in `orders-reprint.issue-clock.test.ts`. Use `resend` on its printer at 15:20, mark the copy done, then resend it to `at58` at 15:31. Fail first on identical bytes. Decode each payload with `printedLines`. Assert one localised mark per copy, its own time, 15:05 and the same dish. Check 360 dots on the second, unchanged source and original `resendOf` link.
- [ ] **“Keeps a first delivery original”** checks exhausted retry and stuck batch move before success. Reselect the failed source after a successful resend and expect a mark. Extend the narrower-printer case for the retry and keep its width and text checks. A moved copy gets the time of the move. Extend “keeps old job bytes” in `kitchen-print.allergy.test.ts` through queue reprint of the finished till copy. Fired and held parts both get the new time, retaining their send times, allergy text and one cut.
- [ ] In `print-job-reprint.ts`, for a saved kitchen ticket, check `printedOrResent(printJobs)` in a WHERE on `resendOf ?? id` (see `print-job-trouble.ts` and `kitchen-ticket-claim.ts`). Pass the same optional `now` on success to either printer through `print-job-document.ts`. In `kitchen-ticket-document.ts` use it instead of each part’s saved reprint time inside the guarded render. Otherwise keep the saved times. Never change the send time or stored document. In `kitchen-ticket-document.test.ts` check a missing parts array still returns undefined with a copy time.
- [ ] Run `TZ=UTC pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/print-job-reprint.test.ts src/kitchen-print.allergy.test.ts` before and after. Then check `src/kitchen-ticket-document.test.ts` and `src/kitchen-request.hold-paper.test.ts`.
- [ ] **One paper picture.** Open the 58 mm copy’s actual bytes via `print-job-preview.ts` and `apps/dashboard/src/widgets/print-paper.ts` in headless Chromium. Check both times and wrapping. Capture in a `mktemp -d` folder and keep the picture outside Git for lane P’s pass before pushing.

**Omissions.** Leave slips, receipts, automatic retries, screens, wording and schema alone. A separate till reprint does not count as a successful queue delivery of a failed original (`kitchen-ticket-enqueue.ts:18`). Keep expiry refusals and the raw-byte fallback for unreadable or absent documents. `kitchen-ticket-enqueue.ts:19` saves the document with each ticket. `housekeeping.ts:107` expires both together.

**Expected additions** · 40 product lines, 95 test lines, this plan only for docs.

Land-check:
product: 20-60
tests: 65-130
files:
- apps/server/src/print-job-reprint.ts
- apps/server/src/kitchen-ticket-document.ts
- apps/server/src/print-job-document.ts
- apps/server/src/kitchen-ticket-document.test.ts
- apps/server/src/print-job-reprint.test.ts
- apps/server/src/kitchen-print.allergy.test.ts
- docs/superpowers/plans/2026-12-30-a2621-kitchen-reprint.md
