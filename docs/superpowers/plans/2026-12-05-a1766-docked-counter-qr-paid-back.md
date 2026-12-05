# A1766 slice 3p. Back from QR and Take the next beside a Counter order

On a handheld whose Pay panel sits beside the Counter order, Back from the payment QR camera
returns to the same confirmation, and Back from **Take the next** returns to Pay for the amount
still due. Use the existing Pay history and keep the payment and camera flows as they are.
[Design decisions 4, 6–12][design] apply. QR and **Take the next** appear beside the Counter order
only in handheld mode, with a short side of 481–599 CSS pixels and enough width for two panes.
Refund acknowledgments outside dish review remain a separate slice. The receipt after an item
payment keeps its existing step.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, reuse `dockedCounterPay` with a
   screen-size input at 1100 × 550 and set `smallScreen`, the fourth `sentWaitingOrder` argument
   after `entry`. Assert both `handheld` and a positive `panelInset`. Use the Cash confirmation
   setup and the equipment row's QR button. Check `/payment/qr` and that Back and Escape return
   to `/payment/confirm` with the same amount. Physical hardware is unverified.
2. Add a docked handheld version of “Escape from Take the next returns to separate phone Counter
   Pay” using the 35.00 `placed-order` fixture. Choose a 2.00 contribution with `choosePayWay`,
   use `type` for `amount` and `tendered`, and use `takeBillPaymentFromDialog`. Once the cash stub
   takes the payment, answer the balance reads with 2.00 received, 33.00 outstanding and that one
   payment. Check that `/payment/paid` is added once and that Back returns to the same Pay bill
   with 33.00 due. Add a docked handheld arm to the existing paid-dishes test's browser Back case.
   The receipt replaces Pay and Back skips the payment screens. Run the new QR and **Take the next**
   cases first and verify they fail because the address stays on the screen beneath them. The
   existing handheld Pay cases cover the other exits and Forward.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, remove the three `#separatePay` checks from QR's
   Escape handler, `#syncPaidStep` and QR opening. Keep equipment eligibility, the reader and
   confirmation locks, tender submission and receipt routing as they are. Reuse `till-navigation.ts`'s
   existing parent checks, retirement and stale Forward handling.
4. Rerun the Counter and handheld Pay Chromium files, Till typecheck and the root
   `no-history-length` and `product-file-size` guards. Save a recording in the lane receipts.
   Drop the layout restriction in the QR sentence in `docs/developers/design-system.md` and the
   finished QR and Paid work from `docs/backlog.md`. Check both `table-service.md` guide twins.

Three hours to open the PR. Estimate code **+0–4 / −3–8**, tests **+50–80 / −0–5** and
other docs **+4–10 / −3–8**.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
