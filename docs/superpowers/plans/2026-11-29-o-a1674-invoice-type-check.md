# A1674: the box refuses a payment when the bill's invoice type differs from what the till held (lane O)

Queued by the watcher at 17:49 on 29 November; revised after a fresh read the same day. Lines are
`main` at `23ddc26b86`, read, not run. Terms: a **receipt** is the simplified invoice (`F2`); a
**full invoice** (`F1`) names a customer.

## Should this exist?

Yes. #4687's hold (`apps/till/src/state/pay-invoice-hold.ts:48-56`) sees only this till's own
writes. A change from another till moves nothing a payment checks: the save bumps only the bill's
`revision` (`apps/server/src/working-order-invoice.ts:179-192`), which a table payment does not
send (`bill-payments-api.ts:109-131`), as `merge-invoice.ts:114-116` says. Sending the `revision`
instead was rejected: every dish, discount or language edit moves it too.

## Where documents are issued, and from what

- **What is issued.** The bill's row holds the type and customer (`packages/db/src/schema/orders.ts:99-106`).
  There is no customer id: a customer is its tax number, document kind and issuing country, as merges
  compare it (`merge-invoice.ts:6-11`).
- **Payments.** `POST /api/working-orders/:id/payments` (`bill-payments-api.ts:400`) carries cash,
  hand-keyed or other card machine, reader card, zero bill and the Counter's basket. Money goes
  through `beginBillPayment` (`bill-payments.ts:526`), inside the payment's transaction (`:740`). For
  a reader, that is the first transaction, which commits before the reader is asked
  (`bill-reader-payment.ts:183`, `:264`). A zero bill has its own transaction (`bill-payments.ts:279-299`).
  `POST …/item-payments` (`:537`) is Pay for items.
- **Print the bill and unpaid departure** issue the bill's document from the stored choice
  (`meal-end.ts:129`, `unpaid-departure.ts:117`). Today only the hold guards them
  (`till-app.ts:20028`, `:19753`).
- **Till senders**, each through a client method that gains the field:
  - Pay, table or Counter: `takePayment` (`state/pay-for-items.ts:293-306`).
  - The Counter's own buttons: `recordSale` and `pay` (`api/client.ts:241`, `:312`), and Collect
    through `collectOrder` (`till-app.ts:8284`).
  - `closeZeroBillOnReader` (`api/client.ts:295`).
  - The presented bill, Find bill and the table's own whole-bill payment share `#sendWholePayment`
    (`till-app.ts:8849-8877`, called at `:8949`, `:21259`).
  - `endMeal` and `recordUnpaidDeparture` (`api/floor-api.ts:412-419`).
- **Already covered, left alone.** The Counter's basket may send only a receipt, and is refused on a
  full-invoice bill (`till-sale.ts:178-185`, `bill-payments.ts:377`, `:385`). Close as deferred
  payment compares the whole choice (`deferred-close.ts:150-151`).
- **Not touched, and not guarded by the hold either.** These issue from the stored choice and show no
  invoice; the cut changes nothing for them:
  - keeping an overpayment as a tip (`bill-overpaid.ts:137`);
  - splitting a table (`till-table-routes.ts:545`);
  - saving a draft (`till-draft-routes.ts:172`);
  - finishing a refund (`bill-refunds.ts:319`);
  - close of day (`close-of-day.ts:132`).

## Task 1: the box's check, and what the till sends

1. **What the till sends.** Field `shownInvoice`: `null` for a receipt, or
   `{ taxId, identifierType?, identifierCountryCode? }` (`InvoiceIdentity`, `api/floor-api.ts:114-118`).
   The rule is **the choice this till holds for the bill**: its in-memory choice first, then the
   stored one as last read. That is exactly what Pay draws (`state/pay-invoice-choice.ts:94-96`).
   - **One function both read.** `payInvoiceChoiceFor` and the senders call one new
     `heldInvoiceOf`, so Pay cannot draw one thing and send another. This matters after a Counter
     full-invoice save from Pay: the in-memory choice holds the full invoice (`till-app.ts:11474`),
     while the stored copy stays a receipt until a reload. Only Receipt instead updates it (`:11522`).
   - **When Pay hides the line** (`:87-92`: a printed bill, or full invoices switched off), the till
     still sends the stored choice, never an assumed receipt. So a printed full-invoice bill
     matches. Skipping the check there would leave Print the bill, departure and the table's
     payments unguarded, since none of them draws the line.
   - **Find bill's row** holds no invoice (`api/find-bill-types.ts:35-56`). It gains `invoiceType`
     and the customer identity from `find-bill-bills.ts:197-200`.
   - The key is required in every client method's TypeScript type.
2. **Different** means another type, or another tax number, document kind or country. The same tax
   number with a new legal name or address is the same customer, as for merges (`merge-invoice.ts:6`).
3. **The check.** New `refuseChangedInvoice(tx, billId, shown)` in `merge-invoice.ts`, reusing
   `identityOf` and `sameIdentity` (`:78-94`). It refuses `invoice.choice_changed`
   `{ workingOrderId }`, 409, beside `invoice.choice_locked` (`errors.ts:625`,
   `till-api-errors.ts:106`). It runs after each path's resend lookup and before anything is
   written:
   - in `beginBillPayment`, after the basket save and before `checkBillPayable`
     (`bill-payments.ts:550-597`);
   - in `closeZeroBill` (`:296-299`);
   - in Pay for items, against the source bill, before the move (`pay-for-items.ts:521-523`);
   - in `endMeal` (inside its command, `meal-end.ts:76-86`) and in `recordUnpaidDeparture`.

   An absent field is not compared, and the parser says so (question 2). The field enters both
   payment retry fingerprints, which copy the whole request (`bill-payment-fingerprint.ts:14`,
   `pay-for-items.ts:334`). That is harmless, because a resend repeats its first body
   (`api/client.ts:526-530`). End meal names its fingerprint fields (`meal-end.ts:81`), and the field
   is added there.
4. **A reader card's start and its settle.** No invoice change can land between them on the bill
   being paid, because the save refuses while a card payment is pending there
   (`working-order-invoice.ts:125-129`). **Pay for items by reader is the exception.** The pending
   payment sits on the new bill, so the source bill's invoice can still change while the card is
   out (`working-order-edit-state.ts:273-283`). The new bill issues a receipt whatever happens
   (`working-order-open.ts:273`, `bill-actions.ts:385-387`). The source is not issued by that
   payment (`pay-for-items.ts:296-300`).
5. **Words** (`i18n/codes.ts`), one neutral message for every path, in the sibling's "invoice type"
   (`codes.ts:452-455`):
   - EN: "This bill's invoice type has changed, so nothing was taken or printed. Check its invoice
     type and try again."
   - ES: "El tipo de factura de esta cuenta ha cambiado, así que no se ha cobrado ni impreso nada.
     Revisa su tipo de factura y vuelve a intentarlo."
6. **Reload.**
   - **Pay** already reads the bill or the Counter order again after a refusal
     (`till-app.ts:22760-22779`, `:21811-21823`).
   - **The Counter** needs one more step: on this code the till drops its in-memory choice for the
     order first. Without that, the choice would still win over the reloaded one, and every payment
     would be refused again.
   - **The other paths** (presented sheet, table payment, Find bill, End meal, departure) are assumed
     to read the bill again on a refusal. Their tests check it, and where one does not, it is added.

## Task 2: cut the hold

- **Goes.**
  - `PayInvoiceHold`, `HoldTurn`, `withHold` and `payHoldShown` (`pay-invoice-hold.ts:22-131`).
  - The `invoiceHold` field (`state/table-pay-quote.ts:42`).
  - `payBlocked`, which becomes `open.busy` at `till-app.ts:11502`, `:11630`, `:22262`, `:22274`,
    `:22295` and `:22377`.
  - `#payHold` (`:3684-3688`, `:11262`, `:11284-11285`, `:21871`, `:21897`).
  - The hold's half of `#holdRefusal`, and `#refuseHeldInvoice` (`:3508-3512`, `:7236-7240`).
  - The dialog's `invoiceReread` and its Try again (`widgets/bill-pay-dialog.ts:279`, `:920`,
    `:948`, `:1240`, `:1263`, `:1301-1309`).
  - The strings `bill_pay.invoice_unread`, `sale.invoice_unread` and `bill_pay.retry`, in English and
    Spanish.
  - The guide's Try again sentence (`guide/en/table-service.md:173-174`, `es/…:184-186`).
- **Replacement reads again.** `#readPayInvoiceOrder` (`:11431-11455`) loses its only caller, the
  hold (`:3687`). It is called directly instead, after a save that answered or may have reached the
  box:
  - in `#saveBillInvoiceChoice`, in place of `#payHold.end` (`:20906-20907`, `:20925`);
  - in `#saveCounterPayInvoice` (`:11497`);
  - in `#onPayReceiptInstead` (`:11532`).

  Each first sets the Pay window `busy: true` and clears it when the read ends. Today the hold's
  `writing` state is what makes Pay busy (`pay-invoice-hold.ts:33`), and `#onPayReceiptInstead`
  sets no busy of its own (`till-app.ts:11510`). A failed read leaves Pay on what it last read,
  and the box refuses if that is wrong.
- **Stays.** `definitelyRefused` (`till-app.ts:11492`) and `withinLimit`.

## Tests, failing first

- **Server, new `invoice-choice-changed.test.ts`.** Cases:
  - cash, hand-keyed, reader on the simulator, zero bill;
  - Pay for items, in cash and by reader;
  - End meal and departure.

  Each changes the choice through `setOrderInvoiceChoice`, then sends the old `shownInvoice`. It
  expects 409 `invoice.choice_changed`, no `bill_payments`, `sales` or drawer row, and the reader
  never asked to charge. Controls:
  - the current invoice is taken;
  - a new legal name for the same tax number is taken;
  - a recorded payment's resend is answered as the first was;
  - a malformed field is refused `management.request_invalid`.
- **Till** (`till-app-pay-invoice.test.ts`):
  - Each case Pay draws is taken the first time: a full invoice saved from Pay, then paid, on the
    Counter and on a table; a printed full-invoice bill paid.
  - Each path the hold guarded, refused by the box (Pay, presented sheet, table payment, Find
    bill, End meal, departure): it shows the words in both languages and then the bill as the box
    holds it.
  - On the Counter, a full invoice another till turned back into a receipt: the first payment is
    refused, the second goes as a receipt.
- **Changed test checks** (task 2). The hold's cases change, because the box now refuses:
  `till-app-pay-invoice.test.ts:541-1362`, `bill-pay-dialog.invoice.test.ts:92-180`, and
  `pay-invoice-hold.test.ts`, whose `definitelyRefused` and `withinLimit` cases stay. Each one is
  rewritten to assert the box's refusal or the replacement read, not deleted.
- **Guards:**
  - `till-api.profile-actions.test.ts` (no new route);
  - `till-api.session-person.test.ts`;
  - `scripts/errors-reachable.test.ts`;
  - `scripts/english-only.test.ts`, with fixtures named "Example Trading SL".

  Not relevant: `alert-codes`, as this is not an incident code. The golden huella test and
  `inmutabilidad.test.ts` pass unedited. **No schema change.**

## One PR, two implementer tasks

One PR, A1674, as the item asks: the cut is safe only because the check covers every path the hold
did. Task 1 is about 60 server and 60 till product lines plus about 350 test lines, roughly 3 hours.
Task 2 removes about 200 product lines and rewrites the hold's tests, roughly 2 hours. It takes the
full `/finish-branch` wave with two Codex run-it reviews. **The owner lands it.**

## The watcher's answers (cleared 29 November, 23:05)

1. **Pay for items under a full invoice:** in items mode Pay hides the full-invoice line and shows
   one line saying the items get a receipt of their own. The check still compares the source bill.
   This is part of task 1.
2. **An absent field** is not compared on the box; the till's types require it and its tests pin it.

## Questions the watcher answered

1. **Pay for items under a full invoice.** Pay draws the full-invoice line in items mode
   (`widgets/bill-pay-dialog.ts:1240` hides it only for paying by shares), but the items' new bill is
   always a receipt. Recommended: hide the line in items mode and show one line saying the items get
   a receipt of their own. The check still compares the source bill.
2. **An absent field on the box.** Making it required breaks the request bodies of about 250
   server test files. Recommended: an absent field is not compared; it is required in the till's
   types; the till tests pin it.
