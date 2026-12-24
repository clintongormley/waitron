# A1885: money given back beyond the table's ticket is filed, instead of an unfiled refund
> **20 December 2026 · A2109.** The [owner’s later decision](../../backlog/fiscal.md#a447-a-part-payment-whose-payer-wants-a-receipt-is-an-advance)
> supersedes the bill advance examples below. The line reads “Payment on account” in English
> and «Pago a cuenta» in Spanish. Where required, the filing description is «Pago a cuenta».

_2026-12-06: the owner chose Route A (09:17); its build plan, which replaces §4, is
[2026-12-06-a1885-route-a.md](2026-12-06-a1885-route-a.md)._

_2026-12-07: Route A's PR 2c closes Task B1's path: once a table's ticket has taken an advance off,
the advance's own ticket refuses Give money back, Correct invoice and a refund of its money, emptied
or not (DA6 of the Route A plan, §3); its tip, and its money when the table's ticket is printed with
nothing paid and cannot be reopened, still go back there._

Status: plan for the watcher (lane L, 2026-12-05; revised the same day after a fresh-context
read). Fiscal: the owner lands it. Two routes are set out for a choice; Route B is recommended.
Line numbers are main 310da16fc6. "Read" means I read the code at that line; "ran" means the probe
in §3.7 (Route B only). Nothing about Route A was run.

_2026-12-06: Task B1 built on `feat/a1885-deposit-corrective-b1`; Route A not built; the route, D1
and D2 are with the owner. §1's "exact VAT" and §3.6 D2's "declared figures … are right" hold for
Route B only when the dishes whose money goes back on the advance's ticket were at the advance's
own rate. Measured through Give money back in that branch's
review: a takeaway bill of €20.00 at 10% and €80.00 at 21%, a €50.00 advance at 10%, €50.00 given
back on the table's ticket against the 21% line and then €10.00 on the advance's ticket, declares
10% 9.09 + 0.91 and 21% 24.80 + 5.20 (€40.00, VAT €6.11); had all €60.00 come off the 21% dishes,
those kept are €20.00 at each rate (VAT €5.29). Before B1 the same case declared €50.00 (VAT
€7.02). §3.5's words also keep main's ", so dishes or goodwill cannot be refunded from this ticket or
invoice yet" on every case but nothing-left._

## 1. The case, and the two routes

The email's example (question 8 of `~/waitron-campaign-shared/desk/open/20261205-1145-adviser-invoice-changes-question.md`):
S/90 is a €22.00 deposit (€20.00 + €2.00 VAT). The table's ticket S/101 lists the meal, €71.50,
takes S/90 off and comes to €49.50, which the table pays. The salad was cold and the wine corked,
and €55.00 is given back: more than the €49.50 S/101 holds. The venue keeps €16.50.

**Today:** S/101 can be taken to zero (an R5 by differences, `record-correction.ts:391-397`, read;
ran). The other €5.50 can then come back only as an unfiled refund on S/90's payment
(`refusePlainRefundOfAdvance`, `apps/server/src/advance-taken-off.ts:217-230`, read), so S/90's
€22.00 stays declared: €5.50 too much (€0.50 of it VAT). Correct invoice on S/90 is refused for
good once S/101 took it off (`refuseTakenOffAdvance`, `:207-210`, read).

| | **Route A, the owner's shape** | **Route B, the email's fallback** |
| --- | --- | --- |
| What is filed | SR/7 takes S/90 to zero (R5 by differences, no money moves); SR/8 restates S/101 at €16.50 with no deposit line (R5 by substitution) | S/101 to zero (R5 by differences, as today); then S/90 restated at €16.50 (R5 by substitution, as #5261 files any ticket given back in part) |
| Declared afterwards | S/90 €0.00, S/101 €16.50 | S/101 €0.00, S/90 €16.50 |
| How staff do it | one Give money back on S/101 for €55.00 | €49.50 back on S/101, then €5.50 back on S/90 (D1) |
| New code | core, filing, papers, legs, a stored column, and all of Route B (§4.6) | lifts one refusal; words |
| Size (estimate) | about 650 lines of product code, 1,100 of tests, five tasks | about 60 lines of product code, 300 of tests, one task |

Both declare what the venue kept, with exact VAT. Route B is the email's own fallback (question 8,
"If the advance must stay taken off S/101, Waitron backs out S/101 (−€49.50) and corrects S/90 by
differences for the other €5.50 (−€5.00, −€0.50 VAT); that also leaves €16.50 declared"). One
difference: #5261 files S/90's €5.50 by substitution, not by differences (ran, §3.2); the figures
declared are the same, and the email's sentence needs that word changed (for the desk).

## 2. Recommendation, and what the owner's words settle

**Recommended: Route B.** It reaches the asked-for outcome (no unfiled refund; S/90's VAT no longer
over-declared; today's refund and its refusal replaced) by lifting one refusal, and the probe shows
the rest already works: the filing, the substitution of S/90, a second and a last give-back, the
deposit made a full invoice, and the bill's figures (§3.7). Route A needs new core rules, a filing
whose total differs from the money given back, legs paid from another ticket's payment, a new
paper line and a stored column, and it must contain Route B anyway: money given back on S/101 in
two goes (€49.50, later €5.50), or a card refund on S/90's payment that fails before **File now**,
leaves S/101 at zero, and Route A then has nowhere to file the rest except S/90 itself (§4.6).

**What the owner's words settle.** "why don't we issue a corrective that remove S90 from S101?",
then "Rewrite and queue" (5 Dec; relayed in `~/waitron-campaign-shared/watcher-inbox.md:148`,
recorded in `~/waitron-campaign-l/queue.md:64-70`). They settle that the €5.50 is filed rather
than refunded unfiled, and that today's refund and its refusal go. Their literal shape is Route A.
They do not settle Route A over Route B: the owner never compared the two, and Route B was written
later as the adviser fallback. **So the watcher puts both to the owner**, with §1's table. Of the
deposit made a full invoice the owner said "i think 13 is just the same as turning any other
receipt into a full invoice, nothing special"; under Route B that holds with no new code (§3.4).

## 3. Route B

### 3.1 What lifts, and exactly when

`refuseTakenOffAdvance` (`advance-taken-off.ts:207-210`) stops refusing once the ticket that took
the advance off (its money-holding sale, `TakenOffBy.saleId`, `:40-44`) is **settled, its payments
hold no money** (tips aside, as `moneyLeftOn` reads them, `:179-182`) **and no correction of it is
open**. All three are read in one transaction with the correction they admit. It is the one check
behind Correct invoice's preview and Open (`invoice-corrections.ts:162`), the lines read Give
money back uses (`:259`) and a correction's legs (`tender-refund-reservation.ts:375`), so all four
open together. Until then every one of them refuses as today.

The unfiled route closes at the same moment: `refusePlainRefundOfAdvance` (`:217-230`) refuses a
plain refund of the advance's money with `tender.refund_of_advance` once that ticket is settled,
as it does before any ticket took the advance off. While that ticket is settled but still holds
money, or has a correction open, it refuses with `advance.taken_off_final_invoice`. A bill refund
of the advance's payment stays refused (`bill.refund_of_advance`, `bill-refunds.ts:278`; ran).

**Unchanged:** a table's ticket printed but unpaid whose bill cannot be reopened (the party left
unpaid; a bill away from a table) keeps today's plain refund, the only way that money comes back
(`apps/server/src/reopen-with-advance.test.ts:1017`, `:1057`, green under the probe). Lane rule:
no new code for it.
_2026-12-07: A1914 makes a bill its party left unpaid reopenable, so only a bill away from a table
(a Counter order) keeps that plain refund. See [2026-12-07-a1914-reopen-left-unpaid.md](2026-12-07-a1914-reopen-left-unpaid.md) §4._
_2026-12-24: A2327 ends that plain refund; see [its plan](2026-12-24-c-a2327-correct-both-receipts.md)._

### 3.2 What is filed, and what prints

Step 1, €49.50 on S/101, as today: an R5 by differences, −€49.50 (−€45.00, −€4.50), printed as
A1884 prints a corrective to zero (its D7 decides whether the deposit row shows).

Step 2, €5.50 on S/90: an R5 by substitution of S/90, €16.50 (€15.00 + €1.50), stating S/90's
€20.00 + €2.00 as replaced. Hand-drawn from the probe's printout of its €30 case (ran), with the
email's figures:

```
Factura rectificativa
SR/9                    21 mar 2026, 12:05
Sustituye íntegramente a la factura
S/90                    19 mar 2026, 13:02
Importe de la rectificación       -5,50 €
1 Pago a cuenta — consumo en mesa 7  22,00
Rebaja                             -5,50
TOTAL                             16,50 €
Tipo   Base    IVA    Total
10%   15,00   1,50    16,50
```

If staff name S/90's one line instead of giving goodwill, #5261 prints a discount under it rather
than «Rebaja»; the amounts are the same. The A4 and emailed copy and the PDF read the same
restated invoice as any ticket #5261 restates (not rendered for an advance; Task B1's pictures).

### 3.3 Give money back, Find a bill, the bill's figures

- **Give money back on S/101** offers its own payments' money, as today. Asking more is refused
  `invoice_correction.money_short`, whose words already name S/90 as where the payment on account
  is (`apps/till/src/i18n/codes.ts:1325-1347`, read): a fact, kept.
- **Give money back on S/90**, before step 1 finishes: every choice shows the refusal of §3.5.
  After: dishes and goodwill up to what S/90's payment still holds, given back as any correction's
  legs go back (ran in cash and through Give money back); the tip alone can still be refunded, as
  today (`tender-refund-reservation.ts:377-380`, read).
- **Find a bill** on S/90 still says "Taken off by S/101" (`transaction-receipt-api.ts:296-301`,
  read): `advancesTakenOff` skips correctives (`advance-taken-off.ts:76-94`).
- **The bill's Pay window**: the advance's `left` is S/90 after its correctives
  (`bill-advances.ts:373`, `:403`, read), and received reads what the venue kept (ran: €20.00 in
  the €30 case, so €16.50 here). Nothing on the sale path changes.

### 3.4 The other cases

- **The deposit made a full invoice (F/13 to Acme SL).** Step 2 files an R1 by differences of F/13
  to Acme, sent the way F/13 was set to go, as any full invoice given back in part (ran: FR/1, R1,
  −18.18/−1.82, no validator errors). No new code; nothing to decide.
- **S/101 made a full invoice.** Step 1 is that full invoice's corrective to zero, as today
  (`advance-full-invoice.test.ts:898` gives its €90.00 back); step 2 then as above (not run).
- **A second give-back on S/90** restates S/90 again, naming its latest version; giving back the
  rest takes it to zero by differences, one «Pago a cuenta» line (ran). After step 1, nothing more
  can go back on S/101: it holds nothing.
- **S/90's quarter already filed.** The substitution carries S/90's own date of operation
  (`record-correction.ts:448-453`, read), as for any ticket given back after its quarter: nothing
  new. The email's draft leaves this case out ("Left out: … a deposit paid in an earlier quarter",
  `:584-589`); not asked of the adviser.
- **Two advances on S/101.** Both open once S/101 is emptied; each is given back on its own ticket.
- **S/90 given back in part before the meal.** S/101 took off what S/90 then stood at; step 2
  restates S/90 from its latest version (read, `record-correction.ts:391-397`; not run).
- **S/90's record refused by AEAT and replaced:** Correct invoice reaches the replacement, as for
  any ticket (`packages/core/src/correction-target.ts`, read by the first draft, not re-read).

### 3.5 Words (lane rule 4: say what failed, never what to do)

Today's `advance.taken_off_final_invoice` words tell staff where to go ("First open Refund on
{receipt}…", "Reopen the bill, then refund it.", `apps/till/src/i18n/codes.ts:752-755`,
`:1304-1322`, read), and one becomes false under §3.1 ("Refund on this ticket or invoice still
refunds money from this payment"). They become facts only (mine, for the watcher to check):

- S/101 still holds money: "This payment on account was taken off the table's bill S/101, which
  still holds €49.50 paid on it." / «Este pago a cuenta se descontó en la cuenta de la mesa S/101,
  en la que aún quedan 49,50 € pagados.»
- S/101 not fully paid (with or without reopening): "…, which is not fully paid yet." / «…, que
  aún no está pagada del todo.» This drops the owner's 25 Nov "Reopen the bill, then refund it."
  (`docs/backlog/fiscal.md:102-104`) under the newer rule 4; Reopen bill stays a button (D3).
- S/101's correction still open: "…, whose refund is still under way." (a new `finalCorrectionOpen`
  parameter) / «…, cuya devolución aún está en curso.»
- Nothing left on an unpaid S/101 (§3.1's unchanged case): "…, and nothing paid on it is left."

### 3.6 Decisions for the watcher (Route B)

- **D1, one press or two.** (a) Two: €49.50 on S/101, then €5.50 on S/90 (**recommended**: both
  windows exist; nothing new to fail half-way). (b) One €55.00 press on S/101 that also opens and
  files S/90's correction. Cost of (b): two corrections in one give-back, each with its own legs,
  and a card refund failing on one of them; about 150 more lines.
- **D2, category sales.** Ran: the €30 case moves category sales by −€10.00 under "payments on
  account" (−€10.00) instead of under the dishes; the VAT summary and totals are right. (a) Accept
  (**recommended**: the declared figures and the bill's figures are right; this is a management
  report). (b) Book a corrective of a taken-off advance against the dishes of the ticket that took
  it off; not sized, in `packages/reporting`.
- **D3, the owner's "Reopen the bill, then refund it."** (a) Replace it with the fact, as above
  (**recommended**: rule 4 is the owner's newer rule). (b) Keep it.

### 3.7 Task B1, tests, changed checks, size

One task, one pull request, test first through the real Give money back route:

- The example: €49.50 on S/101 files the R5 to zero; €5.50 on S/90 files the R5 by substitution
  (15.00/1.50, replacing 20.00/2.00, no validator errors); the bill reads €16.50 received.
- Refused before and while: S/101 still holding money; S/101 settled with its correction open;
  each through preview, Open, the lines read and a leg. Plain refund and bill refund refused after.
  §3.1's unchanged case still gives the plain refund.
- A second give-back, then the rest to zero; F/13 (R1 to Acme, sent); two advances; a tip alone;
  S/90 given back in part before the meal; D2 as decided.
- Pictures, looked at: the restated S/90 on 58 and 80 mm, Find a bill's view, Spanish and English,
  light and dark; F/13's R1 on A4.

**The probe (ran, main 310da16fc6).** In this worktree I made `refuseTakenOffAdvance` pass, and
`refusePlainRefundOfAdvance` refuse with `tender.refund_of_advance`, once the taking-off ticket was
settled, held nothing and had no correction open. Probe cases appended to
`advance-corrections.test.ts` and `advance-full-invoice.test.ts` (€30 deposit, €120 meal) printed:
the rest to zero `{kind:"I", total:"-90.00"}`; the plain refund 409 `tender.refund_of_advance`; S/90
for €10 `{kind:"S", total:"20.00"}`, record 18.18/1.82, the paper above; received 20.00; €5 more
`{kind:"S", total:"15.00"}` naming the latest version; the rest `{kind:"I", total:"-15.00"}`, one
«Pago a cuenta» line; F/13 `R1` −18.18/−1.82; the bill refund 409 `bill.refund_of_advance`. Before
emptying, the probe also printed today's refusal (`finalMoneyLeft: "90.00"`): the failing case
looks different. Then `pnpm exec vitest run --maxWorkers=4` over the 234 `apps/server` test files
naming "advance", any case (10,572 tests): 7 failed, the same seven the first draft's probe found, each the
unfiled refund this replaces: `advance-corrections.test.ts:694`, `:992`, `:1042`;
`advance-final.test.ts:497`; `advance-full-invoice.test.ts:681`, `:898`;
`give-back-api.test.ts:285`. Reverted with `git checkout --` (status clean). Each becomes a case
of the filed route, at least as strict. Not run: `apps/till` (its words tests, found by grep:
`apps/till/src/i18n/codes.test.ts:1306-1440`, `apps/till/src/state/bill-payment.test.ts:527-577`,
`apps/till/src/till-app-bill-payments.test.ts:9110`), core (untouched), reporting.

**Size:** about 35 lines in `advance-taken-off.ts`, about 25 of words; about 300 lines of tests with
the seven rewritten. No core, printing, schema or sale-path change, so it does not wait for A1883
or A1884.

## 4. Route A, if the owner chooses it

The first draft's design, with the four gaps the fresh-context read found closed.

**4.1 Trigger and the stored mark.** A give-back on S/101 above what its own payments hold, up to
those plus its advances' payments. Open stores the advances it backs out in a new
`invoice_corrections` column (`packages/db/src/schema/invoice-corrections.ts`). This replaces the
first draft's D9, reading a back-out from SR/8's lines, which misfires: a whole credit (Reopen bill,
cancel) also copies the deduction line reversed (`cancel-credit.ts:117`, `reversedLines` at
`:158-197`, read), `wholeInvoice` is not stored (`record-correction.ts:111` is an input; no such
column in `sales`), and a give-back of everything makes the same rows.

**4.2 Legs from S/90's payment.** S/101's own payments first, then each backed-out advance's.
Refused today in `checkCorrectionLeg` (the correction's sale must be the leg's,
`invoice-correction-legs.ts:196`, read) and `tender-refund-reservation.ts:375`; Give money back
lists only S/101's payments (`give-back-read.ts`, `waysOf`). Every reader of
`invoiceCorrectionRefunds` (10 product files, `rg -l`) assumes the refund's sale is the
correction's: S/90's paper lists only refunds of its own correctives (`sale-payments.ts:62-73`,
read); the bill's received leaves out advance payments' legs (`bill-balance.ts:206-235`, read).
Each is changed and tested for a leg on another ticket's payment.

**4.3 Filing.** In `fileCorrectionIn`'s one transaction, when completed legs pass S/101's own
money: each advance to zero (by differences, one line; F/13 an FR to Acme, sent), then SR/8 with
total −(money back − the advances' standing) = −€33.00, its lines the give-back's over the dishes
(−€55.00) plus each deduction line reversed (+€22.00), VAT −30.00/−3.00. Today the total is the
money given back (`invoice-corrections.ts:537`, read), and so are `money_short`'s cap (`:172-182`)
and `checkLegFileable`'s (`invoice-correction-legs.ts:213`): all three take the backed-out standing.
Core: `restatesWithinLines` admits a deduction line taken exactly to zero (its price is clamped to
0, `restatement-lines.ts:52`, read, so today that files by differences); the partial-history check
and `previewCorrectionAmounts` stop spreading a backed-out deduction over the dishes.

**4.4 The paper.** `readRestatedInvoice` books everything a give-back naming no dish filed as the
«Rebaja» (`restated-invoice.ts:127-145`, read): −€33.00, not −€55.00. Leaving the deduction row off
then adds to €38.50 and is refused `sale.correction_history_unusable` (`:193`). Fix: a row naming a
deduction line counts against that line even then, and a deduction line at zero is left off: «Rebaja
−55,00», total 16,50. Plus a new label for the amount line's breakdown, in five languages.

**4.5 Figures.** A backed-out advance's `left` (`bill-advances.ts:403`) is its payment less its
legs, read from §4.1's column, so the bill reads €16.50 received. This read is on the sale path.

**4.6 Give-backs that do not fit one press.** After SR/8 a later give-back restates S/101 again,
paid from S/90's payment. But if S/101 reached zero first (€49.50, later €5.50; or **File now** after
S/90's card refund failed, with only S/101's €49.50 back), its next corrective would file by
differences, since an earlier one was (`record-correction.ts:391-397`, read): +€16.50 on a ticket at
zero. Not built; the rest goes by Route B's path. So Route A includes Task B1.

**4.7 Decisions (Route A only).** **DA1**, F/13's back-out: R4 reason "other" (recommended: nothing
was cancelled; the €22.00 is declared on SR/8) or R1 "article_80". **DA2**, more than one advance:
back them all out (recommended: no deposit line left on SR/8). **DA3**, SR/8's amount line: print
"Rebaja −55,00 · Pago a cuenta S/90 ya no descontado +22,00" (recommended: the email draws it) or
−33,00 alone.

**4.8 Tasks and size** (estimates, the first draft's 250 lines being about a third of the work):
A1 = Task B1; A2 core (restatement reversing a deduction, about 150 lines); A3 the column, Open,
caps and legs with their readers (about 200); A4 filing two records, figures (about 150); A5 the
paper and label, pictures (about 80). About 650 lines of product code and 1,100 of tests, one
pull request per task. A2-A5 go after A1883 and A1884 land (all three edit `receipt-document.ts`
and `invoice-layout.ts`), plus one AEAT test-service run of SR/7 then SR/8, a new record pair.

## 5. Beside the other work

**A1883** (being built) prints a deposit's own base and VAT under its row, counting only the
deposit's correctives written before the printed document, in the order rows were written
(`feat/a1883-advance-own-figures` 4da62a45e0, read). Under Route B, S/101 and its corrective to
zero are written before S/90's substitution, so both still print «Base 20,00 · IVA 10 % 2,00».
**A1884** prints S/101's corrective to zero (its D7) and S/90's last corrective to zero (its D3,
«Pago a cuenta» kept). Route B edits none of their files.

## 6. Docs

`docs/backlog/fiscal.md:94-104` (today's unfiled refund and its refusal) is rewritten to the
chosen route, with its decisions under the area's `## Decisions and deliberate limits`. The
manual-route plan (`docs/superpowers/plans/2026-11-21-advance-manual-route.md`) gets a dated
pointer. The guide's "Refund from a receipt" (`apps/server/src/guide/en/table-service.md:517` and
its Spanish twin) gets one sentence on what is filed. For the desk: under Route B, the email's
question 8 fallback says S/90 is corrected "by differences"; Waitron files it by substitution.
