# A1766 slice 3l. Back from a refund acknowledgment to dish review

When you open **View acknowledgment** while reviewing dishes in Pay, browser Back, Escape and
**Back** return you to the same dish review, with the dishes you picked and focus on **View
acknowledgment**. If the picked dishes change while the acknowledgment is open and the review
closes, you return to the dish list. [Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions)
cover nested views. Acknowledgments from other untracked payment screens and docked Counter Pay
remain open work.

1. In `apps/till/src/till-app-pay-for-items.test.ts`, reuse the handheld table’s `wo-4` dish review
   setup and give its existing payment a completed refund. Open the acknowledgment from the review
   of Tarta (dish 4). Spy on `history.pushState` and check for one `/payment/refund-acknowledgment`
   step. Watch this fail first. Reopen for browser Back, Escape and the acknowledgment’s **Back**.
   Check `/payment/items-review`, the same dish and amount, focus on **View acknowledgment** and
   no discard question. Forward replaces the closed acknowledgment’s entry with dish review.
2. In `apps/till/src/till-navigation.ts`, let `enterPayChild` take `refund-acknowledgment` from
   `items-review`. In `apps/till/src/widgets/bill-pay-dialog.ts`, let `canTrackRefundAcknowledgment`
   admit a separate dish review. The navigator checks the actual parent address, and the existing
   acknowledgment exit and focus handling serve all three Back controls.
3. In the same Chromium file, remove the picked line while the acknowledgment is open. First see
   the stale acknowledgment or address. In the widget’s existing review-retirement conditions,
   recognize the underlying review while its acknowledgment covers it. Reuse
   `retirePayChild("items-review", "items")` to dismiss the acknowledgment and replace its
   address, then check Back skips the retired review. If the review loses eligibility to show
   Items altogether, use the existing retirement to Pay. Keep the widget at or below 2,500 lines.
4. Rerun the changed browser file, the existing Counter dish-review and acknowledgment cases,
   Till typecheck, and `scripts/product-file-size.test.ts` and `scripts/no-history-length.test.ts`.
   Record Back through dish review at phone width. Update the acknowledgment paragraph in
   `docs/developers/design-system.md`, the English and Spanish `table-service.md` guides under
   `apps/server/src/guide/`, and the A1766 entry in `docs/backlog.md`. Run `guide-content.test.ts`
   for the guide changes.

Budget three hours to open the PR. Estimate code **+6–15 / −6–15**, tests **+55–85 / −0–3** and
other docs **+5–10 / −3–7**. The payment and refund calls stay as they are.
