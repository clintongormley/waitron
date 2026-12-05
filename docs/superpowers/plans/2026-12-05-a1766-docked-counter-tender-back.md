# A1766 slice 3n. Back through payment methods at the wide Counter

**2026-12-05 (O7c, #5196):** Back from Cash leaves at once and asks nothing (owner, 2026-12-04:
"neither should ask"), so the Keep editing / Discard changes question below now applies to Other card
machine only, and step 2's "Keep editing at the next Back holds Cash and its address" no longer
describes the till.

When Pay opens beside the Counter order, browser Back, Escape and the on-screen Back return
from the second-card question to the same payment form, from confirmation to Cash or Other
card machine, and from the method to Pay. Keep the amount and operation number on the form
under a question or confirmation. If you have edited a method, the existing Keep editing /
Discard changes question still applies. [Design decisions 4 and 7–12][design] and the Lane K
A1766 handoff name the remaining docked Counter work. Items and its review, QR, Paid and
refund acknowledgments keep their later slices. The amounts and payment requests stay as they are.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, replace “docked Counter Pay keeps
   only its existing Cash history step”. Keep the 1440 × 900 viewport, `panelInset > 0`, pending
   card and Cash entry assertion. In Other card machine, type an operation number. Use browser
   Back and Escape from `/payment/second-card` to `/payment/other-card` and check the number.
   Reopen the question, choose **Take another** once, then use Back from confirmation to the
   method and back to Pay without a dead stop at the old question.
2. In the same file, check **Card** → question → Back returns to `/payment/pay`. Reopen the
   question, choose **Take another**, let the fixture’s reader send return its refusal and
   clear the lock, then check one Back leaves Pay. In a separate docked Cash case, open
   confirmation with a typed tender. Back preserves the tender, and Keep editing at the next
   Back holds Cash and its address. Reopen confirmation, withdraw Cash and check Pay’s
   address and Back to the order. The order pane’s Back is inaccessible during
   confirmation because Pay opens with `showModal()` (`packages/ui/src/components/wt-dialog.ts:470`). Spy on history writes and check the recorded
   payment calls at each tested exit. Run the new cases first and observe the wrong addresses.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, let the existing `payHistory` callbacks track
   these three children in docked Counter too. Remove `#separatePay` from the second-card
   Escape and entry checks, Other card machine entry, confirmation entry and confirmation
   cleanup when Cash is withdrawn. Keep the existing new-preview, tender, busy and lock
   checks, and keep the inset guard for QR (336), Items (554 and 572), Paid (1533) and
   refund acknowledgment (1564) at the reviewed base. Use the existing leave and retirement
   callbacks and `till-navigation.ts`’s existing parent traversal and stale Forward handling.
4. Run the full Counter payment-window file. In `till-app-handheld-pay.test.ts`, run “browser
   Back from confirmation returns through” and “Other card machine keeps its operation
   number when the second-card question closes”. In `widgets/bill-pay-dialog.unsaved.test.ts`,
   run “clean confirmation Back preserves entered cash without an extra question”. Run Till
   typecheck and the root `product-file-size` and `no-history-length` guards. Record Back in the
   docked view. Update `docs/developers/design-system.md`’s payment addresses and narrow
   what remains in `docs/backlog.md`. The staff guides already describe the on-screen Back.

Three hours to open the PR. Estimate code **+5–15 / −5–15**, tests **+90–125 / −15–30** and
other docs **+4–8 / −3–6**. The previously addressed phone and table paths remain in scope
for focused regression checks.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
