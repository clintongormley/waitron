# A2443 · Give back €5 against the invoice the old box issued

## Reuse search

- `rg -n A1342 docs/backlog.md docs/backlog/replication-cloud.md` found this gap at :1000 and :325, decisions at :765. Take over the invoice lines [left out of A1342](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-09-a1342-return-records.md#L29).
- `git grep -nE 'standing.lines|saleLines|insertInChunks' 89efdcfcae -- packages/core/src` found the originals on A2420. The spare copied receipt A/1. Only the old box then wrote F/1’s remaining dishes (`record-reissue.ts:133`, `record-sale.ts:350`, `sale-line-rows.ts:27`) or R/1’s replacement dishes (`record-replacement.ts:192–202`). Both get fresh line IDs. Send those exact rows.
- `git grep -nE 'withPapers|readReturnedOriginals|receiveReturnedOriginals|return-batch' 89efdcfcae -- packages/fiscal-verifactu/src apps/server/src` found both senders at `handover-summary.ts:99–121`. `handover-return.ts` selects sales and parents. `returned-papers.ts` adds delivery details only. Reuse signing, verification and confirmation in `return-records.ts`, `return-records-check.ts` and `return-records-api.ts:67–100`.

## First refund after A2420

Lane L’s `receipts/a2420/plan-read-2.md` §2 reports `sale.correction_history_unusable` for both. The local full invoice worked. Give money back reads the chosen invoice’s lines (`correction-history.ts:241,362`). None cover its VAT rate (`correction-allocation.ts:270`). Keep that check and the same invoice choice at issue (`record-correction.ts:254`).

- [ ] In `return-both-corrected.test.ts` copy paid A/1 (€25) before either issue. Compare both boxes’ line IDs. Watch the €5 cash preview fail after return. Then require a successful preview. Submit the same refund twice. Expect **one €5 refund, one correction to €20**. Check F/1 and its customer or R/1 on the filed record and returned IDs on correction lines. Test local issue too. On A2420’s third box check success against the customer change on NX/1.
- [ ] In `returned-lines.ts` read raw `sale_lines` by sale and line number for receipts, full invoices and replacements only. Pack `ReturnedOriginals.lines` once with each sale in `handover-return.ts`. Move parsing and limits to `returned-batches.ts` for the 1,000-line cap. Split between sales at 100 rows or 256 KiB. If adding lines alone breaks either limit for one sale, send that sale as today without lines so later records still arrive. Test this and document the cost in A1342. The refund stays blocked and resetting the old box can lose those lines.
- [ ] In `storeBatch` accept lines only for matching sales admitted in that batch. Check the signed count on each supplied set. Strip it like `paper` for sale inserts and comparisons. Preserve all columns. Insert parents before extras. Check advance references and refuse correction links (`schema/sales.ts:287–398`). Keep held rows on omission or exact replay. Roll back conflicting or partial sets without confirmation. Never reconstruct missing lines.
- [ ] In `handover-return.test.ts` test own and forwarded records, both limits, blocked sales, changed cents and missing parents. In `return-records.real.test.ts` lose a signed reply and retry. Check identical rows, unchanged fiscal records, no print or drawer action and refusal where lines are absent. Run the listed tests by package with `pnpm --filter @waitron/<package> exec vitest run <files> --maxWorkers=2`.

Leave credit and correction lines in A1342. `versionNamedBySql` and `correctedByBothBoxes` use missing correction lines. Retest invoice names and duplicate alerts. Keep blocks on previously refunded payments. Exclude reprints, bill payments, tips, hardware, schema, filing and chain changes. Lane L reads, watcher clears, owner lands.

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
