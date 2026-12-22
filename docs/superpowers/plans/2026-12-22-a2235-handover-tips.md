# A2235 · Return sales after refunding a kept tip

## Reuse search

`rg` in apps, packages and docs, plus `git show` and `git grep kept_tip_amount` at `b4c1cf5caa`. Build after #6756. Reuse its stored `refunds.kept_tip_amount` through the existing refund query. Skip `remainingKeptTip` because it already deducts refunds.

## One pull request

- [ ] In `bill-overpaid.test.ts`, reopen a tipless €20 card bill, cancel €10, keep then refund €10. Assert €10 stored as kept. Reproduce the stalled return in `handover-return.test.ts`. Send twice without a local bill payment, with and without the tender already present. Expect two completions and one stored refund.
- [ ] Extend `readReturnedOriginals` in `handover-return.ts`. Send each tender’s sum of `bill_kept_tips.amount` by payment, zero for none. Strip it before insertion and comparison. In `receiveReturnedOriginals`, sum pending and completed refunds per tender from the batch alone. Limit ordinary tip (tip minus kept share) to original tip, kept share to total kept, meal plus tip to original gross, and meal to gross minus original tip. Preserve local refund clash checks, counting each ID once.
- [ ] Test €4 completed plus €6 pending on one payment. Exclude failed refunds. Exceed each limit alone by one cent (€10.01 meal plus €10 kept for gross). Require `fiscal.return_invalid` naming the limit and no refund written.
- [ ] Use `testing/refunded-kept-tip.ts` to verify the payment, Keep and refund survive encrypted restore and controlled spare takeover. Record in the backlog index and under A1342 “Returning sales doesn’t copy bill payments or tip history. If the receiving box lacked them, staff won’t see those payments or who kept what and when.”

Run `pnpm --filter @waitron/server exec vitest run bill-overpaid.test.ts restore-fiscal-e2e.test.ts handover-two-boxes.test.ts` and `pnpm --filter @waitron/fiscal-verifactu exec vitest run handover-return.test.ts write-path.e2e.test.ts inmutabilidad.test.ts`. Keep golden huella and inmutabilidad unedited. No filing, hash or series changes. Two Claude run-it reviews, fresh read of fixes, then request owner landing.

Land-check:
product: 35-75
tests: 180-320
files:
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/handover-return.test.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/testing/refunded-kept-tip.ts
- apps/server/src/restore-fiscal-e2e.test.ts
- apps/server/src/handover-two-boxes.test.ts
- docs/backlog.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-a2235-handover-tips.md
