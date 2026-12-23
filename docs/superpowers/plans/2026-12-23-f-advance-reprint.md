# Reprint a bill after part of its advance was refunded

## Reuse search

- `rg -n 'readVersionLines|advanceOwnGroups|readTransactionReceipt\(' apps/server/src -g '!*.test.ts'` — Reprint passes the selected sale to `readTransactionReceipt` (`transaction-receipt-api.ts:422`). It and A4 share `readVersionLines`. Keep `receiptLines` → `advanceOwnGroups` with the sale ID that supplied each deduction. Only corrections written before that sale count (`advance-own-groups.ts:22–25`, smaller `rowid`). Skip the live balance and issue dates.
- `rg -n 'changedDeductions|restatementFor|backsOutIn|oneLineFigures' apps/server/src packages/core/src packages/orders-sales/src -g '!*.test.ts'` — Reuse #6918’s filed reversal and replacement. A bill reduced to zero prints the changes separately. A positive balance can print the whole corrected bill (`correction-restatement.ts:125`).

## Current design and pieces used

Use the till redesign §§7.12–7.13 (26 Nov), the single results list (7 Dec) and the refund drawing (8 Dec 2026). Keep [Find a bill and Print again](../../../DESIGN.md#current-drawings) (`be`, `bf`, [7-receipt](../specs/2026-12-08-one-refund-window-design.md#frame-7-a-receipt-from-find-a-bill-7-receipt)).

Keep `advanceLine` in `receipt-adjustments.ts` and `receiptFigures` for the advance number, date, amount and VAT after discounts. No layout change.

## Smallest outcome

After €5 cash and €4 from the advance go back, reprinting the original still shows €20 deducted. The corrected bill deducts €16. Both stay outside **Discount**. [3a-i Server follow-up](2026-12-08-f-overpaid-advance-correction.md#3a-i-server-follow-up--reprint) on #6918. Watcher, 23 Dec 07:47, “Reprints stay separate.”

No fiscal writes or changes, repricing, refund or delivery changes, till work, payment history (#6828) or shared backlog edits.

## Test first

- [ ] In `restated-invoice.test.ts` add “Reprint keeps the advance outside Discount”. Reuse `advanceBills`, `settledBillSteps` and `reopenInPlace`. Pay €20 ahead and the rest in cash, reopen, take €9 off a dish, refund €5 cash then €4 from the advance. **After both refunds**, use `readTicket` and `printed(ticket, true)` on the original sale (`restId`) and its bill correction (`correctivesAgainst`). Check −€20 (€18.18 base + €1.82 VAT) then −€16 (€14.54 + €1.46), with the same advance number and date.
- [ ] On €25 keep the +€20 reversal and −€16 deduction on the −€5 correction. On €35 expect one −€16 advance, only €9 off the dish and €10 total, also through `readReceiptEmailDocument`. Run `pnpm --filter @waitron/server exec vitest run src/restated-invoice.test.ts`. Check whether the €35 case fails because the €16 appears as a reduction and the summary says the advance was removed.
- [ ] In `restated-invoice.ts` count replacement deductions separately from added dishes and reductions. Keep whole reversal checks, including later reversals of replacements. In `restated-receipt-lines.ts` reuse `linesOf(version)` and match the filed deduction by line ID and order. Omit reversed rows. In `invoice-typing.ts` omit the optional removal explanation when the same correction replaces that advance.
- [ ] Rerun with `src/restated-advance-invoice.test.ts` alongside. Check both suites pass, including complete removal and invalid reversals.

Land-check:
product: 65-115
tests: 55-95
files:
- apps/server/src/restated-invoice.ts
- apps/server/src/restated-receipt-lines.ts
- packages/orders-sales/src/invoice-typing.ts
- apps/server/src/restated-invoice.test.ts
- docs/superpowers/plans/2026-12-23-f-advance-reprint.md
