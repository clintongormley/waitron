# A2257 · Follow the bill’s money

## Reuse search

[Shared pieces](../../developers/shared-pieces.md) first, then `git grep` and `git show` on main (checked through `ce8ffb3d53`) and #6787 `1db00348bc`. Extend `paymentsList` over `readBillBalance` to replace Find’s `tipHistory`. Reprints omit returned payments. Reuse `TipRefund`’s sequential payouts, PIN, terminal and retry. Both `payouts` and `refundPayment` currently limit cards by source share.

**Current design** · [Refunds §4](../../../DESIGN.md#current-drawings) frames 1/4/5/7 (8 Dec), Overpaid §13 (20 Dec). Lane F `questions.md`, 22 Dec 10:10, owner “Yes, build it (Recommended)” for `receipts/a2257/` returned, kept, waiting (390), overpaid (1024), English light. These supersede 20 Dec frames 3–5’s history, totals and paired refund buttons. Lane P read 3 §5 covers mixed and open.

**Pieces used** · `bill-payments-list.ts`, `bill-pay-dialog-styles.ts`, `wt-menu-row.ts`, `wt-icon.ts`, `bill-total-pair.ts`, `date-time.ts` (venue `formatRecentMinute`, `formatBusinessDate`), `money-format.ts`. Retain `wt-step-sheet.ts`, `first-read-notice.ts`, `wt-button.ts`, `wt-form-actions.ts` refusals, `supervisor-override-dialog.ts`, `give-back-steps.ts` and `give-back-result.ts`.

## Timeline and totals

The watcher cleared these tasks on 22 December at 10:58 and assigned the single Refund button to Lane H at 11:44. Build on #6787 and land after Lane E’s one Pay. Lane H’s A2256 owns the choice and the limits, including changes to bill-refunds.ts and tender-refund-reservation.ts. Keep the existing refund actions and amounts here.

- [ ] **Timeline.** Extend `BillBalance` and till `api/payments-api.ts`. Share `keptTipShares` and Find’s name lookup for `requestedBy` and `keptBy`. Combine Keep shares by bill, keeper and `keptAt`. Interleave payments, Keeps and `refundsOfPayments` oldest first by outcome time, creation while waiting, stable ties. Show day, time and person on every row. Each refund ID shows its destination and reversal once. Refresh on pending so the waiting row appears immediately.
- [ ] **Till tests first.** `till-find-bill-screen.test.ts` “€50 less €4 shows €46 Paid”, “waiting preserves €15 Paid and €5 Tip”. `bill-pay-dialog.test.ts` “mixed rows add to Paid”. Sum received applied + held + tip less completed refunds. Returns negative. Keep, waiting and failed amounts in words only. Show ordinary tip on payment, unnamed Tip through zero and reserved separately. For all views, +€12 and +€3 with €5 kept or waiting show Total €10, Paid €15, Tip €5. Waiting reserves €5. A completed −€5 leaves Paid €10 and Tip €0. Ordinary tips stay on their payment. Preserve settlement arithmetic.
- [ ] `till-app-pay-for-items.test.ts` “View payments opens before any refund” on table and Counter. Lift `bill-money-notice.ts`’s completed-refund gate. `till-app-find-bill.test.ts` “closed bill keeps fully refunded rows” via `found-bill-opening.ts` → `till-ticket-view.ts` outside the receipt. Use the approved Find menu row in `paymentsList` everywhere including #6787’s Tip and Overpaid details. Count only payments in existing payment numbers. Retain machine, operation number, advance ticket, Taken off on, last check, limit, Check again, count as paid and restored Record. Preserve each row’s refund and acknowledgment targets when inserting history rows.

Run named suites red then green via `pnpm --filter @waitron/<package> exec vitest run src/<file>`. Update all languages and guides including Galician, both component docs and PR `Design rule change:`. Preserve fiscal invariants. Run unchanged `write-path.e2e.test.ts` and `inmutabilidad.test.ts`, two Claude run-it reviews and fresh read of fixes. Three-hour budget per PR, confirm scope before starting. Lane P checks EN/ES 390/1024 both themes before landing request. **Owner lands.**

Land-check:
product: 300-500
tests: 200-350
files:
- apps/server/src/bill-balance.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/kept-tip-shares.ts
- apps/server/src/find-bill-transactions*
- apps/server/src/guide/*/table-service.md
- apps/till/src/api/payments-api.ts
- apps/till/src/screens/bill-money-notice*
- apps/till/src/screens/till-bill-refund.ts
- apps/till/src/screens/till-find-bill-screen*
- apps/till/src/screens/find-bill-row.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/till-ticket-view*
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/state/bill-payment.ts
- apps/till/src/widgets/bill-pay*
- apps/till/src/till-app-pay-for-items.test.ts
- apps/till/src/till-app-find-bill.test.ts
- apps/till/src/i18n/strings*
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/backlog*
