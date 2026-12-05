# A1766 slice 3p. Back from QR and Take the next beside a Counter order

On a handheld whose Pay panel sits beside the Counter order, Back from the payment QR camera
returns to the same confirmation, and Back from **Take the next** returns to Pay for the amount
still due. Use the existing Pay history and keep the payment and camera flows as they are.
[Design decisions 4, 6–12][design] apply. Refund acknowledgments outside dish review remain a
separate slice. The receipt after a final or item payment keeps its existing step.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, reuse `dockedCounterPay` with a
   handheld arm at 1100 × 550. Use `sentWaitingOrder`'s `smallScreen` input and assert both
   `handheld` and a positive `panelInset`. The rules can overlap on a device with a short screen
   side of 481–599 CSS pixels and enough width for two panes (`layout.ts`,
   `widgets/chooser-styles.ts`, `screens/order-columns.ts`). The test exercises that combination
   for consistency. Physical hardware is unverified. Use the existing Cash confirmation setup and
   the equipment row's QR button. Check `/payment/qr` and that Back, Escape and the camera's Back
   restore `/payment/confirm` and the same amount. Forward leaves confirmation in place. Reuse
   `@waitron/ui/test/qr-camera.js` for a successful scan that retires QR before the equipment
   pick. Back then leaves confirmation in one step and keeps the entered tender. No tender is sent.
2. Add a docked handheld version of “Escape from Take the next returns to separate phone Counter
   Pay” using the 35.00 `placed-order` fixture. Choose a 2.00 contribution with `choosePayWay`,
   use `type` for `amount` and `tendered`, and use `takeBillPaymentFromDialog`. Once the cash stub
   takes the payment, answer the balance reads with 2.00 received, 33.00 outstanding and that one
   payment. Check that `/payment/paid` appears once, and that Back and **Take the next** each return
   to the same Pay bill with 33.00 due. Use fresh fixtures for each exit. After browser Back, Forward
   keeps Pay on screen. Back leaves Pay in one step. The payment request is sent once. Add a
   docked handheld arm to the existing paid-dishes test's browser Back case. The receipt replaces
   Pay and Back skips the payment screens. Run the new QR and Take the next cases first and verify
   they fail because the address stays on the screen beneath them. Keep the existing assertions.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, let the QR presenter and its Escape handler use
   the existing QR step when the panel is docked. Let `#syncPaidStep` use the available
   `#separatePayHistory` in both layouts, keeping its busy check and the existing conditions for
   displaying the result. Reuse `till-navigation.ts`’s existing parent checks, retirement and
   stale Forward handling. Keep equipment eligibility, the reader and confirmation locks, tender
   submission and receipt routing as they are.
4. Rerun the Counter and handheld Pay Chromium files, Till typecheck and the root
   `no-history-length` and `product-file-size` guards. Save a recording in the lane receipts.
   Update `docs/developers/design-system.md` and `docs/backlog.md` for the tested docked Cash QR
   and **Take the next** paths. Check the English and Spanish `table-service.md` twins for Back
   wording. The existing final-payment receipt cases remain in the focused files.

Three hours to open the PR. Estimate code **+4–10 / −3–8**, tests **+110–155 / −0–20** and
other docs **+4–10 / −3–8**.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
