# A2640 · Reprint Ana’s replacement receipt after an emergency switch

## Reuse search

Searched with `rg` for `DUPLICADO`, `replaceRefused` and `reprintTransaction` and compared
main (`23cd2488e8`) with Lane N’s #7885 (`git show 7fe656658b:<file>`).

- Keep `packages/fiscal-verifactu/src/returned-papers.ts`. On both revisions, `withPapers`
  and `storePaper` bring a completed print back as an original receipt delivery marked
  `sent`. A print still underway returns as `unknown` on main and `failed` on #7885.
- Follow **Print again** in `till-document-delivery.ts` through `invoice-delivery-api.ts` to
  `POST /api/transactions/:saleId/reprint`. In `transaction-receipt-api.ts:514` a replacement
  goes straight to `enqueueOriginalReceipt`. It checks local print jobs and reads only
  email deliveries. #7885’s `enqueueReceiptAgain` and `reprintsAsOriginal`
  run on the fallback path. Keep that path and the separate bill Reprint unchanged.

**Current design** · Keep DESIGN.md’s After payment (Bills, receipt), frames `be`/`bf`,
till redesign §§7.12–7.13 (26 Nov 2026). No screen changes.

**Pieces used** · Keep `apps/server/src/receipt-ticket.ts` and `receipt-document.ts:177`
with `packages/country-es/src/receipt-labels.ts` and `packages/shared/src/i18n/document-labels.ts`.
Keep all wording and layout. If the old box confirmed printing Ana’s replacement,
her next Spanish paper must say DUPLICADO.

## One pull request after #7885 · Lane H queue A2640

- [ ] **Reproduce on main first.** In `apps/server/src/return-both-corrected.test.ts`,
  use `sold("receipt")`, set up the network printer as in #7885, then call `takeOver`.
  On the old box call `replaceRefused(venue, saleId, "corrective")`. Reprint the replacement by
  its own ID, finish its unmarked job with `printNextJob`, then call `comesBack`.
  Verify the new box has the `sent` receipt delivery and no local job for that ID.
  Reprint the same ID on the new box. Expect `receiptCopy: true` and `DUPLICADO` in
  `decodeTicket`. Run `pnpm --filter @waitron/server exec vitest run src/return-both-corrected.test.ts --maxWorkers=2`.
  **Stop and report if the second original does not reproduce.** A setup failure proves nothing.
- [ ] Repeat on top of #7885 before editing product code. Stop if already fixed.
  Fold the test into its “a receipt %s printed on the old box” cases, keeping
  sale and refund coverage. After a failed or unconfirmed print, expect an original,
  then a marked copy once that retry finishes. After `done`, expect two marked copies.
- [ ] In `apps/server/src/receipt-print.ts`, extend the existing delivery read for
  replacement receipts only. Count an original `receipt` marked `sent` for that sale.
  Preserve email rules, full invoices and local retries. Change no filing or return format.
- [ ] Rerun the server command with `src/transaction-receipt-api.test.ts` and
  `src/receipt-print.test.ts` added. Run fiscal-verifactu’s `write-path.e2e.test.ts` and
  `inmutabilidad.test.ts` unchanged. Lane L reads the diff. Send the landing request
  through the watcher for the owner to land.

**Size** · 5–20 product lines and 15–40 test lines added. Ask the watcher before exceeding 40 product lines.

```
Land-check:
product: 5-20
tests: 15-40
files:
- apps/server/src/receipt-print.ts
- apps/server/src/return-both-corrected.test.ts
- docs/superpowers/plans/2026-12-30-h-a2640-returned-receipt.md
```
