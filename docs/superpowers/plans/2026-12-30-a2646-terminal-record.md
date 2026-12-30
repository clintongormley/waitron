# A2646 · Record both refunds paid on a separate terminal

## Reuse search

- Lane E’s `receipts/a2646/retry.log` on `dd5e7936a6` shows HTTP 400 on both Record and retry (`amount` or `lineIds`). Both €5 records passed. Open #7871 (A2395) addresses bookings.
- Keep A2446’s warning and the reread at `give-back-dialog.ts:439`. Another refund stops the instructions. A failed read or a later refund slips through.
- Traced `mayLeaveOwing` in `bill-refunds.ts:972`. It keeps both limits (`tender-refund-reservation.ts:287–300`, `payments/src/store.ts:259–284`). Neither example leaves an overpayment to refund on reopening.

**Current design** · [Refund §4](../specs/2026-12-08-one-refund-window-design.md), frames `4-refund` and `8-closed-underpaid`, approved 8 December ([DESIGN](../../../DESIGN.md#current-drawings)).

**Pieces used** · Keep `terminal-step.ts`, `terminal-notice.ts`, `give-back-result.ts` and bill-money’s `history.ts` and `balance.ts`.

## Proposal for the watcher and lane L

1. In `give-back.ts`, check saved submissions first. Keep corrections that still fit. Only if a completed refund absent from `refundsSeen` took the amount or dish, record the confirmed payout without correcting anything. Send the preview’s `leftUnderWay` so the box records exactly what `sentNow` showed. Verify the original manual card, amount and dishes, device, zones, clock, reason and **Give cash refunds** (`sale.refund` or a holder’s PIN). Keep `sale.rectify` rules for corrections.
2. Reuse `insertRefundReservation` and completion in one transaction. Save staff, approver and the full payout. Extend `recordManualRefund` only here to mirror it in `payment_refunds` even beyond the charge. Keep ordinary limits. Show Refunded at or above the charge. Return one completed refund with nothing left to send. Match retries by submission ID and original details, keeping `ownRepeatAdmitted`. Reject changed details.
3. Fail first in `give-back.test.ts`. Two €20 payouts on €34 leave €14 invoiced, −€6 kept, €20 owing and a €6 excess alert. Twice the same €4 dish leaves €4 owing. Check history, €40 in the terminal report, unchanged retries, no drawer or card call, denied access, reader misuse and two valid €5 corrections. Test split amounts through `give-back-wire.test.ts`. No new screen or table.

Land-check:
product: 150-270
tests: 140-260
files:
- apps/server/src/give-back*.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/outside-payments-report*.ts
- packages/payments/src/manual*.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/state/give-back*.ts
- scripts/give-back-wire.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-24-c-a2349-refund-two-tills.md
- docs/superpowers/plans/2026-12-30-a2646-terminal-record.md
