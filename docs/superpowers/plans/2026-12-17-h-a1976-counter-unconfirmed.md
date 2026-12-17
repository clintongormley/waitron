# A1976-LOOK · Cash and Other card machine at the Counter

## Reuse search

Source trace at `c1dcf711ef`. Till paths start in `apps/till/src/`.

- `rg -n 'paymentWindow|counterPaymentWindow|opensCounterPay' apps/till/src` · With money owing, new orders and collections without an invoice open `widgets/bill-pay-dialog.ts` via `counter-bill-pay` (`till-app.ts:7315–7320,5099`). Set menus also open it. Leave this window to A2092.
- `git show d2a24b12c6` · #5670 landed. Reuse the unavailable buttons from `widgets/presented-pay-dialog.ts:616–674` and `quietTenderActions` (presented bills and Find a bill). Only the message changed in `tender-pay-card.ts`.
- `git diff 482dde1058 7b4f2114ee -- apps/till/src/widgets` · #6178’s local snapshot covers printed part-payments and shared dialogs. Leave those and its `unconfirmed-ways.ts` to lane L.

## Outcome and watcher decision

**The gap is in direct collection.** From **Ready to hand over**, open an unpaid printed bill moved to the Counter, without a set menu. Its invoice bypasses the window (`state/bill-state.ts:358–367`, `screens/till-counter-screen.ts:700–715,906–932`). The till saves a reader timeout against the order (`till-app.ts:3823`). **Cancel** returns to live-looking buttons. Their `unavailable` setting reads only `payQuiet` (`widgets/tender-pay.ts:601–614,782–804`, `widgets/tender-pay-card.ts:347–362,483–489`). The balance check on tap and the client’s check before sending both reject a pending card even with money left to pay (`state/counter-owed.ts:52–57`, `api/client.ts:731–732`).

**Watcher, can lane E include direct collection in [A2092](2026-12-16-a2092-card-no-answer.md)?** Recommend yes. [A1976](2026-12-09-a1976-refusal-box.md) lines 501–524 and 557–560 record the 10 Dec answer and 11 Dec split. Under [A2092, “What the owner decided” and “Choice and late answers”](../specs/2026-12-16-a2092-card-no-answer.md) (16 Dec), grey both only while the reader holds everything left. Allow the other €60 on a €120 bill with €60 held, and replacement when the wait ends. A timeout gives neither amount nor deadline (`api/payments-api.ts:549`). **Hold H’s change** unless E supplies that decision per bill and leaves the buttons to H.

## Current design

[DESIGN, Current drawings](../../../DESIGN.md#current-drawings) · Payment `bd` (till §§7.1–7.11, approved 26 Nov), Counter `c2` (A1988 §4.2) and Find a bill `P1` (A1945 Task 0), approved 9 Dec. Use `t-r2` and [A2037, The red line](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line), approved 13 Dec. No floating box or ✕.

## Pieces used and files if H takes the buttons

- [ ] **Test first.** In `till-app-counter-owed.test.ts`, tap Card then Cancel. Check full and partial holds, release, decline and switching orders. In `widgets/tender-pay.owed.test.ts`, each grey tap must explain once without a read, form or payment. In `widgets/tender-pay.a11y.test.ts`, check focus, `aria-disabled` and `aria-description` on both inner buttons. Run `pnpm --filter @waitron/till exec vitest run till-app-counter-owed.test.ts tender-pay.{owed,a11y}.test.ts`. Expect the full-hold case to fail on live buttons.
- [ ] Pass E’s answer through `till-app.ts` and `screens/till-counter-screen.ts` to `widgets/tender-pay.ts` and `widgets/tender-pay-card.ts`. Follow `widgets/quiet-pay.ts:382–383,414–415` using `packages/ui-core/src/components/wt-button.ts`’s `unavailable`. Stop each tap before checks or reads. Show `i18n/strings.ts`’s `deferred_close.payment_unconfirmed` once through `widgets/refusal-box.ts`’s order line. Leave reader checks, balance rules and timing to E. Rerun to green.
- [ ] **Lane P** gets before tap, explanation and released buttons beside the drawings at 390 and 1024 px, English and Spanish, light and dark. Keep pictures local.

**H estimate** · No separate work if E includes it. If split, about 40 production lines and 85 test lines.
