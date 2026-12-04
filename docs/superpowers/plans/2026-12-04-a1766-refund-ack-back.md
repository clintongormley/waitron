# A1766 slice 3h. Back from a payment refund acknowledgment

When you open **View acknowledgment** from a completed refund on Pay or a guest’s share, browser
Back, Escape and the screen’s **Back** return to the same payment screen with your choices intact.
[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) record the owner’s
“ok” to giving every dialog a step. This applies to Pay with its own address at a table and in
separate Counter Pay. Confirmation, Items, Paid, next guest, Pay opened directly for an excess
refund, historical acknowledgments from Find a bill, and docked Counter Pay keep their current paths.

1. In `apps/till/src/till-app-bill-payments.test.ts`, add “Back from a refund acknowledgment keeps
   the Pay form” beside the existing completed-refund case. Reuse its fixture, with a contribution
   entered and an acknowledgment reply held. Assert no push before the reply, then one push to
   `/pos/…/payment/refund-acknowledgment` after the checked reply. Use browser Back, Escape and the
   acknowledgment’s Back on successive opens. Wait for Pay’s address and the acknowledgment to
   close each time. Check the amount, restored focus on **View acknowledgment**, and no discard
   prompt. Forward after browser Back replaces the stale address without opening the view or
   reading again. The new push assertion must fail on current main. Add a no-push assertion to the
   wrong-bill case. Keep the existing one-refund and one-print assertions.
2. In `apps/till/src/till-app-handheld-pay.test.ts`, reuse the Find a bill part-paid Counter setup
   with a completed refund already present. Check the full form gains an acknowledgment step and
   Escape returns to that form. From its confirmation the button keeps its existing direct return
   and adds no step. The table case checks the full set of close actions. The Counter case checks
   the full form that has no `payHistory` property.
3. In `apps/till/src/till-navigation.ts`, allow the new Pay child only over `pay` and `share`.
   Reuse child traversal and stale Forward handling. Handle the refund child in `leavePayChild`
   and send its close event to `#closeBillRefundAcknowledgment(true)` in `apps/till/src/till-app.ts`.
   Enter the child after the current bill’s reply is checked, if the dialog has an eligible
   underlying view. The acknowledgment’s Back tries `backFromPayChild` before its direct fallback.
   A forced close, including API change, retires the child by replacement. Keep print reset and
   reply checks. The app has 21 lines of room for the event, entry and the two close paths.
4. In `apps/till/src/widgets/bill-pay-dialog.ts`, expose `canTrackRefundAcknowledgment` using
   `#separatePay`, `preview`, `itemsReview` and `nextOffered`. Escape goes through
   `#backFromChild` and the same history link as QR, including when Counter has no `payHistory`.
   Give the acknowledgment the same draft exemption as QR. Move `PayLine` and `RefundNotice` to
   the widgets that use them and keep the exports. Remove the comments above `PayRequest` and
   `BillPayConfirmDetail` and the ones that restate `scanning`, `#leftTaken` and `#sent`. Keep the
   `#accept` and `unitTotal` comments and both file caps.
5. Run both changed browser files, Till typecheck and the no-history-length and product-file-size
   guards. Record Back at phone width. Update `docs/developers/design-system.md`, the open work in
   `docs/backlog.md`, and `apps/server/src/guide/{en,es}/table-service.md` by the acknowledgment link.

Allow three hours to open the PR. Estimate code **+25–45 / −5–12**, tests **+90–145 / −0**.
