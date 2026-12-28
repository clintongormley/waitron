# A2473 · Returned bill balances after an emergency switch

## Reuse search

`rg 'readReturnedCorrections|reopenedMoneyAt|closedBillMoney|closedOverpaidCents|owedCentsSql|returned_sale_bills' apps/server/src` found #7433 on this base. Close already recognises returned corrections. Pay still prices the live dishes. Give back requires a settled bill, but `copied-bill-answer.ts:155–160` ends a copied bill as `abandoned`. A sale made after the copy may have no bill here at all.

**Current design** · [Still to pay and Overpaid](../../../DESIGN.md#hierarchy), owner 20 December. Keep Pay and Give back’s existing Extra row.

**Pieces used** · `readReturnedCorrections`, `closedBillMoney`, `owedCentsSql`, `readCorrectableNow` and the existing `give-back-form.ts`. Reuse `paid37`, `switched`, `comesBack` and `money` in the return suite.

## One small PR · owner lands

Watcher, 27 December 19:25. No new storage, return format, filing or screen changes. Corrected invoice dishes depend on lane L’s A2530, absent here. Leave paper to L. #7560 warns about missing money only. Never count an invoice or warning as payment.

- [ ] **A2473 Pay agrees with close.** Return the €5 refund on €37 and reopen unchanged. First show Pay asking for €5 while close leaves €0 due. In `reopened-bill-money.ts`, use the closed balance for the unchanged returned correction recognised by close, through both single and grouped reads. Check €32 kept, nothing due or overpaid, and no second charge or correction. Keep local edits and advances on their existing paths. For the €50 steak case, check the actual payment rows. Without the €13 payment the balance remains unreconciled. Do not promise €0 due or offer the spurious €12 refund or tip.
- [ ] **A2473 Give back shows €9.50 once.** Repeat A2443’s €30 cash sale reduced to €20.50, with and without dishes. First see `extraPaid` return €0. In `give-back-read.ts`, read the settled returned receipt’s own balance through `owedCentsSql`, including completed refunds. Keep the existing settled-bill path. Cover no copy and an abandoned copy, leaving an unmatched open bill alone. Check €9.50 after replay and €0 after repayment. Preserve missing-item refusals, including the plain-refund guard in `tender-refund-reservation.ts:456–464`. Show the amount without offering a blocked payout.

Run each named case red then green, one run at a time, then the whole file.

`pnpm --filter @waitron/server exec vitest run src/return-both-corrected.test.ts -t A2473 --reporter=default --maxWorkers=2`

Land-check:
product: 35-75
tests: 80-140
files:
- apps/server/src/reopened-bill-money.ts
- apps/server/src/give-back-read.ts
- apps/server/src/return-both-corrected.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2473-return-balances.md