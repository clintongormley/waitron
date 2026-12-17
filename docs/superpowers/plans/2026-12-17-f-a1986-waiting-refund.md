# A1986 · Refunds on cancelled bills

## Reuse search

A1986 · 17 Dec 2026 · Local `main`, `origin/main` and HEAD matched `d5afcfdff9`. Source checks only.

- `git log main --oneline --grep=A1986` and `rg 'cancelled|refundClosed|refundNotice' apps/till/src` found #6198. Keep its list and the window it opens for the next payment. ⋮ already omits Full invoice, Move dishes, Merge bills and Move this bill.
- `rg 'tipsHeld|closed_at_zero|tab.not_open' apps/server/src` found net tips in `bill-balance.ts`, the guard in `bill-reopen.ts:128` and the merge test in `close-without-paying-waiting.test.ts:486`. Reuse all three.
- `rg 'Refund|Overpaid|wt-toast|RefusalFoot' DESIGN.md docs/developers/shared-pieces.md` found the notice and refusal line. A page notice hides behind a window (`packages/ui/src/components/wt-toast.ts:229`).

## Current design

[DESIGN.md](../../../DESIGN.md#current-drawings) pairs [Overpaid bills §12](../specs/2026-12-02-overpaid-bills-simpler-design.md) 1-bill (2 Dec) with [One refund window §4](../specs/2026-12-08-one-refund-window-design.md) 4-refund (8 Dec). Use [Order screen §§1–3, 10](../specs/2026-12-09-phone-order-screen-quieter-design.md) b1/1–3, b2/4–6 and b6/13–14 (9 Dec) and [The red line](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line) (13 Dec). The owner approved **Close without paying** b1–b4 on 9 Dec at 18:47. This follow-up comes from lane C’s watcher (16 Dec 06:57 and 07:08).

## Pieces used

Till paths start in `apps/till/src/`. Reuse `refundNotice` and `refundedText` in `widgets/payment-taken.ts`, `wt-toast` in `widgets/page-toasts.ts`, `moneyPlus` in `state/bill-payment.ts`, `billTotalPair` in `widgets/bill-total-pair.ts`, `orderBillSheet` in `screens/order-bill-sheet.ts` and `RefusalFoot` in `widgets/refusal-box.ts`.

## Finish line

Staff see the full refund, the cash instruction and why a merge failed. A printed cancelled bill offers neither Reopen bill nor Close without paying.

## One small PR

Run `pnpm --filter @waitron/till exec vitest run src/FILE -t 'NAME'` first (`@waitron/server` for box tests). Reproduce each reported fault before fixing it. Keep a passing box check as a regression test. Rerun whole files after fixes.

1. **Till app** — “cash alone”, “cash before card” in `till-app-close-without-paying.test.ts`. Verify **“Refunded: €8.00. Hand it over in cash.”** after the last refund returns an ended balance and a replacement bill (as at line 1291), and inside the next card window when money remains. In `screens/till-bill-refund.ts` use the prior balance’s `cancelled` flag and the completed cash result. For one payment left, pass the notice into `widgets/bill-refund-dialog.ts`. For several, reuse the payments list’s host `refunded` property and render `refundNotice` in the list. Reclaim any line needed in `widgets/bill-pay-dialog.ts` from redundant commentary. When the bill ends expose `#sayDone` on RefundHost in `till-app.ts`. Keep both caps and run the product file size guard. Check Back never repeats it.
2. **Order** — “waiting refund includes the remaining tip” in `screens/till-table-order-screen.bill-payments.test.ts`. Check printed and unprinted bills for **Refund €7.00**, **Overpaid €7.00** and **€7.00** in ⋮. In `screens/bill-money-notice.ts` use received plus remaining tips for Paid, Overpaid and Refund on cancelled bills only. Keep the amount sent by the control unchanged. Use `pay.balanceShown()` for ⋮ in `screens/till-table-order-bill-documents.ts` and `screens/table-bill-controls.ts`. Use the same display in the active switcher row. Where the full balance is unknown, omit the incomplete cancelled amount. Check a second bill in the switcher. Leave the server’s shared overpaid field alone. Preserve ordinary overpayments. After Back, tap Refund in the app test and verify €6 applied and €1 tip stay separate.
3. **Menu and box** — extend “a cancelled %s bill” (line 1848) in `screens/till-table-order-screen.table-menu.test.ts` with both exclusions. Use `live` in `screens/till-table-order-bill-documents.ts` for both rows. Keep them on ordinary printed bills. In `apps/server/src/close-without-paying-waiting.test.ts` add “printed cancellation refuses reopen”. Use `waiting`, then `reopenInPlace` from `testing/split-after-print-fixture.ts`. Expect 409 `bill.closed_at_zero` and `expectWaiting`.
4. **Merge** — add `tab.not_open` to “a merge refused %s” in `till-app-table-service.test.ts`. `TABLE_REFUSALS` omits it. Reproduce with a waiting destination. Only if the code falls through to the generic message, pass it through for merge alone in `screens/table-bill-actions.ts`. Check the banner shows “That bill is no longer open.” from `i18n/codes.ts`.

Inspect changed screens at 390 and 1024 px in both themes, English and Spanish. Keep pictures out of Git. Check the cash instruction in `apps/server/src/guide/{en,es}/table-service.md` and update it if missing. Add a dated note under A1986 in `docs/backlog/fiscal.md`.

Estimate 45–70 product lines and 90–130 test lines added. No new flow or changes to fiscal work, payment processing or approvals. Rerun “a payment on account” in `apps/server/src/close-without-paying-cancel.test.ts` for `bill.payments_received` with and without a receipt (watcher, 10 Dec 23:07 point 4 and 15 Dec 23:32).
