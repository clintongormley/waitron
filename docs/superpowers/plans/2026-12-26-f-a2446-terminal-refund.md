# A2446 · Held money and a separate-terminal refund notice

## Reuse search

`rg` in apps and packages for `refundIdsOn`, `refundsSeen`, `terminalStep` and `manualConfirmed`. Extend [A2349’s receipt check](2026-12-24-c-a2349-refund-two-tills.md#limits).

**Case 2 evidence.** The stale €2 press on €7 returned 200 after a €2 bill refund in the new give-back-overpaid-close test at f42a78d361. On A2397 (`56ced0a71d`, inspection only), `day-close-reopened.ts:102–111` sets money aside, `bill-refunds.ts:497–501,533–536,641–642` refunds the payment and `correction-payments.ts:88–104` checks only sale IDs. The €7 setup is in `give-back-overpaid-close.test.ts:1074–1135`.

**Current design.** [Refunds](../../../DESIGN.md), [till frames 4-refund, 4b–4c](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks) (owner, 8 December) and [Dashboard closed bill, 02 and 03a–03o](2026-12-23-o-a2313-dashboard-corrections.md) (owner, 24 December).

**Pieces used.** Shared `terminalStep`, till `give-back-dialog.ts` and `till-bill-refund.ts`, Dashboard `order-detail-dialog.ts`.

## Two changes cleared by the watcher · 26 December, 09:42

1. **Held money.** Include direct refunds of this bill’s held payments in `refundIdsOn` unless they failed, even when the payment is absent from the receipt. Keep A2349’s handling of advances, retries and parts of the same refund.
2. **Notice.** When the separate-terminal instructions appear, the box remembers the person, amount and receipt in memory only. Anyone else starting a refund on that receipt sees “Ana is already refunding €5.00 on the separate terminal.” They can continue. Clear the notice on Record, Back, after 10 minutes or on restart.

## Checks as built · 26 December

- `give-back-overpaid-close.test.ts` checks the stale €2, a fresh read, another bill, sharing between till and Dashboard, clearing and expiry. Claude separately tried a declined refund. Restart was not exercised.
- `give-back-api.test.ts` checks access outside the zone. The device inventory checks both till routes.
- Till and Dashboard window tests check the message and continued refund. The terminal steps check the amount and clearing.
- The till checks again at Refund method. `terminal-notice.test.ts` checks late replies and clearing. The server test also excludes a payment refunded before closing.

```
Land-check:
product: 0-200
tests: 0-250
files:
- apps/server/src/till-api.profile-actions.test.ts
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/widgets/bill-refund-dialog*.ts
- packages/ui/src/bill-money/terminal-notice*.ts
- packages/ui/src/i18n/bill-money-strings.ts
- packages/ui/src/index.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-12-24-c-a2349-refund-two-tills.md
- docs/backlog.md
- apps/server/src/correction-payments.ts
- apps/server/src/give-back*.ts
- apps/server/src/terminal-refund-notice*.ts
- apps/server/src/order-money-api*.ts
- apps/server/src/bill-payments-api*.ts
- apps/till/src/api/give-back*.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/screens/till-bill-refund*.ts
- apps/till/src/widgets/give-back*.ts
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-money*.ts
- apps/till/src/i18n/strings*.ts
- apps/till/src/i18n/strings/*.ts
- apps/dashboard/src/i18n/strings*.ts
- apps/dashboard/src/i18n/strings/orders*.ts
- docs/superpowers/plans/2026-12-26-f-a2446-terminal-refund.md
```
