# A2395 plan: part of a booking's payment can be given back

**Status:** PR 1 cleared by the watcher, 25 December 2026, 13:57 and 14:18 (`questions.md`). PR 2 waits for O1. Read against main `a023ceebc3`; corrected with the fresh fiscal read, `receipts/a2395/plan-read.md` ("the reader"). The owner lands every pull request; lane P reads what is seen.
**Changed 25 December 2026, 14:26 and 14:30 (owner):** O1 is settled: no tick. PR 2's second choice is **Outside Waitron**, not "Bank transfer": the stored method, the reports, the workbook and the booking's row say so too, and its line of fact is "Waitron records this refund, the money is not taken from a till." Section 5's words are corrected in PR 2 before it is built. O2 became an item of its own, A2402. PR 1 is unchanged.
**As built, PR 1's first two tasks (25 December 2026, 18:11, watcher).** Corrected below where the code differs from the plan the watcher cleared: where the lookup lives, core not using it, dishes moved off a bill that got goodwill, and two more checks that change.
**Outcome.** A company paid 10.00 for its booking. Two dishes never came, so the bill is now 2.00. One Refund press gives 8.00 back, the advance's document goes from 10.00 to 2.00, and the bill takes off 2.00.
**"Ran"** means I did it in a throwaway copy with a prototype; the patch, test and output are in `receipts/a2395/`. The reader then ran 137 server suites over that prototype: 3,736 passed, 9 failed (PR 1, checks). **Nobody has run** a type check, any till or Dashboard screen, or "Refund the difference" as one press.
## The trial, in short
The idea works, but **removing the visible refusals is not enough**. With only those gone, the box gave the 8.00 back and then refused to file the correction (`sale.correction_approval_invalid`): 2.00 kept, 10.00 still declared. The reason is one missing link, found in five places. With the link made:
- **Full invoice to Acme SL, cash or transfer:** F/1 goes from 10.00 to 2.00 (R1, new figures). The bill's own ticket, A/1, stays 0.00 with a correction of 0.00 (R5).
- **Ticket, transfer:** the same, as R5s. Every time 2.00 was kept and 2.00 declared; cash made one drawer entry, transfer none.
## 1. Reuse search
The existing refund path is used throughout; no second one is built. Searches: `booking_advance`, `movesMoney`, `exceeds_bill`, `refund_of_advance`, `billPaymentId`, `method === "cash"`, joins on `tenders`.

**The missing link.** A guest's payment on account has a stored payment line (a "tender") that names its bill payment. A booking's is made before any bill exists, so its line names none; only `bill_advances` joins the two. The direct join goes in five places (`apps/server/src` unless said). Three use one shared lookup through `bill_advances`, in `apps/server/src/bill-payment-tenders.ts` (as built: `refund-parent.ts`, `closed-bill-money.ts` and `settled-bill-payable.ts`). `bill-advances.ts` matches a refund by the advance's own sale, and core needs no lookup, because its check already joins `bill_advances` on both the advance's sale and the bill payment. The five: `refund-parent.ts` (the refund cannot find the payment), `closed-bill-money.ts:253` (the bill still counts the money), `bill-advances.ts:326-357` (money given back is not seen), `packages/core/src/correction-reopen.ts:120` (**money goes back, nothing is filed**: ran) and `settled-bill-payable.ts:49` (the same press sent twice answers 409: ran). Writing the link onto the stored line instead is **not used**: the day's takings count lines with no link (`packages/reporting/src/cash-up.ts:111`) and skip booking payments on bills (`:121`), so a past day's 10.00 would vanish from its report.

| Where | Protects | Decision |
| --- | --- | --- |
| `bill-refunds.ts:383` `bill.refund_of_advance`, `:222` no way to pay | A row that moves no money | Goes for a booking's payment |
| `bill-advances.ts:418-451` `advance.exceeds_bill` on a reopened bill | A bill below money that could not go back | Goes, except for a payment with a kept part (section 3). `bill.below_advances` stays, as for guests: on a bill never printed, and when dishes are moved or split off and those left cost less than the payments with their own receipt. Goodwill does not lower what the dishes left cost here, so moving dishes off a bill that got goodwill goes through while they cover those payments, and the refund then gives the difference back |
| `tender-refund-balance.ts:213` skips `other` | Payments with no refund way | Admits it only when `bill_advances` shows it taken off a bill that is not closed, with no kept part. Never one still waiting, nor an `other` payment with no booking |
| `bill-balance.ts:253` ways to refund | Same | Extended: booking payments come last for Cash; Bank transfer always offered beside it from PR 2 |
| `bill-advances.ts:409` the amount taken off after **Keep the difference**; `packages/core/src/record-correction.ts:492-498`, the bill takes off exactly what the advance stands at | The kept part stays declared | Both stay untouched (W3 dropped). Do not copy the prototype's changes to them |
| `advance-deduction.ts:90`, `bill-reopen-change.ts:164` (an invoice below zero); `payment-slip-print.ts:60` (no card slip) | As named | Stay |
| Till `finish-table-pricing.ts:69`, `finish-table.ts:802`, `finish-table-dialog.ts:301-307`, `state/bill-payment.ts:441`, `codes.ts:2549` | The red line and the forced "Cancel, still charge" | No longer met by a booking's payment, except one with a kept part. The words and the card stay for that |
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
| Two booking payments, 6.00 and 4.00, bill 2.00 | One press, spread over both, in cash (PR 1) and by transfer (PR 2). Two separate presses ended at 6.00 to 2.00, and −4.00, but filed nothing in between | two presses ran; one press **not run** |
| Paid by card or payment link; no-show or deposit kept | Always stored as `other`, so cash or transfer (to card is A2178). Only a waiting payment can be kept or taken off (`advance.not_waiting`) | read |
| 35.00 of dishes, 10.00 booking + 5.00 own receipt + 20.00 cash; 18.00 goodwill; bill comes to 2.00 | 15.00 back: 2.00, then 5.00, then 8.00 of the booking. Kept and declared 2.00 | ran |
| Refunded twice, 4.00 then 3.00; same press sent again; a second till after it | 10.00 to 6.00 to 3.00, with a bill correction of 0.00 each time (A2399 follows). Same press: first answer again, one refund. Second till: `bill.overpaid_changed`, nothing moves | ran; at exactly the same moment, one 200 and one 409: ran, reader |
| Business dinner: booking 10.00, guests pay 16.50 for their own dishes, 8.00 never came | **PR 1: the guests' 8.00 goes back in cash and the company gets nothing.** PR 2 offers the transfer beside it: company 10.00 to 2.00, bill 16.50, 18.50 kept and declared | ran, reader, on a reopened bill |
| Filing refused after the money went | Alert, bill stays open; next pass files it: 2.00 / 2.00 | ran |
| Power cut half way; AEAT rejecting the correction later | Stored whole or not at all, in one database step; the same queue and alert as any record | read |

**After Keep the difference** (watcher, 14:18: dropped, core untouched). Paid 10.00, meal 6.00, 4.00 kept. Taking dishes off below the 6.00 used stays refused with today's sentence (`advance.exceeds_bill`), before any money moves; dishes the guests' own money covers go back as today. "Kept part" means the bill took off less than the document stands at, the test `bill-advances.ts:409` already makes. The refund must never be offered with core's check as it is: the money goes and nothing is ever filed (ran).

*Only if the watcher reopens it:* what the advance stands at, less what the bill takes off (nothing if that line is gone), must equal the same difference at the bill's previous filing. Core cases, with 4.00 kept and the advance at 6.00: 2.00 files; 1.00, 3.00 and 6.00 are refused. With nothing kept: 6.00 files, 2.00 is refused (ran, reader, about 12 lines).

**A trap to keep out.** A part given back *before* the payment is taken off would be counted twice: the bill asked for 8.00 it was not owed (ran). So a waiting payment gets no part refund on any screen, Correct invoice included, as today. "Refund the difference" takes the whole payment off first, then refunds (ran in that order on a 14.00 bill: 2.00 held, 12.00 owed, 14.00 kept and declared).
## 4. Bank transfer
- **Stored** as a new value, `transfer`, in `refunds.method`. It is allowed only on a booking's payment, and it completes at once. Two checks on that table change, so **the starting database changes**: PR 2 runs `migration-baseline rebuild --set core`, and test venues are reset. Its first line says so.
- **Who:** the same right as cash, **Give cash refunds** (`sale.refund`), with a PIN when the person lacks it. **Paper:** the corrected documents print or are emailed as for cash. No drawer opens.
- **Always offered** for a booking's payment on a bill that is over, beside Cash, up to the smaller of the excess and what the booking's payments have left. It is one choice, spread over them in the order they were taken off, all in one step.
- **Finish:** when a bill is over and holds a booking's payment that can go back, it stays reopened and the table open, even if the guests' money covers it. The refund, either way, closes both. Closed at once, as in PR 1, the box refuses the company its money (`advance.taken_off_final_invoice`; ran, reader).
- **Never taken for sent:** Waitron contacts no bank. The choice carries one line of fact, and every place that names it says "recorded". See question O1.

| Report | Shows |
| --- | --- |
| Takings, Tender by device | Its own row, "Bank transfer −8.00", on the day recorded (ran: `transfer −34.00` beside `cash −39.00`). The booking's 10.00 stays on the day it came, under `other`, a raw code word today: it gets the name "Booking payments" |
| Department takings; cash count; VAT | No new column (cash, card and deferred only); nothing; from the corrections, as today. The line "Cash refunds for card payments" leaves a booking's cash refund out, since it was no card payment: a no to piece 5's wish |
| Accountant's workbook; personal data export | The refund's method in words, and 8.00 under **Refunded to the customer**: a `given_back` row is written for each correction. The staff member's refund with its method; no bank details are stored |
| The bill's payments; the booking's row | "Refund of €8.00 by bank transfer", time and person; "Used on Terrace 3's bill · €8.00 refunded"; today it would not mention the refund |
## 5. Screens, words and drawings
Finish, cancel and discount lose the red line and the forced card for a booking's payment with no kept part. **Moving or splitting dishes off, so that those left cost less than it, still refuses**, as for a guest's own payment and with that sentence. On a bill that got goodwill the move goes through while the dishes left cover it, and the money and the documents agree on both bills. The sentence: "Part of this bill was paid with its own receipt or invoice (€10.00), so it cannot come to less than that." The Refund window shows Cash (PR 1), then one Bank transfer (PR 2). Words say how the money went back: today's code would call a booking's cash refund a card refund (`refund-outcome.ts:81`).

| English | Spanish | Catalan (Valencian where it differs) | Galician |
| --- | --- | --- | --- |
| Bank transfer | Transferencia bancaria | Transferència bancària | Transferencia bancaria |
| Waitron records this refund. The money is sent from your bank. | Waitron registra esta devolución. El dinero se envía desde tu banco. | Waitron registra aquesta devolució. Els diners s’envien des del teu banc. (Val.: esta devolució) | Waitron rexistra esta devolución. Os cartos envíanse desde o teu banco. |
| Recorded: {amount} refunded by bank transfer. | Registrado: {amount} devueltos por transferencia. | Registrat: {amount} retornats per transferència. | Rexistrado: {amount} devoltos por transferencia. |
| Refund of {amount} by bank transfer | Devolución de {amount} por transferencia | Devolució de {amount} per transferència | Devolución de {amount} por transferencia |
| Refund the difference | Devolver la diferencia | Retornar la diferència | Devolver a diferenza |
| {difference} is refunded and {number} is corrected to {left}. This bill will come to {zero} and close now. | Se devuelven {difference} y {number} se corrige a {left}. Esta cuenta quedará en {zero} y se cerrará ahora. | Es retornen {difference} i {number} es corregeix a {left}. Aquest compte quedarà en {zero} i es tancarà ara. (Val.: Este compte) | Devólvense {difference} e {number} corríxese a {left}. Esta conta quedará en {zero} e pecharase agora. |
| {used} · {amount} refunded | {used} · {amount} devueltos | {used} · {amount} retornats | {used} · {amount} devoltos |

**Drawings from lane P**, phone and wide, (a) and (c) now and (b) with PR 2: (a) the Refund window with Cash and Bank transfer, and its result; (b) the same choice from a printed bill's payment receipt; (c) Take off's question with **Keep the difference**, **Refund the difference** and **Stop**, then its confirmation. (d) The booking's row needs words only. The guides change in every language in the PR that changes the screen.
## 6. Pull requests
Order: 1, 2, 3. Each works alone. #7179 (A2387) also changes Finish's amounts: rebase on whichever lands first.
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
### PR 2: Bank transfer
**Its first line says the starting database changes; it lands apart from lane O's A2398.** Tasks: 1. the value, checks and rebuilt core baseline, `payout` on the request and its fingerprint, refused for any other payment; 2. the one spread choice (`bill-balance.ts`, `req.split` in `bill-refunds.ts`) and Finish staying open (`finish-party-pricing.ts`, `finish-party-service.ts`); 3. reports, workbook and history words, and the method where task 3 of PR 1 sends it; 4. till choices and words, moving code first: `bill-refund-dialog.ts` has 986 lines of 1,000, `give-back-dialog.ts` 999, `bill-payments-api.ts` 992.

| Test | Fails when |
| --- | --- |
| **The business dinner** (section 3), through Finish and on a reopened bill | Transfer is not offered beside Cash, Finish closes first, or the company's invoice is not 2.00 with 18.50 kept and declared |
| Two booking payments, one transfer press; the second part refused | Two presses are needed, or part of the money is stored |
| Refund by transfer; transfer of a guest's cash or card payment | A drawer job or entry is made or the row says cash; the guest's is accepted |
| Same id sent as cash, then as transfer | The second is answered as the first |
| Day close with one of each; workbook and Sales rows, all languages | The transfer lands in cash, the total differs, or a raw code word shows |
| Till: Cash first; transfer's line of fact | The line is missing, or the result says "sent" |
## Landing: A2395 PR 2 transfer
Land-check:
product: 240-480
tests: 340-700
files:
- packages/db/src/schema/refunds*
- packages/db/drizzle/*
- scripts/migration-baseline-epoch.json
- packages/reporting/src/*cash-up*
- packages/ui/src/*bill-money*
- packages/orders-sales/src/find-bill-types.ts
- apps/server/src/*bill-*
- apps/server/src/*refund-*
- apps/server/src/finish-party-*
- apps/server/src/give-back*
- apps/server/src/*accountant-export*
- apps/server/src/old-box-data-workbook*
- apps/server/src/guide/*
- apps/till/src/*refund*
- apps/till/src/*give-back*
- apps/till/src/*finish-*
- apps/till/src/api/*types.ts
- apps/till/src/i18n/*
- apps/dashboard/src/*order-money*
- apps/dashboard/src/i18n/*
- docs/*
### PR 3: Refund the difference when the payment is taken off (5c)
Differs from piece 5's plan: cash and transfer both finish at once, so it is **one press and one database step**: take the whole payment off, refund, correct the advance, issue the bill. **The refund comes only from the payment being taken off**, never from the guests' money, whatever the order elsewhere. Nothing is left half done, and it also works once money has been received. It stays refused while the party has another open bill (`advance.party_bill_open`), as Keep is. Tasks: 1. box; 2. till.

| Test | Fails when |
| --- | --- |
| 1,000.00 paid, 800.00 eaten, ticket and full invoice | The advance is not corrected to 800.00 (727.27 + 72.73) before the bill's 0.00 |
| The bill issue is refused; another open bill; box waiting for its time | Any refund, drawer job or correction is left |
| Press sent twice; the difference changed since shown | Paid twice, or a different amount goes back |
| 200.00 cash already received from the guests | Their cash goes back, or the company's invoice stays at 1,000.00 |

**Checks that change:** none on the box; the till's refusal in `till-app-booking-payments.test.ts:171, 225, 283` gains an answer.
## Landing: A2395 PR 3 difference
Land-check:
product: 180-380
tests: 280-600
files:
- apps/server/src/booking-advance*
- apps/server/src/bill-*
- apps/server/src/guide/*
- apps/till/src/*booking-payments*
- apps/till/src/api/*
- apps/till/src/i18n/*
- docs/*
## 7. Stays as is, and left out
- **Refund on a closed, paid bill's receipt** offers no booking money, as today. Opened up, it credited the company's invoice to zero (R4, −10.00) and moved the 8.00 left to the bill's ticket, which names nobody (ran). Staff reopen the bill instead. **No-show, Cancel and Refund… on the Dashboard** keep their words and behaviour (question O2).
- **Moving or splitting dishes off so that those left cost less than a booking's payment, and any refund that cuts into a payment with a kept part:** still refused. Also left out: refund to card (A2178); corrections of 0.00 (A2399); keeping a booking's excess as a tip.
## 8. Questions
**Owner**
- **O1. Must staff confirm that the transfer was sent before Waitron records it?** Recommended: **no**, one line of fact beside the choice. Waiters rarely have the bank at hand, and the documents must match the bill now. Cost of no: somebody can record it and forget to send it. Cost of yes: one more switch, and a table that cannot close until someone opens the bank.
- **O2. Should the Dashboard's Refund, No-show and Cancel also ask cash or bank transfer?** Today they say "Refunded in cash" even for money sent by transfer. Recommended: **yes, as its own item after this one**. Cost of adding it here: a further drawing and about 150 lines, and those refunds are in no takings report today.

**Decided** (all by the watcher, 25 December)
- **W1:** the guests' money goes back first, the booking's last; from PR 2 Bank transfer to the company is always offered beside it (13:57, 14:18). **W2:** a closed bill's receipt offers no booking money (13:57). **W4:** a transfer needs **Give cash refunds** (13:57). **W3:** dropped (14:18, withdrawing 13:57). Move and split keep refusing (narrowed at 18:11: on a bill that got goodwill a move goes through as for a guest's own payment), and one transfer choice spreads over several payments (14:18).
- **To tell the owner** in PR 1's landing question, each with its example (14:18): the refusal after Keep; the guests' money first and what PR 1 does not do yet; move and split.

**Tax: best guesses, not settled by the adviser.** Replacing 1,000.00 by 800.00 is question 12, unanswered (`docs/compliance/2026-11-19-adviser-meeting.md:650`); the note at `:652` is the owner's decision of 28 November, about a tip. Whether R1 is right is still asked at `:180`. We file as guests' payments are filed today. The correction is dated when the refund is recorded, perhaps before a transfer arrives: the price changed then.
## 9. Standing questions
1. **Should this exist?** Yes: the owner, 25 December 2026, 10:37, in `queue.md` under A2395. Simplest that would do: cash only (PR 1). PR 2 and PR 3 are the owner's "cash or bank transfer" and piece 5c. Still unavailable: refund to card, transfer from the Dashboard, moving dishes so that those left cost less than the booking's payment, and a refund after Keep that cuts into it.
2. **True size:** about 670 to 1,340 product lines and 1,100 to 2,250 test lines in three PRs, plus a few regenerated lines in the core baseline and its records. These are estimates: the prototype changed about 65 lines of box code, with no till, words or reports.
3. **Who approved it?** The outcome, cash and transfer: the owner. PR 1 and the decisions in section 8: the watcher. PR 2's O1 and the Dashboard's O2: open. PR 3's single step: nobody yet.
4. **Scratch, shared pieces, searches:** the throwaway worktree is still there, its removal refused (path in `tmp/a2395-wt.txt`); no new shared piece; searches only inside my worktree, the repository and the campaign folders.
