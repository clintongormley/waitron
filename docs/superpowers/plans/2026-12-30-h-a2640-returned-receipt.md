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

- [x] On main `23cd2488e8` and #7885 `7fe656658b`, a temporary Vitest probe used
  `sold("receipt")`, a network printer, `takeOver`, then `replaceRefused` on the old box.
  After printing the replacement with `printNextJob` and running `comesBack`, Reprint
  by replacement ID lacked DUPLICADO despite a sent receipt. The interrupted print
  correctly retried as original on both. Lane H saved both runs in receipts/a2640.
- [ ] Build on #7885 after watcher clearance. Open the PR after #7885 lands.
  First see the permanent test fail in `apps/server/src/return-both-corrected.test.ts`
  with `pnpm --filter @waitron/server exec vitest run src/return-both-corrected.test.ts --maxWorkers=2`.
  Fold the test into its “a receipt %s printed on the old box” cases, keeping
  sale and refund coverage. After a failed or unconfirmed print, expect an original,
  then a marked copy once that retry finishes. After `done`, expect two marked copies.
- [ ] In `apps/server/src/receipt-print.ts`, extend the existing delivery read for
  replacement receipts only. Count only an original `receipt` marked `sent` for that sale.
  Keep queued and sending refusals specific to email. An unknown email still counts as
  delivered for these receipts. Test a stored unknown paper separately with the existing
  delivery fixture. Expect an unmarked original. Check the copy flag and decoded print.
  Preserve email rules, full invoices and local retries. Change no filing or return format.
- [ ] Document this in `docs/developers/conventions-ui.md`. This covers replacements
  first brought back with their delivery. If already copied, the sale skips `storePaper`
  (`handover-return.ts:457–480`). No change to that limit.
- [ ] Rerun the server command with `src/transaction-receipt-api.test.ts` and
  `src/receipt-print.test.ts` added. Run fiscal-verifactu’s `write-path.e2e.test.ts` and
  `inmutabilidad.test.ts` unchanged under Lane H’s queue rule. Lane L reads the diff. Send the landing request
  through the watcher for the owner to land.

**Size** · 5–20 product lines and 15–50 test lines added. Ask the watcher before exceeding 40 product lines.

```
Land-check:
product: 5-20
tests: 15-50
files:
- docs/developers/conventions-ui.md
- apps/server/src/receipt-print.ts
- apps/server/src/return-both-corrected.test.ts
- docs/superpowers/plans/2026-12-30-h-a2640-returned-receipt.md
```
