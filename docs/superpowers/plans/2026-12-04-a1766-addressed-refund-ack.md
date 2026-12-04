# A1766 slice 3k. Back from a refund acknowledgment to payment confirmation

When you open **View acknowledgment** over a Cash or Other card machine confirmation with its
own `/payment/confirm` address, browser Back, Escape and the acknowledgment’s **Back** return
you to the checked amount and tip. [Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions)
record the owner’s “ok” to giving every dialog a step. Dish review on its own, other untracked
acknowledgment screens and docked Counter Pay remain open work.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, reuse the Cash confirmation from a guest’s
   share and seed a completed refund for bill `wo-4`. Assert that **View acknowledgment** pushes
   `/payment/refund-acknowledgment` once. Watch that fail on the base version. Then test browser
   Back, Escape and **Back** on successive opens. Check `/payment/confirm`, the checked amount
   and edited tip, focus on **View acknowledgment**, and a closed discard prompt. Forward
   replaces the retired acknowledgment entry with confirmation.
2. In the same browser file, clear the open confirmation’s `preview`, as the QR retirement case
   does. Check that the acknowledgment closes and `/payment/cash` shows with focus on the
   tendered amount. Back skips the retired confirmation and duplicate Cash entry. Also set
   `confirmationLocked` while a tracked acknowledgment is open. Check that it closes in place
   and leaves the locked confirmation at `/payment/confirm`. Keep the existing Counter test for
   an acknowledgment opened after locking.
3. In `apps/till/src/till-navigation.ts`, allow the acknowledgment child from `confirm`, `pay`
   and `share`. Keep Paid’s existing two parents. On retirement of a parent, replace the
   acknowledgment’s address using the existing surviving step, then call the dialog’s existing
   acknowledgment close event. In `apps/till/src/widgets/bill-pay-dialog.ts`, let
   `canTrackRefundAcknowledgment` admit a preview over an addressed tender (`#tenderChild()`),
   alongside the existing full-form case. Keep the lock and separate-window checks. If an open
   addressed confirmation locks, retire its acknowledgment step in place and close that view.
   Keep the widget within 2,500 lines. In `apps/till/src/till-app.ts`, restore focus to the
   tendered field when the acknowledgment’s trigger has disappeared and Cash still shows.
   The watcher’s 4 December 13:35 clearance also covers withdrawing Cash. Reproduce the
   confirmation staying on screen under the guest’s share address first, then close it with the
   existing edit event before retiring Cash. Leave it for the next slice if it needs more than
   about 30 product lines.
4. Rerun the handheld browser file, the table acknowledgment cases, Till typecheck and the
   file-size and no-history-length guards. Record Back at phone width. Update the acknowledgment
   paragraph in `docs/developers/design-system.md` and the English and Spanish `table-service.md`
   guides under `apps/server/src/guide/`. Update `docs/backlog.md` for the work still open.

Budget three hours to open the PR. Estimate code **+18–28 / −7–14**, tests **+65–100 / −0–8**
and docs **+7–12 / −4–8**, apart from this plan.
