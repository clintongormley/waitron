# A2446 · One refund at a time on a receipt

## Reuse search

`rg` in apps and packages for `refundsSeen`, `refundIdsOn`, `manualConfirmed`, `terminalStep` and `attestRefundIn`. Extend [A2349](2026-12-24-c-a2349-refund-two-tills.md#limits) and reuse pending refunds, open correction requests and **Record confirmed outcome**. Corrections alone miss tips and overpayments. No new lock or timer.

**Case 2 survives A2397 by inspection.** `git show` on lane L’s `56ced0a71d`, plan §2 and `apps/server/src`. `day-close-reopened.ts:102–111` still sets money aside. `bill-refunds.ts:497–501,533–536,641–642` returns it against the payment. `correction-payments.ts:88–104` checks only sale IDs. See the €7 example in `give-back-overpaid-close.test.ts:1074–1135`.

## Current design

- [DESIGN.md](../../../DESIGN.md) Refunds, [§4](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks) frames `4-refund`, `4b–4c` (owner, 8 Dec). Dashboard closed bill, [A2313 PR 1b](2026-12-23-o-a2313-dashboard-corrections.md), `02`, `03a–03o` as listed (owner, 24 Dec). Check card payments keeps its existing layout, no separate drawing found.

## Pieces used

- `packages/ui/src/bill-money/terminal-step.ts` for confirmation and buttons, till `widgets/give-back-result.ts` for money and the red line, Dashboard `widgets/order-detail-dialog.ts` and `screens/payments-screen.ts` for Refund, list and PIN dialog.

## One PR · Lane F queue A2446

1. **Check the receipt.** Add this bill’s direct, nonfailed refunds of held payments to `refundIdsOn`, including payments absent from the receipt. Keep A2349’s advances, replay and own-part exceptions. New `terminal-refund.ts` checks active attempts even on fresh reads and before each competing write, including each reader part. After access checks, show on read and conflict (409) **“Ana is already refunding €5.00 on the separate terminal.”** Use the requester’s `displayName` and actual terminal total including tip.
2. **Reserve before instructions.** Save submission IDs in till `state/give-back.ts`. Reserve through existing Refund posts from `give-back-dialog.ts`, `give-back-under-way.ts`, `till-bill-refund.ts`, `find-tip-sheet.ts` and Dashboard `order-detail-dialog.ts`. In server `give-back.ts`, `tender-refunds.ts` and `bill-refunds.ts`, check rights/PIN, clock, amounts, dishes and stale reads. Commit the check, any correction request and linked pending manual refunds together. No drawer, external call or sale waits on the terminal.
3. **Keep split refunds together.** One card can cover a cancellation and correction (`give-back.test.ts:3004–3039`). Queue the core baseline rebuild. In `packages/db/src/schema/refunds.ts` and `packages/db/triggers/core.sql`, link later parts to the first by immutable `terminalPartOf`. Keep `refunds_pending_tender_key` on first rows. In `tender-refund-reservation.ts` and `invoice-corrections.ts`, allow only this press’s earlier parts, still subtracting them.
4. **Record or recover.** Match actor, IDs and contents. Complete the saved group once via `completeRefundReservation` without repricing. File after commit. Close, restart or lost reply preserves the attempt without repeating instructions. Back releases only on explicit confirmation nothing went out. In `payments-refunds-routes.ts` and `tender-refund-sends.ts`, reuse the PIN and note in **Check card payments** after stopping the original attempt and checking the terminal. Record paid groups locally. Only confirmed nonpayment fails the group and discards its own empty correction. Unknown stays pending.

## Named checks · fail first, then rerun each file

- Server `give-back.test.ts` “€5 terminal blocks cash, reader and terminal”, “same dish and €20 twice on €34”, “split €24.50 records once after restart”. Assert who, amount, zero competing payouts, one correction and another sale succeeds. `give-back-overpaid-close.test.ts` “€2 of €7 stops stale €2”, with fresh, failed and other-bill controls.
- `report-api.tender-refunds.test.ts` “abandoned, paid or unpaid”, `order-money-api.test.ts` “Dashboard races till”, DB `refunds.test.ts` “only siblings share a tender”. Till `give-back-dialog.test.ts`, `give-back-under-way.test.ts` and Dashboard `order-detail-dialog.test.ts`, `payments-screen.tender-refunds.test.ts` cover delayed Reserve, refusal, Back, lost Record and recovery. Update screen words and both guides in every language. Lane L reads before build, lane P checks pictures, owner lands.

```
Land-check:
product: 650-1000
tests: 420-740
files:
- apps/server/src/*refund*.ts
- apps/server/src/give-back*.ts
- apps/server/src/correction-payments.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-payments-api.ts
- apps/server/src/order-money-api*.ts
- apps/server/src/errors.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/guide/*/sales.md
- apps/till/src/*/*refund*.ts
- apps/till/src/*/give-back*.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/screens/find-tip-sheet.ts
- apps/dashboard/src/api/*-api.ts
- apps/dashboard/src/api/tender-refund-types.ts
- apps/dashboard/src/widgets/order-*.ts
- apps/dashboard/src/screens/payments-screen*.ts
- apps/*/src/i18n/*.ts
- apps/*/src/i18n/strings/*.ts
- packages/db/src/schema/refunds*.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/*
- packages/db/drizzle/meta/*
- scripts/migration-baseline-epoch.json
- scripts/give-back-wire.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-26-f-a2446-terminal-refund.md
```
