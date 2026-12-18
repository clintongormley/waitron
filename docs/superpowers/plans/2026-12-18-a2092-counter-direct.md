# A2092 · Collect the rest directly at the Counter

**Two PRs after #6333 (`6078de1931`) · 320 production lines and 420 test lines**
estimated, excluding guides. From **Ready to hand over**, collect €60 by cash, reader or
manual card while €60 waits on a €120 printed bill moved to the Counter. A timeout releases nothing.

Owner, 16 Dec 2026 17:58 and 18:17, `~/waitron-campaign-e/queue.md` A2092.
The watcher’s 17 Dec 13:43 instructions (`~/waitron-campaign-e/questions.md:267–272`)
supersede [H’s handoff](2026-12-17-h-a1976-counter-unconfirmed.md).
The watcher cleared this split on 18 Dec at 01:02, including the 01:00 second-card decision
(owner’s A2091 answer in `desk/done/20261216-1811`). Build PR A first.
See the [spec](../specs/2026-12-16-a2092-card-no-answer.md) and [slice 2](2026-12-16-a2092-card-no-answer.md).

## Reuse search

`rg -n 'counterPaymentWindow|opensCounterPay|owedOf|pendingRows|checkBillReaderPayment|secondCardQuestion|secondCardPay' apps/till/src`
at `725d243868`. Under `apps/till/src/`, `state/bill-state.ts:358` → `till-app.ts:6769` →
`screens/till-counter-screen.ts:699–714,908–909` selects direct collection for invoiced
orders without set menus. Reuse `secondCardQuestion` (`widgets/card-waiting.ts:32–48`).
Do not use `secondCardPay` (`widgets/quiet-pay.ts:292–316`). Leave the Pay window unchanged.

## Current design

[Current drawings](../../../DESIGN.md#current-drawings) · Payment `bd` §§7.7–7.11 (26 Nov),
Counter `c2` A1988 §4.2 and Find a bill `P1` A1945 Task 0 (9 Dec), [A2037
`t-r2`](../specs/2026-12-13-a2037-one-look-per-error-design.md#the-red-line) (13 Dec).
Lane E questions.md, watcher 17 Dec 12:36, on A2091: “16 Dec 18:14: frames 1, 3, 5, 6 and 7 (en-390).”
For 8, “Frames 4 and 8 were never shown to the owner. Build them anyway”. Follow DESIGN.md:1866–1870,2041–2048.

## Pieces used and failing tests

Run each case before and after its change with `pnpm --filter @waitron/till exec vitest run src/<file>`.

### PR A · Cash and Other card machine · 180 production / 230 test

- Use `state/counter-owed.ts`’s `owedReader` on entry, tap and after payments or checks.
  The screen can lag the box. Ignore replies for another order or visit. Test a partial hold
  in `state/counter-owed.test.ts`. Use the placed order’s positive `outstanding` in `owedOf`.
  It excludes holds (`apps/server/src/bill-balance.ts:333`).
- Pass a direct Counter setting and displayed amount through `collectOrder` to `#payWholeBill`.
  Only that setting permits a pending card at `api/client.ts:736` and returns the received
  payment and balance without a ticket at :628. Preserve cash and manual retries.
- In `api/client.test.ts` verify a changed remainder stops the send and Find a bill and
  presented callers still refuse pending payments. Extend :8055–8061 with one parameterised
  test asserting `bill.payments_received` for every other caller receiving cash without a ticket.
- In `till-app-counter-owed.test.ts` take €60 once by each method while another till’s €60
  waits. At `screens/till-counter-tender.ts:807` show the returned €40 change for €100 cash.
  Verify an in-place refresh with no handover or Paid while the card waits.

### PR B · Reader, pending payments and Check again · 140 production / 190 test

- Extend the Counter host in `screens/till-counter-tender.ts:78,466`. Pass the same setting,
  amount and `onSubmission` through the existing `...args` and `#payDirectReader` options
  (`till-app.ts:3619,2268`) to reader `pay` and `#payWholeBill`. Add no lines to `till-app.ts`.
  Test refusal before sending a changed remainder in `api/client.test.ts`. Refresh in place
  for a partial reader result with zero remaining (`screens/till-counter-tender.ts:501–511`).
- Put pending rows, greying and the question in new `widgets/tender-pay-pending.ts`.
  Keep `widgets/tender-pay.ts` from growing. Reuse `bill-payments-list.ts`’s `pendingRows` and
  `bill-pay-dialog-styles.ts`. Keep `tender-pay.ts:814`’s red `formMessage` above the buttons
  and immediately above `secondCardQuestion` when asking (`deferred_close.payment_unconfirmed`).
- Ask before a new reader charge while another card waits, as in `widgets/bill-pay-dialog.ts:967–973,1264–1271`
  and `widgets/quiet-pay.ts:316`. Mirror `till-app-bill-payments.test.ts:7939–7955` in
  `till-app-counter-owed.test.ts`. Assert the red line sits above the question. Opening it
  and pressing **Back** send nothing. **Take another** charges the refreshed €60 remainder once.

Show exactly one **Check again** (`bill_pay.recheck`) per payment, with a spinner only while checking.

| State | Control that checks |
| --- | --- |
| Part held | Each pending row checks its own payment. The reader offers the remainder. |
| Whole amount held | The reader button reads **Check again** with no card icon (DESIGN.md:2041). Only other pending rows keep their check. |
| No reader button | Each pending row checks its own payment, even for a full hold. |
| Timeout view | Replace Retry in `widgets/tender-pay-card.ts` with **Check again** for the saved submission. Suppress its other checks. |

Call only `api/payments-api.ts`’s `checkBillReaderPayment` with the bill and row submission ID
or the original ID saved for a lost reply. Missing stays unknown. Reconcile a matching cached
attempt first. A check never charges. Require a separate press for a refreshed positive remainder.
In `till-app-counter-owed.test.ts` cover Cancel, changed tip or reader, reload, decline, an attempt
resolved elsewhere and a missing send alongside another till’s hold.

Only a full hold greys **Cash** and **Other card machine** via `wt-button.unavailable` as in
`widgets/quiet-pay.ts`, separate from `payQuiet`. Test one check per payment, no card icon on
the full-hold button, and grey taps opening no form, sending nothing and showing one explanation
in `widgets/tender-pay.owed.test.ts`. Check focus and reason in `widgets/tender-pay.a11y.test.ts`.

## Both PRs

Print or email every issued receipt or invoice. Update `docs/backlog.md` and
`apps/server/src/guide/{en,es}/table-service.md`. No A2093 choices, timers, provider,
refund or fiscal changes. **READY FOR LANE P** for each PR with pictures of each state
at 390/1024 px, English and Spanish, light and dark. **READY TO LAND** after design
review and checks. Owner lands.
