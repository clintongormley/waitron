# A1766 slice 3d — Back to the reopened printed bill

After a declined, pending or cancelled card attempt reopens a printed bill, Back from Pay closes
Pay and shows the bill selected by that outcome at the same table. The usual table Back returns
to the opener. Forward over a retired Pay step shows the bill and repairs the address.

Lane K `queue.md`, A1766 Slice 3 handoff, and [design decision 11](../specs/2026-12-01-till-browser-back-design.md#decisions) set the scope.
[Slice 3c](2026-12-03-a1766-items-back.md) records the owner's “ok … all as proposed” on 1 December
at 14:26:48 CET and the watcher's 2 December 15:37 relay (`archive/questions-to-2026-12-02.md:249`).
The watcher assigned the printed bill to 3d on 3 December at 20:28. Base is `c71e4fde8d7` (#5101).
Keep the existing payment outcomes, locks, notices, choices and receipts. Other dialogs, Counter
and payment writes are out of scope.

1. Extend the existing outcome cases in `apps/till/src/till-app-pay-for-items.test.ts` at
   `/pos/`. Before changing code, run actual browser Back after decline and expect closed Pay,
   rendered bill `wo-5` and an address ending in `/table/t4/bill/wo-5`. Give the decoy a lower
   bill number. Check stale Forward and the next Back to the opener by observing arrival at that
   history position, using history write spies and rendered-screen waits. Keep the existing
   pending and cancel assertions and check Back after each result. In the existing pending → decline
   case, assert Back reaches `wo-9` after the second move. Enter Pay once from a directly addressed
   `wo-4` table. Keep the ordinary fallback for a fresh old Pay link or a replacement that is gone.
2. Run the decline case with a bill-draft live refresh following the payment answer before the
   explicit switch finishes. Hold that switch at its existing draft-flush await and deliver the
   new bill list through the live event fixture. Assert that the live read switched the bill before
   releasing the await, then check the same Back outcome. Keep the existing pending-read and
   payment guards; the new checks concern history.
3. In `apps/till/src/till-app.ts`, pass the current Pay and the confirmed change from
   `#reopenedByItems` at `#writeTableAddress`, the common path used by `#showBill` and
   `#followBillsRead`. Use the existing visit and session checks. In `apps/till/src/till-navigation.ts`,
   use that change only when the live table Pay and the bill being shown match. Rebind the current
   Pay entry and its outer return to the new bill, following the phase the window actually displays.
   Match the existing history positions and visit, even if a phase changes during the refresh.
   Use the known Pay parent and the table address captured when Pay opened, including after a
   reload or link when the parent has no recorded step. Reuse retirement and parent traversal
   to pass obsolete Pay steps without a new history entry. After a second move, the same parent
   resolves to the latest confirmed bill. Repair visited addresses by replacement and use the
   usual table, session, device and owing checks before restoring. Fresh links and unrelated entries
   use normal address restoration.

**Build checks.** Run the changed file red then green with `pnpm --filter @waitron/till exec vitest run src/till-app-pay-for-items.test.ts`.
Run the same command with `src/till-app-open-table.test.ts src/till-app-handheld-pay.test.ts` and run Till typecheck.
Run root `product-file-size`, `no-history-length`, `guide-links` and Server `guide-content`. Save a short
phone-width Back and Forward recording in the lane receipts.

Update `docs/backlog.md` and the navigation paragraph in `docs/developers/design-system.md`.
After the printed-receipt paragraph in the English and Spanish `apps/server/src/guide/*/table-service.md`,
tell staff to use Back from Pay to check the bill the till moved them to before retrying.
Estimate code **+60–100 / −8–20**, tests **+75–115 / −0–8**. Budget at most 25 net lines in
`till-app.ts`. Keep `till-navigation.ts` below 1,000 lines. Allow three hours.
