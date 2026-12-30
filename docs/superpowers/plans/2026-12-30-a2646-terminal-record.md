# A2646 · Record a receipt refund already paid on a separate terminal

## Reuse search

- Lane E’s `receipts/a2646/retry.log` on `dd5e7936a6` shows HTTP 400 on both Record and retry (`amount` or `lineIds`). Both €5 records passed. Open #7871 (A2395) addresses bookings.
- Keep A2446’s warning and the reread at `give-back-dialog.ts:439`. Another refund stops the instructions. A failed read or a later refund slips through.
- Traced `mayLeaveOwing` in `bill-refunds.ts:972`. It keeps both limits (`tender-refund-reservation.ts:287–300`, `payments/src/store.ts:259–284`). In Lane E’s `reopen.log`, Reopen and a payment refund recorded €4 (€4 owing) but refused €20 with €14 left.

**Current design** · [Refund §4](../specs/2026-12-08-one-refund-window-design.md), frames `4-refund` and `8-closed-underpaid`, approved 8 December ([DESIGN](../../../DESIGN.md#current-drawings)).

**Pieces used** · Keep `terminal-step.ts`, `terminal-notice.ts`, `give-back-result.ts` and bill-money’s `history.ts` and `balance.ts`.

## Proposal for the watcher and lane L

1. In `give-back.ts`, check saved submissions first. Compare the press before and after the unseen refunds. Keep corrections that still fit. Only if a completed refund absent from `refundsSeen` took the amount or dish, record the confirmed payout without another correction, even if the colleague’s still awaits filing. Keep advance, pending payment and handover guards. Require the confirmed press to send the preview’s `leftUnderWay` so the box records exactly what `sentNow` showed. Verify the original manual card, amount and dishes, device, zones, clock, reason and **Give cash refunds** (`sale.refund` or a holder’s PIN). Keep `sale.rectify` rules for corrections.
2. Use `reserveTenderRefund` with `mayLeaveOwing` and complete in one transaction. Save staff, approver and the full payout. Extend `recordManualRefund` only here to mirror it in `payment_refunds` even beyond the charge. Relax the reservation and payment limits only for this shortfall, including an exhausted card. Keep ordinary limits. Show Refunded at or above the charge. Return one completed refund with nothing left to send. Before ordinary replay, match `ids.refund` and the saved fingerprint of the entire press, keeping `ownRepeatAdmitted`. Reject changed details.
3. Fail first in `give-back.test.ts`. Two €20 payouts on €34 leave €14 invoiced, −€6 kept, €20 owing and a €6 alert after `raiseExcessRefunds`. Test €34 then €20 and later filing of an open correction. Twice the same €4 dish leaves €4 owing. Check history, €40 in the terminal report, unchanged retries, no drawer or card call, denied access, reader misuse and two valid €5 corrections. On €34 card plus €16 cash the second €20 records all €20. Check the split in till and wire tests. Show the negative paid balance to P. Update all guides. Bill and tip windows stay separate. No new screen or table.

Land-check:
product: 190-330
tests: 180-310
files:
- apps/server/src/give-back*.ts
- apps/server/src/tender-refund-completion.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/guide/*/table-service.md
- packages/payments/src/store.ts
- apps/server/src/outside-payments-report*.ts
- packages/payments/src/manual*.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/state/give-back*.ts
- scripts/give-back-wire.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-24-c-a2349-refund-two-tills.md
- docs/superpowers/plans/2026-12-30-a2646-terminal-record.md
