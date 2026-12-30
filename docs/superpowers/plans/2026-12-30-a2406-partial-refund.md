# A2406 · Refund only the overpayment

## Reuse search

- `tender-refund-balance.ts` already leaves €20 on the card. `give-back-read.ts:490–492` drops the €5 still owed. Retain it from `closedMoneyCountedOnce` and separate payout from correction in `give-back-plan.ts:511–538`.
- `git show 917c0686f2` — lane L’s `found-refunds.usual-way.test.ts:105–159` expects Reopen to file a €26.70 discount without paying again. Both routes use `recordCorrection`, but Refund rejects zero and bases filing on payouts (`invoice-corrections.ts:684–693`). **Await lane L’s reply on filing differences and where to share the rule before building.**

**Current design** — [Refunds](../../../DESIGN.md#current-drawings), [§4, frame 4-refund](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks), both approved 8 December 2026.

**Pieces used** — `give-back-dialog.ts` window and reload, `give-back-form.ts` choices, `bill-money/way-lines.ts` amounts, `give-back-result.ts` refusals and buttons.

## Watcher · lane E questions.md, 30 December, 08:02

1. **Dishes and Goodwill, cash, either card and Counter without a table.** Count every refund. Show and recheck how much the guest has overpaid after the change. Return at most what staff requested. After SumUp returns €5 of €25, removing a €5 plate leaves €20 paid on €20. File and deliver −€5 once, without paying out, opening the drawer or reopening the bill. A second €5 plate pays €5. Test €7 off instead (€2 back), retries and recovery.
2. **One SumUp read before first send**, outside the write lock (`tender-refund-sends.ts`). Keep prior IDs and times. For a new part, mark the attempt unsent before `storeFoundRefunds` in one transaction (receipt before tip). Discard the unused correction and reload with `give_back.changed`. No answer stops only the card refund.
3. **FakeSumUp tests first.** Reverse “sends when the provider answers with %s” for “part of the payment returned” and “the payment returned without its tip” (`tender-refunds.test.ts:1007–1025`). Expect one read, zero sends. Check stored and newly visible returns before pressing and after reload. Keep ordinary, full-return, mismatch and cancellation controls.
4. **Late list.** Lane E’s `receipts/a2406/daily.log:9–58` shows two €5 returns. While ours was pending, the daily check raised no refund alert. After manager confirmation and recovery, the next check reused the saved answer. Assert one send, one correction, €15 paid, €5 due and one alert.

**Likely over 150 product and 300 test lines** for payout, filing and recovery. Seek watcher clearance. Lane L reviews, lane P checks the screen and the owner lands.

Land-check:
product: 180-260
tests: 300-420
files:
- packages/payments/src/provider.ts
- packages/payments-sumup/src/provider*.ts
- apps/server/src/found-refunds*.ts
- apps/server/src/give-back*.ts
- apps/server/src/invoice-correction*.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refunds.test.ts
- apps/server/src/payment-check-duties.test.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/state/give-back.ts
- apps/till/src/widgets/give-back*.ts
- docs/superpowers/plans/2026-12-30-a2406-partial-refund.md
- docs/backlog.md
- docs/backlog/replication-cloud.md
