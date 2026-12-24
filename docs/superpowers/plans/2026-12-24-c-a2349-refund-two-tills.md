# A2349 · Two tills cannot both give the same refund

Branch `fix/c-a2349-refund-two-tills`, on top of #7048 (#7048 as rebased, `0d0640c05a`). One pull request. FISCAL (`correction-payments.ts` matches `fiscal-paths.txt`): lane C's fiscal reader reads it, the owner lands it.
"Ran" = I ran it, on main or in a prototype since removed. "Read" = code only. Files behind every "ran": `receipts/a2349/`.

## Outcome

Two people have the same receipt's **Refund** open and both press **Refund 5.00**. The first gives 5.00 back. The second is told the receipt changed and nothing was refunded, sees the new amount left, and must press again to give more.

## Should this exist?

- **Need:** yes. On main 10.00 leaves the till and nobody is told. It can repeat until the receipt has nothing left.
- **Simplest thing that works:** the window sends the list of refunds it had read; the box refuses if there is another. No table, migration, error code or sentence is added.
- **Simpler, rejected:** put a figure in the preview's `expected`, so the till changes nothing (about 15 lines). The till asks for the preview again on each edit and at the press, so if the other person finishes before that, the figure is already new and 10.00 still goes out (ran on main: "typed after").
- **Size:** the prototype adds 113 lines and removes 16 in 11 files, none generated. Later changes touch no extra files.
- **Approval:** the watcher queued it (`queue.md`, A2349). The owner has not approved a design.

## Reuse search

Searched `apps/server/src`, `apps/till/src`, `scripts`, `docs` in this worktree with `rg` for `give_back.changed`, `partsKey`, `comparablePartsOf`, `readStoredGiveBack`, `correctionPaymentSales`, `overpaid_changed`, `refundPayment`, `up_to`.

| Found | Used? |
| --- | --- |
| `give_back.changed`, its words, and the till's handling of it (`codes.ts:1111`) | **Used as is** |
| `readStoredGiveBack` (`give-back-press.ts`): finds an earlier press by its ids | **Used**, to recognise the press's own refunds |
| `correctionPaymentSales` (`correction-payments.ts`): the receipt plus the advances its refund can draw on | **Used**, to know which sales to look at |
| `give_back.up_to`, `give_back.nothing_given`, `bill_refund.amount_invalid` | **Used as is** |
| `expected` (the parts the preview showed) | Kept, not extended: it says what this press gives, not what was given before |
| `bill.overpaid_changed`: compares an amount | Not used: an amount can match by accident |

**Current design** · the refund window, frame `4-refund`, `docs/superpowers/specs/2026-12-08-one-refund-window-design.md` §4 (owner, 8 Dec 2026); DESIGN.md "The red line" (each refused thing has its own line).
**Pieces used** · `give-back-dialog.ts`, `give-back-steps.ts`, `give-back-draft.ts`, `refusalLines`. No new screen, button or layout, so no drawing. Picture: `receipts/a2349/changed-es-390.png`.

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
4. **When it is checked.** In the transaction that moves the money, after the repeat check and before the PIN. Presses take turns on the database's write lock (`packages/db/src/tenancy.ts:28-40`). A reader press is checked again in each part's own transaction, before the card company is asked. That second check is needed: without it the last row gives 10.00 again (ran).
5. **The same press again.** Answered from its own rows before any check. Sent twice at once, or again after another person's refund: 5.00 once, card asked once (ran). Its own first part does not refuse its second: a 2.00 tip and 5.00 in one press both complete (ran).
6. **Hand-keyed card.** Staff refund on the separate terminal first and record it after, so refusing the record would hide money already gone. The till reads the receipt again before it shows that step, and stops there if there is another refund (ran). The box always accepts the record.

**Must still work (ran):** a second refund from a fresh window; the second person's refund when the first was declined.
**A press with no list is refused as a bad request** (watcher, 24 December 08:32: nothing is in production, so no older page has to work). Every press the till sends carries the list, **Refund the rest** included.

## What the person sees

The window stays open, reads the receipt again, and shows:

- EN "What can be refunded on this receipt changed since it was checked. Nothing has been refunded." / "Refund up to €37.00."
- ES "Lo que se puede devolver de este ticket cambió desde que se comprobó. No se ha devuelto nada." / "Se pueden devolver hasta 37,00 €."

Both are true here and give no advice. Every sentence already exists in Spanish, English, Catalan (Valencian uses it) and Galician. **Lane P** reads one thing: the second red line, new in this place.
The button stays on, and the next press sends the new list. If the amount is now too high, the second line is "The amount must be over 0 and up to €37.00." and the button is off. A dish no longer offered is unticked; the "up to" line then shows only while another dish is ticked (the prototype showed it always).

## Tests, failing first

Each fails if the fix is removed.

- **Box, `give-back.test.ts`, `give-back-advances.test.ts`:** each table row except the whole dish: the second answers 409 `give_back.changed`; one refund row; one drawer job or card call. "After the plan" uses the existing `beforeReader` hook.
- **Box, must not refuse:** same press twice and after another's refund; fresh window; after a decline; tip and refund together; a hand-keyed record.
- **Box, bad request:** a press with no `refundsSeen`, or one that is not a list of ids.
- **Till, `give-back-dialog.test.ts`:** the press carries `refundsSeen`; on the refusal it reads again, shows the amount left, unticks a lost dish, and the next press carries the new list; the hand-keyed step does not open.
- **Wire, `scripts/give-back-wire.test.ts`:** the box parses the till's `refundsSeen`.
- **Existing checks:** no assertion changed in those I ran: box 307, till 764. Two fixtures gain `refundIds: []`. `give-back-restatement.e2e.test.ts` ("one after the other on two tills") stays as it is. Golden huella, `inmutabilidad.test.ts`, `write-path.e2e.test.ts` and `packages/fiscal*` stay unedited.

## Tasks

1. **Box:** `refundIdsOn`, `refundIds` in the read, `refundsSeen` in the press, both checks, tests. Take the sales from what `readGiveBack` has already read, not a second query.
2. **Till:** send the list, read again on the refusal, second line, hand-keyed check, wire test. The prototype takes `give-back-dialog.ts` to 1,024 lines and the limit is 1,000 (997 today), so first move its refusal wording into `give-back-steps.ts` (900). No raised cap.

## Open pull requests

- **#7048** (A2327): same server files; one spot in `give-back-reader.ts` needs a three-way merge, which was clean. It makes this fault possible on a printed bill's advance too. With the prototype on top: second press refused, bill asks 54.50 (ran; its 230 tests passed). **Built on top of it.** A2333 sits on #7048; I did not check it for overlap.
- **#7026, #7018** (lane F): the first prototype applied cleanly. #7018's own refund is only for overpaid money, which the box already limits (read). When A2313 lets the Dashboard use this refund, it **must send `refundsSeen`**, or it is unchecked. Tell lane F.
- **#6981, #7012:** neither changes the refund window's files. The prototype did not apply to them at the imports of `correction-payments.ts`; expect a small rebase.

## Limits

- Two people who are both already at the hand-keyed step can both refund on the terminal. Both are recorded.
- If the second read fails, the person sees only the first sentence, and the next press is refused until a read works. At the hand-keyed step a failed read lets the press go on, as today.

## Decided by the watcher, 24 December 08:32

1. **Leave the bill's own Refund out: yes.** 5.00 twice on an open bill makes the bill ask for 10.00 more (49.50 to 59.50, ran), so it shows. A correction paid in parts cannot pass its approved amount (read).
2. **Any new refund on the receipt stops the press, even for another dish or amount: yes.** It costs one more press.
3. **Accept a press with no list: no** (watcher). The list is required.

Land-check:
product: 110-180
tests: 200-340
files:
- apps/server/src/correction-payments.ts
- apps/server/src/give-back*.ts
- apps/till/src/api/give-back-types.ts
- apps/till/src/state/give-back*.ts
- apps/till/src/widgets/give-back-*.ts
- apps/till/src/till-app-adjustments.test.ts
- scripts/give-back-wire.test.ts
- docs/backlog.md
