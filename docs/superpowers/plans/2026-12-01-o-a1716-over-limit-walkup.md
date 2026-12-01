# A1716: an over-limit walk-up can be sold at the Counter (lane O)

## Owner's change, 2026-12-01 09:32: the refusal comes at Pay

Owner, 2026-12-01 09:32, recorded in `~/waitron-campaign-shared/desk/done/20261201-0610-O-4842-land.md`
under "Answer": "The refusal to come before paying rather than before adding an item". Everything
below this section is the earlier round's plan, built around refusing at add time; where it
disagrees with this section, this section holds.

**Should this exist?** Yes: staff build a walk-up basket over the limit like any other, and are
stopped only when they pay. Simplest version: the Counter stops refusing at add time; Pay already
asks. The branch today: 24 files, +1,716 −39, none generated (`git diff --stat a78bd505f3`).

**What the till does now.** A throwaway browser test (deleted) unset the Counter store's limit to
stand in for the change: 5 passed. The rest is read, not run, except where it says ran.
- Only the Counter refuses at add time: `till-app.ts:10535` gives the limit to `#store` alone, and
  `#passesLimit` (`working-order.ts:381`, called at `:644 :676 :704 :767 :816`) refuses any add,
  quantity, extras or custom item past it, on any basket, until Full invoice is chosen. Table
  drafts (`till-app.ts:12933`) never get it. Control: a €30 tap over €20 on an empty basket adds
  nothing. Empty-only would get stuck: a basket past the limit refuses every increase
  (`working-order.test.ts:2024`, ran: passed).
- Pay already asks: `#askInvoiceRecipientForLargeBill` (`till-app.ts:6201`, since A231 #1256; called
  at `:21667 :6302 :6530`) opens the customer form and parks nothing
  (`till-app-counter-payment-window.test.ts:173`, ran: passed). Probe: the dish goes in; Pay opens
  the form; Use full invoice returns to the Counter; Pay again parks once with the customer and
  opens the Pay window. The same with a €5 item already in.
- Send and Hold do not ask: each parked, the box refused, and the banner said "This would take the
  order over €20.00, … Choose Full invoice, or remove items." with no button of its own.

**The change.** (1) Stop giving the Counter store the limit (`till-app.ts:10535`) and delete the
store code that becomes unreachable: `#limit`, `#fullInvoiceOrderId`, `allowFullInvoiceFor` and its
calls (`till-app.ts:11268 :20961`), `#passesLimit` and its five calls, the over-limit
`BasketRefusal`, and its branches in the refused handler (`till-app.ts:1850-1864`) and the custom
item window (`till-counter-screen.ts:487-497`). The box stays the backstop
(`working-order-open.ts:321`, `working-order-line-edits.ts:797`); no server change. (2) Pay, Send
and Hold on a Counter basket over the limit with no full-invoice choice show a refusal and save
nothing: EN "This order is over {amount}, the limit for a simplified invoice. Choose Full invoice,
or remove items." ES "Este pedido supera {amount}, el límite de una factura simplificada. Elige
Factura completa o quita artículos." (`sale.order_over_simplified_limit`, replacing
`sale.over_simplified_limit_empty`). With full invoices on it carries the banner's **Full invoice**
button, which opens the customer form; after **Use full invoice** staff are back on the Counter and
press **Pay** again. (3) Goes from this branch: the phone-menu listener and `customItemFullInvoice`
(`till-counter-screen.ts`), the custom item window's button, and `overLimitError` (replaced by
`overLimitRefusal`). Stays: the banner button, `withoutOverLimit`, the server park change,
`OverLimitChoice` (the park carrying the customer, the save before a saved basket's update, the
lost answers), their tests and the end-to-end case.

**Tests.** Failing first, in `till-app-over-limit-walkup.test.ts`: (a) a €30 tap on an empty basket
adds one line; Pay shows the refusal with Full invoice and parks nothing; Full invoice, the form,
Use full invoice, Pay again: one park with the customer, Pay window open; (b) the same with a €5
item already in; (c) a custom item over the limit goes in (`till-app-counter-custom-item.test.ts`);
(d) Hold and Send over the limit show the refusal and save nothing; (e) with full invoices off the
item goes in and Pay shows the refusal without a button, saving nothing. Rewritten to start from
Pay's refusal: the Spanish case, Back (nothing parked) and the two lost-answer cases. Deleted:
both phone cases, "old words, no button", the custom item file's two new cases, and the
`overLimitError` cases. Earlier tests of the add-time refusal go with the code,
or become "goes in, Pay asks": `working-order.test.ts` (the limit cases, `:780 :2337 :2346`),
`working-order.line-details.test.ts:189`, `basket.test.ts:1143`, `basket.line-details.test.ts:400`,
`draft-sync.test.ts:1682`, `till-app-boot-and-counter.test.ts:2331 :2347 :2363 :2414 :2480`,
`till-app-counter-custom-item.test.ts:387`.

**Size (estimate).** Till product about −150 lines against the branch (about +165 −70 against
main); server unchanged; tests about −300. `till-app.ts` is 25,201 lines (`wc -l`, cap 25,250) and
loses about 10. Pictures: the banner shots go; new ones show the dish in and Pay's form.

**Questions for the watcher** (cleared at 12:23: Q1 the refusal at Pay with Full invoice, as built;
Q2 press Pay again; Q3 yes, Send and Hold refuse too; Q4 every Counter basket; tables unchanged)
1. At Pay, open the form straight away (recommended: Pay does this today, no new words, one tap
   fewer) or first show a refusal with Full invoice, as in the pictures? That needs new words, since
   "would take the order over" is wrong once it is over. EN "This order is over {amount}, the limit
   for a simplified invoice. Choose Full invoice, or remove items." ES "Este pedido supera {amount},
   el límite de una factura simplificada. Elige Factura completa o quita artículos." About +15 lines.
2. After Use full invoice from Pay, go on into the Pay window (about +10 lines), or press Pay again
   as today (recommended)?
3. Send and Hold over the limit with no customer: ask as Pay does (recommended, one line each; the
   till now lets staff build such a basket), or keep the box's refusal?
4. Every Counter basket, not only an empty one (recommended; see above)? Tables: no change.


_2026-12-01, after the finish-branch review: the till no longer guesses which park opened the
order; the box's park answer says `replayed`. The phone menu closes only when the refusal offers
Full invoice, and the button scrolls itself into view. The code and the PR are the current
account; this plan records what was planned._

_Later the same day: the button no longer scrolls (390 px measured); a park takes only a full
invoice (others `management.request_invalid`); a replay of another basket is saved over as an
update; the guide gained one sentence._

**For the reviewer:** check the two probes under "How I know"; that the park takes the customer
in the same transaction that opens the order, so a refused choice writes nothing; and that nothing
here changes a record, the chain or the series. Lines are `main` at `af00fb9efe`; the fresh read
(`~/waitron-campaign-o/receipts/a1716-plan-read.md`) rechecked them on `a136193739`, where
`api/client.ts` has moved by 26 lines.

## Should this exist, and the simplest version

Yes, and it is wider than the queue says. Today a Counter sale over the simplified-invoice limit
(the box's `simplifiedInvoiceLimit`, €3,000 in Spain) cannot be paid, sent or held at all:

1. **Empty basket, first item over the limit:** refused, and since #4800 there is no Full invoice
   button to tap (A1697's finding).
2. **Basket already holding items:** staff choose **Full invoice**, the basket then accepts items
   past the limit, but **Pay** is refused by the box with "…Choose Full invoice, or remove items",
   though Full invoice is already chosen. Measured, see probe 2.

One cause: a Counter basket reaches the box without its customer, and the box refuses an
over-limit order that has none (`working-order-open.ts:317`). A basket not yet on the box is
parked (`parkOrder`, `till-app.ts:7785`, `:8825`, `:21640`) and its customer saved afterwards
(`#saveInvoiceChoice`, `:9471`). A basket held and recalled is already on the box, so Pay
(`:21674` on main), Send (`:7795`) and Hold (`:8816`) first update it (`#syncIfDirty`, `PUT
/api/working-orders/:id`), and the box refuses that update while it still holds a simplified
invoice (`working-order-line-edits.ts:797`); tapping Full invoice on such a basket only stores
the choice in the till (about `:20947`). The fix covers both: the park carries the customer, and an
over-limit update of a saved basket saves the held choice first (see Till change).

**Simplest version (recommended, question 1):** for case 1, the refusal carries a **Full invoice**
button; it opens the customer form; after **Use full invoice** staff tap the item again, which the
basket now accepts. The till remembers nothing about the refused item, so the three wrong-item
cases the reviewers found cannot happen.

A correction to the brief: `createOpenOrder` (`working-order-open.ts:112`) does accept a customer
(`:137-163`, `:317-319`), but no product code passes one today; only tests do
(`invoice-recipient-flow.e2e.test.ts:121`). Bill moves use `merge-invoice.ts`. It does not save
how the invoice is sent, which `setOrderInvoiceChoice` does (`working-order-invoice.ts:176-199`),
so the park saves that too.

## What staff see

- **Empty basket, first item over the limit:** the existing message (ES `strings.ts:5259`) gains a
  **Full invoice** button, reusing the `invoice.full` text. Tap it: the customer form opens.
  **Use full invoice**: back on the Counter, message gone; tap the item, it goes in; **Pay** opens
  the Pay screen; paying in full issues the full invoice. **Back** on the form changes nothing.
- **Phone:** the open menu covers the message. The counter screen closes it (`#showMenu(false)`,
  private to `till-counter-screen.ts:669`) by listening for its `store`'s `refused` event itself,
  which keeps those lines out of `till-app.ts`, and scrolls the message into view.
- **Basket already holding items, held or not:** the same screens as today. Pay, Send and Hold now
  work.
- **Full invoices off:** cannot happen. The limit and `fullInvoices` come from the same start read
  (`till-app.ts:10526-10529` on main); before it the limit is `null`, so no over-limit refusal is
  shown, and the box always sends `fullInvoices: true` (`till-setup.ts:154`, since #2122). The
  button keeps the cheap `fullInvoices` condition; no test pins the off state.

## Server change

- `POST /api/working-orders` (`till-working-order-routes.ts:67`) takes an optional
  `invoiceChoice: { invoiceType, recipient, delivery? }`, shaped like the invoice-choice route's
  body (`:306-319`).
- `parkOrder` (`working-order-open.ts:323`) hands the choice to `createOpenOrder` inside its
  existing `withTransaction` (`:334`), with `recipientNameMaxLength` from `deps.backend`. In the
  same transaction it reads whether email is available (`deps.invoiceEmailAvailable` takes a `tx`;
  the invoice-choice route opens a transaction of its own for it, `:320-327`), checks the delivery
  with `checkedInvoiceChoiceDelivery` (`invoice-choice-delivery.ts:26`, source `{ kind: "order" }`)
  and saves `invoiceDelivery`. That step goes in a new `apps/server/src/park-invoice-choice.ts`.
- No new error codes: `management.request_invalid` (field `invoiceChoice`/`recipient`),
  `invoice.recipient_invalid`, `invoice_delivery.printer_invalid`,
  `invoice_delivery.email_unavailable`, and `sale.total_exceeds_simplified_limit` for a choice
  without a customer. A park without a choice behaves as today. A re-sent park replays the order
  the first park committed and ignores the new body, customer included (`:349-372`).

## Till change

- `TillApi.parkOrder` (`api/client.ts`) gains `invoiceChoice?`. A new
  `apps/till/src/state/park-invoice-choice.ts` answers `{ invoiceChoice }` only when this till
  holds a Full invoice choice for the basket and the basket's total is over the limit; the three
  park calls spread it in. Below the limit every park is unchanged (question 2).
- **Only the choice the park carried is marked saved.** Capture the choice object before the
  request and set `saved` on that object. A choice replaced since (staff changed the customer after
  a lost answer) stays unsaved, so `#saveInvoiceChoice` sends it, and the box changes one
  full-invoice customer to the other. Marking the current choice instead would file the invoice to
  the replayed customer (read finding 2; read, not run). Trace `#saveInvoiceChoice`'s four callers
  (`:7803`, `:8840`, `:11231`, `:21676`) first.
- **A saved basket over the limit:** where Pay, Send and Hold call `#syncIfDirty`, and the same
  test says the basket is over the limit, save the held choice first with `#saveInvoiceChoice`.
  One call per site; the test lives in the new file. Over the limit the update is refused without
  it, so nothing that works today changes order; below the limit the order stays as it is, and
  Hold's refused-delivery note (`till-app.ts:8838-8846`) is untouched. I chose to close this case
  rather than leave it refused because it is about 10 lines in the same shape as the park.
- The refusal handler (`till-app.ts:1847-1860`) gives `{ overLimit, fullInvoice: true }` when the
  basket is empty and full invoices are on. `counter-error-message.ts:124` draws the button, which
  opens `#askInvoiceRecipientForOrder` (`:6191`). No change to `working-order.ts`.
- `till-app.ts` is 25,192 lines on main, 58 under its cap of 25,250 (`wc -l`). Keep its additions
  under about 30 and put the rest in the new file.

## Tests first, each at the layer that owns it

- **Server** (`simplified-limit.test.ts`, beside `:745`, which stays): an over-limit park with an
  F1 customer opens the order with that customer and delivery. With a simplified choice, no
  customer, a bad customer or a bad printer, it is refused with its code and writes no order. A
  re-sent park replays.
- **End to end**, one case in `invoice-recipient-flow.e2e.test.ts` (no test drives the till against
  a real box): park over the limit with the customer over HTTP, then pay in cash **without a
  basket**, as the Pay window does (`state/pay-for-items.ts:310` → `takeBillPayment`); a payment
  carrying a basket on a full-invoice order is refused `sale.full_invoice_unavailable`. Check one
  F1 sale and one record for that customer (`issued()`, `state()`).
- **Till**, in a new `till-app-over-limit-walkup.test.ts`, with real taps (`userEvent.click`):
  - the empty-basket path through to the Pay screen (one park carrying the choice, no separate
    choice save); after **Use full invoice** the basket is still empty, and one tap then adds
    exactly one line (this pins tap-again: an automatic add fails it); **Back** adds nothing;
  - a park whose answer is lost, the customer changed, then Pay: the box receives an
    invoice-choice save naming the new customer;
  - case 2 through Pay, Send and Hold; hold, recall, Full invoice, add over the limit, Pay;
  - at 390 px, the point at the button's centre is the button;
  - below the limit, the park carries no choice and the separate save still runs.

**Size:** about +100–110 product lines (server about +40, till about +65) and about +370 test
lines. **Fiscal:** no change to records, the chain, the series, the golden huella or inmutabilidad.
Issuing still goes through the existing payment path. The change decides which orders can become
full invoices, and finding 2's case decides whose name a full invoice carries, so it gets the full
finish-branch wave with two Codex reviews, and the owner lands it. **Pictures:** phone (390) and
till (1024), light and dark, English and Spanish: the message with its button, the form, and the
basket after the item goes in. No frame shows this message, so ask lane P for a look. **Guide:**
no change; staff find the button by trying.

## How I know (ran, then deleted)

1. Server, in a throwaway copy of `simplified-limit.test.ts`: `pnpm exec vitest run
   src/a1716-probe.test.ts --reporter=default -t PROBE` gave 3 passed. A park over the limit
   that sends an `invoiceChoice` today gets 409 `sale.total_exceeds_simplified_limit`
   (3000.01 over 3000.00), and no order is written. `createOpenOrder` with an F1 customer opens
   the same basket (`open`, `F1`, tax id saved). Without the customer, the same call is refused.
   The fresh read repeated this and also paid such an order in cash without a basket: one sale
   whose counterparty is the customer, against a null counterparty for a simplified order at the
   limit (`pnpm exec vitest run src/a1716-read-probe.test.ts --reporter=default -t PROBE`, 4
   passed).
2. Till, a throwaway browser test: a €5 item, the basket's **Full invoice** chosen, then a €30
   item over a €20 limit. The basket accepted it (total 35.00). **Pay** sent a park holding only
   `id, lines, label, dining`, with no choice save. Given the box's refusal from probe 1, the Pay
   screen did not open, and the message asked for Full invoice again. 1 passed.
3. The held-and-recalled case: the read ran `simplified-limit.test.ts`'s "a held order's update
   over the limit is refused…" and "saves a held F1 basket above the simplified ceiling…", 2
   passed: the update is refused under a simplified choice and accepted once a full-invoice choice
   is saved. The till side of it is read, not run.

Read, not run: everything else cited above, and the lost-answer sequence in Till change.

## Questions for the watcher

1. Should the refusal's button only choose Full invoice, with staff tapping the item again
   (recommended, and the fresh read agrees: about 50 fewer product lines, no remembered item, none
   of the three wrong-item cases), or add the item by itself, as decided at 23:51? That version
   would hold the item per basket and load in a new `state/over-limit-add.ts`, drop it on any
   change, and costs about +50 product and +120 test lines more.
2. Should the park carry the customer only when the basket is over the limit (recommended: every
   flow that works today stays the same), or on every Full invoice park? Then a refused delivery
   would stop the whole park, where today Hold goes through with a note (`till-app.ts:8838-8846`).
   Either way the till decides from its own total: if the box's total is over but the till's is not
   (after a menu change, say), the old two steps run and are refused as today. Rare.
3. On an empty basket the message still says "…or remove items", with nothing to remove, and does
   not say the item was not added. A one-line variant ("Choose Full invoice, then add the item
   again") needs English and Spanish text. Add it, or keep no new words?
