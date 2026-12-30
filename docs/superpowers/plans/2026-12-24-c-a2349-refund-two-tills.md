# A2349 · Two tills cannot both give the same refund

Branch `fix/c-a2349-refund-two-tills`, on `main` with #7048 in it. One pull request. FISCAL (`correction-payments.ts` matches `fiscal-paths.txt`): lane C's fiscal reader reads it, the owner lands it.
"Ran" = I ran it, on main or in a prototype since removed. "Read" = code only. Files behind every "ran": `receipts/a2349/`.

## Outcome

Two people have the same receipt's **Refund** open and both press **Refund 5.00**. The first gives 5.00 back. The second is told the receipt already has another refund and theirs was not made, and must press again to give more.

## Should this exist?

- **Need:** yes. On main 10.00 leaves the till and nobody is told. It can repeat until the receipt has nothing left.
- **Simplest thing that works:** the window sends the list of refunds it had read; the box refuses if there is another. No table, migration or error code is added; the till gains one line of two short sentences. (When one entry of the box's answer stands for two card refunds, it also names the second, step 7 of the route.)
- **Simpler, rejected:** put a figure in the preview's `expected`, so the till changes nothing (about 15 lines). The till asks for the preview again on each edit and at the press, so if the other person finishes before that, the figure is already new and 10.00 still goes out (ran on main: "typed after").
- **Size:** see the Land-check at the end; no file is generated.
- **Approval:** the watcher queued it (`queue.md`, A2349). The owner has not approved a design.

## Reuse search

Searched `apps/server/src`, `apps/till/src`, `scripts`, `docs` in this worktree with `rg` for `give_back.changed`, `partsKey`, `comparablePartsOf`, `readStoredGiveBack`, `correctionPaymentSales`, `overpaid_changed`, `refundPayment`, `up_to`.

| Found | Used? |
| --- | --- |
| `give_back.changed` and its words (`codes.ts`) | **Used as is**; the till's handling of it is extended |
| `readStoredGiveBack` (`give-back-press.ts`): finds an earlier press by its ids | **Used**, to recognise the press's own refunds |
| `correctionPaymentSales` (`correction-payments.ts`): the receipt plus the advances its refund can draw on | **Used**, to know which sales to look at |
| `give_back.nothing_given`, `give_back.not_recorded`, `bill_refund.amount_invalid` | **Used as is** |
| `expected` (the parts the preview showed) | Kept, not extended: it says what this press gives, not what was given before |
| `bill.overpaid_changed`: compares an amount | Not used: an amount can match by accident |

**Current design** · the refund window, frame `4-refund`, `docs/superpowers/specs/2026-12-08-one-refund-window-design.md` §4 (owner, 8 Dec 2026); DESIGN.md "The red line" (each refused thing has its own line).
**Pieces used** · `give-back-dialog.ts`, `give-back-steps.ts`, `give-back-form.ts`, `give-back-draft.ts`, `refusalLines`. No new screen, button or layout, so no drawing. Pictures: `receipts/a2349/built/`.

## Cause

`give-back.ts:493-494` compares only what this press would give with what its preview showed: kind, amount, way, dishes. Two presses for 5.00 match, so both pass. A whole dish is refused only because the dish has gone.

| Two windows, receipt 71.50 (advance 22.00) | Main | Prototype |
| --- | --- | --- |
| 5.00 cash, in turn or at once | 10.00 out, drawer opened twice | 5.00 out, once; second refused |
| 5.00 card reader, in turn or at once | 10.00 out, card asked twice | 5.00 out, card asked once |
| 5.00 of a dish | 10.00 out | 5.00 out |
| Whole dish, 16.50 | second refused | the same |
| 5.00 of an advance, cash or reader | 10.00 out | 5.00 out |
| Window open before, amount typed after | 10.00 out | 5.00 out |
| Other press finishes after this one's plan, before its card is asked | 10.00 out, card asked twice | 5.00 out, card asked once |

## Route

1. **What is sent.** The window's read (`readGiveBack`) returns `refundIds`: every refund on the receipt and its advances that has not failed. The press sends that list back as `refundsSeen`. The box makes the list; the till only repeats it.
2. **Never wrongly equal.** Each refund has a new id, so a refund and a payment cannot cancel out, as they could in a "money left" figure.
3. **Never wrongly different.** Payments, prints, reopening and other receipts add no refund to the list. A refund the card company declined is not counted (ran), nor is a listed one that later completes or fails.
4. **When it is checked.** In the transaction that moves the money, after the repeat check and before the PIN. Presses take turns on the database's write lock (`packages/db/src/tenancy.ts:28-40`). A reader press is checked again by `readerPart` (`give-back-reader.ts`), in each part's own transaction: after a correction part has opened its correction and before the refund is reserved, so before the card company is asked. A refusal there undoes that part's correction too. That second check is needed: without it the last row gives 10.00 again (ran). It is skipped only for a first part when the press's own refunds are already there, because then another send of the same press made them and its result is the answer. A later part is always checked: another person can refund while the first part waits at the card company (ran).
5. **The same press again.** Answered from its own rows before any check. Sent twice at once, or again after another person's refund: 5.00 once, card asked once (ran). Its own first part does not refuse its second: a 2.00 tip and 5.00 in one press both complete (ran).
6. **Hand-keyed card.** Staff refund on the separate terminal first and record it after, so refusing the record would hide money already gone. The till reads the receipt again before it shows that step, and stops there if there is another refund (ran). The box does not refuse the record for a refund the window had not read; it still refuses one that no longer fits the receipt.
7. **The rest of a stopped press.** The till saves, with the rest, the list the press had sent and the refunds the press itself made, and sends that. If the box refuses it because of another refund, the till reads the receipt again and says it changed. A press made once that read has succeeded sends the new list; one made before is refused again. When two card refunds of one press are answered as one entry (a tip and money paid on top), the answer names the second in `moreRefundIds`; without it the press's own refund stopped its rest (ran).

**Must still work (ran):** a second refund from a fresh window; the second person's refund when the first was declined.
**A press with no list is refused as a bad request** (watcher, 24 December 08:32: nothing is in production, so no older page has to work). Every press the till sends carries the list, **Refund the rest** included. A rest saved on a till before this change has no list and is refused; nothing is in production.

## What the person sees

The window stays open and reads the receipt again, with the button busy and no red line until that read ends. Then one red line (words: lane P's first read, `receipts/a2349/impeccable-1.md`, 24 December 13:45):

| What the read shows | The line |
| --- | --- |
| A refund the press had not seen, finished or under way | "There is already another refund on this receipt. Yours was not made." |
| No such refund, or the read failed | "What can be refunded on this receipt changed since it was checked. Nothing has been refunded." |

| Language | First sentence | Second sentence |
| --- | --- | --- |
| Spanish | Ya hay otra devolución de este ticket. | La tuya no se ha hecho. |
| Catalan | Ja hi ha una altra devolució d’aquest tiquet. | La teva no s’ha fet. |
| Valencian | Ja hi ha una altra devolució d’este tiquet. | La teua no s’ha fet. |
| Galician | Xa hai outra devolución deste tícket. | A túa non se fixo. |

- **The amount left** is not said here: the amount field shows it, one step back.
- **Amount now too high:** the line above, then only "The amount must be over 0 and up to €37.00.", and the button is off. "This amount cannot be refunded this way." is left out while that line shows.
- **By dish:** a dish no longer offered is unticked. With none left ticked the button is off and the line stands alone.
- **The other refund still under way:** the window shows that refund, with both sentences of the line.
- **Separate terminal, once staff confirmed they refunded there:** a refused record never says that nothing was refunded, nor "Yours was not made.". It gives the reason where that reads true, then "The refund could not be recorded.". The same when that record's answer was lost and it is sent again; if the receipt cannot be read then, that sentence heads the result. A failure with no known cause says only "Request unsuccessful, please try again.", and a refusal that does not show whether the record was written keeps **Send again**.
- **A lost press sent again while the window already shows a refund under way:** the window ends with "Nothing was refunded" and only "What can be refunded on this receipt changed since it was checked.", as before (a separate terminal's record: the point above).
- **Refund the rest:** only "What can be refunded on this receipt changed since it was checked."
- **Cancelling a paid collection (#7080):** the box checks the order before it looks for unseen refunds, so the window says that window's own reason: "The order is cancelled." or "Part of this order has already been refunded."

Otherwise the button stays on, and the next press sends the new list. No sentence gives advice.

## Tests, failing first

The cases that must refuse fail without the fix. Two card reader presses at once have no case of their own: there the open correction can stop the second press first, depending on timing. "After the plan" covers what the check adds.

- **Box, `give-back.test.ts`, `give-back-advances.test.ts`:** each table row except the whole dish: the second answers 409 `give_back.changed`; one refund row; one drawer job or card call. "After the plan" uses the existing `beforeReader` hook.
- **Box, a later part:** another person's refund while the first part is at the card company stops the next part; the rest goes with a fresh list.
- **Box, must not refuse:** same press twice and after another's refund; fresh window; after a decline; tip and refund together; a hand-keyed record; the rest after two card refunds answered as one entry.
- **Box, bad request:** a press with no `refundsSeen`, or one that is not a list of ids.
- **Till, `give-back-dialog.test.ts`:** the press carries `refundsSeen`; on the refusal it reads again, says which line applies once that read ends, unticks a lost dish, and the next press carries the new list; the hand-keyed step does not open; the other refund under way; the rest goes with its own press's list, and with the new one after a refusal.
- **Till, `state/give-back.test.ts`:** a lost press and a rest keep their own lists.
- **Wire, `scripts/give-back-wire.test.ts`:** the box parses the till's `refundsSeen`.
- **Existing checks:** three whole-record assertions in `state/give-back.test.ts` gain `refundsSeen`, as do the request bodies asserted in `give-back-client.test.ts` and `scripts/give-back-wire.test.ts`; no other assertion that was there before the branch changes. Test presses and window fixtures gain the list. `give-back-restatement.e2e.test.ts` ("one after the other on two tills"), golden huella, `inmutabilidad.test.ts`, `write-path.e2e.test.ts` and `packages/fiscal*` stay unedited.

## Tasks

1. **Box:** `refundIdsOn`, `refundIds` in the read, `refundsSeen` in the press, both checks, tests. Take the sales from what `readGiveBack` has already read, not a second query.
2. **Till:** send the list, save it with a rest, read again on the refusal, which red line, hand-keyed check, wire test. `give-back-dialog.ts` may not pass 1,000 lines, so the refusal wording moves to `give-back-steps.ts` and the form's checks to `give-back-form.ts` (`formErrors`); `stillOffered` is new in `give-back-draft.ts`. No raised cap.

## Open pull requests

- **#7048** (A2327) has landed; this branch is on top of it. A2333 was not checked for overlap.
- **#7026, #7018** (lane F) have landed. #7018's own refund is only for overpaid money, which the box already limits (read). When A2313 lets the Dashboard use this refund, it **must send `refundsSeen`**; a press without it is refused `management.request_invalid`. Lane F has been told.
- **#6981, #7012:** neither changes the refund window's files. The prototype did not apply to them at the imports of `correction-payments.ts`; expect a small rebase.

## Limits

**30 December 2026.** [A2646](2026-12-30-a2646-terminal-record.md) changes the first case below. When another refund leaves too little on the original terminal payment or takes the same dish, the receipt window records the payout alone.

**26 December 2026.** [A2446](2026-12-26-f-a2446-terminal-refund.md) adds a separate-terminal notice and counts refunds of held payments in the receipt check. This supersedes the last bullet below.

- Once one person is at the hand-keyed step, a refund another person makes, by any method, no longer stops theirs: both go out (ran: 5.00 in cash, then 5.00 recorded from the terminal). The terminal's record is accepted only while its amount and dishes still fit the receipt; otherwise the box refuses it, though the money has left (ran: two of 20.00 on a 34.00 payment, and the same dish twice).
- If the second read fails, the person sees the general line, and the next press is refused until a read works. At the hand-keyed step a failed read lets the press go on, as today.
- A card reader press refused `invoice_correction.already_open` does not read the receipt again.
- When a card reader press in two parts gives the first back and the second is refused, the till offers no **Refund the rest**, as after any refusal in an answer: staff start a new refund on the receipt as it now stands.
- Overpaid money the day close kept on a payment, given back by the bill's own Refund, is not on the receipt's list, so a refund of the receipt pressed after it is not stopped (ran: 2.00 and 2.00 of 7.00, within what was overpaid).

## Decided by the watcher, 24 December 08:32

1. **Leave the bill's own Refund out: yes.** 5.00 twice on an open bill makes the bill ask for 10.00 more (49.50 to 59.50, ran), so it shows. A correction paid in parts cannot pass its approved amount (read).
2. **Any new refund on the receipt stops the press, even for another dish or amount: yes.** It costs one more press.
3. **Accept a press with no list: no** (watcher). The list is required.

Land-check:
product: 110-392 (some of the added lines are a pure move)
tests: 200-789
files:
- apps/server/src/correction-payments.ts
- apps/server/src/give-back*.ts
- apps/server/src/advance-full-invoice.test.ts
- apps/server/src/advance-money.test.ts
- apps/server/src/advance-taken-off.test.ts
- apps/server/src/booking-advance-waiting.test.ts
- apps/server/src/find-bill-bills.test.ts
- apps/server/src/handover-controlled.e2e.test.ts
- apps/server/src/invoice-correction-api.test.ts
- apps/server/src/reopen-with-advance.test.ts
- apps/server/src/tender-refund-links.test.ts
- apps/server/src/testing/advance-bills.ts
- apps/server/src/testing/bill-venue.ts
- apps/server/src/testing/full-invoice-give-back.ts
- apps/till/src/api/give-back-types.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/t.test.ts
- apps/till/src/i18n/strings/corrections.ts
- apps/till/src/i18n/strings/corrections-gl.ts
- apps/till/src/api/give-back-client.test.ts
- apps/till/src/state/give-back*.ts
- apps/till/src/widgets/give-back-*.ts
- apps/till/src/till-app-adjustments.test.ts
- apps/till/src/till-app-refund.test.ts
- scripts/give-back-wire.test.ts
- apps/server/src/errors.ts
- docs/backlog.md
- docs/superpowers/plans/2026-11-24-give-money-back.md
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md
- docs/superpowers/plans/2026-12-24-c-a2349-refund-two-tills.md
