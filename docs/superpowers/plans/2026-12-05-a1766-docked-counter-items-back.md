# A1766 slice 3o. Back through Items at the wide Counter

**2026-12-05 (O7c, #5196):** Back from Cash leaves at once and asks nothing (owner, 2026-12-04:
"neither should ask"), and Cash for Items takes on the first press, so step 1's "after discarding
its amount" no longer describes the till. Step 1's "Items becoming unavailable under review or
confirmation" case now reaches its confirmation through Other card machine, and a Cash arm checks
Items becoming unavailable while Cash is open.

When Pay sits beside the Counter order, Back and Escape return from dish review to Items
with the dishes still ticked, and from Items to Pay. Back from Cash or Other card machine
returns to the review you opened it from. Back from a refund acknowledgment opened on the
review returns to the same dishes. [Decisions 4 and 7–12][design] cover these steps. Later
slices cover QR, the remaining Paid screens and acknowledgments opened elsewhere.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, parameterise the existing
   “unwinds Cash, dish review and Items”, “retires review when a chosen dish disappears”
   and “retires barred Items” cases. Reuse `dockedCounterPay` at 1440 × 900 with a positive
   `panelInset` for the wide arm and keep the separate arm's assertions. Check `/payment/items`
   and `/payment/items-review` on entry. Back from Cash after discarding its amount returns
   to review, then Escape returns to Items with Lunch still ticked. Back returns to Pay,
   stale Forward leaves Pay at its address, and one further Back reaches the Counter order.
   Spy on history writes and check that `payForItems` is never called. Add a wide Other card
   machine arm that types an operation number, discards it on Back and returns to the same
   review. A disappeared dish returns to Items with Beer still ticked. Items becoming
   unavailable under review or confirmation returns to Pay with the reason and one Back out.
2. Add wide arms to “dish review closes its acknowledgment when %s”. Back must close the
   acknowledgment and return to the same review. Losing Items must close it and return to Pay.
   Reuse the successful reader fixture in “paying from Counter dish review follows %s from Paid”
   for two wide exits. Browser Back skips the paid dish's review and returns to the order.
   **Take the next** reopens Items for the remaining dish, with one Back to Pay. Run the new
   wide cases first and observe the wrong addresses.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, remove the `#separatePay` checks from Items
   entry, Escape, and `itemsBarred` cleanup. Review already calls `enterPayChild("items-review")`.
   Widen `canTrackRefundAcknowledgment` to the opening dish review in docked Counter by checking
   `#opening`, `!quietEntry` and `#itemsChild() === "items-review"`. Keep its existing lock and
   next-guest checks. Reuse `till-navigation.ts`’s existing parent traversal, acknowledgment
   visit check and retirement. Keep payment requests and amounts as they are.
4. Rerun the affected Chromium cases, the Counter payment-window file and `till-app-pay-for-items.test.ts`.
   Run Till typecheck and the root `product-file-size` and `no-history-length` guards. Save the
   wide Counter Back recording to the lane's slice receipts. Document the wide Items and review
   acknowledgment steps in `docs/developers/design-system.md` and narrow `docs/backlog.md` to the
   remaining screens. The staff guide already points to the on-screen Back from a method to review.

Three hours to open the PR. Estimate code **+5–12 / −5–10**, tests **+65–100 / −15–35** and
other docs **+4–8 / −3–6**.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
