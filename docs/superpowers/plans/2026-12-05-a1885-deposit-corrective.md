# A1885: money given back beyond the table's ticket backs the deposit out, instead of an unfiled refund

Status: plan for the watcher (lane L, 2026-12-05). Fiscal: the owner lands the one pull request.
#5261 (A1642 PR 3) is on main (16af146b7b), so the build can start once the watcher answers. Line
numbers are main 21c1890785. "Read" means I read the code at that line; "ran" means the probe in §5.
Nothing else was run.

## 1. What a person gets

The email's example (question 8 of `~/waitron-campaign-shared/desk/open/20261205-1145-adviser-invoice-changes-question.md`):
S/90 is a €22.00 deposit (€20.00 + €2.00 VAT); the table's ticket S/101 lists the meal, €71.50,
takes S/90 off and comes to €49.50. The table pays it, so €71.50 was paid in all. The salad was
cold and the wine corked, and €55.00 is given back with **Give money back** on S/101: more than the
€49.50 paid on S/101. Once the money has gone back, Waitron files two correctives in one step, in
this order, and prints both:

```
Factura rectificativa
SR/7                    20 mar 2026, 23:10
Rectifica la factura                         <- A1884 D2 may make it «Rectifica íntegramente»
S/90                    19 mar 2026, 13:02
------------------------------------------
Pago a cuenta — consumo en mesa 7   -22,00   <- one line: A1884 D3 (a)
------------------------------------------
TOTAL                             -22,00 €
IVA      Base     Cuota     Total
10 %   -20,00     -2,00    -22,00
```

SR/7 is an R5 by differences taking S/90 to zero. No money moves on it: the deposit now counts as
part of paying for the meal.

```
Factura rectificativa
SR/8                    20 mar 2026, 23:10
Sustituye íntegramente a la factura
S/101                   20 mar 2026, 21:58
Importe de la rectificación        -33,00
  Rebaja -55,00 · Pago a cuenta n.º S/90 ya no descontado +22,00   <- new line, D10
------------------------------------------
1 Hamburguesa                       16,50
1 Ensalada                          11,00
2 Botella de vino                   44,00
Rebaja                             -55,00
------------------------------------------
TOTAL                             16,50 €
IVA      Base     Cuota     Total
10 %    15,00      1,50     16,50
```

SR/8 is an R5 by substitution of S/101: it files €15.00 + €1.50 VAT and states S/101's €45.00 +
€4.50 as the figures it replaces. It has no deposit line. The dishes are drawn as #5261 draws a
restated bill (hand-drawn, not rendered): money given back naming no dish is one «Rebaja» per rate
(`apps/server/src/restated-invoice.ts:27-31`). If staff named the salad and wine, they stay at their
quantity with their discount beneath, because they were served (the owner's rule of 2 Dec, A1642
Task 8a, `docs/superpowers/plans/2026-11-28-substitution-1-correctives.md:624`). The email draws
this as «Descuento (10 % IVA)», pending the discounts email.

What is declared afterwards: S/90 €0.00 and S/101 €16.50, which is what the venue kept
(€71.50 − €55.00). Today S/90's €22.00 stays declared, so €5.50 too much is declared (€0.50 of it
VAT).

**Unchanged:** a give-back of no more than S/101's own payments still hold corrects S/101 alone, as
#5261 files it (the email: "When the money given back is no more than S/101 holds, S/90 is left
alone").

## 2. The owner's words, and where they are recorded

"why don't we issue a corrective that remove S90 from S101?"; then, to "Shall I rewrite question 11
this way, and ask the watcher to queue the build for lane L (it would replace today's refund and its
refusal)?": "Rewrite and queue" (5 Dec). Recorded in `~/waitron-campaign-l/queue.md:64-71` (A1885)
and the watcher's inbox, `~/waitron-campaign-shared/watcher-inbox.md:155-163` (three entries). Of the deposit made a
full invoice: "i think 13 is just the same as turning any other receipt into a full invoice,
nothing special". The adviser is asked the shape in question 8(a); if he answers no, the email's
fallback is to back out S/101 (−€49.50) and correct S/90 by differences for −€5.50.

This replaces the owner's 21 Nov route, an unfiled refund of the rest on the deposit's own ticket
(`docs/superpowers/plans/2026-11-21-advance-manual-route.md:24-27`), and the watcher's 16:54 refusal of
that refund while S/101 still holds money (`apps/server/src/advance-taken-off.ts:217-230`, read).

## 3. Decisions for the watcher (recommendation first, with its cost)

- **D1, which give-backs take this path.** (a) Only when the money given back is more than S/101's
  own payments still hold (**recommended**: the owner's and the email's rule). A give-back of
  everything (€71.50) then files SR/7 and S/101 to zero by differences, one line (A1884), whose
  stored lines carry the deduction reversed, as Reopen bill's credit does today
  (`apps/server/src/cancel-credit.ts:190-191`, read). (b) Back the deposit out on every give-back on
  a bill that took one off: one path, but a €5 give-back would file two correctives and leave S/90
  unused, against the owner's example.
- **D2, the deposit's quarter already over.** (a) Build ahead, refuse nothing (**recommended**). The
  corrections report already counts a corrective in the quarter of the invoice it corrects
  (`belongs_day` is the corrected invoice's own day, `packages/reporting/src/vat-movements.ts:146-179`,
  read), so SR/7's −€20.00/−€2.00 shows to be added to S/90's quarter. (b) Refuse when S/90's
  quarter has ended. Cost: with the unfiled refund gone, that money then has no way back at all, and
  Waitron cannot tell whether a return is filed. **Open:** the item says "the email asks the
  adviser", but the email's current draft cuts this case ("Left out: … a deposit paid in an earlier
  quarter than its meal").
- **D3, the deposit made a full invoice (F/13 to Acme SL).** SR/7 becomes an FR to Acme by
  differences to zero, one line, sent the way that invoice was set to go, as Reopen bill's credit
  of a full invoice is (`cancel-credit.ts:98-147`; correcting S/90 reaches F/13 through
  `correctionTargetFor`, `packages/core/src/correction-target.ts:9-39`, read). (a) Filed as R4,
  reason "other" (**recommended**: nothing was cancelled or reduced; the €22.00 is declared on the
  restated S/101 instead, which is the email's question 3 reading of R4). (b) R1, reason
  "article_80". Cost either way: Acme keeps no full invoice for the €22.00 unless the restated S/101
  is made a full invoice to it. **Open:** whether a restated ticket can then be made a full invoice
  I did not check. If S/101 itself is a full invoice, its corrective is an FR by differences, since
  #5261 restates tickets only (`packages/core/src/record-correction.ts:391-392`, read), and its
  lines carry the deposit reversed.
- **D4, more than one advance on the bill.** (a) Back out every advance S/101 took off
  (**recommended**: one rule, the restated S/101 prints no deposit line, every document's VAT
  exact). (b) Only as many as needed, newest first. Cost of (a): one more corrective per extra
  advance, sent to that advance's customer if it is a full invoice. Cost of (b): the restated bill
  must print some deposit lines and not others, more code.
- **D5, which payment gives the money back.** (a) S/101's own payments first, then the advances'
  payments; each leg goes back the way that payment came, as every correction leg does today
  (connected card to its card, a card keyed on another machine confirmed by a manager's PIN, cash
  from the drawer, "cash instead" as today) (**recommended**: matches D1's rule). (b) Staff pick any
  payment. Cost of (a): a guest who paid the deposit by card and the meal in cash gets the first
  €49.50 in cash.
- **D6, tips.** Unchanged: a correction gives back applied money only, and a tip on the deposit's
  payment can still be refunded alone (`apps/server/src/tender-refund-reservation.ts:377-380`, read).
- **D7, the deposit corrected earlier.** Before S/101 took it off (a part give-back, which #5261
  files as a substitution of S/90): SR/7 takes what S/90 then stands at, which is what S/101 took
  off. After S/101 took it off, every correction of it is refused (`refuseTakenOffAdvance`,
  `advance-taken-off.ts:207-210`, read), and SR/7 is the only one admitted; afterwards S/90 at zero
  stays refused. S/90's record refused by AEAT and replaced: `correctionTargetFor` answers the
  replacement (`correction-target.ts:43-46`). S/90's record refused and not yet replaced: Open is
  refused with the refusal S/90's own correction would meet, because Open previews both documents.
- **D8, today's unfiled refund on the deposit's ticket.** The probe (§5) found two cases where it is
  the only way the deposit's money comes back: S/101 printed but unpaid, and its bill cannot be
  reopened (the party left unpaid; a bill away from a table:
  `apps/server/src/reopen-with-advance.test.ts:1017`, `:1057`). (a) Remove it once S/101 is paid in
  full; keep it in those two cases (**recommended**: A1885 is about a paid S/101). (b) Remove it
  everywhere: that money then has no way back.
- **D9, how the box knows a deposit was backed out by SR/8.** (a) From SR/8's own stored lines: a
  corrective of S/101 that is not a whole credit and carries a deduction line above zero. Only this
  path writes one (**recommended**: no schema change). (b) A stored column, which rebuilds core's
  starting migration and resets every venue.
- **D10, SR/8's amount line.** (a) Print the sub-line "Rebaja −55,00 · Pago a cuenta n.º S/90 ya no
  descontado +22,00" under «Importe de la rectificación» (**recommended**: the email draws it, and
  art. 7.1.h asks for «las especificaciones que se modifican», as the email quotes it). (b) Only
  −33,00.

## 4. Where it changes

1. **Core: back the deduction out on S/101's corrective.** `previewCorrectionAmounts`
   (`packages/core/src/correction-history.ts:79-102`) gains the advances to back out. For those, the
   history no longer counts their deduction as already taken from the meal (`mealView`, `:358`,
   `:404-460`, which spreads it over the last dishes), so the whole €71.50 can be given back.
   `correctionLinesFor` then adds each deduction line reversed at its own stored base and gross, as
   `reversedLines` copies it (`cancel-credit.ts:162-197`). In `recordCorrection`,
   `checkPartialCorrectionHistory` and the deduction handling it shares
   (`packages/core/src/partial-correction-breakdown.ts:126`, `:210-247`) admit a line reversing a
   whole deduction line. `restatesWithinLines` (`packages/core/src/restatement-lines.ts:28-58`)
   admits a deduction line taken from its amount to exactly zero. Today a deduction line's price is
   clamped to 0 (`:52`), so reversing it reads as past a limit and the corrective would silently
   file by differences.
2. **Server: the restated bill** (`apps/server/src/restated-invoice.ts`, `readRestatedInvoice`):
   a deduction line the versions reversed is left off the rows. A new receipt label,
   `advanceNoLongerTakenOff`, "{paymentOnAccount} no. {number} no longer taken off" / «… n.º
   {number} ya no descontado», goes in the five receipt languages (`packages/country/src/country.ts`,
   `packages/country-es/src/receipt-labels.ts`), printed under the amount line
   (`apps/server/src/receipt-document.ts`, `invoice-layout.ts`). Paper, the A4 and emailed copy and
   the PDF read the same restated bill, so one change prints it everywhere.
3. **Server: Open and file** (`apps/server/src/invoice-corrections.ts`). `checkCorrectionOpenable`
   (`:149-189`) caps the money at S/101's payments plus the payments of the advances it took off
   (`advancesTakenOff`, `advance-taken-off.ts:54-110`, where the taking-off sale is S/101) and,
   above S/101's own, previews each advance's back-out too. `fileCorrectionIn` (`:499-583`), when the
   completed legs pass S/101's own money: inside its one transaction, first each advance's
   corrective (whole, by differences, its series; for a full invoice the full invoices' corrective
   series and `sendFiledCorrective`, as `creditWholeInvoice` does, `cancel-credit.ts:87-156`), then
   S/101's with the deductions reversed. One transaction, so both or neither are written. Each
   record then goes through the filing outbox on its own. If AEAT refuses either one, the box
   declares more than the venue kept, never less (SR/7 refused: €22.00 + €16.50; SR/8 refused:
   €0.00 + €49.50), until that record is dealt with on the Fiscal filing page as any refused record
   is today; this plan adds nothing there.
   SR/7 prints first, then SR/8.
4. **Server: the legs.** `reserveTenderRefund` refuses every correction leg on a taken-off advance
   today (`tender-refund-reservation.ts:374-375`). It admits a leg on an advance's payment when the
   leg's correction is on the invoice that took the advance off. Give money back on S/101 lists the
   advances' payments as ways, after S/101's own (D5); `give-back-read.ts:162-168` stops consulting
   the plain-refund check for them.
5. **Server: money figures.** An advance payment's `left` is its ticket's gross after every
   corrective (`apps/server/src/bill-advances.ts:324-330`, `:373`, `:403`, read), and the money
   correction legs give back from advance payments is left out of the bill's "received"
   (`givenBackAfterSettling`, `apps/server/src/bill-balance.ts:206-235`). As read, SR/7 would take
   the deposit's `left` to zero, and the bill would show €0.00 received where the venue kept €16.50.
   So a backed-out advance's `left` leaves out its back-out (D9), and its legs count in
   `givenBackAfterSettling`: received reads €16.50 on the Pay window and in Find a bill.
6. **Remove today's route.** `refusePlainRefundOfAdvance`'s second branch (`advance-taken-off.ts:225-229`)
   refuses every plain refund of applied money once S/101 is paid in full (D8). Removed:
   `refundableAdvanceNumbersTakenOffBy` (`:118-140`) and `money_short`'s `advanceInvoiceNumbers`
   (`invoice-corrections.ts:177-182`), because S/101's cap now holds the advances' money. The till
   reads of both refusals go too (`apps/till/src/state/bill-payment.ts:291-321`,
   `apps/till/src/widgets/pay-refusal.ts:29-39`). The words say what failed and stop (lane rule 4):
   `advance.taken_off_final_invoice` becomes "This payment on account was taken off the table's
   bill S/101." / «Este pago a cuenta se descontó en la cuenta de la mesa S/101.». The variants that
   send staff elsewhere are cut (`apps/till/src/i18n/codes.ts:752-755`, `:1305-1340`, including
   "Reopen the bill, then refund it."). The advance payment's `givenBack` (plain refunds,
   `bill-advances.ts:405`) can no longer grow on a paid bill and stays only for D8's two cases.
7. **Afterwards.** On S/90's ticket, Find a bill still shows "Taken off by S/101"
   (`apps/server/src/transaction-receipt-api.ts:296-301`; `advancesTakenOff` still finds S/101's
   line), and Give money back offers nothing there: the money left on its payment counts towards
   S/101. Give money back on S/101 offers what is left of both payments, and a later give-back
   restates SR/8, with no deposit line. Find a bill's rows show each number as today.

**Beside the other work.** **A1883** (cleared, being built) prints a deposit's own base and VAT under
its deduction line, counting only the deposit's correctives issued no later than the printed
document. A reprint of S/101 after SR/7 still prints «Base 20,00 · IVA 10 % 2,00», as on the
original. SR/8 prints no deduction line, so no such line either. **A1884** (plan) prints a corrective
to zero as one line. SR/7 is one, and its D3 (a) keeps «Pago a cuenta — …» as its line. D1's give-back
of everything files S/101 to zero with the deduction reversed: A1884's D7 then prints it, as for
Reopen bill. **Order:** build A1885 after both land, so its tests assert their final papers. All
three edit `receipt-document.ts` and `invoice-layout.ts`, so whoever lands later rebases.

## 5. Tests (failing first, through the real Give money back route)

- The example: €55.00 given back on S/101 files SR/7 (R5 "I", −20.00/−2.00, names S/90) and SR/8 (R5
  "S", files 15.00/1.50, replaces 45.00/4.50), in that order in the chain, both printed; S/101's bill
  reads €16.50 received; the legs are €49.50 on S/101's payment then €5.50 on S/90's.
- €49.50 given back: only S/101 is corrected, to zero, and S/90 is untouched. €49.49: S/101 is
  restated with its deduction line, as #5261 files it today.
- Everything (€71.50): SR/7 and S/101 to zero by differences.
- Two advances (D4); S/90 made a full invoice F/13 (FR to Acme, sent, D3's type); S/101 made a full
  invoice (FR by differences with the deduction reversed); card, hand-keyed card and cash legs (D5);
  a tip on S/90's payment untouched (D6); S/90 given back in part before the meal (D7); advances
  plan example 6, a deduction line a cent off S/90's own figures: SR/8 reverses the stored line and
  SR/7 backs out S/90's own figures, and each record passes AEAT's sign check.
- Both documents or neither: a refusal on the second record (forced in the test) leaves no SR/7, no
  number taken and the correction open.
- Pictures, looked at: SR/7 and SR/8 on 58 and 80 mm, the A4 and emailed copy and the PDF (F/13's
  FR), Find a bill's receipt view; Spanish and English; light and dark.
- Golden huella and `packages/fiscal-verifactu` `inmutabilidad` pass unedited; one AEAT test-service
  run of SR/7 then SR/8 (the record pair is new).

**Existing checks that change, found by a probe (ran, main 21c1890785).** In this worktree I made
`refusePlainRefundOfAdvance` refuse every plain refund once an invoice took the advance off, ran
`pnpm exec vitest run --maxWorkers=4` over the 60 `apps/server` test files naming advances (2,500
tests, 9 failed), then reverted with `git checkout --` (status clean). Failed:
`apps/server/src/advance-corrections.test.ts:694` (the plain refund once the rest is emptied), `:992`
(`advanceInvoiceNumbers`), `:1042` (`givenBack`); `advance-final.test.ts:497`;
`advance-full-invoice.test.ts:681`, `:898`; `give-back-api.test.ts:285`; and
`reopen-with-advance.test.ts:1017`, `:1057` (D8's two cases, which stay green under D8 (a)). Each
becomes a case of the new path at least as strict, listed in the PR. Not probed, found by grep: the
refusal's params in `advance-corrections.test.ts:678`, `advance-final.test.ts:437-490`,
`advance-full-invoice.test.ts:611`, `:890`, `:998`, `give-back-api.test.ts:275`; the till's words
and reads in `apps/till/src/i18n/codes.test.ts:1306-1440`, `apps/till/src/state/bill-payment.test.ts:527-577`
and `apps/till/src/till-app-bill-payments.test.ts:9110`. The probe did not cover the new caps,
core, or any package beyond `apps/server`.

## 6. Docs, size, migration

- Docs: `docs/backlog/fiscal.md:94-104` (the unfiled refund and its refusal) is rewritten to the new
  behaviour, with D1-D10 under its `## Decisions and deliberate limits`. The manual-route plan gets a
  dated pointer. The guide's "Refund from a receipt" (`apps/server/src/guide/en/table-service.md:517`
  and its Spanish twin) gets one sentence on what is filed. The adviser email's table row 8 changes to
  "built" once it lands.
- Size: about 250 lines of product code (core about 80, server about 140, words and labels about
  30), about 450 lines of tests plus the changed checks. `invoice-corrections.ts` is 811 lines and
  `record-correction.ts` 761: neither reaches the 1,000-line cap.
- **No migration and no venue reset** under D9 (a). Nothing already filed changes.
- **Sale-path read changed: yes, slightly.** `readBillAdvances`, which issuing a bill with an
  advance runs, also reads whether each advance was backed out (D9), to work out its `left`.
