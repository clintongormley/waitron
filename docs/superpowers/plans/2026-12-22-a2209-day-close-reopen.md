# A2209 · Day close and reopening an overpaid bill (#6787)

**The box will allow reopening. The till button and removing a printed discount come later in lane L’s 3-i-a and 3-i-b.** The watcher cleared this scope at 17:28 on 22 December 2026 after Claude’s review.

## Reuse search

`rg` in apps, packages and docs found two ways to reopen. The till’s `found-bill-reopen.ts:202` calls `splitAfterPrint`. It restores removable discounts but requires a placed bill and credits the whole invoice (`working-order-counter.ts:381`, `split-after-print.ts:142,571`). Use the in-place routes (`bill-reopen-api.ts:51,88`) for settled bills. Keep the split unchanged.

**Current design** · Lane F questions, 22 Dec 2026 17:04. Owner “no, dishes that were never sent get cancelled” and “no, it's fine to open it. it doesn't change what has been paid. maybe the waiter wants to remove an incorrect discount which will use the overpaid amount up”. Amend [§§6, 11 and 13](../specs/2026-12-02-overpaid-bills-simpler-design.md) with both quotes and date. Reuse 2 Dec 1-bill, 20 Dec Finish and [8 Dec §2.3](../specs/2026-12-08-one-refund-window-design.md).

**Pieces used** · `find-tip-sheet.ts`, `bill-money-notice.ts`, `wt-step-sheet.ts`, `wt-button.ts` busy state, `wt-form-actions.ts`, existing PIN, discount removal and delivery.

## Box changes

- [x] **Day close.** Today an unpaid table gets an invoice for sent dishes but keeps its basket (close-without-paying-api.test.ts:2487). In close-of-day.ts cancel that basket without kitchen work on every bill issued or settled, including exactly paid, discounted, overpaid and money with no sent lines. After the last refusal, reuse discardPartyDrafts for one bill in day-close-draft.ts, release its editor and record Day close as actor. Allow no person only for that marked discard in order-events.ts. Keep the basket on refusal or rollback. Flip close-of-day.test.ts:738,766 and bill-overpaid.test.ts:907 and test caller attribution, no kitchen job and pending money.
- [x] **Reopen.** Remove the undecided refusal from split-after-print-money.ts. Keep revision, earlier-day approval and payment and refund waits. Keep as tip is one write. Count remaining held money once in reopened-bill-money.ts. Return unused money against its payment. Let core.sql convert that share to a tip while reopened, preserving gross and refund limits. Keep Find’s Overpaid row while open. Limit undecidedCentsSql and every reader to the remaining excess after closing again.
- [ ] **Tests first.** In bill-overpaid add a dish to a reopened €40 bill paid €50. At €50 check one correction and VAT, no excess in Find, alerts or refunds. At €45 show €5 over until printed, then only €5 available. Check cash, card, Keep, a pending refund and a stale second till. Test the sum once and each caller’s own answer. Update all five table-service guides (English lines 222 and 1185), backlog and design. Rebuild baseline, run unchanged fiscal tests and two reviews. Owner lands.

**Watcher clarification, 22 December 18:00.** If the meal shrinks, include both the extra set aside and the reduction in the refund amount. Check one payment and two, cash and card, before and after printing. Keep while reopened must also work after a direct refund. Lane J covers Keep after closing again.

**Watcher clarification, 22 December 18:34.** Share one calculation of the money used after reopening across the balance, paper, refund limits, Find and alerts. Leave the original payment unchanged. Read the printed correction for cash and card, return €50 in one go and as €40 then €10, and check a meal refund followed by repayment.

**Leaves out** baskets alone without money, sibling baskets, previously printed or left-unpaid bills, automatic close of reopened bills, held dishes and unsent Counter lines. The last two already count in the total. No till changes in this amendment. Three hours, 200–350 product and 300–450 test lines added. The check below covers the whole PR.

Land-check:
product: 945-1095
tests: 1370-1520
files:
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/alert-sources.test.ts
- apps/server/src/alert-sources.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-overpaid.test.ts
- apps/server/src/bill-overpaid.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-payments.ts
- apps/server/src/bill-reader-payment.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/bill-reopen-close.ts
- apps/server/src/bill-reopen-settle.test.ts
- apps/server/src/close-of-day-job.test.ts
- apps/server/src/close-of-day.test.ts
- apps/server/src/close-of-day.ts
- apps/server/src/close-without-paying-api.test.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/daily-sales-figures.ts
- apps/server/src/day-close-draft.ts
- apps/server/src/order-drafts.ts
- apps/server/src/find-bill-bills.ts
- apps/server/src/find-bill-transactions.ts
- apps/server/src/find-bill-types.ts
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/server/src/old-box-data-since.ts
- apps/server/src/orders-detail.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/payment-slip-print.test.ts
- apps/server/src/payment-slip-print.ts
- apps/server/src/payments-api.stuck.test.ts
- apps/server/src/payments-resolution-routes.ts
- apps/server/src/personal-data-actions.coverage.test.ts
- apps/server/src/personal-data-actions.ts
- apps/server/src/receipt-payments.ts
- apps/server/src/receipt-undelivered.test.ts
- apps/server/src/sale-payments.ts
- apps/server/src/refund-parent.ts
- apps/server/src/reopened-bill-money.ts
- apps/server/src/report-api.overpaid.test.ts
- apps/server/src/split-after-print-money.ts
- apps/server/src/tender-refund-balance.ts
- apps/server/src/testing/bill-venue.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill-gl.ts
- apps/till/src/i18n/strings/find-bill.ts
- apps/till/src/screens/bill-money-notice.test.ts
- apps/till/src/screens/bill-money-notice.ts
- apps/till/src/screens/find-bill-row.ts
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/screens/till-find-bill-screen.ts
- docs/backlog.md
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-21-a2209-keep-tip.md
- docs/superpowers/plans/2026-12-22-a2209-day-close-reopen.md
- docs/superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- packages/db/src/index.ts
- packages/db/src/schema/bill-payments.test.ts
- packages/db/src/schema/bill-payments.ts
- packages/db/src/schema/order-events.test.ts
- packages/db/src/schema/order-events.ts
- packages/db/src/waiter-floats.test.ts
- packages/db/src/waiter-floats.ts
- packages/db/triggers/core.sql
- packages/reporting/src/cash-up-tender-refunds.test.ts
- packages/reporting/src/cash-up.ts
- scripts/migration-baseline-epoch.json
