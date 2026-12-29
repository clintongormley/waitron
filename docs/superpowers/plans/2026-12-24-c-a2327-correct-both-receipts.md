# A2327 · Refund part of an advance after the final ticket has printed

Branch `fix/c-a2327-correct-both-receipts`, from main `3ca0ccbe79`. One pull request. FISCAL: lane L reads it, the owner lands it.
"Advance" = a payment with its own receipt. "Ran" = I ran it in a prototype, since removed. "Read" = code only.

## Outcome

Staff find the advance's receipt in **Find a bill** and press **Refund**, as today. When its bill's final ticket is printed but not fully paid, one press gives the money back and corrects both receipts. The bill then asks for the right amount: €54.50, not €49.50. It works the same for a Counter order and a table's bill.

## Review findings, fixed 24 December

Each was a failing test in `apps/server/src/advance-reopening.test.ts` before its fix.

| Finding | Fix |
| --- | --- |
| 1. While the advance's correction waited to be filed, Pay later was still accepted | `deferred-close.ts`: Pay later refuses `advance.correction_open`, as Close without paying and Left unpaid do |
| 2. A card refund declined late left its correction open, so the bill could not be paid in full, and with two advances the other one's refund could not be filed | `tender-refund-sends.ts`: recording the decline drops the correction, unless some of its money is already back. `give-back-reader.ts`: an immediate decline no longer logs an error when that has already happened |
| 3. A reader refund pressed as the trading day changed gave the money back, then could not be filed, because the right was decided at the press's first reading of the clock | `give-back.ts`: the right is asked again at the time the correction opens, before the card is asked. It now refuses `authorization.not_permitted` (`sale.rectify`) and moves no money |
| Final review 1. A holder's correction refunded in two parts was never filed by itself; in cash its last part was refused | `advance-reopening.ts`: the refund's approval counts only when one completed refund gave the whole correction back; otherwise the filing stands on the opening approval, or on that of the person giving the cash |
| Final review 2. After the box's clock stepped back past the ticket's time, a waiter's refund asked `sale.rectify` | `advance-reopening.ts`: whether a ticket took the advance off is read from the database. Only a repeat sent after the correction has ended still compares the two times, so there another waiter can still be asked for `sale.rectify` after such a step; no money moves |
| Fiscal read 2. While the correction waited, cash for the whole bill was refused but a new card-reader payment for it was taken and the card charged | `bill-payments.ts` (`beginBillPayment`): a reader payment that would cover a printed bill refuses `advance.correction_open` before the card company is asked. Every reader payment starts there: a whole bill, a split share, chosen items, a Counter order, and a new try after a decline. A part payment is still taken, as in cash; the same press sent again still answers as it did; a bill staff have reopened is still paid by reader |

## Reuse search

Searched `apps/server/src`, `apps/till/src`, `packages/core/src`, `docs` with `rg` for `reopenBill`, `closeSettledReopenedBill`, `refusePlainRefundOfAdvance`, `billReopenRefusal`, `taken_off_final_invoice`, `close-reopened`.

| Found | Used? |
| --- | --- |
| Refund window for an advance whose ticket has not printed: opens a correction, moves the money, files (`give-back.ts`, `give-back-reader.ts`, `fileCorrectionIn`) | **Used as is.** It already handles cash, keyed card, reader, repeats and late answers |
| Reopen in place and close (`bill-reopen.ts:61`, `bill-reopen-close.ts` `closeSettledReopenedBill`) | **Used**; reopening gains an entry point without a screen's revision number |
| Finish table's "Cancel and refund": reopen, change, close in one step (`finish-party-service.ts` ~270-300) | **Pattern copied** |
| `openReopenedAdvanceCorrection` (`bill-refunds.ts:459`) | Not used: only for a bill already reopened and overpaid |
| Till's **Reopen bill** (`split-after-print`) | Not used: it credits the whole receipt and makes a new bill, and refuses a Counter order (`bill-reopen-state.ts:26`) |

**Current design** · the refund window, frames `4-refund` and `7-receipt` of `docs/superpowers/specs/2026-12-08-one-refund-window-design.md` (owner, 8 Dec 2026; amended 14 Dec, O19), and DESIGN.md "How a refund ends".
**Pieces used** · `give-back-dialog.ts`, `give-back-result.ts` (`refundResult`, `resultTitle`, `refundFoot`), `give-back-under-way.ts`, all unchanged. No new screen, button or layout, so no drawing. Two sentences lose the word "table's". Lane P reads those.

## Route: (a) Refund does the three steps

| | (a) Refund does it all | (b) Show Reopen on a Counter order |
| --- | --- | --- |
| Size | about 60-150 product lines | about 650 (read: PR 3-i-a of the 8 Dec plan) |
| Screens | none | new states, frames 2 and 2b still to be redrawn |
| Owner's spec | O10 "Staff never handle an advance's receipt"; O17 one press done as a Reopen; O19 nobody closes a bill to move on | asks staff to reopen and close |

**"As on a table's bill" does not exist yet.** The till's Reopen for a table is the older credit-and-new-bill route. No till screen calls the in-place one (read: no non-test match for `/reopen` or `close-reopened` in `apps/till/src`).
_(2026-12-28, A2531 PR 1: the till now calls `/reopen` for a paid bill while its table is open.)_
_(2026-12-29, A2531 2c-1: a paid bill whose table has finished is reopened from its receipt in **Bills**, on its own screen.)_

**Order inside one database transaction:** file the advance's correction exactly as today → reopen the bill in place → close it, which files the ticket's correction. Correcting the advance first is the owner's choice (17 Dec 09:45).

| What can go wrong | What happens (all ran, Counter and table, unless marked) |
| --- | --- |
| Cash, a filing is refused | Everything is undone: no money recorded, nothing filed, bill not reopened, drawer not opened (drawer: read) |
| Reader or keyed card, a filing is refused after the money moved | Nothing filed, bill not reopened, alert `invoice_correction.filing_refused`. The bill refuses full payment, in cash or by reader (`advance.correction_open`). The background check retried, filed both and cleared the alert; one refund only |
| Reader declines, at once or later | The refund is recorded as declined, its correction is dropped, nothing is filed and the bill still asks 49.50. A correction with any of its money already back stays open (review finding 2) |
| Reader does not answer | Payment refused (`bill.refund_in_progress`). When the answer comes, both are filed, or if it was declined the row above applies |
| Same press repeated, or twice at once | Same answer, one refund, two corrections |
| Refund given in two parts | No press leads to it: each opens its own correction and refunds the whole of it once. A correction a holder of `sale.rectify` opened without moving money can be refunded in parts, by card or in cash. By card both receipts then file on that holder's approval; in cash the advance's files on that of the person giving the last part, who needs `sale.rectify` or a holder's PIN (ran at a table only; final review, finding 1) |

## What is filed

| Case | Filed, in order | Bill asks |
| --- | --- | --- |
| 71.50 / 22 / 5 (ran: cash, keyed, reader) | ticket 22.00; ticket 49.50; advance corrected to 17.00; ticket corrected to 54.50 (both R5, by substitution). Paying files nothing more | 54.50 |
| Whole 22 back (ran) | advance to zero; ticket corrected to 71.50 | 71.50 |
| … then Cancel order (ran, Counter) | ticket credited 71.50; everything at zero | nothing |
| Never paid, food taken, Close without paying (ran) | nothing more: served 71.50, paid 17.00, unpaid 54.50 | 54.50 |
| Seed 757455, the reading's hand case (read, not rerun by hand) | 1.35 back: advances 21.81 and 6.31, ticket 15.38. Cut to 10.17, return 15.38 then 17.95: 10.17 kept and declared | 0 |
| Seed 757455, lane L's script (ran) | later steps differ: ends 13.83 kept, 13.83 declared, bill closed | 0 |

## Changes by file

**Task 1 · Core, and the server route** (about 60 calls)

| File | Change |
| --- | --- |
| `packages/core/src/partial-correction-breakdown.ts` | Nothing here: #6999 landed the rule this plan needed, that a correction closing a reopened bill may hold only an advance's reversed line. Used when the whole advance goes back |
| `apps/server/src/advance-reopening.ts` (new) | Which unpaid printed bill took this advance off; may it be reopened; reopen and close it; whose refund approves the filing |
| `apps/server/src/bill-reopen.ts` | Same checks as `reopenBill`, without a screen's revision; stores the refund's approver |
| `apps/server/src/advance-taken-off.ts` | `refusePlainRefundOfAdvance` refuses whenever a ticket took the advance off; the `settled` flag goes. New check for corrections: allowed while the bill can be reopened. A payment or refund under way shows as a wait, not as "taken off" |
| `apps/server/src/invoice-corrections.ts` (997 of 1,000 lines) | The two correction checks (`:175`, `:277`) call the new one; `fileCorrectionIn` ends by correcting the bill. Move `billOfAdvance` to `bill-advances.ts` to make room. Its deps type widens to `InvoiceCorrectionEndDeps` |
| `apps/server/src/tender-refund-reservation.ts:430` | Calls the new check |

**Task 2 · Who may do it, and the dead end** (about 60 calls)

| File | Change |
| --- | --- |
| `apps/server/src/give-back.ts`, `give-back-plan.ts` (`:278-290`) | A refund that also corrects the unpaid ticket asks the refund's own right, not `sale.rectify`, unless the ticket is from an earlier trading day |
| `apps/server/src/invoice-corrections.ts`, `invoice-correction-alerts.ts:191` | That filing, at once or late, stands on the completed refunds' approval (`advanceCorrectionId`); the caller has checked the bill |
| `apps/server/src/close-without-paying.ts`, `unpaid-departure.ts`, `deferred-close.ts` | Refuse `advance.correction_open`, naming the receipt, while the correction is open |
| `apps/server/src/tender-refund-sends.ts`, `give-back-reader.ts` | A declined card refund drops its correction (finding 2) |
| `apps/server/src/bill-payments.ts` | A new reader payment of the whole printed bill waits for the correction (fiscal read, finding 2) |
| `apps/server/src/give-back-press.ts`, `invoice-correction-api.ts`, `invoice-correction-cash.ts` | Types and dependencies the filing now needs |

**Task 3 · Words and records** (about 40 calls): `apps/till/src/i18n/codes.ts`, and a comment in `apps/till/src/widgets/pay-refusal.ts`; comments at `closed-bill-money.ts:137` (delete its untrue first sentence, keep the one on refund order) and `errors.ts:895-907,1050-1056`; the guide's `table-service.md` in five languages (English `:722-726` says a Counter order is the exception); dated pointers in `docs/superpowers/plans/2026-11-25-reopen-with-advance.md` and at DA2 in `docs/superpowers/plans/2026-12-07-a1914-reopen-left-unpaid.md`; `docs/backlog/fiscal.md`.

**Who else reads the changed rules**

| Reader | Effect |
| --- | --- |
| `refusePlainRefundOfAdvance`: `tender-refund-reservation.ts:434`, `give-back-read.ts:186`, `give-back-plan.ts:614` | Plain refund of a printed Counter advance now refused, which closes the hole |
| `refuseTakenOffAdvance` through `refuseAdvanceRefund` (`bill-refunds.ts:343,364`) | Unchanged |
| `billReopenRefusal`: `split-after-print.ts:266`, `advance-taken-off.ts:140` | Unchanged; still words the refusal |
| `fileCorrectionIn`: cash, person, automatic, close | The first three gain the bill's correction. Close passes `advanceCorrectionId`, so it never files twice |
| `closed-bill-money.ts` | Query unchanged. Kept money was right in every case |
| Close without paying | Right figures, no change (ran) |
| Day close | No change: `advance.correction_open` is already a wait there (`close-of-day.ts:72`) (read) |
| Find a bill, Orders | Paid 17.00, still owed 54.50 (ran). See limits for Orders' Total |
| Papers | Two corrected receipts print. The ticket's shows −17.00 and 54.50 (ran for a Counter order only; at a table the probe stopped on its own lookup, so the builder checks it). With no printer it is listed as not delivered (read) |
| Take cash and drawer | Same checks as any cash refund; one drawer opening for the refund (ran) |

## Tests, failing first

All the server cases are in `apps/server/src/advance-reopening.test.ts`. The main case runs for three pairs of place and payment, which between them cover both places and all three ways to pay; the other cases run at one place each unless named.

Main today: Counter files nothing and asks 49.50; table refuses (ran, both red).

| Test | Assertion that fails if the behaviour goes |
| --- | --- |
| 71.50/22/5: Counter with cash, Counter with a hand-keyed card, table with the reader | asks "54.50"; versions 17.00 then 54.50; paid 54.50 files nothing more; kept = declared = 71.50; cash and reader ask no PIN, the keyed card asks only `sale.refund` |
| Whole advance back, then Cancel order | asks "71.50"; then every total 0 |
| Two advances on a part-paid ticket, and a second refund of the same advance | each refund corrects its own advance and the ticket again |
| Goodwill of 55.00 after payment, more than the ticket's own 54.50 | the press accepts what the preview showed (one.md 1); kept = declared = 16.50 |
| Same press twice at once and again later; another waiter sending it again | one refund, filed once |
| A full invoice for the advance, and for the ticket | R1 for the full invoice, R5 for the other; asks 54.50 |
| A tip on the advance | stays given |
| Ticket from an earlier trading day, cash and reader; a reader refund pressed as the day changes (finding 3) | asks `sale.rectify` before any money moves; a holder's PIN files both |
| Reader declined at once; unanswered then completed or failed; two advances, one declined late (finding 2) | versions filed 0 or 2, one refund; after the late decline the bill is paid 49.50 in full |
| Declined late with some of the correction's money back | the decline is recorded and the correction stays open |
| Cash refund whose filing is refused | everything undone, drawer not opened |
| Filing refused after the money moved, then retried | payment refused meanwhile; then two corrections, one refund, no alert; also on a later day |
| The same, then Close without paying, Left unpaid, Pay later (finding 1, Counter and table) | all refused `advance.correction_open`; File now files both; then Close without paying leaves 54.50 unpaid |
| A reader payment of the whole bill, as an amount or as one share, while the correction waits (fiscal read 2) | refused `advance.correction_open`, the card company not asked; a part payment is taken, and once both receipts file the bill is paid in full |
| The same bill reopened by staff, then paid 54.50 by reader | accepted; both receipts file |
| Bill put on Defer payment | dishes and an amount refused on the advance's own receipt (`advance.taken_off_final_invoice`), its tip refunded, nothing filed |
| **Still allowed:** advance refunded before the ticket prints | one correction only, no reopening |
| **Still refused:** ticket fully paid; bill left unpaid; money moving on the ticket | `advance.taken_off_final_invoice`, or `order.payment_in_flight`; nothing filed |
| A holder's correction given back in two parts, by reader and in cash (final review 1) | both receipts file; the bill is paid 54.50 |
| Refund pressed after the box's clock stepped back past the ticket's time (final review 2) | asks no PIN; files on the waiter's approval on a later day |
| A payment begun on the bill after the correction opened | the refund is refused `order.payment_in_flight`; the card company is not asked |
| Core: a deduction reversal alone | accepted when closing a reopening, still refused otherwise |
| Run and reported in the pull request, not committed | the random sequences below; on the prototype, goodwill of 52, 54.50, 55 and 60, and the €72 dish cut by 52, or given 48 back and then cut by 4 |

**Random sequences, on the finished code:** seeds 757455 and 337748 pass. The 110 from 990017: 109 pass, 1409724 fails. The 110 from 5150 with tables added: 109 pass, 72 refunds on this route; 527804 fails. Both failures end with the reopened bill still open after `bill.dish_holds_goodwill`, a known separate fault. The fiscal reader ran both seeds on main too: both fail there in the same way, and neither refunds an advance before payment. **24 December: changed by A2333** ([plan](2026-12-24-c-a2333-second-advance-refund.md)).

## Changed test checks

Line numbers are this branch's.

| Where | Before | After | Why |
| --- | --- | --- | --- |
| `apps/server/src/give-back-advances.test.ts:746` | plain refund 200, then 49.50 settles; a later 55.00 takes 5.50 from the advance (refunds of 500 and 550), which shows 5.00 given back plainly | plain refund 409; same amounts through Refund, then 54.50 settles; the later 55.00 takes 0.50 from it (50 and 500), which shows 0.00 given back plainly | the fault itself |
| `reopen-with-advance.test.ts:1120` | printed bill with no table: plain refund 200 | 409 | same |
| `reopen-with-advance.test.ts:927` | table, printed: Refund refused | allowed; both corrected | same at a table. **Not named in the queue** |
| `reopen-with-advance.test.ts:994` | the same, view and preview | allowed; the plain refund stays 409 | as above, and it is the owner's RA-D4: see decision 2. **Not named in the queue** |
| `codes.test.ts:1608-1650`, `till-app-bill-payments.test.ts:11294,11317` | "the table's bill" | "the bill" | words below |
| `free-item-share.test.ts:391`, `invoice-correction-alerts.test.ts:105`, `invoice-correction-cards.test.ts:63`, `invoice-corrections.test.ts:195`, and the helper `testing/invoice-correction.ts:192` | dependencies without the database and trading check | the same with both | the filing's new dependencies; no assertion changed |
| `scripts/sent-order-open.test.ts:246` (the watcher, 24 December 05:39) | `previewReopenedBill` and `reopenBill` may call the bill opening write | `reopenForAdvance` too | the reopening inside Refund |
| `codes.test.ts:1670-1677` (the same answer) | "The receipt cannot be issued while a refund on the advance payment A/12 is under way." | "This bill cannot be printed, paid or closed while …" | staff now also see it on a bill already printed |
| `codes.test.ts:2073-2074` (the same answer) | "already taken off the table's bill" | "already taken off the bill" | wrong for a Counter order |
| `codes.test.ts:1614-1633,2074`, Spanish (lane P, 24 December) | "se descontó en la cuenta" | "se descontó de la cuenta" | an amount is taken off "de" something |
| `codes.test.ts:1543`, Galician (lane P, 24 December) | "pagamentos á conta" | "pagamentos a conta" | the word the till uses elsewhere; with the accent it reads "to the bill" |

`reopened-bill-money.test.ts:384`, the queue's third test, **passes unedited**. Golden huella and inmutabilidad stay unedited.

## Staff sentences

No new refusal. Two existing ones say "the table's bill", which is wrong for a Counter order. The final review changed two more, `advance.correction_open` and the full invoice's `advance_taken_off` ("Changed test checks", the rows marked "the same answer"), in every language in `apps/till/src/i18n/codes.ts`. Lane P then corrected the Spanish and Galician below, "pagamento á conta" in six older Galician sentences, and the guide: the receipt button's own name in Catalan and Galician, and Defer payment, in two paragraphs.

| | Taken off a bill | Bill not fully paid yet |
| --- | --- | --- |
| Spanish | Este pago a cuenta se descontó de la cuenta{n}, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía. | Este pago a cuenta se descontó de la cuenta{n}, que aún no está pagada del todo, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía. |
| English | This advance payment was taken off the bill{n}, so dishes or goodwill cannot be refunded from this ticket or invoice. | This advance payment was taken off the bill{n}, which is not fully paid yet, so dishes or goodwill cannot be refunded from this ticket or invoice. |
| Catalan, and Valencian (same text) | El pagament a compte s’ha descomptat del compte{n}. Des del tiquet o la factura no es poden retornar diners pels plats o per cortesia. | El pagament a compte s’ha descomptat del compte{n}, que encara no s’ha pagat del tot. Des del tiquet o la factura no es poden retornar diners pels plats o per cortesia. |
| Galician | O pagamento a conta descontouse da conta{n}. Non se poden devolver cartos por pratos ou por cortesía desde este tícket ou factura. | O pagamento a conta descontouse da conta{n}, que aínda non está pagada de todo. Non se poden devolver cartos por pratos ou por cortesía desde este tícket ou factura. |

## Risks and limits

- The prototype and its tests are kept in `~/waitron-campaign-c/receipts/a2327/prototype/`, for comparison; the build starts test first.
- **The two reader faults do not occur here.** They came from splitting the payment. Full give-back after a reader payment returned everything, and seed 337748 passed.
- **two.md findings 2, 3 and 4 do not apply:** right figures in Close without paying, and the corrected receipt shows €17.00 off and 54.50 due and paid. The A4 page itself was not rendered; the builder does that.
- **two.md finding 5 half applies:** Orders shows Still owed 54.50 but Total 49.50, marked credited in part. Total reads the original receipt for any corrected bill (`orders-list.ts`). Left alone.
- **Seed 663288 is not made more reachable.** I reproduced it with no refund before payment: reopen a paid bill, cut it, return part of an advance, cut again, return more: `invoice_correction.already_open`. This route files at once and leaves no correction open. Named for lane L, not fixed. **24 December: changed by A2333** ([plan](2026-12-24-c-a2333-second-advance-refund.md)).
- **A bill left unpaid** cannot have its advance refunded from the receipt while it stays so. A table's bill can be reopened first and its advance refunded there (`reopen-with-advance.test.ts`, "a printed bill its party left unpaid").
- **If a filing keeps being refused** after a card refund, the bill cannot be fully paid until it files. That is safer than taking 49.50.
- **Reopen bill at a table (the older credit-and-new-bill route) does not wait for the correction.** Ran: a card refund whose filing was refused, then Reopen bill, is accepted. The new bill refuses full payment (`advance.correction_open`) and the background check can no longer file, until a holder of `sale.rectify` presses File now; it then asks 54.50 and is paid. Not changed here.
- **A reader payment while the correction waits.** One for the whole bill is now refused before the card is charged. One already under way makes the refund wait (`order.payment_in_flight`, ran). What is left: a part payment is on the reader and the rest is then paid in cash. Both are taken; the bill stays unpaid, and asks the missing 5.00 once the correction files (ran up to the cash; the 5.00 is read). **24 December: once A2333 lands**, the till's check refuses that cash first.
- **A hand-keyed card is still asked for first.** The till's check before staff key the card (`previewBillPayment`) does not see the waiting correction, so the card can be charged on its own machine and the payment then refused `advance.correction_open` (ran). Not changed here. **24 December: no longer true once A2333 lands**, which refuses it at that check ([plan](2026-12-24-c-a2333-second-advance-refund.md)).
- **Two tills showing the same refund can each give it**, on main too. Its own item: A2349.
- Not run: a real browser, a real card.

## Decisions (watcher, 24 December 02:10, after a fresh reader ran the prototype)

1. **Who may do it.** Anyone who takes payments, with no PIN for a cash or reader refund; a hand-keyed card asks `sale.refund`, as it already did; otherwise a PIN only where a manager must approve (O5, O7 of the 8 December refund spec). This is the approval #6918 built for reopened bills (`bill-refunds.ts:459`, core `authorizeAdvanceRefund`), used here too, late filing included (`invoice-correction-alerts.ts:191`). `sale.rectify`, or its holder's PIN, stays only when the ticket is from an earlier trading day (O9), judged when the correction opens. Refunding the same advance before its ticket prints is not changed.
2. **Tables work the same as the Counter.** The 8 December spec, later than RA-D4 (25 November), says staff refund an advance "like any other" and "Waitron does the paperwork itself" (section 2.5). The pull request says in plain words that this replaces the owner's answer of 25 November.
3. **A dead end is closed.** The card refund goes through, its filing is refused, staff then use Close without paying: the filing could never succeed, with 0.00 kept and 71.50 declared for ever. While that correction is open, Close without paying (`close-without-paying.ts`), Left unpaid (`unpaid-departure.ts`) and Pay later (`deferred-close.ts`) refuse `advance.correction_open`.

**Core's approval rule is unchanged.** `authorizeAdvanceRefund` (`packages/core/src/correction-reopen.ts`) accepts one completed refund equal to the whole correction. This plan first widened it to the sum of several refunds, for a refund coming back in two parts. A press never needs it: it opens a correction and refunds the whole of it once, and a second refund against the same correction was refused in every state tried (declined, pending, back but not filed, filed). A holder's correction refunded in parts files on the holder's approval by card, and on that of the person giving the last part in cash. The wider rule was built and then removed in a commit of its own, so A2333 can bring it back if it needs it. **24 December: changed by A2333** ([plan](2026-12-24-c-a2333-second-advance-refund.md)).

```
Land-check:
product: 240-350
tests: 850-960
files:
- apps/server/src/give-back.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/give-back-press.ts
- apps/server/src/give-back-reader.ts
- apps/server/src/tender-refund-sends.ts
- apps/server/src/deferred-close.ts
- apps/server/src/free-item-share.test.ts
- apps/server/src/testing/invoice-correction.ts
- apps/server/src/close-without-paying*.ts
- apps/server/src/unpaid-departure*.ts
- apps/server/src/advance-reopening*.ts
- apps/server/src/advance-taken-off*.ts
- apps/server/src/bill-reopen.ts
- apps/server/src/bill-advances.ts
- apps/server/src/bill-payments.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/invoice-corrections.test.ts
- apps/server/src/invoice-correction*.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/errors.ts
- apps/server/src/give-back-advances.test.ts
- apps/server/src/reopen-with-advance.test.ts
- apps/server/src/guide/*/table-service.md
- apps/till/src/i18n/codes.ts
- apps/till/src/i18n/codes.test.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/widgets/pay-refusal.ts
- docs/backlog/fiscal.md
- docs/backlog.md
- docs/compliance/2026-11-19-adviser-meeting.md
- docs/developers/conventions-data.md
- .claude/rules/data.md
- scripts/sent-order-open.test.ts
- docs/superpowers/plans/2026-12-05-a1885-deposit-corrective.md
- docs/superpowers/plans/2026-12-06-a1885-route-a.md
- docs/superpowers/plans/2026-11-25-reopen-with-advance.md
- docs/superpowers/plans/2026-12-07-a1914-reopen-left-unpaid.md
- docs/superpowers/plans/2026-12-24-c-a2327-correct-both-receipts.md
```
