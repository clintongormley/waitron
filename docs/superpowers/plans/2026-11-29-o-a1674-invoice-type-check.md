# A1674: the box refuses a payment when the bill's invoice differs from the one Pay showed (lane O)

Queued by the watcher at 17:49 on 29 November. Lines are `main` at `23ddc26b86`, read, not run.
Terms: a **receipt** is the simplified invoice (`F2`); a **full invoice** (`F1`) names a customer.

## Should this exist?

Yes. #4687's hold (`apps/till/src/state/pay-invoice-hold.ts:48-56`) sees only this till's own
invoice writes. A change from another till moves nothing a payment checks: the save bumps only the
bill's `revision` (`apps/server/src/working-order-invoice.ts:179-192`), which a table payment does not
send (`bill-payments-api.ts:109-131`); the code says so at `merge-invoice.ts:114-116`. Simplest
alternative: send the bill's `revision` and refuse any change. Rejected: every dish, discount and
language edit moves it too, so payments would be refused for edits that change no invoice.

## Where payments come in, and what the box issues from

- **Two payment routes.** `POST /api/working-orders/:id/payments` (`bill-payments-api.ts:400`)
  carries cash, a hand-keyed or other card machine, a reader card, a zero bill and the Counter's
  basket. `POST …/item-payments` (`:537`) carries Pay for items.
- **Till senders.** Pay, table or Counter: `takePayment` (`state/pay-for-items.ts:293-306`). The
  Counter's own buttons: `recordSale`, `pay` (`api/client.ts:241`, `:312`). The presented bill and
  Find bill: `#sendWholePayment` (`till-app.ts:8849-8877`).
- **One shared start.** Every money payment on `/payments` goes through `beginBillPayment`
  (`bill-payments.ts:526`), inside the payment's transaction: cash and hand-keyed (`:740`), and a
  reader's first transaction, which commits before the reader is asked (`bill-reader-payment.ts:183`,
  `:264`). A zero bill has its own transaction (`bill-payments.ts:279-299`). Pay for items runs the
  same start on a new bill, after moving the items (`pay-for-items.ts:552-591`).
- **What is issued.** The bill's row holds the type and the customer's details
  (`packages/db/src/schema/orders.ts:99-106`), read at issue (`readOrderInvoiceChoice`,
  `working-order-invoice.ts:312`). There is no customer id: a customer is its tax number,
  document kind and issuing country, as merges already compare them (`merge-invoice.ts:6-11`).
- **Reader start, then settle.** No change can land in between: the invoice save refuses while a
  card payment is pending on the bill (`working-order-invoice.ts:125-129`). No code is needed for it.
- **Already covered, left alone.** The Counter's basket may send only a receipt, and is refused on a
  bill that holds a full invoice (`till-sale.ts:178-185`, `bill-payments.ts:377`, `:385`). Close as
  deferred payment already compares the whole choice (`deferred-close.ts:150-151`).

## The change

1. **What the till sends.** Each request gains `shownInvoice`: `null` for a receipt, or the customer
   `{ taxId, identifierType?, identifierCountryCode? }` (the till's `InvoiceIdentity`,
   `api/floor-api.ts:114-118`). Pay takes it from the stored choice it draws from (new
   `shownInvoiceOf` beside `payInvoiceChoiceFor`, `state/pay-invoice-choice.ts:80-102`). Other
   screens use the bill they read, through the merge code's `identityOf`
   (`state/merge-invoice.ts:24`). Find bill's row holds no invoice type (`api/find-bill-types.ts:35-56`)
   and shows none, so it sends nothing. That one call site says why.
2. **What counts as different.** A different type, or a different tax number, document kind or
   country. A new legal name or address for the same tax number is not different, as for merges
   (`merge-invoice.ts:6`): the person is the same and the invoice carries their current details
   (question 2).
3. **The check.** New `refuseChangedInvoice(tx, billId, shown)` in `merge-invoice.ts`, reusing
   `identityOf` and `sameIdentity` (`:78-94`). It refuses `invoice.choice_changed`
   `{ workingOrderId }`, answered 409, beside `invoice.choice_locked` (`errors.ts:625`,
   `till-api-errors.ts:106`). It runs in:
   - `beginBillPayment`, after the retry lookup and the basket save, before `checkBillPayable`
     (`bill-payments.ts:550-597`). A resend of a recorded payment is answered as it was the first
     time, and nothing is written before a refusal.
   - `closeZeroBill`, after its submission check (`:296-299`).
   - Pay for items, against the bill Pay showed, before the move (`pay-for-items.ts:521-523`).
   - End meal and unpaid departure, if question 1 says yes.
   A missing `shownInvoice` is not compared (the parser says so). The till's types make the key
   required, so TypeScript stops any till sender leaving it out (question 3). It stays out of the
   retry fingerprint: a resend repeats its first body (`api/client.ts:526-530`).
4. **The till's words** (`i18n/codes.ts`). EN: "This bill's invoice changed, so no payment was
   taken. Pay now shows the invoice the box holds: check it and take payment again." ES: "La
   factura de esta cuenta ha cambiado, así que no se ha cobrado nada. Cobrar muestra ahora la
   factura que tiene el servidor: revísala y vuelve a cobrar."
5. **Reload.** Pay's refusal handling already clears the chosen way and reads the bill or the
   Counter order again (`till-app.ts:22760-22779`, `:21811-21823`). A table's line follows that
   read. **One fix is needed on the Counter.** The reload updates only the stored choice
   (`till-app.ts:9406`, `:8051`), and the choice this till keeps in memory, `invoiceChoice`, still
   wins on Pay (`state/pay-invoice-choice.ts:94-96`). Pay would keep showing it, and every payment would
   be refused again. So on `invoice.choice_changed` the till drops `invoiceChoice` for that order
   before it reads the order again. The presented sheet and the table's own payments are assumed
   to read the bill again on a refusal too. Their tests check it.

## What of `pay-invoice-hold.ts` goes (second PR)

- **Goes.** `PayInvoiceHold`, `HoldTurn`, `withHold` and `payHoldShown` (`pay-invoice-hold.ts:22-131`).
  - The `invoiceHold` field (`state/table-pay-quote.ts:42`).
  - `payBlocked` becomes `open.busy` at its six call sites (`till-app.ts:11502`, `:11630`, `:22262`,
    `:22274`, `:22295`, `:22377`).
  - `#payHold` with its start, end and read-again calls (`:3684-3688`, `:11262`, `:11284-11285`,
    `:11477-11497`, `:11511-11532`, `:20883-20925`, `:21871`, `:21897`).
  - The invoice half of `#holdRefusal`, and `#refuseHeldInvoice` (`:3508-3512`, `:7236-7240`).
  - The dialog's `invoiceReread` and Try again (`widgets/bill-pay-dialog.ts:279`, `:920`, `:948`,
    `:1240`, `:1263`, `:1301-1309`).
  - Strings `bill_pay.invoice_unread`, `sale.invoice_unread` and `bill_pay.retry`, in English and
    Spanish.
  - The guide's Try again sentence (`guide/en/table-service.md:173-174`, `es/…:184-186`).
- **Stays.**
  - `definitelyRefused`: it decides whether a refused Counter save puts back the earlier choice
    (`till-app.ts:11492`).
  - `withinLimit` and `#readPayInvoiceOrder` (`:11431-11455`). After a save the box may have
    received, Pay still reads the bill again so its line is right, but it no longer blocks
    payment while it reads.
  - Pay stays busy only in the window whose own save is running, through its existing `busy`.

## Tests, failing first

- **Server, new `invoice-choice-changed.test.ts`.** Cases: cash, hand-keyed, reader on the
  simulator, zero bill, Pay for items, and question 1's two routes. Each reads the bill, changes the
  choice through `setOrderInvoiceChoice`, then pays with the old `shownInvoice`. It expects 409
  `invoice.choice_changed`, with no `bill_payments`, `sales` or drawer row, and the reader never
  asked to charge. Controls: the same request with the current invoice succeeds; a new legal name
  for the same tax number succeeds; a recorded payment's resend is answered as the first was; a
  malformed field is refused `management.request_invalid`.
- **Till.** Each sender's body carries `shownInvoice` (extend `invoice-choice-requests.test.ts`).
  On a refusal, Pay shows the words in English and Spanish, then the line the box holds
  (`till-app-pay-invoice.test.ts`). On the Counter, a full invoice this till saved and another
  till turned back into a receipt: the first payment is refused, the second is sent as a receipt
  and taken.
- **Changed test checks** (second PR only). The cases that pin the hold change, because the box now
  refuses: `till-app-pay-invoice.test.ts:541-1362`, `bill-pay-dialog.invoice.test.ts:92-180` and
  `pay-invoice-hold.test.ts`, whose `definitelyRefused` and `withinLimit` cases stay. Each is
  rewritten to assert the box's refusal, not deleted outright.
- **Guards to run:** `till-api.profile-actions.test.ts` (no new route),
  `scripts/errors-reachable.test.ts`, `scripts/english-only.test.ts` (fixtures say "Example Trading
  SL") and `apps/server/src/till-api.session-person.test.ts`.
  `scripts/alert-codes.test.ts` does not apply: this is not an incident code. The golden huella
  test and `inmutabilidad.test.ts` pass unedited: no fiscal record changes. **No schema change.**

## Two PRs, each leaving `main` working

| PR | What | Size |
| --- | --- | --- |
| A1674a | Box check, till sends `shownInvoice`, words | ~45 server + ~45 till product lines, ~300 test, ~2.5 h |
| A1674b | Cut the hold, its strings and guide sentence | ~−220 product lines, tests rewritten, ~2 h |

Both take the full `/finish-branch` wave with two Codex run-it reviews: they change the payment
contract on the invoice path. **The owner lands both.**

## Questions for the watcher

1. **End meal and unpaid departure** issue the bill's document from the stored choice
   (`meal-end.ts:129`, `unpaid-departure.ts:117`). Today only the hold guards them
   (`till-app.ts:20028`, `:19753`). Recommended: give both the same field and check in A1674a, about
   10 lines, so the whole hold can go.
2. **Same tax number, new legal name or address:** accept, as merges do? Recommended: yes.
   Deferred close compares everything; its check stays as it is.
3. **Optional on the box?** Making the field required breaks the bodies of about 250 server test
   files that post to these routes. Recommended: optional on the box; required in the till's
   TypeScript types; pinned by the till test.
4. **Two PRs?** Recommended: yes, about 4.5 hours in all.
