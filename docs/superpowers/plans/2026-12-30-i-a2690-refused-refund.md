# A2690 · Give back a refund the card company refused outright

## Reuse search

- `git merge-base origin/main HEAD` → `cd7920f543`, #7975 (A2683), already on main.
- `rg -n 'emergencyRefundTenders|emergencySource' apps/server/src` → one shared check governs the bill and receipt balances, refund reservations, Give back, kept tips and reopened advances.
- `rg -n 'refundOutcome|providerStatus|sendCount' apps/server/src/tender-refund-sends.ts` → lines 107–124 and 331–364 distinguish a documented refusal of the only send from an unanswered request. The former records `failed` without a provider status. The latter stays `pending`.
- `git blame -L 784,784` and `git blame -L 902,902` on `apps/server/src/tender-refund-reservation.test.ts`, then `git show -s 715ae0013b 40b9176af9 cd7920f543`.

## Finish line

Monday the card company refuses Ana’s €5.00 because the restaurant’s balance is too low. Tuesday staff switch boxes. Wednesday they can give her €5.00 once, in cash, by card or outside Waitron, without a manager’s declaration. A box that never switched behaves as today.

Lane N’s reproduction reported `409 tender.refunded_on_another_box` all three ways and `200` for cash without a switch.

## Two checks for the watcher before changing either

| Check | Who decided it and what it says today | Proposed change |
| --- | --- | --- |
| `:784` · #6812, A2235 | The watcher cleared blocking even failed refunds on 22 December at 10:48. The owner agreed to land #6812 (lane F, 22 December 17:24). #7975 changed the fixture to one send without a provider status. An emergency source blocks. | Allow that failed first send. Keep the local and controlled cases passing. |
| `:902` · #7937, A2668 | #7937 calls this “ended with no answer” and blocks all three ways. The owner agreed to land #7937 (lane N, 30 December 19:17). No separate decision on this case found. | Move this failed, single-send case to the three-way acceptance checks. Keep a genuinely unanswered, pending refund blocked. |

See [A2235, watcher clearance and dated amendments](2026-12-22-a2235-handover-tips.md#watcher-clearance-on-22-december-at-1048). Obtain watcher clearance for both changes before editing them.

## Steps

1. **Fail first.** In `apps/server/src/tender-refund-after-switch.test.ts`, reuse `owedFive`, `scriptNextRefund`, `takeOverOnCopy`, `answerNotPaid` and `refundsOn`. Script a documented first-send `provider_balance_unavailable` before copying. Check the saved failure, one send and absent provider status. Exercise all three ways and the unswitched cash control. Assert success and verify the switched payout returns 409 before the fix.
2. In `apps/server/src/tender-refund-reservation.test.ts`, change the two checks above. Retain refusals for pending, completed, fully returned, another completed payout and cancelled collection orders. Check that a failed row with two sends and no provider confirmation still blocks.
3. In `apps/server/src/closed-bill-money.ts:451`, extend the existing exceptions to a failed card refund with exactly one send and no provider status. Keep the full-return and collection checks. **Deleting the condition would release more**, including failed rows with an unconfirmed resend. The send count check alone allows that combination (`packages/db/src/schema/refunds.ts:145–155`). Update the adjoining comment.
4. Run `pnpm --filter @waitron/server exec vitest run src/tender-refund-after-switch.test.ts src/tender-refund-reservation.test.ts src/tender-refunds.test.ts --maxWorkers=2`. Reuse the existing switch assertions for €5.00 offered and completed once, a second request refused, one −€5.00 correction and €30.00 kept and declared.
5. Update [the emergency-switch exceptions](../../backlog/replication-cloud.md) and add a dated A2690 pointer beside A2235 item 2. Retain the warning about money paid after the last copy.

## Exclusions and landing

Leave provider calls, recovery, manager declarations, controlled handover, collection cancellation, storage and filing unchanged. The owner lands this fiscal change.

Land-check:
product: 3-10
tests: 35-90
files:
- apps/server/src/closed-bill-money.ts
- apps/server/src/tender-refund-after-switch.test.ts
- apps/server/src/tender-refund-reservation.test.ts
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-a2235-handover-tips.md
- docs/superpowers/plans/2026-12-30-i-a2690-refused-refund.md