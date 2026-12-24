# A2351 · Issue the receipt at day close when cash covers the remaining dishes

## Reuse search

- `git show f9c7852218 -- apps/server/src/close-of-day{,.test}.ts` — take only Lane I’s day-close fix. Extend its test with the waiter’s payment and cancellation. Its `insertPayment` skips that sequence.
- `git diff HEAD...06099413d4 -- '*close-of-day*'` — #7040 changes who gets credit. Keep the staff opener, then the latest named staff payment requester, otherwise the box. `git apply --check` accepted Lane I’s two day-close patches on main `0c5a7ec3a6` and on those files extracted from #7040. Keep its guest tests.
- `rg 'owes_nothing|issueBillAtClose|issuedBillStanding' apps/server/src docs` — keep the [basket rule (§6)](../specs/2026-12-02-overpaid-bills-simpler-design.md#6-the-day-close-and-the-overpaid-bills-list). Only day close returns `owes_nothing`. The job retries `money_moving` and ignores the reason. Keep the shared calculation and the refusals in `meal-end.ts` and `unpaid-departure.ts`.

## Finish and scope

One fiscal PR from main. A waiter takes €20 cash on €38 without issuing a receipt. Cancelling the €18 dish leaves an open bill with no basket. Day close must settle it with that cash, record one €20 sale and queue one original receipt on the department printer.

Keep `closeCandidate`, `dueBills` and the locked `readDueBill` recheck. Open or placed bills must pass the cancellation and restore checks, have table lines or received money, a trusted opening before this business day and no issued sale. Keep clock, pending money, held dish, Counter and empty bill checks.

`readBillFigures` deducts advances. `stillOwedOf` subtracts net received amounts excluding those advances. Positive due with zero outstanding gives `nothing_owed`. A zero total with no money still uses `settleIssuedOwingNothing`. Excess stays on the overpayment path. Leave cancellation, guest payments, dating, attribution, schema and receipt layout alone. Lane I drops its duplicate separately.

Older eligible table bills can be picked up on the first permitted pass (close-of-day.ts:407–445). Several receipts could queue together. No venue inventory was checked. Include these bills under the same rule and have the fiscal reader check settlement date, invoice date, VAT and delivery before owner landing. Exactly paid Counter orders are outside this change.

## Red then green

- [ ] In `apps/server/src/close-of-day.test.ts`, under “with a receipt printer chosen”, add **issues once when a cancellation leaves the waiter’s cash covering the bill**. Use `useDepartmentPrinters`, `seatedWith` (Octopus, Tarta), `payInCash` (€20, expect 200), then `cancelItemForTest` in `inTx` on line 2. This models the non-issuing cancellation in Lane I’s A2277 PR 2 fiscal read, finding 1, using staff cash. The ordinary till route calls `issueIfFullyPaid`. Count drawer jobs after payment. Check `getBillBalance` (€20 received, €0 outstanding), open status, `billHasUnsent` false, no sale or fiscal record.
- [ ] From `apps/server`, run `pnpm exec vitest run src/close-of-day.test.ts --maxWorkers=2 -t 'issues once when a cancellation'`. Expect `close` to return `left_open/owes_nothing` where the test expects `issued`.
- [ ] In `apps/server/src/close-of-day.ts`, apply only Lane I’s production diff from `f9c7852218` to remove that early return and its reason from `CloseOfDayOutcome`. Follow the existing paid path through `issueUnpaidInvoice`, `partPaymentTenders`, `settleIssuedOrder`, `finishPaidBill` and `deliverDayCloseReceipt`.
- [ ] Repeat the case. Expect `issued`, then `not_due` on retry, `statusOf` settled, one €20 sale naming the waiter and `business_day_close` (`salesOf`), one fiscal record (`fiscalRecordCount`), one original on `printsOn` (`receiptsOf`), the same €20 payment (`paymentRows`) and no further `drawerJobs`.
- [ ] Run `pnpm exec vitest run src/close-of-day.test.ts src/close-of-day-job.test.ts --maxWorkers=2` here and in a disposable detached worktree at `06099413d4` with the A2351 diff applied and frozen dependencies installed. Check “issues and settles a €0.00 bill”, “settles an exactly paid bill and attributes its discarded basket to day close”, partial payments, excess and day boundaries.

- [ ] On this branch also run `pnpm exec vitest run --maxWorkers=2 $(rg -l "issueBillAtClose|closeOfDayJob" src -g "*.test.ts")` from apps/server for the related date, restore, advance, discount, delivery and VAT cases. The waiter check covers the recorded name only.

Fresh fiscal reader, then owner landing through the watcher.

Land-check:
product: 1-4
tests: 25-55
files:
- apps/server/src/close-of-day.ts
- apps/server/src/close-of-day.test.ts
- docs/superpowers/plans/2026-12-24-k-a2351-paid-day-close.md
