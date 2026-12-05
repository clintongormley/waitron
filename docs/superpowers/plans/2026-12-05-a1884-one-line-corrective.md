# A1884: a corrective or credit that takes a ticket or full invoice to zero prints one line

Status: plan for the watcher (lane L, 2026-12-05). Fiscal printing, so the owner lands the one pull
request. **Only the printing changes.** No record, hash, chain, number, total, VAT split or stored
line changes: the filed record carries no lines, and the stored lines keep feeding reports, the
accountant export and Give money back exactly as today.

**The owner's words** (5 Dec): "i thought we could just do a -total correction. do we actually need
to list and subtract every item?", then "y" to queuing it, and "Yes, widen A1884" for full
invoices. **Basis** (our reading, built ahead of the adviser's answers to questions 1(b), 4(c) and
6 of `~/waitron-campaign-shared/desk/open/20261205-1145-adviser-invoice-changes-question.md`):
art. 15.5 RD 1619/2012 sends a corrective to art. 7 (a ticket: 7.1.e «La identificación del tipo de
bienes entregados o de servicios prestados», 7.1.h «la referencia expresa e inequívoca de la factura
rectificada y de las especificaciones que se modifican») or art. 6 (a full invoice: 6.1.f, which asks
more, hence the email's question 4(c)).

How claims below were checked: "read" means I read the code at that line; "ran" means the probe in
"Tests" below. Nothing else was run.

## 1. What a person gets

The table's ticket S/101 (€71.50 = €65.00 + €6.50 VAT, burger, salad, two bottles of wine) is taken
to zero by **Reopen bill**. Today SR/7 prints each dish with a minus sign: ticket rows of the form
`-1 Hamburguesa -16,50` (the shape the probe's failures show, e.g.
`apps/server/src/advance-full-invoice.test.ts:795` expects `-1 Tasting menu (customer) -120,00`).
After this change, the 80 mm Spanish ticket (hand-drawn in the order `receipt-document.ts:127-325`
draws it; the 58 mm roll prints the dates in figures, `:163-166`):

```
            [QR tributario]
          Restaurante Ejemplo SL
             NIF: B00000000
------------------------------------------
Factura rectificativa
SR/7                    20 mar 2026, 22:41
Rectifica íntegramente la factura            <- decision D2; today "Rectifica la factura"
S/101                   20 mar 2026, 21:58
------------------------------------------
Servicio de restauración            -71,50
------------------------------------------
TOTAL                             -71,50 €
------------------------------------------
IVA      Base     Cuota     Total
10 %   -65,00     -6,50    -71,50
```

The full invoice F/12 to Acme SL taken to zero (Cancel with nothing served: R1; Reopen bill: R4),
A4 and emailed PDF, English labels:

```
CORRECTIVE INVOICE FR/3                                   20 March 2026
Fully corrects invoice F/12 · 20 March 2026, 21:58        <- D2
Customer: Acme SL, NIF B12345674, Calle Mayor 1, 28013 Madrid   (unchanged)

Description          Qty   Unit price excl. VAT   Total excl. VAT   VAT   Total incl. VAT
Restaurant service    -1                  65.00            -65.00   10%            -71.50
VAT   Taxable base   VAT amount   Total
10%         -65.00        -6.50  -71.50
```

The credit that cancels a ticket made a full invoice (S/102, negative F2) keeps its heading
"Credits simplified invoice S/101" («Abono de la factura simplificada», `receipt-document.ts:194-197`)
and prints the same one line, «Servicio de restauración -71,50».

A bill with two VAT rates prints one such line per rate, each with its rate letter on the ticket and
its rate on the full invoice (D6). The VAT table, the payment block, the QR and the customer block
are untouched.

**Afterwards** (traced, read):

- **Find a bill**: its receipt view draws the printed document's elements and nothing else
  (`apps/server/src/transaction-receipt-api.ts:284-303` → `till-receipt-preview.ts:37`; drawn at
  `apps/till/src/screens/till-receipt-preview.ts:57`), so it shows the one line. Its list rows show
  the number (`apps/till/src/screens/find-bill-row.ts:115`): unchanged.
- **Give money back** lists the corrected invoice's own stored lines and what is left of each,
  counted from the stored corrective lines (`apps/server/src/give-back-read.ts:405`,
  `correctionTargetLines`); it refuses a credit (`:355`). Stored lines do not change, so it shows
  what it shows today: every dish with nothing left.
- **Reports and the accountant export**: they read stored rows (category sales joins a corrective's
  `corrects_line_id`, `packages/reporting/src/category-sales.ts:282`; top sellers
  `top-sellers.ts:69-79`; the export reads deduction lines, `accountant-export.ts:232-237`; the
  corrections report reads no lines). Unchanged, because nothing stored changes.
- **AEAT**: nothing filed changes.

## 2. Which documents print one line, and the rule

Every corrective-to-zero that exists today, and who issues it (read):

| What staff do | Ticket | Full invoice | Issued by |
| --- | --- | --- | --- |
| Cancel an order whose bill was printed, nothing served | R5 by differences | R1 by differences | `cancelPlacedOrder`, `working-order-counter.ts:291-327` → `creditWholeInvoice` (`cancel-credit.ts:87-156`); a cancellation record instead when `cancelPermission` says `sale.void` (`cancel-credit.ts:57-70`) |
| **Reopen bill** (the till's name for split after printing, `apps/till/src/i18n/strings.ts:2767`) | R5 by differences | R4 by differences | `reopenToSplitIn`, `split-after-print.ts:109-128` → `creditWholeInvoice` |
| Pay for some items of a printed bill (A1643 among its uses: a full invoice replaced by a ticket) | R5 by differences | R4 by differences | `pay-for-items.ts:417` → `reopenToSplitIn` |
| A ticket made a full invoice | credit, negative F2 | — | `recordReissue`, `packages/core/src/record-reissue.ts:98-113`: always minus the whole standing (refuses `nothing_left`, `:289`) |
| Everything left given back | R5 by differences | R1 by differences | `invoice-corrections.ts:531-547` (total minus what is given back); after #5261 a ticket give-back that leaves money files by restatement, one reaching zero still by differences |

`wholeInvoice` is not stored (`recordCorrection`'s insert, `packages/core/src/record-correction.ts:461-485`),
so the printer tells "to zero" from the figures. **The rule** (computed once, in `readInvoiceTyping`,
`packages/orders-sales/src/invoice-typing.ts:182-199`, which all three readers call:
`transaction-receipt.ts:209`, `invoice-document.ts:130`, `orders-sales/src/receipt-issuer.ts:54`):

1. a **credit** (`creditsSaleId` set) always prints one line; or
2. a **corrective by differences** (no `restatesSaleId`, not `replacesOriginal`) prints one line when
   the invoice it corrects stands at 0.00 once it is counted: the target's total plus every
   corrective of it through `correctivesOf` written up to and including this one, ordered by
   `rowid` as `standingAtReissue` already orders (`invoice-typing.ts:89-114`, with its handover caveat);
3. except a corrective of an **advance's own ticket** (its line is `payment_on_account`,
   `packages/db/src/schema/sales.ts:49`), which keeps its one "Payment on account" line (D3).

**Keep their lines:** a restatement or replacement (`inFull`, `invoice-typing.ts:157-171`; a
restatement to zero is refused today, `packages/core/src/record-correction.ts:136`, and after #5261
files by differences instead, "the invoice stays above zero after it"), and any corrective by differences that leaves money on the invoice (a part give-back of a
full invoice, R1).

## 3. Words

Two new receipt labels, keys in `packages/country/src/country.ts` (`RECEIPT_LABEL_KEYS`), words in
`packages/country-es/src/receipt-labels.ts` (`ca-ES-valencia` inherits `ca-ES`, `:481-486`). Mine,
to be checked like every receipt label:

| key | en-GB | es-ES | ca-ES | gl-ES | eu-ES |
| --- | --- | --- | --- | --- | --- |
| `restaurantService` | Restaurant service | Servicio de restauración | Servei de restauració | Servizo de restauración | Jatetxe-zerbitzua |
| `correctsInvoiceInFull` (D2) | Fully corrects invoice | Rectifica íntegramente la factura | Rectifica íntegrament la factura | Rectifica integramente a factura | Osorik zuzendutako faktura |

They follow the existing pairs `correctsInvoice` / `replacesInvoiceInFull` (`receipt-labels.ts:43-44`,
`:137-138`, `:231-232`, `:325-326`, `:419-420`). The line uses the receipt's language
(`receiptLabelsFor(locale)`), not the dishes' names language.

## 4. Where it changes

1. `packages/orders-sales/src/invoice-typing.ts`: `InvoiceTyping.corrects` gains `toZero?: true`
   (rule 2-3) and the credit case is already known from `credits`. One extra read for a corrective
   by differences only (sum through `correctivesOf`, which passes `scripts/corrective-sums.test.ts`);
   no read on a sale's own receipt. Not a sale-path read.
2. `packages/orders-sales/src/receipt-facts.ts`, `receiptFigures` (`:265-575`): when `corrects.toZero`
   or `credits`, build the sections from `vatBreakdown`, one row per rate, instead of from `lines`
   (dishes, options, discounts, the 0.00 given-back rows, bill adjustments and reductions all drop).
   Lines with `advance` stay under D7(b), the service row then being the rate's figures less theirs.
   `receiptFacts` copies `toZero` into `facts.corrects` (`:632-641`).
3. Heading (D2): `receipt-document.ts:183` and `invoice-layout.ts:276-285` pick
   `correctsInvoiceInFull` when `toZero`; no "Amount of the correction" row (that stays for `inFull`).
4. `receipt-document.ts:207` takes `withRate` from the printed rows, not `result.lines`.
5. `TillSaleResult.lines` is left as it is, so nothing reading the structure changes.
6. Docs: `docs/backlog/fiscal.md`'s A1884 entry deleted; the desk email's "Not built" row updated by
   the watcher.

**Beside the other work.** #5229 is merged (main `5d307c8d43`); its 0.00 given-back line on a credit
stops printing (D8). #5261 (open) touches `receipt-facts.ts` (reductions sort, `~:547`),
`receipt-document.ts` (rate-mark width, `:107-123`, `:247`) and `invoice-layout.ts:281`, inside the
heading block step 3 edits: a textual conflict there is likely; whoever lands second rebases. A1883
(plan on main) prints a sub-line under advance rows: under D7(b) it prints under the kept advance row
of a corrective to zero as its plan expects; under D7(a) its "whole credit of the rest" case
disappears and whoever lands second drops it.

**Advance worked example** (the email's question 10): S/90, advance, €22.00 (€20.00 + €2.00 VAT);
S/101, meal €71.50 less S/90, stands at €49.50 (€45.00 + €4.50). Reopen bill files SR/7 −€49.50
(−€45.00, −€4.50), whose stored lines today are every dish negated plus the deduction line negated
(+€22.00, `cancel-credit.ts:190-191`).

- D7(a): `Servicio de restauración -49,50`; total −49,50.
- D7(b): `Servicio de restauración -71,50`, then `Pago a cuenta n.º S/90, 19/03/2026 22,00`
  (A1883's `Base 20,00 · IVA 10 % 2,00` beneath once it lands); total −49,50. VAT table either way:
  10 % −45,00 −4,50 −49,50.

## 5. Tests

**Failing first:** a ticket R5 to zero by Reopen bill and by Cancel, a full invoice R1 and R4 to
zero, a credit, a give-back of everything left, a two-rate bill, an advance's rest (D7), an advance's
own ticket refunded (keeps its line), and a part give-back and a restatement that keep their lines;
each on the 58 and 80 mm roll, A4 and the emailed PDF; a reprint after a later positive corrective
(the `rowid` rule). Golden huella and `packages/fiscal-verifactu` `inmutabilidad` must pass unedited.

**Existing checks that change, found by a probe (ran).** In this worktree I made
`readInvoiceTyping` set `toZero` by rule 2 (no advance exception) and `receiptFigures` print one
placeholder row per rate for `toZero` or `credits`, then ran
`pnpm exec vitest run --maxWorkers=4 <224 files>` in `apps/server` (every test file naming a
corrective, credit, receipt read, reprint, reopen, split or cancel; 9,068 tests, 13 failed) and
`pnpm exec vitest run` over the 5 `packages/orders-sales` test files naming `credits`/`corrects`
(211 tests, 2 failed), then reverted with `git checkout --` (status clean). Failed:

- `apps/server/src/advance-corrections.test.ts:1423` (whole credit of the rest prints the advance's
  caption: survives under D7(b) once its dish lines are changed);
- `apps/server/src/advance-full-invoice.test.ts:752` (the credit prints the dishes and the advance at +30.00);
- `apps/server/src/corrective-lines-in-part.test.ts:223` "reprints a receipt discount of 36.00" (the
  36.00 case gives back everything: it becomes one line; the 12.00 case passed);
- `apps/server/src/orders-reprint.divided-set-menus.test.ts:272` and `:341` (credit notes);
- `apps/server/src/receipt-document.set-menus.test.ts:378` (a credit's comped set-menu dish at 0.00);
- `apps/server/src/receipt-document.test.ts:2243`, four cases (a credit with negative dish amounts);
- `apps/server/src/receipt-issuer.test.ts:370`, two cases (a full invoice's credit to zero "with minus its lines");
- `apps/server/src/reissue-payments.test.ts:148` (a credit prints no price each: becomes trivially true; keep it asserting the one line);
- `packages/orders-sales/src/receipt-issuer.test.ts:142` and `:454` (`toEqual` on `corrects` gains `toZero`).

Not probed, read only: the heading change (D2) also changes `apps/server/src/receipt-issuer.test.ts:395`
(`toContain("Corrects invoice")`) and `apps/server/src/invoice-correction-api.test.ts:1158-1166`
(a give-back of the whole 10.00). The probe did not cover the other 1,385 server test files or any
package beyond `orders-sales`; CI's scoped run will. Each changed check is rewritten to assert the
one line at least as strictly, and listed in the PR.

## 6. Decisions for the watcher

- **D1, which correctives count.** (a) Every corrective by differences reaching zero, the
  give-back of everything left included (**recommended**: the email's plan table, question 15, row
  "Everything left given back … one line"); (b) only `creditWholeInvoice` and credits, which needs a
  stored marker (D9).
- **D2, the heading.** (a) A new "Fully corrects invoice" / «Rectifica íntegramente la factura»
  (**recommended**: it is what the email shows the adviser, and states the 7.1.h "especificaciones");
  (b) keep "Corrects invoice" (today's, `receipt-document.ts:183`), the one line's minus total alone
  saying "in full".
- **D3, an advance's own ticket taken to zero.** (a) Keep its one "Payment on account — …" line
  (**recommended**: already one line, and it names what S/90 was); (b) «Servicio de restauración»
  like the rest.
- **D4, the line's words.** (a) The fixed label in the receipt's language (**recommended**: the
  owner's words); (b) the department's filed operation description (`sale-operation-description.ts:56-67`),
  free text that can be empty (`:17-25`). Either way a deli's takeaway goods would read "restaurant
  service"; worth a line in the adviser email if the watcher thinks so.
- **D5, the full invoice's quantity and unit price.** (a) −1 and 65.00, as a reversed dish row is
  built today (quantity from `quantityText`, `receipt-facts.ts:345`; read, not rendered)
  (**recommended**: art. 6.1.f asks for the unit price); (b) quantity 1 and no unit price, as the
  email's picture shows (then the email's picture and the paper differ in (a); the watcher may want
  the email aligned).
- **D6, two VAT rates.** (a) One line per rate (**recommended**: the full invoice needs each rate's
  base; the ticket's letters tie each line to its VAT row); (b) one line for the total on the ticket.
- **D7, an advance taken off the corrected bill.** (a) One line for what the bill stands at;
  (b) the meal's one line plus the advance row kept (**recommended**: mirrors S/101, shows S/90 is
  released for the reopened bill, and keeps A1883's sub-line meaningful). Worked example in §4.
- **D8, 0.00 given-back dish rows (#5229) and discount rows.** (a) Dropped (**recommended**: the one
  line is net, as filed); (b) kept under the line.
- **D9, how "to zero" is known.** (a) From the figures, `rowid` order (**recommended**: no migration;
  catches D1(a)); (b) a new `sales` column set by `recordCorrection` for `wholeInvoice` (a migration,
  and misses the give-back of everything).

## 7. Size, migration, pictures

About 90 lines of product code (the typing read ~25, the one-line branch ~40, two labels in five
languages, two heading picks, `withRate`); about 250 lines of tests plus the 15 changed checks above.
`receipt-facts.ts` is 726 lines, `invoice-typing.ts` 199: no cap is near. **No migration**, no venue
reset, nothing filed. One pull request.

**Pictures**, looked at, from `apps/server/scripts/receipt-look.ts` (its `credit` and `to-zero-R1/R4`
entries gain `toZero`, plus a new R5 to-zero ticket and an advance case): the ticket on 58 and 80 mm,
the A4 page and the emailed PDF for R5, R1, R4 and the credit, in Spanish and English; a two-rate
bill; D7's advance example; Find a bill's receipt view on the till, light and dark.
