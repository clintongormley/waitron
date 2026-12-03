# A1766 slice 3d — Back to the reopened printed bill

After a declined, pending or cancelled card attempt reopens a printed bill, Back out of Pay
shows the bill selected by that outcome at the same table. Back from Items still goes through Pay
first. Table Back returns to the opener, and stale Forward repairs its address.

Lane K `queue.md`, A1766 Slice 3 handoff, and [design decision 11](../specs/2026-12-01-till-browser-back-design.md#decisions) set the scope.
[Slice 3c](2026-12-03-a1766-items-back.md) records the owner's “ok … all as proposed” on 1 December
at 14:26:48 CET and the watcher's 2 December 15:37 relay (`archive/questions-to-2026-12-02.md:249`).
The watcher assigned the printed bill to 3d on 3 December at 20:28. Base is `c71e4fde8d7` (#5101).
Keep the existing payment outcomes, locks, notices, choices and receipts. Other dialogs, Counter
and payment writes are out of scope.

1. Extend the existing outcome cases in `apps/till/src/till-app-pay-for-items.test.ts` at
   `/pos/`. Before fixing, run browser Back after decline. Expect Items → Pay on `wo-5`, then
   Back to the rendered bill at `/table/t4/bill/wo-5`. Drive Back to the opener and check its actual
   history position. Drive stale Forward and check the URL, screen and replace without push.
   Use history write spies and rendered-screen waits. Use an owing decoy bill #1 that was not
   left unpaid in both the decline and directly linked table cases. Keep pending and cancel
   assertions, and check Back after each result. In the pending → decline case, Back out of Pay
   reaches `wo-9` after the second move. Fresh old Pay links and gone replacements fall back.
2. Run the decline case with a bill-draft live refresh following the payment answer before the
   explicit switch finishes. Hold that switch at its existing draft-flush await and deliver the
   new bill list through the live event fixture. Assert that the live read switched the bill before
   releasing the await, then check the same Back outcome. In the held-switch variant where the
   waiter leaves Pay first, check Forward after the move stays on the reopened bill.
3. In `apps/till/src/till-app.ts`, pass the current Pay and the confirmed change from
   `#reopenedByItems` at `#writeTableAddress`, the common path used by `#showBill` and
   `#followBillsRead`. Use the existing visit and session checks. In `apps/till/src/till-navigation.ts`,
   use that change only when Pay's visit and target match and the table address still names the
   predecessor. Rebind the Pay entry, its surviving Pay parent screen and its outer return.
   Match the history positions and visit even if the current phase changes during refresh.
   Capture the table address when Pay opens so the parent also works after a reload or link.
   Reuse parent traversal and retirement for obsolete steps. If Pay closed during the switch,
   resolve the retired entries to the bill on Forward without reviving Pay. A second move
   updates the same table return. Replace addresses on arrival, keeping the existing table,
   session, device and owing checks. Fresh links and unrelated entries keep ordinary restoration.

**Build checks.** Run the changed file red then green with `pnpm --filter @waitron/till exec vitest run src/till-app-pay-for-items.test.ts`.
Run the same command with `src/till-app-open-table.test.ts src/till-app-handheld-pay.test.ts` and run Till typecheck.
Run root `product-file-size`, `no-history-length`, `guide-links` and Server `guide-content`. Save a short
phone-width Back and Forward recording in the lane receipts.

Update `docs/backlog.md` and the navigation paragraph in `docs/developers/design-system.md`.
In the English and Spanish `apps/server/src/guide/*/table-service.md#pay-window`, fold Back
from Pay into the existing instruction to check the bill before retrying a card.
Estimate code **+60–100 / −8–20**, tests **+75–115 / −0–8**. Budget at most 25 net lines in
`till-app.ts`. Keep `till-navigation.ts` below 1,000 lines. Allow three hours.
