# A1766 slice 3h. Back from a payment refund acknowledgment

When you open **View acknowledgment** from a completed refund in Pay, browser Back, Escape and
**Back** return to the same Pay window with its choices intact. The refund is already complete.
[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) record the owner’s
“ok” to giving every dialog a step. This cut covers Pay with its own address at a table and in
separate Counter Pay. Pay opened directly for an excess refund, historical acknowledgments from
Find a bill, Paid and next guest, and docked Counter Pay remain separate.

1. In `apps/till/src/till-app-bill-payments.test.ts`, reuse the completed-refund fixture. At `/pos/`,
   open the acknowledgment with a contribution entered in the Pay form. Assert one push to
   `/payment/refund-acknowledgment` after the checked reply. Run browser Back, Escape and the screen’s
   Back on successive opens. Wait for Pay’s address and the acknowledgment to close after each.
   Check the contribution, focus on **View acknowledgment**, and no discard prompt. Forward
   after browser Back replaces the stale address without opening the acknowledgment or reading
   it again. The history assertion must fail on current main. Preserve the existing case’s
   one-refund and one-print assertions.
2. In `apps/till/src/till-navigation.ts`, add an acknowledgment Pay child under the addressed form,
   using the existing child traversal and stale Forward handling. In `apps/till/src/till-app.ts`,
   enter it only after `#openBillRefundAcknowledgment` verifies the reply for the current bill,
   and only on a separate Pay window. Route the acknowledgment’s Back through the history link,
   falling back to the existing close when it has no entry. In `widgets/bill-pay-dialog.ts`, Escape
   routes to the same Back action before the form’s leave check. Accepted traversal uses
   `#closeBillRefundAcknowledgment` to remove the view and restore focus. On a forced close or API
   change, retire the child with the existing replacement logic. Use the existing Pay history
   position and retain the current fallback for a Pay window opened without an address.
3. Keep the existing reprint operation and error checks. If Back closes the acknowledgment while a
   print reply is pending, let only that operation release its busy state in
   `screens/till-document-delivery.ts`. Check a held print reply can finish after Back without
   reopening the view or disabling Print when an unprinted acknowledgment is next opened. Use a
   second acknowledgment or a failed reply for that last assertion so it can observe a stuck busy state.
4. Run the changed browser file, the refund acknowledgment widget cases, Till typecheck and the
   no-history-length and product-file-size guards. Record Back at phone width. Update the till
   address rules in `docs/developers/design-system.md`, the open work in `docs/backlog.md`, and the
   refund section of `apps/server/src/guide/{en,es}/table-service.md`. Keep both existing source
   file caps. Allow three hours to open the PR. Estimate code **+25–45 / −4–12**, tests **+65–105 / −0**.
