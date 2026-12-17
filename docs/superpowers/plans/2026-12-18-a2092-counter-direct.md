# A2092 · Collect the rest directly at the Counter

**Separate PR after #6333 (`6078de1931`) · 320 production lines and 420 test lines**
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
Lane E questions.md, watcher 17 Dec 12:36, on A2091: “16 Dec 18:14: frames 1, 3, 5, 6 and 7 (en-390).”
For 8, “Frames 4 and 8 were never shown to the owner. Build them anyway”. Follow DESIGN.md:1866–1870,2041–2048.

## Pieces used and failing tests

Run each case before and after its change with `pnpm --filter @waitron/till exec vitest run src/<file>`.

1. **Collect the remainder · 180 production / 230 test.** In `till-app-counter-owed.test.ts`
   take €60 once by each method while another till’s €60 waits. Use `state/counter-owed.ts`’s
   `owedReader` on entry, tap and after payments or checks. Between reads the screen can lag
   the box. Ignore replies for another order or visit. Test a partial hold in `state/counter-owed.test.ts`.
   In `owedOf` and `api/client.ts:736`, permit only the positive placed remainder.
   `outstanding` already excludes holds (`apps/server/src/bill-balance.ts:333`).
   Pass an explicit direct Counter option with the displayed amount through `collectOrder`
   and reader `pay` to `#payWholeBill`. Test in `api/client.test.ts` that a changed remainder
   refuses before sending even by reader, and Find a bill and presented callers still refuse pending.
   Preserve cash/manual retries. Return the received payment and balance without a ticket
   to direct collection (`api/client.ts:628`). In `screens/till-counter-tender.ts:807` show
   €40 change for €100 tendered using the returned change. Test no handover or Paid.
   Refresh in place, including reader partial at lines 501–511 when zero remains.
2. **Check the card · 140 production / 190 test.** Pass the amount and `onSubmission`
   through the Counter host to `till-app.ts`’s `#payDirectReader`. In `widgets/tender-pay-card.ts`
   replace timeout Retry with **Check again** (`bill_pay.recheck`, spinner only while checking).
   In `widgets/tender-pay.ts` use `bill-payments-list.ts`’s `pendingRows` and
   `bill-pay-dialog-styles.ts` outside that timeout view. One check per payment, even without
   a reader. Call only `api/payments-api.ts`’s `checkBillReaderPayment` with bill and row
   submission ID, or the original submission saved for a lost reply. Missing stays unknown.
   In `till-app-counter-owed.test.ts` check Cancel, changed tip or reader, reload, decline,
   a stale local attempt resolved elsewhere and a missing send alongside another till’s hold.
   Check never charges. Reconcile a matching cached attempt before a new reader payment.
   Require a separate deliberate press against a refreshed positive remainder.
   A full hold leaves only checks, with Cash and manual Card grey via `wt-button.unavailable`
   as in `widgets/quiet-pay.ts`, separate from `payQuiet`. Test no send or form, one explanation
   in `widgets/tender-pay.owed.test.ts`, focus and reason in `widgets/tender-pay.a11y.test.ts`.
   Keep `tender-pay.ts:814`’s `formMessage` above the buttons with `deferred_close.payment_unconfirmed`.
   **Watcher decision** · recommend reusing `widgets/card-waiting.ts`’s `secondCardQuestion`
   for a new reader charge while another waits. Test the line above Take another.

Update `docs/backlog.md` and `apps/server/src/guide/{en,es}/table-service.md`. No A2093 choices, timers, provider,
refund or fiscal changes. **READY FOR LANE P** with each state at 390/1024 px, English
and Spanish, light and dark. **READY TO LAND** after design review and checks. Owner lands.
