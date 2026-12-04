# A1766 slice 3i. Back from Paid and the next guest

After a part payment in Pay with its own address at a table or in separate Counter Pay, browser
Back and Escape dismiss the Paid or Take the next screen. You can continue paying the same bill,
with the payment still recorded and the remaining amount shown. Next and Pay the rest remove
that step before opening the next form. The named Back to Table and Close actions still leave Pay.
[Design decisions 6–12](../specs/2026-12-01-till-browser-back-design.md#decisions) record the owner’s
“ok” to giving every dialog a step. The final receipt, reader waiting screen, refund acknowledgment
from other payment screens and docked Counter Pay keep their current behavior in this slice.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, extend the existing equal-share result setup
   with “Back from Paid keeps the first share and opens the next guest”. Spy on `pushState` and
   `replaceState`. Check that one answered €40 share on a €120 bill adds `/payment/paid` above
   `/payment/share`, and that browser Back opens Guest 2 of 3 with €80 remaining. Forward repairs
   the stale Paid entry. The payment API must have one call through these actions. Check Escape
   on the contribution Paid screen returns to Pay for the remainder. Check Next retires its step
   and a later Back skips it. The Paid address assertion must fail on current main.
2. In `apps/till/src/till-navigation.ts`, add `paid` as a Pay child of `pay` or `share`. Reuse
   `backFromPayChild`, `leavePayChild` and stale Forward repair. Retire completed tender steps
   before entering Paid. Use the existing replacement and duplicate-skip logic on Next, Pay the
   rest or invalidation. **Change the number of guests** removes Paid before returning to Split.
   Leave the final-receipt replacement and the in-flight reader lock on their existing paths.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, derive eligibility from the Paid screen and
   `nextOffered` with the same predicate the renderer uses. Sync the step from the widget after
   the payment result and balance update, outside render, through its existing separate Pay
   history link. A late outcome that updates the same Paid screen keeps its current step. When
   the screen goes away, retire the step. On browser Back or Escape, use `#takeNext`'s existing
   local continuation without another history write from the history callback. Resume at the
   current guest’s form, or Whole bill after a contribution, and keep the taken payment and
   pending-card bookkeeping. Keep the 2,500-line cap by moving the Take the next footer from
   `#nextActions` to `apps/till/src/widgets/payment-taken.ts`, passing its existing values and
   callbacks. This moves the template without changing its layout or text.
4. Run the changed browser file, the `bill-pay-dialog.test.ts` next-guest cases, Till typecheck,
   the history-length and file-cap guards. Record Back at phone width. Document the new step in
   `docs/developers/design-system.md` and `apps/server/src/guide/{en,es}/table-service.md`, and keep
   the other payment screens in `docs/backlog.md`.

Allow three hours to open the PR. Estimate code **+70–95 / −25–35**, tests **+65–100 / −0**.
