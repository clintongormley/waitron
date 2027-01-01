# A2397: at the day's end the box closes every bill, and cancels dishes on hold

_(26 December 2026, the owner, 22:24 and 22:27: when nothing is printed and no money is held, only dishes marked served are charged, and a bill left with none is cancelled and files nothing. This replaces every row and sentence below that gives an unpaid, unprinted bill a receipt for dishes only sent, the unpaid Counter order's included.)_

Plan of 25 December 2026, second version, after the fresh read (`plan-read.md`) and the watcher's notes of 14:13 and 14:48. Base: `feat/one-refund-2b-ii` (#7166) at `df74162333`. Fiscal: the owner lands it.
*Ran* = tried in a throwaway copy. *Read* = read only. Results: `output-today.txt`, `output-prototype.txt`, `output-existing-suites.txt`; code: `prototype.diff.txt`, in three parts, one per pull request.

**Example.** A table has an Octopus (20.00, sent) and Croquettes (10.00, on hold).

| The guests | Today at 05:00 | After |
|---|---|---|
| leave without paying | stays open for good, nothing filed | Croquettes off, receipt 20.00 (18.18 + 1.82 VAT), left unpaid, table free |
| paid 30.00 | receipt 30.00, and an alert | Croquettes off, receipt 20.00, 10.00 under Overpaid bills, table free |
| paid 32.00 | stays open for good | Croquettes off, receipt 20.00, 12.00 under Overpaid bills, table free |

If the first guests pay 20.00 the next day, the bill settles and nothing more is filed. All *ran*.

## 1. Decided

- **A held dish comes off a bill paid in full** (owner, 25 December, 14:48: "Take it off"). No exception is left, so the code has no condition for it. _(27 December: a bill already paid in full has exceptions, in [the backlog](../../backlog/fiscal.md).)_ This replaces "Issue it, add an alert" of 24 December.
- **Cleared by the watcher, and shown to the owner without objection:**
  - A sent Counter order nobody paid gets a receipt and is left unpaid. This replaces A2369's record that such an order stays open.
  - A dish sent but never released by the pass counts as sent. That is a choice: the kitchen had not started it.
  - The table is freed.
- **The box's own acts name no person,** at the day close only. The database refuses "nobody" from anywhere else.
- **Three pull requests, stacked on #7166:** 1, bills below an advance; 2, everything else; 3, reopening a bill the box left unpaid.

**Two results the owner may not expect,** both from the 14:48 answer (*ran*):
- **Every dish was on hold, and the bill was paid.** A Counter order of 18.00, paid but never sent, ends with no receipt, and the whole 18.00 is under Overpaid bills.
- **Nothing puts that dish back.** Such a bill has no receipt, so it cannot be reopened (`bill.not_closed`; tried on one with an advance). On a bill with a receipt, a dish cannot be added on a later day.

## 2. What happens to each bill

| Bill at 05:00 | Today | After | PR |
|---|---|---|---|
| Below its advance, all sent: beer 3.00, advance 20.00 | **fails every minute and holds the daily report** | receipt 0.00; 17.00 listed | 1 |
| Reopened, below: 25.00 cut to 16.00; advance 20.00, cash 5.00 | stays reopened | correction −5.00; 9.00 listed | 1 |
| Paid online order for a later day, reopened, dishes sent | closed too early, change filed (*read*; the reader ran it on the first prototype) | left alone | 1 |
| Finding 4's bill: beer 3.00 sent, salad 20.00 held, advance 20.00 | open, quietly | salad off, receipt 0.00; 17.00 listed | 2 |
| Held dish; owes, paid exactly or overpaid | open, except when paid exactly | dish off, closed | 2 |
| All sent, owes | receipt, but the bill and table stay open | left unpaid, table free | 2 |
| Printed 30.00, unpaid; Croquettes held | open | correction −10.00, left unpaid | 2 |
| The same, 25.00 paid | open | correction −10.00, settled, 5.00 listed | 2 |
| Every dish held, nothing paid | open | ended, nothing filed; alert only | 2 |
| Every dish held, 5.00 paid | open | ended, nothing filed; 5.00 listed | 2 |
| Nothing ordered, or only an unsent basket | open | ended, nothing filed | 2 |
| Paid, but nobody finished the table | table stays taken | table free | 2 |
| Counter: sent, unpaid 18.00 | open | receipt 18.00, left unpaid | 2 |
| Counter: saved, never sent, unpaid | open | ended, nothing filed | 2 |
| Cancelled by staff, 5.00 still to give back | open | closed, 5.00 listed | 2 |

All *ran* unless marked. An advance keeps its own 20.00 receipt until money goes back. *Ran:* reopening the first bill and refunding 17.00 corrected that receipt to 3.00, so 3.00 is filed in all.

**What waits.** The box looks again every minute, and the daily report waits too (2026-12-26: for one hour at most,
A2418, see [the backlog](../../backlog/fiscal.md)):
- a payment, a refund or an advance's correction still under way;
- a card whose answer never came, on an empty table too;
- a card paying for this bill's dishes from another bill.

A wait is a refusal that undoes everything (finding 7). *Ran:* once a card failed, the next look closed the bill.

**What stays open, rightly:**
- an online order wanted today or later;
- a bill a restore or an emergency switch marked, until staff answer **Has this table paid?**
  _(1 January 2027, A2474: only one with no receipt; see [the backlog](../../backlog/fiscal.md).)_;
- everything, while the box's time is not confirmed or it is not the main box;
- a bill whose filing fails, which it keeps trying (*read*).

**Finding 4's bill at each step** (all *ran*):

| On main after | Salad held | All sent |
|---|---|---|
| #7166 alone | open quietly | fails every look, report held |
| + PR 1 | open quietly, no error | receipt 0.00, 17.00 listed |
| + PR 2 | salad off, receipt 0.00, 17.00 listed | same |
| + PR 3 | same | same |

## 3. The advance check in `record-correction.ts`

The riskiest lines here, taken exactly as the reader wrote them. Taking off less than the advance is allowed only when **all** of these hold:
- the origin is the day close;
- the correction closes a reopening (`"reopeningId" in input.authz`);
- the invoice, its earlier corrections and this one add up to exactly 0.00;
- a reduced deduction is above zero, and its base is the exact split of its gross.

Otherwise today's exact check stays. *Ran:* 11 new cases, and the 279 correction checks in core pass.

**An advance cut to nothing, needed again.** A correction closing a reopened bill may take off one of that bill's own advances that no line takes off now, whole and once, at what the advance's own receipt stands at. **Part of it** may be taken off only by the day close, only where the bill then comes to exactly 0.00, and never more than the advance still holds (the watcher, 25 December, 19:07). A person's press for part, another bill's advance, the same one twice, one already given back and any other amount stay refused. *Ran:* a core test for each.

**A booking's payment kept under Keep the difference** put only part of its receipt on the bill, and counts here for no more than that part. **Goodwill** given on the bill's receipt stays given: the day close takes off no more than the meal less the goodwill. *Ran* (the second fiscal review's examples): bills with either, cut and then needed again, close every night.

**Rounding.** The bill's receipt and corrections come to exactly 0.00, but their net and VAT can be a few cents apart, one up and the other down. Each dish is rounded alone, so it grows with the number of dishes. *Ran* (the fiscal review): ten 5.00 plates and a 20.00 bowl, advance 60.00, cash 10.00, the bowl cancelled: net +0.05 and VAT −0.05. The local copy of the tax agency's rules reports no error.

## 4. What #7143's checks become

They are in `close-of-day.test.ts`, "a dish the kitchen was never given".

| Check | After |
|---|---|
| "gets an exactly paid bill its receipt and an alert" (three rows) | 28.00, 36.00, 28.00 become: nothing filed; nothing filed; receipt 18.00. The dish is off and the money listed |
| "closes the table, and names only the dish that was not sent" | receipt 18.00, not 28.00; 10.00 listed |
| "issues a bill its advance covers alone, at 0.00 with an alert" | ended, nothing filed; 18.00 listed |
| "issues a paid bill whose unsent dish has since been taken off sale" | dish off, nothing filed |
| "neither charges nor names a dish left in the basket"; "names an unsent dish as its order line saved it…" | dish off; the new alert keeps the saved name |
| "names a dish the waiter asked for that the pass has not released" | still charged 18.00; the alert now says "not marked served" |
| "keeps the receipt when the database refuses the alert" | the same promise, for the new alert |
| "stays open on …" (nine rows) | closed, ended or left unpaid |
| "raises no alert for a paid bill whose dishes were all sent" | true only if they were marked served |

- **Goes:** `paidWhole`; `atDayClose` in `dish-not-sent-alert.ts` and `errors.ts`, and its sentences in five languages.
- **Stays:** `route.dish_not_sent` itself, raised when a paid dish could not reach a station (`bill-payment-settlement.ts`, `collection-release.ts`).

## 5. The alert and the send refusal (not built)

**Replaced on 27 December 2026 (the owner):** one alert a night, linked to the filter **Closed by the box** in Orders, instead of one for each bill.

**One Alerts row per bill,** with **Mark handled**. No new screen, so no drawing; lane P reads the words. New code `bill.closed_at_day_end`, in its own file because `errors.ts` is one line from its limit. It is one sentence plus the parts that apply, using the "append" variants Alerts already has (*read*):

| | en | es | ca and ca-ES-valencia | gl |
|---|---|---|---|---|
| always | Order {orderNumber} was closed at the end of the day. | El pedido {orderNumber} se cerró al final del día. | La comanda {orderNumber} s’ha tancat al final de la jornada. | O pedido {orderNumber} pechouse ao final do día. |
| dish taken off | Taken off because never sent to the kitchen: {takenOff}. | Quitados porque no se enviaron a la cocina: {takenOff}. | S’han tret perquè no s’havien enviat a la cuina: {takenOff}. | Retirados porque non se enviaran á cociña: {takenOff}. |
| not marked served | Not marked served, and still on the bill: {notServed}. | Sin marcar como servidos y siguen en la cuenta: {notServed}. | Sense marcar com a servits i continuen al compte: {notServed}. | Sen marcar como servidos e seguen na conta: {notServed}. |
| left unpaid | Left unpaid: {owed}. | Sin pagar: {owed}. | Sense pagar: {owed}. | Sen pagar: {owed}. |

- _(2026-12-26: replaced by the watcher's answer of 25 December, 23:32: "not marked served" raises no row by itself. A bill, at a table or the Counter, has a row only when a dish came off or it was left unpaid.)_
- **Listed:** a table bill with any of the three parts; a Counter order only when a dish came off or it was left unpaid.
- **Trap, solved in the prototype:** Alerts keeps one open row per receipt, and an emptied bill has none, so two of them would share a row. The bill's id joins that rule in the database.

**Nobody sends an earlier day's dish.** After PR 2 only a bill that is still waiting can hold one, and it can be sent today (*ran*, table and Counter). The table's Send, the Counter and the guest's phone refuse with the existing `bill.reopened_away`: "This bill is from an earlier day, so no dishes or extras can be added to it." **An online order wanted today or later must still be sendable,** and needs its own test.

## 6. Overpaid bills, for an advance's extra (finding 10)

_26 December 2026, 13:18: the owner wants Refund and Keep as tip for the whole extra; pull request 3a builds it._

The row shows the whole extra (17.00). Until lane F's part and A1950 3-i-a's Reopen button land:
- **Refund** answers `advance.taken_off_final_invoice`, or `bill.refund_of_advance` for an advance the bill's receipt never took off. Reopening the bill first makes it work, but **no screen offers that yet**.
  _(2026-12-28, A2531 PR 1: the till now offers **Reopen bill** on a paid bill while its table is open. A bill whose table is finished still has no button.)_
  _(2026-12-29, A2531 2c-1: a paid bill whose table has finished is reopened from its receipt in **Bills**, on its own screen.)_
- **An advance the day close stopped taking off keeps its money on its own receipt.** Refunding it on the reopened bill corrects that receipt, and no correction or payment list of the bill counts it.
- **Keep as tip** answers with the existing `bill.below_advances`: "Part of this bill was paid with its own receipt or invoice (20.00), so it cannot come to less than that." The sentence fits only roughly.
- Ordinary extras (T5, T6, and T7 with no receipt): Keep as tip works (*ran*).

## 7. Reopening a bill the box left unpaid (PR 3)

One refusal changes: a bill left unpaid by **the day close** may be reopened in place. One left unpaid by a person still refuses. _(2027-01-01, A2529: replaced, a bill a person left unpaid reopens in place too.)_ 13 product lines. *Ran:*

| Left unpaid by the box | Then | Filed after | Paid next |
|---|---|---|---|
| Table 30.00 | Croquettes off | −10.00 | 20.00: settled, nothing more filed |
| Table 30.00 | 5.00 off | −5.00 | 25.00: settled |
| Table 30.00 | nothing changed | nothing | 30.00: settled |
| Table 30.00 | both dishes off | −30.00 | settled at once |
| Table 30.00 | Croquettes off, then forgotten | −10.00 at the next close | 20.00: settled |
| Table 30.00 | 5.00 off, paid while reopened | −5.00 | settled |
| Counter 28.00 | Croquettes off | −10.00 | 18.00: settled |

The "left unpaid" row stays, with the amount owed that night. **The till shows no button for this until A1950 3-i-a lands.** PR 2 is right without PR 3: the bill can be paid, and reopening is refused as today.

## 8. Tasks

Test-first, one implementer per task, each expected well under 100 tool calls. The prototype is a guide, not code to paste. `S` = `pnpm --filter @waitron/server exec vitest run --maxWorkers=2`. Each task ends with its own files' tests, `pnpm --filter @waitron/server typecheck`, lint and format of the changed files.

### PR 1: bills below an advance

1. **The core check.** `packages/core/src/record-correction.ts`, `record-correction.reopening.test.ts`.
   - Tests: "takes off no more than the meal when the day close brings a reopened bill to nothing"; "refuses it when it takes off 10.00, 0.01 or nothing, or a base 1.00 or 0.01 off"; "refuses more than the advance stands at"; "refuses it for an advance already cut"; "refuses it from a person"; "refuses it from a day close that closes no reopening".
   - Run: `pnpm --filter @waitron/core exec vitest run src/record-correction --maxWorkers=2`.
2. **The day close takes off no more than the meal; later-day orders are left alone.** New `advances-within.ts` and `day-close-finish.ts` (only `isForLaterDay` here); `bill-reopen-change.ts` (997 of 1,000 lines: add nothing more), `close-of-day.ts`.
   - Tests: `advances-within.test.ts` ("cuts the newest first", "keeps one cut to 0.00"); `close-of-day.reopened.test.ts` ("closes one below its advance, one below two advances, one with a booking's payment, and one with every dish cancelled"; "leaves a paid order for a later day reopened, and closes it, dishes sent, once its day has passed"); `close-of-day.test.ts` ("issues a bill below its advance at 0.00"; "leaves finding 4's bill open with no error").
   - Five checks change: the list in `output-existing-suites.txt`.
   - Run: `S src/advances-within src/close-of-day src/bill-reopen`.
3. **The list, Keep as tip, wording.** `closed-bill-money.ts`, `overpaid-bills.ts`, `bill-overpaid.ts`; `docs/backlog/fiscal.md` (the bullet "A reopened bill that comes to less than an advance…"); lane F's plan, 3c.
   - Tests: `overpaid-bills.test.ts` ("lists what an advance holds over its bill, with cash held beside it, and drops it once refunded"); `bill-overpaid.test.ts` ("refuses to keep an advance's extra as tip", "still keeps the bill's own extra").
   - Run: `S src/overpaid-bills src/bill-overpaid src/closed-bill-money`.

### PR 2: everything else

1. **The database.** `packages/db/src/schema/{unpaid-departures,bill-reopenings,line-service-cancellations,order-events,incidents}.ts`, `packages/db/triggers/core.sql`, the generated files; `packages/core/src/{incidents,correction-reopening}.ts`; new `by-day-close.ts`; readers `orders-detail.ts`, `personal-data-service-actions.ts`.
   - The four checks are the reader's, word for word, plus the bill's id in the open-alert rule. Rebuild with `pnpm --filter @waitron/server migration-baseline rebuild --set core`.
   - Tests, in each table's schema test: "refuses nobody from a till or the dashboard, one name of two, and a person on a day-close row" and its three equivalents, **each with the right row accepted**; `incidents.test.ts` ("keeps one open alert per bill without a receipt"). Orders detail shows the existing words "The box, at the day close" (23 December, #7040).
   - `unpaid-departure-kitchen.test.ts` 819 and 966 gain the new column.
2. **Held dishes come off.** New `day-close-held.ts`; `close-of-day.ts`, `day-close-reopened.ts`, `working-order-removal.ts`, `working-order-serving.ts`, `order-group-records.ts`. Waits are thrown, not returned.
   - Tests: new `day-close-held.test.ts`: section 2's held rows; 10% off; a 14.00 menu that lost its main (Soup at 6.00); held and off sale; at the pass; "every wait writes nothing"; "a refusal after the dish came off puts it back". Section 4's checks move with it.
3. **Left unpaid, Counter and printed bills.** `day-close-finish.ts`, `unpaid-departure.ts` (types only), `bill-reopen.ts`, `bill-reopen-close.ts` (974 lines), `packages/adjustments/src/{fixed-reasons,starter-content,index}.ts`.
   - Reason: "Closed at the end of the day" / "Cerrada al final del día" / "Tancat al final de la jornada" (ca, ca-ES-valencia) / "Pechada ao final do día".
   - Tests: new `day-close-finish.test.ts`: section 2's owing, Counter and printed rows; 5.00, 20.00 and 25.00 paid on the printed 30.00; "a dish the kitchen started leaves the screens and stays on the bill"; "emails the correction though nobody reopened the bill"; "paying next day files nothing more".
4. **Tables.** `day-close-finish.ts`, `close-of-day.ts`.
   - Tests: "frees a paid table, and one where nobody ordered"; "judges a table by its bills' trusted time"; "leaves a table with a marked bill"; "waits for a card whose answer never came"; "waits for a card paying its dishes from another bill"; "leaves a table with a later order".
5. **The alert** (section 5). New `day-close-alert.ts`, `close-of-day.ts`, `dish-not-sent-alert.ts`, `errors.ts`, `apps/dashboard/src/i18n/alert-messages.ts`, `alerts.test.ts`.
   - Tests: each part alone and together, in every language; two emptied bills give two rows; a paid Counter order gives none; the database refusing the alert keeps the receipt.
   - Run also `pnpm exec vitest run scripts/alert-codes.test.ts scripts/errors-reachable.test.ts`.
6. **Refuse an earlier day's dish.** `reopened-party-guard.ts`, `order-group-release.ts`, the Counter's send, `guest-send.ts`.
   - Tests: "refuses the table's Send, one held dish, the Counter and the guest's phone"; "sends an online order placed on an earlier day for today".
7. **Existing checks and words.** The changed checks in `output-existing-suites.txt`, except those above; guides, backlog, `DESIGN.md` (section 9).

### PR 3: reopen a bill the box left unpaid

One task. `bill-reopen-state.ts`, `bill-reopen.ts`. New `reopen-left-unpaid-by-the-box.test.ts`: section 7's rows, and "still refuses one a person left unpaid". In `reopened-earlier-receipt.test.ts`, "is refused when the day close issued the receipt today…" now answers `party.not_open`, because the table is closed.

## 9. Wording that becomes untrue

- **`table-service.md`, all five guides,** two places each: the sentence that Waitron waits for held dishes "unless the bill is paid exactly", and "A bill with held dishes stays open unless it is paid exactly…". Lines: en 230, 1316; es 241, 1379; ca 229, 1317; ca-ES-valencia 231, 1390; gl 263, 1442. Also "At day end, a Counter order that is paid in full also gets its receipt".
- **`docs/backlog/fiscal.md`** 1228-1247 (A2369's record and #7166's note), `docs/backlog.md` 258 and 466, and #7166's "Known limits".
- `Design rule change:` the Overpaid bills entry (`DESIGN.md` 3291 on) also lists what an advance holds over a closed bill, where Keep as tip is refused.

**Existing checks:** PR 1 alone changes 5 of 562. PRs 1 and 2 change 73 of 1,792. I read why each of the 73 fails: it is the new rule, a wait now thrown, a set-up needing one more step, or the new column. The later-sale-date ones hold **every** dish, so they need one sent dish to keep testing the date.

## 10. Before landing

- **PR 2 changes the starting database:** test venues are reset. **Tell the watcher first:** lanes O (A2398) and C (A2395 PR 2) have one waiting too, and whichever lands later rebuilds.
- #7166, PR 1 and PR 2 go to the owner together, all green. PR 3 follows.
- Lane F's 3c: this replaces its **Day close** half. The **Tips** half stays with lane F.

## Not verified

- Paper. One email case ran: a printed bill's correction reached the address used before.
- The alert, the send refusal, and guest ordering: not built or tried.
- An extra on hold under a sent dish; a kept tip together with a held dish.
- Two real machines, a real handover and a real power cut. The reader's in-program versions filed each bill once.
- Speed of the Overpaid list with many advances; whole-package suites.
- Refunding the 5.00 of cash on the second bill in section 2 (9.00 listed).

## Reuse search

Searched `apps/server/src`, `packages/core`, `packages/db`, `packages/adjustments`, the dashboard's alerts and `DESIGN.md` for cancel, left unpaid, overpaid, finish table, day close and alert variants.
**Pieces used:** `removePortions`, `unfiredDishes`, `settleEmptyBill`, `insertDeparture`, `settleIssuedOwingNothing`, `clearBillRequestIfPaid`, `closeParty`, `closeAndDeliverReopenedBill`, `reopenForAdvance`, `excessPayments`, `recordIncidentOnce`, append variants.
**Not used:** `cancelItem`, `recordUnpaidDeparture`, `leaveUnpaid` (they need a signed-in person); `stopDepartureKitchen` (finding 11).
**Current design:** Alerts rows (`DESIGN.md` 1408) and Overpaid bills (3291), both unchanged in look.

## Land-check: PR 1

```
Land-check:
product: 390-500
tests: 1520-1930
files:
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-money.ts
- apps/server/src/advance-*.ts
- apps/server/src/advances-within*.ts
- apps/server/src/bill-advances.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-overpaid*.ts
- apps/server/src/bill-refunds*.ts
- apps/server/src/bill-reopen-change*.ts
- apps/server/src/bill-reopen-close.ts
- apps/server/src/close-of-day*.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/correction-payments.ts
- apps/server/src/day-close-finish.ts
- apps/server/src/errors.ts
- apps/server/src/give-back-read.ts
- apps/server/src/overpaid-bills*.ts
- apps/server/src/party-bill-reopen.ts
- apps/server/src/return-both-corrected.test.ts
- apps/server/src/sale-payments.ts
- apps/server/src/till-party-bills.ts
- apps/till/src/api/floor-api.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/screens/bill-money-notice*.ts
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/screens/table-bill-controls.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/screens/till-table-order-screen*.ts
- apps/till/src/state/bill-state.ts
- apps/till/src/till-app-finish-paid-bills.test.ts
- apps/till/src/widgets/finish-overpaid-sheet.ts
- packages/core/src/partial-correction-breakdown.ts
- packages/core/src/record-correction*.ts
- packages/ui/src/bill-money/balance*.ts
- docs/backlog/fiscal.md
- docs/backlog/till.md
- docs/developers/design-system.md
- docs/superpowers/plans/2026-11-19-adviser-advances.md
- docs/superpowers/plans/2026-12-08-f-overpaid-advance-correction.md
- docs/superpowers/plans/2026-12-08-one-refund-window.md
- docs/superpowers/plans/2026-12-25-c-a2395-booking-refund.md
- docs/superpowers/plans/2026-12-25-a2397-day-end-closes-every-bill.md
```

## Land-check: PR 2

This pull request was given 955 product lines, and has 18 more for faults its last review found and
4 more for the floor's receipt to correct (#7488), counting its own added lines and leaving out the
generated files. The files below are the ones it changes.

```
Land-check:
product: 930-955
tests: 3900-4300
files:
- apps/server/src/by-day-close.ts
- apps/server/src/day-close-*.ts
- apps/server/src/close-of-day*.ts
- apps/server/src/close-paid-bill.test.ts
- apps/server/src/close-without-paying*.test.ts
- apps/server/src/daily-report-holds.test.ts
- apps/server/src/bill-reopen*.ts
- apps/server/src/bill-overpaid*.test.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/overpaid-bills*.test.ts
- apps/server/src/reopened-earlier-receipt*.test.ts
- apps/server/src/reopened-party-guard*.ts
- apps/server/src/unpaid-departure*.ts
- apps/server/src/orders-detail*.ts
- apps/server/src/personal-data-service-actions*.ts
- apps/server/src/order-group-re*.ts
- apps/server/src/working-order-*.ts
- apps/server/src/guest-send*.ts
- apps/server/src/dish-not-sent-alert*.ts
- apps/server/src/errors.ts
- apps/server/src/guide/*/table-service.md
- apps/dashboard/src/i18n/alert*.ts
- packages/adjustments/src/**
- packages/core/src/incidents*.ts
- packages/core/src/correction-reopening*.ts
- packages/db/src/schema/**
- packages/db/triggers/core.sql
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/widgets/order-detail-dialog.test.ts
- apps/dashboard/src/widgets/order-detail-dialog.ts
- apps/server/scripts/demo-seed/seed.madrid-baseline.test.ts
- apps/server/src/advance-final.test.ts
- apps/server/src/alert-sources.ts
- apps/server/src/by-day-close.test.ts
- apps/server/src/guest-bill-link.test.ts
- apps/server/src/guest-dish.ts
- apps/server/src/line-cancel.test.ts
- apps/server/src/line-service-removal.test.ts
- apps/server/src/line-service-state.test.ts
- apps/server/src/order-group-submission.ts
- apps/server/src/orders-list.test.ts
- apps/server/src/orders-list.ts
- apps/server/src/owed-receipts.ts
- apps/server/src/receipt-undelivered.test.ts
- apps/server/src/receipt-undelivered.ts
- apps/server/src/refused-correction.e2e.test.ts
- apps/server/src/replacement-delivery.ts
- apps/server/src/reports.best-sellers.test.ts
- apps/server/src/bill-payment-customer.test.ts
- apps/server/src/party-close.ts
- apps/server/src/testing/day-close-reopened-steps.ts
- apps/server/src/testing/exactly-paid-fixture.ts
- apps/server/src/till-api.service-periods.test.ts
- apps/server/src/till-draft-routes.ts
- apps/server/src/venue-zone-repair.test.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-25-a2397-day-end-closes-every-bill.md
- packages/core/src/record-correction.reopening.test.ts
- packages/core/src/record-correction.ts
- packages/db/src/alerts.test.ts
- packages/db/src/alerts.ts
- packages/fiscal-verifactu/drizzle/0000_baseline.sql
- packages/fiscal-verifactu/drizzle/meta/0000_snapshot.json
- packages/fiscal-verifactu/drizzle/meta/_journal.json
- packages/fiscal-verifactu/src/filing-cases.ts
- packages/fiscal-verifactu/src/record-remedy-corrective.ts
- packages/fiscal-verifactu/src/record-remedy-replacement.test.ts
- packages/fiscal-verifactu/src/refused-correction.test.ts
- packages/fiscal-verifactu/src/refused-correction.ts
- packages/fiscal-verifactu/src/schema/verifactu-submissions.test.ts
- packages/fiscal-verifactu/src/schema/verifactu-submissions.ts
- packages/fiscal-verifactu/src/testing/reopened-bill-fixture.ts
- packages/fiscal/src/backend.ts
- packages/module/src/replacement-delivery.ts
- scripts/alert-codes.test.ts
- .claude/rules/data.md
- apps/server/src/find-bill*.ts
- docs/backlog.md
- docs/developers/conventions-data.md
- docs/superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md
- packages/core/src/errors.ts
- scripts/sent-order-open.test.ts
- docs/superpowers/plans/2026-12-08-one-refund-window.md
- packages/payments/src/errors.ts
- packages/payments/src/reconcile*.ts
- docs/backlog/fiscal.md
- apps/server/src/bill-discounts-crystallise.paths.test.ts
- apps/server/src/bill-discounts-placed.test.ts
- apps/server/src/free-item-share.test.ts
- apps/server/src/menu-api.takeaway-vat-correction.test.ts
- apps/server/src/report-api.overpaid.test.ts
- apps/server/src/set-menu-money.test.ts
- apps/server/src/takeaway-vat-rate-at-issue.test.ts
- apps/server/src/testing/bill-venue.ts
- apps/server/src/testing/day-close-job.ts
- apps/server/src/testing/later-sale-date-fixture.ts
- apps/server/src/testing/serve-line.ts
- apps/server/src/wrong-vat-rates.test.ts
- packages/reporting/src/business-day.test.ts
- packages/reporting/src/business-day.ts
- packages/reporting/src/counts.test.ts
- packages/reporting/src/top-sellers.ts
- packages/shared/src/table-signals.ts
- apps/server/src/table-signals.to-correct.test.ts
- apps/till/src/state/table-precedence*.ts
- apps/till/src/screens/till-floor-screen.parties.test.ts
```

## Land-check: PR 3

```
Land-check:
product: 10-30
tests: 120-200
files:
- apps/server/src/bill-reopen.ts
- apps/server/src/bill-reopen-state*.ts
- apps/server/src/reopen-left-unpaid-by-the-box.test.ts
- apps/server/src/reopened-earlier-receipt.test.ts
- docs/backlog/fiscal.md
```

## The second read, answered

| Finding | Answer |
|---|---|
| 1. Later-day online order | Taken, in PR 1, except when another bill due that night holds one of its dishes. *Ran:* 28.00 paid, reopened, 5.00 off, wanted in three days: nothing filed. Once its day has passed, it closes, with its unsent dishes off (that needs PR 2) |
| 2. Printed bill ending overpaid | Taken. *Ran:* 5.00, 20.00 and 25.00 paid of the printed 30.00 all close |
| 3. The advance check | Taken as written; the wrong amounts are tests |
| 4. PR order | Taken: advances first. Each step *ran* (section 2) |
| 5. Correcting a bill the box left unpaid | PR 3, 13 lines (section 7) |
| 6. Two payments not waited for | Taken; both *ran* |
| 7. Throw, do not return | Taken; the returned `money_moving` is gone |
| 8. Table's opening time | Taken; *ran* |
| 9. Restore mark | Taken; *ran* |
| 10. Keep as tip on an advance's extra | Section 6 |
| 11. Existing leave-unpaid code | Taken, **except `stopDepartureKitchen`**. *Ran* with it: a dish the kitchen had started makes the close fail on the reader's own check, and dishes it stops cannot be taken off afterwards (`adjustment.quantity_invalid`), which defeats finding 5. The existing "collected" stamp already takes the dishes off the station screens: listed before, gone after. The rows the reader counted remain, but no station shows them |
| Four database checks | Taken word for word; 10 wrong rows refused, the right rows accepted |
| Email with no person's name | Fixed: it names who opened the table, else who last took money (#7040's rule). *Ran* |
| Correcting "up" | The first plan was wrong: a dish cannot be added back, but a wrong 10% discount can come off the next day (27.00 to 30.00, the reader's run) |
| "Older Reopen bill should still work" | Wrong: it refuses a bill with a dish not marked served, and any Counter order. PR 3 instead |
| "Not touched", "All ran", "What may wait", "stay open as today" | Corrected in section 2 |
| Booking payment larger than the bill | The reader *ran* it: receipt 0.00, 15.00 listed |
