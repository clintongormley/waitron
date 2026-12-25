# A1342: SumUp already returned the money, but this box does not know

**Cleared by the watcher on 25 December 2026 at 00:18, with six changes. All six are in this plan.**

**The watcher then approved "Mark handled" in the same pull request, up to 185 added product lines.** It is [Task 3](#task-3-mark-handled-as-built).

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
| `tender.refund_unavailable`, "This payment cannot be refunded here." | Used as it is |
| `emergencyRefundTenders` / `tender.refunded_on_another_box` (A2235): blocks a payment once the old box's refund has arrived | Kept, not widened. Its sentence, "Another box recorded a refund of this payment", is untrue for a refund made in SumUp's app. It also blocks Card, which must stay |
| **Refund comparison** on the Dashboard: lists a SumUp refund this box has no record of | Used as it is |
| Lane J's branch; a manager confirming a waiting refund | Not used. Both save the refund as this box's own |

## Current design

- **Alert:** as built on main (#7080, 24 December 2026), drawn by the shared alert row in DESIGN.md (owner, 13 December 2026). No drawing names this alert.
- **Guest's page after a cancellation:** as built on main (#7103, 24 December 2026).

Only words and one amount change.

## Pieces used

- Alert row: `apps/dashboard/src/widgets/alert-row.ts`. Its "Go to Orders" button stays, and a saved alert also has "Mark handled".
- Alert words and money: `apps/dashboard/src/i18n/alert-messages.ts`, `{amount:money}`.
- Guest's refund line: `cancelledOrder` in `apps/customer-menu/src/collection-received.ts`, `cardReturn` in `packages/shared/src/i18n/guest-menu.ts`.
- Refusal: the till's existing words for `tender.refund_unavailable`. No new shared piece.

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
- **Staff press Card:** the refund shows as failed, as today. Nothing is sent.
- **Staff press Cash:** "This payment cannot be refunded here." The drawer stays shut.

## How it works

**1. Ask before sending.** In `send`, when SumUp lists any earlier refund, the box reads their amounts. All of these must hold:

- it is the same SumUp payment;
- SumUp's captured amount equals ours (`payments.amount`);
- the completed refunds add up to exactly that amount.

Then the box sends nothing. It saves its own attempt as `failed` with `provider_status = 'completed'`. **That pair is the mark.** No refund, correction or drawer opening is recorded.

Anything else sends as today: part returned, an unreadable answer, another payment, different amounts.

- **Why the pair is safe:** the database allows it (`packages/db/triggers/core.sql`, `refunds_guard_update`). No other code writes it: main always saves the two columns alike, or leaves the second empty or `pending` (read). Failed refunds are never sent to another box (`handover-return.ts`, `state <> 'failed'`).
- **Tips:** the comparison uses the whole card payment, tip included, never the amount asked for now. Ran: a staff cancel of 25.00 plus a 3.00 tip, returned by SumUp as 25.00 + 3.00, sends nothing, and the alert says €28.00.
- **Rounding:** both sides are exact cents. There is no tolerance.
- **If the box stops during the new read,** the refund ends as failed with today's sentence (ran).

**2. The mark stays.** One marked attempt marks the payment for good, even if a later Card attempt fails in the ordinary way. An ordinary failure can only mean SumUp could not be read that time; forgetting the mark would open Cash again. Card always asks SumUp afresh. If SumUp ever stops listing the return, Card sends the money, completes, and the alert clears (ran).

**3. Refuse Cash.** In `reserveTenderRefund`, straight after the repeat check and the `refunded_on_another_box` check:

```ts
if (request.cashInstead && returnedElsewhere(tx, tenderId))
  throw new AppError("tender.refund_unavailable", { tenderId });
```

Every way to pay a closed sale's card payment back in cash goes through this function:

| Caller | Result on a marked payment |
|---|---|
| Cash on the guest's open request (`invoice-correction-cash.ts`) | Refused, no drawer opening, no correction (ran) |
| Refund window (`give-back.ts`) | Refused; its new correction is undone in the same transaction (ran) |
| Refund on the bill (`bill-refunds.ts`) | Refused (ran). This route answers 400, not 409, for this code. Main's tests expect that; leave it |
| Guest cancel, staff cancel | Never cash. Guest cancel only uses the card; staff cancel refuses `cashInstead` |

- **Same request sent twice:** cash paid before the mark is answered again with its first result, and the drawer does not open again (ran). A refused request saved nothing, so its repeat is refused too.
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

In `table-service.md`, in the paragraph that starts "If the card refund fails, the order stays cancelled", after "Check the balance before you refund it." and its translations:

- **en:** If SumUp already shows the whole payment returned when Waitron tries the card, nothing more is refunded, the alert says so and Waitron refuses **Cash**. If you refund the payment in SumUp’s app after the card refund has failed, the alert keeps showing the amount left until someone tries the card again.
- **es:** Si SumUp ya muestra devuelto todo el pago cuando Waitron intenta la devolución a la tarjeta, no se devuelve nada más, el aviso lo indica y Waitron rechaza **Efectivo**. Si devuelves el pago en la aplicación de SumUp después de que falle la devolución a la tarjeta, el aviso sigue mostrando el importe pendiente hasta que alguien vuelva a intentarlo con la tarjeta.
- **ca:** Si SumUp ja mostra tot el pagament retornat quan Waitron intenta la devolució a la targeta, no es retorna res més, l’avís ho indica i Waitron rebutja **Efectiu**. Si retornes el pagament a l’aplicació de SumUp després que falli la devolució a la targeta, l’avís continua mostrant l’import pendent fins que algú torni a provar-ho amb la targeta.
- **ca-ES-valencia:** Si SumUp ja mostra tot el pagament retornat quan Waitron intenta la devolució a la targeta, no es retorna res més, l’avís ho indica i Waitron rebutja **Efectiu**. Si retornes el pagament en l’aplicació de SumUp després que falle la devolució a la targeta, l’avís continua mostrant l’import pendent fins que algú torne a provar-ho amb la targeta.
- **gl:** Se SumUp xa mostra devolto todo o pagamento cando Waitron intenta a devolución á tarxeta, non se devolve nada máis, o aviso indícao e Waitron rexeita **Efectivo**. Se devolves o pagamento na aplicación de SumUp despois de que falle a devolución á tarxeta, o aviso segue mostrando o importe pendente ata que alguén volva intentalo coa tarxeta.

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

The Dashboard gives **Mark handled** only to alerts saved in `incidents`. So a cancelled order whose payment was seen returned now gets a saved alert, `bill.collection_refunded_elsewhere`, with the sentences above, the same severity and the same "Go to Orders" link. The button and its route are the existing ones. The live alert `bill.collection_refund_owed` skips these orders.

- **Raised** by `raiseCollectionReturned` in the transaction that records a failed refund, once per sale while open, whoever pressed.
- **Every failed refund checks, not only one that sees the return.** A goodwill refund can see the return before the order is cancelled. If the cancellation's own refund then fails in the ordinary way, the live alert skips the order, so this alert must appear then. A test covers it.
- **Handled by a person:** only the alert changes. The refund, the refusal of Cash, the corrections and the guest's page stay as they are. If Card is pressed again and that refund fails too, a new alert appears.
- **Closed by the box:** the payment check (`recoverTenderRefunds`) marks it handled, with no person, when nothing is owed any more.
- **On another box:** `incidents` is copied with the rest of the database, as for its sibling alerts. The old box does not send its alerts back.

**Files:** `bill-refund-alerts.ts`, `tender-refund-sends.ts`, `tender-refund-recovery.ts`, `overpaid-bill-alert.ts`, `errors.ts`; `packages/db/src/alerts.ts`; the Dashboard's `alert-messages.ts` and `alert-format.ts`.

**Limit:** the saved amount is not rewritten. If SumUp stopped listing the return and Card then sent part of the money, the open alert would keep its first amount.

## What stays open

- **Who corrects the sale if the old box never returns** is on the owner's desk (A, the accountant; B, a manager's button). It does not hold up this change.
- **If this box had already returned 10.00 itself,** staff can still file that 10.00 alone with **Stop here** (ran through the server route `/file`, not on the screen). The other 15.00 is the owner's question.
- **The screens still offer Cash.** Pressing it gives the refusal.
- **A bill still open, with no receipt:** Waitron stops the second card refund there too, but Cash is not refused. That refund does not go through `reserveTenderRefund` (`bill-refunds.ts:611`, read).
- **Only part returned:** SumUp shows 10.00 of 25.00. The alert still says €25.00 left (ran).
- **The guest's request stays open** on this box after the old box's correction arrives, until staff close it (ran; the same today).
- **Not tested with the real SumUp:** a second full refund, and a refund made in its app.

## Backlog

In `docs/backlog.md`, entry **A1342**, replace the text from "After an emergency switch, a guest cancellation" to "`provider.ts:765`." with:

> When SumUp already shows a whole payment returned, Waitron sends nothing and refuses cash. Still open: who corrects the sale if the old box never returns (the owner's choice), a payment SumUp shows partly returned, and cash on a bill that has no receipt yet.

Leave the rest of the entry.

## Land-check

One pull request. It changes refund files, so it goes to the owner's desk, not through the gate.

```
Land-check:
product: 155-185
tests: 630-700
files:
- apps/server/src/bill-refund-alerts.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/tender-refund-recovery.ts
- apps/server/src/tender-refund-reservation*.ts
- apps/server/src/tender-refunds.test.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/collection-cancel-guest.ts
- apps/server/src/collection-view*.ts
- apps/server/src/errors.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/i18n/alert*.ts
- apps/dashboard/src/widgets/alert-format.ts
- packages/db/src/alerts*.ts
- apps/server/src/guide/*/table-service.md
- docs/backlog.md
- docs/superpowers/plans/*a1342*
```

The scratch build of tasks 1 and 2 added 69 server lines, before the alert's words. With it, 748 existing tests passed in 8 refund, payment, alert and return files.
