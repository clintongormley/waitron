# A2285 — Show receipts and emails that reached nobody

## Reuse search

- `git diff origin/main...feat/n-a2011-list-undelivered` first. N (`dd9f47ec30`) handles separate receipts at issue. Leave deferred bills and full invoice issuance to N too.
- On main `ca5d0b3011`, `rg 'readUndeliveredInvoices|invoiceDeliveryAlertSource|printersInTrouble'` led to the per-sale check. Extend it. Printer totals miss inactive printers.
- `rg 'givenUpOriginals|OWED_FOR_MS|MAIL_LIFETIME_MS|invoiceEmailAvailableIn'` found the one-day retry window and email check. Reuse both.

## Current design

- `DESIGN.md` lists no Alerts frame or spec. Keep main’s layout (7 Dec 2026 rule), List rows (bell row, 13 Dec), One of each round 3 decision 1 (time, 2 Dec) and Items open as links §2 (4 Dec).
- Find a bill keeps `be` and `bf` (till redesign §§7.12–13, 26 Nov) with `7-receipt` actions (One refund window §4, 8 Dec).

## Pieces used

- The bell and phone list use `widgets/alert-row.ts`. The wide list uses `wt-data-table` in `screens/alerts-screen.ts`. Keep `i18n/alert-messages.ts` wording and `widgets/alert-format.ts` times and buttons.
- **Go to Orders** opens `widgets/order-detail-dialog.ts`. For corrections use **Print again** in Find a bill (`screens/till-ticket-view.ts`). Keep **Email** where permitted and available. While a job is queued, keep the current controls, including **Print on another printer** in Print queue for a switched-off printer.

## Finish line

Take payment as usual (owner, 11 and 22 Dec, `~/waitron-campaign-f/queue.md`). Show one `invoice_delivery.failed` per affected sale. It clears automatically on the next Alerts read after delivery. No new screen, action, retry or dependency on #6787.

Move the receipt conditions to `owed-receipts.ts` to share the issue cutoff and keep `alert-sources.ts` under 1,250 lines. Widen `warnWhileOff` for receipts only. Keep existing immediate warnings separate. In `alert-sources.ts` check the current attempt via `readInvoiceDeliveriesFor`. Keep void, reissue and completed-print exclusions. For queued original email check `paidMail.invoiceEmailAvailableIn` from `boot.ts` once per dashboard read, including Cloud. Leave till notices alone.

## Red then green

Run `pnpm --filter @waitron/server exec vitest run src/<file>` before each fix. See the missing row, implement its rule and rerun. Assert one row by sale and number, none on rereading after delivery.

| Server test file | Case and proof |
|---|---|
| `receipt-undelivered.test.ts` | **Retries end after a day** — failed original out of attempts, quiet at issue + 24 hours, listed 1 ms later. Complete an Orders copy. |
| `alert-sources.invoice-delivery.test.ts` | **Printer deleted** — `deletePrinter` ends a queued original. List immediately, print elsewhere. |
| `receipt-undelivered.test.ts` | **Printer off** — quiet before `owedPass`, listed once queued, then print. In the source test change only the receipt expectation, keeping both full invoice checks. |
| `invoice-correction-api.test.ts` | **Till correction gives up** — list immediately after the last attempt with `receiptCorrection`, no link. Complete its reprint. |
| `boot.alerts.test.ts` | **Email lost its sender** — reserve an original, start without email configured, check `/management-api/alerts` before seven days. |
| `alert-sources.invoice-delivery.test.ts` | **Blocked email clears** — no alert while configured. Disable sending, see one row, restore sending, call `startInvoiceEmail` then `settleInvoiceEmail` as sent. |

Update the five guides’ `#dashboard-documents` and remove only closed gaps from A2011. Run `guide-content.test.ts` and the product file size guard. Lane P reads new wording. One PR, three hours. The owner lands it.

Land-check:
product: 55-150
tests: 110-220
files:
- apps/server/src/alert-sources.ts
- apps/server/src/owed-receipts.ts
- apps/server/src/boot.ts
- apps/server/src/receipt-undelivered.test.ts
- apps/server/src/alert-sources.invoice-delivery.test.ts
- apps/server/src/invoice-correction-api.test.ts
- apps/server/src/boot.alerts.test.ts
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/gl/table-service.md
- docs/backlog/fiscal.md
- docs/superpowers/plans/2026-12-22-f-a2285-delivery-alerts.md
