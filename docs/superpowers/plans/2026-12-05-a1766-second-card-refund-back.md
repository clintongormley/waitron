# A1766 slice 3r. Back from a refund acknowledgment to the second-card question

When you open **View acknowledgment** while Pay is asking about another card, browser Back,
Escape and the acknowledgment’s **Back** return you to the same question. Your amount and any
operation number stay with the payment form, and returning does not start another card payment.
[Design decisions 7–12][design] apply. Paid or **Take the next**, **Give back**, and the historical
view in **Find a bill** stay queued. [The table slice][table] records the watcher’s relay of the
owner’s 1 December address decision.

1. In `apps/till/src/till-app-counter-payment-window.test.ts`, use `counterPayLayout` with a balance
   containing both the `completedBillRefund` payment and a different pending reader payment, as
   in `pendingCounterBalance`. Keep the original refund id and bill id. Follow the existing
   Other card machine flow with `OP-17`, open the second-card question, then click the visible
   **View acknowledgment**. First see the acknowledgment render without a push. After the fix,
   assert a single push to `/payment/refund-acknowledgment`, and browser Back to `/payment/second-card`
   with the question visible and **View acknowledgment** focused. The question’s own **Back** then returns
   to `/payment/other-card` with `OP-17` and no payment submission. Exercise the docked Counter and
   the separate window, using the acknowledgment’s own **Back** in the latter.
2. In `apps/till/src/till-app-handheld-pay.test.ts`, reuse the start of the second-card question
   case under `pendingShare`. Include a completed refund from a different payment in the returned
   balance, with `getTenderRefundAcknowledgment` from `completedBillRefund`. Exercise Escape from
   the acknowledgment, then browser Back to the same guest’s share with the same amount. Compare
   the sent payment count with the count before opening the acknowledgment. Use history spies and
   real traversal in both files. Keep the existing QR, reader retirement and locked-payment checks.
3. In `apps/till/src/till-navigation.ts`, add `second-card` to the acknowledgment’s allowed parents
   in `enterPayChild`. The bill Pay dialog already delegates acknowledgment Back and Escape to
   `backFromPayChild`. Reuse its focus return, `payVisitGuard` for a late reply, and the existing
   `retirePayChild` traversal when the question goes away. Verify the last path by withdrawing
   Other card machine with the acknowledgment open and checking that Back skips both retired
   screens. Keep the existing confirmation lock and the checks against re-opening stale entries.
4. Run both changed Chromium files, Till typecheck and the root `no-history-length` and
   `product-file-size` guards. Record Back on a handheld. Add the second-card question to the
   acknowledgment paragraphs in `docs/developers/design-system.md` and the EN and ES
   `apps/server/src/guide/*/table-service.md` files, run the guide content and link checks, and
   remove that path from A1766 in `docs/backlog.md`.

Three hours to open the PR. Estimate product **+1–8 / −0–2**, tests **+65–115 / −0–5** and docs
**+5–12 / −3–8**. Run two Claude reviews because this changes Back beside a payment question.

[design]: ../specs/2026-12-01-till-browser-back-design.md#decisions
[table]: 2026-12-02-a1766-till-browser-back-table.md
