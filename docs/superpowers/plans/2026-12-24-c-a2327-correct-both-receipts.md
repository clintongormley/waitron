# A2327 · Refund part of an advance after the final ticket has printed

Branch `fix/c-a2327-correct-both-receipts`, from main `3ca0ccbe79`. One pull request. FISCAL: lane L reads it, the owner lands it.
"Advance" = a payment with its own receipt. "Ran" = I ran it in a prototype, since removed. "Read" = code only.

## Outcome

Staff find the advance's receipt in **Find a bill** and press **Refund**, as today. When its bill's final ticket is printed but not fully paid, one press gives the money back and corrects both receipts. The bill then asks for the right amount: €54.50, not €49.50. It works the same for a Counter order and a table's bill.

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

**Order inside one database transaction:** file the advance's correction exactly as today → reopen the bill in place → close it, which files the ticket's correction. Correcting the advance first is the owner's choice (17 Dec 09:45).

| What can go wrong | What happens (all ran, Counter and table, unless marked) |
| --- | --- |
| Cash, a filing is refused | Everything is undone: no money recorded, nothing filed, bill not reopened, drawer not opened (drawer: read) |
| Reader or keyed card, a filing is refused after the money moved | Nothing filed, bill not reopened, alert `invoice_correction.filing_refused`. The bill refuses full payment (`advance.correction_open`). The background check retried, filed both and cleared the alert; one refund only |
| Reader declines | Correction dropped, nothing filed, still asks 49.50 |
| Reader does not answer | Payment refused (`bill.refund_in_progress`). When the answer comes, both are filed. If it was declined, nothing is filed |
| Same press repeated, or twice at once | Same answer, one refund, two corrections |
| Refund given in two parts | Files when the last part is back |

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
| `packages/core/src/partial-correction-breakdown.ts:135` | `!dishes` → `(!dishes && !closesReopening)`. Needed only when the whole advance goes back: without it, that case is refused `sale.correction_breakdown_invalid` (ran) |
| `apps/server/src/advance-reopening.ts` (new) | Which unpaid printed bill took this advance off; may it be reopened; reopen and close it |
| `apps/server/src/bill-reopen.ts` | Same checks as `reopenBill`, without a screen's revision; stores the refund's approver |
| `apps/server/src/advance-taken-off.ts` | `refusePlainRefundOfAdvance` refuses whenever a ticket took the advance off; the `settled` flag goes. New check for corrections: allowed while the bill can be reopened. A payment or refund under way shows as a wait, not as "taken off" |
| `apps/server/src/invoice-corrections.ts` (997 of 1,000 lines) | The two correction checks (`:175`, `:277`) call the new one; `fileCorrectionIn` ends by correcting the bill. Move `billOfAdvance` to `bill-advances.ts` to make room. Its deps type widens to `InvoiceCorrectionEndDeps` |
| `apps/server/src/tender-refund-reservation.ts:430` | Calls the new check |

**Task 2 · Who may do it, and the dead end** (about 60 calls)

| File | Change |
| --- | --- |
| `apps/server/src/give-back.ts`, `give-back-plan.ts` (`:278-290`) | A refund that also corrects the unpaid ticket asks the refund's own right, not `sale.rectify`, unless the ticket is from an earlier trading day |
| `apps/server/src/invoice-corrections.ts`, `invoice-correction-alerts.ts:191` | That filing, at once or late, stands on the completed refunds' approval (`advanceCorrectionId`); the caller has checked the bill |
| `packages/core/src/correction-reopen.ts`, comment at `record-correction.ts:152` | The sum rule above |
| `apps/server/src/close-without-paying.ts`, `unpaid-departure.ts` | Refuse `advance.correction_open`, naming the receipt, while the correction is open |

**Task 3 · Words and records** (about 40 calls): `apps/till/src/i18n/codes.ts:1500,2549`; comments at `closed-bill-money.ts:137` (delete its untrue first sentence, keep the one on refund order) and `errors.ts:895-907,1050-1056`; the guide's `table-service.md` in five languages (English `:722-726` says a Counter order is the exception); a dated pointer at DA2 in `docs/superpowers/plans/2026-12-07-a1914-reopen-left-unpaid.md`.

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

The named money cases run at the Counter and at a table. One goodwill case, and each fault the reader found, are committed once, not for both.

Main today: Counter files nothing and asks 49.50; table refuses (ran, both red).

| Test | Assertion that fails if the behaviour goes |
| --- | --- |
| 71.50/22/5, Counter and table × cash, keyed, reader | asks "54.50"; versions 17.00 then 54.50; paid 54.50 files nothing more; kept = declared = 71.50 |
| Whole advance back, then Cancel | asks "71.50"; then every total 0 |
| Food taken, Close without paying | unpaid "54.50" |
| All money back after a reader payment | 54.50 then 17.00 accepted; kept 0, declared 0 (two.md finding 1) |
| Goodwill of 52, 54.50, 55, 60 after payment | the press accepts what the preview showed (one.md 1) |
| €72 dish: cut 52; and goodwill 48 then cut 4 | the bill closes (one.md 2) |
| A waiter who takes payments and cannot correct receipts; the same on a ticket from an earlier day | no PIN, both filed; on the earlier day `authorization.not_permitted`, and a holder's PIN files both |
| Filing refused after the card refund, then Close without paying, and Left unpaid | both refused `advance.correction_open`; the retry then files both and the bill can be paid or closed (**these two come first**) |
| Core: two completed refunds adding up; one pending; one alone; more than asked; another payment | accepted; the other four refused `no_advance_refund` |
| Reader declined, unanswered, late; same press twice | versions filed 0 or 2; one refund |
| Filing refused after the money moved, then retried | payment refused meanwhile; then two corrections, one refund, no alert |
| Two advances on a part-paid ticket | ticket corrected 39.50 → 44.50 → 54.50 |
| Run once and reported in the pull request, not committed: seeds 757455 and 337748; lane L's 110 from 990017 and 110 with tables from 5150; goodwill of 52, 54.50, 55 and 60; the €72 dish | declared less kept = what the bill asks, at every step |
| Core: a deduction reversal alone | accepted when closing a reopening, still refused otherwise |
| **Still allowed:** advance refunded before the ticket prints | one correction only, no reopening |
| **Still refused:** ticket fully paid; bill left unpaid | `advance.taken_off_final_invoice`, nothing filed |

**Ran on the prototype:** the 110 from 990017: 109 pass; 1409724 fails, a known separate fault. 110 more from 5150 with tables added: 109 pass, 72 refunds on this route; 527804 fails the same way on untouched main and never uses the route. Core: 952 pass. 94 server files on advances and corrections: 3,545 pass, 4 fail, all below.

## Changed test checks

| Where | Before | After | Why |
| --- | --- | --- | --- |
| `give-back-advances.test.ts:746` | plain refund 200, then 49.50 settles | plain refund 409; same amounts through Refund, then 54.50 settles | the fault itself |
| `reopen-with-advance.test.ts:1120` | printed bill with no table: plain refund 200 | 409 | same |
| `reopen-with-advance.test.ts:927` | table, printed: Refund refused | allowed; both corrected | same at a table. **Not named in the queue** |
| `reopen-with-advance.test.ts:993` | the same, view and preview | allowed; the plain refund stays 409 | as above, and it is the owner's RA-D4: see decision 2. **Not named in the queue** |
| `codes.test.ts:1611-1632`, `till-app-bill-payments.test.ts:11317` | "the table's bill" | "the bill" | words below |

`reopened-bill-money.test.ts:384`, the queue's third test, **passes unedited**. Golden huella and inmutabilidad stay unedited.

## Staff sentences

No new refusal. Two existing ones say "the table's bill", which is wrong for a Counter order.

| | Taken off a bill | Bill not fully paid yet |
| --- | --- | --- |
| Spanish | Este pago a cuenta se descontó en la cuenta{n}, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía. | Este pago a cuenta se descontó en la cuenta{n}, que aún no está pagada del todo, así que no se puede devolver desde este ticket o factura dinero de platos o por cortesía. |
| English | This advance payment was taken off the bill{n}, so dishes or goodwill cannot be refunded from this ticket or invoice. | This advance payment was taken off the bill{n}, which is not fully paid yet, so dishes or goodwill cannot be refunded from this ticket or invoice. |
| Catalan, and Valencian (same text) | El pagament a compte s’ha descomptat del compte{n}. Des del tiquet o la factura no es poden retornar diners pels plats o per cortesia. | El pagament a compte s’ha descomptat del compte{n}, que encara no s’ha pagat del tot. Des del tiquet o la factura no es poden retornar diners pels plats o per cortesia. |
| Galician | O pagamento á conta descontouse da conta{n}. Non se poden devolver cartos por pratos ou por cortesía desde este tícket ou factura. | O pagamento á conta descontouse da conta{n}, que aínda non está pagada de todo. Non se poden devolver cartos por pratos ou por cortesía desde este tícket ou factura. |

## Risks and limits

- The prototype and its tests are kept in `~/waitron-campaign-c/receipts/a2327/prototype/`, for comparison; the build starts test first.
- **The two reader faults do not occur here.** They came from splitting the payment. Full give-back after a reader payment returned everything, and seed 337748 passed.
- **two.md findings 2, 3 and 4 do not apply:** right figures in Close without paying, and the corrected receipt shows €17.00 off and 54.50 due and paid. The A4 page itself was not rendered; the builder does that.
- **two.md finding 5 half applies:** Orders shows Still owed 54.50 but Total 49.50, marked credited in part. Total reads the original receipt for any corrected bill (`orders-list.ts`). Left alone.
- **Seed 663288 is not made more reachable.** I reproduced it with no refund before payment: reopen a paid bill, cut it, return part of an advance, cut again, return more: `invoice_correction.already_open`. This route files at once and leaves no correction open. Named for lane L, not fixed.
- **A bill left unpaid** cannot have its advance refunded until it is paid. Tables refuse this today; Counter orders allowed it, with wrong figures.
- **If a filing keeps being refused** after a card refund, the bill cannot be fully paid until it files. That is safer than taking 49.50.
- Not run: a refund on a later day than the ticket, a real browser, a real card.

## Decisions (watcher, 24 December 02:10, after a fresh reader ran the prototype)

1. **Who may do it.** Anyone who takes payments, with no PIN; a PIN only where a manager must approve (O5, O7 of the 8 December refund spec). This is the approval #6918 built for reopened bills (`bill-refunds.ts:459`, core `authorizeAdvanceRefund`), used here too, late filing included (`invoice-correction-alerts.ts:191`). `sale.rectify`, or its holder's PIN, stays only when the ticket is from an earlier trading day (O9). Refunding the same advance before its ticket prints is not changed.
2. **Tables work the same as the Counter.** The 8 December spec, later than RA-D4 (25 November), says staff refund an advance "like any other" and "Waitron does the paperwork itself" (section 2.5). The pull request says in plain words that this replaces the owner's answer of 25 November.
3. **A dead end is closed.** The card refund goes through, its filing is refused, staff then use Close without paying: the filing could never succeed, with 0.00 kept and 71.50 declared for ever. While that correction is open, Close without paying (`close-without-paying.ts`) and Left unpaid (`unpaid-departure.ts`) refuse `advance.correction_open`.

**Core, needed by decision 1.** `authorizeAdvanceRefund` (`packages/core/src/correction-reopen.ts:83`) accepts only ONE refund equal to the whole correction. A refund here can come back in two parts, card and cash. New rule: at least one completed refund and none pending; every refund of the correction that has not failed is of the named payment; the corrective equals their sum to the cent, and is no more than the correction asked for. Any other amount, payment or receipt is still refused. The approver is the last refund's, by row order. A2333 uses the same rule and rebases on it.

```
Land-check:
product: 100-210
tests: 200-360
files:
- packages/core/src/partial-correction-breakdown.ts
- packages/core/src/*correction*.test.ts
- packages/core/src/correction-reopen.ts
- packages/core/src/record-correction.ts
- apps/server/src/give-back.ts
- apps/server/src/give-back-plan.ts
- apps/server/src/close-without-paying*.ts
- apps/server/src/unpaid-departure*.ts
- apps/server/src/advance-reopening*.ts
- apps/server/src/advance-taken-off*.ts
- apps/server/src/bill-reopen.ts
- apps/server/src/bill-advances.ts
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
- docs/superpowers/plans/2026-12-07-a1914-reopen-left-unpaid.md
- docs/superpowers/plans/2026-12-24-c-a2327-correct-both-receipts.md
```
