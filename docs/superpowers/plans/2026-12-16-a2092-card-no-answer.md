# A2092 · A card payment with no answer

**21 December update.** Lane P’s `2026-12-16-card-no-answer/NOTES.md` line 3
records the owner’s “Yes, build it” on 17 December at 09:39 for A2093 frames
10–14 and 20–23. This settles the earlier references to waiting for approval.

## Reuse search

- `git diff 482dde1058f6 7b4f2114ee` (main merge base to #6178). Restart on main.
  Test each lost reply and provider failure from `till-app-find-bill-pay.test.ts` once
  where it arises. Keep till cases for distinct responses, stale balances and item moves.
  Leave #6178’s blanket block and charge resends out. Replace any resend on main with a lookup.
- Searched apps, packages and docs for `resolvePending`, `pendingCard`, Check again and A764.
  Reuse `settleFromProviderRow` and provider reads.
  Stripe’s scheduled and manager checks can cancel (`packages/payments-stripe/src/provider.ts:465`).
  Use `retrievePaymentIntent` directly for Check again. Leave both existing paths separate.
  Keep cash-up and Overpaid refunds unchanged.

## Current design

- [Owner approvals](../../../DESIGN.md#current-drawings) in 2026 · till ba–bd §§7.7–7.11
  (26 Nov), A1945 P0–P2/C3–C4 Task 0 (9 Dec), Overpaid 1-bill §12 (2 Dec, single list 7 Dec).
- [Spec](../specs/2026-12-16-a2092-card-no-answer.md) · Lane E records approval of A2091
  1/3/5/6/7 on 16 Dec, corrected at 18:17. Lane P’s `2026-12-16-card-no-answer/NOTES.md`
  proposes 10–14/20–23 for A2093, replacing 3/9/5 and dropping 1/1b/4b and countdowns.
  Retain 2/4/6/8 and, only at the reader, 7. Wait for A2093 before 3b and 4.

## Pieces used

- `apps/till/src/widgets/` · `{presented-pay,bill-pay,find-bill}-dialog.ts`, `bill-pay-form.ts`,
  `quiet-pay.ts` ways, tips and actions, `bill-payments-list.ts` rows, `card-waiting.ts` question,
  `recovery-refusal.ts` line, `{paid-screen,part-paid,give-back-result}.ts` results and `notice-strip.ts`.
- `packages/ui/src/components/wt-{share-list,button,top-bar,foot-button-bar}.ts`.
  `packages/shared/src/{date-time,money-format}.ts` supply `formatClockTime` and `formatMoney`.

Extend the pending row in `bill-payments-list.ts`. In 1, use it for Check again in Pay,
Paid, Part paid, Find a bill and Split equally. In 3b, add Count as paid and the last
check time there for the same screens.

Design rule change: Grey Cash and Other card machine only while the waiting card covers everything owed during collection.
Design rule change: Check again only asks for the result. It never sends a card payment.

## Build · estimated production / test lines including generated files

Five owner-landed PRs, three hours each. Claude reviewed the plan. The watcher cleared
1, 2 and 3a on 16 December at 19:35, excluding issuance at 19:52. Two run-it reviews led to the
  watcher’s 20:03 corrections below. Start each slice with failing cases.
App paths below start in `apps/server/src/` or `apps/till/src/`.

**16 December, 22:51 · watcher’s revised split.** Slice 1 ends at checking a lost reader
reply for a matching whole bill or selected dishes. The other reader paths, shared pending
rows on all five screens, permission tests and guides move to the start of slice 2.
This changes the allocation below and in Pieces used. The owner lands each slice.
At 23:02 the watcher kept the scheduled SumUp check unchanged until the waiter’s choice
ships. A deliberate check leaves a missing checkout open. Once 15 minutes have passed,
the next scheduled check fails it if SumUp still has no record.
Repeated checks cannot resolve a submission the box never received.

1. **Check again · 350 / 410.** Extend payments, SumUp and Stripe `src/provider.ts`,
   `card-follow-up.ts` and `bill-payments-api.ts`. Check one authorised bill and submission,
   including `apps/server/src/pay-for-items.ts`’s `earlierItemsBill`. Wire `apps/till/src/api/payments-api.ts` and
   `state/{presented-reader,found-bill-pay,bill-payment-results}.ts`.
   Replace reader resends in `state/presented-tender.ts`, `bill-pay-dialog.ts`,
   `bill-pay-confirmation.ts`, `quiet-pay.ts` and `presented-pay-dialog.ts`. Preserve other tenders.
   `bill-payments-api.test.ts` covers missing submissions and lost readers without charging.
   `packages/payments-sumup/src/resolve-pending.test.ts` and
   `packages/payments-stripe/src/provider-unknown.test.ts` distinguish confirmed failure
   from uncertainty. Keep missing SumUp bill cards and their references
   for checks beyond 15 minutes. A missing submission stays unknown. Create nothing.
2. **Pay the rest · 260 / 320.** Reuse `bill-payment-rows.ts` reservations and `bill-balance.ts`.
   Change only the till where limits hold. In `bill-payments.card.test.ts` hold €20 of €35,
   take €15 cash and refuse €35 by cash or card on another till. In Stripe’s provider
   test and prevent a busy reader error cancelling another payment.
   `widgets/bill-pay-dialog.test.ts` checks all methods and the line above Take another.
3a. **Whole bill on the box · 390 / 330.** Store choice, actor, time and last check in
   `packages/db/src/schema/bill-payments.ts`. Rebuild core and disclose reset. In `bill-reader-payment.ts` and `bill-payments.ts`,
   enforce limits from dispatch and `payment.take`. Request Stop before replacement only
   for an identifiable checkout in the provider. Otherwise report Stop unavailable. Recheck
   in the transaction. Keep both choices pending for `bill-payments-loop.ts`. Adjust
   `bill-payment-rows.ts` reservations and `bill-payment-settlement.ts` so replacements free
   the hold and counted cards reduce only the balance. Hold issuance and any guard solely for it until the owner answers A2093.
   Exclude replaced holds from the pending check when real payments cover the bill.
   Keep the order placed until funds cover it. Never reverse settlement.
   In `party-close.ts`, pass coverage by received funds plus counted cards to `billOwes`.
   A covered placed bill lets the party leave without recording an unpaid departure.
   Check covered and short bills in both callers there (`finishTable`, `readFamilyOwing`),
   `meal-end.ts` (`endMeal`), `unpaid-departure.ts` (`recordUnpaidDeparture`) and
   `close-without-paying.ts` (`prepareCloseWithoutPaying`). Keep Defer and Reopen locked.
   Test late and competing answers, overnight totals, Overpaid and notice clearance in
   `bill-payments-loop.test.ts`, `bill-payments.cash-up.test.ts` and `box-staff-notices.test.ts`
   alongside the notice rule in `box-staff-notices.ts`.
3b. **Choices on the till · 220 / 160.** Wire the shared row, `apps/server/src/find-bill-bills.ts` and
   `i18n/{staff-notices,strings}.ts`. Test both choices in `till-app-find-bill-pay.test.ts`.
   Only if confirmed, reuse `issueUnpaidInvoice` in `apps/server/src/working-order-invoice.ts`
   for coverage including counted cards. Check one receipt and collection on that same sale.
4. **Parts · 380 / 390.** Refresh each card’s choice with `state/pending-card-watch.ts`.
   Adjust `apps/server/src/working-order-edit-state.ts` and `apps/server/src/pay-for-items.ts` for the dishes’ own bill.
   `pay-for-items.card.test.ts`, `till-app-pay-for-items.test.ts` and
   `widgets/bill-pay-dialog.split-equally.test.ts` check no duplicate move and €60 left.

Reuse fiscal issuance unchanged. No automatic refunds for these choices.
Update both backlog files, guides and shared-piece docs.
Two run-it reviews per branch and one fresh read of fixes. **READY FOR LANE P** with every state beside
its drawing at 390/1024, English/Spanish, light/dark. **READY TO LAND** after design review
and current-head checks. The owner lands it.

### 3a dispatch timing · watcher clearance 20 December 14:44, lane E questions

Save the send time on the provider payment when Stripe claims the intent or SumUp
starts the checkout. Refresh it before SumUp retries without affiliate details.
Check delayed intent creation, retry and the hold at 119 seconds. Rebuild both
starting migrations. The owner lands this slice.

On 20 December at 17:11 the watcher moved late-answer notices and their clearance
tests to 3b with the till wording. Use the device-specific notice path so only
devices allowed in the zone receive bill details.

At 17:27 on 20 December the watcher cleared one choice at a time per payment
while the box requests Stop and checks the result, without holding the database
transaction during either call. Keep timing from dispatch. While the replacement
is owed and the reader has no answer, keep the unpaid departure refusals.
A later decline after Finish leaves the party closed. Collect through Find a bill in 3b.

Land-check:
product: 350-430
tests: 300-375
files:
- apps/server/src/bill-payment*.ts
- apps/server/src/bill-reader-payment*.ts
- apps/server/src/party-close*.ts
- apps/server/src/meal-end*.ts
- apps/server/src/unpaid-departure*.ts
- apps/server/src/close-without-paying*.ts
- apps/server/src/box-staff-notices*.ts
- packages/db/src/schema/bill-payments.ts
- packages/db/drizzle/**
- packages/payments/src/schema/payments.ts
- packages/payments/src/store.ts
- packages/payments/drizzle/**
- scripts/migration-baseline-epoch.json
- packages/payments-stripe/src/provider*.ts
- packages/payments-sumup/src/provider*.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-16-a2092-card-no-answer.md

### 3b · Till choices and notices · 21 December

The watcher cleared receipt delivery refusal on 20 December at 19:50 and both
choices on reopening through Find a bill on 21 December at 00:39, with about
600 lines each of product code and tests. The owner lands this payment change.

On 21 December at 00:50 the watcher assigned the warning and result layouts
in frames 10–14 and the late-answer screens to 3c, before parts. Lane P reviews
the choices in 3b and the full set in 3c.

On 21 December at 09:20 the watcher relayed the owner’s change to the delivery rule.
Count as paid still works when delivery fails. The dashboard shows the undelivered receipt alert.

The second design review added the tipped replacement charge and Spanish phone layout checks. The branch adds 634 product lines, 706 test lines and 7 lines of test support.

Land-check:
product: 450-634
tests: 350-713
files:
- apps/server/src/alert-sources.ts
- apps/server/src/alert-sources.invoice-delivery.test.ts
- apps/server/src/receipt-undelivered.test.ts
- apps/server/src/bill-payments*.ts
- apps/server/src/boot.ts
- apps/server/src/box-staff-notices.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/find-bill-types.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/meal-end.ts
- apps/server/src/party-close.ts
- apps/server/src/testing/bill-venue.ts
- apps/till/src/api/*client*.ts
- apps/till/src/api/*-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/i18n/**
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/find-bill-sheets.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/state/bill-payment-results.ts
- apps/till/src/state/counter-owed.ts
- apps/till/src/state/pending-card-watch.ts
- apps/till/src/state/presented-reader.ts
- apps/till/src/till-app-*.test.ts
- apps/till/src/till-pay-views.ts
- apps/till/src/widgets/*pay*.ts
- apps/till/src/widgets/part-paid.ts
- docs/backlog.md
- docs/backlog/payments.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/operations/payments.md
- docs/superpowers/plans/2026-12-16-a2092-card-no-answer.md
- scripts/staff-notice-codes.test.ts

### 3c · Card results and late answers · 21 December

**Reuse search.** Searched for `pendingRows`, `countedPaid`, `receiptLine`,
`settlementForPaidBill`, `readFindBill` and `card.not_charged`. Keep the
[Current drawings](../../../DESIGN.md#current-drawings) for Pay and Paid,
with Lane P’s `2026-12-16-card-no-answer/` frames 10–14 (owner, 17 December at 09:39, NOTES.md line 3).

**Watcher clearance, 21 December 07:18 and 07:20.** Keep one PR. If no
draft is open by 09:29, take frame 14 (the Find a bill reply and all reopening
routes including Counter) into 3c-2 with its own Land-check. Continue 10–13.

- Keep `bill_pay.late_not_charged` for the live decline. On reopening use
  `staff_notice.card.not_charged` so the tip is separate from the debt.
- Use `bill_pay.counted_pending` for a counted card awaiting confirmation.
- Use `bill_pay.last_checked` for the last check time.
- Use `bill_pay.recheck` for the action on the result.
- Use `bill_pay.late_received` for a late charge.
- Use the `paid-screen.ts` result slot instead of the tick.
- Use `receiptLine` for the receipt status.

Frame 12 adds “The earlier card of {amount} has no answer yet.” Update the
table service guides for checking after cash and collecting a late decline.
Put the result check and refresh in `pending-card-watch.ts`.

**Scope.** Include direct
Counter and the shared Pay row. Count the five local frame 10 edits in the
estimate. Leave the part choices in 4. Lane P checks 10–14 at 390 and 1024
in English and Spanish, both themes. The owner lands this payment change.

- Show the red warning with tip above replacement actions unless a newer refusal
  takes priority. Use the settlement document’s Paid view for first display and
  reopening. Reuse its receipt status and `pendingRows()`. Keep the pending card
  separate from received money. Leave Counter handover and release rules unchanged.
- Give the visible result its own balance and Check again for the original card
  after Pay closes. Extend the pending watch to reread while that result is open.
  Stop on close. A counted card becomes confirmed or leaves a balance to collect
  in Find a bill. After cash, clear the unanswered row on decline or show the
  existing Overpaid view on a late charge.
- Watcher, 06:39 on 21 December. Carry one optional failed card amount from
  `readFindBill` through collection, table Pay and Counter reopening. Share
  the failed counted-card condition with `box-staff-notices.ts:356`. Show the
  original amount including tip separately from the remaining debt while the
  bill still owes money. Keep the list, payment and receipt behaviour unchanged.
  No second balance read on opening.

**Tests first.** In `bill-payments.card.test.ts` distinguish a failed counted
card with tip from an ordinary or replaced decline at equal debt. Check partial
and final collection. Till Find a bill tests cover the warning on collection
and reopening after €80 paid and €40 failed on table and Counter. Bill payment
and Counter tests cover warning priority, the pending receipt, a check after
cash without charging again and late answers including an unprompted refresh.

Design rule change: Paid shows no tick while a card counted as paid awaits an answer.

### 3c-1 · Frames 10–13

The watcher split the work on 21 December at 09:47 and confirmed it at 15:39.
Keep the replacement warning, receipt and live answers here.

Land-check:
product: 280-380
tests: 150-250
files:
- apps/server/src/guide/*/table-service.md
- apps/till/src/state/pending-card-watch.ts
- apps/till/src/till-app-counter-*.test.ts
- apps/till/src/widgets/tender-pay-pending.ts
- docs/superpowers/specs/2026-12-16-a2092-card-no-answer.md
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/pay*.ts
- apps/till/src/screens/settlement-document-view.ts
- apps/till/src/state/bill-payment-results.ts
- apps/till/src/state/paid-settlement.ts
- apps/till/src/state/till-app-types.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/till-app-find-bill-pay.test.ts
- apps/till/src/widgets/bill-pay*.ts
- apps/till/src/widgets/find-bill-dialog.ts
- apps/till/src/widgets/paid-screen.ts
- apps/till/src/widgets/settlement-document-dialog.ts
- docs/backlog.md
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-16-a2092-card-no-answer.md

### 3c-2 · Frame 14

Show the declined card and remaining debt when you reopen the bill.

Land-check:
product: 60-80
tests: 90-110
files:
- apps/server/src/guide/*/table-service.md
- apps/server/src/box-staff-notices.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/screens/found-bill-reopen.ts
- apps/till/src/state/counter-owed.ts
- apps/till/src/state/table-pay-quote.ts
- apps/till/src/till-app-find-bill.test.ts
- apps/till/src/till-app-counter-*.test.ts
- apps/till/src/widgets/tender-pay-pending.ts
- apps/server/src/bill-payments.card.test.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/find-bill-types.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/till-app-find-bill-pay.test.ts
- apps/till/src/till-pay-views.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-16-a2092-card-no-answer.md
