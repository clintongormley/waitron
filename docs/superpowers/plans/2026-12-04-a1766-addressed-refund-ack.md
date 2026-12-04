# A1766 slice 3k. Back from a refund acknowledgment to payment confirmation

When you open **View acknowledgment** over a payment confirmation at `/payment/confirm`,
browser Back, Escape and the acknowledgment’s **Back** return you to the same confirmation
with your amount and tip choices intact. If the till withdraws the confirmation while the
acknowledgment is open, it returns you to the payment screen that is still available.
[Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions) record the
owner’s “ok” to giving every dialog a step. Dish review on its own, other untracked
acknowledgment screens and docked Counter Pay remain open work.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, reuse the Cash confirmation from a guest’s
   share and seed a completed refund on the bill. After **View acknowledgment**, assert one
   push to `/payment/refund-acknowledgment`. Run the case and watch that assertion fail on
   main. Reopen for browser Back, Escape and the acknowledgment’s **Back**. Each returns to
   `/payment/confirm` with the checked amount and edited tip, focus on **View acknowledgment**,
   and no discard prompt. Forward retires the closed acknowledgment and leaves confirmation.
2. In that browser file, open the acknowledgment again and withdraw the Cash method at the
   dialog’s existing `takesCash` input. Check that the acknowledgment and confirmation close
   together, the address returns to the share, and Back skips the retired Cash and confirmation.
   Keep the existing locked Counter confirmation test for closing an untracked acknowledgment
   in place. Leave payment submission and lock decisions alone.
3. In `apps/till/src/till-navigation.ts`, allow `enterPayChild("refund-acknowledgment")` from
   `confirm`, `pay` and `share`. Keep Paid’s existing two parents. When `retirePayChild` replaces
   an open acknowledgment because its confirmation or method retires, close its view via the
   existing `leavePayChild` event as the address changes. In
   `apps/till/src/widgets/bill-pay-dialog.ts`, accept a confirmation with existing Pay history
   while keeping the lock, separate-window and **Take the next** checks. Keep the widget at or
   below 2,500 lines. Reuse the current acknowledgment fetch, printing and focus return.
4. Rerun the handheld browser file, the table acknowledgment cases, Till typecheck and the
   file-size and no-history-length guards. Record Back at phone width. Update the acknowledgment
   text in `docs/developers/design-system.md` and the English and Spanish `table-service.md`
   guide twins under `apps/server/src/guide/`. Update `docs/backlog.md` for the work still open.

Budget three hours to open the PR. Estimate code **+12–20 / −4–8** and tests **+65–95 / −0–8**.
