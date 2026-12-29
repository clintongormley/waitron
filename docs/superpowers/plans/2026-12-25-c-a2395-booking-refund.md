# A2395 plan: part of a booking's payment can be given back

**Status:** PR 1 cleared by the watcher, 25 December 2026, 13:57 and 14:18 (`questions.md`). PR 2's section below was rewritten on 26 December 2026 against PR 1 as built (`a51d58db6d`) and is cleared. Read against main `a023ceebc3`; corrected with the fresh fiscal read, `receipts/a2395/plan-read.md` ("the reader"). The owner lands every pull request; lane P reads what is seen.
**PR 3 and PR 4 cleared by the watcher, 26 December, 16:38** (`questions.md`): order PR 3, lane L's A2397 PR 2, PR 4, A2456. W7 yes for Refund (PR 3) and Keep (PR 4), said in each pull request's first lines as reversing 19 December; W8 left out, one line for the owner with PR 4; PR 3 also changes PR 2's window to open where the payment came in, with new pictures of both. PR 4 does not start before lane L's answer.
**Changed 25 December 2026, 14:26 and 14:30 (owner):** O1 is settled: no tick. PR 2's second choice is **Outside Waitron**, not "Bank transfer": the stored method, the reports, the workbook and the booking's row say so too. Sections 4, 5 and PR 2 below now say so. O2 became an item of its own, A2402. PR 1 is unchanged.
**As built, PR 1's first two tasks (25 December 2026, 18:11, watcher).** Corrected below where the code differs from the plan the watcher cleared: where the lookup lives, core not using it, dishes moved off a bill that got goodwill, and two more checks that change.
**Outcome.** A company paid 10.00 for its booking. Two dishes never came, so the bill is now 2.00. One Refund press gives 8.00 back, the advance's document goes from 10.00 to 2.00, and the bill takes off 2.00.
**"Ran"** means I did it in a throwaway copy with a prototype; the patch, test and output are in `receipts/a2395/`. The reader then ran 137 server suites over that prototype: 3,736 passed, 9 failed (PR 1, checks). **PR 2's own prototype** (26 December, over `a51d58db6d`) is `pr2-prototype.patch`, its output `pr2-run.txt`: box only, no words, no printed bill, no till. Its reader added the printed bill (about 20 lines, not type-checked) and ran 18 checks of their own. **For PR 1's prototype nobody ran** a type check, any till or Dashboard screen, or "Refund the difference" as one press.
## The trial, in short
The idea works, but **removing the visible refusals is not enough**. With only those gone, the box gave the 8.00 back and then refused to file the correction (`sale.correction_approval_invalid`): 2.00 kept, 10.00 still declared. The reason is one missing link, found in five places. With the link made:
- **Full invoice to Acme SL, cash or transfer:** F/1 goes from 10.00 to 2.00 (R1, new figures). The bill's own ticket, A/1, stays 0.00 with a correction of 0.00 (R5).
- **Ticket, transfer:** the same, as R5s. Every time 2.00 was kept and 2.00 declared; cash made one drawer entry, transfer none. (That prototype called the second way `transfer`. It is now `outside_waitron`.)
## 1. Reuse search
The existing refund path is used throughout; no second one is built. Searches: `booking_advance`, `movesMoney`, `exceeds_bill`, `refund_of_advance`, `billPaymentId`, `method === "cash"`, joins on `tenders`.

**The missing link.** A guest's payment on account has a stored payment line (a "tender") that names its bill payment. A booking's is made before any bill exists, so its line names none; only `bill_advances` joins the two. The direct join goes in five places (`apps/server/src` unless said). Three use one shared lookup through `bill_advances`, in `apps/server/src/bill-payment-tenders.ts` (as built: `refund-parent.ts`, `closed-bill-money.ts` and `settled-bill-payable.ts`). `bill-advances.ts` matches a refund by the advance's own sale, and core needs no lookup, because its check already joins `bill_advances` on both the advance's sale and the bill payment. The five: `refund-parent.ts` (the refund cannot find the payment), `closed-bill-money.ts:253` (the bill still counts the money), `bill-advances.ts:326-357` (money given back is not seen), `packages/core/src/correction-reopen.ts:120` (**money goes back, nothing is filed**: ran) and `settled-bill-payable.ts:49` (the same press sent twice answers 409: ran). Writing the link onto the stored line instead is **not used**: the day's takings count lines with no link (`packages/reporting/src/cash-up.ts:111`) and skip booking payments on bills (`:121`), so a past day's 10.00 would vanish from its report.

| Where | Protects | Decision |
| --- | --- | --- |
| `bill-refunds.ts:383` `bill.refund_of_advance`, `:222` no way to pay | A row that moves no money | Goes for a booking's payment |
| `bill-advances.ts:418-451` `advance.exceeds_bill` on a reopened bill | A bill below money that could not go back | Goes; for a payment with a kept part it stays until PR 4, which removes it too (section 6). `bill.below_advances` stays, as for guests: on a bill never printed, and when dishes are moved or split off and those left cost less than the payments with their own receipt. Goodwill does not lower what the dishes left cost here, so moving dishes off a bill that got goodwill goes through while they cover those payments, and the refund then gives the difference back |
| `tender-refund-balance.ts:213` skips `other` | Payments with no refund way | Admits it only when `bill_advances` shows it taken off a bill that is not closed, with no kept part. Never one still waiting, nor an `other` payment with no booking |
| `bill-balance.ts:253` ways to refund | Same | Extended: booking payments come last for Cash; from PR 2 Outside Waitron is always offered beside it |
| `bill-advances.ts:409` the amount taken off after **Keep the difference**; `packages/core/src/record-correction.ts:492-498`, the bill takes off exactly what the advance stands at | The kept part stays declared | Both stay untouched in PR 1, 2 and 3. PR 4 changes both, from its own prototype (`pr3-prototype.patch`), never from PR 1's |
| `advance-deduction.ts:90`, `bill-reopen-change.ts:164` (an invoice below zero); `payment-slip-print.ts:60` (no card slip) | As named | Stay |
| Till `finish-table-pricing.ts:69`, `finish-table.ts:802`, `finish-table-dialog.ts:301-307`, `state/bill-payment.ts:441`, `codes.ts:2549` | The red line and the forced "Cancel, still charge" | No longer met by a booking's payment, except one with a kept part. The words and the card stay for that until PR 4 removes them |
| `give-back-read.ts:258-385` ways on a receipt | Cash and card only | Extended for an unpaid bill's advance only (section 7). Correct invoice gets nothing new |
| `booking-advance-take-off.ts:131-134` | Take-off above the meal | Stays as the question; gains a third answer (PR 3) |

**Used as is:** opening, filing and closing (`openReopenedAdvanceCorrection`, `closeReopenedBill`, `correctBillOfAdvance`), the retry of a refused filing, the PIN, the refund window.
## 2. Current design and Pieces used
- **Current design** (DESIGN.md): Current drawings, **Refunds**, frame `4-refund`, with **Refund method, everywhere a refund asks how** (one Cash choice, first and already chosen). Finish: `1-finish`. Its text on the booking red line (about lines 2369-2384 and 2404-2410) narrows to a payment with a kept part: the pull request carries a `Design rule change:` line. Take off: piece 4's frames `T1` to `T6-unsent`. Dashboard: **Bookings payments** row; **Tender by device**.
- **Pieces used:** `bill-refund-dialog.ts` and its choices, `refund-payout.ts`, `finish-overpaid-sheet.ts`, `give-back-result.ts`, `wt-form-actions`, `wt-menu-row` through `paymentHistory`, `wt-data-table`. No new shared piece.
## 3. What happens to each document
**The example.** 1. Staff take the dishes off; the bill is 2.00, 8.00 over; nothing filed. 2. Refund 8.00: the refund is stored and a correction of the advance opened. 3. In the same step the advance's correction is filed first, then the bill's (owner, 17 December). 4. The bill closes.

| Case | What is filed | |
| --- | --- | --- |
| Full invoice with a tax number | R1, reason `article_80`, full-corrective series, new figures 1.82 + 0.18. Given back whole: R1 of −10.00. This is how a guest's is filed today | ran |
| Advance from an earlier month or quarter | Paid 15 September, refunded 22 December: R1 dated 22 December, operation date 15 September | ran, reader |
| Advance at 10%, meal at 10% and 21%: 14.00 paid, wine 10.00 at 21% stays, snack 4.00 goes | Advance 14.00 to 10.00 at 10% (9.09 + 0.91). Bill: 8.26 + 1.74 at 21% and −9.09 − 0.91 at 10%, total 0.00 | ran |
| Two booking payments, 6.00 and 4.00, bill 2.00 | One press, spread over both, in cash (PR 1) and outside Waitron (PR 2). For 8.00: 6.00 becomes 0.00 and 4.00 becomes 2.00 | ran |
| Paid by card or payment link; no-show or deposit kept | Always stored as `other`, so cash or outside Waitron (to card is A2178). Only a waiting payment can be kept or taken off (`advance.not_waiting`) | read |
| 35.00 of dishes, 10.00 booking + 5.00 own receipt + 20.00 cash; 18.00 goodwill; bill comes to 2.00 | 15.00 back: 2.00, then 5.00, then 8.00 of the booking. Kept and declared 2.00 | ran |
| Refunded twice, 4.00 then 3.00; same press sent again; a second till after it | 10.00 to 6.00 to 3.00, with a bill correction of 0.00 each time (A2399 follows). Same press: first answer again, one refund. Second till: `bill.overpaid_changed`, nothing moves | ran; at exactly the same moment, one 200 and one 409: ran, reader |
| Business dinner: booking 10.00, guests pay 16.50 for their own dishes, 8.00 never came | **PR 1: the guests' 8.00 goes back in cash and the company gets nothing.** PR 2 offers Outside Waitron beside it: company 10.00 to 2.00, bill 16.50, 18.50 kept and declared | ran, reader, on a reopened bill; PR 2's prototype: ran, through Finish too, with 10.00 to 2.00 and 10.00 to 2.20 (the guests' part was 18.90, not 16.50) |
| Filing refused after the money went | Alert, bill stays open; next pass files it: 2.00 / 2.00 | ran |
| Power cut half way; AEAT rejecting the correction later | Stored whole or not at all, in one database step; the same queue and alert as any record | read |

**After Keep the difference** (owner, 26 December, 09:58: "We should be able to change any of these things at any time"; the watcher's 14:18 ruling is withdrawn). Built in PR 4. Paid 10.00, meal 6.00, 4.00 kept: both the 6.00 the bill used and the 4.00 kept can go back.

**The rule.** *What the payment's own receipt or invoice stands at, less what the bill takes off, is always what is still kept.* One cent more or less is refused and nothing is filed. With nothing kept it is today's rule: the two are equal. "Still kept" is what Keep left off the bill, less what of it has gone back, stored on each refund. **One exception, lane L's (A2397 PR 1):** the day close may take off less when that brings the bill to exactly 0.00; the rest is listed under Overpaid bills. Ran in the core, without that exception, at 10% and 21%, 10.00 paid, 6.00 used, 4.00 kept: 2.00 of the meal back files; the whole meal back files with the document at 4.00; everything back files at 0.00. Refused: the document at 6.00 while the bill still takes off 6.00 and nothing kept went back, and one cent off in the total or the VAT base.

**A trap to keep out.** A part given back *before* the payment is taken off would be counted twice: the bill asked for 8.00 it was not owed (ran). So a waiting payment gets no part refund on any screen, Correct invoice included, as today. "Refund the difference" takes the whole payment off first, then refunds (ran).
## 4. Outside Waitron
- **What it is:** the booking's money goes back by some means Waitron has no part in, such as the venue's bank. Waitron only records it. No tick (owner, 25 December, 14:26) and **no small grey sentence under any way**: not this one and not "From the drawer", also with one way only and from a payment's receipt, in every language (owner, 26 December, 12:54).
- **Stored** as a new value, `outside_waitron`, in `refunds.method`, only on a booking's payment, and complete at once. The code already uses the bare word "outside" for a card taken on another machine ("Paid outside Waitron", `tender.outside_other`), and the personal data export prints the stored value as it is, so the value says the whole name. Two checks on the table change (`refunds_method_ck`, `refunds_provider_ck`), so **the starting database changes**: `migration-baseline rebuild --set core`, and test venues are reset.
- **Lane F's A2402 uses the same value and the same words for its refunds.** One clash for the watcher (W5): the Dashboard's "Not from a drawer" is stored today as `cash`, and counts as Cash in the takings. If A2402 only renames it "Outside Waitron", one name would mean two stored things. A2402 adds the value to its own code.
- **Who:** the same right as cash, **Give cash refunds** (`sale.refund`), with a PIN when the person lacks it. It needs no drawer, and works on a device whose profile takes no cash. **Paper:** the corrected documents print or are emailed as for cash. No drawer opens, and the cash count has no entry.
- **Always offered** for a booking's payment on a bill that is over, beside Cash, up to the smaller of the excess and what the booking's payments have left. A payment with a kept part is never counted. It is one choice, spread over the payments in one database step. **Changed from the cleared text:** not "in the order they were taken off" but by the rule Cash already uses (`excessShares`): one payment that covers it all, else the largest first. Fewer documents are corrected, and there is one rule instead of two.
- **Refund beside one payment** (View payments) offers both ways, for that payment only (watcher, 26 December, 01:20).
- **Finish:** when a bill is over and Outside Waitron can be offered, it stays reopened and the table open, even if the guests' money covers it. Giving back the whole amount, either way or part each way, closes the bill; Finish then closes the table, as today when a bill waits (ran). After 3.00 of 8.00 the bill stays open and the company's invoice is not corrected yet; it is corrected when the bill closes, as with cash (ran). **Keep as tip** also closes the bill (ran), but is refused when only booking money covers the excess (`bill.below_advances`). Closed at once, as in PR 1, the box refuses the company its money (`advance.taken_off_final_invoice`; ran, reader).

| Report | Shows |
| --- | --- |
| Takings, Tender by device, the daily report email | Its own line, "Outside Waitron −8.00", on the day recorded. The booking's 10.00 stays on the day it came, under `other`, a raw code word on Tender by device today: there it gets the name "Other", as in the daily email |
| Department takings; cash count; VAT | No new column (cash, card and deferred only); nothing; from the corrections, as today. "Cash refunds for card payments" leaves it out |
| Accountant's workbook; personal data export | "Outside Waitron" as the refund's method, and 8.00 under **Refunded to the customer**; the export keeps the stored value. No bank details are stored |
| Payment differences after an emergency switch, on the Dashboard and in its workbook | "Outside Waitron" as the method |
| The bill's payments; Find a bill; the refund slip; the booking's row | "Refunded outside Waitron", time and person; "Outside Waitron" as the method; the same on the slip, which would say **Card** if nothing changed; "Used on Terrace 3's bill · €8.00 refunded outside Waitron". When part went back in cash, the row says both, one after the other |
## 5. Screens, words and drawings
Finish, cancel and discount lose the red line and the forced card for a booking's payment with no kept part. **Moving or splitting dishes off, so that those left cost less than it, still refuses**, as for a guest's own payment and with that sentence. On a bill that got goodwill the move goes through while the dishes left cover it, and the money and the documents agree on both bills. The sentence: "Part of this bill was paid with its own receipt or invoice (€10.00), so it cannot come to less than that." The Refund window lists Cash first (PR 1), then one Outside Waitron (PR 2). Where PR 3's step opens: section 6. Words say how the money went back: today's code would call a booking's cash refund a card refund (`refund-outcome.ts:81`).

| Where | English | Spanish | Catalan | Valencian | Galician | Basque |
| --- | --- | --- | --- | --- | --- | --- |
| The choice, and the method everywhere | Outside Waitron | Fuera de Waitron | Fora de Waitron | the same | Fóra de Waitron | Waitronetik kanpo |
| Button | Record {amount} refunded | Registrar {amount} devueltos | Registra {amount} retornats | the same | Rexistra {amount} devoltos | Erregistratu itzulitako {amount} |
| Result, Refund window | Refunded {amount} outside Waitron. | Devueltos {amount} fuera de Waitron. | Retornats {amount} fora de Waitron. | the same | Devoltos {amount} fóra de Waitron. | Waitronetik kanpo {amount} itzuli da. |
| Result, from a receipt | {amount} refunded outside Waitron | {amount} devueltos fuera de Waitron | Retornat fora de Waitron: {amount} | the same | {amount} devoltos fóra de Waitron | {amount} Waitronetik kanpo itzulita |
| History line (View payments) | Refunded outside Waitron | Devuelto fuera de Waitron | Retornat fora de Waitron | the same | Devolto fóra de Waitron | Waitronetik kanpo itzulita |
| Booking's row | {used} · {amount} refunded outside Waitron | {used} · {amount} devueltos fuera de Waitron | {used} · {amount} retornats fora de Waitron | the same | {used} · {amount} devoltos fóra de Waitron | {used} · {amount} Waitronetik kanpo itzulita |
| Booking's row, the cash part, also alone (replaces PR 1's words) | {used} · {amount} refunded in cash | {used} · {amount} devueltos en efectivo | {used} · {amount} retornats en efectiu | the same | {used} · {amount} devoltos en efectivo | {used} · {amount} eskudirutan itzulita |
| Tender by device, the booking's 10.00 | Other | Otro | Altres | the same | Outro | no Basque on the Dashboard |
| PR 3 | Refund the difference | Devolver la diferencia | Retorna la diferència | the same | Devolve a diferenza | in PR 3 |
| PR 3 | {difference} is refunded and {number} is corrected to {left}. This bill will come to {zero} and close now. | Se devuelven {difference} y {number} se corrige a {left}. Esta cuenta quedará en {zero} y se cerrará ahora. | Es retornen {difference} i {number} es corregeix a {left}. El compte quedarà a {zero} i es tancarà ara. | the same, with corregix | Devólvense {difference} e {number} corríxese a {left}. Esta conta quedará en {zero} e pecharase agora. | in PR 3 |

**Lane P read the drawings and the words on 26 December (`receipts/a2395/impeccable-drawing-pr2-1.md`): its button, history line and booking row are in the table; its rule texts A to F go into the pull request. The owner said yes to the drawings on 26 December, 12:54, with the small grey sentences taken out; tasks 5 and 6 are free to build.**

**Who had passed them before that:** the English name and line of fact, the owner and the watcher (14:30). The name, button and history line in the other languages are lane P's for A2402, now on the owner's desk with its drawings: if the owner changes them, change them here. The rest are my drafts for lane P. Spanish and Catalan use the till's own word for a till (*caja*, *caixa*); Galician its word list's (*punto de venda*). The Basque name and lines are unread by anyone; the till and `packages/ui` hold Basque, the Dashboard and the workbook do not.

**Pictures for lane P** (PR 2; phone and wide unless said). The Refund window: 1. Cash chosen, Outside Waitron beside it; 2. Outside Waitron chosen, with its button; 3. its result; 4. two different limits, 35.00 in Cash and 20.00 outside; 5. a device that takes no cash, where Outside Waitron is the only way. From a printed bill's payment receipt: 6. the same choice; 7. its result. Afterwards: 8. View payments; 9. the booking's row on the Dashboard; 10. Tender by device. Phone only: 11. picture 2 in Valencian. PR 3: Take off's question with **Keep the difference**, **Refund the difference** and **Stop**, then its confirmation. The guides change in every language in the PR that changes the screen.
## 6. Pull requests
Order: 1, 2, 3, lane L's A2397 PR 2, 4. Each works alone. #7179 (A2387) also changes Finish's amounts: rebase on whichever lands first.
### PR 1: A booking's payment goes back in cash
No database change. **It has only cash, so the guests' own money goes back first; where that covers the excess, the company gets nothing until PR 2.** Tasks:
1. **The link:** one lookup, `tendersOfPayments` in `apps/server/src/bill-payment-tenders.ts`, used in `refund-parent.ts` and `closed-bill-money.ts`; `settled-bill-payable.ts` uses its join. Core's `correction-reopen.ts` does not use it: it loses its condition on the payment line, and still refuses another payment's refund. The reader found the other direct joins need nothing.
2. **Ways and limits:** `tender-refund-balance.ts` (the narrow rule in section 1), `tender-refund-reservation.ts`, `bill-balance.ts`, `bill-refunds.ts`; `refuseBelowAdvances` in `bill-advances.ts` counts only payments with a kept part. The box answers 0.00 refundable for those.
3. **Telling it right:** `toRefundView` (`bill-balance.ts:332`) sends the refund's method whenever it differs from the payment's; `refund-outcome.ts`, dashboard `order-money.ts:357`. The `given_back` row, from `booking-advance-outcome.ts`; the booking row's words in `packages/bookings/src/dashboard`.
4. **A printed, unpaid bill:** Refund from the payment's own receipt: `give-back-read.ts`, `give-back-plan.ts`, `give-back.ts`, `invoice-correction-cash.ts`.
5. **Till:** `finish-table-pricing.ts:69` and `state/bill-payment.ts:441` read the box's refundable amount; guides.

| Test (new unless said) | Fails when |
| --- | --- |
| `finish-party-advances`: the example, ticket and full invoice; refund sent twice; second till | 8.00 goes back and the advance still says 10.00; a second refund or correction appears, or the repeat is refused |
| same: two booking payments in one press; two VAT rates; own receipt plus goodwill | Kept and declared differ by a cent, or the booking is used before the guests' money |
| `booking-advance-keep`: after Keep, one dish off, then the whole meal back | Either is accepted, or any refund, correction, drawer entry or filing is written |
| Core `record-correction.approval`: a refund of another booking's payment | Core accepts it |
| `give-back-advances`: printed bill; closed bill. `booking-advance-waiting`: Refund and **Correct invoice** | Printed files nothing, or any of the others offers a refund or opens a correction |
| `settled-bill-refunds`, till `bill-refund-receipt`, dashboard `order-money`: cash back from a booking's payment | The answer or the words say card, or do not say cash |
| `corrective-delivery-choice`: a full invoice that was emailed | Its corrected invoice does not go by email |
| `bill-reopen-close`: advance issued in an earlier quarter | The correction carries the old issue date, or loses its operation date |
| Till `finish-table-dialog`: a dish worth more than what is left | The red line or forced card still shows |

**Checks that change:** `finish-party-advances.test.ts:452-499` (three refusals become refunds; its move, planned to answer `bill.below_advances`, goes through because the bill got goodwill; a move with no goodwill has a test of its own that refuses), `finish-party-discounts.test.ts:935, 956`. **Two more, found while building** (watcher, 25 December, 18:11; line numbers on `07e0ae2efa`): `booking-advance-take-off.test.ts:289`, one 35.00 dish cancelled on a reopened 1,015.00 meal, refused before, now goes through and one Cash choice gives back the guests' 15.00 and then 20.00 of the booking's 1,000.00; `finish-party-discounts.test.ts:1067`, a Water never served beside a discounted Soup, refused before, now leaves the bill open 2.00 over, and the refund gives back 1.67 of cash and then 0.33 of the booking (filed 4.67, then 2.67). The reader saw six failures among my first list, not named one by one, so run these first.
**Must pass unedited:** `booking-advance-waiting.test.ts:273`, `booking-advance-take-off.test.ts:485`, `tender-refund-balance.test.ts:220` (all three fail on the prototype); `finish-party-advances.test.ts:437`, which proves the order. By reading, also `booking-advance-take-off.test.ts:425` and `advance-money.test.ts:503` (a bill not reopened still refuses), and till `till-app-adjustments.test.ts:1192` and `till-app-move-dishes.test.ts:829` (words kept for a kept part; add the move's `bill.below_advances` case).
## Landing: A2395 PR 1 cash
Land-check:
product: 250-480
tests: 480-950
files:
- apps/server/src/*bill-*
- apps/server/src/*refund-*
- apps/server/src/booking-advance*
- apps/server/src/finish-party-*
- apps/server/src/give-back*
- apps/server/src/*correcti*
- apps/server/src/accountant-export.booking-payments.test.ts
- apps/server/src/testing/*
- apps/server/src/guide/*
- packages/core/src/*correction*
- packages/bookings/src/dashboard/*
- apps/till/src/*finish-*
- apps/till/src/*refund*
- apps/till/src/state/bill-payment*
- apps/till/src/till-app-*
- apps/dashboard/src/widgets/order-money*
- docs/*
### PR 2: Outside Waitron
Read by a fresh reviewer, 26 December 2026: `receipts/a2395/pr2-plan-read.md`; findings in.

**Its first line says the starting database changes.** It stacks on PR 1 (#7242), waits its turn on the starting database after A2400, A2360 PR 1, A2397 PR 2 and A2409 PR 1, and lands apart from lane O's A2398.

**The request** (till to box): today's refund request, sent once, with `outside: true`; when the offer names several payments, also `split: true`, sent to the first of them. The existing split step then does it all in one transaction: the first payment keeps the request's id and the whole amount, the others get ids of their own. `outside` joins both fingerprints only when it is there, so older refunds keep theirs. The same id sent as cash and then as outside, or the reverse, is refused `submission.id_reused`. Refused for any payment but a booking's, or with `cashInstead`.

**Every place that reads or writes the method** (line numbers on `a51d58db6d`; `apps/server/src` unless said). Found by search and by a type check of the box with the wider value (ran).

| Place | Today, and what the new value would meet | PR 2 |
| --- | --- | --- |
| `packages/db/src/schema/refunds.ts:25, 149` | The two checks refuse it | Both admit it; no card company may be named with it |
| `tender-refund-completion.ts:64`, drawer at `:74` | Completes only cash or a hand-keyed card: it would **wait for ever** | Completes anything but a connected card. The drawer line stays cash only |
| `tender-refund-reservation.ts:149-179, 472-474`; `bill-refunds.ts:153-176, 461, 716-775` | Method worked out as card or cash; fingerprints; the split looks for the cash offer | The field, its refusal, and the outside offer |
| `invoice-correction-legs.ts:197, 229` | Only cash must come with its correction's own cash request | The same for anything but card |
| `bill-balance.ts:185, 244-334` | The ways offered | The new offer, on a reopened bill only |
| `finish-party-service.ts:345` | Closes when the guests' money covers it | Waits while the new offer is there |
| `bill-payments-api.ts:302, 963` | Does not read `split`; a booking's refund needs a device that takes cash | Reads both fields; outside skips that check |
| `packages/fiscal-verifactu/src/handover-return.ts:253-261` | Matches a cash refund recorded on both boxes by its request id and its stored fingerprint. A booking's refund has its correction's id in the fingerprint, and each box makes its own, so it cannot match, in cash or outside | Nothing: reported as a payment difference |
| Dashboard `copied-bills-list.ts:242`; `copied-bills-workbook.ts:67` (reads the daily email's names) | The list of payment differences would show a missing word; the workbook an empty cell | A new word, `copied_bills.diff.outside_waitron`; the workbook is right once the email's list has the name |
| Printed bill: `give-back-read.ts:259-263, 366-440, 759`; `give-back-plan.ts:406, 410, 453, 473, 475, 606, 660`; `give-back.ts:291-296, 500, 541, 574, 595, 737`; `invoice-correction-cash.ts:66-110, 227, 321` | Any way that is not `cash` is taken for a card. At `give-back.ts:595` it would go **to the card reader's path**. At `give-back-plan.ts:410` a person without the right would **give the money back with no PIN** (ran). At `:475` a device that takes no cash is refused `device.cash_not_allowed` (ran) | A second way, `outside_waitron`, only on a booking payment's own receipt; it needs **Give cash refunds**, and skips the check that the device takes cash |
| Till, from a receipt: `give-back-steps.ts:506-520` (the result), `give-back-form.ts:358`, `give-back-lines.ts:266` | Said as card | The name and the result's words |
| `tender-refund-receipt.ts:69, 132, 171` and `packages/country-es/src/receipt-labels.ts`; till `till-refund-acknowledgment.ts:107` | The printed refund slip would say **Card**; its screen would show a missing word | The name |
| `find-bill-transactions.ts:195, 457`; till `find-bill-row.ts:77, 92` | Find a bill's refund row would show a missing word | The name, no icon |
| `i18n/daily-report-email.ts:26, 61, 94, 127` (read at `daily-report-text.ts:63`) | The emailed report would say "undefined" | The name |
| `i18n/accountant-export.ts:79, 202, 326, 450` (read at `accountant-export.ts:482`, `old-box-data-workbook.ts:153, 169`) | An empty cell | The name |
| `packages/ui/src/bill-money/history.ts:32, 139`, `way-lines.ts:21-60`; dashboard `order-money.ts:357`, `dashboard-sales-screen.ts:870` | Said as card; as a plain "Refund"; as a raw code | The name. No small line under any way |
| `booking-advance.ts:213, 286`, `packages/ui/src/booking-payment-line.ts:14, 65`, `packages/module/src/booking-seats.ts:75`, `packages/dashboard-kit/src/contract.ts:303` | One total, whichever way | Cash and outside apart |
| Till `refund-outcome.ts:83, 234`, `payment-taken.ts:225`, `till-bill-refund.ts:115, 230, 798` | The first offer is taken as cash; the answer names **only the first payment's share** (6.00 of 8.00: ran), so the till would think 2.00 was left | Follows the chosen way; a split press counts the whole amount asked |
| `packages/reporting/src/types.ts:13`, `orders-detail.ts:121`, `find-bill-types.ts:89`, `accountant-export.ts:112`, `sale-payments.ts:74`, `receipt-payments.ts`, `receipt-money.ts:3-9`, `packages/orders-sales/src/receipt-sale-types.ts:30` | Lists of allowed values | Widened. `cash-up.ts` already gives it a line of its own and keeps it out of cash |
| `personal-data-actions.ts:128`; restore, sync, the spare's copy | Copy the stored value | Nothing |
| The card-only reads (`correction-approval.ts:45`, `tender-refund-balance.ts:82, 293, 306`, `tender-refund-recovery.ts:20`, `invoice-corrections.ts:623`, `order-money-api.ts:190`, `tender-refund-sends.ts:422`); `receipt-print.ts:977` and the update trigger in `core.sql:499` (cash only) | Never meet it | Nothing |
| Dashboard's own refund, `order-money.ts:72, 143, 297` | Settled bills only, where the offer is never made | Nothing (A2402) |

**Tasks,** in order; each ends with its tests green.
1. **Stored value and request:** both checks, the rebuilt core starting database and `scripts/migration-baseline-epoch.json`; completion, reservation, both fingerprints, the correction's check. If `main` rebuilds core first, take main's copy and rebuild, never merge it by hand. Move `parseRefund` out of `bill-payments-api.ts` (991 lines) into a new `bill-refund-request.ts`, which the Dashboard's route also imports.
2. **The offer and Finish:** `bill-balance.ts`, the split in `bill-refunds.ts`, `finish-party-service.ts`.
3. **A printed bill's payment receipt, box only:** the four files above. One helper answers "no card reader is involved", in place of each `way !== "cash"`. At `give-back-plan.ts:410` Outside Waitron needs **Give cash refunds**: a person without it is asked for a PIN, and nothing moves without one. At `:475` it is let through on a device that takes no cash.
4. **Words and reports:** `packages/ui`, the Dashboard, the workbook, the daily email, the refund slip, Find a bill, the booking's row, the list of payment differences.
5. **Till, the Refund window:** first move the choice of ways (`#offers`, `#selected`, `#partAmount`, `#paymentMethods`) out of `bill-refund-dialog.ts` (991 lines) into a new `bill-refund-ways.ts`, with no change of behaviour. Then the third choice, one request, the button and result, and "From the drawer" goes too: no small grey sentence under any way (a card keeps what names it, such as its last digits); Refund offered on a device that takes no cash. `till-bill-refund.ts` has 15 lines free.
6. **Till, from a receipt, and the guides:** `give-back-draft.ts`, `give-back-result.ts`; move `wayName` and the result's words (`givenBack`) out of `give-back-steps.ts` (1,000 lines) into `give-back-lines.ts`; the ways in `give-back-form.ts:358` and `give-back-lines.ts:266`; `give-back-dialog.ts` (999) gains no line. The guides in five languages (`table-service.md`, Refund from a receipt and Take off a booking's payment; when the payments are in different companies' names the box picks, so the guide points to Refund beside one payment), the `Design rule change:` line (rule H, "only in cash"), and the backlog line at `docs/backlog/fiscal.md:257`.

Files with little room that must not grow: `dashboard-sales-screen.ts` 988, `finish-table.ts` 985 (not touched).

| Test | Fails when |
| --- | --- |
| **1. The business dinner, first:** 10.00, 16.50, 8.00 never came; one table of two cases, through Finish and on a reopened bill; given back in two parts, 3.00 outside and 5.00 in cash; or **Keep as tip**, then Finish | Outside is not beside Cash; Finish closes first; after the first part the bill closes; after the whole, the invoice is not 2.00 with 18.50 kept and declared; Finish does not close the table after Keep as tip; a drawer job or entry is written; the person without the right is let through; the press sent again pays twice, or its id sent as cash is answered as the first |
| 2. Two booking payments, 6.00 and 4.00, one press for 8.00; then the second part refused | Two presses are needed, or part of the money stays stored |
| 3. Refused: a guest's cash and card, a waiting payment | Any is accepted |
| 4. A device with no drawer, and one that takes no cash (the existing test, extended) | Outside is refused there, or Cash is not |
| 5. A printed bill's payment receipt: one more row in the existing table, ticket and full invoice; a device with no drawer, and one that takes no cash; a person without **Give cash refunds** | Nothing is filed, the drawer opens, or it is sent to the reader; either device is refused; the person is not asked for a PIN, or anything is stored or filed without one |
| 6. An outside refund among the payment differences after an emergency switch: the Dashboard's list and the workbook | The word is missing or the cell is empty |
| 7. Day close with one refund each way; the daily email, workbook and Tender by device, one table of languages | It lands in Cash, the total differs, or a code word or empty cell shows |
| 8. The refund slip, Find a bill, the history line, the Orders line, the booking's row with both ways | Any says card, cash or nothing |
| 9. Till: Cash first; choosing Outside sends one request; two payments | A small sentence shows under a way, cash is asked for, or the result says 6.00 instead of 8.00 |
| 10. Till: a device that takes no cash | Refund is not offered, or Outside Waitron does not show as the only way |
| 11. Till, from the payment's receipt | The choice is missing, the wrong way is sent, or the result does not say "refunded outside Waitron" |
| 12. The two stored checks (two rows in `refunds.test.ts`) | A card company's name is accepted with it |

**Checks that change.** Ran: the prototype against 80 box suites that touch bookings, refunds and corrections; 10 checks in 4 files failed, all for the two reasons below, and nothing else did. Both reasons are behaviour the watcher cleared on 25 December (always offered beside Cash, 14:18; Finish staying open, in the cleared section 4). This list of checks is new, and the watcher has not seen it.
- *The second choice is now listed:* `finish-party-advances.test.ts:689` (four cases), `:830`, `:896` (two cases, where the payment that kept the difference still stays out), `booking-advance-take-off.test.ts:320`, `booking-advance-waiting.test.ts:322`. Before: Cash alone. After: Cash, then Outside Waitron.
- *Finish waits:* `finish-party-discounts.test.ts:1184`. Before: the table closes with 26.00 to give back, although 18.00 came from a booking. After: it stays open until the refund. The amounts are the same.
- *By reading,* since the prototype left the printed bill out: `give-back-advances.test.ts:1298, 1300` (a second way listed), `:1382-1383` (with no drawer, a refund is still possible).

**Must pass unedited:** in `packages/fiscal-verifactu/src`, the three `*.huella.test.ts` files (record hashes), `inmutabilidad.test.ts` and `handover-return.test.ts` (none of these was run on the prototype); `finish-party-advances.test.ts:509` (Cash still takes the guests' money first); `give-back-advances.test.ts:1348` (a closed bill offers nothing); `booking-advance-keep.test.ts`; `accountant-export.booking-payments.test.ts`. The last three and `:509` passed on the prototype.

**The simplest version, and what is left out:** no tick and no bank details (owner); nothing on the Dashboard's own refund (A2402); a closed bill's receipt still offers no booking money (W2); a correction opened by hand on the payment's receipt and left half done is still finished in cash only; the same refund of a booking's payment, in cash or outside, recorded on both boxes around an emergency switch is reported as a payment difference for a person to look at; no new takings column; no refund to card (A2178); Cash still goes as one request per payment, the known limit of 26 December, 01:20.
## Landing: A2395 PR 2 outside Waitron
Land-check:
product: 340-640
tests: 460-820
files:
- packages/db/src/schema/refunds*
- packages/db/drizzle/*
- scripts/migration-baseline-epoch.json
- packages/reporting/src/types.ts
- packages/reporting/src/*cash-up*
- packages/orders-sales/src/*types*
- packages/country/src/country.ts
- packages/country-es/src/receipt-labels*
- packages/module/src/booking-seats.ts
- packages/dashboard-kit/src/contract.ts
- packages/bookings/src/*
- packages/ui/src/bill-money/*
- packages/ui/src/booking-payment-line*
- packages/ui/src/i18n/*
- apps/server/src/*bill-*
- apps/server/src/*refund-*
- apps/server/src/*refunds*
- apps/server/src/booking-advance*
- apps/server/src/finish-party-*
- apps/server/src/give-back*
- apps/server/src/invoice-correction*
- apps/server/src/order-money-api*
- apps/server/src/orders-detail*
- apps/server/src/sale-payments*
- apps/server/src/receipt-*
- apps/server/src/*accountant-export*
- apps/server/src/old-box-data*
- apps/server/src/copied-bills*
- apps/server/src/*daily-report*
- apps/server/src/report-api*
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/i18n/*
- apps/server/src/testing/*
- apps/server/src/guide/*
- apps/till/src/api/*types.ts
- apps/till/src/api/payments-api*
- apps/till/src/i18n/*
- apps/till/src/state/*
- apps/till/src/screens/*refund*
- apps/till/src/screens/find-bill-row*
- apps/till/src/widgets/*refund*
- apps/till/src/widgets/*give-back*
- apps/till/src/widgets/payment-taken*
- apps/till/src/widgets/bill-payments-list*
- apps/dashboard/src/widgets/order-money*
- apps/dashboard/src/widgets/copied-bills-list*
- apps/dashboard/src/screens/dashboard-sales-screen*
- apps/dashboard/src/api/*
- apps/dashboard/src/i18n/*
- docs/*
### PR 3 and PR 4: two pull requests, not one
Written 26 December 2026 against `505e750b71`. PR 3 changes neither the starting database nor the core's filing check. PR 4 changes both, so lane L reads it. **Order: PR 3, lane L's A2397 PR 2, PR 4, A2456.** The owner lands both.

**One prototype holds both:** `receipts/a2395/pr3-prototype.patch`, box and core only. Runs: `pr3-run.txt`, `pr3-random.test.ts.txt`. **A fresh reader** ran 17 more cases and found three gaps; with its fixes all 54 pass. The fixes are in the tasks below, not in the patch.
- **37 named cases** pass: money held plus what the guests still owe equals what is declared, to the cent, and one cent too much is refused.
- **450 random bills:** 261 kept a difference, 205 of them gave some of it back later, and 86 refunded it at Take off. Held and declared never differed.
- **138 box suites:** 4,543 tests pass and 6 fail, all listed under PR 4.
- **The random bills found two faults:** the bill's Refund offered less than was over once part of the kept money had gone back (fixed in the patch); and the closed *bill's own* receipt offered the company's money for a guest's goodwill (fixed only while something is still kept: reader). Each is a test in PR 4.
- **Faults put in on purpose** fail 10 cases (the kept part one cent short) and 12 (today's core check).

**Not run:** any screen; the prototype with lane L's day close; the later-day case on today's `main`, where #7235 adds the sale's day and the patch conflicts in `give-back*` and `invoice-correction-cash.ts` (reader): run it again after the rebase.

**Reuse search.** PR 3 calls what the bill's own Refund calls (`openReopenedAdvanceCorrection`, `giveCorrectionCash`). PR 4 uses Refund from a payment's receipt as it is. No new route or shared piece. **Current design:** Take off, frames `T1` to `T6-unsent` (owner, 7 December); **Refunds**, frame `4-refund`. **Pieces used:** `booking-payments-pay.ts`, PR 2's `bill-refund-ways.ts`, `quietPay`, `wt-foot-button-bar`, `till-supervisor-override-dialog`.

### PR 3: Refund the difference when the payment is taken off
**What staff see.** Take off, when the payment is more than the bill owes, offers three buttons: **Keep the difference**, **Refund the difference**, **Stop**. Refund the difference opens a step like Keep's: Cash and Outside Waitron, opening where the payment came in (watcher, 26 December, 13:55), so on Outside Waitron: no till took a booking's payment; one sentence; the bill's 0.00 and what stays on the payment's document; then PR 2's button, "Refund €4.00" or "Record €4.00 refunded". One press, one database step: take the payment off, refund, correct its document, issue the bill. **The guests' money is never touched.** It needs only **Give cash refunds**, as the bill's own Refund does, with a PIN where the person lacks it. **Another bill of the table may be open: this reverses the decision of 19 December** (watcher's read of piece 5's plan, 21:13), so W7 needs its answer before the till part.

| Case (all ran, on a ticket and on a full invoice) | Goes back | Filed |
| --- | --- | --- |
| Paid 10.00, meal 6.00, cash or outside | 4.00; one drawer job for cash, none outside | R5 (ticket) or R1 (full invoice) to 6.00, then the bill at 0.00. Held 6.00, declared 6.00 |
| Guests already paid 2.00 in cash | 6.00 of the 10.00 | Payment's document 4.00; the bill's 2.00 |
| Paid 10.20, meal 10.00, guests already paid 9.00 | 9.20 | Payment's document 1.00; the bill's 9.00 |
| Pressed by somebody with only **Give cash refunds** | 4.00 | The same. The patch answers 403 `sale.rectify`; with task 1's change it files (ran, reader) |
| A round not sent yet | 4.00 | Corrected at once to 6.00; the bill stays open at 0.00 owed |
| 3.99 or 4.01 sent, or the bill changed meanwhile | nothing | `advance.keep_changed`; the step shows the new amount |
| Same press sent again; two tills at once | once | The first answer again; the other till gets 409 |
| The bill's invoice cannot be filed | nothing | Nothing is left |

**Tasks.**
1. **Box:** `booking-advance-take-off.ts` (`refundDifference: "cash"` or `"outside_waitron"`, sent with today's `expectedKept`) and its reading in `bill-payments-api.ts`; both answers at once is a 400. The early PIN check there asks for `sale.refund`, not `sale.rectify`. The correction is filed on the refund's own approval (`{ advanceCorrectionId, billPaymentId }`), which the core already checks: two lines, and one wider type in `invoice-correction-cash.ts`. A device that takes no cash is refused Cash and not Outside Waitron.
2. **Till:** the third button and the step, in a new `booking-difference-refund.ts` beside `booking-payments-pay.ts`. The choice and where it opens come from PR 2's `bill-refund-ways.ts`; at `a70f6ec4c1` that piece still opens on Cash, so unless PR 2 changes it, change it there, not in the step. Then `payments-api.ts`; the words; the guides in five languages; the `Design rule change:` line.

| Test | Fails when |
| --- | --- |
| Box, one table: cash and outside, ticket and full invoice | The document is not 6.00 before the bill's 0.00; 3.99 or 4.01 is taken; a person without the right is let through; one with only Give cash refunds, or their PIN, is refused; the press sent again pays twice, or its id sent as Keep is answered as the first |
| Guests' 2.00 first, two tills at once; the bill's invoice is refused | Their cash goes back, or both tills pay; anything stays stored |
| A round not sent; a device that takes no cash | The document still says 10.00, or the bill closes; Cash is let through, or Outside Waitron is refused |
| Till: three choices, where it opens, each way sent, the PIN, a changed amount, an unsent round | It opens on Cash, sends the wrong way or amount, asks for no PIN, or says "close now" when it will not |

**Checks that change:** none on the box: the 58 tests of `booking-advance-keep`, `-take-off` and `-waiting` pass unedited (ran, before the change of rights). On the till, the refusal gains a button: `booking-payments-keep.test.ts:87`, "offers Keep the difference and Stop".

**Words.** The button and the sentence are in section 5, passed. With a round not sent, the same sentence ends at {zero}: without "and close now" / "y se cerrará ahora" / "i es tancarà ara" / "e pecharase agora". The rest are Keep's and PR 2's words, with no grey sentence. Basque, my draft for lane P: "Itzuli aldea"; "{difference} itzuliko da eta {number} {left}-ra zuzenduko da. Kontu hau {zero}-an geratuko da."

**Pictures for lane P,** phone and wide: 1. the refusal with three buttons; 2. the step as it opens, Outside Waitron chosen; 3. Cash chosen; 4. the sentence with a round not sent; 5. picture 2 in Valencian, phone only; 6. what shows after each way; after Cash it must say to hand over €4.00. _(27 December: on a table's order nothing is said; the refund is its row in View payments.)_

**Left out:** part of the difference (Keep, then PR 4); refund to card (A2178).
## Landing: A2395 PR 3 difference
**Done in PR 2 (watcher, 26 December, 18:46 and 20:32):** the refund acknowledgment, on the till and on paper, leaves out "Original payment" for a booking's payment, however it went back, because the box does not know how the guest paid. This replaces what the tables above say about the refund slip and that screen naming Outside Waitron.

Land-check:
product: 190-340
tests: 280-500
files:
- apps/server/src/booking-advance*
- apps/server/src/bill-payments-api*
- apps/server/src/invoice-correction-cash*
- apps/server/src/guide/*
- apps/till/src/*booking-*
- apps/till/src/widgets/booking-*
- apps/till/src/widgets/bill-refund-ways*
- apps/till/src/api/*
- apps/till/src/i18n/*
- DESIGN.md
- docs/*
### PR 4: a kept difference can go back later
**Added 26 December, 23:48, from PR 3:** after Keep the difference, Pay stays open at 0.00 and the bill's own invoice prints only when the box's check for unsent receipts finds it, over ten minutes later (seen on a real stack); a plain Take off looks the same (read). Make both end as Refund the difference does: Pay closes, and the bill's receipt is asked for at once.
**It waits for lane L's A2397 PR 2,** which changes the same filing check (`record-correction.ts` conflicts: ran, reader), then for its turn on the starting database. **Its first line says the starting database changes:** one new column on `refunds`, `kept_difference_amount`, how much of a refund came from the kept part. `migration-baseline rebuild --set core`, and test venues are reset. **Lane L reads it.**

**What staff see and press.** **Refund** on the payment's own receipt, from View payments or Find a bill on the till, now works after Keep. Each press corrects that receipt or invoice, in cash or outside Waitron. Rights, as for any refund from a receipt: **Give cash refunds**, and from the next day on also **Issue corrective receipts and invoices**. The bill's own Refund, on a reopened bill, gives back what the bill no longer needs. **No `apps/dashboard` file changes:** its Orders page refunds only an overpaid bill, through the same box code; the rest is A2456. Example throughout: Acme paid 10.00, the meal was 6.00, 4.00 was kept.

| When | Press | Goes back | Acme's document | Bill | |
| --- | --- | --- | --- | --- | --- |
| Closed, the same day, or 100 days later | Refund on the payment's receipt | 1.00, later 3.00; or 4.00 | 9.00, then 6.00, dated that day | unchanged, no new document | ran |
| Reopened, a 2.00 dish off (paid 10.20, meal 6.20) | the bill's Refund | 2.00; 2.01 refused | 8.20, the 4.00 still kept | closes with R5 0.00 | ran |
| Reopened, the whole meal off | the bill's Refund, then the payment's receipt; also in parts and in the other order | 6.00, then 4.00 | 4.00, then 0.00 | closes at 0.00 | ran |
| Reopened, a 4.00 dish added | Refund on the payment's receipt | 4.00 | 6.00 | still owes 4.00 | ran |
| Open with a round not sent, then printed and unpaid | the same | 0.50, 0.50, 5.00: the kept 4.00 goes first, then 2.00 of the 6.00 | 9.50, 9.00, 4.00 | the guests owe those 2.00 again | ran |
| The guests owe 4.00 more and left without paying | the same | only the kept 4.00; that bill cannot be reopened | 6.00 | unchanged, still unpaid | ran, reader; the patch refuses it |
| Closed again, with a second payment on the bill | the same | any part of what is kept | to match | unchanged | ran, random |

The others ran both ways, on a ticket and on a full invoice. **Documents filed:** an R5 or R1 by new figures, as in PR 1 (down to nothing, by the difference: −4.00), delivered the way the original was. When only kept money goes back the bill files nothing: it never used that money.

**With lane L's day close** (sums checked against its branch, not run):
- **A.** Paid 10.00, nothing kept, the meal cut to 7.00, nobody refunds. At night the bill takes off 7.00 and closes at 0.00; the document stays 10.00 and 3.00 is listed as overpaid. PR 4's rule alone would refuse (3.00 is not 0). With 4.00 kept and the meal cut to 4.00, 2.00 is overpaid and the kept 4.00 can still go back.
- **B.** 4.00 kept, a 2.00 dish off and refunded: document 8.00, the bill takes off 4.00. Lane L counts the smaller of the document and what the bill *first* used: 6.00. So staff could not close the bill (4.00 is not 6.00), and the day close would list 6.00 − 4.00 = 2.00 that nobody is owed. What the bill *still* uses is 8.00 − 4.00 kept = 4.00: it files, with nothing over.

**Files** (`apps/server/src` unless said). `packages/core/src/record-correction.ts` and a new `advance-kept.ts` (the rule); `packages/db`: `refunds.ts`, `core.sql`, the rebuilt baseline. New `kept-difference.ts` (used and kept). `bill-advances.ts` (the bill takes off only what it uses), `bill-refunds.ts` and `bill-balance.ts`, `tender-refund-balance.ts`, `tender-refund-reservation.ts`, `correction-payments.ts`, `advance-reopening.ts`, `invoice-corrections.ts`, `give-back.ts` (a kept-money refund leaves the bill alone), `reopened-bill-money.ts`, lane L's `closed-bill-money.ts`. `invoice-corrections.ts` goes to 1,005 lines, so move `refuseChangedSplit` out first. Till: `till-bill-refund.ts:204` (which receipt Refund opens), `state/bill-payment.ts:400`, and the wording no longer reachable.

**Every refusal left around Keep the difference**

| Refusal | Goes or stays, and why |
| --- | --- |
| `advance.exceeds_bill` when a dish, discount or Finish takes a reopened bill below what it used | **Goes.** Its words for Finish and for edits go too (`i18n/codes.ts:3012`, `finish-table.ts:802`, `finish-table-dialog.ts:318`, `refusal-errors.ts:26`, `adjustment-refusal-field.ts:24`, `finish-party-pricing.ts:95`). Take off keeps it, as its question |
| No Refund and no Correct invoice on the payment's receipt (`bill.refund_of_advance`, `invoice_correction.money_short`); the kept part refused while the bill is reopened (`bill.reopened`), closed, or left unpaid by the guests (`advance.taken_off_final_invoice`) | **Go** |
| More than is kept, from the payment's receipt, on a closed, reopened or left-unpaid bill | **Stays.** The 6.00 paid for food the bill still charges. Reopen and take it off first (not possible once the guests left without paying), until A2456 (owner, 12:57) |
| More than the payment holds; a refund under way on the same payment | **Stay.** After *part* of a reopened bill's Refund, the payment's own receipt waits until that bill closes (`invoice_correction.already_open`) |
| `advance.keep_changed`; `bill.nothing_outstanding` (guests already paid the whole meal) | **Stay.** The till shows the new amount; there is nothing to take off |
| `advance.party_bill_open`: another bill of the table is open | **Goes, for Keep too,** if W7 is answered as recommended |
| Moving or splitting dishes off below what was used, or removing one from a bill never printed (`bill.below_advances`) | **Stays,** as for every payment with its own receipt |
| No booking payment ever joins a closed bill's receipt | **Stays** (W2) |
| Refund to card; a part refund of a payment still waiting | **Stay:** until A2178; and it would be counted twice (section 3) |
| Changing records already filed | **Stays: the law.** Every change is a new correction |

**Tasks,** in order.
1. **The rule and the column,** on lane L's code: keep its day-close exception and use its `baseOf`, not a second copy; in `record-correction.ts` and `advanceExcessCentsSql` put what the bill *still* uses (the document less what is still kept) where it has what the bill *first* used (`applied`). `advance-kept.ts`, the column, the rebuilt baseline and its epoch, the column's line in the personal data list.
2. **The two parts:** `kept-difference.ts`, `bill-advances.ts`, the limits, reservation and balance.
3. **Refund from the payment's receipt** on a closed, reopened and unpaid bill, and the bill left alone. Once the guests left without paying, only the kept part (`refuseUncorrectableAdvance`, and `billUnpaid` in `kept-difference.ts`).
4. **Till and guides:** Keep with another bill of the table open (W7); which receipt Refund opens; no Refund on a closed bill once nothing is kept; the wording that goes, "Waitron does not refund it" in the five guides too; DESIGN.md's `Design rule change:` line; the backlog.

| Test | Fails when |
| --- | --- |
| Core `record-correction.reopening.test.ts`, five rows at two VAT rates (written) | A cent more or less is let through |
| Closed: 1.00 then 3.00, cash and outside, ticket and full invoice | 4.01 or 3.01 is taken, the bill files or reopens, the same press pays twice, or held and declared differ |
| Reopened: a dish off, then the whole meal, then the 4.00; also in the other order | 2.01 is taken, the 4.00 is lost, or something stays declared |
| Printed and unpaid: 0.50, then 5.00 | The bill is not owed the 2.00 again |
| Guests left without paying | The receipt offers 10.00, 4.00 is refused, or 4.01 is taken |
| A and B above, with and without Keep, through lane L's real day-close job (`testing/day-close-job.ts`) | The bill does not close, or Overpaid bills shows anything but 3.00 and 2.00 for A and nothing for B |
| Kept money given back, then a dish off a reopened bill | Refund offers less than is over |
| The closed bill's own receipt: 7.00 of Acme's used, its 3.00 given back, a guest who paid 13.00, 8.00 on their own receipt, is given 9.00 | **Acme's own document** is not still 7.00. Held and declared match even when this is wrong |
| A later day, again after the rebase | The correction lacks that date or the sale's day; or the right for an earlier day is not asked for |
| One row in `refunds.test.ts` | More kept than refunded is stored |
| Till: which receipt opens for a closed, reopened and unpaid bill | Refund opens the wrong one, or shows with nothing kept |

**Checks that change.** Ran: 6 of 4,549 fail.
- `booking-advance-keep.test.ts:283`. Before: a dish or the whole meal off a reopened bill is refused, and nothing of the payment is offered. After: both go through.
- `:311`. Before: the payment's receipt offers nothing. After: it offers the money, the kept part first.
- `:344`. Before: Refund beside the booking's payment is refused, and a discount of 25.01 too. After: staff choose whose money goes back, and the discount passes. **The guests' money still goes first.**
- `finish-party-advances.test.ts:890` (two rows). Before: 2.00 comes from the payment used whole, never from the one with a kept part. After: from the newest that covers it, as for every other payment.
- `personal-data-actions.coverage.test.ts:312`: a new column to list.
- By W7, not run: `booking-advance-keep.test.ts:724`. Before: Keep is refused while another bill of the table is open. After: it goes through.

The booking ones follow from the owner's words of 09:58 (reader too). Nobody has cleared the list. **By reading, on the till:** `till-app-adjustments.test.ts:1192`, `till-app-move-dishes.test.ts:829`, `till-app-parties-closing.test.ts:1489, 1525`, `till-app-table-service.test.ts:3276`, `extra-cancel-sheet.test.ts:301`, `codes.test.ts:2175`. After: deleted, because the box no longer answers "more than this bill would come to" there.

**Must pass unedited:** for record hashes and the append-only triggers, the three `*.huella.test.ts` files, `inmutabilidad.test.ts` and `handover-return.test.ts`; `give-back-advances.test.ts`; `advance-taken-off.test.ts`; `tender-refund-balance.test.ts`; `booking-advance-waiting.test.ts`; the rest of `booking-advance-keep.test.ts` (all passed).

**Words:** none new. **Pictures for lane P,** phone and wide: 1. the payment's receipt, Refund, at most €4.00; 2. its result; 3. View payments after 1.00 went back; 4. a reopened bill with a dish off, without the red line.

**Left out:** using kept money for dishes ordered later; keeping *more* later (W8); putting it back to waiting. **After an emergency switch** the same refund recorded on both boxes stays a payment difference, as in PR 2.
## Landing: A2395 PR 4 kept difference
Land-check:
product: 270-430
tests: 380-640
files:
- packages/core/src/*correction*
- packages/core/src/advance-kept*
- packages/db/src/schema/refunds*
- packages/db/triggers/core.sql
- packages/db/drizzle/*
- scripts/migration-baseline-epoch.json
- apps/server/src/*bill-*
- apps/server/src/*refund-*
- apps/server/src/*advance*
- apps/server/src/*correction*
- apps/server/src/kept-difference*
- apps/server/src/finish-party-*
- apps/server/src/give-back*
- apps/server/src/overpaid-bills*
- apps/server/src/personal-data-*
- apps/server/src/guide/*
- apps/till/src/*
- DESIGN.md
- docs/*
## 7. Stays as is, and left out
- **Refund on a closed, paid bill's receipt** never offers booking money. Opened up, it credited the company's invoice to zero and moved the 8.00 left to the bill's ticket, which names nobody (ran). Staff reopen the bill instead, until A2456. What was *kept* does go back, from the payment's own receipt (PR 4). **No-show, Cancel and Refund… on the Dashboard** keep their words and behaviour (A2402).
  _28 December 2026 (A2546): **Overpaid** on a closed bill's receipt now gives the booking's part back and corrects its receipt in the same step._
- **Moving or splitting dishes off so that those left cost less than what the bill used of a booking's payment:** still refused. Also left out: refund to card (A2178); corrections of 0.00 (A2399); keeping a booking's excess as a tip.
## 8. Questions
**Owner** (nothing open)
- **O1. Must staff confirm the money was sent?** Settled: no tick (owner, 25 December, 14:26).
- **O2. The Dashboard's Refund, No-show and Cancel:** settled, an item of its own (A2402, lane F). It waits for PR 2 and the owner's two answers.

**Watcher, open**
- **W7. May Keep the difference and Refund the difference be pressed while another bill of the table is open?** Today Keep is refused (`advance.party_bill_open`), and **your 19 December decision (21:13) says the same for Refund; this would reverse it.** Example: Acme pays 10.00, its meal is 6.00, and the guests' drinks are on a second bill, unpaid. Recommended, by the reader too: refuse neither. A booking's payment comes off one bill only, so the difference could never pay the second. Refund changes in PR 3 (ran); Keep only in PR 4, because until then Keep cannot be undone.
- **W8. On a reopened bill that comes to less, may staff keep *more* of the booking's payment instead of giving the excess back?** Paid 10.00, 4.00 kept, then a 2.00 dish comes off: today the 2.00 must go back. Recommended, by the reader: not in PR 4 (it needs a second stored amount); ask the owner in one line when PR 4 lands.
- **W9. Two pull requests, PR 3 and PR 4, instead of one?** Recommended, by the reader too: yes, in section 6's order, before A2456, which needs PR 4's split of used and kept.

**Lane L, before PR 4 is built**
- **L1.** Is the rule in section 3 right as an amount? It rests on a number stored with each refund (`kept_difference_amount`). Recommended, by the reader too: yes. A wrong one makes the next filing refuse, not misfile (ran, reader). See A and B under PR 4 for your day close.
- **L2.** When the bill uses 6.00 of a 10.00 payment, its 6.00 is split into base and VAT by itself (5.45 + 0.55), as Keep already files it. Recommended, by the reader too: yes.

**Decided** (all by the watcher, 25 December)
- **W1:** the guests' money goes back first, the booking's last; from PR 2 Outside Waitron, for the company, is always offered beside it (13:57, 14:18). **W2:** a closed bill's receipt offers no booking money (13:57). **W4:** Outside Waitron needs **Give cash refunds** (13:57). **W3** (a refund after Keep): dropped at 14:18, back by the owner on 26 December, 09:58: PR 4. Move and split keep refusing (narrowed at 18:11: section 5), and one Outside Waitron choice spreads over several payments (14:18).
- **W5:** A2402 stores `outside_waitron` for a refund that is not from a drawer. **W6:** one choice over several booking payments follows Cash's own rule: one payment that covers it all, else the largest first (both 26 December).
- **To tell the owner** in PR 1's landing question, each with its example (14:18): the refusal after Keep; the guests' money first and what PR 1 does not do yet; move and split.
- **To tell the owner** in PR 2's landing question:
  - Finish keeps the guests' table open until the refund or **Keep as tip** is settled, even when the guests' own cash covers it. Example: the booking paid 10.00, the guests 18.90 in cash, and a 7.80 dish never came. After PR 1 the table closes and the 7.80 is given back afterwards; after PR 2 it stays open until then. A waiter who takes payments can give the guests' own cash back the same day, or keep it as a tip, even where tips are off. When the company's money is what is over, the waiter needs somebody with the refund right; otherwise the day's end closes the bill, once #7166 and A2397 PR 2 are on main, and lists the amount under Overpaid bills (read, receipts/a2395/pr2-day-end.md).
  - When the payments are in several companies' names, the box picks which to refund; the guide points to Refund beside one payment.

**Tax: best guesses, not settled by the adviser.** Replacing 1,000.00 by 800.00 is question 12, unanswered (`docs/compliance/2026-11-19-adviser-meeting.md:650`); the note at `:652` is the owner's decision of 28 November, about a tip. Whether R1 is right is still asked at `:180`. We file as guests' payments are filed today. The correction is dated when the refund is recorded, perhaps before the money arrives: the price changed then.
## 9. Standing questions
1. **Should this exist?** Yes: the owner, 25 December 2026, 10:37, in `queue.md` under A2395. Simplest that would do: cash only (PR 1). PR 2 and PR 3 are the owner's "cash or bank transfer", renamed Outside Waitron by the 14:30 decision, and piece 5c. PR 4 is the owner's words of 26 December, 09:58: "We should be able to change any of these things at any time." Still unavailable after PR 4: refund to card (A2178), Outside Waitron from the Dashboard (A2402, A2456), moving dishes so that those left cost less than the booking's payment, and, on a closed bill, giving back the part that paid for food without reopening it (A2456).
2. **True size:** PR 1 ended at 404 product and about 1,703 test lines. PR 2 is allowed 640 and 820; PR 3 is estimated at 190 to 340 product and 280 to 500 test lines, PR 4 at 270 to 430 and 380 to 640. PR 2 and PR 4 each also regenerate the core baseline. PR 2's prototype changed about 45 lines of box code, and the printed bill about 20 more; two code moves, its words, in six languages and seven places, and the till are most of the rest.
3. **Who approved it?** The outcome, cash and Outside Waitron: the owner. PR 1 and the decisions in section 8: the watcher. PR 2's no tick, name and line of fact: the owner and the watcher (14:26, 14:30). This rewrite of PR 2, with W5 and W6: a fresh reviewer read it and the watcher cleared it; the owner agreed its drawings on 26 December, 12:54, without the grey sentences. PR 3's single step, and PR 4 with its list of changed checks: nobody yet.
4. **Scratch, shared pieces, searches:** the throwaway worktree is still there, its removal refused (path in `tmp/a2395-wt.txt`); PR 2's was made in its own `mktemp -d` folder and is removed; no new shared piece; searches only inside my worktree, the repository and the campaign folders.
