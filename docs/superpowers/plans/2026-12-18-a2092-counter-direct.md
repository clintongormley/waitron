# A2092 · Collect the rest directly at the Counter

**Separate PR after #6333 (`6078de1931`) · 250 production lines and 330 test lines**
estimated, excluding guides. From **Ready to hand over**, collect €60 by cash, reader or
manual card while €60 waits on a €120 printed bill moved to the Counter. A timeout releases nothing.

Owner, 16 Dec 2026 17:58 and 18:17, `~/waitron-campaign-e/queue.md` A2092.
The watcher’s 17 Dec 13:43 instructions (`~/waitron-campaign-e/questions.md:267–272`)
supersede [H’s handoff](2026-12-17-h-a1976-counter-unconfirmed.md).
See the [spec](../specs/2026-12-16-a2092-card-no-answer.md) and [slice 2](2026-12-16-a2092-card-no-answer.md).

## Reuse search

`rg -n 'counterPaymentWindow|opensCounterPay|owedOf|pendingRows|checkBillReaderPayment' apps/till/src`
at `7e62f7d550`. Under `apps/till/src/`, `state/bill-state.ts:358` → `till-app.ts:6769` →
`screens/till-counter-screen.ts:699–714,908–909` selects direct collection for invoiced
orders without set menus. Leave the Pay window unchanged.

## Current design

[Current drawings](../../../DESIGN.md#current-drawings) · Payment `bd` §§7.7–7.11 (26 Nov),
Counter `c2` A1988 §4.2 and Find a bill `P1` A1945 Task 0 (9 Dec), [A2037
`t-r2`](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line) (13 Dec).
Lane P’s `2026-12-16-card-no-answer/NOTES.md` records owner approval of 6–7 on 16 Dec
and watcher clearance of 8 on 17 Dec. Follow DESIGN.md:1866–1870,2041–2048.

## Pieces used and failing tests

Run each case before and after its change with `pnpm --filter @waitron/till exec vitest run src/<file>`.

1. **Collect the remainder · 140 production / 180 test.** Start in `till-app-counter-owed.test.ts`
   with “Ready takes €60 once by each method while another till’s €60 waits”.
   Reuse `state/counter-owed.ts`’s `owedReader` on entry, tap and after payments or checks.
   In `owedOf` and `api/client.ts:736`, allow all three methods only while the placed bill
   still owes the positive amount shown. `outstanding` already excludes holds
   (`apps/server/src/bill-balance.ts:333`). Preserve other callers and cash/manual retries.
   Handle receipt of money without a ticket (`api/client.ts:506,628`) in
   `screens/till-counter-tender.ts`. Refresh in place without reporting failure, handing over
   or opening **An amount** for zero. Test “partial hold leaves €60” in `state/counter-owed.test.ts`
   and “send €60, refuse a changed remainder” in `api/client.test.ts`.
2. **Check the card · 110 production / 150 test.** In `till-app-counter-owed.test.ts`,
   “Check again keeps the original ID after Cancel, lost replies and tip or reader changes”.
   Pass `onSubmission` through `till-app.ts`’s `#payDirectReader`. Match by bill and submission,
   including pending rows after reload. Use `api/payments-api.ts`’s `checkBillReaderPayment`
   even without a reader. Check that missing answers stay unknown, decline frees the hold,
   late replies cannot change another visit and checks never charge.
   In `widgets/tender-pay-card.ts`, replace timeout Retry with **Check again** (`bill_pay.recheck`,
   spinner, no card icon). Keep decline retry. In `widgets/tender-pay.ts`, reuse `pendingRows`
   from `widgets/bill-payments-list.ts` and row styles from `widgets/bill-pay-dialog-styles.ts`.
   Only a full hold greys Cash and Other card machine (Card without a reader) via
   `wt-button.unavailable` as in `widgets/quiet-pay.ts`, independent of `payQuiet`.
   Keep `tender-pay.ts:814`’s `formMessage`. Change only its sentence to
   `deferred_close.payment_unconfirmed`. No `refusal-box.ts`. Test “grey taps explain once
   and open nothing” and “red line above Take another” (`widgets/card-waiting.ts`’s
   `secondCardQuestion`) in `widgets/tender-pay.owed.test.ts`, “grey actions keep focus
   and announce why” in `widgets/tender-pay.a11y.test.ts`.

Update `docs/backlog.md` and `apps/server/src/guide/{en,es}/table-service.md`. No A2093 choices, timers, provider,
refund or fiscal changes. **READY FOR LANE P** with each state at 390/1024 px, English
and Spanish, light and dark. **READY TO LAND** after design review and checks. Owner lands.
