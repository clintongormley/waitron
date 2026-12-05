# A1766 slice 3q. Back from a refund acknowledgment beside a Counter order

When Pay sits beside the Counter order on a till or handheld, **View acknowledgment** adds
one step from Pay or an addressed Cash or Other card machine confirmation. Browser Back,
Escape and the view’s **Back** return you to the same screen with the amount and choices you
had there. [Design decisions 7–12][design] apply. **Check again** keeps its payment lock and
the acknowledgment’s **Back** closes it in place. The second-card question, Paid or **Take
the next**, Give back, and the historical view in Find a bill stay queued. [The table slice][table]
records the watcher’s relay of the owner’s address decision on 1 December.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, use `counterPayLayout` with
   the existing `completedBillRefund` fixture for `placed-order`. Open **View acknowledgment**
   from Pay and from Cash confirmation reached through dish review at 1440 × 900 and 1100 ×
   550. Both layouts must have Pay beside the order. Reuse the dish review’s `previewItemPayment`
   fixture for Cash. At 1440 × 900 also open from Other card machine confirmation reached from
   Pay using the existing manual flow and a preview with a `charged` amount. Clear the push spy
   before pressing **View acknowledgment**. First see the view open without the expected push.
   After the fix, assert one push to `/payment/refund-acknowledgment`, and then the original
   parent address, live Pay controls or checked amount, and focus on **View acknowledgment**.
   Exercise browser Back from Pay, Escape from Cash and the view’s **Back** from Other card machine.
2. In the wide Cash case, open the acknowledgment again and withdraw Cash. Assert dish review
   and Back through Items to Pay without a discard question. The handheld Pay suite already
   checks that an acknowledgment closes in place when confirmation locks and that **Check again**
   keeps its lock (the cases at lines 695 and 9421 when this plan was reviewed).
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, remove the two-pane branch in
   `canTrackRefundAcknowledgment`. Keep its lock, next-guest and preview checks. The existing
   `till-navigation.ts` `enterPayChild` accepts the live parent, including post-payment views
   still addressed as `/payment/pay`. Reuse traversal, retirement, reply validation and focus return.
   Other card machine withdrawal uses the same `willUpdate` path in every layout. #5071 added
   that path, and separate Counter Pay has reached it since #5157.
4. Rerun the Counter payment-window and handheld Pay Chromium files and the existing acknowledgment
   cases in `till-app-pay-for-items.test.ts` and `till-app-bill-payments.test.ts`. Run Till typecheck
   and the root `no-history-length` and `product-file-size` guards. Record Back beside the Counter
   order. Drop the layout qualifiers for Pay, the Cash and Other card machine confirmations and
   dish review in the acknowledgment paragraphs of `docs/developers/design-system.md` and
   the EN and ES `apps/server/src/guide/*/table-service.md` files. Name the remaining paths in
   `docs/backlog.md`.

Three hours to open the PR. Estimate code **+0–4 / −2–5**, tests **+80–120 / −0–5** and
other docs **+5–15 / −5–15**. Run both Claude reviews because the change exposes an additional
Back path next to a payment confirmation that can lock.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
[table]: 2026-12-02-a1766-till-browser-back-table.md
