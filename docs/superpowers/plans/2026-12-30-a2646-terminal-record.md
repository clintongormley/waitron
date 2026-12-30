# A2646 · Record a receipt refund already paid on a separate terminal

## Reuse search

Lane E, `dd5e7936a6` (`retry.log`, `reopen.log`) · Record and retry refused both second payouts. Reopen → View payments → Refund took €4 but refused €20 with €14 left (`bill-refunds.ts:972`). #7871 concerns bookings.

**Current design** · [Refund §4](../specs/2026-12-08-one-refund-window-design.md), frames `4-refund` and `8-closed-underpaid`, approved 8 December 2026 ([DESIGN](../../../DESIGN.md#current-drawings)).

**Pieces used** · Keep `terminal-step.ts`, A2446’s `terminal-notice.ts`, `give-back-result.ts` and bill-money’s `history.ts` and `balance.ts`. Keep the reread and failed reads unchanged (`give-back-dialog.ts:439`). A colleague can still refund afterwards.

## Receipt → Refund → Record

1. **After A2406 #7913.** Check repeats first. For `manualConfirmed`, verify the receipt’s original payment uses `MANUAL_PROVIDER` even if exhausted. Provider returns can clear `plan.manual` (`give-back-plan.ts:620`). `sentNow` = validated parts total minus the till’s saved `leftUnderWay` (required even at zero, includes `returned`).
2. **Confirmed terminal fallback.** A refund must be absent from `refundsSeen` (completed, or pending on another card). Also, `planWithRights` must refuse or parts, portions, `returned` or payout must differ. Still refuse pending refunds on this payment and full-invoice `invoice_correction.chain_unsound`. Preserve correction limits, `sale.rectify`, device, zones, clock, reason, advance, handover, reopened-bill and `sale.refund` or holder’s PIN checks.
3. **Payment refund only.** Follow `storeFoundRefunds`, share `receiptThenTip`, retain staff and approver. Call `insertRefundReservation` then `carryNewTenderRefund` in one transaction. Leave `reserveTenderRefund` and open corrections alone. Only here let `recordManualRefund` → `recordRefund` accept refunded cards and combined payouts above the charge. Cap each payout at the charge including tip. Mark payment and terminal report Refunded at or above it.
4. **Retry.** Under `ids.refund` hash normalised purpose, dishes, portions, card, amounts, extra, expected parts, `returned`, `leftUnderWay`, reason ID and note separately from normal refunds. Before `checkResend` and `outcomeOf`, reject changes and require refund authority unless `ownRepeatAdmitted` admits the original person. Show one completed refund without **Refund the rest**.

## Checks and limits

Fail first in `give-back.test.ts`. Prepare both presses together. Check history, filing, balance and `raiseExcessRefunds` after each (€34 card unless stated, figures in euros).

| Payouts | Filed | Total | Paid | Owing | Excess alert |
|---|---:|---:|---:|---:|---:|
| €20 twice | −20 | 14 | −6 | 20 | 6 |
| Same €4 dish twice | −4 | 30 | 26 | 4 | None |
| €34 then €20 | −34 | 0 | −20 | 20 | 20 |
| €34 card + €16 cash, €20 twice on card | −20 | 30 | 10 | 20 | 6 |
| €20 payment refund then €20 goodwill | None | 34 | −6 | 40 | 6 |
| €30 meal + €4 tip, €20 twice | −20 | 10 | −6 | 16 | 6 |

- First row reports €40. **Reopen** preserves the balance. Paying €20 settles at 14 / 14 / 0 without filing again. Otherwise day close leaves €20 unpaid. Last row’s second payout includes €16 plus €4 tip.
- Record €20 while €14 waits on SumUp. Record confirmed €10 despite a new €10 provider return. With an unseen refund, refuse during full-invoice checks then file on identical retry. Reject each changed detail. Exact replays after success write nothing.
- Preserve both €5 corrections, amounts at lines 2972 and 3714 and €4 for a dish after a €4 payment refund. With €30 open and €20 refunded, record €14 on another card. **File now** files −€20, leaving €14 owing. Check rights, reader misuse, no drawer or provider call, splits through till and wire, cap in `packages/payments/src/manual.test.ts`.

**Every `#separate-terminal` guide and landing note** · The fallback drops the second reduction even when it fits (€50 bill and €40 owing cases). Ask P whether the success tick needs to explain this and check negative Paid. No new screen or table.

**Also flag at landing** · Two €20 payouts on €34 trigger a €6 `bill.excess_refund` alert. Recording one payout twice looks identical, wrongly showing €20 owing. Lane L found no undo, only payment or leaving it unpaid. Staff lose the €4 tip without choosing to refund it.

Date the A2349 pointer. Keep the backlog for bill and tip windows and advances. Lane L checks money. After P passes, request owner landing.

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
