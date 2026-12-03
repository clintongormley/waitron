# A1766 slice 3d — Back to the reopened printed bill

After a declined, pending or cancelled card attempt reopens a printed bill, Back from Pay returns
to the bill the till now shows at that table. The usual table Back then returns to the screen that
opened it. Forward over an old payment step replaces the address with the bill if it is still open.

Lane K `queue.md`, A1766 Slice 3 handoff, and [design decision 11](../specs/2026-12-01-till-browser-back-design.md#decisions) set the scope.
[Slice 3c](2026-12-03-a1766-items-back.md) records the owner's “ok … all as proposed” on 1 December at 14:26:48 CET
and the watcher's 2 December 15:37 relay (`archive/questions-to-2026-12-02.md:249`). Base is `c71e4fde8d75a1920e897153180aad773e6675f9` (#5101).

The cut covers a table's Back path. Keep the existing warnings, selection handling, payment locks,
receipt flows and access checks. Other dialogs, Counter, server code and payment writes are out of scope.

1. Start in `apps/till/src/till-app-pay-for-items.test.ts`. The five existing outcome cases
   passed on base. Keep their assertions for the new bill, warnings and picks.
   Start at `/pos/` before mount and reuse `choosePrintedItems`, the outcome fixtures and the real
   `history.back()`/`history.forward()` pattern with rendered-screen waits. List an owing decoy first.
   Watch the declined case fail before changing code. Back must close Pay and show `wo-5` at the
   replaced `/table/t4/bill/wo-5` address. The next Back must show the original opener.
   Traverse Forward to the repaired bill and over stale Pay, then Back again. Check the bill and URL,
   no old Pay and replacement without a push. Use history write spies; retain the pending warning
   and lock checks. Try Back while the reader is busy, then after the pending or Cancel payment answer
   when permitted. Delay a pending follow-up past a bill switch and check that it leaves the newly chosen bill alone.
   Drop the reopened bill from the read before stale Forward, and open the old Pay URL in a fresh mount.
   Both must use the existing fallback with the decoy available. The open-table suite owns ordinary links.
2. In `apps/till/src/till-app.ts`, carry the specific continuation from `#onBillPaid` through
   `#moveToReopened` → `#switchToBill` → `#showBill` → `#writeTableAddress`. Include the pending
   reread that calls `#moveToReopened` again. Use the bill that the existing outcome code selects.
   Bind the change to the live Pay and its original table visit; after awaits, check the session,
   visit and actual bill chosen so a later switch or reply cannot retarget another visit.
3. In `apps/till/src/till-navigation.ts`, branch at `showTable`/`#openTable`. An ordinary switch
   still replaces its address. For the matching live Pay, replace the bill id in place and keep
   its leave checks and outer return position while the window is open. Keep the payment phase in
   sync with the screen that survives the result so retrying can add steps for the new bill.
   Reuse `#backFromPay` and the parent and retired-step handling in `#skipRetiredPay`. Remember the
   replacement for that exact table return and retire the obsolete payment ancestors. Match epoch,
   position and the recorded old route on arrival, including before skipping any old Pay entries.
   In `onHistory`, resolve retired steps before Pay can reattach, and pass the exact replacement
   bill to `#restoreAddressedTable`. Replace the earlier table entry on arrival once validated,
   preserving its parent and opener. Stale payment entries resolve to that bill with Pay closed and skip
   obsolete stops on Back. Keep the addressed-bill owing check and existing session, device and
   zone checks. Missing targets and unrelated entries use normal fallback. Keep this continuation
   on the recorded steps for this visit so a reused position or a fresh link cannot inherit it.

**Build checks.** Red then green: `pnpm --filter @waitron/till exec vitest run src/till-app-pay-for-items.test.ts`.
Run the same command with `src/till-app-open-table.test.ts src/till-app-handheld-pay.test.ts` for normal switches, links, Pay, locks and receipts. Run `pnpm --filter @waitron/till typecheck`.
Run `pnpm exec vitest run scripts/product-file-size.test.ts scripts/no-history-length.test.ts scripts/guide-links.test.ts` and `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts`.
Save a short phone-width Back and Forward recording in Lane K `receipts/a1766-reopened-bill-back/`.

Update `docs/backlog.md`, the navigation paragraph in `docs/developers/design-system.md` and the printed-bill Items guidance in `apps/server/src/guide/en/table-service.md` and `apps/server/src/guide/es/table-service.md`.
Estimate code **+70–115 / −8–20**, tests **+65–100 / −0–8**. Budget at most 25 net lines in `till-app.ts` to stay below 23,137, and keep `till-navigation.ts` below 1,000. Allow three hours.
