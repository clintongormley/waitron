# A2473 · Returned bill balances after an emergency switch

28 December 2026: `returned-corrections.ts` is gone; see `changeSinceLastClose` in `bill-reopen-change.ts` (A2483).

## Reuse search

`rg 'readReturnedCorrections|reopenedMoneyAt|closedBillMoney|closedOverpaidCents|owedCentsSql|returned_sale_bills' apps/server/src` found #7433 on this base. Close already recognises returned corrections. Pay still prices the live dishes. Give back requires a settled bill, but `copied-bill-answer.ts:155–160` ends a copied bill as `abandoned`. A sale made after the copy may have no bill here at all.

**Current design** · [Still to pay and Overpaid](../../../DESIGN.md#hierarchy), sizes only, owner 20 December. Keep the existing Pay layout.

**Pieces used** · Keep `readReturnedCorrections` as close’s test for a return. Reuse `closedBillMoney` for amounts, `bill-balance.ts` for Pay and `paid37`, `switched`, `comesBack` and `money` for the switch.

## Proposed first change · owner lands

**28 December 2026.** The watcher settled the €13 question at 01:35 in Lane I’s questions.md. Keep €13 payable and warn staff. At 02:45 the watcher cleared refusing Close for €0 with €3 still due, retaining both repeat answers after Print. The table list uses the same total as Pay. The existing correction query adds up the returned changes.

**28 December 2026, 02:59.** The watcher included unchanged bills with deposits when the live price matches the original price. Apply the difference to the whole meal on Pay and the table list. Keep the partial deposit adjustment at day close. Leave edits after a refund to A2530 and remove the test expecting €6 after a price rise. The watcher allowed up to 115 product lines and 100 additional test lines.

Watcher 28 December 01:22 allowed a start. Claude recommended separating Pay from the missing €9.50. No new storage, return format, filing or screen layout. Recheck on lane L’s A2530 before landing, including paper. Keep the same tests if correction lines arrive.

- [x] **A2473 Pay agrees with close.** Return a €5 refund on €37 and reopen unchanged. Reproduce €5 due. Expect €32 total and paid, €0 due or overpaid before and after close. Check grouped reads, refusal of a second charge and no second correction.
- [x] In `reopened-bill-money.ts` use the closed figures when `closedThere` holds, or when `some` holds and the live amount matches the prior close before the returned change. Resolve the invoice without writing discounts. Keep live pricing for unresolved invoices, changed prices, local edits and partial deposit adjustments. In `bill-balance.ts` check Total and Paid as well as the balance.
- [x] **A2473 Steak.** Check actual payments. €50 with €37 recorded leaves a €13 difference, never €12 to refund or tip. With €50 recorded expect zero left. #7560 warns only. Neither an invoice nor an alert proves payment. The alert warns staff about the risk of taking €13 twice.

Run each case red then green, then the whole file without the filter.

`pnpm --filter @waitron/server exec vitest run src/return-both-corrected.test.ts -t A2473 --reporter=default --maxWorkers=2`

**Still open** · A €30 sale reduced to €20.50 with no settled bill misses Overpaid (`overpaid-bills.ts:53–68`). A Give back row alone would leave that gap. Extra can offer a payout when the correction cannot be read (`give-back-read.ts:265–268`, `tender-refund-reservation.ts:240,456–464`). Recheck after A2530 with and without dishes and a bill copy. Leave the €9.50 and corrected paper open until proved. No payout change here.

Land-check:
product: 35-115
tests: 80-200
files:
- apps/server/src/reopened-bill-money.ts
- apps/server/src/bill-balance.ts
- apps/server/src/party-bill-reopen.ts
- apps/server/src/returned-corrections.ts
- apps/server/src/return-both-corrected.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-27-i-a2473-return-balances.md
