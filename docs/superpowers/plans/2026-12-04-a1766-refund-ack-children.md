# A1766 slice 3j. Back from a refund acknowledgment over a full-form confirmation

When you open **View acknowledgment** from a part-paid Counter bill’s confirmation in **Find a
bill**, browser Back, Escape and the acknowledgment’s **Back** return you to that confirmation
with the checked amount still there. The confirmation shares the full form’s `/payment/pay`
address. [Design decisions 7–12](../specs/2026-12-01-till-browser-back-design.md#decisions)
record the owner’s “ok” to giving every dialog a step. Confirmations with their own address,
dish review, other untracked acknowledgment screens and docked Counter Pay remain open work.

1. In `apps/till/src/till-app-handheld-pay.test.ts`, extend “Escape from a refund acknowledgment
   returns to separate Counter Pay.” Keep its full-form assertions. After Continue opens
   confirmation, assert one push to `/payment/refund-acknowledgment`. Watch that fail against
   the old zero-push behavior. On successive opens, use browser Back, Escape and the
   acknowledgment’s Back. Check `/payment/pay`, the confirmation’s checked amount and focus on
   **View acknowledgment**. The existing table cases cover stale Forward and printing.
2. In the same file, use the existing unanswered-payment fixture to cover a locked confirmation.
   Opening the acknowledgment adds no step, and its own Back closes it with the confirmation
   still locked. The lock blocks traversal. Keep that refusal and the current in-place close.
3. In `apps/till/src/widgets/bill-pay-dialog.ts`, let `canTrackRefundAcknowledgment` accept a
   preview in the separate full form, which uses `qrHistory` for its children. Require
   `!confirmationLocked`. Keep the exclusions for dish review and **Take the next**. Reuse the
   existing `pay` parent, acknowledgment close event, focus return and forced-close retirement.
   The app already checks the reply before adding the step. Keep the dialog within 2,500 lines.
4. Run the changed browser file, the focused table acknowledgment cases, Till typecheck and the
   product-file-size and no-history-length guards. Record Back at phone width. Update the
   acknowledgment paragraph in `docs/developers/design-system.md` and `docs/backlog.md`. Keep the
   remaining screens on the backlog.

Budget three hours to open the PR. Estimate code **+6–8 / −6–8** and tests **+40–65 / −2–5**.
