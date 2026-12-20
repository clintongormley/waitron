# A1884: a corrective or credit that takes a ticket or full invoice to zero prints one line
> **20 December 2026 · A2109.** The [owner’s later decision](../../backlog/fiscal.md#a447-a-part-payment-whose-payer-wants-a-receipt-is-an-advance)
> supersedes the bill advance examples below. The line reads “Payment on account” in English
> and «Pago a cuenta» in Spanish. Where required, the filing description is «Pago a cuenta».


Status: plan for the watcher (lane L, 2026-12-05; revised the same day after a fresh-context
review). Fiscal printing, so the owner lands the one pull request. **Only the printing changes**
under the recommended D9: no record, hash, chain, number, total, VAT split or stored line changes.
The filed record carries no lines, and the stored lines keep feeding reports, the accountant export
and Give money back as today.

**The owner's words** (5 Dec): "i thought we could just do a -total correction. do we actually need
to list and subtract every item?", then "y" to queuing it, and "Yes, widen A1884" for full
invoices. The owner asked for a minus-total line; the wording «Servicio de restauración» comes from
the email and the queue text, not from the owner (D4). **Basis** (our reading, built ahead of the
adviser's answer to question 1(b) of
`~/waitron-campaign-shared/desk/open/20261205-1145-adviser-invoice-changes-question.md`, as
rewritten at 17:07, which asks it for tickets and full invoices alike): art. 15.5 RD 1619/2012 sends a
corrective to art. 7 (a ticket: 7.1.e «La identificación del tipo de bienes entregados o de
servicios prestados», 7.1.h «la referencia expresa e inequívoca de la factura rectificada y de las
especificaciones que se modifican») or art. 6 (a full invoice: 6.1.f, which the email quotes under
question 1). The email's question 4 shows the credit as one line; questions 8 and 9 back out an
advance's own ticket "in one line"; question 11's table lists the back-outs as one line.

How claims below were checked: "read" means I read the code at that line; "ran" means the probe in
§5. Nothing else was run.


**CLEARED by the watcher 2026-12-05 18:00, D1–D10 as recommended, with three changes** (lane L
`questions.md`, "WATCHER 2026-12-05 18:00 — A1884"); they override the sections below:

1. **Test each rule once, at the layer that owns it** (owner, 9 Nov). Which documents get one line:
   `readInvoiceTyping` (the credit, D10, D3 by both routes, the invoice replaced after a 1112
   refusal, part give-backs and restatements keeping their lines, the D9 bound). How the rows are
   built: `receiptFigures` (one row per rate, 0.00 rates skipped, the all-zero bill, D7(b), D8, the
   takeaway words). Server: only the routes whose answer differs — one ticket by Reopen bill, the R1
   full invoice at −1 × 65,00, and the credit; Cancel and Reopen bill both go through
   `creditWholeInvoice`, so keep one. Render once on the 80 mm ticket and once on A4; the PDF and
   58 mm only if their drawing code changes. No new case where one of the 15 rewritten tests already
   pins the one line.
2. **One size after that trim:** about 110 lines of product code and about 200 of new tests, plus
   the 15 changed checks.
3. **#5261 has landed (16af146b7b):** build on it from the start; §4's overlap note about it no
   longer applies. A1883 (#5282, waiting for the owner) prints a sub-line under an advance row;
   under D7(b) it prints under the kept advance row; whoever lands second rebases.

## 1. What a person gets

The table's ticket S/101 (€71.50 = €65.00 + €6.50 VAT, eaten in) is taken to zero by **Reopen
bill**. Today SR/7 prints each dish with a minus sign: ticket rows of the form `-1 Hamburguesa -16,50`
(the shape the probe's failures show, e.g. `apps/server/src/advance-full-invoice.test.ts:795`
expects `-1 Tasting menu (customer) -120,00`). After this change, the 80 mm Spanish ticket
(hand-drawn in the order `receipt-document.ts:127-325` draws it, not rendered; the 58 mm roll prints
the dates in figures, `:163-166`):

```
            [QR tributario]
          Restaurante Ejemplo SL
             NIF: B00000000
------------------------------------------
Factura rectificativa
SR/7                    20 mar 2026, 22:41
Rectifica íntegramente la factura            <- D2; today "Rectifica la factura"
S/101                   20 mar 2026, 21:58
------------------------------------------
Servicio de restauración            -71,50
------------------------------------------
TOTAL                             -71,50 €
------------------------------------------
IVA      Base     Cuota     Total
10 %   -65,00     -6,50    -71,50
```

**A takeaway bill** (the email's question 5: S/201, a burger €16.50 at 10% and a soft drink €3.00 at
21%) backed out prints one line per rate in the takeaway words (D4, D6). Only a takeaway bill can
have two rates: Spain's dine-in rate is one, 10% (`packages/country-es/src/spain.ts:387`; takeaway
may pick 0, 4, 10 or 21%, `:390`):

```
Comida y bebida para llevar      -16,50 A
Comida y bebida para llevar       -3,00 B
TOTAL                            -19,50 €
     IVA      Base    Cuota    Total
A   10 %    -15,00    -1,50   -16,50
B   21 %     -2,48    -0,52    -3,00
```

The full invoice F/12 to Acme SL taken to zero (Cancel with nothing served: R1; Reopen bill: R4),
A4 and emailed PDF, English labels:

```
CORRECTIVE INVOICE FR/3                                   20 March 2026
Fully corrects invoice F/12 · 20 March 2026, 21:58        <- D2
Customer: Acme SL, NIF B12345674, Calle Mayor 1, 28013 Madrid   (unchanged)

Description          Qty   Unit price excl. VAT   Total excl. VAT   VAT   Total incl. VAT
Restaurant service    -1                  65.00            -65.00   10%            -71.50   <- D5
VAT   Taxable base   VAT amount   Total
10%         -65.00        -6.50  -71.50
```

The credit that cancels a ticket made a full invoice (S/102, negative F2) keeps its heading
"Credits simplified invoice S/101" («Abono de la factura simplificada», `receipt-document.ts:194-197`)
and prints the same one line. A rate whose base and VAT are both 0.00 prints no line (a credit or a
whole credit can carry such a group: `packages/core/src/receipt-standing.ts:45-47`); a document
whose every rate is 0.00 (a fully comped 0.00 bill reopened) prints one line at 0,00. The VAT table,
payment block, QR and customer block are untouched.

**Afterwards** (traced, read):

- **Find a bill**: its receipt view draws the printed document's elements only
  (`apps/server/src/transaction-receipt-api.ts:284-303` → `till-receipt-preview.ts:37`; drawn at
  `apps/till/src/screens/till-receipt-preview.ts:57`): the one line. Its rows show the number
  (`apps/till/src/screens/find-bill-row.ts:115`): unchanged.
- **The dashboard's PDF and the tax-office copy**: the order's PDF download
  (`apps/server/src/orders-invoice-pdf.ts:21-40`, `readInvoiceDocument`) and `copyOfSale`
  (`:85-122`, used by `tax-office-export.ts:157`) read through the same readers, so they print the
  one line.
- **Give money back** lists the corrected invoice's own stored lines and what is left of each,
  counted from the stored corrective lines (`apps/server/src/give-back-read.ts:405`); it refuses a
  credit (`:355`). Nothing stored changes, so it shows what it shows today: nothing left on any dish.
- **Reports and the accountant export** read stored rows (category sales joins a corrective's
  `corrects_line_id`, `packages/reporting/src/category-sales.ts:282`; top sellers `top-sellers.ts:69-79`;
  the export's deduction lines, `accountant-export.ts:232-237`; the corrections report reads no
  lines): unchanged.
- **AEAT**: nothing filed changes.

## 2. Which documents print one line, and the rule

Every corrective-to-zero that exists today, and who issues it (read):

| What staff do | Ticket | Full invoice | Issued by |
| --- | --- | --- | --- |
| Cancel an order whose bill was printed, nothing served | R5 by differences | R1 by differences | `cancelPlacedOrder`, `working-order-counter.ts:291-327` → `creditWholeInvoice` (`cancel-credit.ts:87-156`); a cancellation record instead when `cancelPermission` says `sale.void` (`cancel-credit.ts:57-70`) |
| **Reopen bill** (the till's name for split after printing, `apps/till/src/i18n/strings.ts:2767`) | R5 by differences | R4 by differences | `reopenToSplitIn`, `split-after-print.ts:109-128` → `creditWholeInvoice` |
| Pay for some items of a printed bill (among its uses, a full invoice replaced by a ticket) | R5 by differences | R4 by differences | `pay-for-items.ts:417` → `reopenToSplitIn` |
| A ticket made a full invoice | credit, negative F2 | — | `recordReissue`, `packages/core/src/record-reissue.ts:98-113`: always minus the whole standing (refuses `nothing_left`, `:289`) |
| Everything left given back | R5 by differences | R1 by differences | `invoice-corrections.ts:531-547`; after #5261 a ticket give-back that leaves money files by restatement, one reaching zero still by differences |
| A credit the tax agency refused, replaced | negative R5 by substitution | — | a credit may be replaced once (`packages/core/src/correction-eligibility.ts:76-110`) |

**The rule** (computed once, in `readInvoiceTyping`, `packages/orders-sales/src/invoice-typing.ts:182-199`,
which all three readers call: `transaction-receipt.ts:209`, `invoice-document.ts:130`,
`orders-sales/src/receipt-issuer.ts:54`):

1. a **credit** (`creditsSaleId` set) prints one line, and so does **a credit's replacement**
   (`replacesOriginal` naming a credit, `correction-eligibility.ts:76-90`), which today falls under
   the `inFull` branch (`invoice-typing.ts:164-171`) and would list every dish while the credit it
   replaces printed one line (D10);
2. a **corrective by differences** (no `restatesSaleId`, not `replacesOriginal`) prints one line when
   it took the invoice to 0.00 by the recorder's own sum: `recordCorrection` starts from the row its
   `correctsSaleId` names, which `correctionTargetFor` resolved at issue (the replacement after a
   1112-replaced invoice, `correction-target.ts:14-39`, stored at `record-correction.ts:461-485`),
   and adds `earlierCorrectionsOf` (`record-correction.ts:305-306`), which counts the replaced
   invoice's own correctives and the replacement's (`correction-target.ts:70-90`). The printer reuses
   exactly that, given a bound "rows written up to and including this corrective" (D9(a)), or reads
   the flag the recorder stored (D9(b));
3. except **an advance's own ticket or full invoice** (its line is `payment_on_account`,
   `packages/db/src/schema/sales.ts:49`), whose corrective or credit keeps its one "Payment on
   account — …" line (D3). Such a credit exists: an advance nothing has taken off can be made a full
   invoice (`record-reissue.ts:275-280` refuses only one taken off;
   `packages/core/src/record-reissue.test.ts:900-934` credits a `payment_on_account` line), so
   without this exception rule 1 would print it as «Servicio de restauración -30,00».

**Keep their lines:** a restatement or a replacement of anything but a credit (`invoice-typing.ts:157-171`;
a restatement is never to zero: refused today, `record-correction.ts:136`, and after #5261 such a
give-back files by differences), and any corrective by differences that leaves money on the invoice.

## 3. Words

Three new receipt labels, keys in `packages/country/src/country.ts` (`RECEIPT_LABEL_KEYS`), words in
`packages/country-es/src/receipt-labels.ts`. `ca-ES-valencia` inherits `ca-ES` but overrides
`takeAway` with «Per a emportar» (`:481-486`), so it overrides the takeaway line too. Mine, to be
checked like every receipt label:

| key | en-GB | es-ES | ca-ES (valencia) | gl-ES | eu-ES |
| --- | --- | --- | --- | --- | --- |
| `restaurantService` | Restaurant service | Servicio de restauración | Servei de restauració | Servizo de restauración | Jatetxe-zerbitzua |
| `takeawayGoods` (D4) | Food and drink to take away | Comida y bebida para llevar | Menjar i beguda per emportar (per a emportar) | Comida e bebida para levar | Eramateko janaria eta edaria |
| `correctsInvoiceInFull` (D2) | Fully corrects invoice | Rectifica íntegramente la factura | Rectifica íntegrament la factura | Rectifica integramente a factura | Osorik zuzendutako faktura |

They follow the existing pairs `correctsInvoice` / `replacesInvoiceInFull` (`receipt-labels.ts:43-44`,
`:137-138`, `:231-232`, `:325-326`, `:419-420`). The line is in the receipt's language
(`receiptLabelsFor(locale)`), not the dishes' names language.

## 4. Where it changes

1. `packages/orders-sales/src/invoice-typing.ts`: `InvoiceTyping.corrects` (and `credits`) gain
   `oneLine?: "service" | "takeaway"`, from rules 1-3 and the dining of the corrected invoice's
   working order (`receipt-order.ts:56`, `order.dining === "takeaway"`). A corrective's own row has
   no working order (`recordCorrection`'s insert, `record-correction.ts:461-485`, passes none; read),
   so it is read from the corrected invoice's (or the credited receipt's) order; no order found →
   `"service"`. Under D9(a), `earlierCorrectionsOf` gains an optional upper bound and is reused. No
   read on a sale's own receipt; not a sale-path read. (As built after review, 2026-12-05: a new
   `earlierCorrectionTotalsOf` reads only the totals of the corrections up to that sale, choosing them
   as `earlierCorrectionsOf` does; `earlierCorrectionsOf` keeps its signature.)
2. `packages/orders-sales/src/receipt-facts.ts`, `receiptFigures` (`:265-575`): with `oneLine`, build
   the sections from `vatBreakdown`, one row per rate with something at it, instead of from `lines`
   (dishes, options, discounts, 0.00 given-back rows, bill adjustments and reductions all drop).
   Lines with `advance` stay under D7(b), the rate's row then being its figures less theirs.
   `receiptFacts` copies the marker into `facts.corrects` (`:632-641`).
3. Heading (D2): `receipt-document.ts:183` and `invoice-layout.ts:276-285` pick
   `correctsInvoiceInFull`; no "Amount of the correction" row (that stays for `inFull`).
4. `receipt-document.ts:207` takes `withRate` from the printed rows, not `result.lines`.
5. `TillSaleResult.lines` is left as it is.
6. Docs: there is no A1884 entry in `docs/backlog/fiscal.md` (grep on main). The watcher's D1-D10
   answers go to its `## Decisions and deliberate limits` (`:1064`) in the same PR; a point left open
   by the adviser's answer to 1(b) joins the existing bundle "Correcting a paid invoice: what A802 left
   open" (`:961`), per the loose-ends rule.

**Beside the other work.** #5229 is merged; its 0.00 given-back line on a credit stops printing (D8).
#5261 (open) touches `receipt-facts.ts` (reductions sort, `~:547`), `receipt-document.ts` (rate-mark
width, `:107-123`, `:247`) and `invoice-layout.ts:281`, inside the heading block step 3 edits: a
textual conflict there is likely; whoever lands second rebases. A1883 (plan on main) prints a
sub-line under advance rows: under D7(b) it prints under the kept advance row; under D7(a) its
"whole credit of the rest" case disappears and whoever lands second drops it.

**Advance worked example** (the email's question 7): S/90, advance, €22.00 (€20.00 + €2.00 VAT);
S/101, meal €71.50 less S/90, stands at €49.50 (€45.00 + €4.50). Reopen bill files SR/7 −€49.50
(−€45.00, −€4.50), whose stored lines today are every dish negated plus the deduction line negated
(+€22.00, `cancel-credit.ts:190-191`).

- D7(a): `Servicio de restauración -49,50`; total −49,50.
- D7(b): `Servicio de restauración -71,50`, then `Pago a cuenta n.º S/90, 19/03/2026 22,00`
  (A1883's `Base 20,00 · IVA 10 % 2,00` beneath once it lands); total −49,50. VAT table either way:
  10 % −45,00 −4,50 −49,50. D7 is not asked of the adviser.

## 5. Tests

**Failing first:** a ticket R5 to zero by Reopen bill and by Cancel; a full invoice R1 and R4 to zero;
a credit; a give-back of everything left; a takeaway two-rate bill (takeaway words, a line per rate,
a 0.00 rate skipped); a fully comped 0.00 bill reopened; an advance's rest (D7); an advance's own
ticket backed out and an advance made a full invoice, each keeping its line; a credit's replacement
(D10); **an invoice replaced after a 1112 refusal, then a part give-back, then backed out** (the
recorder's start, rule 2); a part give-back and a restatement keeping their lines; each on the 58
and 80 mm roll, A4 and the emailed PDF. Under D9(a), a reprint after a later corrective. Label cases
for the three keys in `packages/country-es/src/spain.test.ts` (it pins labels, `:291`, `:313`).
Golden huella and `packages/fiscal-verifactu` `inmutabilidad` pass unedited (under D9(b) also the
five schema checks of `.claude/rules/data.md:364-367`).

**Existing checks that change, found by a probe (ran, on main `5d307c8d43`).** In this worktree I
made `readInvoiceTyping` set a to-zero mark by rule 2 (no advance exception, no takeaway words) and
`receiptFigures` print one placeholder row per rate for that mark or `credits`, then ran
`pnpm exec vitest run --maxWorkers=4 <224 files>` in `apps/server` (every test file naming a
corrective, credit, receipt read, reprint, reopen, split or cancel; 9,068 tests, 13 failed) and
`pnpm exec vitest run` over the 5 `packages/orders-sales` test files naming `credits`/`corrects`
(211 tests, 2 failed), then reverted with `git checkout --` (status clean). Failed:

- `apps/server/src/advance-corrections.test.ts:1423` (whole credit of the rest prints the advance's caption);
- `apps/server/src/advance-full-invoice.test.ts:752` (the credit prints the dishes and the advance at +30.00);
- `apps/server/src/corrective-lines-in-part.test.ts:223`, the 36.00 case (a give-back of everything);
- `apps/server/src/orders-reprint.divided-set-menus.test.ts:272` and `:341` (credit notes);
- `apps/server/src/receipt-document.set-menus.test.ts:378` (a credit's comped set-menu dish at 0.00);
- `apps/server/src/receipt-document.test.ts:2243`, four cases (a credit with negative dish amounts);
- `apps/server/src/receipt-issuer.test.ts:370`, two cases (a full invoice's credit to zero "with minus its lines");
- `apps/server/src/reissue-payments.test.ts:148` (keep it asserting the one line);
- `packages/orders-sales/src/receipt-issuer.test.ts:142` and `:454` (`toEqual` on `corrects`).

Not probed, read only: D2's heading also changes `apps/server/src/receipt-issuer.test.ts:395` and
`apps/server/src/invoice-correction-api.test.ts:1158-1166`; the advance exception and the credit's
replacement were not in the probe. The probe did not cover the other 1,385 server test files or any
package beyond `orders-sales`. Each changed check is rewritten to assert the one line at least as
strictly, and listed in the PR.

## 6. Decisions for the watcher

- **D1, which correctives count.** (a) Every corrective by differences reaching zero, the give-back
  of everything left included (**recommended**: the email's question 11 table, "Everything left given
  back … one line"); (b) only `creditWholeInvoice`'s and credits (needs a stored marker set there).
- **D2, the heading.** (a) "Fully corrects invoice" / «Rectifica íntegramente la factura»
  (**recommended**: the email's question 1 shows "Corrects invoice S/101 … in full", and it states the
  7.1.h "especificaciones"). Cost: a corrective by differences names the latest version, which only a
  restatement moves (`invoice-typing.ts:172`); after an earlier give-back by differences, a back-out
  reads "Fully corrects invoice F/12" over −60,50 while F/12 printed 71,50. (b) Keep "Corrects
  invoice" (`receipt-document.ts:183`), which avoids that.
- **D3, an advance's own ticket or full invoice taken to zero, credit included.** (a) Keep its one
  "Payment on account — …" line (**recommended**: already one line, as the email's questions 8 and 9
  show, and it names what was paid); (b) the service line like the rest.
- **D4, the line's words.** (a) Two fixed labels in the receipt's language, chosen by the bill's
  dining: «Servicio de restauración» eaten in, «Comida y bebida para llevar» taken away
  (**recommended**: a takeaway is a supply of goods, art. 7.1.e "tipo de bienes"); (b) the
  department's filed operation description (`sale-operation-description.ts:56-67`): per department,
  not per bill, free text in one language, and "" where the venue does not require it (`:17-25`).
- **D5, the full invoice's quantity and unit price.** (a) −1 and 65.00, as a reversed dish row is
  built today (`quantityText`, `receipt-facts.ts:345`; read, not rendered) (**recommended**: 6.1.f
  asks for the unit price); (b) quantity 1, no unit price. The email now shows only a ticket picture.
- **D6, two VAT rates.** (a) One line per rate (**recommended**: the full invoice needs each rate's
  base; the ticket's letters tie each line to its VAT row); (b) one line for the total on the ticket.
- **D7, an advance taken off the corrected bill.** (a) One line for what the bill stands at; (b) the
  meal's line plus the advance row (**recommended**: mirrors S/101, shows S/90 is released, keeps
  A1883's sub-line meaningful). Not asked of the adviser.
- **D8, 0.00 given-back dish rows (#5229) and discount rows.** (a) Dropped (**recommended**: the line
  is net, as filed); (b) kept under the line.
- **D9, how "to zero" is known.** (a) At print time, the recorder's sum bounded by `rowid` (order as
  `invoice-typing.ts:89-114` already uses it). No schema change. Wrong only after a handover return
  with the clock stepped back, where rows are written by issue time (that comment's caveat): a part
  give-back can then sort after the back-out, so the back-out prints its dishes and the part give-back
  prints as one "Fully corrects" line. (b) A `sales` flag `recordCorrection` sets when
  `standsAt + totalCents === 0` (`record-correction.ts:306`): exact, covers D1(a), no ordering; but
  a schema change rebuilds core's starting migration, which "resets every venue; backups from before
  it cannot be restored" (`docs/developers/conventions-data.md:4208-4213`), the owner's demo and the
  real-data venues included. **Recommended: (a)**, the hazard named in the PR; (b) if the watcher
  judges a false "Fully corrects" on paper worse than a reset.
  _(2026-12-12, A2021: a handover return now writes each batch in filing order, whatever the clock
  did. The hazard remains where two boxes' corrections arrive out of order:
  `docs/backlog/replication-cloud.md`, A1342.)_
- **D10, a credit's replacement.** (a) One line, like the credit it replaces (**recommended**); (b)
  every dish, as `inFull` prints today.

## 7. Size, migration, pictures

About 110 lines of product code (the typing read and dining ~40, the one-line branch ~45, three
labels in six languages, two heading picks, `withRate`); about 300 lines of tests plus the 15
changed checks. `receipt-facts.ts` is 726 lines, `invoice-typing.ts` 199: no cap is near. **No
migration** under D9(a), no venue reset, nothing filed. One pull request.

**Pictures**, looked at, from `apps/server/scripts/receipt-look.ts` (its `credit` and `to-zero-R1/R4`
entries gain the marker, plus a new R5 back-out, a takeaway two-rate back-out and an advance case):
the ticket on 58 and 80 mm, the A4 page and the emailed PDF for R5, R1, R4 and the credit, in Spanish
and English; D7's advance example; Find a bill's receipt view on the till, light and dark.
