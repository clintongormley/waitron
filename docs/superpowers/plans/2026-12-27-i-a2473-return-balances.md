# A2473 · Corrected invoices and balances after an emergency switch

## Reuse search

`rg -n 'printed_lines|readVersionLines|readOnSale|closedOverpaidCents|owedCentsSql|withPapers' apps/server/src packages/fiscal-verifactu/src` located the shared readers below. `git show 1c2af40158:apps/server/src/returned-corrections.ts` found Lane L’s unchanged-bill check. Reuse assumes #7433 lands first. It’s absent on #7443 (`10c1733af8`).

**Current design** · [DESIGN.md, lines 992–1008](../../../DESIGN.md#quantities-and-weights). No approved drawing. Print each remaining dish once (owner, 23–24 December 2026, DESIGN.md lines 1008–1011). Roll and A4 layouts stay unchanged.

**Pieces used** · Extend `readVersionLines` for both papers. Keep `standsFor` to check totals and VAT.

## Failing tests first · one PR on #7443

Group these cases under A2473. Watch each fail before its fix with `pnpm --filter @waitron/server exec vitest run src/return-both-corrected.test.ts -t A2473`. Lane L’s A2463 `plan.md` limit 3 records both balance errors. Its `plan-read/output.txt:878` shows a €28 **receipt** listing €25 + €12. Verify the full invoice separately.

- [ ] **Full invoice reprints steak and beer** · Expect €25 + €3, no salad, same number and VAT. #7443 skips correction lines. Extend `withPapers` to carry `bill_reopenings.printed_lines` in one optional `sales` column. Use only that version’s checked copy. Test retry and fallback for invalid or oversized copies (256 KiB).
- [ ] **Pay agrees with close** · Open bills price copied dishes. `givenBackSql` misses refunds whose correction links stayed behind. After €5 back on €37, show zero due and refuse €5. At €50 filed and €37 held here, expect €13 due and block the €12 refund or tip. Use the closed balance in `readOnSale` only for unchanged bills with returned corrections.
- [ ] **Give back shows €9.50 once** · Lane I’s A2443 `ordinary/overpaid.md` saw zero after €30 cash less €9.50, dishes omitted. No payout tested. `closedOverpaidCents` loses the bill join. For settled returns without a bill, use `owedCentsSql` by sale ID. Expect Extra €9.50 with and without dishes, zero if already repaid. Keep missing-item refusals.

Rebuild core, flag the venue reset and rerun both suites plus fiscal and migration checks. Exclude filing, correction rows, tip changes and A2468’s unfinished bills. Lane L reads, watcher clears, owner lands.

Land-check:
product: 90-160
tests: 140-240
files:
- apps/server/src/restated-receipt-lines.ts
- apps/server/src/reopened-bill-money.ts
- apps/server/src/give-back-read.ts
- apps/server/src/return-both-corrected.test.ts
- packages/fiscal-verifactu/src/returned-papers.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/db/src/schema/sales.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2473-return-balances.md
