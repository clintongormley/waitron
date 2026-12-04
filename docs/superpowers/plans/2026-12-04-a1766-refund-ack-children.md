# A1766 slice 3j. Back from a refund acknowledgment over confirmation or dish review

When you open **View acknowledgment** from a payment confirmation or a review of selected dishes
in separate Pay, Back, Escape and the acknowledgment’s **Back** return you to that same screen
with the amount, tip or dish choices still there. This follows the owner’s “ok” to a step for every
dialog in [design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions).
Acknowledgments opened from other screens, Pay opened without a live history step, and docked
Counter Pay remain for later slices. This slice changes navigation only.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, extend the existing separate Counter case
   “Escape from a refund acknowledgment returns to separate Counter Pay.” Keep the full-form
   assertions. In its confirmation half, expect one new push to `/payment/refund-acknowledgment`.
   Browser Back returns to the confirmation at its existing address with the quoted amount and
   focus on **View acknowledgment**. Open again and check the acknowledgment’s **Back**. The first
   new push assertion must fail on the base, which the existing case confirms expects zero pushes.
2. In `apps/till/src/till-app-bill-payments.test.ts`, reuse the table refund acknowledgment fixture
   and the existing dish review flow. Open it over `/payment/items-review` and check that Escape
   restores that address and the same selected dishes. The Counter case covers confirmation shown
   at `/payment/pay`. This case covers a parent with its own child step. The existing base-form
   cases cover stale Forward, wrong refund replies and printing. Run both changed files.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, let `canTrackRefundAcknowledgment` accept
   confirmation and dish review when Pay is separate, keeping the existing next-guest exclusion.
   In `apps/till/src/till-navigation.ts`, allow `enterPayChild("refund-acknowledgment")` from
   `pay`, `share`, `confirm` and `items-review`. Reuse the existing parent traversal, acknowledgment
   close event, focus return and forced-close retirement. The app already enters the step after it
   verifies the reply. Keep the dialog at its 2,500-line cap.
4. Run Till typecheck and the product-file-size and no-history-length guards. Record Back at phone
   width. Update the acknowledgment paragraph in `docs/developers/design-system.md` and the
   English and Spanish guides in `apps/server/src/guide/{en,es}/table-service.md`, and keep the
   remaining work listed in `docs/backlog.md`.

Budget three hours to open the PR. Estimate code **+6–12 / −3–8** and tests **+45–80 / −2–7**.
