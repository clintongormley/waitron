# A2048 · Late card decline

## Reuse search

`rg -n 'lateContribution|receivedContribution|paymentTaken\(|payHeldNotices' apps/till` found the live fixture, the received-only Paid check and the existing notices. Extend `lateContribution` to send a declined balance through `bill_payments`. Reuse the list’s translated status, the phone’s `bill_pay.late_not_charged` and the payment lookup in `apps/till/src/state/items-paid.ts` shared with `receivedContribution`. Leave `apps/till/src/till-app.ts` alone. Its phone reread clears the result on a decline, which could interrupt a wide till’s next entry. Its received path is for successful payments.

## Current design

[DESIGN.md](../../../DESIGN.md#current-drawings) lists Pay and the reader in `till/` frames `ah` 2, `bc` and `bd`, approved 26 Nov 2026 with the [till redesign](../specs/2026-11-26-till-handheld-redesign-design.md) §§7.1–7.11. The tighter phone Pay preview (#5969) was approved 13 Dec 2026. Paid uses frame C in `mockups/2026-12-08-paid-foot/` and the #5508 build, approved 8 Dec 2026, §§7.11 and 14.5.

## Pieces used

- `apps/till/src/widgets/bill-payments-list.ts` draws the balance and the existing Declined row. `apps/till/src/widgets/payment-taken.ts` draws the pending notice and uses the slip control from `apps/till/src/widgets/pay-equipment.ts`.
- `apps/till/src/widgets/bill-pay-dialog.ts` owns the open form and its focused entry. `apps/till/src/widgets/part-paid.ts` and `apps/till/src/widgets/paid-screen.ts` serve the received payment.

## Smallest usable result

The ask in `~/waitron-campaign-i/queue.md` under A2048 is quoted verbatim.

> When the live payment update says Declined, stop saying the same payment is still in progress. A decline must never open Paid. Keep the wide pay window replacement in A2051.

In Lane I’s `questions.md` on 14 Dec 2026 at 10:48, point 5, the watcher wrote “A late decline that leaves the "in progress" notice beside Declined: fix it in this item, as its own small PR straight after this one (a decline must never open Paid). Not the backlog.” At 11:54 the watcher confirmed “The late decline stays its own PR under A2048, as cleared at 10:48.”

The saved probe at `~/waitron-campaign-i/receipts/a2048/decline/main.log` uses `cc5fc10714` and a €40 reader timeout on a €120 bill. After the live update and tick, `pay-1` showed Declined. The pending notice lingered at 1440 px and cleared at 390 px. Paid stayed closed at both widths.

`#showBillPayingBalance` already updates the balance. Pass it from `#body` as an optional final argument to `paymentTaken`. The watcher cleared this plan with three changes in Lane I’s `questions.md` at 12:17 on 14 Dec. Match the pending payment on this bill using the lookup shared with `receivedContribution`. For both `declined` and `failed`, replace the wide till’s pending line with `bill_pay.late_not_charged` and its amount. Keep the row and `taken` because clearing it changes `#opening` and can replace the focused field. Keep the received-only contribution check for Paid.

Leave Items on a separate bill (`slipBillId` set) alone because its payment belongs to that other bill. No changes to styling, translations or settlement. Clarify the existing retry advice in both table-service guides. Estimate 15–20 added product lines, including the dialog’s last spare line (2,499 of 2,500), and 40–55 added test lines.

## Focused browser checks

- In `apps/till/src/widgets/payment-taken.test.ts`, Check the same pending result against a matching decline, failure and another card’s decline. Only the last keeps the pending line. Use `balanceOf` and `cardPaymentOf` from `apps/till/test/bill-pay-app.ts`.
- In `apps/till/src/till-app-bill-payments.test.ts`, use `lateContribution` for “A late decline leaves Pay open”. Check the live update shows Declined for `pay-1` with the amount still owed and no pending notice, Paid screen or slip. For “A late decline keeps the next guest’s focused amount”, type 25 before the update and check the same field retains focus and 25, with the notice gone and Paid closed.

Run the new cases first and expect the stale notice to fail them. After the fix rerun with the received, slip and edit cases and `apps/till/src/till-app-handheld-pay.test.ts`. Check the decline in English and Spanish, light and dark, at 390 and 1440 px, including focus during a wide edit.

## Lane P review, 14 December 2026

At 12:39 the watcher asked for both corrections from Lane P. The dialog checks the balance itself and suppresses the status line. It uses [Refusal line](../../../DESIGN.md#refusal-line) (13 December, A2037, frame `t-r4-pay-window-refused-line-1024`) through `bill-pay-form.ts`’s `wt-form-actions` and `wt-dialog`’s `footer-message-as-line`. The next edit dismisses it. In `bill-payments-list.ts` a decline or failure shows `bill_pay.amount` and the attempted total including the tip. Test the alert and dismissal through the live update and both totals with a tipped card in the dialog.

_14 December 2026 (A2037 part 1): `footer-message-as-line` is gone; `wt-dialog`'s footer always draws its message as the red line._
