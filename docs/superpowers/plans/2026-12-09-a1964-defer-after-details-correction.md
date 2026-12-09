# A1964 · Defer payment after a customer's details are corrected on an unpaid full invoice

Lane L. Queued by the owner on 8 December at 21:02 ("Land + queue the gap (Recommended)", desk
`done/20261208-2003-l-a1643-land-5624.md`). The watcher cleared it on 9 December at 11:21 as
option A of §3, not to be put to the owner, with the changes folded in below; the build follows,
test first. File and line pointers are to `main` at 97a032ebbd, before the build.

**Words used here.** A *full invoice* (AEAT code F1) names a business customer and its tax number.
*AEAT* is the Spanish tax agency, and *filing* means sending it a record in Waitron's hash-chained
series, which can never be edited afterwards. Correcting a customer's details files a *corrective
invoice by substitution* (AEAT code R4, type "S"): a new document, numbered in the corrective
series, that restates the whole invoice with the corrected details and moves no money. *Defer
payment* closes a bill as paid later by bank transfer.

## 1. Outcome

Staff can defer payment on a full invoice whose customer details were corrected before anyone paid
it. Example: table 7's €37.00 full invoice to "Harbour Foods" is printed, the guests leave without
paying, and staff correct the name to "Harbour Foods SL". Find a bill still offers **Defer
payment**; pressing it closes the bill, and the paper handed over names Harbour Foods SL.

## 2. Today

- **The correction.** `recordCustomerCorrection` takes a new number in the corrective series and
  stores a document with total 0, pointing at the invoice it restates, naming the corrected
  customer and no bill (`packages/core/src/record-customer-correction.ts:165-190`, read). A probe
  run on this branch's base printed exactly that row beside the original.
- **The refusal.** Defer payment's checks count every corrective that `correctivesOf` finds as
  `deferred_close.ineligible`, reason `correction` (`apps/server/src/deferred-close.ts:281-285`
  and `:339-354`, read). That line dates from 10 November (`git blame`), so it predates #5624.
  Find a bill catches the refusal and offers nothing (`apps/server/src/find-bill-api.ts:33-47`,
  read). The table's Pay window shows the tile from its own state, which has no
  correction check (`apps/till/src/state/deferred-close.ts:123-132`, read), so there the press
  is what fails. **Run:** a temporary test on a left-unpaid table bill showed Find a bill's
  `close` offer before the correction, `null` after it, and a press answered `409
  deferred_close.ineligible`, reason `correction`. A move to another customer is not caught,
  because `correctivesOf` leaves the move's credit out (`packages/db/src/correctives-of.ts:35-36`;
  asserted in `apps/server/src/customer-change-unpaid.test.ts:175-179`). A correction of the
  moved-to invoice is caught (`correctives-of.ts:23-27`, read, not run).
- **What deferring writes.** One `deferred` tender for the whole total on the bill's own invoice
  (`deferred-close.ts:166-180`). On an invoice already issued it issues nothing
  (`:136-137`, `:155-158`). `settleSale` takes no fiscal backend and writes only tenders and a
  settlement (`packages/core/src/settle-sale.ts:42`, `:118`, `:141`). A search for writes of
  `deferred` tenders found no route that records the transfer when it arrives. So neither the
  deferral nor the later payment files anything (read and searched, not run).
- **The paper.** After Defer, the till opens the documents window on the bill's own invoice
  (`readSettledTicket`, `apps/server/src/till-sale.ts:226-247`), or on the new invoice when the
  invoice was moved (`reissuedAs`, `:320-327`; `apps/till/src/screens/till-deferred-close.ts:477-483`).
  The deferred block reads "Deferred payment. Pay by bank transfer to the account below, quoting
  {number}." with the printed document's own number (`apps/server/src/receipt-document.ts:415-421`,
  `packages/country-es/src/receipt-labels.ts:25`). It also prints on a restatement of a deferred
  invoice (`apps/server/src/receipt-deferred-payment.ts:34-57`, tested at
  `receipt-deferred-payment.test.ts:94`). So fixing the refusal alone would hand the guest the
  original invoice, with the old name on it.
- **The pay-later window** already names the newest customer (`apps/till/src/state/deferred-close.ts:288-301`,
  since #5624). Its title shows the bill's own invoice number (`apps/till/src/state/found-deferred-close.ts:45`).
- **The accountant's export.** Each row is numbered by the invoice the deferral settled, and names
  the customer from that invoice's newest version (`apps/server/src/deferred-payment-export.ts:47-64`).
  Every corrective, this one included, goes under "Corrected by", with its total under
  "Correctives total" (`:85-97`, `:140-158`). Deferring first and correcting afterwards already
  gives the corrected name (`deferred-payment-export.test.ts:297-329`).

## 3. The fiscal choice: which number and customer the paper and the export name

No option files anything new. The corrective was filed when the details were corrected, and
deferring writes only a tender and a settlement, so AEAT holds the same two records whichever you
choose. The choice is which existing document the guest's paper and the accountant's row lead with.

- **A. The corrected invoice on the paper, the original on the export row (recommended).** After
  Defer, the documents window opens the corrective, which names Harbour Foods SL and quotes its own
  number for the transfer. The export stays as it is: the original number, Harbour Foods SL, and the
  corrective's number under "Corrected by" with 0.00. The guest pays from a paper with the right
  details. The accountant finds the transfer's number in the row's "Corrected by" column, as they
  find a replacement's under "Replaced by" (`receipt-deferred-payment.test.ts:270-295`). The
  pay-later window's title keeps the original number, as it does for a moved bill.
- **B. The original on both.** The paper is the original invoice, naming Harbour Foods and quoting
  its number. Nothing in the till changes beyond the refusal, but the guest is handed the details
  staff have just corrected.
- **C. The corrected invoice on both.** The paper as in A, and the export row numbered by the
  corrective. That changes the row for every corrected deferred invoice, including the
  defer-then-correct case that works today, and the row would then lead with a document whose own
  total is 0 while its Total column shows 37.00.

**Settled: A** (watcher, 9 December, 11:21). It is what "defer first, correct afterwards" already
does today: that flow prints the corrective with the transfer quoting the corrective's own number
(`apps/server/src/receipt-deferred-payment.ts:34-57`, which follows a restatement back to the
deferred sale), and its export row keeps the original number (`deferred-payment-export.test.ts:297-329`).
A only makes both orders give the same result, so it is no new decision. (Review, 9 December:
that stopped holding once an original a restatement restates no longer asks for the transfer, Task
2; the watcher kept that at 12:30.) It also follows the rule
moves and replacements already use: the newest document asks for the transfer.

## 4. Tasks (test first in each)

1. **Admit a details-only correction.** Failing tests first in `apps/server/src/find-bill-deferred-close.test.ts`
   and `deferred-close-refusal.test.ts`: after a details correction the offer is present and the
   close settles the original invoice; after a move then a correction of the new invoice, likewise;
   a restatement that changes amounts and a correction by differences are still refused
   `correction`. Each case is tested at one layer: the refusals still in force (a restatement that
   changes amounts, a correction by differences, and a move followed by a correction that changes
   amounts) go in `deferred-close-refusal.test.ts` only, and `find-bill-deferred-close.test.ts`
   gets one case, the offer appearing after a details correction. Then, in `touchedSaleQuery` (`deferred-close.ts`), stop counting a corrective that
   restates with total 0 and an empty VAT split, which means no change of figures
   (`docs/developers/conventions-data.md:1341-1343`). Run `scripts/corrective-sums.test.ts`.
   Review (9 December): a generic Article 80 correction with no amount and no lines also stores
   that shape, so the check also requires the stored reason `other`, which on a restatement only
   `recordCustomerCorrection` writes.
2. **Open the newest version after Defer** (option A). Failing tests first: `readSettledTicket`
   names the newest version of the invoice the bill now stands for when that is not the bill's own
   invoice. It reuses `latestVersionIdSql` on the moved-to invoice, falling back to the bill's own,
   as `newestCustomerJoin` does (`apps/server/src/newest-customer.ts:10-16`), in place of the
   hand-written replacement join (`till-sale.ts:274-293`). The field it fills, `reissuedAs`, is
   renamed `newestVersion`; as built, the read joins through `newestCustomerJoin` itself, and the
   replacement join's allowlist entry in `scripts/corrective-sums.test.ts` goes with it; `readSettledTicket`'s own `invoiceNumber`
   stays the bill's (it has many callers). This also covers a moved invoice whose new invoice was
   then corrected: the till opens the new invoice's newest version. The paper needs no new test:
   it reads only rows present after either order (`receipt-deferred-payment.test.ts:94`). Review
   (9 December) found otherwise: a print of the original still waiting when Defer ran was laid out
   again asking for the transfer under the original's number, so a version a later restatement
   restates now asks for nothing (`readDeferredPayment`). The
   till already opens the document the field names from all three places (Find a bill, a table,
   the Counter go through `#showDeferredTicket`; the Counter never defers a full invoice). Files: `apps/server/src/till-sale.ts`,
   `packages/orders-sales/src/receipt-sale-types.ts`, `apps/till/src/api/payments-api.ts`,
   `apps/till/src/screens/till-deferred-close.ts`.
3. **Pin the export row** for defer-after-correction in `deferred-payment-export.test.ts`. No code
   change expected.
4. **Docs:** update the A231 entry in `docs/backlog/fiscal.md`; read the English and Spanish
   `table-service.md` guides for a sentence the change retires.

Size: about 40-80 product lines and 200-300 test lines. Risk trigger: fiscal invariants (which
invoice a deferral settles and which number the transfer quotes), so the full review ceremony
applies. Migration: no. **The owner lands it.**

## 5. What a person sees

Find a bill shows its existing Defer payment row on these bills, the table press succeeds (Counter
Pay turns Defer payment off for any full invoice, `apps/till/src/state/deferred-close.ts:75-78`), and option A opens a different existing document afterwards. No new look; design rule
change: none.

_2026-12-09, A1972: the Counter now defers a full invoice too; the lines cited above are gone._

**Current design:** Find a bill's collection window, A1914's R1, R1-es and R6 with R2, R1b and
`R2-counter-390-light`, approved 7 December 2026 at 19:15 (Counter 21:48, tile words 21:47). The 8
December collection-reader frames, still waiting for the owner's look, are set aside; they do not
touch the Defer row. The documents window: "After payment" `till/` `be`, `bf`, `bg`, `bh`,
approved 26 November 2026. The pay-later window and the printed invoice have no entry: the screen
as built on main.

**Pieces used:** the Defer payment row, `packages/ui/src/components/wt-choice-tile.ts` with
`wt-icon.ts`; the pay-later window, `packages/ui/src/components/wt-dialog.ts` and
`wt-form-actions.ts` (unchanged); the documents window, `apps/till/src/screens/till-ticket-view.ts`
and the found receipt a moved invoice already opens (`#openHistoricalReceipt`,
`apps/till/src/till-app.ts:5569`); the paper, `apps/server/src/receipt-document.ts` and
`invoice-layout.ts` as they stand; the newest version of an invoice, `latestVersionIdSql`
(`apps/server/src/latest-version-sql.ts`), applied as `newestCustomerJoin` applies it
(`apps/server/src/newest-customer.ts`). No new piece.

## 6. Questions for the owner

None. Question 1 (which number and customer) is settled as A in §3. Question 2 (a moved invoice
whose new invoice was then corrected) is dropped: Task 2's use of `latestVersionIdSql` on the
moved-to invoice opens that invoice's newest version without a separate rule.
