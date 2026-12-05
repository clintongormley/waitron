# A1766 slice 3n. Back through payment methods at the wide Counter

When Pay opens beside the Counter order, browser Back, Escape and the on-screen Back return
from the second-card question to the same payment form, from confirmation to Cash or Other
card machine, and from the method to Pay. Keep the amount and operation number on the form
under a question or confirmation. If you have edited a method, the existing Keep editing /
Discard changes question still applies. [Design decisions 4 and 7–12][design] and the Lane K
A1766 handoff name the remaining docked Counter work. Items and its review, QR, Paid and
refund acknowledgments keep their later slices. The amounts and payment requests stay as they are.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, replace “docked Counter Pay keeps
   only its existing Cash history step” with the new behaviour. Keep its 1440 × 900 viewport,
   `panelInset > 0` check, pending card and existing Cash entry assertion. Drive browser Back,
   Escape and the question’s Back in the existing Other card machine fixture. Check the
   `/pos/.../payment/second-card` step, the restored `/payment/other-card` and the operation
   number before choosing **Take another** once. Check confirmation returns to Other card
   machine and Back reaches Pay without a dead stop at the old question. Add a docked Cash
   confirmation case using the existing quote fixture. Check its first Back returns to Cash,
   with the typed tender still there, and Keep editing holds Cash and its address on the next
   Back. Observe pushes and replacements via spies, and assert that Back sends no payment.
   Run both cases first on the unchanged product and see the expected URLs fail.
2. In `apps/till/src/widgets/bill-pay-dialog.ts`, let the existing `payHistory` callbacks track
   these three children in docked Counter too. Keep the existing confirmation conditions on a
   new preview, recognized tender, busy and payment lock. Use the existing second-card Escape
   branch, tender leave checks and retirement callbacks, including Cash being withdrawn during
   confirmation. Keep `#separatePay` for the other children. Reuse `till-navigation.ts`’s existing
   immediate-parent traversal and stale Forward handling. No new history format or UI control.
3. Run the whole Counter payment-window file and the named confirmation, second-card and locked
   send cases in the existing phone payment and Pay dialog suites. Run Till typecheck and the
   root history and file-size guards. Record Back at 1440 × 900. On the changed behaviour,
   update the payment paragraph in `docs/developers/design-system.md` and the two
   `apps/server/src/guide/{en,es}/table-service.md` guides, and narrow the remaining A1766 line
   in `docs/backlog.md`. Run `guide-links` and the Server `guide-content` test.

Three hours to open the PR. Estimate code **+5–15 / −5–15**, tests **+65–100 / −10–25** and
other docs **+5–10 / −3–8**. The previously addressed phone and table paths remain in scope
for focused regression checks.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
