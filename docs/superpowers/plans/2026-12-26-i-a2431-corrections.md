# Lane I · A2431 · Counter receipts and full invoice copies · test/i-a2431-corrections

## Reuse search

- `rg 'readSettledTicket|readTransactionReceipt|readReceiptPayments|mealOf' apps/server/src` traced collection (`bill-payment-settlement.ts:426`), reprints (`receipt-version.ts:263`) and copies by sale ID (`receipt-print.ts:519`). Extend their shared payment read. Leave settlement and filing alone.
- `rg 'saleReceiptFacts|readPrintedGuests|readReceiptGuests|receiptGuestCount' apps/server/src packages` found `sales.receiptGuestCount` and its reissue path (`packages/core/src/reissue-checks.ts`). Reuse both. [A758-7 decision 10](2026-10-22-a758-7-collect-at-counter.md) left copies reading today's table. Keep the [move](../../backlog/till.md#a-paid-bill-leaves-its-party-when-move-this-bill-takes-it-to-the-counter-a758-7-a2379) unchanged.

## Current design

- No approved paper frame (`DESIGN.md:984–990`). Follow the [fallback rule](../../../DESIGN.md#screens-with-no-approved-drawing) (owner, 7 Dec 2026). Keep main’s layout at `1ac7305ef4`, [money format](../../../DESIGN.md#money) (2 Dec) and roll typography (20 and 24 Dec).

## Pieces used

- Roll and preview share `receipt-document.ts` rows (`receipt-ticket.ts`, `till-receipt-preview.ts`). Reuse **Paid**, cash, change and guest labels from `country-es/src/receipt-labels.ts`, `formatMoney` from `orders-sales/src/receipt-money.ts` and the A4 guest line in `invoice-layout.ts`.

## One pull request

- [ ] **C50** · In `collect-by-invoice.test.ts`, decode `layOutSaleReceipt` at collection and on reprint with `printedLines`. Watch **Paid €15.58** fail on both. Keep **TOTAL €18.00**, €16.36 base, €1.64 VAT and the separate −€2.42 credit. Assert €20 cash with €4.42 change and €15.58 cash without a change line. Retain payment and filing assertions.
- [ ] In `readReceiptPayments` (just settled and reprinted), use `mealOf` (payments less tips). On a fully paid original, show it only if positive, different from TOTAL and equal to the corrected amount from `readIssuedSales` (`sale-due.ts`, via `correctivesOf`). Pass optional `adjustedPaid` through `readSalePayments`, `TillSaleResult` and `receiptFacts` to one **Paid** row above cash. Exclude deferred and refunded payments. Check ordinary bills gain no row and tips stay separate.
- [ ] **A1033** · Replace the live-count expectations in `receipt-guests.test.ts` and `finish-party-collect.test.ts`. First see failures on the saved count, invoice document and decoded copies. Before and after moving the €12 bill, expect four guests at €3 each when alone. With a €2 bill alongside, neither ever shows guests.
- [ ] In `receipt-guests.ts`, save `storableDefault` at full invoice (F1) issue, whether before or at payment. Preserve simplified receipt choices. Use `readPrintedGuests` in `invoice-document.ts` too. A saved header makes even a null count final. Fall back to the party only without saved facts.
- [ ] Run `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/{collect-by-invoice,finish-party-collect,receipt-guests,receipt-print,invoice-document,receipt-document}.test.ts` to green. Delete the [three checks](../../backlog/fiscal.md#checks-after-a-correction-or-a-move-to-the-counter) and index link. Preserve the goodwill issue. **C67 is backlog deletion only**. Lane I’s `receipts/a2431/checks.md` records €0 tip on €18 at zero and at a test-only −€2. Omit temporary probes.
- [ ] If filing or money kept is wrong, stop with **READY FOR THE WATCHER** for lane L. Otherwise give lane P both paper samples, include `Design rule change:` in the PR and file the landing request after its pass. Invoice paths go to the owner.

```text
Land-check:
product: 20-55
tests: 45-110
files:
- apps/server/src/collect-by-invoice.test.ts
- apps/server/src/finish-party-collect.test.ts
- apps/server/src/receipt-guests.test.ts
- apps/server/src/receipt-guests.ts
- apps/server/src/invoice-document.ts
- apps/server/src/receipt-payments.ts
- apps/server/src/sale-payments.ts
- apps/server/src/receipt-document.ts
- packages/orders-sales/src/receipt-sale-types.ts
- packages/orders-sales/src/receipt-facts.ts
- docs/backlog.md
- docs/backlog/fiscal.md
- docs/superpowers/plans/2026-12-26-i-a2431-corrections.md
```
