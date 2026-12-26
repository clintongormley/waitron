# A2443 · Give back €5 against the invoice the old box issued

## Reuse search

- `rg -n A1342 docs/backlog.md docs/backlog/replication-cloud.md` found this gap at :1000 and :325, decisions at :765. Take over the invoice lines [left out of A1342](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-09-a1342-return-records.md#L29).
- `git grep -nE 'standing.lines|saleLines|insertInChunks' 89efdcfcae -- packages/core/src` found the originals on A2420. The spare copied receipt A/1. Only the old box then wrote F/1’s remaining dishes (`record-reissue.ts:133`, `record-sale.ts:350`, `sale-line-rows.ts:27`) or R/1’s replacement dishes (`record-replacement.ts:192–202`). Both get fresh line IDs. Send those exact rows.
- `git grep -nE 'withPapers|readReturnedOriginals|receiveReturnedOriginals|return-batch' 89efdcfcae -- packages/fiscal-verifactu/src apps/server/src` found both senders at `handover-summary.ts:99–121`. `handover-return.ts` selects sales and parents. `returned-papers.ts` adds delivery details only. Reuse signing, verification and confirmation in `return-records.ts`, `return-records-check.ts` and `return-records-api.ts:67–100`.

## First refund after A2420

Lane L’s `receipts/a2420/plan-read-2.md` §2 reports `sale.correction_history_unusable` for both. The local full invoice worked. Give money back reads the chosen invoice’s lines (`correction-history.ts:241,362`). None cover its VAT rate (`correction-allocation.ts:270`). Keep that check and the same invoice choice at issue (`record-correction.ts:254`).

The watcher cleared sending the issued lines of receipts, full invoices and replacements under A1342 on 26 December at 16:16 (Lane I questions). Build only once Lane L has no open finding and A2420 is on main. References above use its draft 89efdcfcae. The owner lands this change.

- [ ] Check the first refund when a sale exceeds one batch. In Money back under way, keep “The refund cannot be recorded on this full invoice now, so Finish is not offered.” (or “this receipt”, `apps/till/src/widgets/give-back-under-way.ts:458,743`). Check the preview separately. The general message for `sale.correction_history_unusable` mentions earlier corrections (`apps/till/src/i18n/codes.ts:1220`, `apps/dashboard/src/i18n/codes.ts:2330`). A first refund can have none. Proposed wording for missing lines only, pending watcher clearance, is “The items on this receipt or invoice are missing, so the refund cannot be recorded.”

- [ ] In `return-both-corrected.test.ts` copy paid A/1 (€25) before either issue. Compare both boxes’ line IDs. Watch the €5 cash preview fail after return. Require successful preview and submit twice with the same request. Expect **one €5 refund, one correction to €20**. Check F/1 and its customer or R/1 on the filed record and returned IDs on correction lines. Keep local issue as control. On A2420’s third box check success against the customer change on NX/1.
- [ ] Read raw `sale_lines` by sale and line number for receipts, full invoices and replacements. Pack optional `ReturnedOriginals.lines` once per sale with a signed `line_count` on that sale. Move parsing and limits to `returned-batches.ts` for the file cap. Omit both fields when sending no lines. An older receiver rejects the new key. Document matching versions before return and no backfill after confirmation.
- [ ] Keep 100 rows and 256 KiB per batch. If a single unit with eight other rows exceeds 92 lines or its byte budget, omit the whole line set, keeping later sales moving. Refund stays blocked and resetting the sender can lose those lines. Measure bytes, batches and elapsed time with and without lines for the same copied history, including held receipts.
- [ ] In `receiveReturnedOriginals` → `storeBatch`, strip the count like `paper` in comparisons and inserts. For matching admitted sales including held ones without lines, insert complete sets before paper, parents before extras, preserving every column. Keep existing rows on omission or replay. On differing held rows or a missing advance skip the entire set and follow the existing sale difference rule (other box continues, own return stays incomplete). Reject partial counts, foreign parents and correction links before confirmation.
- [ ] Test limits, forwarding, changed cents, missing references and omission in `handover-return.test.ts`. In `return-records.real.test.ts` lose a signed HTTP reply, retry, compare rows and fiscal records, check no drawer or print jobs, then prove the €5 refund on F/1. Run listed suites by package with `pnpm --filter @waitron/<package> exec vitest run <files> --maxWorkers=2`, plus reporting’s `top-sellers.test.ts`, unchanged fiscal write-path and inmutabilidad.

Retest invoice names and duplicate alerts including advance deductions. Keep prior refund blocks. Leave credits and corrections in A1342 because `versionNamedBySql` and `correctedByBothBoxes` use missing correction lines. Exclude reprints, bill payments, tips, schema, filing and chain changes.

```
Land-check:
product: 150-220
tests: 200-320
files:
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/returned-lines.ts
- packages/fiscal-verifactu/src/returned-batches.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- apps/server/src/return-records.real.test.ts
- apps/server/src/return-both-corrected.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-26-i-a2443-return-lines.md
```
