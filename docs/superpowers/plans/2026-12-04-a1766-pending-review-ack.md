# A1766 slice 3m. Leave dish review while an acknowledgment loads

When you go Back from dish review to Items while the box is sending an acknowledgment, you stay
on Items when the reply arrives. If you open review again, **View acknowledgment** can start its
own request immediately. This covers addressed dish review at a table and in separate Counter Pay.
[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) keep Back on the
screen below the one you close. The backlog names this late reply explicitly. Other payment
screens and docked Counter Pay keep their pending work.

1. In `apps/till/src/till-app-pay-for-items.test.ts`, reuse `reviewWithRefund` and the existing
   `deferred` helper. In “ignores an acknowledgment reply after Back from dish review”, wait for
   the request to start, go Back to Items, then finish the reply and drain the UI updates. Check
   that Items and its selection remain, no acknowledgment is shown and `pushState` has no new call.
   In “opens a fresh acknowledgment when you return to dish review”, leave and reenter the same
   address, click again while the old reply is held, and check that the new request starts. Finish
   the old reply first and check it does not open or take over the new request. Finish the new
   reply and check Back returns to the reopened review. Run both before changing product code.
   Keep the existing Counter browser cases as checks that it uses the same addressed review.
2. In `apps/till/src/till-navigation.ts`, expose `itemsReviewVisit` as an opaque identity for the
   active `items-review` step using `#currentPay()`. Its `PayStep` object is replaced when another
   review opens, including at the same address. In `apps/till/src/till-app.ts`, let
   `#openingBillRefund` hold a predicate for that visit in place of its empty operation object.
   A new click may replace an operation whose visit has ended. Check the visit before applying
   a reply or showing a load failure. Keep the existing operation identity check when focusing
   the acknowledgment after it has opened and in `finally`, so an older request releases only
   itself. Use the existing bill, operator and view checks, API method and history push.
3. Run the changed browser file, the existing Counter and other acknowledgment cases, Till
   typecheck and the file-size and history guards. Record Back with a held reply at phone width.
   Update `docs/backlog.md` for the work still open. Keep the existing guide instructions if the
   change only makes the Back behavior they already describe reliable.

Budget three hours to open the PR. Estimate code **+12–18 / −4–7**, tests **+45–65 / −0–2**,
and other docs **+1–3 / −1–3**. The box's refund, acknowledgment and print API calls keep their
existing contracts.
