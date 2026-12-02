# Pay and Split history (A1766 slice 2)

Browser and till Back return from Split to Pay and then to Order or Counter. Keep editing
preserves the amount, screen and address. The receipt replaces Pay. Done replaces its entry
with the usual return screen. [Design decisions 4–6](../specs/2026-12-01-till-browser-back-design.md)

The watcher’s 2 December 06:37 note in Lane K `questions.md` cites the owner’s approval of the
address proposal on 1 December at 14:26:48, “ok … all as proposed” (waitron-4b,
`634843c1-c90d-4865-8df4-6df4ace8ef74.jsonl`). Claude reviewed the plan, and the watcher
cleared slice 2 and its Forward fallback on 2 December at 15:37.

1. **Table Pay, Split and receipt.** Reuse `TillNavigation`, `UrlStateController` and
   `NavigationGuard` in `apps/till/src/{navigation,till-navigation}.ts` for bill-bound
   `/payment/pay`, `/payment/split`, `/payment/share` and `/payment/receipt` steps. Keep the
   preceding screen and its address. Use the existing draft checks and keep the current entry
   while tender is in flight or confirmation is locked. Start from Split adds the share step
   because the share’s own Back returns to Split. Reuse `SplitOpening` and `ShareRun` and move
   the chooser wiring from `widgets/bill-pay-dialog.ts` to its existing `split-equally-pay.ts`
   so the dialog stays within its cap. Other inner payment screens remain for slice 3.
2. **Close payment steps.** Add hooks at the existing open and close paths in `till-app.ts`.
   Keep history rules in `till-navigation.ts`. Apply them to presented Pay, Parts, ordinary
   Pay and Pay next. Parts replaces the payment step. Pay next replaces the receipt with the
   next bill before pushing Pay. Settle the open step in `TillNavigation` after the close and
   receipt outcome are known. `#showPaidTicket` closes Pay before showing the receipt. Pass that
   outcome to the same settlement point so the matching receipt takes the entry, including for
   items paid while the source bill stays open. Escape, refusal and closure without a receipt
   retire the entry there. Skip its old Pay and Split
   steps on Back. Use `settlementFlow` for the established Done destination. A partial share
   that keeps Pay open keeps its payment entry. A receipt without a payment step keeps its
   current route. Forward, reload and direct links to payment steps replace them with a valid
   parent. History sends no order or payment writes.
3. **Counter collect and Pay.** Add collect after Place or Waiting and include Find a bill’s
   collection or Pay window. If a separate window opens from collect, Back closes it to
   collect. Back from collect uses `#releaseCounterOrder` and returns to the preceding
   Counter view. The placed order stays in Waiting. A payment of selected items that leaves
   Counter Pay open keeps its entry. The wide in-screen tender panel keeps its existing behavior.

Run the new cases red first. URL parsing and the draft guard keep their own tests.
`till-app-handheld-pay.test.ts` checks which entry the till pushes, replaces or goes back to,
the fallback screen, and one Keep editing case for Pay. Include a share receipt after Pay closes.
Keep the paid-screen Back case's no-push and no-replace assertions and assert it went back.
Done replaces its entry. `till-app-counter-payment-window.test.ts` checks collect from Place and
Waiting, Back to the preceding screen and the fallback after a refused or stale Pay.
Keep the wide-panel menu and history checks in `till-app.test.ts`. Run these files and
`widgets/bill-pay-dialog.unsaved.test.ts` with `pnpm --filter @waitron/till exec vitest run`,
then till typecheck. Record the 390 px table sequence and Counter Back. Update the design
system and both `table-service.md` guides under `apps/server/src/guide/` with each change.

Budget three hours per PR. Estimate 160–220 production and 180–240 test lines for table Pay,
then 70–110 production and 90–140 test lines for Counter, with the usual review and push checks.
Limit net additions to `till-app.ts` to 18 lines for table Pay and 10 for Counter. Keep address
and history decisions in `till-navigation.ts` and move any payment outcome mapping needed to
stay under those limits into `state/`. Recheck the file cap against each PR's base.

Record in both PRs and the slice 3 handoff that browser Back on Pay's cash and confirmation
screens closes Pay during slice 2. Pay's own Back returns to the form.
