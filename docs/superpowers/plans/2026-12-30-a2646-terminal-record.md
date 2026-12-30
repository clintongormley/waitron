# A2646 · Record a receipt refund already paid on a separate terminal

## Reuse search

- Lane E, `dd5e7936a6` (`retry.log`, `reopen.log`) · Record and retry refused the second €20 and repeated €4 dish. Reopen → View payments → Refund recorded €4 but refused €20 with €14 left. `mayLeaveOwing` keeps that limit (`bill-refunds.ts:972`). #7871 concerns bookings.
- Keep A2446’s notice and the reread at `give-back-dialog.ts:439`. Keep failed reads unchanged. A colleague can still refund after a successful read.
- Follow `storeFoundRefunds` in `found-refunds.ts` for payouts without a correction. Share `receiptThenTip` and retain staff and approver.

**Current design** · [Refund §4](../specs/2026-12-08-one-refund-window-design.md), frames `4-refund` and `8-closed-underpaid`, approved 8 December 2026 ([DESIGN](../../../DESIGN.md#current-drawings)).

**Pieces used** · Keep `terminal-step.ts`, `terminal-notice.ts`, `give-back-result.ts` and bill-money’s `history.ts` and `balance.ts`. Usual success, balance on the bill.

## Receipt → Refund → Record

1. **A2406 first.** Only refunds found at the provider reduce the payout. Require the till’s saved `leftUnderWay` on every `manualConfirmed` press, even zero. Validate the parts. The shown payout (`sentNow`) is their sum minus that field, which includes the provider return.
2. **Check repeats first.** Use the fallback only for a confirmed hand-keyed card when both conditions hold. A completed refund is missing from `refundsSeen`, and `planWithRights` either refuses the press (including changed parts or portions) or would pay a different amount. Keep normal correction limits and `sale.rectify`. Verify this receipt’s original hand-keyed payment even if exhausted, device, zones, clock, reason and `sale.refund` or a holder’s PIN. Keep advance, pending refund, handover and reopened-bill checks.
3. **Record only the payment refund.** Make no correction. In one transaction call `insertRefundReservation` then `carryNewTenderRefund`. Leave `reserveTenderRefund` and any open correction alone. Only on this path through `recordManualRefund`, let `recordRefund` accept an already refunded card and a combined total above the charge. Cap each payout at the original charge including tip. Mark payment and terminal report Refunded at or above it.
4. **Retry.** Under `ids.refund` save a distinct hash of the normalised press including dishes, portions, card, amounts, `leftUnderWay`, reason ID and note. Before `checkResend` and `outcomeOf`, reject changed details and require refund authority unless `ownRepeatAdmitted` allows the original person. On first press and retry show one completed refund without **Refund the rest**.

## Checks and limits

- Fail first in `give-back.test.ts` with both presses prepared together. Two €20 payouts on €34 leave one correction, Total €14, Paid −€6, Still to pay €20. Check history, €40 reported and €6 alerted by `raiseExcessRefunds`. Cover €34 then €20, €34 card plus €16 cash (record all €20), and later filing of an open correction.
- Twice the same €4 dish leaves €4 owing without an excess alert. After a €4 payment-only refund, a confirmed €4 dish still pays €4. Keep both €5 corrections and amounts at lines 2972 and 3714. Check retries, changed details, permission, reader misuse, no drawer or provider call, one tip split and split amounts through till and wire. Test the payout cap once in `packages/payments/src/manual.test.ts`.
- Update all `#separate-terminal` guides and date the A2349 pointer. Keep the backlog entry for payouts still at risk in the bill’s own Refund and tip windows and on advances. No new screen or table. Lane L checks the money and P the negative Paid amount. After P passes, request owner landing. Name both €20 payouts on €34 and the €6 `bill.excess_refund` alert in the landing note.

Land-check:
product: 130-230
tests: 160-270
files:
- apps/server/src/give-back*.ts
- apps/server/src/correction-payments.ts
- apps/server/src/found-refunds*.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/outside-payments-report*.ts
- apps/server/src/testing/advance-bills.ts
- apps/server/src/testing/full-invoice-give-back.ts
- apps/server/src/invoice-correction-api.test.ts
- apps/server/src/guide/*/table-service.md
- packages/payments/src/store.ts
- packages/payments/src/manual*.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/state/give-back*.ts
- apps/till/src/widgets/give-back-dialog*.ts
- apps/till/src/widgets/give-back-steps.ts
- scripts/give-back-wire.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-24-c-a2349-refund-two-tills.md
- docs/superpowers/plans/2026-12-30-a2646-terminal-record.md
