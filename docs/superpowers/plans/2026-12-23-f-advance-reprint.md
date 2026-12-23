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

Owner, 17 Dec 09:45, “Advance first (Recommended)” (desk/done/20261216-1855-f-advance-order.md). Claude reviewed the plan on 23 Dec. #6828 covers payment history, which stays unchanged.

- [ ] Use `reopened-bill-money.test.ts` instead of the parent’s `restated-invoice.test.ts` for its advance venue and refund helpers. Pay €20 ahead and the rest in cash, reopen, cancel Soup bowl (€9), refund €5 cash then €4 from the advance. After both refunds, check the original and correction with `readTicket` and the existing print formatter. Match advance number and date. The original shows −€20 (€18.18 base + €1.82 VAT). No Discount.
- [ ] On €25 check both +€20 (€18.18 + €1.82) and −€16 (€14.54 + €1.46) on the −€5 correction. If the reversal shows the €16 split, use the reversed line’s original sale for its cutoff in `receipt-adjustments.ts`.
- [ ] On €35 check the €10 restatement shows one −€16 deduction, no removal explanation, no €25 reduction and no Discount. Run `pnpm --filter @waitron/server exec vitest run src/reopened-bill-money.test.ts --maxWorkers=2` before any fix. Change only what fails.
- [ ] If the replacement appears as goodwill, count it in `restated-invoice.ts` among rows, deductions and remaining total, including later reversals. In `restated-receipt-lines.ts` keep it out of added dishes and match by filed line ID from `linesOf(version)` after dishes. Suppress the removal explanation in `backsOutIn` only for a replaced advance. Rerun, then run `restated-advance-invoice.test.ts` and `restated-invoice.test.ts` separately with the same limit.

Land-check:
product: 0-115
tests: 45-95
files:
- apps/server/src/receipt-adjustments.ts
- apps/server/src/restated-invoice.ts
- apps/server/src/restated-receipt-lines.ts
- packages/orders-sales/src/invoice-typing.ts
- apps/server/src/reopened-bill-money.test.ts
- docs/superpowers/plans/2026-12-23-f-advance-reprint.md
