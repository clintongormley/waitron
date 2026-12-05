# A1766 slice 3r. Back from a refund acknowledgment to the second-card question

When you open **View acknowledgment** while Pay is asking about another card, browser Back,
Escape and the acknowledgment’s **Back** return you to the same question. Your amount and any
operation number stay with the payment form, and returning does not start another card payment.
[Design decisions 7–12][design] apply. Paid or **Take the next**, **Give back**, and the historical
view in **Find a bill** stay queued. The owner’s “ok” is recorded in decision 7, and
[the table slice][table] cites the owner’s “all as proposed” at 14:26:48 CET on 1 December.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, use `counterPayLayout` with a balance
   containing both the `completedBillRefund` payment and a different pending reader payment, as
   in `pendingCounterBalance`. Keep the original refund id and bill id. Follow the existing
   Other card machine flow with `OP-17`, open the second-card question, then click the visible
   **View acknowledgment**. First see the acknowledgment render without a push. After the fix,
   assert a single push to `/payment/refund-acknowledgment`, and its Back button returning to `/payment/second-card`
   with the question visible and **View acknowledgment** focused. The question’s own **Back** then returns
   to `/payment/other-card` with `OP-17` and no payment submission. Keep one 390 px separate
   Counter case with `panelInset === 0` and the acknowledgment’s own **Back**.
2. In `apps/till/src/till-app-handheld-pay.test.ts`, reuse the start of the second-card question
   case under `pendingShare`. Pass in the acknowledgment response from `completedBillRefund`.
   After `pendingShare` returns, mock the next balance read with its `pay-own` pending row and the
   completed refund on `pay-1`, then advance the polling interval. Escape and browser Back from
   the acknowledgment return to the question. The next browser Back returns to the same guest’s
   share with the same amount and sent payment count. Reuse that setup for Other card machine becoming unavailable
   with the acknowledgment open, following the existing QR withdrawal case. Assert both views
   close at `/payment/share` and that the next browser Back reaches `/payment/split`. Run the same
   withdrawal check for reader payments becoming unavailable. Keep the existing QR and locked-payment
   checks. Use history spies and real traversal in both files.
3. In `apps/till/src/till-navigation.ts`, add `second-card` to the acknowledgment’s allowed parents
   in `enterPayChild`. The bill Pay dialog already delegates acknowledgment Back and Escape to
   `backFromPayChild`. Reuse its focus return, `payVisitGuard` for a late reply, and the existing
   `retirePayChild` traversal when Other card machine becomes unavailable. In `bill-pay-dialog.ts`,
   use `#retireSecondCard` when the device loses the reader payment option while the question is open.
   Keep the existing confirmation lock and stale-entry checks.
4. Run both changed Chromium files, Till typecheck and the root `no-history-length` and
   `product-file-size` guards. Save a handheld Back recording in the lane’s receipts folder. Add
   the second-card question to the acknowledgment paragraphs in `docs/developers/design-system.md`
   and the EN and ES
   `apps/server/src/guide/*/table-service.md` files, run the guide content and link checks, and
   remove that path from A1766 in `docs/backlog.md`.

Three hours to open the PR. Estimate product **+1–12 / −0–2**, tests **+65–100 / −0–5** including
reader withdrawal, and docs **+5–12 / −3–8**. The watcher’s 5 December 15:19 clearance drops the
docked Counter case, adds reader-option withdrawal if the fix is small, and calls for one Claude
run-it review.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
[table]: 2026-12-02-a1766-till-browser-back-table.md
