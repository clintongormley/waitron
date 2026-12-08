# Correct an overpayment with its own receipt

PR 3 of the [overpaid-bills plan](2026-12-03-f-overpaid-bills-simpler.md). The owner chose “A: build the correction (Recommended)”
on 8 December. [One refund window §§2.5–2.6, 6, 8.1 and 8.3](../specs/2026-12-08-one-refund-window-design.md)
govern this slice. [2 December §7](../specs/2026-12-02-overpaid-bills-simpler-design.md#7-money-paid-with-its-own-receipt-advances)
still supplies the open-bill example, tip order and the accountant’s open question. Staff settle from the bill or Finish.

**Refund and tip.** In Server’s `bill-payments-api.ts`, `bill-refunds.ts` and `bill-overpaid.ts`, apply §2.6 to the new advance paths.
`payment.take` covers card refunds, tips from cards and cash refunds of today’s cash. `sale.refund` covers cash back for card,
earlier-day cash and separately keyed refunds. Use `readVenueClock`, `businessDayBounds` and the payment’s receipt time.
Reuse `tender-refund-authorization.ts` for PIN only when needed and match it in the existing dialog. Keep device, zone and cash checks.
Refund-window PR 1 owns general permission changes. Tips use ordinary cards newest first, then advance cards newest first.

**Filing.** In `bill-advances.ts` and `advance-taken-off.ts` resolve the payment, actual invoice or its full-invoice replacement,
and any bill receipt that deducted it. For an open bill, correct just the advance by the amount settled. For tip, call
`recordCorrection` in the tip transaction. `fileCorrectionIn` requires money back.

**Issued-bill allocation, pending the owner.** A €4 refund on a €15 advance for a €21 meal puts the €6 bill receipt at €10
with €11 still deducted, then corrects the advance to €11. The bill owes €4 more. Record both at the original deduction’s rates.
A1885 credits whole advances first. If the owner chooses whole removal, replace this allocation and confirm the remaining
payment’s treatment. Hold this step for the owner’s answer and confirmation of the fiscal record shape and order.
For partial retention, review `partial-correction-breakdown.ts`, `restatement-lines.ts` and `correction-history.ts` together.
Use the net deduction in `correction-payments.ts`, `bill-advances.ts` and receipt rendering so repeat refunds and printed amounts agree.

**Recovery and delivery.** Reuse `give-back.ts` and `give-back-press.ts` for the advance’s sale-tender reservation and `invoice_correction_refunds` link.
Key replay to the bill request’s existing submission id and fingerprint. Use `tender-refund-sends.ts` and `invoice-correction-alerts.ts`
for the saved outcome. Preflight both amounts before sending. File both in one transaction and try issuance afterwards.
While filing waits, hold issuance. A failed refund discards the empty correction. Check the same approval in recovery and
Core’s `correction-approval.ts`, limited to the selected bill, advance and amount. Subtract moved tip from the principal in
`bill-advances.ts`, `tender-refund-balance.ts` and `find-bill-bills.ts`. Preserve original tenders. Ask the owner via the watcher
whether `corrective-delivery.ts` may use its default for a full invoice when the current control has no delivery choice (§7).
Coordinate with [ADVISER-ADVANCES 1b](2026-12-02-advance-full-invoice.md) and #5523.

**Current design and pieces.** [DESIGN.md](../../../DESIGN.md#current-drawings) lists 1-bill, 2-refund and 5a-finish
(2 December approval). Use amounts and actions in `bill-money-notice.ts`, the existing list and dialog in `till-bill-refund.ts`,
and Finish rows in `widgets/finish-overpaid-sheet.ts`. Prefer ordinary cash then cards. Recommend choosing the advance only
when no ordinary payment is eligible, using the existing amount and refund destination without a selectable advance row.
Watcher to confirm. Remove the receipt detour and `bill_refund.excess_on_advance`. Frames 4 and 5’s row stays with PR 5.

**Edits and checks.** Before disabling `refuseBelowAdvances` and retiring `bill.below_advances`, return `left_open` in
`close-of-day.ts` before pricing writes. Trace edits, transfers, discounts and set-menu release with `rg 'refuseBelowAdvances|bill.below_advances'`.
Use `advance-final.test.ts` for the close change and `advance-corrections.test.ts` for a no-filing edit, a €4 correction on the
€15 payment of an €11 open meal. Pin the outcome §8.3 asks for through PR 3’s existing route: “An advance refunded through
frame 4 corrects the bill's receipt and the advance's, once each.” `bill-refunds.card.test.ts` covers lost or failed replies,
replay, and PIN for staff with and without the cash permission across the trading-day boundary. `bill-overpaid.test.ts`
owns tip ordering, transaction and no payout or second refund of the tip as principal. `till-app-bill-payments.test.ts`
and `till-app-parties-closing.test.ts` cover the existing actions. Use DB’s
`bill-payments.test.ts` to pin the narrow advance exception in `triggers/core.sql` and the refund floor. Rebuild core’s baseline
and name the venue reset. Run schema guards, golden huella and immutability tests unedited. H2’s protected filing code stays outside the change.

Estimate about 600 product and 400 test lines, plus generated baseline. The accountant still needs to confirm correcting an
advance for a tip with no refund. Claude reviews the plan before watcher clearance. Two Claude run-it reviews follow the build. The owner lands the PR.
