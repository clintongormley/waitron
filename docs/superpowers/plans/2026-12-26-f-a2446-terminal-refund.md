# A2446 · One refund at a time on a receipt

## Reuse search

`rg` in apps and packages for `refundsSeen`, `refundIdsOn`, `manualConfirmed`, `terminalStep` and `attestRefundIn`. Extend [A2349](2026-12-24-c-a2349-refund-two-tills.md#limits) and reuse pending refunds, open correction requests and **Record confirmed outcome**. Corrections alone miss tips and overpayments. No new lock or timer.

**Case 2 survives A2397 by inspection.** `git show` on lane L’s `56ced0a71d`, plan §2 and `apps/server/src`. `day-close-reopened.ts:102–111` still sets money aside. `bill-refunds.ts:497–501,533–536,641–642` returns it against the payment. `correction-payments.ts:88–104` checks only sale IDs. See the €7 example in `give-back-overpaid-close.test.ts:1074–1135`.

## Current design

- [DESIGN.md](../../../DESIGN.md) Refunds, [§4](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks) frames `4-refund`, `4b–4c` (owner, 8 Dec). Dashboard closed bill, [A2313 PR 1b](2026-12-23-o-a2313-dashboard-corrections.md), `02`, `03a–03o` as listed (owner, 24 Dec). Check card payments keeps its existing layout, no separate drawing found.

## Pieces used

- `packages/ui/src/bill-money/terminal-step.ts` for confirmation and buttons, till `widgets/give-back-result.ts` for money and the red line, Dashboard `widgets/order-detail-dialog.ts` and `screens/payments-screen.ts` for Refund, list and PIN dialog.

## One PR · Lane F queue A2446

1. **On main, reproduce both cases first.** Repeat case 2 on A2397 PR 2 before landing. The €7 example sets up the bill only. Add direct nonfailed refunds of this bill’s held payments to `refundIdsOn`, including payments absent from the receipt. Preserve A2349’s advances, replay and own-part exceptions.
2. **Reserve only on settled receipts.** Before showing instructions, ask for any PIN. Till `give-back-dialog.ts`, `give-back-under-way.ts` and settled bill Refund, including Dashboard `order-detail-dialog.ts`, send `terminalAction=reserve` on Refund. In `give-back.ts`, `tender-refunds.ts` and `bill-refunds.ts`, check rights, clock, amounts, dishes and stale reads. Commit any correction request and pending manual refunds together. No drawer or external call. Leave open bills and their sale checks alone (`working-order-edit-state.ts:265–298`). No automatic expiry.
3. **One terminal amount, including tips.** Queue the core baseline rebuild. In schema `refunds.ts` and `core.sql`, link later manual parts to their first row by immutable `terminalPartOf`. Enforce same terminal payment and first row, retain pending uniqueness on first rows. In `tender-refund-reservation.ts` and `invoice-corrections.ts`, allow only sibling legs, still subtracting them. Holding just €18.50 loses the €6 leg on restart (`give-back.test.ts:3004`). Removing manual uniqueness alone cannot identify siblings after sign-out. Recovery lacks the four client IDs (`give-back-press.ts:175–184,235–264`).
4. **Before competing writes**, check the whole receipt in `terminal-refund.ts` inside the transaction. Cover give-back including each reader part, direct tender, held money, kept tip, Keep as tip, Dashboard corrections and collection cancellation. On authorised read or conflict (409) show “Ana is already refunding €5.00 on the separate terminal.” Use requester displayName. Closing without payment moves no money. Record evidence of money already paid elsewhere without this refusal.
5. **Record once.** Save IDs before Reserve. Keep Reserve’s fingerprint (manualConfirmed false). Record and Release address the saved first ID, check actor and scope, take no replacement amounts and never reprice. Record needs explicit confirmation. Complete the group through `completeRefundReservation`, file after commit. Replay returns saved state. Lost reply, Back, sign-out or restart leaves unresolved rows in Check card payments, never another instruction to pay.
6. **Recovery.** In `payments-refunds-routes.ts` list manual groups once, hide provider Resolve. In `tender-refund-sends.ts` admit these groups for PIN and note attestation even without sentAt. Paid records locally. Release requires explicit confirmation the attempt has stopped and nothing left, then fails the group and discards only its empty correction. Unknown stays pending. Show new PIN order, Back and recovery to lane P before build.

**Decision before build.** A disconnected terminal can still pay after a mistaken Release. Propose recording that late payment separately as an audited exception without a second correction or a fit check. Lane L and watcher must settle how it is accounted for before implementation. No approval assumed.

## Named checks · fail first, then rerun each file

- Server `give-back.test.ts` “€5 terminal blocks cash, reader and terminal”, “same dish and €20 twice on €34”, “split €24.50 records once after restart”. Assert who, amount, zero competing payouts, one correction and another sale succeeds and an open bill still takes payment. `give-back-overpaid-close.test.ts` “€2 of €7 stops stale €2”, with fresh, failed and other-bill controls.
- `report-api.tender-refunds.test.ts` “abandoned, paid or unpaid”, “Record races Release”, “paid after Release”, `order-money-api.test.ts` “Dashboard races till”, DB `refunds.test.ts` “only siblings share a tender”. Till `give-back-dialog.test.ts`, `give-back-under-way.test.ts` and Dashboard `order-detail-dialog.test.ts`, `payments-screen.tender-refunds.test.ts` cover delayed Reserve, refusal, Back, lost Record and recovery. Update screen words and both guides in every language. Lane L reads before build, lane P checks pictures, owner lands.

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
- packages/ui/src/bill-money/terminal-step*.ts
- apps/server/src/bill-overpaid.ts
- apps/server/src/invoice-correction*.ts
- apps/till/src/screens/till-bill-refund*.ts
- packages/db/src/schema/refunds*.ts
- packages/db/triggers/core.sql
- packages/db/drizzle/*
- packages/db/drizzle/meta/*
- scripts/migration-baseline-epoch.json
- scripts/give-back-wire.test.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-26-f-a2446-terminal-refund.md
```
