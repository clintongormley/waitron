# A2048 · Late card decline

## Reuse search

`rg -n 'lateContribution|receivedContribution|paymentTaken\(|payHeldNotices' apps/till` found the live fixture, the received-only Paid check and the existing notices. Extend `lateContribution` to send a declined balance through `bill_payments`. Reuse the list’s translated status and the phone and received paths in `apps/till/src/till-app.ts`.

## Current design

[DESIGN.md](../../../DESIGN.md#current-drawings) lists Pay and the reader in `till/` frames `ah` 2, `bc` and `bd`, approved 26 Nov 2026 with the [till redesign](../specs/2026-11-26-till-handheld-redesign-design.md) §§7.1–7.11. The tighter phone Pay preview (#5969) was approved 13 Dec 2026. Paid uses frame C in `mockups/2026-12-08-paid-foot/` and the #5508 build, approved 8 Dec 2026, §§7.11 and 14.5.

## Pieces used

- `apps/till/src/widgets/bill-payments-list.ts` draws the balance and the existing Declined row. `apps/till/src/widgets/payment-taken.ts` draws the pending notice and uses the slip control from `apps/till/src/widgets/pay-equipment.ts`.
- `apps/till/src/widgets/bill-pay-dialog.ts` owns the open form and its focused entry. `apps/till/src/widgets/part-paid.ts` and `apps/till/src/widgets/paid-screen.ts` serve the received payment.

## Smallest usable result

The ask in `~/waitron-campaign-i/queue.md` under A2048 is quoted verbatim.

> When the live payment update says Declined, stop saying the same payment is still in progress. A decline must never open Paid. Keep the wide pay window replacement in A2051.

The watcher assigned the separate PR after #6025 on 14 Dec at 10:48 (point 5) and 11:54. The saved probe at `~/waitron-campaign-i/receipts/a2048/decline/main.log` uses `cc5fc10714` and a €40 reader timeout on a €120 bill. After the live update and tick, `pay-1` showed Declined. The pending notice lingered at 1440 px and cleared at 390 px. Paid stayed closed at both widths.

`#showBillPayingBalance` already updates the balance. Pass it from `#body` as an optional final argument to `paymentTaken`. Hide the wide pending notice only when the payment belongs to this bill and its `taken.paymentId` matches a `declined` row. Keep `taken` because clearing it changes `#opening` and can replace the focused field. Omit styling, new copy, server changes and a backlog entry. Estimate 10–16 added product lines, with one in the dialog to fit its 2,500-line cap, and 45–65 added test lines.

## Focused browser checks

Add these cases in `apps/till/src/till-app-bill-payments.test.ts` using `lateContribution` at 1440 px.

- **A late decline clears only the matching pending notice.** Declining another row leaves `pay-1`’s notice visible. Declining `pay-1` leaves its Declined row visible and removes its notice. Paid stays closed and no slip appears. On a later update the notice stays gone and another pending row still says In progress.
- **A late decline keeps the next guest’s focused amount.** Enter 25, focus the native field and deliver the decline. Check the same field still has focus and holds 25, with the stale notice gone and Paid closed.

Run the new cases first and expect the stale-notice assertion to fail. After the fix, rerun with the existing received, slip and edit cases and the handheld controls in `apps/till/src/till-app-handheld-pay.test.ts`. Replay at 390 and 1440 px in English and Spanish, in light and dark. Check the Declined row, the absence of the stale notice, Paid staying closed and the wide edit retaining focus.
