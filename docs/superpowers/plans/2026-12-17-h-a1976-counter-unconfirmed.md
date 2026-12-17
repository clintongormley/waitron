# A1976-LOOK · Cash and Other card machine at the Counter

## Reuse search

Source trace at `c1dcf711ef`. Till paths start in `apps/till/src/`.

- `rg -n 'paymentWindow|counterPaymentWindow|opensCounterPay' apps/till/src` · With money owing, new orders and collections without an invoice open `widgets/bill-pay-dialog.ts` via `counter-bill-pay` (`till-app.ts:7315–7320,5099`). Set menus also open it. Leave this window to A2092.
- `git show d2a24b12c6` · #5670 landed. Reuse the unavailable buttons from `widgets/presented-pay-dialog.ts:616–674` and `quietTenderActions` (presented bills and Find a bill). Only the message changed in `tender-pay-card.ts`.
- `git diff 482dde1058 7b4f2114ee -- apps/till/src/widgets` · #6178’s local snapshot covers printed part-payments and shared dialogs. Leave those and its `unconfirmed-ways.ts` to lane L.

## Outcome and watcher decision

**The gap is in direct collection.** From **Ready to hand over**, open an unpaid printed bill moved to the Counter, without a set menu. Its invoice bypasses the window (`state/bill-state.ts:358–367`, `screens/till-counter-screen.ts:700–715,906–932`). The till saves a reader timeout against the order (`till-app.ts:3823`). **Cancel** returns to live-looking buttons. Their `unavailable` setting reads only `payQuiet` (`widgets/tender-pay.ts:601–614,782–804`, `widgets/tender-pay-card.ts:347–362,483–489`). The balance check on tap and the client’s check before sending both reject a pending card even with money left to pay (`state/counter-owed.ts:52–57`, `api/client.ts:731–732`).

**17 December, 13:43.** The watcher assigned direct collection to lane E in a separate [A2092](2026-12-16-a2092-card-no-answer.md) pull request after #6333. Lane H has no separate button change. The owner’s 16 December decisions are in `~/waitron-campaign-e/queue.md` under A2092. At 17:58 the owner asked to allow payment of the balance during the wait. At 18:17 the owner said staff choose how to settle the bill when the reader gives up.

[A1976](2026-12-09-a1976-refusal-box.md) lines 501–524 and 557–560 record the 10 Dec answer and 11 Dec split. Under [A2092, “What the owner decided” and “Choice and late answers”](../specs/2026-12-16-a2092-card-no-answer.md) (16 Dec), grey both only while the reader holds everything left. Allow the other €60 on a €120 bill with €60 held, and replacement when the wait ends. A timeout gives neither amount nor deadline (`api/payments-api.ts:549`). Keep this path together in A2092. Replacement and Count as paid wait for the applicable A2093 decisions.

## Current design

[DESIGN, Current drawings](../../../DESIGN.md#current-drawings) · Payment `bd` (till §§7.7–7.11, approved 26 Nov), Counter `c2` (A1988 §4.2) and Find a bill `P1` (A1945 Task 0), approved 9 Dec. Use `t-r2` and [A2037, The red line](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line), approved 13 Dec. No floating box or ✕.

## Pieces used and checks for the proposed A2092 scope

- Read the bill balance when opening direct collection and refresh it after a reader attempt. A local timeout misses a lost reply, a reload and cards started on another till. Reuse the A2092 balance decision before drawing the actions and in both checks above. At #6333 head `e0286ec002`, the pending check in `api/client.ts` still rejects the remainder.
- Pass that decision through `till-app.ts` and `screens/till-counter-screen.ts`. In both tender widgets use `wt-button.unavailable` as in `widgets/quiet-pay.ts` for Cash and manual entry, including Card when there is no reader (`tender-pay-card.ts:145`). Keep it separate from `payQuiet` so **Check again** remains available. Check the original submission even after a tip or reader change. Reuse the order refusal line in `widgets/refusal-box.ts` with one explanation in place of the old pending refusal. Follow DESIGN.md lines 1967–1980 for the single sentence. Ask lane P to record A2092’s narrower greying rule with its pictures.
- Start with a failing printed Ready case in `till-app-counter-owed.test.ts`. Cover full and partial holds, another till, reload, decline and switching orders. In `widgets/tender-pay.owed.test.ts` check each grey tap explains once without opening a form or sending money. Check focus and the accessible description in `widgets/tender-pay.a11y.test.ts`. Verify Check again looks up the original payment without charging. Show lane P both states at 390 and 1024 px in English and Spanish, light and dark.

**Estimate for H** · Zero production and test lines. The balance and reader work needs sizing within A2092 before building.
