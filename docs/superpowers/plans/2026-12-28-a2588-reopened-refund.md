# A2588 · Refund the full price after Reopen bill

The watcher cleared the build on 30 December at 10:04 after #7871, following lane L’s six changes to the plan. At 12:27 the watcher limited replacement and changed-customer variants to rows of one test and at 13:47 raised the allowance to 620 added test lines. A2652 covers the emergency switch. Lane L reviews the change. The owner lands it.

Lane L returned all €38.50 on `8fdaeb9824` through Reopen bill by removing the three dishes and refunding each payment. The goal is to do this directly in Refund.

## Reuse search

`rg` for `billPayments`, `tenders`, `readRefundableTenders` and `rowsAddedBy` in the server, core and database, plus the 8 December refund plan.

- **Payments** · Lane K on `b11acbe607` (`receipts/a2588/{cash,methods}.log`) took €34.65 cash, removed the 10% discount and took €3.85 cash or by simulated reader. `keptCentsSql` counts both `bill_payments`. Only the first appears in `tenders`. `correction-payments.ts:164–175` reads receipt and advance rows alone. Refund offered €34.65 for dishes and goodwill. Previewing €38.50 cash gave HTTP 400 on amount.
- **Dishes** · Extend the window’s grouping of `readCorrectableLines` to include price increases and added dishes.
- **Current design** · Keep the 8 Dec owner-approved [Refund drawing](../../../DESIGN.md#current-drawings) (`4-refund`, [§4](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks)) and Refund method of 26–27 Dec.
- **Pieces used** · Keep `apps/till/src/widgets/give-back-form.ts` (panel, methods, amounts and buttons), `give-back-lines.ts` (dish choices and `formatMoney`) and `give-back-under-way.ts` (finish a split refund). No new controls or wording.

## One database exception

Lane L’s trigger (`receipts/reads/a2588-plan.md`, run 7) covers settled bills even if never reopened. Check whether Dashboard can start this refund before relying on `device`.

```sql
CREATE TRIGGER invoice_correction_refunds_require_sale_refund
BEFORE INSERT ON invoice_correction_refunds FOR EACH ROW
WHEN EXISTS (SELECT 1 FROM refunds WHERE id = NEW.tender_refund_id AND bill_payment_id IS NOT NULL)
BEGIN
  SELECT raise(abort, 'an invoice correction refund must name a sale refund')
  WHERE NOT EXISTS (
    SELECT 1 FROM refunds r
    JOIN bill_payments p ON p.id = r.bill_payment_id
    JOIN invoice_corrections c ON c.id = NEW.invoice_correction_id
    JOIN sales s ON s.id = c.original_sale_id AND s.working_order_id = p.working_order_id
    JOIN working_orders w ON w.id = p.working_order_id AND w.status = 'settled'
    WHERE r.id = NEW.tender_refund_id AND r.state = 'pending' AND r.tip_amount = 0 AND r.source = 'device'
      AND c.state = 'open' AND c.source = 'device'
      AND p.state = 'received' AND p.held = 0 AND p.method IN ('cash', 'card')
      AND NOT EXISTS (SELECT 1 FROM bill_reopenings b WHERE b.working_order_id = w.id AND b.closed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM tenders t WHERE t.bill_payment_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM bill_advances a WHERE a.bill_payment_id = p.id));
END
```

## One PR · Watch each test fail, then pass

- [ ] **Same bill only.** Keep settled tenders closed. Test each row separately. Allow receipt refunds and later cash or card on the same bill with or without a past reopening. Refuse another bill, unsettled bill, any direct payment while reopened, payment already on a receipt, advance, hold, unreceived payment, other method, non-pending refund, tip, non-open correction and non-device source on either row. Verify SQL admits €3.85 twice. Enforce amounts in the server.
- [ ] **Venue reset first in the PR.** Rebuild once with `pnpm --filter @waitron/server migration-baseline rebuild --set core`. Never merge generated files by hand.
- [ ] **Cash €38.50 or original reader €3.85 then cash €34.65** for dishes and goodwill. Reuse `reopenedWithTenOff`, `giveBackBody` and simulator. In `readCorrectionPayments` and `paymentMoneyLeft`, count remaining meal amounts before advances via `netOfRefunds` and `billCardRefundRemaining`. Offer later payments only for corrections in read, preview and write. Exclude extras, plain refunds and cancellation-only payouts.
- [ ] **Money left.** Never reopened, €38.50 paid, €10 returned at the card company then paid again → offer €38.50, up from €28.50. €1 already returned from €3.85 → €37.50 maximum, then €0 kept and €1 owed until corrected. Two later €3.50 payments plus one €1 tip → one −€7 R5, €38.50 kept. Test Keep as tip leaves €0 refundable from that payment.
- [ ] **Deposit.** In `completedRefundSales` and `checkLegFileable` count the later refund against the bill’s own sale. Test €36 deposit with its own receipt, €2.50 balance, then €20 Paella added and paid after reopening. Refund €20 by cash and by card → one −€20 R5, nothing owed, €2.50 kept apart from the deposit.
- [ ] **Lemonade alone €3.50 and added dessert alone.** Group `readCorrectableLines` increases in the window via `familyOf`/`namedFor` and `allocatePicked`. Match source dish (`dishLinesOfRows`), product and VAT. Show €20, €15 and €3.50 once each and unmatched additions separately. Map allocated rows to selected dishes on replay too. Taking off Lemonade leaves €35 kept and refundable after one −€3.50 R5.
- [ ] **Retry pays once.** Resolve bill payment ID within receipt for permission, reservation, status and retry. Replay by payment and submission. Keep links without tenders in `readCorrectionLegsOf` and `refundIdsOn`. Match capture by provider and reference. Check `paymentReturned` before cash substitution. Test pending, decline, duplicate submission and split resume. While the correction is open, block direct bill refunds and a second €3.85 by either route.
- [ ] **Reprint and reports.** Exclude correction refunds from direct deductions in `readReceivedPayments` and `keptCentsSql`. After €3.85 goodwill from either payment, Reopen bill, close and Print → no further filing, €34.65 kept and printed total, both €34.65 and €3.85 listed as payments. Include the later refund on a full invoice made from the receipt and in the accountant’s list if filing failed.
- [ ] **One correction per refund, even when split.** Keep core allocation, VAT limits and original plus prior corrections check (`record-correction.ts:370–382`). Reject €38.51. Return €38.50 → −€38.50, zero kept and owed. Check R5 for receipts (whole by differences, part by substitution). Refunding a full invoice in full gives one R1 by differences, against the R4 replacement if issued after refusal. After a customer change only the new customer gets the R1. Sum original, reopening and refund with `filedInvoiceOf` for zero base and tax per rate (€35 at 10%, €3.50 at 21%). Run schema guards and unchanged fiscal write-path and immutability tests. Leave fiscal writer, chain, `verifactu_records` and append-only triggers untouched.

The watcher cleared four fixes at 16:44 on 30 December. Check a stale cash refund after a replacement payment, a terminal return already made and repeated, the invoice number on the slip and a completed card refund repeated after reopening. Lane N reads those changes.

The watcher cleared the existing excess refund alert at 17:01 on 30 December. When another till has already returned €1 of a later €3.85 payment and the terminal returns €3.85, the alert must report €1. Lane N reads the final changes.

Land-check:
product: 280-560
tests: 210-730
files:
- docs/superpowers/plans/2026-12-28-a2588-reopened-refund.md
- apps/server/src/reopened-discount-item-card.test.ts
- apps/server/src/accountant-export.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/receipt-payments.ts
- apps/server/src/sale-payments.ts
- apps/server/src/correction-payments.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/give-back-read.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back-press.ts
- apps/server/src/give-back.ts
- apps/server/src/invoice-correction-cash.ts
- apps/server/src/invoice-correction-legs.ts
- apps/server/src/bill-payment-money.ts
- apps/server/src/tender-refund-receipt.ts
- apps/server/src/tender-refund-api.ts
- apps/server/src/tender-refund-authorization.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-types.ts
- apps/server/src/tender-refunds.ts
- apps/server/src/trading-day.ts
- packages/db/src/schema/invoice-corrections.test.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
