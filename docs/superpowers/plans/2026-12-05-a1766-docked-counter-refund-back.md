# A1766 slice 3q. Back from a refund acknowledgment beside a Counter order

When Pay sits beside the Counter order, **View acknowledgment** adds one step from Pay or
an addressed Cash or Other card machine confirmation. Browser Back, Escape and the view’s
**Back** return you to the same screen with the amount and choices you had there. [Design decisions 7–12][design] apply. **Check again** keeps its existing payment lock and the
acknowledgment’s own **Back** closes it in place. Give back and other screens outside these
Pay paths stay queued for a later slice.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, use `dockedCounterPay` at
   1440 × 900 with a positive `panelInset` and the existing `completedBillRefund` fixture for
   `placed-order`. Add three openings to cover the distinct parents. Open the refund from Pay,
   from Cash confirmation reached through dish review, and from Other card machine confirmation.
   First run the cases and observe the acknowledgment open while the address stays on its parent.
   After the fix, assert one push to `/payment/refund-acknowledgment`. Use browser Back to Pay,
   Escape to Cash confirmation, and the acknowledgment’s **Back** to Other card machine
   confirmation. Assert the original parent address, the live Pay controls or checked amount
   and focus on **View acknowledgment**. In the Cash case also withdraw Cash with the
   acknowledgment open. It closes and leaves the same dish review. Existing Chromium checks
   cover stale Forward, the in-place close under **Check again**, and a reply arriving after
   its parent is left.
2. In `apps/till/src/widgets/bill-pay-dialog.ts`, remove the two-pane branch in
   `canTrackRefundAcknowledgment`. Keep its lock, next-guest and preview checks. Let
   `till-navigation.ts`’s existing `enterPayChild` choose which live parent phases accept the
   step. Reuse its traversal and retirement, and the app’s reply validation and focus return.
3. Run the new cases again, the Counter payment-window and handheld Pay Chromium files, Till
   typecheck and the root `no-history-length` and `product-file-size` guards. Record Back beside
   the Counter order. Update the acknowledgment paragraph in `docs/developers/design-system.md`
   and the EN and ES `apps/server/src/guide/*/table-service.md` paragraphs after checking the
   actual paths. Narrow `docs/backlog.md` to the remaining untracked screens.

Three hours to open the PR. Estimate code **+0–4 / −2–5**, tests **+55–90 / −0–5** and
other docs **+5–15 / −5–15**. Run the payment-navigation review with both Claude seats.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
