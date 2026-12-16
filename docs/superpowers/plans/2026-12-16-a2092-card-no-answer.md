# A2092 · A card payment with no answer

## Reuse search

- `git diff 482dde1058f6 7b4f2114ee` (main merge base to #6178). Restart on main.
  Port lost-reply, stale-balance and item cases from `till-app-find-bill-pay.test.ts`.
  Leave #6178’s blanket block and charge resends out. Replace any resend on main with a lookup.
- Searched apps, packages and docs for `resolvePending`, `pendingCard`, Check again and A764.
  Share the minute job’s provider reads and `settleFromProviderRow`. Stripe’s manager
  resolution can cancel (`packages/payments-stripe/src/provider.ts:465`), so skip it.
  Keep cash-up and Overpaid refunds unchanged.

## Current design

- [Owner approvals](../../../DESIGN.md#current-drawings) in 2026 · till ba–bd §§7.7–7.11
  (26 Nov), A1945 P0–P2/C3–C4 Task 0 (9 Dec), Overpaid 1-bill §12 (2 Dec, single list 7 Dec).
- [Spec](../specs/2026-12-16-a2092-card-no-answer.md) · Lane E records approval of A2091
  1/3/5/6/7 on 16 Dec, corrected at 18:17. Lane P’s `2026-12-16-card-no-answer/NOTES.md`
  proposes 10–14/20–23 for A2093, replacing 3/9/5 and dropping 1/1b/4b and countdowns.
  Retain 2/4/6/8 and, only at the reader, 7. Await A2093 approval before screen work.

## Pieces used

- `apps/till/src/widgets/` · `{presented-pay,bill-pay,find-bill}-dialog.ts`, `bill-pay-form.ts`,
  `quiet-pay.ts` ways, tips and actions, `bill-payments-list.ts` rows, `card-waiting.ts` question,
  `recovery-refusal.ts` line, `{paid-screen,part-paid,give-back-result}.ts` results and `notice-strip.ts`.
- `packages/ui/src/components/wt-{share-list,button,top-bar,foot-button-bar}.ts`.
  `packages/shared/src/{date-time,money-format}.ts` supply `formatClockTime` and `formatMoney`.

Extend the pending row in `bill-payments-list.ts` once for Pay, Paid, Part paid, Find a bill
and Split equally. Use it for both actions and the last check time.

## Build · estimated production / test lines including generated files

Four owner-landed PRs, three hours each. Before building, obtain watcher clearance, the
owner’s receipt decision and both run-it reviews. Start each slice with failing cases.
App paths below start in `apps/server/src/` or `apps/till/src/`.

1. **Check again · 350 / 410.** Extend payments, SumUp and Stripe `src/provider.ts`,
   `card-follow-up.ts` and `bill-payments-api.ts`. Check one authorised bill and submission,
   including `pay-for-items.ts`’s `earlierItemsBill`. Wire `apps/till/src/api/payments-api.ts` and
   `state/{presented-reader,found-bill-pay,bill-payment-results}.ts`.
   `bill-payments-api.test.ts` covers missing submissions and lost readers without charging.
   `resolve-pending.test.ts` and `provider-unknown.test.ts` distinguish confirmed failure
   from uncertainty. Keep checking missing SumUp bill cards. Check again never cancels.
2. **Pay the rest · 260 / 320.** Apply `bill-payment-rows.ts` reservations via `bill-balance.ts`
   on Table and Counter. `bill-payments.card.test.ts` checks two tills against the limit.
   `widgets/bill-pay-dialog.test.ts` checks all methods and the line above Take another.
3. **Whole bill · 610 / 490.** Store choice, actor, time and last check in
   `packages/db/src/schema/bill-payments.ts`. Guard in `packages/db/triggers/core.sql`,
   rebuild core and disclose reset. In `bill-reader-payment.ts` and `bill-payments.ts`,
   enforce reader timing and `payment.take`, request Stop before replacement and recheck
   in the transaction. Keep both choices pending for `bill-payments-loop.ts`. Adjust
   `bill-payment-rows.ts` reservations and `bill-payment-settlement.ts` so replacements free
   the hold and counted cards reduce only the balance. Reuse `issueUnpaidInvoice`
   in `working-order-invoice.ts` when counted cards cover the last of the bill.
   Exclude replaced holds from the pending check when real payments cover the bill.
   Keep the order placed until funds cover it. Never reverse settlement.
   Wire Pay, Paid, `find-bill-bills.ts`, `box-staff-notices.ts` and `i18n/{staff-notices,strings}.ts`.
   `bill-payments-loop.test.ts`, `bill-payments.cash-up.test.ts`, `box-staff-notices.test.ts`
   and `till-app-find-bill-pay.test.ts` check late and competing answers, one receipt,
   overnight totals, Overpaid and notice clearance.
4. **Parts · 380 / 390.** Refresh each card’s choice with `state/pending-card-watch.ts`.
   Adjust `working-order-edit-state.ts` and `pay-for-items.ts` for the dishes’ own bill.
   `pay-for-items.card.test.ts`, `till-app-pay-for-items.test.ts` and
   `widgets/bill-pay-dialog.split-equally.test.ts` check no duplicate move and €60 left.

Reuse fiscal issuance unchanged. No automatic refunds for these choices.
Update both backlog files, guides and shared-piece docs.
Full branch review and one fresh read of fixes. **READY FOR LANE P** with every state beside
its drawing at 390/1024, English/Spanish, light/dark. **READY TO LAND** after design review
and current-head checks. The owner lands it.
