# A1766 slice 3o. Back through Items at the wide Counter

When Pay sits beside the Counter order, Back and Escape return from dish review to Items
with the dishes still ticked, and from Items to Pay. Back from Cash or Other card machine
returns to the dish review you opened it from. If a dish disappears or Items becomes
unavailable, Back leads to the nearest screen you can still use. [Decisions 4 and 7–12][design]
cover these steps. Later slices cover QR, Paid and refund acknowledgments.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, use `dockedCounterPay` at
   1440 × 900 with a positive `panelInset` to run a wide version of “separate Counter Pay unwinds
   Cash, dish review and Items one screen at a time”. Preserve the separate case and its checks.
   Check `/payment/items` on entry and `/payment/items-review` after Continue. Back from Cash
   after discarding the tender returns to review, then Escape returns to the picker with Lunch
   still ticked. Back from Items returns to Pay. Forward must leave Pay visible at its address and
   one further Back must reach the Counter order. Spy on history writes and assert zero calls to
   `payForItems` along this path.
2. Give the existing “retires review when a chosen dish disappears under Cash” and “retires barred
   Items from %s” cases wide versions with the same fixture and assertions. A missing dish returns
   to Items with Beer still ticked. When Items becomes unavailable during review or Cash
   confirmation, the till shows the reason under Pay and one Back leaves Pay. Run the new wide
   cases and confirm that the old build leaves Items and review under the Pay address.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, use the existing `payHistory` for Items at the
   wide Counter. Remove the `#separatePay` check from Items entry in `willUpdate`, the Items
   child chosen on Escape in `#beforeClose`, and the `itemsBarred` cleanup in `willUpdate`.
   Review already calls `enterPayChild("items-review")`. Reuse `till-navigation.ts`’s existing
   parent traversal and retirement. Keep the same busy, confirmation and reader checks, and
   the same payment requests and amounts.
4. Rerun the affected Chromium cases, then the full Counter payment-window file. Run Till
   typecheck and the root `product-file-size` and `no-history-length` guards. Record Back in the
   wide Counter. Name the wide Counter Items steps in `docs/developers/design-system.md` and
   narrow `docs/backlog.md` to the remaining screens. The staff guide already points to the
   on-screen Back from a payment method to dish review.

Three hours to open the PR. Estimate code **+1–5 / −3–8**, tests **+45–80 / −10–25** and other
docs **+2–5 / −2–5**.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
