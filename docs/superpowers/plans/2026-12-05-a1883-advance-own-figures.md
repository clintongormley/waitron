# A1883 — the table's ticket and full invoice print an advance's own base and VAT under its line

Status: plan for the watcher (lane L, 2026-12-05). Fiscal printing: the owner lands the one pull
request. Nothing filed with AEAT changes: no record, hash, chain, number or stored line is touched.

## What a person gets

When the table's ticket or full invoice takes off an advance, the line naming it gains one line
beneath it with the advance's own amount before VAT and its VAT, on the paper ticket, the A4 and
emailed copy and the PDF. Example 1 of the advances plan (Ana's €30 advance A/12 at 10%, a €120
meal), Spanish ticket:

```
Pago a cuenta n.º A/12, 19/11/2026      -30,00 B
  Base 27,27 · IVA 10 % 2,73
TOTAL                                    90,00
```

On a full invoice the advance's row keeps its columns (base −27,27, rate 10 %, total −30,00) and the
same line prints beneath it.

**The owner's words** (5 Dec, to "Should we print the advance's amount before VAT and its VAT?"):
"y", as the watcher relayed it in lane L's queue (A1883) and in
`~/waitron-campaign-shared/desk/open/20261205-1145-adviser-invoice-changes-question.md` (item 9). **Why:** the adviser's answer 1.8 as recorded: "We therefore recommend that the final ticket
show the total amount of the meal, the deposit previously paid (stating its taxable amount and VAT)
and the amount outstanding." This reverses the printing half of lane L's ruling L1 (19 Nov, the
lane's own, not the owner's: `docs/superpowers/plans/2026-11-19-adviser-advances.md:139`). The filing
half of L1 stays: the rest's record subtracts each advance's own filed base and VAT
(`apps/server/src/advance-deduction.ts:102-109`).

## Which figures print

The advance's own figures at the line's rate, as it stands: its own VAT breakdown plus its
correctives' (`correctivesOf`), positive, the same sum `readBillAdvances` makes before the rest's
invoice is issued (`apps/server/src/bill-advances.ts:355-372`). An advance ticket is one line at
one rate (`apps/server/src/bill-advances.ts:140-166`), so in practice each advance prints one such
line.

- **Every case but one:** these are exactly the figures the rest's deduction line stores (its base
  is −A/12's base, its gross −A/12's gross, `advance-deduction.ts:110` and `:140`), so the
  sub-line and the row's own figures agree.
- **The sign-rule fallback (advances plan example 6; confirmed by `advance-deduction.test.ts:109-113`):**
  a €30.05 meal and a €30.00 advance at 10%. What is left would be base 0.05 and VAT 0.00, which
  AEAT's sign rule refuses, so the rest's record files 0.04 + 0.01 and the deduction line stores base
  −27.28, a cent off A/12's own 27.27 (`advance-deduction.ts:111-120`).

**Decision 1, for the watcher — which figures in that one case:**

- **(a) A/12's own figures, read from A/12 (the watcher's recommendation; recommended).** Prints
  Base 27,27 · IVA 10 % 2,73: what A/12 filed, which is what the adviser asked to see. Cost: the
  corrective-summing loop of `readBillAdvances` moves into a shared helper and printing reads the
  advances' breakdowns once ("Sale-path read changed: yes, slightly"); on a full invoice the row's
  base column reads −27,28 above a sub-line of 27,27; and the sub-line follows A/12 if A/12 is
  corrected after it was taken off (the two gaps below).
- **(b) The deduction line's own stored figures, negated.** No new read and no refactor; the
  sub-line can never differ from the row above it. In example 6 it prints 27,28 and 2,72, figures
  A/12 never filed. Every other case prints the same as (a).

The adviser email asks about this case either way.
- **Why, under (a), "as it stands" is the figure that was taken off:** once an invoice has taken an advance off,
  every correction of the advance is refused (`refuseTakenOffAdvance`,
  `apps/server/src/advance-taken-off.ts:205-209`); a plain refund of it is refused while the rest
  still holds money (`:218-229`). One gap, accepted as rare: after **Reopen bill** credits the rest,
  the advance can be corrected before the reopened bill is printed again; a reprint of the OLD rest
  would then show the advance's newer figures. A1885 (queued, builds after #5261) adds a corrective
  of the advance after it was taken off; its plan must keep this reprint right (it restates the
  rest without the deposit line, so the new version prints no advance; the old version's reprint is
  the same gap). The gap also covers a reprint of Reopen bill's own credit. A second way exists but
  is switched off: the tax-office case remedy that issues a corrective invoice
  (`packages/fiscal-verifactu/src/record-remedy-corrective.ts:49-67`) never calls
  `refuseTakenOffAdvance`, and `ENABLED_REMEDIES` (`record-remedy-routes.ts:34-38`) leaves
  `"corrective-invoice"` out. Under (b) neither gap exists.
- **Sign:** the sub-line describes the advance, so its figures are always the advance's own,
  positive, whatever the sign of the row above it (a whole credit's row taking the advance back
  reads +30,00 above Base 27,27 · IVA 10 % 2,73).

## Words

One new receipt label, `advanceOwnFigures`, in every receipt language
(`packages/country-es/src/receipt-labels.ts`, key declared in `packages/country/src/country.ts`):
English "Base {base} · VAT {rate} {tax}", Spanish "Base {base} · IVA {rate} {tax}", and the
Catalan, Galician and Basque twins built from each language's existing `base` and `vat` words. The
amounts print in the receipt's number format, the rate as the VAT table prints it.

## Where it changes

1. **Read** (`apps/server/src/receipt-adjustments.ts`, `readFiledLines` / `advanceLine`): for each
   line taking an advance off, add the advance's own `base` and `tax` at the line's rate to its
   `advance` object. Under (a), the corrective-summing loop in `readBillAdvances` moves into one
   exported helper (e.g. `advanceOwnGroups(tx, saleIds)` in `bill-advances.ts`) that both use: one
   read for every advance on the sale, never one per line; under (b), the figures come from the row
   already read. `TillSaleLine.advance` gains `base` and `tax`
   (`packages/orders-sales/src/receipt-lines.ts:80`). The till's own code never reads
   `line.advance`, but the till's receipt preview is the printed document
   (`apps/server/src/till-receipt-preview.ts:37`, `buildReceiptDocument`, drawn by
   `apps/till/src/screens/till-receipt-preview.ts`), so Find a bill's receipt view shows the
   sub-line too.
2. **Print** (`packages/orders-sales/src/receipt-facts.ts`): an advance line's `answers` become the
   one formatted sub-line. Both shapes already print answers beneath their line: the ticket's
   with-VAT group (`receipt-document.ts:246`, `invoice-layout.ts:437`) and the full invoice's table
   (`receipt-facts.ts:390`, drawn muted at `invoice-layout.ts:422`, text at `receipt-document.ts:210`).
   So the paper ticket, the paper full invoice, the A4/emailed copy and the PDF all print it from the
   one change.
3. **Every document carrying a deduction line prints it**, because each goes through the same
   read: a reprint; a full invoice made later from the rest's receipt (#4954's reissue, its deduction
   lines copied at `packages/core/src/receipt-standing.ts:154-170`); the credit of that receipt,
   whose deduction line reads +30,00 (`packages/core/src/record-reissue.test.ts:1022-1033`); a whole
   credit of the rest, which copies the deduction line (`apps/server/src/cancel-credit.ts:190-191`);
   and a restatement that prints advance rows (A1642 PR 2a/PR 3).
4. **Docs and comments:** the advances plan's "Choices the plan makes" bullet and ruling L1 get a
   dated pointer (historical docs are not rewritten); `docs/backlog/fiscal.md:84-85` ("no base or
   VAT printed under the advance line") is rewritten to the new behaviour; the comment at
   `apps/server/src/receipt-adjustments.ts:186` ("nothing printed beneath it") is cut; the A1883
   backlog entry, if any, is deleted.

## Tests (failing first)

- `receipt-facts` unit cases: a ticket and a full invoice each print the sub-line under the advance
  line, with the figures given; two advances print one each, never merged (ruling L6 still holds).
- Server cases through the real issue path (existing advance fixtures in
  `apps/server/src/testing/advance-bills.ts`): example 1 (sub-line 27,27 / 2,73 equals the stored
  line's figures negated), example 6 (stored base −27,28; sub-line 27,27 / 2,73 under (a), 27,28 /
  2,72 under (b)), an advance given back in part before the meal (sub-line shows what was left of
  it, matching the amount taken off), a full invoice made later from the rest's receipt, a whole
  credit of the rest (+30,00 row, positive sub-line) and a restatement printing an advance row.
- **Changed test checks** (they pin the old rule, ruling L1's "nothing under it", which the owner's
  "y" reverses; each is changed to assert the sub-line, at least as strictly, and listed in the PR).
  A probe that printed a placeholder sub-line under every advance line failed exactly these:
  `apps/server/src/receipt-advances.test.ts` "example 1: … with nothing under it", "example 1 on
  A4 …" (`:216`), "no base or VAT, and no price each, is printed under an advance line" (`:299`,
  inverted on purpose), "prints the dishes, the discount, then the advance …", "an issued bill: …"
  (`:421`); `apps/server/src/invoice-document.test.ts` "prints a full invoice's advance taken off
  at its total with VAT …"; and `packages/orders-sales/src/receipt-facts.test.ts:1427` once its
  data carries the figures.
- A4/emailed copy and PDF: one case each that the sub-line is in the rendered output.
- Golden huella and `inmutabilidad` pass unedited; nothing filed changes, so no AEAT test-service
  run.
- Pictures, looked at: the ticket (58 and 80 mm), the full invoice (paper and A4), the till's
  receipt preview in Find a bill, and a whole credit; example 1 and example 6; English and Spanish;
  light and dark for the A4 page and the till.

## Size

About 60 lines of product code under (a) (one helper moved, one read, one label in five languages,
the facts change), about 35 under (b); about 250 of tests either way, the seven changed checks
included. No touched file is near the 1,000-line cap. No migration, no venue reset. One pull
request. Under (a), "Sale-path read changed: yes, slightly": printing the rest's invoice reads its
advances' breakdowns once.
