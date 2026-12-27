# A2473 · Corrected invoices and balances after an emergency switch

## Reuse search

`rg 'printed_lines|readVersionLines|closedOverpaidCents|owedCentsSql|withPapers' apps/server/src packages` found the readers below. `git diff --name-only origin/main...1c2af40158` shows #7433 adds `readReturnedCorrections` but no transfer of correction lines or payments. Start on #7443. Reuse #7433 after it lands. The €13 case also needs A2468’s payment evidence. Confirm sequencing with the watcher.

**Current design** · [Corrected paper](../../../DESIGN.md#quantities-and-weights), lines 992–1011. No approved drawing. Omit cancelled dishes and keep free ones (owner, 24 December 2026).

**Pieces used** · Keep roll and A4 layouts, Pay and Give back. Use `readVersionLines` and its totals and VAT check, `standsFor`.

## One proposed PR · owner lands

First run each named case in `pnpm --filter @waitron/server exec vitest run src/return-both-corrected.test.ts -t A2473` and see it fail. Lane L measured a receipt. Test the full invoice separately.

- [ ] **€28 invoice** · Print and reprint steak €25 and beer €3, no salad, same number and VAT. Carry the exact reopening’s `printed_lines` beside delivery details. Proposed storage follows `returned_sale_bills` with a separate copy keyed by correction ID, leaving immutable sales alone. Accept checked JSON only. Select the matching version even without correction rows. Ignore the attachment in sale comparisons, drop it before exceeding 256 KiB and test fallback, retry and forwarding.
- [ ] **Pay agrees with close** · For unchanged reopened bills with returned corrections, use closed money in the shared reopened balance. After €5 refunded on €37, nothing due. After €50 paid including €13 there, nothing due and no €12 to refund or tip. Never infer payment from an invoice. Test charges and refunds as well as display. Leave local edits alone.
- [ ] **€9.50 back** · Repeat the €30 cash discount with and without dishes. Check whether a copied bill exists. For a settled copy follow its returned link in `closedBillMoney` and Give back, counting local payments once. With no copy use sale money alone. Check Finish table where linked, Extra €9.50 and zero after repayment. Preserve missing-item refusals and leave mismatched copies open.

No filing changes. Rebuild core only if separate storage clears (venue reset, four generated files). Run return, migration and fiscal checks.

Land-check:
product: 90-160
tests: 140-240
files:
- apps/server/src/restated-receipt-lines.ts
- apps/server/src/reopened-bill-money.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/kept-bill-lines.ts
- apps/server/src/give-back-read.ts
- apps/server/src/return-both-corrected.test.ts
- packages/fiscal-verifactu/src/returned-papers.ts
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/db/src/schema/returned-sale-bills.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2473-return-balances.md
