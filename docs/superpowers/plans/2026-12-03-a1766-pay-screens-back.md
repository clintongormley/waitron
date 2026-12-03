# A1766 slice 3a — Back from Cash

At a table or in the separate Counter Pay window, browser Back, Cash’s Back button and Escape
return to the payment form with its choices intact. Cash fits the three-hour cut. Confirmation
comes next, followed by the other dialogs and full-screen pages. The wide in-screen Counter
panel keeps its current controls. [Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md)
· [Slice 2 plan](2026-12-02-a1766-pay-split-history.md) · Base `b9eeb5ec74` (#5043).

1. Extend the existing Pay history interface in `apps/till/src/widgets/split-equally-pay.ts` and
   pass it to the separate Counter window in `till-app.ts`. In `till-navigation.ts`, push
   `/payment/cash` through the guarded URL writer when Cash opens from a live Pay form or share.
   Use the immediate parent for Cash Back and Pay’s outer return for closing the window or receipt.
   Apply the change when the traversal matches the live window’s bill, address and session.
2. In `widgets/bill-pay-dialog.ts`, send Cash’s Back through the guard and call `#leaveCash` on
   acceptance. The stable `wt-dialog.beforeClose` hook sends Escape through the same path and
   keeps the window open. The existing Pay draft includes tendered cash. Use the same coordinator
   with a Cash draft scope so decision 12 asks only about chosen or typed cash. Keep editing keeps
   Cash and its address. Discard drops the cash and pending quote and preserves the Pay choices.
   Apply the existing busy and locked-reader checks on all three paths.
3. Keep the Cash entry through a send. Confirmation retains its established in-app Back to Cash and
   has no separate step in this cut. Reuse `settlePay` to replace the current step with a receipt and
   skip its retired payment steps on Back. If an outcome leaves Pay open and retires Cash, restore
   its preceding payment phase. Stale Forward keeps the live payment form if it still exists and
   uses the existing bill or Counter fallback otherwise. Reload and direct links use the same
   fallback. After a Counter reconnect, use the parent address as a replacement if the guard has
   lost the earlier position. These transitions send no payment.

Start red in `apps/till/src/till-app-handheld-pay.test.ts` with **Cash Back asks only about cash and
keeps the Pay draft** and **a locked send holds Cash and receipt Back skips it**. In
`apps/till/src/till-app-counter-payment-window.test.ts`, cover **Cash Back and Escape return to the
same Pay form** and **stale Cash Forward and reload use the nearest valid screen**. Drive real
Back and Forward and spy on history writes. Run each with
`pnpm --filter @waitron/till exec vitest run <file> -t '<case>'`, then both files plus
`src/widgets/bill-pay-dialog.unsaved.test.ts` and `src/till-app-bill-payments.test.ts`. Run till typecheck.

Move the existing balance display into `widgets/bill-payments-list.ts` to free room under the Pay
widget cap. Keep `till-app.ts` within its existing cap. Run
`pnpm exec vitest run scripts/{product-file-size,no-history-length,guide-links}.test.ts`. Update the
design system, backlog and both `table-service.md` guides. Run
`pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`. Record both Cash Back
paths at 390 px, including Keep editing and receipt Back. Estimate 145–190 product lines including
the move and 120–165 test lines.
