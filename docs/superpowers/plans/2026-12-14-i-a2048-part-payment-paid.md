# A2048 · Paid after a table part payment

## Reuse search

`rg -n 'paidContribution|settledTaken|partPaymentApi|liveReadFixture' apps/till` found the pieces below. Reuse the existing Paid screen and live updates.

## Current design

[DESIGN.md](../../../DESIGN.md) records owner approvals for Pay (`bc`, `q`, `ah` 2, 26 Nov), full-size Cash keys (4 Dec), Paid (C, #5508 takes precedence, 8 Dec) and pointer focus (11 Dec). Follow [till redesign](../specs/2026-11-26-till-handheld-redesign-design.md) §§7.1–7.11 and 14.5. Till radios use choice tiles. Claude reviewed the plan and its revision. The watcher cleared this scope on 14 Dec at 10:48 and clarified E at 10:49.

## Pieces used

`widgets/part-paid.ts` matches the contribution and renders `paid-screen.ts`. In `bill-pay-dialog.ts`, `#opening` reopens Pay after moving on. `#paidContribution` drives Paid, history and continuation. `amount-pay.ts` supplies the Pay back button.

## Receipts and verdicts

Receipts live in `/Users/clintongormley/waitron-campaign-i/receipts/a2048/e120d78/`. `server.log` shows matching rows for cash, manual card and simulated reader. `till.log`, `replay.log` and #6008’s retake show cash reaching Paid. The missing-row control reproduced fallback. The original script is unconfirmed. Leave the unrelated `partPaymentApi` fixture alone. Check `docs/backlog.md` again at build time for an A2048 entry to remove.

- **A.** `late.log` records €40 of €120, with `pay-1` pending then received. After the `bill_payments` change and five seconds, 390 showed Paid, while 1440 retained pending.
- **B.** After confirmation show Paid instead of the wide radio form.
- **C.** The missing row reproduced both cash notices. The late card showed in progress and received together.
- **D.** `late/after-1440.png` shows clipping. The earlier English control fit.
- **E.** Clicking An amount left no ring. At 390 and 1440, Tab showed the 2 px ring and Enter returned to Pay (../paid/tab.log). No change.
- **F.** Part-paid change sits under the headline. r11d shows Counter. The whole-table change row matches #5508 (`settlement-document-dialog.ts:499`).
- **G.** The default fixture lacks card permissions and a reader. Adding them restored Charge, tip and Other card machine at both widths.
- **H.** §7.9 says “with the Cash keypad”. Cash grew on 4 Dec. Keep §7.10’s “46px keys with line borders” for An amount.

## Show Paid once the box confirms the card

In `apps/till/src/till-app-bill-payments.test.ts`, reuse `test/bill-pay-app.ts` and `liveReadFixture`. “Shows Paid after live reader confirmation” starts with `timeout` and a pending row. Expect no Paid until the matching row becomes received, then “€40.00 by card”, €80 left and the eligible slip for `pay-1`, including after another refresh. Expect failure at 1440. Cover “Late confirmation preserves next guest edits”.

`till-app.ts:10403` keeps the pending result. Skip this transition for older reads using lines 10469–10471. In `state/items-paid.ts`, reuse `settledTaken` for the same newly received contribution on the open wide table bill. The watcher cleared the edited case at 11:03 on 14 Dec. In `widgets/bill-pay-dialog.ts`, open Paid only on the first confirmation of an untouched payment (`showsTaken`). If the next guest is typing, replace the pending notice while keeping the field and keyboard focus, even if they clear it before the next update. Changing only the selector would leave the slip hidden (line 6656). Keep the phone's “by card” wording.

Preserve [O3 decision 9a](2026-11-29-o-o3-split-between-guests.md) and [O9b](2026-12-02-e-o9b-part-paid.md). Keep the dedicated reread phone-only. Leave Counter, splits, Items, settled bills and pending cards alone. The late decline still shows “in progress” (`decline.log`). The watcher assigned the decline to the following PR.

Run both tests with `till-app-handheld-pay.test.ts` and `widgets/bill-pay-dialog.between-guests.test.ts` for continuation, slip and history. Estimate 15 product and 60–80 test lines. Keep `till-app.ts` under its 13,493-line cap. No change to the shared screen or its docs. Both table-service guides already describe Paid for An amount. Give Lane P English and Spanish browser replays at both widths in both themes outside the repo.
