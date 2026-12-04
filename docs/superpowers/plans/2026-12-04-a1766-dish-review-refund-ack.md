# A1766 slice 3l. Back from a refund acknowledgment to dish review

When you open **View acknowledgment** while reviewing dishes at a table or in separate Counter
Pay, browser Back, Escape and **Back** return you to the same review, with the dishes you picked
and focus on **View acknowledgment**. If the review closes while the acknowledgment is visible,
you return to the dish list or Pay, whichever is still available.
[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) cover nested
views. Other untracked acknowledgment screens, a reply still loading when you leave review, and
docked Counter Pay remain open work.

1. In `apps/till/src/till-app-pay-for-items.test.ts`, reuse the phone-width table’s `wo-4` dish
   review setup and seed a completed refund, sharing the fixture with the Counter case through
   `apps/till/test/bill-pay-app.ts`. Open the acknowledgment from review of Tarta (dish 4). Spy on
   `history.pushState` and watch the check for one `/payment/refund-acknowledgment` step fail first.
   Reopen for browser Back, Escape and the acknowledgment’s **Back**. Check `/payment/items-review`,
   the same dish and amount, focus on **View acknowledgment** and no discard question. Forward
   replaces the closed acknowledgment’s entry with dish review.
2. In `apps/till/src/till-app-counter-payment-window.test.ts`, reuse `sentWaitingOrder` to open a
   completed refund’s acknowledgment over separate Counter dish review. Back returns to the
   review. Reopen, make Items unavailable as the existing barred-Items case does, and check the
   acknowledgment closes at `/payment/pay`. At the table, remove the picked line while the
   acknowledgment is open and check it closes at `/payment/items` with focus on the Items header.
   Watch those retirement checks fail. Check the next Back skips the retired entries. The table
   file covers the Back controls, Forward and review closing when a dish goes. The Counter file
   covers its Back step and review closing when Items becomes unavailable.
3. In `apps/till/src/till-navigation.ts`, add `items-review` to the exception for
   `refund-acknowledgment` alone. In `apps/till/src/widgets/bill-pay-dialog.ts`, let
   `canTrackRefundAcknowledgment` admit an open, separate dish review. Widen the existing Items
   and review retirement conditions to recognize review under the acknowledgment. Reuse
   `retirePayChild` and its close event. Change the widget conditions in place at its 2,500-line
   limit. In `apps/till/src/till-app.ts`, extend the target selection in `#closeBillRefundAcknowledgment`
   with the Items header’s Back control as a fallback. Wait for the header to render before focusing
   its control. Keep the app within its recorded limit.
4. Rerun both changed browser files and the existing payment acknowledgment cases. Run Till
   typecheck and `scripts/product-file-size.test.ts` and `scripts/no-history-length.test.ts`.
   Record Back through dish review at phone width and keep the recording in Lane K receipts.
   Update the acknowledgment paragraph in `docs/developers/design-system.md` and the English and
   Spanish `table-service.md` guides under `apps/server/src/guide/` for the newly covered screens.
   Run the guide checks and update `docs/backlog.md` for the work still open.

The watcher’s 16:51 clearance includes the existing missing step on an addressed **Cash** or
**Other card machine** confirmation reached through dish review. In the table browser file, open
an acknowledgment from each confirmation and watch the address check fail. Remove the widget’s
review-only condition and check that Back returns to each confirmation.

Budget three hours to open the PR. Estimate code **+10–19 / −9–18**, tests and support
**+85–115 / −0–3**, and other docs **+5–10 / −3–7**. The payment and refund calls stay as they are.
