# ADVISER-ADVANCES piece 1b: an advance as a full invoice (refreshed against main)
> **20 December 2026 · A2109.** The [owner’s later decision](../../backlog/fiscal.md#a447-a-part-payment-whose-payer-wants-a-receipt-is-an-advance)
> supersedes the bill advance examples below. The line reads “Payment on account” in English
> and «Pago a cuenta» in Spanish. Where required, the filing description is «Pago a cuenta».

Status: CLEARED by the watcher 2026-12-02 20:50 with four changes, written in below (decision 1:
(b), PR B queued after #4984; no paper for an emailed or A4 advance; the €3,500 case in A1; the
bill's delivery found through `bill_advances.working_order_id`). Nothing built.
2026-12-05: PR B built on `feat/advance-full-invoice-pr-b`; the watcher's 18:06 and 21:15 wording
decisions and 00:02 withdrawal of decision 4 are in the PR B section.

Read against `origin/main` = `fcb8ad9ec1` and open PR #4984 at `ff0901028f`. Words used: an
**advance** is a part payment whose payer wants their own receipt, issued as its own sale with one
line «Pago a cuenta — consumo en mesa 7» and linked to its bill in `bill_advances`; the **rest's
invoice** is the bill's own invoice, which lists the dishes and takes each advance off. A **ticket**
is a simplified invoice (AEAT type F2, no customer); a **full invoice** is an F1 naming a customer.
A **record** is what Waitron files with AEAT. A **reader card** is a card payment taken on a
connected card reader, which stays pending until the reader answers.

## The ask

Old plan `docs/superpowers/plans/2026-11-19-adviser-advances.md:1448-1472`: «A full-invoice advance
is an F1 to the customer the payer names, in the live `full` series, same wording and rate, printed
on A4 or emailed as the payer chooses (through `reserveInvoiceDelivery`). The rest's invoice takes
it off as in piece 1, whatever its own kind, and prints its number … **Correct invoice** on it files
an R1 (piece 3).» And `:246-248`: «After **Yes**, staff choose **Ticket** or **Full invoice**; a
full invoice needs the customer's details, filled in with the bill's customer when the bill is set
for one.» Queue: `~/waitron-campaign-l/queue.md:43`.

## What staff can do after

**PR A:** on a bill set for a full invoice, a guest who pays part and wants their own receipt gets a
full invoice for that amount, to the bill's customer and sent the way the bill's invoice is set to
be sent (printed or emailed); today the till does not ask there. **PR B** adds: staff choose
**Ticket** or **Full invoice** for that payer, naming any customer.

## Decisions

Owner answers relied on (`~/waitron-campaign-l/archive/questions-to-2026-11-21.md`):

- **D3** (`:310`): "Full invoice to the company", recorded as "The advance is a full invoice naming
  the bill's customer". This is PR A exactly.
- **20:30 Q2** (`:378`): "The advance is a receipt or an invoice by itself … most people want
  receipts but one wants an invoice": each document "a ticket or a full invoice as its payer wants".
  This is what PR B adds.
- **20:57** (`:430`): a receipt or invoice for every sale; never rely on a payment slip.
- Adviser Q1 (old plan `:502-506`) still open as far as I read: built as allowed. Main already
  mixes kinds: the invoice-choice lock ignores advances (`apps/server/src/working-order-invoice.ts:162-176`).

**Decision 1, for the watcher: which version.** Three options:

- **(a) PR A only, about 70 product lines, no database change.** A bill's invoice choice cannot
  change while a card payment on it is pending: `setOrderInvoiceChoice` →
  `readChoiceChangeableOrder` (`working-order-invoice.ts:159`, `:130-134`) → `refusePaymentInFlight`
  / `refusePendingPartPayment` (`apps/server/src/working-order-edit-state.ts:261-290`). So
  `issueAdvance` can call `selectOrderInvoice(tx, deps.backend, cfg, billId, applied)`
  (`packages/orders-sales/src/invoice-selection.ts:113-175`; `cfg` carries `simplifiedInvoiceLimit`,
  `apps/server/src/trading-context.ts:5`, `:30`) when it issues, even at a reader card's completion,
  and take the bill's customer, series and address, and the bill's saved delivery. Left out:
  example 7 (a full invoice to Acme on a bill set for a ticket; #4954's **Make it a full invoice**
  covers it with three records: ticket, credit, F1, `packages/core/src/record-reissue.ts:43-59`), a
  ticket for one payer on a full-invoice bill, and a full invoice to another customer there.
- **(b) PR A, then PR B** (the payer names any customer; the database change below).
- **(c) One PR with everything.**

**Chosen (watcher 2026-12-02 20:50): (b). PR A now; PR B queued to follow #4984, since the owner
asked for it in 20:30 Q2 and the old plan's `:246-248` include it. Re-check PR B's tasks against
#4984 as it lands; they are sketches.** The recommendation was: PR A delivers D3 as recorded,
with no database change and no customer screen in Pay, and #4954 already gives a ticket-bill payer a
full invoice. PR B's extra cases (a different customer, or a ticket, on a full-invoice bill) are
built only if the owner wants them. One PR saves nothing: PR A's server change is what PR B
extends.

Smaller decisions, each with a recommended default:

2. **Sending (PR B).** Main lets a full invoice print on a chosen receipt printer, A4, or email
   (`apps/server/src/invoice-choice-delivery.ts:46-83`). Recommended: the same three, honoured
   through the generalised lookup in task A1. PR A uses the bill's saved choice.
3. **A ticket advance over €3,000 (PR B only).** A full-invoice bill has no ceiling
   (`apps/server/src/stored-order-lines.ts:324`), and a ticket over €3,000 is refused by
   `selectOrderInvoice` (`invoice-selection.ts:132-133`) and `recordSale`
   (`packages/core/src/record-sale.ts:217-222`), on a reader card only after the card is charged
   (`bill-payment-settlement.ts:677-678`). Recommended: refuse before any payment row, beside
   `checkCoveringPayment` (`apps/server/src/bill-payments.ts:660-662`, after the amount is fixed by
   `confirmAllocation` at `:651-659`), with the existing `sale.total_exceeds_simplified_limit`.
   `checkBillPayable` (`:463-476`) has no amount, so it cannot go there.
4. **A pending reader card that ends up paying the bill off.** If, while it waits, another payment
   pays exactly the rest, the card pays the bill off on completion and is part of the rest's
   invoice (`bill-payment-settlement.ts:134-142`, `:151-160`), so no advance names the customer.
   Recommended: accept as rare. (Withdrawn by the watcher 2026-12-05 00:02: built in PR B. Such a
   card gets its advance first, and the rest's invoice takes it off, unless it paid the bill off
   with the money the bill had received when the card was taken: `issueAdvanceIfOwed` in
   `bill-payment-settlement.ts`, cases in `advance-card-completes-bill.test.ts`.)
5. **Wording.** "Yes, a separate receipt. The final receipt deducts this payment."
   (`apps/till/src/i18n/strings.ts:2592`, es `:5685`) and "Own receipt sent to {printer}" (`:2646`)
   are wrong for a full invoice or an email. Recommended: "receipt" becomes "receipt or invoice"
   where the bill is set for a full invoice; the after-payment line says how it was sent.

**PR B CHANGES THE DATABASE; PR A does not.** The old plan's "Adds: nothing to the database"
(`:1451`) is wrong for PR B: a reader card's advance is issued later from the stored payment row
(`bill-payment-settlement.ts:652-678`), which today stores only `own_receipt`
(`packages/db/src/schema/bill-payments.ts:72-73`). PR B adds eight nullable columns to
`bill_payments` copying `working_orders`' names (`packages/db/src/schema/orders.ts:103-112`), the
eight fields of #4984's `InvoiceChoiceColumns`: `invoice_type`, six `recipient_*` and
`invoice_delivery`. `invoice_type` is required for an own receipt: `F1` with a customer, `F2`
without one (the watcher's 13:52 decision, under PR B below). Rules, by trigger as `working_orders`
has (`packages/db/triggers/core.sql:688-718`): customer columns all set or all empty; set only with
`own_receipt = 1`; the identifier type in the same list and its country two capital letters, both or
neither; a tax number that is not blank. The guard trigger at `core.sql:94` keeps them unchanged.
Test venues are reset. As built, PR B also adds `received_after_row`: the highest `rowid` of
`bill_payments` when a reader card becomes received. `completeBillPayment` writes it in that move, and the guard trigger refuses any
later change.
`issueAdvanceIfOwed` compares it with the own-receipt payment's `rowid` to tell which payments were
received before that payment was written, so the answer does not depend on the box's clock.

## Depends on

PR A does not depend on #4984: its till edit removes lines from `till-app.ts`. **PR B depends on
#4984** for `invoiceChoiceColumns` (`working-order-invoice.ts` on that branch), `parseItemsInvoice`
(`pay-for-items-invoice.ts`), the email read `invoiceEmailAvailableFor` and the per-payment till
choice `PayItemsInvoiceFlow` (`apps/till/src/screens/pay-items-invoice.ts`), and because it edits the
same files. `till-app.ts` fails the size guard on main (the fresh read ran it: 25,160 lines against
25,146, `scripts/product-file-size-limits.json:38`); on #4984's branch it is 25,144 (`wc -l`). No
task adds net lines to it. (PR B added 9.)

## Tasks

### PR A

**A1. The box issues the advance as the bill's full invoice (server).**
- [ ] Failing tests, new `apps/server/src/advance-full-invoice-at-payment.test.ts`, fixtures from
  `testing/advance-bills.ts`, records via `filedKindsBySale` (`packages/fiscal-verifactu/test/invoice-records.ts`):
  - On a €120 bill set for a full invoice to Acme, €30 cash with own receipt: the advance sale names
    Acme, its series' purpose is `full`, breakdown 10% 27.27 / 2.73, record F1. Replaces the pinned
    refusal `apps/server/src/bill-advances.test.ts:536-568`.
  - The bill staged for email: one `invoice_deliveries` row (email, original) and no receipt print
    job, as `close-of-day.test.ts:365` asserts for a bill.
  - A €3,500 full-invoice advance on a €4,000 bill set for a full invoice is issued (no €3,000
    ceiling; moved here from B1b, since PR A makes it reachable).
  - A reader card with the bill staged for an A4 printer switched off before the card completes:
    the payment completes and the F1 is issued, as `close-of-day.test.ts:420`.
  - A bill staged for a chosen receipt printer: the advance prints there.
  - **Give money back** on it files an R1 naming Acme in the `full_corrective` series
    (`packages/core/src/record-correction.ts:290-298`); then paying the rest takes off the advance
    less the R1 (`correctivesOf` in `readBillAdvances`, `bill-advances.ts:310-316`).
- [ ] Implement: in `issueAdvance` (`bill-advances.ts:168-188`) take series, customer and address from
  `selectOrderInvoice` in place of `:172-174`; let `usedSaleInvoiceDelivery`
  (`apps/server/src/staged-invoice-printer.ts:116-135`) and `owedSales`
  (`apps/server/src/owed-receipts.ts:253-257`) also find the delivery through
  `bill_advances.working_order_id` (which `issueAdvance` already writes), so `reserveStagedInvoiceDelivery`
  (`invoice-choice-delivery.ts:86-107`: inside `optionalDocument`, `allowInactivePagePrinter: true`,
  so a failed delivery never undoes a completed card) and `saleReceiptLookup` (`:176-183`) serve the
  advance unchanged; call them where `issueAdvance` prints (`:215-220`). When `reserveStagedInvoiceDelivery` returns
  true, `issueAdvance` does not queue the paper original: `enqueueOriginalReceipt`
  (`apps/server/src/receipt-print.ts:779-830`) queues paper for a full invoice whatever its
  delivery, and the bill's own path escapes only because `enqueueSaleReceipt` reserves the delivery
  and `stillOwed` then skips it. The email test's "no receipt print job" assertion proves it. Delete
  `refuseFullInvoiceAdvance` (`bill-payment-settlement.ts:122-133`, called at
  `bill-payments.ts:471-472`) and `advance.full_invoice_unsupported` (`apps/server/src/errors.ts:890`,
  `till-api-errors.ts:224`, `apps/till/src/i18n/codes.ts:737-740`, `codes.test.ts:1752-1755`).
- [ ] Run `pnpm --filter @waitron/server exec vitest run src/advance-full-invoice-at-payment.test.ts src/bill-advances.test.ts src/owed-receipts.test.ts`,
  then `src/advance-*.test.ts src/bill-payments*.test.ts`, and unedited
  `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts src/inmutabilidad.test.ts`
  (a failure there stops for the owner). Commit with `-s`.

**A2. The till asks on a full-invoice bill (till, guides).**
- [ ] Failing tests in `apps/till/src/widgets/bill-pay-dialog.test.ts`: on a bill set for a full
  invoice the question is asked and **Yes** sends `ownReceipt: true`; Refund on the advance opens its
  full invoice (`till-app.ts:22895-22903`); the after-payment line says "emailed" for an email.
- [ ] Implement `#ownReceiptOffered` (`till-app.ts:11045-11054`) as `printed !== true` alone; the
  wording of decision 5 (`strings.ts:2591-2593`, `:2646-2649`, Spanish `:5684-5686`, `:5738-5741`;
  `widgets/part-paid.ts:40`); the guides' `#pay-window`
  (`apps/server/src/guide/en/table-service.md:1330-1335`, `es/table-service.md:1425`).
- [ ] Run `pnpm --filter @waitron/till exec vitest run src/widgets/bill-pay-dialog.test.ts src/i18n/codes.test.ts`,
  the server's `src/guide-content.test.ts` and root `scripts/guide-links.test.ts`; commit;
  `/finish-branch` (fiscal: the owner lands it).

### PR B (queued after #4984)

**Watcher decisions of 2026-12-04, during B1a.**

- 13:05: "copy the bill's customer and delivery into the payment row at request time when own
  receipt is asked and no invoice is named, and issue the advance from the row alone. Keep a test
  showing the copied choice matches the bill's at that moment and that the bill's choice cannot
  change while the card is pending (`refusePendingPartPayment`)." Built in B1a-2
  (`bill-payment-own-invoice.test.ts`); the advance reading the row is B1b.
- 13:05, change 2: "Approved: use the till's existing invoice line (`widgets/pay-invoice-line.ts`,
  "Receipt instead" / "Full invoice instead"), not a new radio. That is what the owner asked for on
  2 Dec: "reuse whatever the till already does"." Applied in B2a.
- 13:52: "an eighth column `invoice_type` ('F1'/'F2'), required when own receipt is asked, so a
  path that forgets is refused by the database rather than filing a ticket … Keep it consistent
  with the stored customer: F1 needs a customer, and the copy from the bill at request time … writes
  the type too. Add a test where an own-receipt row without `invoice_type` is refused." Built in
  B1a-2: `bill_payments_invoice_choice_insert` refuses an own receipt whose type is not `F1` with a
  customer or `F2` without one, and a type on a payment without its own receipt; the guard trigger
  keeps it unchanged.
- 18:06 (a): "once Yes can lead to a full invoice, the question and the Yes use PR A's "receipt or
  invoice" words on every bill (`bill_pay.own_invoice`, `bill_pay.own_invoice_yes`) … The No keeps
  the word for what the bill is set to: "No, include it on the final receipt" on a ticket bill,
  "…final invoice" on an invoice bill."
- 21:15 (b): "one new Yes for a receipt bill, "Yes, their own receipt or invoice. The final receipt
  deducts this payment." / "Sí, su propio ticket o factura. El ticket final descuenta este pago.""
  (`bill_pay.own_invoice_yes_final_receipt`).
- 2026-12-05 00:02: "Fix it in PR B. … "accept as rare" is withdrawn (it was my clearance, not the
  owner's). When the completing card payment carries an own receipt, issue its advance first, then
  the bill's invoice net of advances" (decision 4).
- 2026-12-05 09:25, after the rebase onto main's #5188 (on a table's **An amount** a switch takes
  the question's place; with it on, Pay after the keypad shows the payer's line alone): "Use
  "Their own receipt or invoice for €X" / "Su propio ticket o factura por X €"" for the switch.
- 2026-12-05, review wave (cleared by the watcher at 11:17, (a)): on An amount, a payer's Receipt instead
  held from a smaller amount gives way, while the payment is over the simplified-invoice limit, to
  the bill's own full invoice; the payment carries no invoice of its own, and back under the limit
  the receipt holds again.
- 2026-12-05 12:24, the owner, relayed by the watcher: "replace it with a black|white toggle saying
  "Part payment" or "Separate receipt", defaulting to part payment". The switch became the shared
  two-option control: **Part payment** (the switch off) | **Separate receipt** (on), with no line
  under it. Spanish proposed in #5208: "Pago parcial" | "Ticket propio".

- **B1a. Store the choice.** Columns and triggers above; `bill-payment-types.ts:72-73`; parse an
  `invoice` in `bill-payments-api.ts:162-165` as `parseItemsInvoice` does, refused unless
  `ownReceipt: true`; check it with `checkedInvoiceRecipient` (`invoice-selection.ts:45-79`) and
  `invoiceChoiceColumns` before any card; read email availability outside the write lock with
  `invoiceEmailAvailableFor(deps.db, …)`, as #4984's `pay-for-items.ts:693-697` does; store at
  `bill-payments.ts:684`; add to the retry shape (`bill-payment-fingerprint.ts:25`); decision 3's
  refusal. Tests: `packages/db/src/schema/bill-payments.test.ts` (rules, unchangeable, beside
  `:682`); a retry with another choice is another request; €3,500 ticket refused with no row.
- **B1b. Issue from the payment row's choice alone** (13:05 change 1): example 7 (Acme on a ticket
  bill, 272.73 / 27.27, the rest a ticket naming the F1's number); the payment's email; a reader card
  keeps the choice through `settlePendingBillPayments`; the A4-off case again. An owed advance's paper
  original follows the stored `invoice_delivery`, not the bill's current one: since PR A it reads
  the bill's (`saleReceiptLookup` through `bill_advances.working_order_id`), so after the bill's
  choice moves to another receipt printer, the reprint goes there (found in PR A's run-it review).
- **B2a. The choice in Pay:** after **Yes**, the till's existing invoice line
  (`apps/till/src/widgets/pay-invoice-line.ts`, **Full invoice instead** / **Receipt instead**) for
  that payment, as Pay for items uses it (13:05 change 2), not a new radio or hand-made control;
  customer screen through a per-payment flow generalised from `PayItemsInvoiceFlow`, filled with the
  bill's customer; in a new file, since `bill-pay-dialog.ts` is at 2,498 of 2,500 (`:41` of the
  limits file). Tests: API-client spy on the request; new `till-app-advance-full-invoice.test.ts`.
- **B2b.** Resends keep the choice (`apps/till/src/state/share-run.ts:71-100`); wording; guides; axe
  in both themes (`bill-pay-dialog.a11y.test.ts`).

## What needs no change (read, not run)

The rest's record subtracts any advance's own breakdown and correctives, whatever its kind
(`bill-advances.ts:268-395`, `:457-462`). Find a bill joins `bill_advances` (`find-bill-transactions.ts:52`)
and labels a sale with a customer a full invoice (`:99`). The accountant export prints F1 as F1
(`accountant-export.ts:208-240`, `:337-340`); the day's figures leave advances out by
`bill_advances` alone (`daily-sales-figures.ts:46`). **Make it a full invoice** refuses any sale with
a customer or a non-ticket series (`record-reissue.ts:229-236`, `not_simplified`).

## Size

- **PR A:** about 70 product lines (server 45, till and wording 15, guides 10) and 250 test lines;
  no generated files.
- **PR B:** about 300 product lines and 400 test lines, plus the rebuilt starting migration: #3890
  changed 5 generated files (`git show --stat ff01506dc8`: baseline SQL, snapshot, journal, manifest,
  epoch) for a whole new table; eight columns and their triggers should be about 90-150 generated
  lines.

Estimated per change site against the nearest code doing the same job: `issueAdvance` is 132 lines
(`bill-advances.ts:91-222`); #4984's per-payment till flow is 178 + 45 lines and its server choice
149.

## How I checked

Read only: the old plan's decisions, example 7, Q1 and piece 1b; the files and lines cited at
`origin/main` through `git show` / `git grep`; #4984's diff and `gh pr view 4984`; #4954's commit;
the archived owner answers. Then a fresh reader's thirteen findings, each checked against the lines
cited here before writing; the size-guard run on `till-app.ts` is the fresh reader's, not mine. No
test or build was run; nothing in the repository was changed.
