# A2333 · Give back more of the same advance while its bill is reopened

Branch `fix/c-a2333-second-advance-refund`, planned from main `280095271b`, built on `f456a40995` (A2327, #7048, not landed). One pull request. FISCAL: lane L reads it, the owner lands it.
"Advance" = a payment with its own receipt, later taken off the table's bill. "Ran" = run on main today. "Read" = code only.

## Outcome

The box accepts more than one refund of the same advance on a reopened bill. The till's refund window does not offer an advance yet (`till-bill-refund.ts:91-104` leaves it out; planned in `2026-12-08-f-overpaid-advance-correction.md`), so staff gain nothing to press until that step is built. When the money is right the bill closes by itself, and the advance's receipt is corrected once, for everything given back. _24 December 2026: since A2353 the refund window offers an advance on a reopened bill._

**Today (ran, `apps/server`, cash):** a Grill for two and a Burger, €40.00 paid as an advance, the rest in cash, bill reopened. Take €20.00 off the Grill, refund €5.00 of the advance: accepted. Take €5.00 off the Burger, refund €5.00 more of the advance: refused, `invoice_correction.already_open`, "A refund on this receipt is already under way", though none is. The bill stays open, €20.00 overpaid.

**Not as bad as the queue says:** staff can still return the excess from the other payment, when the bill has one that can be refunded. Read: the two limits below mean that the other payments can cover it. Seed 663288 itself passes on today's main with lane C's copy of the script, so the test is the hand case above, not the seed.

## As built (24 December)

Built on A2327, which files both corrections at once for a refund at a printed, **unpaid** bill. This work is the other case, a bill already reopened. What differs from the tables below:

- **Core's rule** is the one A2327 built and removed (`1ab62bc088`), without its limit that the refunds may not pass what the correction first asked for.
- **`approvalOfRefunds` still asks for one whole refund** (`advance-reopening.ts`). With a sum accepted there, A2327's two cases "a holder's correction given back in two parts files both on the holder's approval" fail. Only its comment changed.
- **`tender-refund-sends.ts` needed no change:** A2327 already drops a correction after a failed card refund only when nothing on it has completed. With that condition removed, the declined-second-refund test here fails.
- **`tender-refund-reservation.ts` needed no change:** its `correctionRead` carries what the joined refund may take, and that the filing checks have run.
- **No refusal of its own for a pending refund** in `reopened-advance-correction.ts`: on a reopened bill the refund route refuses `bill.refund_in_progress` before it gets there (`refusePaymentInFlight`).
- **`correctionLeft` and the view:** the view uses `correctionLeft`, so one place keeps `left` from going below 0.
- **What is already back plus the new amount** is what the opening checks are given. The test "refuses more than the bill's excess, and more than the advance holds" fails when they are given the new amount alone.

- **Lines added against `f456a40995`:** 182 of product, 606 of tests (`git diff --numstat`). The plan first allowed 40-130 and 180-380. About 30 of the product lines are the function that moved to its own file, and 28 are in the goodwill check's two files. The watcher cleared the final sizes, below, on 24 December at 09:31.

## After the review (24 December)

- **A bill holding goodwill could become impossible to close.** A cut that takes a dish below the goodwill given on it must be refused when made (`refuseGoodwillGivenAway`). The check tried the close and ignored every refusal but its own, so another refusal that came first hid it. Four did, each run through the till's routes and each with a test that failed first:
  - an advance's correction is waiting (`advance.correction_open`);
  - the bill comes to less than its advances (`advance.exceeds_bill`);
  - a discount is more than the rest of the bill (`adjustment.no_longer_applies`), with no advance at all;
  - a held dish has gone off sale (`product.unavailable`), with no advance at all.

  The first two share one cause with random seeds 535723, 1409724 and 527804. The check now compares the dishes alone (`dishesOnly` in `changeSinceLastClose`).
- **The advances are left out of both sides.** Left out of the new side only, as the review's own fix did, a €1.00 cut on a wine was refused for soups nobody had touched, whose three rows come to a cent less before VAT than the receipt's one row. A test holds that case.
- **Removed:** the lowered `refundable` figure in `bill-balance.ts`, which nothing reads for an advance, and the second check of what the advance holds. Asking for more than it holds now answers 409 `sale.correction_amount_invalid`, as a first refund does.

- **The alert named an old amount.** A close refused after 9.00 went back, then 3.00 more given back, left an alert saying 9.00. `recordFilingRefusal` now marks that alert handled and raises one with the new sum; at the same amount the alert stays the same row.
- **An unusable clock hid the goodwill check.** With the box's clock before 28 October 2024 the pricing refused `clock.unusable` first, and the cut was saved. The check now prices at the later of the clock and the time of the bill's own sale.

## Added on 24 December, on the watcher's word

Approved in lane C's `questions.md`, 24 December 08:32: "The hand-keyed card's gap goes into A2333's pull request: yes. The Galician and Catalan leftovers of lane P's read: change them there too."

- **A hand-keyed card is refused before it is charged.** While an advance's correction waits to be filed on a printed bill, the till's check before staff charge a card on a separate terminal (`previewBillPayment`) answered yes to a payment of the whole bill, and the payment was then refused. It now refuses `advance.correction_open`. One function, `checkPayingOffPrintedBill` in `bill-payments.ts`, holds the rule for it and for the card reader. A part payment, a bill staff have reopened and a bill with nothing waiting still pass. What the box agrees to record has not changed.
  - **Who calls the check (read):** only the till, through `previewPayment` (`apps/till/src/state/pay-for-items.ts`), from `table-pay-quote.ts` and `bill-payment-checks.ts`. The dashboard does not. Chosen items have a check of their own (`previewPayForItems`), which pays a bill made for them; it needed no change.
  - **What the till shows (ran, in the Pay window with the box's answer faked):** the existing sentence, "This bill cannot be printed, paid or closed while a refund on the advance payment A/12 is under way.", with the button that records the card greyed out.
  - **Stricter than recording in one case, as for the reader:** a card reader still holds a part payment and a card on a separate terminal, or cash, would pay the rest. The check refuses it; the same card payment sent anyway is still recorded (ran for the card; cash is read).
- **Galician "a conta".** "Pagamento á conta" reads as "payment to the bill". The three receipt labels now say "a conta", and so does the till's `bill.refund_of_advance`, whose Spanish is "se cobró a cuenta" (on account). The description filed for an advance is always the Spanish label (`bill-advances.ts`, `booking-advance.ts`), so no filed or hashed value holds these words (read). An advance's own receipt keeps the words stored on its line. A reprint of the table's receipt or of its correction uses the new words, because those lines are worded when printed (read).
- **Guides.** The Catalan guide called the receipt's refund button and window **Retorna**, the confirm button's name; five places now say **Devolució**. The Galician guide had the same mistake in three places, now **Devolución**. The final review found more names that the till does not show: in Catalan the button beside a payment is **Fes una devolució** and the amount field **Import per retornar**; in Galician the field is **Importe que se devolve**; in Valencian the bill's own refund window is **Retorna**.

**Lines added against `f456a40995` with these:** 203 of product, 711 of tests (`git diff --numstat`; guides and plans not counted). The watcher cleared these sizes on 24 December at 09:31 (lane C's `questions.md`).

**After the final review's fixes:** 227 of product, and 730 of tests plus 51 in shared test helpers. The watcher has not cleared these yet.

## Reuse search

`rg` in `apps/server/src`, `packages/core/src`, `packages/db` for `refuseWhileCorrectionOpen`, `openCorrectionOf`, `openReopenedAdvanceCorrection`, `correctionLeft`, `.gross`, `waitingAdvance`, `advanceCorrectionId`.

| Found | Used? |
| --- | --- |
| The open correction the first refund made (`invoice_corrections`), which can hold many refunds (`invoice_correction_refunds`) | **Used**: the second refund joins it. A fresh reader built and ran this route |
| `fileCorrectionIn` files what the completed refunds add up to, not the amount first asked | **Used as is** |
| `waitingAdvanceRefundSql` adds every completed refund of an open correction | **Used as is** |
| One correction per refund, each filed at the close | Not used: the database allows one open correction per receipt, and the guest would get two corrected receipts |
| Letting `invoice_corrections.gross` change | Not used: the trigger forbids it, and a new trigger means a database reset |

No screen, word or button changes, but for the words added on 24 December above. Reads the 8 December one refund window design, O19: "Pay, Refund … work on a reopened bill as on any bill".

## What changes

`gross` on an open correction stays what the first refund asked. What has been given back is the sum of its refunds, which can now be more.

A joined refund meets every check the first one met (`checkCorrectionOpenable`), for the whole amount, before money moves. It does not rely on `checkLegFileable`, which lets a receipt that can never be corrected pass.

| File | Change |
| --- | --- |
| `apps/server/src/bill-refunds.ts` | A further refund of a reopened advance joins the open correction instead of opening another. Delete the check that a first refund must leave no more than the other payments hold (`left > 0`, "Each advance can have only one open correction") |
| `apps/server/src/reopened-advance-correction.ts` (new) | `openReopenedAdvanceCorrection` moves here, because `invoice-corrections.ts` is at 997 of 1,000 lines. It finds the open correction first, and runs the opening checks for what is already back **plus** the new amount |
| `apps/server/src/invoice-corrections.ts` | The opening checks take a joined refund. The view's `left` never goes below 0, and its `gross` is never less than completed plus pending |
| `apps/server/src/bill-reopen-change.ts`, `working-order-invoice.ts` | The goodwill check compares the dishes alone, so no other refusal hides it |
| `apps/server/src/invoice-correction-legs.ts` | `correctionLeft` never below 0. The leg check is told that the filing checks have run and how much the joined refund may take |
| `apps/server/src/bill-advances.ts` | `refuseBelowAdvances`: delete the part that refuses a discount or cancellation because a correction is waiting. A booking's money is still protected (`advance.exceeds_bill`) |
| `apps/server/src/reopened-bill-settle.ts`, `invoice-correction-alerts.ts` | "All the money is back" becomes completed **at least** `gross`; the alert names what was really given back |
| `apps/server/src/tender-refund-sends.ts` | When a card refund fails, drop the correction only if nothing on it has completed. Today's code would throw `still_correctable` after an earlier completed refund, so the failure could never be recorded and the refund would stay pending |
| `packages/core/src/correction-reopen.ts` | `authorizeAdvanceRefund` accepts the advance's correction when: it has at least one completed refund and none pending; every refund of it that has not failed is of the named payment; and the corrective equals their **sum**. Today it wants one refund equal to `gross`. The approver is the last refund's, by row order |
| `packages/core/src/record-correction.ts:152` | The comment on the exact refund says the new rule |
| `apps/server/src/tender-refund-reservation.ts` | Passes on what the joined refund may take, if it cannot be done through its existing `correctionRead` |

**The core check stays as strict:** the corrective must equal, to the cent, money that people with the right approved and that has gone back. Any other amount, payment or receipt is still refused.

**Who approved:** each refund keeps its own approver on its own row. The corrective names one person; the last to approve.

## What is filed

Example in tests: a €25.00 bill, €20.00 advance, €5.00 cash; receipts 20.00 and 5.00.

| Case | Filed at the close, in order |
| --- | --- |
| €9.00 off; advance refunds 4.00, then cash 5.00 (today) | advance −4.00; bill −5.00. **Unchanged** |
| €9.00 off; advance refunds 3.00, then 6.00 | one advance correction of −9.00; bill as the cut leaves it. Kept = declared = 16.00 |
| €9.00 off, 4.00 back; €3.00 more off, 8.00 back | one advance correction of −12.00; kept = declared = 13.00 |

One correction per receipt, one close, nothing filed before it. The reader ran the second and third rows on a prototype.

**Other readers of `gross`, unchanged (read):** `invoice-correction-cash.ts:261,273,327` refuses a reopened advance's correction, with nothing left to give, which is why `left` must not go below 0; `correction-approval.ts:53` is not used for a reopened advance.

## Tests, failing first

In `apps/server/src/reopened-bill-money.test.ts` (or a new file beside it) through the bill's refund route:

| Test | Assertion that fails if the behaviour goes |
| --- | --- |
| Cut, refund, cut, refund, for cash, keyed card and reader | second answer 200; bill `settled`; one filed correction on the advance for the sum; kept = declared |
| Two advances, each refunded twice | each has one correction for its own sum |
| Second reader refund declined, then given in cash | first still counts; the failure is recorded; then one correction for the sum |
| Second reader refund unanswered: a third press, and closing the bill | refused while it is pending; the late answer then files once |
| Same press repeated after each refund | same answer, no new refund |
| Close refused after the second refund, then retried by the background check | alert names the sum; then files once and clears |
| Whole advance given back in two refunds | closes, with a dish cut; if nothing else on the bill changed, #6999 (open) is what lets it close |
| Background check between the two refunds | files nothing |
| Core: two completed refunds summing to the amount; one of them pending; the amount of one alone; more than the sum | accepted; refused `no_advance_refund` three times |
| **Still refused:** more than the bill's excess; more than the advance holds; on a closed bill's advance | `bill.overpaid_changed`; `sale.correction_amount_invalid`; as today |
| A cut below a dish's goodwill, in each of the four states above; an allowed cut while a correction waits (`bill-reopen-goodwill.test.ts`) | refused `bill.dish_holds_goodwill`; accepted, and the bill closes |
| A receipt that can no longer be corrected after the first refund | the second is refused before money moves |

Then lane L's random sequences (scripts in `~/waitron-campaign-c/receipts/a2327/prototype/`): 110 from 990017 and 110 with tables from 5150, before and after. After the review's fixes, on the final code: 110 and 110 passed.

## Changed test checks

| Where | Before | After | Why |
| --- | --- | --- | --- |
| `reopened-bill-money.test.ts:1042` | a first refund of 3.00 of a 9.00 excess is refused | accepted; the rest follows | the limit existed only because a second refund was impossible |
| `reopened-bill-money.test.ts:~630` | taking another dish off is refused `already_open` while a correction waits | allowed; the bill then asks for the rest back | same |
| `packages/country-es/src/spain.test.ts:595`, Galician | "Pagamento á conta" | "Pagamento a conta" | with the accent it reads "to the bill" |

No core case pins "one refund equal to the amount" against a sum, so the core tests above are new.

Golden huella and inmutabilidad stay unedited.

## Limits

- The till works out what an advance has left from the server's `left`, which does not leave out a refund waiting for the close. Nothing offers that refund yet; correct `left` when the till step is built. _24 December 2026: since A2353 the refund window offers it. Correcting `left` is still to do, in lane F's plan, 3a-ii._
- The check on goodwill can still be missed, read and not run: `vat_rate.unavailable`, when a dish has no VAT rate. `sale.correction_unsupported` and `sale.correction_history_unusable` also come first, but there the close itself is refused for the same reason. Not fixed here.
- The alert for a refused close names the money given back when the close was last refused. After a further refund that leaves the bill still to be settled, it keeps the earlier amount until the next refused close.
- After a VAT rate change, a reopened bill holding goodwill refuses even a harmless cut, and refuses to close (`bill.dish_holds_goodwill`). So it was at `f456a40995` (ran by the final reader); now in `docs/backlog/fiscal.md`.
- #6999 also changes `record-correction.ts`; whichever lands second rebases.
- A real card, a real browser and the papers were not tried when this was written.
- A2327 is a separate pull request; it files at once and leaves no correction waiting.

```
Land-check:
product: 190-235
tests: 680-800
files:
- apps/server/src/reopened-advance-correction.ts
- apps/server/src/advance-reopening.ts
- apps/server/src/bill-reopen-change.ts
- apps/server/src/bill-reopen-goodwill.test.ts
- apps/server/src/bill-reopen-settle.test.ts
- apps/server/src/stored-order-lines.ts
- apps/server/src/testing/advance-bills.ts
- apps/server/src/testing/bill-venue.ts
- apps/server/src/testing/settled-bill-fixture.ts
- apps/server/src/guide/ca-ES-valencia/table-service.md
- apps/server/src/working-order-invoice.ts
- packages/core/src/correction-reopen.ts
- packages/core/src/record-correction*.test.ts
- packages/core/src/record-correction.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/bill-payments.ts
- apps/server/src/advance-reopening.test.ts
- apps/server/src/guide/ca/table-service.md
- apps/server/src/guide/gl/table-service.md
- apps/till/src/i18n/codes.ts
- apps/till/src/i18n/codes.test.ts
- apps/till/src/widgets/bill-pay-dialog.test.ts
- packages/country-es/src/receipt-labels.ts
- packages/country-es/src/spain.test.ts
- docs/backlog/fiscal.md
- apps/server/src/bill-advances.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/invoice-correction-legs.ts
- apps/server/src/invoice-correction-alerts.ts
- apps/server/src/reopened-bill-settle.ts
- apps/server/src/reopened-*.test.ts
- docs/superpowers/plans/2026-12-24-c-a2333-second-advance-refund.md
- docs/superpowers/plans/2026-12-08-f-overpaid-advance-correction.md
- docs/superpowers/plans/2026-12-24-c-a2327-correct-both-receipts.md
```
