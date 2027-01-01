# A1342: SumUp already returned the money, but this box does not know

**Cleared by the watcher on 25 December 2026 at 00:18, with six changes. All six are in this plan.**

**The watcher then approved "Mark handled" in the same pull request, up to 185 added product lines.** It is [Task 3](#task-3-mark-handled-as-built).

**On 25 December at 07:05 the watcher approved the till's words and the amber alert, up to 240 added product lines for the whole branch, raised to 255 at 07:43 for the two-card cash fix, to 280 at 09:33, and to 300 at 09:43 for the second money read's three fixes.** They are [Task 4](#task-4-the-till-says-the-same-and-the-alert-is-amber).

**Example.** Order 12, €25.00, paid online and cancelled. SumUp has already returned the €25.00, through the old box before an emergency switch or through SumUp's own app. Today this box says "€25.00 left to refund", and staff can pay the guest a second time in cash.

"Ran" means a scratch copy of main at `0895944c4a`, with real databases, the real SumUp code and a pretend SumUp. "Read" means read in the code only.

## Reuse search

Searches: `git grep` for `collection_refund_owed`, `collectionRefundsOwed`, `lookupCompletedRefunds`, `existingRefundRefs`, `provider_status`, `emergencyRefundTenders`, `refund_unavailable`, `markIncidentHandled`, `reserveTenderRefund(`.

| Found | Decision |
|---|---|
| `existingRefundRefs`: asks SumUp for earlier refunds before each first send | Used as it is |
| `lookupCompletedRefunds`: gives their amounts and changes nothing | Used as it is |
| Column `refunds.provider_status`, written only by `tender-refund-sends.ts` | Used as the mark. No database change |
| Alert `bill.collection_refund_owed`, and the alerts' `variants` wording | Kept for a refund that failed in the ordinary way. A payment seen returned gets a saved alert, `bill.collection_refunded_elsewhere` |
| The guest page's sentence for a card refund | Used as it is |
| `tender.refund_unavailable`, "This payment cannot be refunded here." | Used by tasks 1 to 3. Task 4 gives this case a code of its own, because the sentence gives no reason |
| `emergencyRefundTenders` / `tender.refunded_on_another_box` (A2235): blocks a payment once the old box's refund has arrived | Kept, not widened. Its sentence, "Another box recorded a refund of this payment", is untrue for a refund made in SumUp's app. (1 January 2027: A2547 replaced this sentence; see `tender.refunded_on_another_box` in `apps/till/src/i18n/codes.ts`.) It also blocks Card, which must stay |
| **Refund comparison** on the Dashboard: lists a SumUp refund this box has no record of | Used as it is |
| Lane J's branch; a manager confirming a waiting refund | Not used. Both save the refund as this box's own |

## Current design

- **Alert:** as built on main (#7080, 24 December 2026), drawn by the shared alert row in DESIGN.md (owner, 13 December 2026). No drawing names this alert.
- **Guest's page after a cancellation:** as built on main (#7103, 24 December 2026).

Tasks 1 and 2 change only words and one amount. Task 3 adds Mark handled. Task 4 also takes a returned payment out of the open refund's choices, and out of combined Cash on the bill window.

## Pieces used

- Alert row: `apps/dashboard/src/widgets/alert-row.ts`. Its "Go to Orders" button stays, and a saved alert also has "Mark handled".
- Alert words and money: `apps/dashboard/src/i18n/alert-messages.ts`, `{amount:money}`.
- Guest's refund line: `cancelledOrder` in `apps/customer-menu/src/collection-received.ts`, `cardReturn` in `packages/shared/src/i18n/guest-menu.ts`.
- Refusal: the till's existing red line, with Task 4's sentence. No new shared piece.

## What a person sees

**The alert, once this box has seen the whole payment returned.** Main has these five languages; Basque is not a staff language there yet.

| Language | Sentence |
|---|---|
| English | Order {orderNumber} was cancelled. SumUp shows {amount:money} already refunded. This box has no record of that refund. |
| Spanish | Se canceló el pedido {orderNumber}. En SumUp ya constan devueltos {amount:money}. Este servidor no tiene registrada esa devolución. |
| Catalan | S’ha cancel·lat la comanda {orderNumber}. A SumUp ja consten {amount:money} retornats. Aquest servidor no té registrada aquesta devolució. |
| Valencian | S’ha cancel·lat la comanda {orderNumber}. En SumUp ja consten {amount:money} retornats. Este servidor no té registrada esta devolució. |
| Galician | Cancelouse o pedido {orderNumber}. En SumUp xa constan devoltos {amount:money}. Este servidor non ten rexistrada esa devolución. |

- **Guest's page:** "€25.00 refunded to your card", instead of "The restaurant will return your money."
- **Staff press Card:** nothing is sent, and the till says "SumUp shows €25.00 already refunded." (Task 4).
- **Staff press Cash:** the same sentence. The drawer stays shut.

## How it works

**1. Ask before sending.** In `send`, when SumUp lists any earlier refund, the box reads their amounts. All of these must hold:

- it is the same SumUp payment;
- SumUp's captured amount equals ours (`payments.amount`);
- the completed refunds add up to exactly that amount.

Then the box sends nothing. It saves its own attempt as `failed` with `provider_status = 'completed'`. **That pair is the mark.** No refund, correction or drawer opening is recorded.

The box asks the same question again when SumUp refuses the refund, or accepts it and then lists it as failed, because the first reading may have failed or the return may have appeared since. If the whole payment is back, the attempt gets the same mark, with `sent_at` set. An unreadable answer stays an ordinary failure.

Before sending, anything else sends as today: part returned, an unreadable answer, another payment, different amounts.

_(2026-12-25, A2396: a first reading that fails or cannot be read, of the refunds or of their amounts, now sends nothing. When the reading of the refunds fails, the box still reads their amounts once: if the whole payment is back, the attempt gets the mark above; otherwise it is an ordinary failure, never sent. This also replaces the `unknown` case in the test table below.)_

- **Why the pair is safe:** the database allows it (`packages/db/triggers/core.sql`, `refunds_guard_update`). No other code writes it: main always saves the two columns alike, or leaves the second empty or `pending` (read). Failed refunds are never sent to another box (`handover-return.ts`, `state <> 'failed'`).
- **Tips:** the comparison uses the whole card payment, tip included, never the amount asked for now. Ran: a staff cancel of 25.00 plus a 3.00 tip, returned by SumUp as 25.00 + 3.00, sends nothing, and the alert says €28.00.
- **Rounding:** both sides are exact cents. There is no tolerance.
- **If the box stops during the read before sending,** the refund ends as failed with today's sentence (ran). If it stops during the read after SumUp's refusal, the refusal is saved as an ordinary failure (ran).

**2. The mark stays.** One marked attempt marks the payment for good, even if a later Card attempt fails in the ordinary way. This is a choice. Such a failure can follow a good read (ran: SumUp first listed the refund as made, later as failed; the card refund was then sent and declined), but the box cannot always tell that from a read that failed. Opening Cash again by mistake is the costlier error. Card always asks SumUp afresh. If SumUp ever stops listing the return, Card sends the money, completes, and the alert clears (ran).

**3. Refuse Cash.** In `reserveTenderRefund`, straight after the repeat check and the `refunded_on_another_box` check:

```ts
if (request.cashInstead && returnedElsewhere(tx, tenderId))
  throw new AppError("tender.refund_unavailable", { tenderId });
```

Task 4 keeps this check in the same place and changes only the code it answers, to `tender.refunded_elsewhere`.

A second refusal, with the same code, is in the bill's own refund (`bill-refunds.ts`), for money that no receipt's payment holds: a bill with no receipt yet, and money paid on top of a closed bill. Before the second money read this plan wrongly said that every way to pay a closed sale's card payment back in cash went through `reserveTenderRefund`.

The callers:

| Caller | Result on a marked payment |
|---|---|
| Cash on the guest's open request (`invoice-correction-cash.ts`) | Refused, no drawer opening, no correction (ran) |
| Refund window (`give-back.ts`) | Refused; its new correction is undone in the same transaction (ran) |
| Refund on the bill (`bill-refunds.ts`), of money on its receipt | Refused through `reserveTenderRefund` (ran). This route answers 400, not 409, for `tender.refund_unavailable`. Main's tests expect that; leave it. Task 4's new code answers 409 here |
| Refund on the bill, with no receipt yet, or of money paid on top of a closed bill (`insertRefundReservation`) | Refused by the bill's own check, 409, from the till and from the Dashboard; nothing saved, no drawer opening (ran). On an open bill, Card still asks SumUp and cash for another payment is still paid (ran) |
| Guest cancel, staff cancel | Never cash. Guest cancel only uses the card; staff cancel refuses `cashInstead` |

- **Same request sent twice:** cash paid before the mark is answered again with its first result, and the drawer does not open again (ran). A refused request saved nothing, so its repeat is refused too.
- **A receipt paid with two cards, one returned:** combined Cash leaves the returned payment out, in the refund window and in an open refund, so the other guest's money can still be paid (ran). If only returned payments are left, they stay in, so that the press gives the refusal. The rule is in `receiptCashSources` (`give-back-read.ts`), which both use; `readRefundableTenders` sets `returned`. The bill window's Cash, for overpaid money or a kept tip, follows the same rule in `refundDestinations` (`bill-balance.ts`).
- **This also covers ordinary receipts,** not only cancelled orders, because the check is on the payment.

**4. One amount for the alert and the guest.** Marked amount = the whole payment less this box's completed **card** refunds. The saved alert shows the marked amount. The guest sees this box's card refunds plus the marked amount. Cash has its own line and does not reduce it.

| This box returned | SumUp shows | Alert | Guest reads |
|---|---|---|---|
| nothing | 25.00 | €25.00 | €25.00 to your card |
| 10.00 by card | 10.00 + 15.00 | €15.00 | €25.00 to your card (ran) |
| 10.00 in cash | 25.00 | €25.00 | €25.00 to your card, €10.00 by the restaurant (ran) |

The alert still disappears when this box's own completed refunds, cash included, reach the whole payment.

**5. The guest's refund gets an id of its own.** On main it reuses the page's request id. After a switch that can be the id the old box used, and then the old box's return never finishes (ran on main). Use `randomUUID()` for the refund only; the correction keeps the page's id. The `replayed` check after it can then never be true: delete it.

**6. When the old box returns:** its refund arrives, the return completes, there is one correction of −25.00, and the alert clears (ran). From then on A2235's rule refuses Card and Cash.

**A refund made in SumUp's app after the first refusal is not noticed by itself.** The alert keeps saying "€25.00 left to refund" until someone presses Card again (ran). Until then Cash is still accepted (read).

## The guide

In `table-service.md`, in the paragraph that starts "If the card refund fails, the order stays cancelled", after "Check the receipt's date and balance before you refund it." and its translations:

- **en:** If SumUp already shows the whole payment returned when Waitron tries the card, nothing more is refunded, the alert says so and Waitron refuses **Cash**. If you refund the payment in SumUp’s app after the card refund has failed, the alert keeps showing the amount left until someone tries the card again. Until then, Waitron still accepts **Cash**.
- **es:** Si SumUp ya muestra devuelto todo el pago cuando Waitron intenta la devolución a la tarjeta, no se devuelve nada más, el aviso lo indica y Waitron rechaza **Efectivo**. Si devuelves el pago en la aplicación de SumUp después de que falle la devolución a la tarjeta, el aviso sigue mostrando el importe pendiente hasta que alguien vuelva a intentarlo con la tarjeta. Hasta entonces, Waitron sigue aceptando **Efectivo**.
- **ca:** Si SumUp ja mostra tot el pagament retornat quan Waitron intenta la devolució a la targeta, no es retorna res més, l’avís ho indica i Waitron rebutja **Efectiu**. Si retornes el pagament a l’aplicació de SumUp després que falli la devolució a la targeta, l’avís continua mostrant l’import pendent fins que algú torni a provar-ho amb la targeta. Fins llavors, Waitron continua acceptant **Efectiu**.
- **ca-ES-valencia:** Si SumUp ja mostra tot el pagament retornat quan Waitron intenta la devolució a la targeta, no es retorna res més, l’avís ho indica i Waitron rebutja **Efectiu**. Si retornes el pagament en l’aplicació de SumUp després que falle la devolució a la targeta, l’avís continua mostrant l’import pendent fins que algú torne a provar-ho amb la targeta. Fins llavors, Waitron continua acceptant **Efectiu**.
- **gl:** Se SumUp xa mostra devolto todo o pagamento cando Waitron intenta a devolución á tarxeta, non se devolve nada máis, o aviso indícao e Waitron rexeita **Efectivo**. Se devolves o pagamento na aplicación de SumUp despois de que falle a devolución á tarxeta, o aviso segue mostrando o importe pendente ata que alguén volva intentalo coa tarxeta. Ata entón, Waitron segue aceptando **Efectivo**.

## Build tasks

Run each new test first and see it fail for the stated reason. One test run at a time, `--maxWorkers=2`, from `apps/server`. Read `.claude/rules/data.md` and `testing.md`; for task 2 also `ui.md`.

### Task 1: ask SumUp first, and refuse Cash

**Files:** `apps/server/src/tender-refund-sends.ts`, `closed-bill-money.ts` (`returnedElsewhere` beside `emergencyRefundTenders`, and the one SQL condition for the mark), `tender-refund-reservation.ts`; tests `tender-refunds.test.ts`, `tender-refund-reservation.test.ts`.

**`tender-refunds.test.ts`**, beside the `existingRefundRefs` cases, with `externalRef` set on the payment:

| Test | Input | Expected |
|---|---|---|
| sends nothing when the provider lists the whole payment returned | One completed refund of the whole captured amount; then two adding up to it | 0 sends; row `failed`, `providerStatus` `completed`, `sentAt` null, `sendCount` 0; no `payment_refunds`, drawer or correction rows |
| the same, with a tip on the payment | Captured amount includes the tip; the refunds add up to payment and tip | As above |
| sends as today | Each alone: part returned; answer `unknown`; another `processorRef`; another captured amount; total without the tip | 1 send, `refsBeforeSend` saved, `providerStatus` not set by the check |
| makes no second read when nothing was returned | `existingRefundRefs` gives `[]` | `lookupCompletedRefunds` not called, 1 send |
| Card asks again after a mark | Marked; the provider then lists nothing | Second attempt sends and completes |

**`tender-refund-reservation.test.ts`**, using `paid("card")` and `prior(…)`:

| Test | Input | Expected |
|---|---|---|
| refuses cash on a payment already returned | Prior row `failed` + `completed`; `cashInstead: true` | `tender.refund_unavailable`; no new row |
| still refuses after a later ordinary failure | The same, plus a later `failed` row with no provider status | The same refusal |
| keeps Card open | The same mark, no `cashInstead` | A `pending` card row |
| allows cash after an ordinary failure | Prior row `failed`, no provider status | A `pending` cash row |
| leaves another payment of the sale alone | Mark on payment A, cash on payment B | A `pending` row on B |
| answers a repeat of cash paid before the mark | Cash 2.00 reserved and completed, then the mark, then the same request | `replayed: true`, the same row |

**Prove by deletion:** the "same payment", "captured equals ours" and "adds up" conditions, one at a time; the `cashInstead` condition (Card must then fail its test); the refusal itself; its place after the repeat check (move it above and the repeat test must fail).

**Check:**

```
pnpm exec vitest run src/tender-refunds.test.ts src/tender-refund-reservation.test.ts src/bill-refunds.card.test.ts src/give-back.test.ts src/settled-bill-refund-limits.test.ts --maxWorkers=2
pnpm run typecheck && pnpm -w exec eslint apps/server/src && pnpm -w exec prettier --check apps/server/src
```

### Task 2: the alert, the guest's page, the guest's own id, the guide

Task 3 replaced the `returned` variant described here with a saved alert, and moved its sentences and tests there.

**Files:** `apps/server/src/closed-bill-money.ts` (`collectionRefundsOwed` also gives the marked amount, or null), `collection-view.ts`, `overpaid-bill-alert.ts` (`returned: true` and the marked amount), `collection-cancel-guest.ts`; `apps/dashboard/src/i18n/alert-messages.ts` (a `returned` variant, `mode: "replace"`); five `table-service.md`; `docs/backlog.md`; tests `collection-view.test.ts`, `bill-payments-loop.test.ts`, `apps/dashboard/src/i18n/alerts.test.ts`.

**`collection-view.test.ts`**, with `SumUpCloudProvider` from `@waitron/payments-sumup` over a pretend client. Take the harness from the scratch file `~/waitron-campaign-l/receipts/a1342-refund-seen/two-box-scratch.test.ts.txt`, and only what these need:

| Test | Input | Expected |
|---|---|---|
| a guest presses again on the new box | Two boxes; the old one returned 25.00; the **same** request id | New box: 0 sends, no completed refund, no correction; alert `{ returned: true, amount: "25.00" }`; guest `refunded: "25.00"`, `refundDeclined: null`. After the old box returns: `complete: true`, one correction of −25.00, no alert |
| staff press Cash after that | `/api/invoice-corrections/:id/cash`, 25.00 | 409 `tender.refund_unavailable`; no drawer job, no new refund row, no correction |
| this box returned 10.00, SumUp's app 15.00 | First cancel refused; Card 10.00; app 15.00; Card 15.00 | Before the last press: alert 15.00 without `returned`, guest 10.00. After: alert `returned`, 15.00; guest 25.00; 0 more sends |
| 10.00 in cash, then SumUp's app 25.00 | Cash 10.00; app 25.00; Card 15.00 | Alert `returned`, 25.00; guest `refunded` 25.00, `refundedCash` 10.00 |

Keep the existing case "lets staff finish a declined guest refund: cash" unchanged: Cash after an ordinary refusal still works.

**`bill-payments-loop.test.ts`:** staff cancel of 25.00 plus a 3.00 tip, returned in SumUp as 25.00 + 3.00. Expect 0 sends, alert `returned` 28.00, guest 28.00.

**`alerts.test.ts`:** order 42, `amount: "20.00"`, `returned: true`: the exact sentence in all five languages. Without `returned`, today's sentence.

**Prove by deletion:** `returned` in the alert's params; the card-only condition in the marked amount (the cash case must fail); the guest's own id (the old box's return must answer `complete: false`); the guest page's test for the mark.

**Check:**

```
pnpm exec vitest run src/collection-view.test.ts src/bill-payments-loop.test.ts src/return-records.real.test.ts src/alert-sources.test.ts src/customer-menu-public.test.ts src/guide-content.test.ts src/guide-box-word.test.ts --maxWorkers=2
pnpm --filter @waitron/dashboard exec vitest run src/i18n/alerts.test.ts src/i18n/box-word.test.ts
pnpm -w exec vitest run scripts/alert-codes.test.ts scripts/ongoing-alert-codes.test.ts scripts/english-only.test.ts scripts/product-file-size.test.ts
pnpm run typecheck && pnpm --filter @waitron/dashboard typecheck
```

Then two reviews, a fiscal read, and lane P's read of the words, with one picture of the alert on a phone in the longest language.

## Task 3: Mark handled, as built

The Dashboard gives **Mark handled** only to alerts saved in `incidents`. So a cancelled order whose payment was seen returned now gets a saved alert, `bill.collection_refunded_elsewhere`, with the sentences above, the same severity (amber from Task 4) and the same "Go to Orders" link. The button and its route are the existing ones. The live alert `bill.collection_refund_owed` skips these orders.

- **Raised** by `raiseCollectionReturned` in the transaction that records a failed refund, once per sale while open, whoever pressed.
- **Every failed refund checks, not only one that sees the return.** A goodwill refund can see the return before the order is cancelled. If the cancellation's own refund then fails in the ordinary way, the live alert skips the order, so this alert must appear then. A test covers it.
- **Handled by a person:** only the alert changes. The refund, the refusal of Cash, the corrections and the guest's page stay as they are. If Card is pressed again and that refund fails too, a new alert appears.
- **Closed by the box:** the payment check (`recoverTenderRefunds`) marks it handled, with no person, when nothing is owed any more.
- **On another box:** `incidents` is copied with the rest of the database, as for its sibling alerts. The old box does not send its alerts back.

**Files:** `bill-refund-alerts.ts`, `tender-refund-sends.ts`, `tender-refund-recovery.ts`, `overpaid-bill-alert.ts`, `errors.ts`; `packages/db/src/alerts.ts`; the Dashboard's `alert-messages.ts` and `alert-format.ts`.

**Limit:** the saved amount is not rewritten. If SumUp stopped listing the return and Card then sent part of the money, the open alert would keep its first amount.

## Task 4: the till says the same, and the alert is amber

**Why.** The Dashboard and the guest's page now say the money is back. The till still says "You still owe the guest €25.00.", "The card company did not make the refund, so that money was not refunded." and "Nothing was refunded". Someone who believes it may pay the guest by hand.

**Rule.** Once this box has the mark, no refund window or bill window says that the guest is owed, that the card company did not refund, or that nothing was refunded. A failed refund with no mark keeps today's words. The exceptions are in [What stays open](#what-stays-open).

"Ran" below means a scratch copy of this branch. It has been deleted, so build from the failing tests.

### The sentence

| Language | `tender.refunded_elsewhere` |
|---|---|
| English | SumUp shows {amount} already refunded. |
| Spanish | En SumUp ya constan devueltos {amount}. |
| Catalan | A SumUp ja consten {amount} retornats. |
| Valencian | En SumUp ja consten {amount} retornats. |
| Galician | En SumUp xa constan devoltos {amount}. |

- **Amount:** always the marked amount, as in the alert, never the amount just asked for. If this box returned 10.00 by card and SumUp's app 15.00, it says €15.00.
- **Basque:** no new Basque words, because nobody has checked any. The till falls back to the English sentence, as it does for most refund words. The untrue Basque "You still owe" line is no longer shown (ran: "SumUp shows 17,00 € already refunded. Eskaera bertan behera geratu da.").

### What a person sees

| Where | Today | With the mark |
|---|---|---|
| Refund window, result | Large "Nothing was refunded"; "The order is cancelled."; "You still owe the guest €25.00."; red line about the card company | Large "SumUp shows €25.00 already refunded."; "The order is cancelled.". No red line repeating it. The title "Refund failed" stays: that attempt did fail |
| The same, when another part did go back | Large "€10.00 refunded"; the red line | The large line stays. The sentence replaces the red line and "You still owe" |
| Refund still open, on opening it | "€25.00 left to refund" or "You still owe the guest €25.00." | The sentence, in the same place. The returned payment is not offered, as a card or in Cash. With no way left, the foot has Close alone, and "€0.00 refunded so far" is not shown unless money went back or is waiting |
| The same, after Card or Cash is refused | Red line: "The card company did not make the refund…" or "This payment cannot be refunded here." | The red line says the sentence, and the body does not repeat it. The refund is read again, so the returned payment is no longer offered |
| The same, under "Cancel this refund" | "Nothing has been refunded yet." | The existing "Keeps what is already refunded; refunds no more." |
| Result after "Cancel this refund" | "Nothing was refunded"; "You still owe the guest €25.00." | The sentence, once; "The order is cancelled." stays |
| Check again on the choices, or an open refund that cannot be read again after Card | "The refund failed. No money was refunded by this attempt." | The sentence |
| Bill window, refund on an ordinary bill | "The card refund of €4.00 did not go through, so nothing was refunded." | The sentence |

**Differences from lane P's report, for them to check:** in the result, the sentence is the large line, because "Nothing was refunded" was untrue too. The hint under "Cancel this refund" becomes the existing true one instead of disappearing.

### How the till knows

The till never works it out. The box tells it, every time it answers:

| Case | What carries it |
|---|---|
| Cash refused | Error `tender.refunded_elsewhere` `{ money }`, 409, from `reserveTenderRefund` |
| Press in the refund window, and the same press sent again | `outcomeOf` puts that code in `refusal` instead of `give_back.refund_failed`, whenever the failed refund's payment is marked |
| Page reloaded, a second till, or an open refund reopened from Find a bill | `returned` (the marked amount) on the open refund, `InvoiceCorrectionView`, read afresh each time |
| Card pressed in an open refund, **Check again**, or a repeat after a lost answer | `returned` on a failed `TenderRefundView` |
| Refund on the bill | `returned` on the failed refund in the answer |

_25 December 2026 (#7187, A2404): the bill's own list of refunds carries `returned` too. The till reads it there when the
answer was lost, or when a refund first listed as waiting is found returned._

`returned` is absent when there is no mark, or when this box's own card refunds have reached the whole payment. On the open refund it is also absent when nothing is left, and when more is left than the marked amount: a receipt paid with two cards of 15.00, one returned, with 20.00 left, still says "€20.00 left to refund".

**After a refused Cash, Card must work.** The refund window forgets a refused press only for the codes in `PROVES_NOTHING` (`state/give-back.ts`). `tender.refund_unavailable` is not one of them, so today the window offers only the refused Cash again (read). Add the new code there. It is safe: the refusal comes after the check for a repeat, and a cash press is one transaction, so nothing was saved.

### Task 4a: the server, and amber

**Files, in `apps/server/src`:** `closed-bill-money.ts`, `tender-refund-reservation.ts`, `errors.ts`, `give-back-press.ts`, `invoice-corrections.ts`, `tender-refund-api.ts`, `tender-refund-sends.ts`, `tender-refunds.ts`, `tender-refund-types.ts`, `bill-refunds.ts`, `bill-balance.ts`, `bill-refund-alerts.ts`, and one status line in `till-api-errors.ts`, whose list the other two routes already include.

One function, `returnedCents` in `closed-bill-money.ts`, gives the marked amount to the alert, the guest and the till. It replaces `seenReturnedSql` and the `case` in `collectionRefundsOwed`. It looks for a mark in `refunds` first and reads `payments` only when there is one: a database without the payments module has no `payments` table. `collectionRefundsOwed` asks it once per order. It adds up the marked payments, takes off this box's completed card refunds of them, and gives null for nothing.

Three exports read it: `returnedElsewhere(tx, tenders)` for Cash and for the open refund (the sale's own payments and those its refunds used); `paymentReturned(tx, provider, reference)` for Cash on the bill's own refund; and `failedRefundReturned(tx, refund)` for a failed refund, by its provider and payment. Keep the comment that one mark lasts for good. `readRefundableTenders` asks only for a payment with a card record.

**Amber:** `severity: "error"` becomes `"warning"` in `raiseCollectionReturned`.

**Write these first and see each fail:**

| File and test | Input | Expected |
|---|---|---|
| `collection-view.test.ts`: refuses cash once SumUp has shown the payment returned (existing) | As now | 409 `tender.refunded_elsewhere`, `{ money: "25.00" }`; still no drawer job, refund or correction |
| the same: tells any till that opens the refund | After that refusal, GET the open refund and GET its failed refund | Both have `returned: "25.00"`; the open refund still has `left: "25.00"` |
| the same: counts this box's own card refund apart (existing) | 10.00 by card here, 15.00 in SumUp's app, Card 15.00 | The answer has `state: "failed"`, `returned: "15.00"` |
| the same: alerts when the order is cancelled after… (existing) | Goodwill refund of 5.00 on an ordinary receipt of 25.00 | `refusal` is the new code with `money: "25.00"`. Then send the same press again: the same refusal |
| the same: keeps today's words for an ordinary failure | The card company declines; no return seen | `refusal` `give_back.refund_failed`; no `returned` on the refund or the open refund |
| the same: the mark outlasts a later ordinary failure | Mark, then a Card attempt that fails in the ordinary way | The later answer still has `returned` |
| the same: `returnedAlert` helper | As now | `severity: "warning"` |
| `bill-payments-loop.test.ts`: the whole payment, tip included (existing) | 25.00 plus a 3.00 tip | `refusal` with `money: "28.00"` |
| `bill-refunds.card.test.ts`: says a bill's payment is already returned | Open bill, card 20.00 all returned in SumUp (`Object.assign` the two provider reads, as `bill-payments-loop.test.ts` does), refund of 4.00 | `state: "failed"`, `returned: "20.00"`, nothing sent |
| `tender-refund-reservation.test.ts`: the three marked-cash cases (existing) | As now | The new code with the payment's amount as `money` |
| `tender-refunds.test.ts`: a repeat of a marked refund | The same submission twice | The second answer has `returned` too |
| `give-back-overpaid-close.test.ts`: two cards of 15.00, one returned | Open refunds of 10.00, 15.00 and 20.00 | `returned: "15.00"` on the first two; none on the third, whose `left` is 20.00 |
| the same: the 10.00 is then paid in cash from the other card | As now | The filed refund has no `returned` |
| `give-back-advances.test.ts`: the deposit's card was returned | Open refund of the table's receipt, card tried on the deposit | `returned: "22.00"` on the open refund, only after the try |

**Prove by deletion:** the new code in `outcomeOf`; `returned` on the open refund, on the single refund's GET, on the repeat, on the sent refund and on the bill's refund, one at a time; `r.state = 'completed'` and the subtraction (the 15.00 case must fail); `seen.provider_status` (the ordinary failure must fail); `state = 'failed'` in `failedRefundReturned`; the `bill_payment_id` half (the case before the receipt must fail); `nullif` (complete the whole payment after a mark: no `returned`).

**Check,** from `apps/server`, in two runs because the give-back files are slow:

```
pnpm exec vitest run src/collection-view.test.ts src/tender-refund-reservation.test.ts src/bill-payments-loop.test.ts src/bill-refunds.card.test.ts src/tender-refunds.test.ts --maxWorkers=2
pnpm exec vitest run src/give-back.test.ts src/give-back-api.test.ts src/invoice-correction-api.test.ts src/tender-refund-api.test.ts --maxWorkers=2
pnpm run typecheck
```

### Task 4b: the till

**Files, in `apps/till/src`:** `i18n/strings.ts` (en, es), `i18n/strings/corrections.ts` (ca, Valencian), `i18n/strings/find-bill-gl.ts`, `i18n/t.ts` (`elsewhereText(amount)`), `i18n/codes.ts`; `state/give-back.ts`; `api/tender-refund-types.ts`, `api/invoice-correction-types.ts`, `api/payments-api.ts`; `widgets/give-back-result.ts`, `give-back-steps.ts`, `give-back-under-way.ts`, `payment-taken.ts`; `screens/refund-outcome.ts`.

- **`give-back-result.ts`:** `refundedHeading(parts, returned?)` and `cancellationLines(left, returned?)` say the sentence when `returned` is given. `refundResult` leaves out a line equal to its large line. `correctionEnding` passes `correction.returned`.
- **`give-back-steps.ts`:** reads the amount from the refusal, passes it to both, and leaves out a red line equal to the large line. `afterCheck` turns `returned` into that refusal.
- **`give-back-under-way.ts`, as built:** a payment row with `returned: true` is left out of the cards and of Cash; `tender.refunded_elsewhere` is in `REREAD_AFTER`; the "left to refund" line above the main button is not shown beside the sentence. `#open` says the sentence instead of the amount left; `#cardDone` uses it for the red line; `#nothingEarlier` is false when `returned` is there.
- **`askedAgainText`** says the sentence, for Check again.
- **Do not touch** `give-back-dialog.ts` (1,000 lines) or `till-find-bill-screen.ts` (997). `give-back-under-way.ts` ends at 969 and `invoice-corrections.ts` at 988.

**Write these first and see each fail:**

| File and test | Input | Expected |
|---|---|---|
| `give-back-dialog.test.ts`: cancelled order already returned, in each language and Basque | One failed part, `left` 17.00, refusal with `money: "17.00"` | The sentence exactly once; "The order is cancelled."; no "You still owe", no "Nothing was refunded"; empty red line. Basque shows English |
| `give-back-result.test.ts`: a part went back | One part of 10.00 completed, one failed, refusal 15.00 | Large line "€10.00 refunded…"; red line is the sentence with €15.00 |
| the same: Check again finds the return | `afterCheck` with `failed` and `returned: "25.00"` | The refusal with 25.00, `rest: null`, no card company sentence |
| the same: Check again, ordinary failure (existing) | `failed`, no `returned` | Unchanged |
| `give-back-under-way.test.ts`: opened with the mark | Open refund with `returned: "6.05"` | The sentence in `data-left`; no "left to refund", no "Nothing has been refunded yet." |
| the same: a window opened before the mark, then Cash or Card | Cash is refused with the new code; Card answers `failed` with `returned` | The red line is the sentence, the body does not repeat it, and no way is left. After Cancel: the sentence, no "Nothing was refunded" |
| the same: two cards of 15.00, one returned | 10.00 left, then 20.00 left | Only Cash and the other card, for 10.00 and 15.00 |
| the same: this box already gave back 10.00 | `moneyBack: "10.00"`, 15.00 left and returned | The first line stays; Stop here; no main refund button |
| the same: opened from a cancelled order | `collectionCancelled`, `returned` | "The order is cancelled." and the sentence; no "You still owe", also after Cancel |
| `state/give-back.test.ts`: Card after a refused Cash | Cash refused with the new code, then Card | Card is sent under a new id; no "locked" |
| `bill-pay-dialog.test.ts`: refund on the bill | `refunded` failed with `returned: "20.00"`, then without | The sentence; then today's sentence |
| `i18n/codes.test.ts` | The code with `money`, five languages | The exact sentences |

These must pass **unchanged**: every existing case for `give_back.refund_failed`, `give_back.uw_card_failed`, `bill_refund.failed` and "You still owe the guest €17.00.".

**Prove by deletion:** the code in `PROVES_NOTHING`; `returned` in `refundedHeading`, `cancellationLines`, `correctionEnding`, `#cardDone`, `#open`, `#nothingEarlier`, `afterCheck` and `refundedText`, one at a time; both "leave out the repeated line" filters.

**Check:**

```
pnpm --filter @waitron/till exec vitest run src/widgets/give-back-dialog.test.ts src/widgets/give-back-result.test.ts src/widgets/give-back-under-way.test.ts src/widgets/bill-pay-dialog.test.ts src/state/give-back.test.ts src/i18n --maxWorkers=2
pnpm -w exec vitest run scripts/product-file-size.test.ts scripts/english-only.test.ts scripts/alert-codes.test.ts --maxWorkers=2
pnpm --filter @waitron/till typecheck && pnpm -w exec eslint apps/till/src apps/server/src && pnpm -w exec prettier --check apps/till/src apps/server/src
```

### Pictures for lane P

On a phone (390 wide), light, in Catalan, the longest; the first also dark, wide and in Spanish. None committed.

1. Refund window after cancelling a paid online order that SumUp had already returned.
2. The open refund on opening it, from a cancelled order and from an ordinary bill.
3. The open refund after Card and after Cash, on a window opened before the mark.
4. The result after "Cancel this refund".
5. The bill window after a refund on an ordinary bill.
6. The open refund with two cards, one returned, 10.00 left.
7. The alert in amber, in the bell and on the Alerts page, beside the red "left to refund" alert.

### Lines for the pull request description

DESIGN.md is not edited on this branch.

```
Design rule change: DESIGN.md line 1403, after "…A2280, #7080).": When SumUp already shows that payment refunded by a refund this box did not make, another alert takes its place: a Warning, "Order 42 was cancelled. SumUp shows €10.00 already refunded. This box has no record of that refund.", with Mark handled and the same link to the order. It stays until a person marks it handled or the refunds this box holds, another box's included, reach the whole payment (lane P's read, not an owner decision; A1342).
Design rule change: DESIGN.md line 2820, after "…only for money that is not waiting for the card company.": When SumUp already shows the payment refunded, "SumUp shows €17.00 already refunded." replaces "You still owe the guest €17.00." in both places. In the result it is the large line, in place of "Nothing was refunded", and is said once (the new words allowed by the watcher, 25 Dec 2026 07:05; the large line, lane P's read; not an owner decision; A1342).
Design rule change: DESIGN.md line 3097, after "…and the card is chosen.": On a refund you come back to, a card payment that SumUp already shows refunded is left out of the choices and of Cash's amount, and "SumUp shows €25.00 already refunded." stands in place of what is left. When no other way is left, the foot has Close alone, and "€0.00 refunded so far" is left out. Check again and Cancel this refund stay, with "Keeps what is already refunded; refunds no more." under Cancel this refund. (lane P's read, not an owner decision; A1342).
Design rule change: DESIGN.md line 2445, after "…and Refund stays pressable.": When SumUp already shows that payment refunded, the line says "SumUp shows €9.50 already refunded." instead, and Cash then leaves that card's share out unless no other share is left. A refund tried from the bill's own window on an ordinary bill says the same (lane P's read; Cash, the review before the pull request; not an owner decision; A1342).
Design rule change: DESIGN.md line 3995, after "…the sentence stands alone.": When SumUp already shows the whole payment refunded, the page says "€23.00 refunded to your card" instead, with no **Call** (not an owner decision; A1342).
```

### Size

As built, the branch adds 300 product lines (tests, documents and the guide not counted). The watcher allowed 300.

**Find a bill does not fit** and goes in a second small pull request, as the watcher allowed. See "What stays open".

**Ran on the finished code:** both product typechecks, and lint and formatting on the files of the last change; the root checks for alert codes, error codes, English only and file size; on the server, every bill refund, tender refund, Give money back and correction test file, with the collection, bill payment loop, overpaid bill, alert and returned-record files; the till's bill window, open refund, refund receipt and error-code files; the fiscal write-path and inmutabilidad files, unedited. Each line of the last change was removed or altered in turn, and a test failed each time.

**The three fixes from the second money read:**

- a cash refund and the bill alerts on a box without the payments tables (`invoice-corrections.payments-off.test.ts`);
- Cash on the bill's own refund, refused for a returned payment (`bill-refunds.card.test.ts`), and the till's words for it (`bill-refund-receipt.test.ts`);
- an open refund paid by 10.00 in cash and two cards of 10.00, one returned: the till asks for 10.00, not 15.00 (`give-back-under-way.test.ts`).

**Two fixes from the review before the pull request:**

- SumUp's list is read again when it refuses the refund, so a return the first reading missed is seen before Cash is allowed (`tender-refunds.test.ts`, `collection-view.test.ts`);
- combined Cash on the bill window leaves out a returned card, so the other card's share can be paid (`bill-refunds.card.test.ts`, `bill-refund-receipt.test.ts`).

**Not run:** SumUp itself, whole package suites, and the till against a real box.

## What stays open

- **Who corrects the sale if the old box never returns** is on the owner's desk (A, the accountant; B, a manager's button). It does not hold up this change.
- **If this box had already returned 10.00 itself,** staff can still file that 10.00 alone with **Stop here** (ran through the server route `/file`, not on the screen). The other 15.00 is the owner's question.
- **Find a bill still says the money is left to refund,** until the refund is opened. A second small pull request, which should land before guests can order for real, needs the marked amount in the list the box sends (`summaryFrom`) and these words (lane P):

  | Language | Strip | End of the row |
  |---|---|---|
  | English | {place} · SumUp shows {amount} already refunded | Already refunded in SumUp |
  | Spanish | {place} · en SumUp ya constan devueltos {amount} | Ya devuelto en SumUp |
  | Catalan | {place} · a SumUp ja consten {amount} retornats | Ja retornat a SumUp |
  | Valencian | {place} · en SumUp ja consten {amount} retornats | Ja retornat en SumUp |
  | Galician | {place} · en SumUp xa constan devoltos {amount} | Xa devolto en SumUp |

- **The window for a kept tip** can still say "Nothing was refunded" (`find-tip-sheet.ts`, read). It goes in that second pull request.
  _25 December 2026 (A2404): when a card or cash refund of a kept tip or an overpaid amount fails because SumUp had
  already returned the payment, the window now shows SumUp's sentence instead. When part of the cash already went back,
  it shows that amount, with SumUp's sentence as the red line._
- **A receipt paid with two cards, one of them returned:** while more is left than SumUp returned, the open refund still shows the amount left (ran). Once the amount left is the returned amount or less, it shows the sentence instead, even if the money left belongs to the other card (ran). Cash and Card for the other card still work.
- **The bill's own list of refunds** still says that attempt "Did not go through", which is true of the attempt.
- **The first refund window still offers Cash when only returned payments are left** (read). Pressing it gives the refusal. An open refund no longer offers it.
- **An open refund that cannot be read again after Card finds the return:** the red line says the sentence, but the body can still say the money is left to refund, or "You still owe the guest" after a cancelled order, and still offers the payment. Check again corrects it once the refund can be read (read).
- **A refund SumUp later says failed:** the mark stays, so Cash is refused for good and the guest's page still says the money went back to the card, though the guest has nothing. Card still asks SumUp afresh (ran). Not known whether SumUp ever does this.
- **A bill closed €9.50 overpaid whose whole payment was returned in SumUp's app:** Card sends nothing, Cash is refused and Finish table refuses. On a closed bill the way out is **Keep as tip**, which records a €9.50 tip nobody gave (ran).
- **The same €9.50 on cards of 25.00 and 5.00, the 25.00 returned:** Cash gives back at most the 5.00 of the other card, then refuses, and the bill stays €4.50 overpaid (ran). The box still counts the €9.50 as owed, although the 25.00 may already have covered it.
- **After Finish table takes a dish off a bill paid on account by a card SumUp already returned,** the table can stay open with no refund that works. Example (ran): €28.90 was paid €26.70 by card on account and €2.20 in cash, and a dish of €7.80 is taken off. Card sends nothing, Cash is refused, and Keep as tip is not offered because the money is on a payment with its own receipt. If another payment gave part back first, the money kept and declared differ until the bill closes (ran: €14.45 and €28.90). The way out is to order a dish of the same price again, then Finish with "Cancel, still charge" (ran for the €7.80). Main closes the table by paying the €7.80 a second time.
- **The amount paid over does not go down by what SumUp returned.** This also applies after Finish table reopens a bill with a payment on account. A bill of 10.00 was paid with cards of 8.00, 6.00 and 5.00, so 9.00 is over. SumUp has already returned the 6.00, so 3.00 is really left. Once the box has seen that, the bill window still offers 8.00 in cash from the first card (ran), which would make 14.00 back. With the 8.00 returned instead, Cash offers the right 1.00, but the bill then still reads 8.00 over (ran). Main offers the whole 9.00 in both cases. Taking the return off would change what the box says is owed, on the bill, in Finish table and in the alerts, and would be wrong when SumUp's refund was for something else: the watcher decides.
- **The same for a kept tip on the Dashboard:** its total comes from the Cash offer, so with one card returned it shows the other cards' part first (read).
- **A refund whose failure is learnt later,** by the payment check, by Check again or from a manager's answer, does not ask SumUp whether the whole payment is back, so Cash is still accepted (read).
- **The Dashboard has no words of its own for this.** After Cash it shows its general sentence for a failed request; after Card it says "The refund failed. No money was refunded by this attempt." (read). The drawer stays shut.
- **Card payments through Stripe** are not checked. A refund made in Stripe's own dashboard still ends as an ordinary failure here, and Cash is accepted (read).
- **Only part returned:** SumUp shows 10.00 of 25.00. The alert still says €25.00 left (ran).
- **The guest's request stays open** on this box after the old box's correction arrives, until staff close it (ran; the same today).
- **Not tested with the real SumUp:** a second full refund, and a refund made in its app.

## Backlog

Task 2 already made this edit; Task 4b adds the last point, about Find a bill. In `docs/backlog.md`, entry **A1342**, replace the text from "After an emergency switch, a guest cancellation" to "`provider.ts:765`." with:

> When staff or a guest try a card refund and SumUp already shows the whole payment returned, before the refund is sent or after SumUp refuses it, Waitron refunds nothing more and from then on refuses cash for that payment; before that it still pays cash. Still open: who corrects the sale if the old box never returns (the owner's choice); a payment SumUp shows partly returned; a bill paid over on several cards, where the amount left does not go down when SumUp returned one of them, so cash from another card can give back too much; a table left open when the payment on account that holds the money was the one returned; the Dashboard, which refuses that cash without saying why; and Find a bill, which still says the money is left to refund. Fix Find a bill before opening online ordering to restaurants (words in the [plan](superpowers/plans/2026-12-25-a1342-refund-already-returned.md#what-stays-open)).

The 24 December trial's findings stay, shortened, after this text. Leave the rest of the entry.

## Land-check

One pull request. It changes refund files, so it goes to the owner's desk, not through the gate.

```
Land-check:
product: 300
tests: 1955
files:
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/alerts.test.ts
- apps/dashboard/src/widgets/alert-format.ts
- apps/dashboard/src/widgets/order-money.ts
- apps/server/src/bill-balance.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/bill-refunds.card.test.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/collection-cancel-guest.ts
- apps/server/src/collection-view.test.ts
- apps/server/src/collection-view.ts
- apps/server/src/errors.ts
- apps/server/src/give-back-advances.test.ts
- apps/server/src/give-back-overpaid-close.test.ts
- apps/server/src/give-back-press.ts
- apps/server/src/give-back-read.ts
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/en/table-service.md
- apps/server/src/guide/es/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/server/src/invoice-corrections.payments-off.test.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/tender-refund-api.ts
- apps/server/src/tender-refund-balance.ts
- apps/server/src/tender-refund-recovery.ts
- apps/server/src/tender-refund-reservation.test.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-types.ts
- apps/server/src/tender-refunds.test.ts
- apps/server/src/tender-refunds.ts
- apps/server/src/till-api-errors.ts
- apps/till/src/api/invoice-correction-types.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/api/tender-refund-types.ts
- apps/till/src/i18n/codes.test.ts
- apps/till/src/i18n/codes.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections.ts
- apps/till/src/i18n/strings/find-bill-gl.ts
- apps/till/src/i18n/t.ts
- apps/till/src/screens/bill-refund-receipt.test.ts
- apps/till/src/screens/refund-outcome.ts
- apps/till/src/screens/till-bill-refund.ts
- apps/till/src/state/give-back.test.ts
- apps/till/src/state/give-back.ts
- apps/till/src/widgets/bill-pay-dialog.test.ts
- apps/till/src/widgets/give-back-dialog.test.ts
- apps/till/src/widgets/give-back-result.test.ts
- apps/till/src/widgets/give-back-result.ts
- apps/till/src/widgets/give-back-steps.ts
- apps/till/src/widgets/give-back-under-way.test.ts
- apps/till/src/widgets/give-back-under-way.ts
- apps/till/src/widgets/payment-taken.ts
- docs/backlog.md
- docs/superpowers/plans/2026-12-25-a1342-refund-already-returned.md
- packages/db/src/alerts.test.ts
- packages/db/src/alerts.ts
```
