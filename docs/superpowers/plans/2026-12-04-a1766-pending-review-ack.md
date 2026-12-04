# A1766 slice 3m. Leave dish review while an acknowledgment loads

When you go Back from dish review to Items while the box is sending an acknowledgment, you stay
on Items when the reply arrives. If you open review again, **View acknowledgment** can start its
own request immediately. For payment screens with their own Back step, the reply belongs to the
screen that asked for it. If you move to another payment screen, including forward to Cash or
Other card machine confirmation, you stay on that screen. You can start a fresh read wherever
**View acknowledgment** is offered.
[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) keep Back on the
screen below the one you close. Docked Counter Pay and acknowledgments from screens still lacking
Back steps keep their pending work.

1. In `apps/till/src/till-app-pay-for-items.test.ts`, reuse `reviewWithRefund` and `deferred`.
   Test late success and late failure separately. Go Back to Items, settle the reply, and drain
   the UI updates. In each case check that Items and its selection remain, no acknowledgment
   or load failure appears, and `pushState` and `replaceState` have no new calls. Reenter the same
   review address and request the acknowledgment again while the old read is held. Finish the
   old read first and check it neither opens nor releases the new read’s click guard. Finish the
   new read and check Back returns to the reopened review. Cover leaving an addressed Cash
   confirmation with a held reply in the same file. Check that **Give back** on an overpaid bill
   can still open an earlier acknowledgment without a Pay step. Counter Pay uses the same step
   traversal for Back, so rerun its existing cases. Run the four Back cases before changing
   product code, and prove the **Give back** case by removing the fallback in a disposable copy.
2. In `apps/till/src/till-navigation.ts`, add `payVisitGuard(): () => boolean`. Capture
   `#currentPay()` and compare that same object on later calls. When no Pay step was active, the
   guard stays true. In `apps/till/src/till-app.ts`, store this predicate in `#openingBillRefund`
   in place of its empty operation object. A new click may replace an operation whose visit has
   ended. Check the visit before applying a reply or showing a refusal. Keep the existing identity
   check when focusing the acknowledgment after it opens and in `finally`, so an older request
   releases only itself. Preserve the existing bill, operator and view checks, API method and
   history push. Expect at most three net lines in `till-app.ts` under its recorded limit.
3. Run the table and Counter browser files, the other acknowledgment cases, Till typecheck and the
   file-size and history guards. Record Back with a held reply at phone width. Update
   `docs/backlog.md` for the work still open. Keep the guide instructions if the change only makes
   the Back behavior they already describe reliable.

Budget three hours to open the PR. Estimate code **+10–15 / −4–7**, tests **+110–150 / −0–3**,
and other docs **+1–3 / −1–3**. The box's refund, acknowledgment and print API calls keep their
existing contracts.
