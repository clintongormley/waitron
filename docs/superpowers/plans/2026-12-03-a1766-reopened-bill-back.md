# A1766 slice 3d — Back to the reopened printed bill

After a declined, pending or cancelled card attempt reopens a printed bill, Back out of Pay
shows the bill selected by that outcome at the same table. Back from Items still goes through Pay
first. Table Back returns to the opener, and stale Forward repairs its address.

Lane K `queue.md`, A1766 Slice 3 handoff, and [design decision 11](../specs/2026-12-01-till-browser-back-design.md#decisions) set the scope.
[Slice 3c](2026-12-03-a1766-items-back.md) records the owner's “ok … all as proposed” on 1 December
at 14:26:48 CET and the watcher's 2 December 15:37 relay (`archive/questions-to-2026-12-02.md:249`).
The watcher assigned the printed bill to 3d on 3 December at 20:28. Base is `c71e4fde8d7` (#5101).
Claude reviewed the plan and its revision. The watcher cleared a smaller implementation on
3 December at 22:27 in Lane K `questions.md`, with one hour to open the PR.
Keep the existing payment outcomes, locks, notices, choices and receipts. Other dialogs, Counter
and payment writes are out of scope.

1. Extend the existing outcome cases in `apps/till/src/till-app-pay-for-items.test.ts` at
   `/pos/`. Before fixing, run browser Back after decline. Expect Items → Pay on `wo-5`, then
   Back to the rendered bill at `/table/t4/bill/wo-5`. Drive Back to the opener and check its actual
   history position. Drive stale Forward and check the URL, screen and replace without push.
   Use history write spies and rendered-screen waits. Use an owing decoy bill #1 that was not
   left unpaid in both the decline and directly linked table cases. Keep the existing pending and
   cancel assertions. In the pending → decline case, Back out of Pay reaches `wo-9` after the second
   move. Cancel uses the same answer handler as decline.
2. Run the decline case with a bill-draft live refresh following the payment answer before the
   explicit switch finishes. Hold that switch at its existing draft-flush await and deliver the
   new bill list through the live event fixture. Assert that the live read switched the bill before
   releasing the await, then check the same Back outcome. In the held-switch variant where the
   waiter leaves Pay first, check Forward after the move stays on the reopened bill.
3. Use `#writeTableAddress`, shared by `#showBill` and `#followBillsRead`, to keep Pay's current
   step when it is open on the reopened bill. In `apps/till/src/till-navigation.ts`, replace the
   current step's bill and keep its place. Repair a surviving Pay step as Back reaches it. Use
   the existing parent traversal and retirement. In `apps/till/src/till-app.ts`, try `reopenedTo`
   when the bill in an arriving table address is no longer owing, keeping the table, session,
   device and owing checks and the Floor fallback when there is no replacement.

**Build checks.** Run the changed file red then green with `pnpm --filter @waitron/till exec vitest run src/till-app-pay-for-items.test.ts`.
Run the same command with `src/till-app-open-table.test.ts src/till-app-handheld-pay.test.ts` and run Till typecheck.
Run root `product-file-size`, `no-history-length`, `guide-links` and Server `guide-content`. Save a short
phone-width Back and Forward recording in the lane receipts.

Update `docs/backlog.md` and the navigation paragraph in `docs/developers/design-system.md`.
In the English and Spanish `apps/server/src/guide/*/table-service.md#pay-window`, fold Back
from Pay into the existing instruction to check the bill before retrying a card.
Estimate code **+30–45 / −5–12**, tests **+85–125 / −0–8**. Keep both files within their caps.
