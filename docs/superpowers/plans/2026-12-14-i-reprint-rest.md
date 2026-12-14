# Reprint the remaining printouts for the chosen printer

## Reuse search

- `rg -l 'reprintJobOn|reprintDocument|reprintPrinterIds' apps packages` found [A1999](2026-12-11-a1999-reprint-for-printer.md) (#5747). Extend its saved-document check in `print-jobs-routes.ts` and both renderer calls in `print-job-reprint.ts`. Use `print-job-move.ts` and `packages/printing/src/outbox.ts` unchanged to move and copy jobs.
- `rg -n 'format(PaymentSlip|CategorySalesPage|TenderRefundAcknowledgment|MovedSlip|PartyNameChangeSlip|KitchenNoteChangeSlip|OrderNumberSlip)\(|enqueueCollectionTicket\(' apps/server/src -g '!*.test.ts'` found the seven formatters and their writers below. Reuse those formatters. Save their inputs at print time because names, notes and totals change. Centre a refund with only saved bytes where it fits.
- `rg -n 'A1999|#5747|Print on another printer' docs DESIGN.md` found the precedent plan and approved queue design. Use the existing controls unchanged.

## Current design

[DESIGN.md](../../../DESIGN.md#dashboard) lists `mockups/2026-12-01-printers/p4.png` and the [Print queue spec, points 14–16](../specs/2026-12-01-printers-page-design.md#the-print-queue-p4), approved 1 Dec 2026. Use the 7 Dec phone rows with the queue’s Move button (watcher, 13 Dec, `DESIGN.md:817`, #5928). Keep the existing layouts.

## Pieces used

Keep `apps/dashboard/src/screens/printer-queue-view.ts`, `print-queue-preview.ts` beside it, and `apps/dashboard/src/widgets/print-job-reprint-dialog.ts` with its `wt-dialog` and `wt-combobox`. On paper use the chosen printer’s width and resolution from `receiptRollColumns` in `packages/db/src/schema/printers.ts`.

## One pull request in three commits, about three hours

Staff can reprint or move newly queued jobs to another receipt or kitchen roll printer, even a narrower one. A4 and invoice delivery status are out of scope. Server files below are relative to `apps/server/src/`.

Save the formatter inputs including language, without the printer, alongside the bytes in `print_jobs.reprint_document` (`version: 1` and a builder name). Use the same formatter for the first print and queue reprints. Keep the queue list’s version-and-builder lookup, existing permissions and printer checks, and the transaction that ends a stuck job when its replacement is queued. Keep resend copying, `housekeeping.ts` expiry and fallback for missing or unreadable documents. Change the builder version for incompatible inputs. No migration.

Start each part with a failing test. Each print path’s tests below check only the saved inputs and unchanged first print. Use two shared checks across all new types.

- `print-job-document.test.ts` checks that `print-job-document.ts` falls back for unsupported versions and unreadable documents.
- `print-job-reprint.test.ts` checks that the queue offers 58 mm for an 80 mm job and compares the replacement with the saved details laid out at 58 mm. Check changed settings on the same printer once per call in `print-job-reprint.ts` (lines 138 and 172). Keep the existing batch move and rollback tests (lines 614, 678 and 849).

1. **Payment slips (100 product / 110 test lines).** Save the slip inputs in `payment-slip-print.ts`. In `print-job-document.ts` recognise and render each supported document, using `kitchen-ticket-document.ts` unchanged for A1999 jobs. Check slips in `payment-slip-print.test.ts`. Correct the centring-only claim in `docs/developers/conventions-ui.md` under Kitchen paper.
2. **Category sales and tender refunds (90 product / 150 test lines).** In `report-api.ts` save the report (including mode), range, extras setting and language. Check them in `report-api.categories.test.ts`. In `tender-refund-api.ts` save the acknowledgment and chosen language for `tender-refund-receipt.ts`. Check sale and bill acknowledgments in `tender-refund-receipt-api.test.ts`.
3. **Kitchen notices and collection tickets (110 product / 150 test lines).** Save the routed slip inputs and time zone in `kitchen-ticket-moves.ts` and `kitchen-ticket-corrections.ts`. Check moves, names and notes in `party-move-bill.test.ts`, `move-merge.test.ts`, `party-name-paper.test.ts` and `order-kitchen-note.corrections.test.ts`. Save number and language at `enqueueCollectionTicket` in `receipt-print.ts`. Check counter and prepaid orders in `receipt-print.test.ts`. Run `station-move.test.ts` for existing corrections.

Show Lane P the picker and a decoded 58 mm reprint of each type (`testing/decode-ticket.ts`). Check width, original contents and absence of drawer commands. Update `guide/{en,es}/printers.md` under `#print-queue`. Delete the four completed bullets in `docs/backlog/printers.md`, retitle the remaining entry and update its link in `docs/backlog.md` for A4 and invoice status. Leave earlier jobs unchanged. Mention drawer-close tickets only in the PR thread.
