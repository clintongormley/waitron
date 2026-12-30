# A2690 · Give Ana her €5 back after the card company refused it

## Reuse search

- `rg 'emergencyRefundTenders|emergencySource' apps/server/src` found one check for bill and receipt balances, reservations, Give back and reopened advances. Change only that check.
- `rg 'refundOutcome|providerStatus|sendCount' apps/server/src/tender-refund-sends.ts` found that a documented refusal of the sole send records failure without a provider status. An unanswered request or a refused resend stays pending. Leave the sender alone.

## After an emergency switch

Staff can give Ana €5 once in cash, by card or outside Waitron without a manager saying “not made”. Leave boxes that never switched, cancelled collections, provider calls, storage and filing alone.

1. In `apps/server/src/tender-refund-after-switch.test.ts` use `owedFive` and script a documented 409 balance refusal on the **first** send, with no transfer. Check failure, one send and no provider status. Use `takeOverOnCopy` and `answerNotPaid` before paying. Expect success and first see `409 tender.refunded_on_another_box` (lane N’s reproduction). Reuse the three payout checks without manager confirmation, including the second refusal, one −€5 correction and €30 kept and declared. Check cash without switching too.
2. In `tender-refund-reservation.test.ts:784` the watcher’s A2235 rule ([22 December 10:48](2026-12-22-a2235-handover-tips.md#watcher-clearance-on-22-december-at-1048), #6812) blocked even failures. #7975 set one send. Allow that failed send and retain the local and planned cases. Use a completed refund to keep the emergency-only contrast. Move #7937’s “ended with no answer” at :902 to three-way acceptance as “was refused outright, once”. Keep the other cases verbatim. Check a cancelled collection and an unconfirmed second send still block.
3. In `closed-bill-money.ts:451` also allow a failed card refund with one send and null provider status (watcher, lane I, 30 December 21:14). Keep the full-return and collection exclusions. Shorten the comment. Update the [exceptions](../../backlog/replication-cloud.md), keep the double-payment warning and date a pointer beside A2235 item 2.
4. Run both files plus `tender-refunds.test.ts` and `collection-view.test.ts` with `pnpm --filter @waitron/server exec vitest run` and `--maxWorkers=2`. Quote the watcher’s note and both changes in the PR. Lane L checks the money before push. The owner lands it.

Land-check:
product: 1-8
tests: 35-90
files:
- apps/server/src/closed-bill-money.ts
- apps/server/src/tender-refund-after-switch.test.ts
- apps/server/src/tender-refund-reservation.test.ts
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-22-a2235-handover-tips.md
- docs/superpowers/plans/2026-12-30-i-a2690-refused-refund.md
