# Make it a full invoice: credit the receipt, then issue a full invoice (TILL-REDESIGN-FISCAL) Implementation Plan
> **20 December 2026 · A2109.** The [owner’s later decision](../../backlog/fiscal.md#a447-a-part-payment-whose-payer-wants-a-receipt-is-an-advance)
> supersedes the bill advance examples below. The line reads “Payment on account” in English
> and «Pago a cuenta» in Spanish. Where required, the filing description is «Pago a cuenta».
> The owner’s 16:31 correction also supersedes the receipt heading below. The advance receipt
> omits the table and order number, including on its emailed A4 copy.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

Status: written 2026-11-28 for lane A; revised the same day after one fresh-context review and the watcher's read; cleared by the watcher on 2026-11-28 11:07 (the watcher's entry of that time in `~/waitron-campaign/questions.md`). Revised on 2026-11-29 on the owner's instruction, "Stop letting these refusals creep in. We can always file a correction even if the original has been refused", to remove every refusal keyed on AEAT's answer (A-D3, N8, Tasks 3.1, 3.4 and 4.5). FISCAL: the owner lands every
pull request. Lane A builds it. It replaces lane A's `~/waitron-campaign/till-fiscal-f3-plan.md` from
F3-1a on; F3-0 (verifactu#158, merged, every case `Correcto`) needs no undoing.

**A1692's answers: a credit AEAT refused as future-dated, replaced by a negative R5 "S" (AEAT's test
service, 2026-11-30 20:24–20:32 UTC, run
[46505646480](https://github.com/waitron-io/verifactu/actions/runs/46505646480) on verifactu `main`
`a128390`, mode `refused-credit-replacement`, exit 0).** Two cases, each its own installation and
chain, one record per request. (a) A receipt (F2) of €9.00 at 10 % dated today: `Correcto`. Its credit
(F2, −€9.00) dated tomorrow: `Incorrecto`, `CodigoErrorRegistro` 1112, "El campo
FechaExpedicionFactura es superior a la fecha actual.", and not found on lookup. An R5 "S" dated today,
chained after the refused credit, naming its number and date (01-12-2026), with the same figures
(−€8.18 base, −€0.82 VAT, −€9.00 total) and `BaseRectificada`/`CuotaRectificada` 0.00: `Correcto`.
Then a full invoice (F1) of €9.00 to the customer dated today: `Correcto`. (b) The same with a receipt
of €12.00 at 10 % and 21 % dated yesterday, the credit, the R5 "S" and the F1 carrying
`FechaOperacion` yesterday: the same four answers. Every accepted record was found once on lookup,
`Correcto`. So AEAT's test service accepts a negative R5 "S" naming a credit it refused and holds no
record of, and a full invoice after it. **Not shown:** the order Waitron would file in, where the full
invoice is written with the credit and so comes before the R5 "S" in the chain (the run filed the F1
after it); and the adviser's view of the R5 "S" as the right document. What follows from it is
PR 6b, for approval: the full invoice is put right first, then the credit.

**A1715's answers: PR 6b step 1, the refused credit and full invoice put right in Waitron's order
(AEAT's test service, 2026-12-01 08:28–08:37 UTC, run
[46607297856](https://github.com/waitron-io/verifactu/actions/runs/46607297856) on verifactu `main`
`a1d340a`, mode `refused-reissue-repair`, exit 0). PASS against step 1's rule.** Two cases, each its
own installation and chain. (a) A receipt (F2) of €9.00 at 10 % dated today: `Correcto`. Its credit
(F2, −€9.00) and a full invoice (F1) of €9.00 to the customer, both dated tomorrow and sent in one
request: each `Incorrecto`, `CodigoErrorRegistro` 1112, "El campo FechaExpedicionFactura es superior a
la fecha actual.", and not found on lookup. Then an R4 "S" dated today replacing the refused F1, same
customer and figures, `BaseRectificada`/`CuotaRectificada` 0.00: `Correcto`. Then an R5 "S" dated today
replacing the refused credit, its negative figures, rectified 0.00: `Correcto`. (b) The same from a
receipt of €12.00 at 10 % and 21 % dated yesterday, all four records carrying `FechaOperacion`
yesterday: the same answers. The receipt, R4 "S" and R5 "S" of each case were found once on lookup.
So AEAT's test service accepts the full invoice put right first and the credit after, which is PR 6b's
order, and an R4 "S" replacing a full invoice it refused: the run A1407's switch waited for (step 2 is
the owner's call). **Not shown:** the adviser's view of the R4 "S"/R5 "S" as the right documents.

**Goal:** staff open a past receipt, press **Make it a full invoice**, type the customer, and Waitron
issues, in one transaction, a negative receipt that cancels what the receipt still stands at and an
ordinary full invoice for the same lines naming the customer; the F3 code leaves `main`.

**Architecture:** a new column on `sales` lets the credit carry a negative total, and a new append-only
table ties the receipt, its credit and its full invoice together. Core writes the pair; the Veri\*Factu
backend files the credit as a negative F2 and the full invoice as an F1, both dated with the
receipt's day. The receipt keeps its payments; the credit and the full invoice moved no money.

**Tech Stack:** TypeScript, Drizzle on `node:sqlite`, Hono server routes, Lit till, Vitest,
`@waitron/verifactu` (the library repo `waitron-io/verifactu` for PR 0).

**Spec:** `docs/superpowers/specs/2026-11-28-corrections-by-substitution-design.md`, decisions D6–D10
only. Also the till
redesign spec `docs/superpowers/specs/2026-11-26-till-handheld-redesign-design.md` §7.4, §7.12 item 2,
§13, frames `bf` and `q` 4.

**Base.** `main` at `2bfa7a34e3`. Every line number below is that commit's and was read, not run,
unless a command is named.

**Words.** A *receipt* is a simplified invoice (AEAT's F2). A *full invoice* names the customer (F1).
A *corrective* corrects an earlier invoice (R1, R4, R5). The *credit* is the new negative receipt
(a negative F2) that cancels what the receipt still stands at. The *swap* is the whole act: credit
plus full invoice. The receipt's *standing value* is what it is worth now: its filed figures, or its
replacement's, minus every corrective already filed against it. A *replacement* here always means
the "Put this right" replacement of a receipt AEAT refused (an R5 "S", called Q37 in the code),
never anything this plan adds. *FechaOperacion* is the record's "day the sale happened" field.

---

## 1. Should this exist?

1. **The need.** The owner approved Make it a full invoice on 26 November (till spec §7.12 item 2,
   Status line 7–9) and on 28 November chose this route over the F3: "i like the second route where
   we refund the receipt and replace it with an F1. That is much cleaner. Let's go that way and
   confirm with the adviser." (spec D6), and "leave it in a branch but remove it from main" (D9).
   AEAT's own words support the route: «En el caso de que se realice un abono de la factura
   simplificada (mediante el envío de un registro negativo con clave "F2"), la factura emitida en
   sustitución de esta tendrá que informarse con la clave "F1".» (AEAT procedures FAQ, design §6).
   **Once PR 6 lands** staff can turn one past receipt, including one already partly refunded, into a
   company invoice, by print or email, and later refunds go on that invoice. A receipt that is an
   advance is built by PR 7 (one the table's invoice has taken off stays refused), and a receipt
   that took an advance off by PR 8. PR 9 builds a receipt closed as a deferred payment (Task 9.1)
   and a receipt still unpaid (Task 9.2). **Still unavailable** for good (D7): one full invoice for
   several receipts.
   **Simplest alternative:** the accountant issues the invoice by hand, outside Waitron's numbering
   and record chain; it does not meet the ask. Keeping the unused F3 code on `main` costs every
   reader below a second exclusion to maintain, so removing it is the smaller thing.
2. **True size (estimated, not counted).** PRs 1a and 1b remove about 3,100 lines (four whole test files of
   1,886 lines, `wc -l`, and about 800 matching lines in 87 other files, `rg -c`). PRs 2–9 add about 2,400 product lines and 5,000 test lines across roughly 60 files (each
   PR's own estimate is in its heading); PR 2 alone regenerates
   `packages/db/drizzle/0000_baseline.sql` and `meta/0000_snapshot.json` (generated), dropping the
   F3's table and adding the new ones. Later changes to money readers touch one more table
   (`sale_reissues`) than today; the F3's table goes, so the count of such tables does not grow.
3. **Who approved it.** The owner's words above are recorded in the spec's §1 table (session
   waitron-84, 2026-11-28). D2's "Anyone who takes orders (Recommended)" is the owner's
   answer recorded at `~/waitron-campaign/questions.md:691` (2026-11-28 05:42). This plan's own
   decisions in §2 are mine; the watcher cleared them on 2026-11-28 11:07, and the owner's 2026-11-29
   instruction (Status line) changed A-D3 and N8. P9-1, whether unpaid receipts are built, is the
   owner's: "Build the unpaid ones too", 2026-12-02, recorded in `~/waitron-campaign/questions.md`,
   the entry "## WATCHER 2026-12-02 20:08 — PR 9 P9-1: the owner wants the unpaid receipts built
   too".

---

## 2. Decisions, each with a default

"Owner" or "adviser" marks who should see it. Everything else is mine, on the default given.

| # | Decision | Default |
| --- | --- | --- |
| **Lane A's D1–D8 under the new route** | | |
| A-D1 | How many receipts per full invoice | One (spec D7). Several receipts would need one FechaOperacion for several days, which the record has one field for |
| A-D2 | Who may | Anyone allowed to take orders, as when choosing a full invoice at payment (`till-working-order-routes.ts:243-247`), plus the zone check. No supervisor PIN: the credit moves no money. Answered by the owner: "Anyone who takes orders (Recommended)" (`~/waitron-campaign/questions.md:691`, the watcher's 2026-11-28 05:42 entry) |
| A-D3 | Which receipts | Any receipt in this venue's records, of any age, from this box or an earlier main box, whatever AEAT has answered about it or not yet answered, refused only as Task 3.3 lists; none of those refusals depends on AEAT's answer (owner, 2026-11-29: "We can always file a correction even if the original has been refused") |
| A-D4 (owner) | A receipt with a refund | **Inverted.** Admitted at its standing value. Refused only when nothing is left (every euro given back), while a refund is open or a card refund is still pending |
| A-D5 (adviser) | The sale's date | Both new records carry the receipt's day in FechaOperacion when it is earlier than today (spec D10). Same day: no FechaOperacion on either, as `record-sale.ts:276-281` and `backend.ts:313-316` already decide. Kept because it matches Waitron's existing rule that a sale counts in its real day's VAT period (owner, 2026-11-14, as the plan review cites it; I did not read that record). Against it, AEAT's own worked example of a substitution done as a credit then a new invoice (option 2) leaves the date blank on the credit: «Tipo Factura: F1 / Fecha Operación: dejar en blanco / Fecha expedición: 18/10/2024 / Desglose IVA: se indicará el importe que se rectifica con signo contrario» (AEAT procedures FAQ, option 2, example 1; design §6). The adviser is asked (question 15); PR 0 cannot settle it |
| A-D6 | A refund after the swap | An R1 on the full invoice (R1 "S" once plan 1 lands), the money paid back from the receipt's payments. The F3's "money back with no corrective" path goes |
| A-D7 | Advances | Refused by PRs 3–6. An advance's receipt is built by PR 7 (rules there; refused once the table's invoice has taken it off). A receipt that took an advance off is built by PR 8 (P8-1 to P8-8). A receipt closed as a deferred payment, and one still unpaid, are built by PR 9 (Tasks 9.1 and 9.2) |
| A-D8 (adviser) | Series | Full invoice: the full-invoice series. Credit: the receipt series (`standard`), which `recordSale` already requires for a sale naming nobody (`record-sale.ts:250`). Question 15 asks |
| **New** | | |
| N1 | Storage | Option (b), §4: column `sales.credits_sale_id` plus table `sale_reissues`, whose columns name an original, a credit and a full invoice so plan 2 can reuse it (Seams section) |
| N2 (owner) | Money | The receipt keeps its payments and stays the one place a payment, refund or debt is recorded. The credit and the full invoice moved no money: no "owed", "waiting for payment" or outstanding reader lists either. Correctives of the full invoice count against the receipt, as a replacement's do today (`correctives-of.ts:16-21`). §4 works the reason through |
| N3 | Daily reports (sales, VAT summary, top sellers, categories, counts) | Leave both out. They net to zero by construction (the credit is the exact negative of the full invoice), so totals are unchanged, and items are not counted three times. The full invoice's later correctives are counted, as a replacement's are (`business-day.ts:210-217`) |
| N4 | VAT return, corrections list, accountant workbook, tax-office list | Count both, each on the receipt's day (§6). These list every record AEAT holds |
| N5 | Standing lines | From the stored figures: each receipt line (its replacement's, if any) plus every corrective line naming it, **at the receipt's own line numbers** (gaps allowed: `sale_lines_line_no_ck` is only `>= 1`, `sales.ts:321`), so `correctionTargetLines`' pairing by line number (`cancelled-lines.ts:215-226`) holds for the full invoice as it does for a replacement. The money left on each line comes from `readCorrectionAmountHistory` and `remainingLines` (`correction-allocation.ts:189`), the readers refunds already use. **Quantity:** no corrective stores units returned: every real give-back writes the whole line's quantity with the money taken ("an amount correction's quantity is the scope shown, never units returned", `correction-history.ts:446-448`), and the dish cancels `cancelsAndFreeByLine` reads (`cancelled-lines.ts:167`) are not read for a unit count here. So a line keeps its quantity and is charged what is left, printing like a discount; a line that refunds took down to nothing is left off, while a line stored at €0.00 stays (a free item, or a divided set menu's own row until none of its price is left on its dishes). **Base:** at each rate refunds touched, the base the split has left is shared over the lines still standing by what is left of each, so the bases add up to the split (taking each line's base less its own refunds was a cent off after some refunds, and the refund reader then refused it); a rate nothing was taken from keeps each line's own base. After one of two chips is given back, the full invoice prints "2 × chips", list €6.00, charged €3.00. The owner sees that in PR 6's pictures. VAT breakdown: the filed breakdowns summed per rate, passed to `recordSale` explicitly. _2026-12-05 (A1642, keep given back): a line refunds took to nothing now stays on the full invoice and its credit at 0.00 under its list price; the rest of N5 stands._ |
| N6 (adviser) | Delivering the credit | Print: the full invoice, then the credit, on the chosen printer's device's receipt printer. Email: the full invoice only; the credit stays printable from Find a bill. Asked whether the customer must be given the credit. _2026-12-11 (A2011 part 2): email now also sends the credit to the same address._ |
| N7 | What the paper names | Full invoice: «Sustituye a la factura simplificada FS/123 de 30/09/2026» and the sale's day (already printed when it differs, `invoice-typing.ts:63-68`). Credit: «Abono de la factura simplificada FS/123 de 30/09/2026». Where a replacement was recorded before the swap, they name its number and date, the document AEAT holds in the receipt's place (`correction-target.ts:7-11`) |
| N8 | AEAT refuses the receipt after the swap (it was still queued) | No refusal is added for it: the credit and FF/12 already filed stay as they are, and later corrections still go on FF/12, since `correctionTargetFor` answers FF/12 for the receipt (Task 2.2). PR 4c removed the Fiscal filing page's `fiscal.remedy_invalid` refusal for a reissued receipt (`applyCorrectiveInvoice`, `record-remedy-corrective.ts`) and the same half of `recordReplacement`'s check, so such a receipt is put right like any other refused receipt (the watcher's 2026-11-30 00:28 entry, applying the owner's 2026-11-29 rule); the credit half of the same check stays (N10) |
| N9 | Cancel or Reopen the receipt's bill after the swap | A paid or deferred receipt's bill is settled, so Cancel and Reopen bill are refused `working_order.not_placed`. An unpaid receipt's bill is still placed (PR 9): Nothing was served files an R1 and Reopen bill an R4 on the full invoice, as on a printed full invoice, and the receipt is never annulled. |
| N10 | Correcting the credit itself, and a credit AEAT refuses | Refused everywhere: `recordCorrection`, the correction preview and `recordReplacement` refuse it (`sale.correction_not_admitted`, reason `credit`). `correctionTargetFor` answers the credit itself rather than throwing, so the Fiscal filing page's replacement path (`applyCorrectiveInvoice`, `record-remedy-corrective.ts`) refuses a credit with its own `fiscal.remedy_invalid` by the sale's `credits_sale_id` (PR 3b adds that check; `correctionTargetFor`'s alone let a credit through). A credit AEAT refuses for a future date (`1112`) gets no fix offered (`put-right.ts` answers `none`/`credit`), and its filing case's wording says Waitron cannot issue a replacement for it with the right date and the tax adviser decides; a credit refused for its operation description (`1100`) is offered the description fix, as any F2 (PR 3b's review: the server already files it). **PR 6b (built 2026-12-01) changes the `1112` half:** once AEAT holds the receipt and the full invoice made with it, the credit is replaced by a negative R5 "S" |
| N16 | A full invoice from a swap that AEAT refuses | **Today** `FULL_INVOICE_REPLACEMENT_ON` is `false` (`put-right.ts:35`) (2026-12-01: switched on, #4882, A1407.): the Fiscal filing page offers it whatever it offers any full invoice for that refusal, and where that is nothing (a `1112` refusal, among others), its filing case says, EN: "The tax agency refused full invoice FF/12, made from receipt FS/123. Waitron cannot put it right; your tax adviser decides what to issue." / ES: «La Agencia Tributaria rechazó la factura FF/12, hecha a partir del tique FS/123. Waitron no puede corregirla; tu asesor fiscal decide qué emitir.» A refund meanwhile goes as it would on any full invoice refused with nothing Waitron can fix. **Once the switch is on**, its R4 "S" replacement (A1407) stands in its place. `correctionTargetFor` goes receipt → full invoice → its replacement, and `correctivesOf(receipt)` counts the full invoice's correctives except its replacement, plus the replacement's correctives, mirroring its own first two branches. A refused credit made with it is replaced only once this full invoice, and the receipt, are held (PR 6b). |
| N11 | Find a bill | The credit is a new type `receipt-credit`, "Credit of a receipt" / «Abono de factura simplificada», included under the Correctives filter; the full invoice is `full-invoice`, as any F1 |
| N12 | Fiscal regime with no records (`fiscal-none`) | Not offered: `creditAdmissionFor` answers `unsupported`, as its `correctionAdmissionFor` does (`fiscal-none/src/backend.ts:80-82`) |
| N13 | F3 removal scope | Remove everything that issues an F3 or treats a sale as one. Keep the code that reads or repeats AEAT's record shape, F3 included, as the library does: `verifactu_records.facturas_sustituidas` and its round trip (`registro-row.ts:200`, `:446`) and check `verifactu_records_facturas_sustituidas_f3_ck` (`schema/verifactu-records.ts:148-153`); the remedy's copy of it (`record-remedy-http.ts:113`, `:184`, `:206`); returned invoices' typing (`returned-invoices.ts:75`); the put-right reading of a record's type (`put-right.ts:60`); the remedy's list of types (`record-remedy-facts.ts:113`); the Fiscal filing screen's kinds (`dashboard/fiscal-filing-screen.ts:123`, `fiscal_filing.kind.F3` at `dashboard/strings.ts:361`, `:765`); and the doc sentence at `correction-record-type.ts:6`, which stays true. Archive branch `archive/f3-canje` |
| N14 | Customer details on the full invoice | Typed fresh on §7.4's screen; nothing on the receipt names a customer |
| N15 | Receipt facts on the full invoice | Copied from the receipt: guest count, department, trading name and whether it prints (`record-sale.ts:57-62`), and its operation description (`readSaleOperationDescription`) (Since PR 7a, 2026-12-01: the description the receipt, or its replacement, was filed with, from the fiscal seat's `filedOperationDescription`; `readSaleOperationDescription` only where the seat has none.) |

---

## 3. What carries over from lane A's F3 plan

**Unchanged:** the till button and its place (lane O's R3 if on `main`, else today's
`till-ticket-view.ts:1150` actions); §7.4's details screen (lane O's O5 fields without O5's save, or
today's `TillInvoiceRecipientDialog`) with the Print or Email choice; the confirmation line ("Full
invoice FF/12 for Acme SL is printing on Office" / "sent to …"); the route frame (preview and write,
`take-orders` plus the zone check, `requireEconomicWrite`, `prepareIssueClock`,
`refuseUntilRecordable`, `checkedInvoiceRecipient`, `requireTaxpayerDomicile`, the live `full`
series); the refusals "not a receipt" and "voided"; delivery through the existing
per-sale paths; the repair path for a refused record; the paper line «Sustituye a la factura
simplificada …» and the sale's date; the till guide EN/ES; A556 deleted; pictures beside frames `bf`
and `q` 4 at 390 px, light and dark, then lane P's read, then the owner; the overlap proposal with
lane O; D2 and D3.

**Changed:** the guard that re-derived the VAT breakdown (now N5: passed explicitly, so it cannot
differ); D4 (inverted); D5 (both records dated); D6 (R1 on the full invoice); D7 (refused, built later);
lane A's AEAT-has-not-accepted refusals are gone (A-D3: no refusal depends on AEAT's answer, owner
2026-11-29).

**Dropped:** `recordSubstitution`, `FacturasSustituidas`, `sale_substitutions`, every "leave the F3
out" filter, `readInvoiceTyping` gaining `"F3"`, the four F3 codes, the 05:49 D4 option, and F3-1a's
"copy the receipt's lines and refuse a different breakdown" guard.

---

## 4. Storage, and where the money sits

`sales_total_ck` reads `total >= 0 or corrects_sale_id is not null` (`packages/db/src/schema/sales.ts:171`),
so a negative sale needs a link column. A CHECK cannot read another table.

- **(a) The credit as a corrective of the receipt** (`corrects_sale_id` set). It passes the check and
  `correctivesOf` counts it for free, but every reader that reads `corrects_sale_id` as "R1/R4/R5"
  would mistype it: the tax-office kind (`tax-office-list.ts:63-73`), Find a bill's type
  (`find-bill-transactions.ts:84-89`), the counts (`counts.ts:17-19`), `readInvoiceTyping`
  (`invoice-typing.ts:76-110`), and `correctionAdmissionFor`, which would then admit an R5 against a
  record that is an F2. It also forbids a sale day on it (`sales_supply_day_ck`, `sales.ts:152-155`),
  so D10 could not be filed. A marker column would be needed anyway.
- **(b) Chosen.** `sales.credits_sale_id` (nullable, foreign key to `sales.id`, restrict, unique),
  with `sales_total_ck` widened to `total >= 0 or corrects_sale_id is not null or credits_sale_id is
  not null`, and a new check `sales_credit_ck`: `credits_sale_id is null or (corrects_sale_id is
  null and replaces_original = 0 and counterparty_tax_id is null and total < 0)`. Plus table
  `sale_reissues(id, original_sale_id unique, credit_sale_id unique, invoice_sale_id unique,
  created_at)`, append-only ledger, with a trigger refusing a row whose credit does not credit the
  receipt or whose full invoice names no customer or corrects something. Every reader that follows
  `sale_substitutions` today follows `sale_reissues` instead (§5): a mechanical swap of one join.

**Money (N2), worked.** Receipt FS/123 on 30 September: 1 beer €3.00, 2 chips €6.00, total €9.00 at
10 % (€8.18 + €0.82), paid by card. On 1 October the beer is refunded: R5 −€3.00 (−€2.73, −€0.27);
the receipt stands at €6.00 (€5.45 + €0.55). On 2 October it is made a full invoice:

| Document | Total | Base / VAT | Moves money? |
| --- | --- | --- | --- |
| Credit FS/140 (receipt series), FechaOperacion 30/09 | −€6.00 | −€5.45 / −€0.55 | no |
| Full invoice FF/12, Acme SL, FechaOperacion 30/09: 2 chips | €6.00 | €5.45 / €0.55 | no |

The receipt still owes €9.00 − €3.00 = €6.00 and holds €9.00 paid, €3.00 refunded: unchanged. If the
credit were counted against the receipt, it would owe €0.00 with €6.00 kept, and a reader computing
"refundable" from it would offer the €6.00 back. A refund of one chips on 5 October is an R1 on FF/12,
−€3.00; `correctivesOf(FS/123)` then includes it through the new branch, so the receipt owes €3.00,
exactly as a replacement's correctives work today.

---

## 5. Every reader of `sale_substitutions` today, and its rule now

PRs 1a and 1b remove each F3 clause; PRs 4a–4c add the new one where the right column says so. Lines are `main`'s.

| Reader | Today | After PRs 4a–4c |
| --- | --- | --- |
| `packages/core/src/list-outstanding-sales.ts:55` | leaves an F3 out | leaves out `credits_sale_id is not null` and a full invoice in `sale_reissues` |
| `apps/server/src/orders-list.ts:177-178` (walk-up sales) | same | same as above |
| `packages/reporting/src/business-day.ts:207-208` (`notSubstituteClause`, used `:234`, `:243`) | leaves an F3 out of every daily report | `notReissuedClause`: leaves out both (N3) |
| `packages/reporting/src/vat-movements.ts:159` | leaves an F3 out | no clause: both count, on their FechaOperacion (§6) |
| `apps/server/src/accountant-export.ts:490-496` | leaves an F3 out of a range | no clause: both listed under `saleVatDay` (`:446-454`), the receipt's day |
| `apps/server/src/tax-office-list.ts:72`, `:130-136` | types F3; lists the receipts it replaced | credit typed F2 and the full invoice F1 as today's `KIND` does; one column `reissueOf` names the receipt on both |
| `apps/server/src/find-bill-transactions.ts:36-52`, `:84-89`, `:104-105` | an F3's scope follows its receipts | scope follows `credits_sale_id` and `sale_reissues`; type `receipt-credit`; `listed` true for a credit |
| `apps/server/src/invoice-lookup-api.ts:51`, `:69`, `:105` | leaves an F3 out | no clause: the lookup joins `sales.working_order_id` (`:66-67`), which a full invoice from a swap does not carry, so it is never listed; a test pins that |
| `apps/server/src/orders-detail.ts:447-460` | "substitutes" beside the receipt | a `reissue` block: the full invoice and the credit, numbers, totals, who |
| `apps/server/src/receipt-presentation.ts:18-28` | follows an F3 back to its receipts' card payments | follows a full invoice or credit back to its receipt |
| `apps/server/src/receipt-deferred-payment.ts:24-36` | same, for bank details | same |
| `apps/server/src/deferred-close.ts:275-284` | `substituted` state | No `reissued` state: see P9-7 |
| `apps/server/src/advance-taken-off.ts:66-76` | an F3 never took an advance off | neither credit nor full invoice is named; PR 8 maps a reissued receipt to its full invoice |
| `apps/server/src/cancel-credit.ts:66-73`, `:100-104` | refuses a cancel of a replaced receipt (`replaced`) | A paid or deferred receipt's bill is settled, so Cancel and Reopen bill are refused `working_order.not_placed`. An unpaid receipt's bill is still placed (PR 9): `correctionTargetFor` answers the full invoice, on which Nothing was served files an R1 and Reopen bill an R4, as on a printed full invoice, and the receipt is never annulled (N9) |
| `packages/core/src/correction-history.ts:182-189`, `correction-eligibility.ts:43-51` | refuses correcting a replaced receipt or an F3 | gone: corrections redirect (`correctionTargetFor`); a credit is refused (N10) |
| `packages/core/src/record-replacement.ts:85-91` | refuses replacing an exchanged receipt | gone; no `reissued` refusal replaces it (N8) |
| `packages/fiscal-verifactu/src/handover-return.ts:121`, `:174`, `:238`, `:607`, `:642` | walks and copies F3 rows on a handover return | walks `credits_sale_id` and `sale_reissues`, copies `sale_reissues` rows, conflict key `original_sale_id` |
| `apps/dashboard/src/api/live-queries.ts:167`, `:195`, `:210`, `:230`, `:251`, `:275`; `apps/till/src/api/live-connection.ts:101` | table name in the dependency lists | `sale_reissues` |
| `packages/db/src/correctives-of.ts:16-21` and its copy `packages/db/triggers/core.sql:117-129` | — | two more branches mirroring the first two: the full invoice's correctives except its replacement, and that replacement's correctives (N16) |
| `packages/core/src/correction-target.ts:12-18` | replacement, else itself | receipt → full invoice → its replacement when reissued; else replacement; else itself (a credit answers itself; correcting it is refused elsewhere, N10) |

Readers of a missing `sale_settlements` row also see the pair: `find-bill-transactions.ts:104-105`
(above), `invoice-document.ts:76-79` and `:198` (the paper's payment block: PR 5b makes a full
invoice from a swap print its receipt's payments), `till-sale.ts:227-231` (reads by working order;
the pair has none), `tender-refund-balance.ts:37-39` (by the refunded sale, always the receipt).

---

## 6. Dates across a quarter (D10)

`computeVatReturn` counts a movement that belongs to the period and was made by its last day
(`vat-return.ts:32-35`); a movement made later for an earlier period goes on the corrections list of
the period it was made in (`vat-return.ts:15-18`). An ordinary invoice belongs to
`coalesce(supply_day, issue day)` (`vat-movements.ts:47-50`), and one issued after the period for a
supply day in it is reached by the second seed (`:131-133`). With receipt FS/123 €9.00 on 30 September
and the swap on 2 October:

| | With D10 (both dated 30/09) | Control: credit undated |
| --- | --- | --- |
| Q3 return | €8.18 / €0.82 (the receipt) | same |
| Q4 return | nothing from the swap | **−€8.18 / −€0.82** (the credit belongs to Q4) |
| Q4 corrections list | two rows "Issued after its sale's period", −€8.18/−€0.82 and +€8.18/+€0.82 | one row, +€8.18/+€0.82 |
| Accountant workbook | all three under 30/09 (`saleVatDay`, `accountant-export.ts:446-454`) | credit under 02/10 |

The control column is what PR 4a's test prints when its control builds the credit without a day: it
is the failing case, and it differs from the expected one.

---

## Global Constraints

- FISCAL: the owner lands every PR. Full review ceremony (risk triggers: fiscal invariants,
  migrations, cross-package contract), two Codex run-it angles in `/finish-branch`.
- Only PR 2 rebuilds core's starting migration (`pnpm --filter @waitron/db db:generate`, which runs
  `migration-baseline rebuild --set core`); its first line says "Needs a venue reset". On a rebase
  conflict in the baseline, `git checkout --ours` then rerun.
- After each schema change run, unedited: `scripts/schema-constraints.test.ts`,
  `scripts/append-only-triggers.test.ts`, `scripts/behavioural-triggers.test.ts`,
  `scripts/starting-migrations.test.ts`, `scripts/append-only-migration-sets.test.ts`,
  `scripts/classification-complete.test.ts`, `scripts/two-file-foreign-keys.test.ts`,
  `scripts/id-columns-are-references.test.ts`, `packages/composition/src/composition.test.ts`,
  `packages/fiscal-verifactu/src/inmutabilidad.test.ts`.
- Never edit `packages/fiscal-verifactu/src/inmutabilidad.test.ts` or a golden huella.
- Money in whole cents (`decimalToCents`, `centsToDecimal`); sums in exact `Decimal`.
- One `withTransaction` per request; awaits on it in turn, never `Promise.all`.
- A rejected write's test asserts the domain error code. A name-filtered run needs a bare `--`
  before `-t`.
- `packages/fiscal-verifactu/src/backend.ts` is 957 lines (cap 1,000): new backend code goes in a new
  file. `apps/till/src/screens/till-ticket-view.ts` is 1,246 of its 1,250 cap
  (`scripts/product-file-size-limits.json:36`): the new action goes in a new file.
- New error codes are registered in their package's `errors.ts`, each with English and Spanish till
  wording; English-only code; the box word rules.
- Every commit `git commit -s`; branches `feat/a-full-invoice-<n>-<slug>`.
- `correctivesOf` is on the sale path (`settle-sale.ts:52`): PR 2's body has a line
  "Sale-path read changed: yes", naming the added lookup by `sale_reissues_original_key`.

## Review Focus

1. **Two tills press Make it a full invoice on one receipt at once.** One swap wins; the other is
   refused `sale.reissue_not_admitted` (reason `already_reissued`) with no invoice number used.
   Test in Task 3.3 (the waiting side starts only after the holding side says it holds the lock).
2. **The swap straddles the business-day cutover or midnight.** Both documents carry one instant
   (`prepareIssueClock` freezes one reading, `issue-clock.ts:14-25`), so daily totals never split.
   Test in Task 3.3.
3. **A receipt partly refunded on a shared free item or a divided set menu.** The full invoice's
   lines add up exactly to the standing breakdown at the cent, and its paper prints the reduced
   line. Test in Task 3.2.
4. **A refund pressed on the receipt after the swap.** It files an R1 on the full invoice and pays
   from the receipt's payments; a refund already open when the swap is pressed refuses the swap.
   Tests in Tasks 4.5 and 3.3.
5. **The full invoice reprinted later from Find a bill** shows the receipt's payments, not "owed".
   Test in Task 5.3.

---

## Docs-only change D (with this plan's commit; exempt from the PR ceremony)

Dated pointers, never rewrites, each one line beginning "**2026-11-28:**" and linking this plan:
the till redesign spec §7.12 item 2 (`2026-11-26-till-handheld-redesign-design.md:612-618`, "the
receipt is not cancelled and the new invoice is not a second sale") and its §13 note (`:1323-1328`,
"`recordSubstitution` … has no route yet"); `docs/compliance/verifactu-findings.md` §10.2
(`:739-768`). Branch, `commit -s`, fast-forward `main`, push. Check `pnpm exec prettier --file-info`
reports each path `"ignored": true` before relying on a clean format check.

---

## PR 0 (verifactu repo, about 2 hours): AEAT's answer first

Like F3-0 (verifactu#158, `be5ccf2aab`). Runs in parallel with PR 1.

### Task 0.1: live mode `credit-then-full-invoice`

**Files:** Modify `scripts/live-aeat.mjs` (reuse `submitChainedProbe`, from #158), `scripts/live-aeat.test.mjs`,
`.github/workflows/live-aeat.yml` (the mode list).

As built (2026-11-30, verifactu#163): Steps 1 and 2 were dropped under the owner's rule of 30 November that test tooling gets no tests of its own (`~/waitron-campaign-shared/lane-rules.md`); the mode was run offline against the fake and is proved by its live run.

- [ ] **Step 1: Write the failing tests** in `scripts/live-aeat.test.mjs`, against the fake as #158's
  do: mode `credit-then-full-invoice` builds, each case in its own installation and chain, one record
  per request:
  - (a) F2 +€9.00 (10 %: €8.18/€0.82) today; F2 −€9.00 (−€8.18/−€0.82) today, no FechaOperacion; F1
    €9.00 today naming a Spanish NIF, no FechaOperacion.
  - (b) F2 +€12.00 at two rates (10 %: €5.00 gross → €4.55/€0.45; 21 %: €7.00 → €5.79/€1.21)
    yesterday; F2 −€12.00 at both rates today with FechaOperacion yesterday; F1 €12.00 today with
    FechaOperacion yesterday.
  - In (a) and (b) the credit and the full invoice carry the **same** `FechaHoraHusoGenRegistro`,
    as the build will send them: both are written with one frozen clock (`issue-clock.ts:22-30`) and
    `backend.ts` files `generadoEn: sale.issuedAt` (`:334`). The test asserts the two values equal.
  - (c) control, reported only: an F2 −€9.00 today with FechaOperacion **tomorrow**, which AEAT is
    expected to refuse; its answer shows the service reads FechaOperacion on these records at all.
  - (d) reported only: (b)'s F1, then an R4 "S" replacing it (same figures, FechaOperacion
    yesterday, `ImporteRectificacion` 0.00): the record N16 would send for a swap's full invoice AEAT
    refused.
  - (e) reported only: (b)'s negative F2, then an R5 "S" replacing it with the same negative figures:
    what putting a refused credit right would send. N10 builds no such path whatever the answer; the
    answer goes to the adviser.
  - Verdict: exit 0 only when every record of (a) and (b) is `Correcto` and the lookup finds each once,
    accepted, with the hash sent; every request of (c) gets a readable answer. A Madrid day change
    between a case's first and last record stops the run, as #158's does.
  - Assert the library's `validate` returns no errors for each record of (a) and (b).
- [ ] **Step 2:** `node --test scripts/live-aeat.test.mjs` — Expected: the new cases FAIL (mode unknown).
- [ ] **Step 3:** Implement the mode.
- [ ] **Step 4:** `node --test scripts/live-aeat.test.mjs && npm run lint && npm run format:check` — all pass.
- [ ] **Step 5:** Commit, PR, merge by the owner, then `gh workflow run live-aeat.yml --repo waitron-io/verifactu --ref main -f mode=credit-then-full-invoice`.

**What it shows, and what it does not.** It shows only whether AEAT's test service accepts these
records. It does not show which quarter AEAT or the adviser puts the credit and the full invoice in:
that is D10's question for the adviser. No PR waits on it (nothing is filed for real before
go-live). A refusal of (a) or (b) goes to the watcher the day the run ends, and PR 6, which makes the
action reachable, waits for the owner's answer. (c), (d) and (e) are recorded in the PR thread
whichever they are.

---

## PR 1a (waitron, FISCAL, half a day; about −300 product lines, −500 test lines): the F3's readers go

Tasks 1.1–1.2c. Code only, no schema change. The archive branch below is pushed before PR 1a.

## PR 1b (FISCAL, half a day; about −400 product lines, −1,900 test lines, four whole files of 1,886 among them): the F3's writer and codes go

Task 1.3, after PR 1a.

### Both

Code only, no schema change and no reset: after it, `sale_substitutions` is still in the schema but
nothing reads or writes it, and PR 2 drops it in its own rebuild.

**First:** `git push origin <main's SHA at branch time>:refs/heads/archive/f3-canje`, then
`git ls-remote origin refs/heads/archive/f3-canje` shows that SHA. Record it in the PR body. The
branch is never deleted by `/land-branch` (it is not the PR's branch). Nothing on `main` calls
`recordSubstitution` outside core and the backends (`rg -n "recordSubstitution\(" -g '!*.test.ts'`
finds `record-substitution.ts`, `backend.ts:706`, `fiscal-none/src/backend.ts:76`,
`fake-backend.ts:243`, the interface `fiscal/src/backend.ts:517` and the gate list
`start-clock-gate.ts:13`), so no remaining code depends on it. The verifactu library's F3 stays.

Leaves: nothing changes for anyone; no box can hold an F3 (no route ever wrote one); A556 is moot,
so Task 1.3 deletes it from `docs/backlog.md:281-283` and `docs/backlog/fiscal.md:1031-1041`, and its
mentions in `docs/backlog/till.md:1960`, `:1990`.

### Task 1.1: package readers lose their F3 clauses

**Files:** Modify `packages/reporting/src/business-day.ts:205-209`, `:232-247`;
`packages/reporting/src/vat-movements.ts:159`; `packages/core/src/list-outstanding-sales.ts:27-28`, `:55`;
`packages/core/src/correction-history.ts:182-189` (and the `replaced` sentence of its doc, `:56-58`);
`packages/core/src/correction-eligibility.ts:34-52` (`requireFullInvoiceOriginal` keeps its corrective
check only); `packages/core/src/record-replacement.ts:85-91`;
`packages/fiscal-verifactu/src/handover-return.ts` (the five sites in §5);
`packages/reporting/test/fixtures.ts:457` and the F3 cases in each package's tests.

- [ ] **Step 1:** Delete the test cases that seed an F3 (they assert the exclusions going away). List
  them by `rg -n "saleSubstitutions|sale_substitutions|recordSubstitution" packages/{reporting,core,fiscal-verifactu}`.
  Every other case stays unedited.
- [ ] **Step 2:** Remove the clauses. `sale.correction_not_admitted`'s reason `replaced` stays until
  Task 1.3.
- [ ] **Step 3:** `pnpm --filter @waitron/reporting --filter @waitron/core --filter @waitron/fiscal-verifactu exec vitest run`
  — read the `Tests` count; all pass.
- [ ] **Step 4:** Commit.

### Task 1.2a: server reports and lists lose their F3 clauses

**Files:** `apps/server/src/{orders-list,tax-office-list,accountant-export,advance-taken-off}.ts`
(sites in §5; `tax-office-list.ts`'s `F3` kind and `substituted` column go, with their i18n keys and
the `tax-office-list.kinds.e2e.test.ts` F3 case), and the F3 cases of their tests.

- [ ] Steps as Task 1.1; verify with `pnpm --filter @waitron/server exec vitest run <each changed test file>`. Commit.

### Task 1.2b: Find a bill, the invoice lookup, the order detail and Cancel

**Files:** `apps/server/src/{find-bill-transactions,invoice-lookup-api,orders-detail,cancel-credit}.ts`
and the F3 cases of their tests (`find-bill-transactions.test.ts`, `zone-core-capabilities.test.ts`,
`transaction-receipt-api.test.ts`).

- [ ] Steps as Task 1.1. Commit.

### Task 1.2c: payment lookups and the live lists

**Files:** `apps/server/src/{receipt-presentation,receipt-deferred-payment,deferred-close}.ts`;
`apps/dashboard/src/api/live-queries.ts` (six entries); `apps/till/src/api/live-connection.ts:101`;
their tests (`receipt-presentation.test.ts`, `receipt-deferred-payment.test.ts`,
`deferred-close-refusal.test.ts`, the three `tender-refund-*` suites, `live-queries.test.ts`).
The server test files that only call `recordSubstitution` (of the 18 that
`rg -l "sale_substitutions|saleSubstitutions|recordSubstitution" apps/server/src -g '*.test.ts'`
lists at `2bfa7a34e3`) are finished in Task 1.3.

- [ ] Steps as Task 1.1, plus `pnpm --filter @waitron/dashboard exec vitest run src/api/live-queries.test.ts`
  and the till's `live-connection` tests. Commit.

### Task 1.3: the writer and its codes go

**Files:** Delete `packages/core/src/record-substitution.ts`, `record-substitution.test.ts`,
`packages/fiscal-verifactu/src/substitution-path.e2e.test.ts`, `canje-path.e2e.test.ts`. Modify
`packages/core/src/index.ts:26`; `packages/core/src/errors.ts:57`, `:123`, `:138-150`
(`sale.already_substituted`, `sale.substitution_not_admitted`; reason `replaced` at `:33`);
`packages/fiscal/src/backend.ts:510-521`; `packages/fiscal-verifactu/src/backend.ts:693-~800`
(`recordSubstitution`); `packages/fiscal-verifactu/src/errors.ts:329-334`
(`fiscal.substitution_unsupported`; `fiscal.sale_not_recorded` stays, `recordVoid` throws it,
`backend.ts:500-502`); `packages/fiscal-none/src/backend.ts:76-78`;
`packages/fiscal/src/testing/fake-backend.ts:243-~260`; `apps/server/src/start-clock-gate.ts:13`;
`apps/server/src/invoice-correction-legs.ts:29-33` (`replaced`); the till's `replaced` wordings
(`apps/till/src/i18n/codes.ts:1098`, `:1442`); `scripts/alert-codes.test.ts:62`, `:77`;
`scripts/corrective-sums.test.ts:115`; every other test `rg -l "recordSubstitution"` lists. Docs:
A556 deleted (`docs/backlog.md:281-283`, `docs/backlog/fiscal.md:1031-1041`, mentions at
`docs/backlog/till.md:1960`, `:1990`).

- [ ] **Step 1:** Delete and edit as listed.
- [ ] **Step 2:** `rg -n "recordSubstitution|substitution_not_admitted|already_substituted|substitution_unsupported|substitutedSaleIds" packages apps scripts`
  — Expected: no output. `rg -n "F3|[Ss]ustitu" packages apps -g '!*.test.ts'` — Expected: only N13's
  kept lines (list each hit and the N13 entry it belongs to in the PR body; any other hit is
  removed). `rg -n '"replaced"' packages/core/src apps/server/src apps/till/src/i18n`
  — Expected: no reason `replaced` left (a different word's match is read and named in the PR).
- [ ] **Step 3:** Typecheck the changed packages (`pnpm --filter <pkg> typecheck`) and run their
  changed suites, then `pnpm exec vitest run scripts/alert-codes.test.ts scripts/corrective-sums.test.ts
  apps/server/src/clock-unconfirmed-gate.test.ts` (root project).
- [ ] **Step 4:** Commit.

---

## PR 2 (FISCAL, about a day; about +180 product lines and −120 for the F3's table, +400 test lines, plus the regenerated baseline and snapshot): storage — nothing writes it yet

The one venue reset of this plan: the F3's table is dropped and the new column and table added in
one rebuild of core's starting migration.

### Task 2.0: the F3's table goes (in the same rebuild)

**Files:** Modify `packages/db/src/schema/sales.ts:405-426`; `packages/db/src/index.ts:191`;
`packages/db/src/classification.ts:40`; `packages/migrations/migrations.manifest.json:12`;
`scripts/append-only-triggers.test.ts:61`; `scripts/schema-constraints.test.ts:241-242`, `:436`;
the demo fixtures `packages/country-es/test-fixtures/demo/madrid-before-move.{en,es,manifest}.json`
(regenerate them the way their generator says, not by hand); delete
`packages/db/src/schema/sale-substitutions.test.ts`; regenerate the baseline (Task 2.1 regenerates it again; the PR needs one reset).

- [ ] **Step 1:** Edit, then `pnpm --filter @waitron/db db:generate`.
- [ ] **Step 2:** Run the Global Constraints' schema guards and `pnpm --filter @waitron/db exec vitest run`.
- [ ] **Step 3:** `rg -n "sale_substitutions|saleSubstitutions" packages apps scripts` — Expected:
  only historical docs remain (none under `packages`, `apps`, `scripts`).
- [ ] **Step 4:** Commit.

### Task 2.1: the column, the table, their checks

**Files:** Modify `packages/db/src/schema/sales.ts` (column `creditsSaleId: id("credits_sale_id")`
with foreign key `sales_credits_fk` restrict, unique index `sales_one_credit_uq`, `sales_total_ck`
widened and `sales_credit_ck`, both as §4; table `saleReissues` with
`sale_reissues_original_key`, `sale_reissues_credit_key`, `sale_reissues_invoice_key` declared with
`uniqueIndex`, not `unique`, so `indexed by` can name them (SQLite names a UNIQUE constraint's index
itself), and three foreign keys restrict); `packages/db/triggers/core.sql` (trigger `sale_reissues_check_pair` BEFORE INSERT:
refuses unless the credit's `credits_sale_id` = `original_sale_id`, the full invoice has
`counterparty_tax_id` not null and `corrects_sale_id` and `credits_sale_id` null, and the receipt
has `corrects_sale_id` and `counterparty_tax_id` null; message
`'a reissue names a receipt, its credit and a full invoice'`; the receipt is always an original,
`corrects_sale_id` null and `counterparty_tax_id` null: a replacement's swap is recorded against the
receipt it replaces); `packages/db/src/index.ts`;
`packages/db/src/classification.ts` (`appendOnly("sale_reissues", "ledger", LEDGER)`);
`packages/migrations/migrations.manifest.json`; `scripts/write-path-tables.json`
(`"sale_reissues": ["packages/core/src/record-reissue.ts"]`; the file is created in Task 3.3, so this
entry lands with Task 3.3, since the guard requires a visible write in every allowed file,
`write-path-tables.test.ts:219`) and the list in that test's doc. `handover-return.ts` also writes
`sale_reissues`, through `insertRow(tx, table, row)` with a variable table name the guard cannot see
(its hedge 1). It is **left unlisted**, as it is for the other ledger tables it copies, and the
test's doc names it as a writer the guard cannot see; the guard lists of
`scripts/append-only-triggers.test.ts` and `scripts/schema-constraints.test.ts`. Test: create
`packages/db/src/schema/sale-reissues.test.ts`; add cases to `packages/db/src/schema/sales.test.ts`.

**Produces:** `sales.creditsSaleId`; `saleReissues` with `originalSaleId`, `creditSaleId`, `invoiceSaleId`.

- [ ] **Step 1: Failing tests** (each asserts the constraint or trigger name through the shared
  refusal helpers): a negative sale with neither link is refused `sales_total_ck`; a credit naming a
  customer, correcting a sale, or with total ≥ 0 is refused `sales_credit_ck`; a second credit of
  one receipt is refused `sales_one_credit_uq`; a credit with a `supply_day` is accepted; a reissue
  row with a mismatched credit, an F1 with no customer, a second row for one receipt
  (`sale_reissues_original_key`), and a second row naming one full invoice each refused; update and
  delete refused (append-only). A positive control: a well-formed credit and row are accepted.
- [ ] **Step 2:** Run `pnpm --filter @waitron/db exec vitest run src/schema/sale-reissues.test.ts src/schema/sales.test.ts` — FAIL.
- [ ] **Step 3:** Implement, `pnpm --filter @waitron/db db:generate`.
- [ ] **Step 4:** Rerun; then the Global Constraints' schema guards and `scripts/write-path-tables.test.ts`. A
  foreign key is proved by a write (CLAUDE.md §3): the accepted control writes through all four.
- [ ] **Step 5:** Commit. PR first line: "Needs a venue reset".

### Task 2.2: `correctivesOf`, the coverage trigger and `correctionTargetFor`

**Files:** Modify `packages/db/src/correctives-of.ts:16-21` (third and fourth branches, mirroring the
first two for the full invoice: its correctives except its replacement, `corrects_sale_id in (select
ri.invoice_sale_id from sale_reissues ri indexed by sale_reissues_original_key where
ri.original_sale_id = ${saleId}) and replaces_original = 0`; and its replacement's correctives,
`corrects_sale_id in (select r.id from sale_reissues ri indexed by sale_reissues_original_key join
sales r indexed by sales_one_replacement_uq on r.corrects_sale_id = ri.invoice_sale_id and
r.replaces_original = 1 where ri.original_sale_id = ${saleId})`; doc updated);
`packages/db/triggers/core.sql:117-129` (the same two branches); `packages/core/src/correction-target.ts`;
`packages/core/src/correction-eligibility.ts`, `correction-history.ts`, `record-correction.ts`,
`record-replacement.ts` (the credit refusal);
`packages/core/src/errors.ts` (reasons `credit` and `reissued` on `sale.correction_not_admitted`;
`reissued` is unused since the 2026-11-29 revision, and PR 3b deletes it);
`scripts/corrective-sums.test.ts` if a new matching line appears. Tests:
`packages/db/src/correctives-of.test.ts`, `packages/core/src/settle-sale.test.ts`, and
`packages/core/src/correction-target.test.ts` (create it, or extend it if lane L's plan 1 created it
first; whichever plan lands second rebases onto the other's cases).

**Produces:** `correctionTargetFor(tx, saleId): Promise<SaleId>`: when `saleId` is a reissued receipt
or that receipt's replacement, the full invoice's replacement if it has one, else the full invoice;
else the replacement; else `saleId` (a credit answers itself). `refuseCreditCorrection(tx, saleId):
Promise<void>` in `correction-eligibility.ts`, throwing `sale.correction_not_admitted`
`{ reason: "credit" }`, called by `admittedHistory` (`correction-history.ts:174-211`),
`recordCorrection` and `recordReplacement`.

- [ ] **Step 1: Failing tests** (rows seeded directly, as the schema allows): `correctivesOf(receipt)`
  counts an R1 of its full invoice and counts neither the credit nor the full invoice; with a
  replacement and a reissue, it counts the replacement's R5 and the full invoice's R1; with the full
  invoice replaced by an R4 "S", it leaves the R4 out and counts an R1 of the R4. A deferred
  receipt reissued, with an R1 of −€3.00 on its full invoice, settles with tenders of €6.00 and is
  refused `sale.tender_shortfall` (`settle-sale.ts:95-100`, due €6.00) with €9.00; the trigger copy
  is proved separately by inserting the `sale_settlements` row directly with €9.00 of tenders:
  refused `COVERAGE_REFUSAL` (`trigger-refusals.ts:15`), accepted with €6.00.
  `correctionTargetFor` answers FF/12 for FS/123 and for FF/12, the R4 when FF/12 has one, and the
  credit for the credit; `recordCorrection`, the preview and `recordReplacement` of the credit are
  refused with reason `credit`, nothing written.
- [ ] **Step 2–4:** Run, implement, rerun (`pnpm --filter @waitron/db exec vitest run` and the core
  files). Read the emitted SQL with `.toSQL()` for one caller (`list-outstanding-sales.ts`) and paste it
  into the PR. Run `scripts/corrective-sums.test.ts` (root project).
- [ ] **Step 5:** Commit.

Leaves: nothing reachable changes; the database can now hold a swap.

---

## PR 3a (FISCAL, half a day; about +200 product lines, +350 test lines): the regime files a credit

Task 3.1.

## PR 3b (FISCAL, about a day; about +350 product lines, +750 test lines): core writes the swap

Tasks 3.2–3.4, after PR 3a. Nothing calls either yet.

### Task 3.1: the regime files a credit

**Files:** Modify `packages/fiscal/src/backend.ts` (two optional members, below);
create `packages/fiscal-verifactu/src/credit-record.ts`, wired from `backend.ts` in two short
methods; modify `packages/fiscal-none/src/backend.ts`, `packages/fiscal/src/testing/fake-backend.ts`,
`apps/server/src/start-clock-gate.ts:8-14` (`"recordCredit"` joins `GATED`). Tests:
create `packages/fiscal-verifactu/src/credit-record.test.ts`; add to `fiscal-none`'s and the fake's
tests; `apps/server/src/clock-unconfirmed-gate.test.ts` gains the writer.

**Produces:**
```ts
export type CreditAdmission =
  | { eligible: true; original: { number: string; issuedAt: string } }
  | { eligible: false; reason: "unsupported" | "missing" | "voided" | "not_simplified"
      | "filing_versions_unusable" };
creditAdmissionFor?(tx: Transaction, saleId: SaleId): Promise<CreditAdmission>;
recordCredit?(tx: Transaction, sale: SaleForFiscalRecord,
  credit: { creditedSaleId: SaleId; operationDate?: string }): Promise<FiscalRecordRef>;
```
Verifactu: `creditAdmissionFor(tx, saleId)` is asked for the sale AEAT holds in the receipt's place
(the replacement when there is one, Task 3.3) and reads that sale's newest alta as
`correctionAdmissionFor` does
(`correction-admission.ts:16-79`): an anulación is `voided`; none `missing`; more than one unfixed
version `filing_versions_unusable`; anything but an F2 or R5 "S" `not_simplified`. AEAT's answer is
not read (A-D3): a version AEAT refused that no fix replaced, one another installation filed that
AEAT has not answered, and one waiting in this installation's own queue are all eligible. No regime
needs the issuing box for this answer, so the member takes none. `recordCredit` throws plain `Error` unless
`sale.counterparty` is null and `sale.total` is negative, re-runs the admission (throwing a new
`fiscal.credit_not_admitted` `{ saleId, reason }`, registered in `fiscal-verifactu/src/errors.ts`;
core refuses first, so staff should never meet it, and the route maps it to 409 with the same
wording as `sale.reissue_not_admitted`), then
files exactly as `recordSale` does (`backend.ts:292-358`), `operationDate` included. fiscal-none:
admission `unsupported`; `recordCredit` returns its recorded ref. Fake: configurable admission;
`recordCredit` stores like its `recordSale`.

- [ ] **Step 1: Failing tests** in `credit-record.test.ts` (real backend, `useVenueDb`): a credit of an
  F2 queues one alta `TipoFactura` F2, `ImporteTotal` −9.00, `Desglose` −8.18/−0.82, no
  `FacturasRectificadas`, `FechaOperacion` the handed day when earlier, none when the same day; the
  library's `validate` returns no errors; credits of an R5 "S" admitted; a version AEAT refused that
  no fix replaced, and an earlier installation's version in each unanswered state, are admitted and
  credited (one F2 alta written and queued); refusals: voided, no record, F1, R5 "I", two unfixed
  versions (each asserting its reason and that no record and no number were written); a pending
  version in this queue admitted.
  `inmutabilidad.test.ts` and `write-path.e2e.test.ts` unedited.
- [ ] **Steps 2–4:** run, implement, rerun `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/credit-record.test.ts src/write-path.e2e.test.ts src/inmutabilidad.test.ts`,
  plus fiscal-none's and the fake's suites and the gate test.
- [ ] **Step 5:** Commit.

### Task 3.2: the receipt's standing value

**Files:** Create `packages/core/src/receipt-standing.ts`, test `receipt-standing.test.ts`.

**Produces:**
```ts
export interface ReceiptStanding {
  /** The receipt as AEAT holds it: the receipt, or its replacement. */
  standsAs: SaleId;
  number: string;           // formatInvoiceNumber of standsAs
  issuedAt: string;         // standsAs's issue instant, ISO
  issuedOffsetMinutes: number;
  operationDay: string;     // coalesce(replacement.supply_day, receipt.supply_day, receipt's filed date)
  total: Decimal;           // standsAs total + Σ correctivesOf totals
  vatBreakdown: VatBreakdownLine[]; // Σ per rate of the same rows' stored vat_breakdown
  lines: RecordSaleLine[];  // positive, the receipt's own lineNo kept (gaps allowed), correctsLineId null
}
export async function readReceiptStanding(tx: Transaction, receiptId: SaleId): Promise<ReceiptStanding>;
```
Lines (N5): read the history with `readCorrectionHistorySources(tx, standsAs)` (`correction-history.ts`,
the history refunds use plus the stored lines, figures and set-menu parts it was read from, so
nothing is read twice) and `remainingLines(history)` (`correction-allocation.ts:189`): each line's
gross left. Both refuse a history they cannot read (`sale.correction_history_unusable`).
- **Which lines stay:** a line stored above €0.00 is dropped once its gross left is 0. A line stored
  at €0.00 stays, except a divided set menu's own row once none of its price is left on its dishes.
- **Base:** at a rate nothing was taken from, each line keeps its own base. At any other rate, the
  base the split has left (the split's base less every allocation's base at that rate) is shared
  over that rate's standing lines by their gross left with `shareByWeight`, as the refund
  allocator shares a base, so the bases add up to the split (`remainingLines` has already refused a
  base left outside 0..the gross left at the rate).
- **Set-menu parts:** a dish keeps its `setMenuPart` less what corrective lines took of it
  (`partsTaken`). A dish row does not record which set menu it belongs to, so the total taken is
  shared over the divided set menus' own rows by price (as `top-sellers.ts` shares it) and each
  row's part goes down by its share: the parts still add up to nothing. A part that would end up
  above 0 is refused.
- Otherwise a line keeps its stored quantity, `unitPrice`, and as `listGross` its own `listGross`,
  else its `lineGross`; `lineGross` is what is left. Each line keeps its `lineNo`; `parentLineNo`
  keeps naming the parent's number, and a child whose parent was dropped keeps it too. The credit's
  lines are the same rows negated, at the same numbers.
- A stored split carrying a surcharge is refused: no writer stores one, and this reader does not
  carry it forward.
- **Split:** a rate whose base and VAT net to nothing is left out, unless a standing line holds
  that rate, in which case it stays at €0.00/€0.00, since a sale whose line holds a rate its split
  lacks cannot be refunded.

`operationDay` uses the same expression as `saleVatDay` (`accountant-export.ts:446-454`). The full
invoice copies the lines and breakdown as they stand; its total and breakdown equal the standing
ones by construction. A receipt already reissued stands as its full invoice
(`correctionTargetFor`), so the caller refuses it first (Task 3.3, `already_reissued`).

- [ ] **Step 1: Failing tests** (receipts seeded with `recordSale`; every corrective written as the
  real give-back writes it, through `previewCorrectionAmounts` then `recordCorrection` with the
  preview's lines, the calls `fileCorrectionIn` makes, `invoice-corrections.ts:471`, `:482`, never
  hand-built rows): untouched receipt (§4's €9.00: lines and breakdown equal the receipt's); the beer
  refunded whole (2 chips at line 2, no line 1, €6.00, €5.45/€0.55); €3.00 given back on the chips
  line (one of two chips): "2 × chips", list €6.00, charged €3.00, quantity 2;
  €1.00 goodwill on the chips (chips line €6.00 list, €5.00 charged, `lineTotal` €4.54; breakdown
  €7.27/€0.73); a shared free item's share (CLAUDE.md §3, A445) and a divided set menu, each with
  a partial refund, summing exactly; a receipt with a replacement (lines from the replacement, its
  number and day); `operationDay` from a receipt issued the next day for the day before
  (`supply_day`); a receipt given back whole (total €0.00, no lines).
- [ ] **Steps 2–4:** run, implement, rerun `pnpm --filter @waitron/core exec vitest run src/receipt-standing.test.ts`.
- [ ] **Step 5:** Commit.

### Task 3.3: core writes the swap

**Files:** Create `packages/core/src/record-reissue.ts`, test `record-reissue.test.ts`. Modify
`packages/core/src/record-sale.ts` (extract its body into an internal
`writeSale(tx, backend, input, file)` where `file` is the backend call and an optional
`creditsSaleId` is written to the row; `recordSale` passes `backend.recordSale`, behaviour
unchanged), `packages/core/src/index.ts`, `packages/core/src/errors.ts`
(`"sale.reissue_not_admitted": { saleId: string; reason: ReissueRefusal }`, with `invoiceSaleId`
added for `already_reissued` as built on 30 November, and the unused
`reissued` reason of `sale.correction_not_admitted` deleted),
`scripts/write-path-tables.json` (Task 2.1's entry), `scripts/alert-codes.test.ts` only if it scans
the new file.

**Interfaces:**
- Consumes: Task 3.1's `creditAdmissionFor`/`recordCredit`; Task 3.2's `readReceiptStanding`;
  Task 2.2's `correctionTargetFor`.
- Produces (the admission is asked for `standing.standsAs`, the replacement's record when the
  receipt was replaced, and `recordCredit`'s `creditedSaleId` is that same sale; the row's
  `credits_sale_id` and the link's `original_sale_id` are always the original receipt):
```ts
export type ReissueRefusal =
  | Extract<CreditAdmission, { eligible: false }>["reason"]
  | "already_reissued" | "is_credit" | "nothing_left" | "correction_open" | "refund_pending"
  | "advance" | "takes_off_advance" | "unpaid";
export interface RecordReissueInput {
  origin: SaleOrigin; nodeId: NodeId;
  receiptSaleId: SaleId;
  receiptSeriesId: SeriesId;   // the node's live `standard` series
  fullSeriesId: SeriesId;      // the node's live `full` series
  counterparty: Counterparty; recipientAddress: string;
  operatorId: string; clock: TrustedClock;
  locale: string; invoiceLocales: string[]; operationDescription: string;
}
export async function previewReissue(tx: Transaction, backend: FiscalBackend,
  receiptSaleId: SaleId): Promise<{ standing: ReceiptStanding }>;
export async function recordReissue(tx: Transaction, backend: FiscalBackend,
  input: RecordReissueInput): Promise<{ creditSaleId: SaleId; invoiceSaleId: SaleId }>;
```
`previewReissue` first maps a replacement to the receipt it replaces, so the swap is always
recorded against the original receipt. It refuses, in this order, before anything is written: not
found (`sale.not_found`);
a credit (`is_credit`); not a receipt: names a customer, is a corrective other than a replacement, or
is a full invoice (`not_simplified`); voided (`voided`); a `sale_reissues` row (`already_reissued`);
an open `invoice_corrections` row for it (`correction_open`); a `pending` refund of its payments
(`refund_pending`); an advance or a deduction line (`advance`, `takes_off_advance`); unpaid: no settlement, or a tender of method
`deferred` (a bill closed as a deferred payment, `deferred-close.ts:161-173`) (`unpaid`); `creditAdmissionFor` ineligible (its reason); standing total €0.00 (`nothing_left`).
`recordReissue` runs `previewReissue`, then in this order: the credit through `writeSale` with
`file = backend.recordCredit`, `creditsSaleId` set, total and breakdown the standing's negated, lines
`reversedLines`' shape with `correctsLineId` null, `settlement: deferred`, `operationDate` the
standing's day, the receipt's facts (N15); the full invoice through `recordSale`, positive, the
customer and address, `settlement: deferred`, the same `operationDate` and facts; then the
`sale_reissues` row, a unique violation translated to `already_reissued`. Both calls use the one
clock the caller passes (`prepareIssueClock`'s), so they carry one instant.

- [ ] **Step 1: Failing tests** (fake backend, `useVenueDb`): §4's example writes credit −€6.00
  (`credits_sale_id` FS/123, `supply_day` 30/09, standard series) and FF/12 €6.00 (full series,
  customer, `supply_day` 30/09) and one row; both `issued_at` equal; each refusal above with its
  reason and no row, number or record written (count `sales` and each series' last number before and
  after); two writers on one receipt: the second, started after the first signals it holds the write
  lock, gets `already_reissued` and no number; a refused admission leaves no number.
  `record-sale.test.ts` unedited.
- [ ] **Steps 2–4:** run, implement, rerun `pnpm --filter @waitron/core exec vitest run src/record-reissue.test.ts src/record-sale.test.ts`.
- [ ] **Step 5:** Commit.

### Task 3.4: end to end through the real regime

**Files:** Create `packages/fiscal-verifactu/src/reissue-path.e2e.test.ts`.

- [ ] **Step 1:** Tests: `recordReissue` against `VerifactuBackend` queues, after the receipt's alta,
  an F2 alta of −€6.00 and an F1 alta of €6.00 with `Destinatarios`, both with `FechaOperacion`
  30/09 when the swap is 02/10 and neither on the same day; both chained after the receipt; the
  library's `validate` empty for both; a receipt AEAT refused that no fix replaced is swapped like
  any other, its credit and full invoice both queued.
  **A refused full invoice, switch off (N16, today's path):** FF/12 refused `1112`; the put-right
  offers no fix (N16's filing-case wording is Task 4.5's, which adds it), and a refund opened from
  FS/123 ends as `give-back-full-invoice.test.ts` asserts for an F1 refused with nothing to fix.
  **Switch on:** FF/12 refused `1112`, then put right by its R4 "S" through the Fiscal filing page's
  path; a refund opened from FS/123 then files
  an R1 naming the R4, and `correctivesOf(FS/123)` counts that R1 and not the R4. **A refused credit
  (N10):** FS/140 refused; the put-right offers no fix, the remedy route refuses `fiscal.remedy_invalid`,
  `recordReplacement` of FS/140 is refused `credit`, and no record is written.
- [ ] **Step 2:** `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/reissue-path.e2e.test.ts src/inmutabilidad.test.ts` — pass (the path exists since 3.3; this is the cross-package proof). The proof by deletion of `recordCredit`'s own admission call is Task 3.1's: its refusal cases call `recordCredit` directly, while here core's `previewReissue` asks `creditAdmissionFor` first.
- [ ] **Step 3:** Commit.

Leaves: nothing reachable changes.

---

## PR 4a (FISCAL, half a day; about +40 product lines, +300 test lines): the reports

### Task 4.1: outstanding and daily reports leave the pair out

**Files:** Modify `packages/core/src/list-outstanding-sales.ts`, `packages/reporting/src/business-day.ts`
(`notReissuedClause()`: `s.credits_sale_id is null and not exists (select 1 from sale_reissues ri
indexed by sale_reissues_invoice_key where ri.invoice_sale_id = s.id)`, used where
`notSubstituteClause` was). Tests: `list-outstanding-sales.test.ts`, reporting's sales,
`vat-summary`, `top-sellers`, `category-sales` and `counts` suites (one case each).

- [ ] **Step 1: Failing tests:** after §4's swap on its day, outstanding lists nothing; the day's
  totals, VAT summary, top sellers (2 chips, no beer, nothing extra), categories and counts equal
  the same day without the swap; an R1 of one chips on FF/12 the next day takes €3.00 and one chips
  off that day.
- [ ] **Steps 2–5:** run (FAIL: the pair is listed and counted), implement, rerun, commit.

As built (2026-11-30, #4732): `notReissuedClause()` leaves out only the full invoice; the credit is
left out inside the trading-window read (`saleInTradingWindow`), because testing
`credits_sale_id` on the outer row made a day's report read through `sales_one_credit_uq`. The
voided-sales clause takes neither. Step 1's refund: the writer stores the whole line's quantity with
the money taken (N5), so a €3.00 refund of FF/12's chips takes €2.73 net and no chips off that
day in top sellers, as for any sale; a €6.00 one takes both chips. A fully refunded beer stays in
top sellers at 0.000 and €0.00, as before the swap.

### Task 4.2: the VAT return and corrections list count both on the receipt's day

**Files:** Tests only, unless they fail: `packages/reporting/src/vat-movements.test.ts`,
`vat-return.test.ts`, `vat-corrections.test.ts`.

- [ ] **Step 1: Tests** (§6): receipt 30/09 €9.00, swap 02/10. Q3 return €8.18/€0.82; Q4 return has
  no line from the swap; Q4 corrections list two `issued_late` rows netting to zero. Same-quarter swap
  (receipt 10/10, swap 12/10): Q4 return €8.18/€0.82. Same day: unchanged. **Control:** the credit
  written with no `operationDate` puts −€8.18/−€0.82 in the Q4 return; the test asserts that number,
  so the expected case and the failing one differ.
- [ ] **Step 2:** Run. Expected PASS for the D10 cases (the seeds already reach a later-issued invoice with
  a supply day, `vat-movements.ts:131-133`) and for the control. If a D10 case fails, fix
  `vat-movements.ts`, never the expectation.
- [ ] **Step 3:** Commit.

Leaves: reports right for a swap no one can yet make.

---

## PR 4b (FISCAL, about a day; about +250 product lines, +600 test lines): server readers

Tasks 4.3a–4.4b.

### Task 4.3a: Find a bill and the invoice lookup

**Files:** Modify `apps/server/src/find-bill-transactions.ts` (scope, type, `listed`, `:116-117`'s
type list, `filtered`'s Correctives), the till's Find a bill types and words EN/ES; test
`invoice-lookup-api.ts`'s behaviour only. Tests: each file's suite.

- [ ] **Step 1: Failing tests:** Find a bill lists FS/123, FS/140 as `receipt-credit` and FF/12 as
  `full-invoice`, all three in the receipt's zones only (a device outside them sees none); a refund
  of FS/123 attaches to FS/123, not to the credit; the invoice lookup does not list FF/12.
- [ ] **Steps 2–5:** run, implement, rerun, commit.

### Task 4.3b: the orders list and payment lookups

**Files:** Modify `apps/server/src/orders-list.ts`, `receipt-presentation.ts`,
`receipt-deferred-payment.ts`, `deferred-close.ts`. Tests: each file's suite.

- [ ] **Step 1: Failing tests:** orders list shows neither as a walk-up sale; the full invoice's card
  payment is the receipt's for practice mode and bank details; deferred-close's state reads
  `reissued` from either side.
- [ ] **Steps 2–5:** run, implement, rerun, commit.

### Task 4.4a: the accountant and the tax office

**Files:** Modify `apps/server/src/accountant-export.ts`, `tax-office-list.ts` (`reissueOf`). Tests:
each suite; `tax-office-list.kinds.e2e.test.ts` gains both kinds.

- [ ] **Step 1: Failing tests:** the Q3 workbook lists FS/123, FS/140 and FF/12 under 30/09 and sums
  €9.00; the Q4 workbook lists none of them; the tax-office list types FS/140 F2 and FF/12 F1, both
  `reissueOf` FS/123.
- [ ] **Steps 2–5:** run, implement, rerun, commit.

### Task 4.4b: the order detail, advances, handovers, live lists

**Files:** Modify `apps/server/src/orders-detail.ts` (a `reissue` block; the dashboard's order detail
shows "Made a full invoice: FF/12 Acme SL · credit FS/140", EN/ES), `advance-taken-off.ts` (neither
named), `packages/fiscal-verifactu/src/handover-return.ts`, `apps/dashboard/src/api/live-queries.ts`,
`apps/till/src/api/live-connection.ts`. Tests: each suite; `handover-return.test.ts` gains a returned
swap (rows copied, a held different row a conflict).

- [ ] **Step 1: Failing tests:** the order detail names both; a handover return carries the row;
  each live list names `sale_reissues`.
- [ ] **Steps 2–5:** run, implement, rerun, commit.

As built (2026-11-30, PR 4b): Task 4.3b's bank-details lookup (`receipt-deferred-payment.ts`) and
deferred-close's `reissued` state are not built, because `recordReissue` refuses an unpaid receipt
(`unpaid`), so neither can be reached; both move to Task 9.1. `advance-taken-off.ts` gets no test:
`recordReissue` refuses a receipt that is an advance or takes one off (2026-12-02: since PR 7b an
advance not yet taken off is admitted; see PR 7b's as-built note). The order detail's `reissue`
block carries the two numbers and the customer, not totals or who. The tax-office screen and its CSV
show `reissueOf`; the accountant workbook carries no link column (PR 4c: the credit's row now names its receipt in the existing Original invoice columns). Find a bill gives the swap's full
invoice the receipt's ways of paying. A handover return copies the `sale_reissues` row, and
`handover-return.ts` is its second writer in `scripts/write-path-tables.json`.

## PR 4c (FISCAL, half a day; about +80 product lines, +450 test lines): corrections after the swap

Task 4.5, after PR 4b.

### Task 4.5: corrections after the swap

**Files:** Tests: create `apps/server/src/reissue-corrections.test.ts`. Modify
`apps/server/src/invoice-corrections.ts` (a swap's full invoice is mapped to its receipt before the
settlement checks at `:136-139` and `:236-240`, so a correction opened from FF/12 is the receipt's,
as one opened from a replacement is); `apps/server/src/cancelled-lines.ts` and
`apps/server/src/give-back-read.ts` (no change expected: `correctionTargetLines`,
`cancelled-lines.ts:215-226`, pairs by line number, used at `give-back-read.ts:355` and
`cancelled-lines.ts:296`; N5 keeps the numbers so it holds, and the test proves it);
the filing-case wording for a refused full invoice made from a receipt (N16) in
`packages/fiscal-verifactu` and the dashboard, asserted in both languages here rather than in Task 3.4;
the till wording for reason `credit` (`apps/till/src/i18n/codes.ts`, EN/ES). `recordReplacement`
gains no `reissued` refusal (N8, revised 2026-11-29), so no wording is written for one; N8's open
point is settled here.

- [ ] **Step 1: Failing tests:** Refund pressed on FS/123 after the swap files an R1 naming FF/12, pays
  from the receipt's card, and leaves FS/123 owing €3.00 (§4); Give back on FS/140 refused `credit`;
  Cancel and Reopen of FS/123's bill refused with the code a full invoice's Cancel gets today, the
  test naming and asserting it (N9); FS/123 refused by AEAT
  after the swap: what the Fiscal filing page then offers is asserted as N8's open point is
  settled, and a refund opened from FS/123 still files an R1 naming FF/12; a correction opened from FF/12 itself (Find a bill)
  is accepted and files an R1 paid from the receipt's payments; one of two chips given back through
  the real give-back route before the swap, then the swap: FF/12's lines read "2 × chips", charged
  €3.00 (N5); a dish of FS/123 cancelled after the
  swap: its refund goes on the R1 for that dish's line on FF/12 (the cancel paired by line number),
  and the cancel is paid as CORRECT-FULL-INVOICE §5 rules.
- [ ] **Steps 2–5:** run, implement, rerun, commit.

Leaves: every reader is ready; still no route.

As built (2026-11-30, PR 4c): a swap's full invoice is mapped to its receipt at the routes
(`correctionSaleOf` in `invoice-corrections.ts`, called by `give-back-api.ts` and
`tender-refund-api.ts`), not at the settlement checks; the till sends and saves a card refund
opened from the full invoice under the receipt's id. N16's wording is a `reissued` reason from
`putRightFor`. Task 4.5b, the owner's 08:40 choices: the accountant workbook's credit row fills the
existing Original invoice id and number with its receipt (no new column), and Find a bill's filter
reads "Corrective or credit". The till's Give back wording for a swapped receipt opened from the
receipt is left to PR 6, where the till first learns of the swap.

---

## PR 5a (FISCAL, about a day; about +300 product lines, +450 test lines): the route

### Task 5.1: preview and write

**Files:** Create `apps/server/src/full-invoice-reissue-api.ts` (registered where the other
transaction routes are), test `full-invoice-reissue-api.test.ts`.

**Interfaces:** `POST /api/transactions/:saleId/full-invoice/preview` → `{ number, total, lines,
operationDay }` or a refusal; `POST /api/transactions/:saleId/full-invoice` with `{ recipient,
delivery }` → `{ invoiceSaleId, invoiceNumber, creditSaleId, creditNumber, delivery }`.
Both: `requireSession(…, { action: "take-orders" })`, `gateZones` over the receipt's orders
(`saleScopeInZones`), `refuseUntilRecordable`. The write, in one `withTransaction`:
`requireEconomicWrite`, `prepareIssueClock`, `checkedInvoiceRecipient` (`invoice-selection.ts:48`),
the live `standard` and `full` series (`readLiveSeriesIdTx`), `readSaleOperationDescription` of the
receipt (Since PR 7a, 2026-12-01: the description the receipt, or its replacement, was filed with, from the fiscal seat's `filedOperationDescription`; `readSaleOperationDescription` only where the seat has none.), `recordReissue`; then the delivery inside `optionalDocument` (`optional-document.ts:29-66`):
`delivery` is what `checkedInvoiceChoiceDelivery` accepts (`invoice-choice-delivery.ts:26-65`), with
`invoiceType: "F1"`; receipt paper enqueues FF/12 then FS/140 at the device's receipt printer; A4 or
email reserves FF/12 through `reserveInvoiceDelivery` with `requestKey` `reissue:<invoiceSaleId>`,
and A4 also prints FS/140 at the device's receipt printer (N6). A second press on the same receipt is refused
`sale.reissue_not_admitted` (reason `already_reissued`, its `invoiceSaleId` naming the full invoice
made from the receipt) and writes nothing (as built, 30 November:
what is stored cannot tell a till's own lost answer from another till's press, so the write takes no
request key). Status map: `sale.reissue_not_admitted` and `fiscal.credit_not_admitted` 409, `sale.not_found` 404,
`invoice.recipient_invalid` 400, `fiscal.taxpayer_domicile_missing` 409. As built, 30 November:
the zones are checked with `checkZones` over `resolveTransactionScope` inside the transaction, not
`gateZones`; the delivery choice is checked before anything is filed, so an invalid one refuses the
press; receipt paper prints only where the till's profile may print receipts; and the answer's
`delivery` is null whenever no delivery was recorded, failed sends included. _2026-12-22 (A2011): a full
invoice or credit that queued nothing is now recorded as not delivered; `delivery` is still null._

- [ ] **Step 1: Failing tests:** one per refusal reason (asserting the code and reason); no
  `take-orders` refused; outside the zones refused; the clock not confirmed refused before any read;
  a success writes the pair and queues both records (a route-to-XML case through the real
  regime); a failed delivery still answers success with `delivery: null`; a second press is
  refused `already_reissued` and writes nothing more.
- [ ] **Steps 2–5:** run, implement, rerun, commit.

### Task 5.2: till wording and the adviser's question

**Files:** `apps/till/src/i18n/codes.ts` (every `sale.reissue_not_admitted` reason, and
`fiscal.credit_not_admitted` with the same words, EN/ES, each saying
what happened and what to do: e.g. `refund_pending` "A card refund on this receipt is still waiting
for the card company. Try again once it has finished." / «Una devolución con tarjeta de este tique
aún espera a la entidad. Inténtelo de nuevo cuando termine.»;
`nothing_left` "Everything on this receipt has been refunded, so there is nothing to invoice.");
`codes.test.ts`. Docs: question 15 of `docs/compliance/2026-11-19-adviser-meeting.md` (written by the
design branch) gains, EN and ES: N6 (must the customer be given the credit?), A-D3 (receipts of any
age), the advance and unpaid rules of PRs 7–9.

- [ ] Steps: failing `codes.test.ts` cases, implement, rerun, commit.

Leaves: the route works; no screen calls it.

---

## PR 5b (FISCAL, about a day; about +200 product lines, +350 test lines): the paper

### Task 5.3: both documents say what they are

**Files:** Modify `packages/orders-sales/src/invoice-typing.ts` (`TypedSale` gains `id` and
`creditsSaleId`; `InvoiceTyping` gains `replaces?: { invoiceNumber; issuedAt; issuedOffsetMinutes }`
on a full invoice in `sale_reissues` and `credits?` with the same shape on a credit, both naming
`standsAs` (N7)); `packages/country-es/src/receipt-labels.ts` (`replacesSimplifiedInvoice` and
`creditsSimplifiedInvoice` in all five languages, beside `replacesInvoiceInFull` at `:42`, `:132`,
`:222`, `:312`, `:402`: EN "Replaces simplified invoice {number} of {date}" / "Credits simplified
invoice {number} of {date}"; ES «Sustituye a la factura simplificada {number} de {date}» / «Abono de
la factura simplificada {number} de {date}»; CA, GL, EU translated, and each translation read by
the owner before landing); the receipt, A4 and email layouts that print `corrects`
(`receipt-document.ts:178-183`, `invoice-layout.ts:274-282`, `invoice-email.ts`);
`apps/server/src/invoice-document.ts:193-199` and `apps/server/src/transaction-receipt.ts:258-264`,
where `readTenderBlock` and `readReceiptPayments` read only the sale's own payments and a swap's full
invoice has none: both read the receipt's for it, settled when the receipt is.

As built (2026-11-30, PR 5b): the two labels follow `replacesInvoiceInFull`, not the template
above: the heading on its own, then the number and the date and time (receipt paper: a line of
their own; A4: "heading number · date"). The owner kept this shape on 2026-11-30 17:31. Both documents
name the replacement only when it was recorded before the credit, by `rowid`. That holds on the
box that issued the pair. A box that takes the rows in by handover return writes them by issue
time, so after a clock stepped back it can name a replacement recorded after the swap. The full
invoice also lists the completed refunds of the receipt's correctives and its replacement's, and
leaves off a payment those refunds gave back whole.
_(2026-12-12, A2021: a handover return now writes each batch in filing order, whatever the clock
did. The wrong name remains possible where two boxes' records arrive out of order:
`docs/backlog/replication-cloud.md`, A1342.)_

- [ ] **Step 1: Failing tests:** `invoice-typing.test.ts` (F1 with `replaces`, F2 with `credits`,
  each naming the replacement when one was recorded before the swap); the receipt issuer prints both lines and the sale's
  day on 58 mm, 80 mm and A4, English and Spanish; FF/12's paper shows the receipt's card payment and
  no amount owed; the credit prints as a receipt with negative amounts. Look at each with
  `receipt-look.ts` in both themes where it renders HTML.
- [ ] **Steps 2–5:** run, implement, rerun, commit.

---

## PR 6 (till, about a day; about +400 product lines, +500 test lines; the owner lands: it is the fiscal action's only entry)

### Task 6.1: the action and its place

**Files:** Create `apps/till/src/screens/till-receipt-full-invoice.ts` (the button and its state;
till-ticket-view is at its cap); modify `till-ticket-view.ts:1150` to render it, or lane O's R3
screen if that is on `main`; `apps/till/src/api/*` for the two routes. Tests beside it.

- [ ] **Step 1: Failing tests:** **Make it a full invoice**, hint "for a company" / «para una
  empresa», shows only when the preview answers a standing value; a refusal shows its wording with
  nothing pressed.
- [ ] Steps 2–5: run, implement, rerun, commit.

### Task 6.2: the details screen, delivery and the answer

**Files:** use lane O's O5 field block (`docs/superpowers/plans/2026-11-28-o-o5-invoice-details.md`)
without its save, or today's `TillInvoiceRecipientDialog`; Print (one printer dropdown) or Email.
Tests: the request bodies written literally in a new `apps/till/src/full-invoice-reissue-requests.test.ts`
(a later change to them goes to the owner); the answer "Full invoice FF/12 for Acme SL is printing on
Office" / "… has been emailed to …" (D9 of CORRECT-FULL-INVOICE's wording rule for "is being
emailed"); a refused write keeps the typed details; a write refused `already_reissued` (the
answer to an earlier press was lost, or another till made it first) shows the full invoice the
refusal's `invoiceSaleId` names, not an error (the till's receipt read carries no `reissue` block); Back asks before losing them (`draftScopeFor`).

- [ ] Steps: failing tests, implement, rerun, commit.

### Task 6.3: guide, pictures

**Files:** `apps/server/src/guide/en/table-service.md` and `es/table-service.md`: replace the sentence
at `:142-143` ("Turning a paid bill into a full invoice would correct an invoice already issued, and
Waitron does not offer that correction yet") with a short section under `{#full-invoice}`: open the
receipt from Find a bill, Make it a full invoice, the customer, Print or Email; refunds after go on
the full invoice. Shared `{#id}`. Pictures beside frames `bf` and `q` 4 at 390 px, light and dark,
including a full invoice made from a receipt with one of two chips given back, which prints
"2 × chips" charged €3.00 (N5), so the owner sees it;
lane P's read says "ready for the owner"; shown to the owner, never committed. Also
`apps/server/src/guide/en/fiscal-filing.md` and `es/fiscal-filing.md`, beside **Send the replacement**:
"When AEAT refuses the credit that cancelled a receipt made a full invoice, Fiscal filing offers no
fix: your tax adviser decides what to issue." (N10).

- [ ] Steps: `apps/server/src/guide-content.test.ts` and `scripts/guide-links.test.ts` pass; commit.

Leaves: staff can make a past receipt a full invoice.

### PR 6 as expanded (2026-11-30, lane A; supersedes the file lists of Tasks 6.1–6.3 where they differ)

Revised the same day after one fresh-context review (thirteen findings, all taken). Nobody has
cleared this section yet; the owner lands PR 6.

**What staff can do when it lands:** open a paid receipt from Find a bill, press **Make it a full
invoice** ("for a company"), type the customer, keep receipt paper or choose an A4 printer or email,
press **Make it a full invoice**, and land on the new full invoice with a line saying how it went. A
full invoice made this way can be printed or emailed again from Find a bill like a corrective.
PR 0's run (verifactu#163, mode `credit-then-full-invoice`) is read before this lands; a refusal of
its cases (a) or (b) holds it for the owner.

**Where.** Lane O's R3 receipt screen is not on `main` (lane O's queue, 2026-11-30: next R3), so the
button goes in today's receipt view, `till-ticket-view.ts`'s `.receipt-actions` (about :969), after
Refund (`data-give-back`), as a `wt-button variant="secondary"` whose hint "for a company" sits in a
muted span at its end. R3, when it lands, moves it into frame `bf`'s action list and opens the same
screen. `till-ticket-view.ts` is at 1,066 of its 1,250 cap and `till-app.ts` at 25,167 of 25,250:
each gains only the lines that render or wire the new pieces, and `till-app.ts` gains at most 40.

**Task 6.0 (one implementer, server): email again from Find a bill.** A full invoice made from a
receipt has no working order (`record-reissue.ts:91-101`), so it opens through the by-sale routes,
which email only a corrective (`transaction-receipt-api.ts:57-58`, used at `:105` and `:153`). Widen
`emailsFromFindABill` to a sale that is a `sale_reissues.invoice_sale_id` (its unique index). Tests in
`transaction-receipt-api`'s suite: such a full invoice reports `withEmail` and can be emailed; an
ordinary orderless F1 is still refused `invoice_delivery.corrective_only`.

**Task 6.1 (one implementer): the requests and the button.**
- Create `apps/till/src/api/full-invoice-reissue-api.ts`: `previewFullInvoice(saleId)` →
  `POST /api/transactions/:saleId/full-invoice/preview`, answer `{ number, total, lines,
  operationDay }`; `makeFullInvoice(saleId, { recipient, delivery })` →
  `POST /api/transactions/:saleId/full-invoice`, answer `{ invoiceSaleId, invoiceNumber,
  creditSaleId, creditNumber, delivery }` (`apps/server/src/full-invoice-reissue-api.ts:46-53`). Join
  them to the till's API object the way `invoice-delivery-api.ts` is joined.
- Create `apps/till/src/screens/till-receipt-full-invoice.ts` (`<till-receipt-full-invoice>`): given
  the sale id and the API, it reads the preview, again whenever the sale id changes (an answer for an
  earlier id is dropped) and when the till asks it to (after Refund closes, where
  `till-app.ts:8331-8335` re-reads the refundable payments). While it reads, and when the read fails
  without a refusal, it draws nothing. An answer draws **Make it a full invoice** / «Pasar a factura completa» (lane A's Spanish, read by
  the owner in the pictures) with its hint «para una empresa»;
  pressing it sends `full-invoice-open` (bubbles, composed) with the sale id. A refusal
  (`sale.reissue_not_admitted`, `fiscal.credit_not_admitted`) draws no button and one muted line from
  `codeMessage(code, locale, { reason })`, the reason read from the error as `api/client.ts:669-673`
  spreads it; except `already_reissued`, whose refusal names `invoiceSaleId`
  (`full-invoice-reissue-api.test.ts:425-440`): it draws **Open the full invoice**, which sends
  `full-invoice-show` with that id.
- `till-ticket-view.ts` renders it only for a past receipt (`historical`) whose `invoiceType` is `"F2"`
  and whose `credits` is undefined (`transaction-receipt.ts:249`); a full invoice, a corrective or a
  credit asks for no preview. The ticket view has no API or sale id today (`:167-207`): `till-app.ts`
  (`:24038-24075`) passes them.
  _2026-12-31 (A2603): a corrected receipt (R5) whose total is above zero now asks for the preview too._
- Tests: the request paths and bodies written literally in
  `apps/till/src/full-invoice-reissue-requests.test.ts` (a later change to them goes to the owner);
  the button on an answer; a refusal's own reason words and no button; Open the full invoice on
  `already_reissued`; nothing while reading; a stale answer dropped; no preview on an F1, an R5 or a
  credit.

**Task 6.2a (one implementer): the details screen, the write and the answer.**
- Create `apps/till/src/full-invoice-reissue-flow.ts`, holding the flow's state and render, so
  `till-app.ts` only opens it on `full-invoice-open`, renders it as an overlay over the ticket view
  (never a new screen, or the opener's freshness check at `till-app.ts:8133-8140` fails), and opens a
  named invoice on `full-invoice-show`. It reuses `renderInvoiceDetails`
  (`screens/invoice-details-view.ts`) and `till-invoice-details-screen`: add a `saveLabel` property
  (default today's "Use full invoice") and pass **Make it a full invoice**; Back label "Receipt" /
  «Ticket»; `billName` the receipt's number; `offerSimplified` false; `lookupAddress` as the pay flow
  passes `this.#lookupInvoiceAddress` (`till-app.ts:20907`). Delivery options come from
  `GET /api/invoice-delivery-options?orderId=` with `historicalReceipt.workingOrderId`; when that is
  null, or the options cannot be read within `INVOICE_OPTIONS_LIMIT_MS` (`till-app.ts:770`), the
  screen opens without them.
- Confirm sends `makeFullInvoice` with `recipient` and `detail.delivery ?? { medium: "receipt" }`:
  the screen leaves `delivery` out when it offers no choice (`invoice-details-screen.ts:174-179`,
  `:226-227`), and the server reads an absent one as "deliver nothing"
  (`invoice-choice-delivery.ts:38`). A confirm while a write is out is ignored.
- Answered: open the new full invoice as Find a bill opens a row,
  `#openHistoricalReceipt({ saleId: invoiceSaleId, workingOrderId: null, refundId: null })`
  (`till-app.ts:8109`; the receipt's working order would show the receipt's deliveries,
  `ticket-delivery.ts:26-39`), with one line above it through a new ticket-view property. The words
  follow `delivery.status` as `give_back.corrective_done_*` do (`i18n/strings.ts:258-267`), naming
  the A4 printer from the options by `pagePrinterId` and the address from the delivery sent (the
  answer carries neither): "Full invoice {number} for {name} is printing." (receipt paper); "… is
  waiting at {printer}." (A4 queued); "… is being emailed to {address}." (email queued); and with
  `delivery: null`, "Full invoice {number} for {name} is made. Print or email it from here." Spanish
  beside each («La factura completa {number} para {name} se está imprimiendo.», …). Back from it
  goes to Find a bill.
- Tests: the receipt-paper default on a till with no A4 and no email; each answer's line in English
  and Spanish; the named invoice opens with no working order; a second confirm sends nothing.

**Task 6.2b (one implementer): refusals and no answer.**
- Refused `sale.reissue_not_admitted` with reason `already_reissued` (another till made it first,
  or an earlier answer was lost): open the `invoiceSaleId` it names, as 6.2a does, with no line.
  Any other refusal stays on the screen with the typed details kept; `invoiceRefusalOf` passes
  `{ reason }` to `codeMessage` for these two codes (today it passes none, `invoice-details-view.ts:63-83`),
  field refusals under their field.
- No answer (the request failed without a refusal): the details stay and one line says "The box did
  not answer. Press Make it a full invoice again: if it was made, the till opens it." / «El servidor
  no ha respondido. Vuelve a pulsar Pasar a factura completa: si ya se hizo, el till la abre.» (the
  second press is refused `already_reissued` and recovered as above). An answer arriving after Back
  opens nothing.
- Back with typed details asks before losing them: the screen already does
  (`invoice-details-fields.ts:254-269`, `:454`); a `*.unsaved.test.ts` covers it here.
- Tests: each of the above.

**Task 6.3 (one implementer, after 6.2b): guide and pictures.** In `table-service.md`, inside the
existing "Issue a full invoice" section (`{#full-invoice}`, English :168, Spanish :178), replace the
sentence that Waitron does not offer it (English :180-181, Spanish :190-191) with a short paragraph:
open the receipt from Find a bill, Make it a full invoice, the customer, how it is sent; refunds
after go on the full invoice. The N10 sentence goes in `fiscal-filing.md` beside **Send the
replacement**, both languages. `guide-content.test.ts` and `scripts/guide-links.test.ts` pass.
Pictures at 390 px, light and dark, not committed, in `~/waitron-campaign/full-invoice-6-shots/`:
the receipt view with the button (beside frame `bf`), the details screen (beside §7.4's frame `q`
4), the answered full invoice, a refusal line, and the paper of a full invoice made from a receipt
with one of two chips refunded ("2 × chips" charged €3.00, N5). Lane P's Impeccable read through the
watcher says "ready for the owner" before the owner sees them.

---

## PR 6b (FISCAL; about +80 product lines, +300 test lines): a credit AEAT refuses as dated in the future

Status: **for approval.** Written 2026-11-30 by lane A on the watcher's 21:35 entry in
`~/waitron-campaign/questions.md`. The owner chose the fix at 08:38 ("Land + try the fix": have lane
L try the negative replacement on AEAT's test service, then build the fix;
`~/waitron-campaign-shared/desk/done/20261130-0314-A-pr4728-land.md`); the order and the gate below
are lane A's and need approval. Base `main` `45f8fae8a2`; read, not run.

_2026-12-01, as built: the credit's replacement also waits until AEAT holds the receipt itself, or its own replacement (a run-it review found the full invoice alone let a credit be replaced while AEAT held no receipt, so the sale would count zero); the check is `receiptAndInvoiceHeld`, not `creditsInvoiceHeld`; the page's wording names both documents; and the page offers a replacement only when every filing of the invoice was refused, as the writer requires. The watcher cleared the section's shape on 2026-11-30 22:20; step 1 (A1715) passed on 2026-12-01; step 2, A1407's switch, landed in #4882 the same day._

**What it is for.** A credit AEAT refuses for a future date (`1112`) has no fix today (N10); A1692
(header) showed AEAT's test service accepts a negative R5 "S" naming one.

**When it happens.** The credit and its full invoice take one clock reading (`record-reissue.ts:97`,
`:160-168`) and so one issue date (`backend.ts:324`); `1112` compares that date with AEAT's own day.
They are usually claimed in one request (`claimBatch`, `drain.ts:644`), so AEAT refuses both and
holds the receipt alone. They can go apart (a part-full remainder waits, `drain.ts:236-238`; a held
chain is probed one record at a time, `claimProbes`, `:1113`), and AEAT's day can change in between,
so the credit alone refused is rare, not impossible.

**Order: the full invoice first, then the credit.** Replacing only the credit while the full invoice
stands refused would leave AEAT with the receipt and its cancellation: the sale counted zero. So
the credit's fix is offered only once AEAT holds the full invoice made with it: that F1, or its R4
"S" replacement, has a latest submission `aceptado` or `aceptado_con_errores`
(`verifactu-submissions.ts:61`). Between the two fixes AEAT counts the sale twice, the safer side,
and this is Waitron's own chain order, which A1692 did not send. The full invoice's R4 "S" is
A1407's, switched off (`put-right.ts:35`) until AEAT's test service has accepted one.

**Steps; this PR is the third.**
1. **Lane L: verifactu live mode `refused-reissue-repair`** (owner merges and runs). (a) A receipt
   today; its credit and an F1 for the same lines, both dated tomorrow, in one request; an R4 "S"
   today replacing the F1, same customer, rectified 0.00; then an R5 "S" today replacing the credit,
   its negative figures, rectified 0.00. (b) The same from a receipt of yesterday, FechaOperacion
   yesterday on all four. Pass: receipt, R4 "S" and R5 "S" `Correcto` and found once on lookup;
   credit and F1 refused `1112`. It is also the R4 "S" run A1407's switch waits for.
2. **A1407's switch on**, the owner's call (it also puts right ordinary full invoices); not this PR.
   PR 6b waits for step 1's pass and lands with or after step 2.
3. **This PR.**
   - **Offer.** `put-right.ts:64`: a `1112` credit answers `replacement-invoice` when the case's new
     field `creditsInvoiceHeld` is true (set in `filing-cases.ts:342-353` through `sale_reissues`);
     else `none`/`credit`, reworded: "This is the credit that cancelled receipt {receipt} when it was
     made full invoice {invoice}. Once the tax agency holds that full invoice, replace this credit
     here; if Waitron cannot put the full invoice right, your tax adviser decides." / «Este es el
     abono que anuló el tique {receipt} al pasarlo a la factura completa {invoice}. Cuando la Agencia
     Tributaria tenga esa factura, sustituye aquí este abono; si Waitron no puede corregir la
     factura, tu asesor fiscal decide.»
   - **Server check.** `record-remedy-corrective.ts:161-168` admits a credit for the replacement
     remedy only, and only when the same held check passes inside the write.
   - **Write.** `record-replacement.ts:54` stops refusing a credit, so the replacement copies its
     negative total, VAT split and lines (`:111-191`). The database allows it (`sales_total_ck`,
     `sales.ts:217`; one replacement per credit, `sales_one_replacement_uq`). The backend already
     files an F2 with no customer as an R5 "S" with the figures given, rectified 0.00, only when
     every record of the credit was refused (`backend.ts:607-660`). The person types the receipt's
     day as the date of operation (`record-remedy-replacement.ts:69-74`).
   - **Refusals that must follow the replacement to the credit.** `refuseCreditCorrection`
     (`correction-eligibility.ts:66-73`) tests only the row itself, and replacements pass
     `refuseCorrectiveTarget` (`:48-55`), so a correction, a preview or a give-back of the credit's
     replacement would be admitted (`record-correction.ts:153`, `correction-history.ts:205`,
     `give-back-read.ts:373`). Make it refuse a replacement of a credit too, reason `credit`.
   - **Readers.** A read-only trace of every product reader of `replaces_original`,
     `credits_sale_id` and `sale_reissues` found no total counting the row twice: daily reports
     leave replacements out (`business-day.ts:211-213`, `:246`), `correctivesOf` and the coverage
     trigger leave it out (`correctives-of.ts:19-45`, `triggers/core.sql:138-157`), and the VAT
     return moves it as any replacement (`vat-movements.ts:180-191`). Two display gaps are fixed:
     the order detail names only the credit (`readReissue`, `orders-detail.ts:503-525`), so show its
     replacement beside it; Find a bill shows the row "Unpaid" (`find-bill-row.ts:56`).
   - **Docs and comments.** N10 and N16 point here; `fiscal-filing.md` (English :46, Spanish :50 on
     #4799); A1089 and A1407 in `docs/backlog.md`; the comments that become false,
     `correction-eligibility.ts:64-65`, `filing-overview-types.ts:102-103`,
     `correction-target.ts:9-10`. Adviser question Q69; nothing waits for it.
   - **Tests, failing first.** `put-right.test.ts`: a `1112` credit with its full invoice refused,
     accepted, and replaced and accepted. The remedy route: `fiscal.remedy_invalid` while the full
     invoice is refused; once accepted, one R5 "S" with the credit's negative figures and lines,
     rectified 0.00. Core: correcting, previewing and giving back on the credit's replacement
     refused, reason `credit`. End to end through the real regime, the library's `validate`
     included (`reissue-path.e2e.test.ts`): swap; both refused `1112`; the full invoice's R4 "S"
     (switch on through the test policy) accepted; the credit's R5 "S"; daily totals unchanged and
     the VAT return counting the sale once. Golden huella and `inmutabilidad` unedited.

**Alternatives.** One press writing both replacements in one transaction is simpler for staff, but
AEAT judges each record alone: the untried R4 "S" refused beside an accepted R5 "S" counts the sale
zero. This PR without steps 1 and 2 is reachable only in the rare split. Or keep N10: a refused pair
stays with the adviser.

---

## PR 7 (FISCAL; about +150 product lines, +300 test lines, to be re-estimated when expanded): a receipt that is an advance

**Expand before dispatch.** PRs 7–9 state their rules and defaults here; their file lists and failing
tests are written out, to Task 3.3's level, by lane A when PR 6 has landed and before any implementer
is dispatched, and the expansion is read by a fresh reader like the rest of this plan.

**Also in PR 7:** the credit and the full invoice carry the advance's lines with their
`advance_role`, and a final invoice's credit carries a `deduction` line with `deducts_sale_id`. Every
reader keyed on `deducts_sale_id` or `advance_role` is listed in the expansion
(`rg -n "deductsSaleId|deducts_sale_id|advanceRole|advance_role" packages apps -g '!*.test.ts'`) and
told how it treats a credit's and a swap's full invoice's lines: `advancesTakenOff` already skips a
corrective, not a credit (`advance-taken-off.ts:63`); `bill-advances.ts` and `find-bill-bills.ts`
read the advance's correctives through `correctivesOf`.

**Rules.** An advance receipt (lines `advance_role = 'payment_on_account'`) is admitted only while no
invoice has taken it off (`advancesTakenOff`, `advance-taken-off.ts:42-86`, answers nothing for it).
The credit and the full invoice copy its lines with their advance role. `bill_advances` keeps naming
the receipt. The final invoice issued later takes the advance off naming the **full invoice's**
number and date on paper, while its deduction line's `deducts_sale_id` keeps the receipt, so every
advance reader keyed on the receipt still works. An advance already taken off is refused `advance`
with "This payment has already been taken off the table's bill." Money back on the advance after the
swap is an R1 on the full invoice. **Default if the adviser disagrees:** leave it refused.

### Task 7.1

**Files:** `packages/core/src/record-reissue.ts` (narrow `advance`), `apps/server/src/receipt-lines.ts`
or wherever the deduction line's number is printed (find with `rg -n "taken_off_by|deductsSaleId" apps/server/src`),
`advance-taken-off.ts`. Tests: a €30 advance made a full invoice, then the table's €120 bill takes off
"Pago a cuenta n.º FF/13, 19/11/2026, −€30.00"; the bill's own record carries only €90; an advance
taken off already is refused; a give-back of the advance after the swap files an R1 of FF/13.

- [ ] Steps: failing tests, implement, rerun, commit.

### PR 7 as expanded (2026-12-01, lane A; supersedes Task 7.1's file list where they differ)

Status: **CLEARED by the watcher, 1 Dec 23:11** (lane A's `questions.md`, "TILL-REDESIGN-FISCAL PR
7: plan CLEARED"), with P7-1 to P7-7 as written and four changes, applied below: PR 7 is split into
**PR 7a** (Task 7.1 alone, landed first) and **PR 7b** (Tasks 7.2–7.4, built after 7a lands, so an
advance is never filed with the wrong words); Task 7.1 defines "the sale's latest record"; each PR is
re-estimated; the fresh-context read's eleven findings, all taken, are saved at
`~/waitron-campaign/full-invoice-7-plan-read.md`. The owner lands 7a and 7b; each takes the full
review wave with two Codex angles. Base `main` `45495c0392`;
every line number below is that commit's and was read, not run. The reader trace behind it read
every product file that
`rg -n "deductsSaleId|deducts_sale_id|advanceRole|advance_role|advanceSaleId|advance_sale_id|billAdvances|payment_on_account" packages apps -g '!*.test.ts'`
lists; no test was run for it.

**What staff can do when it lands:** a payer who took their own receipt for a payment on account
(FS/12, €30.00 on 19/11/2026) and wants it in a company's name has it made a full invoice from Find
a bill, as any receipt (PR 6): Waitron issues the credit and FF/13, both filed with the advance's
own description «Pago a cuenta — consumo en mesa 7». When the table's bill is printed later, its
paper takes the advance off as «Pago a cuenta n.º FF/13, <FF/13's issue date> −30,00», the
document the payer now holds; the bill's record still carries only what is left (€90.00). Money
given back on the advance afterwards goes on FF/13 as an R1. An advance that a table's invoice has
taken off, or once took off before its bill was reopened, is refused with its own line. **Still
refused:** a receipt that took an advance off (PR 8) and one still unpaid (PR 9).

**What already works, with no change** (each read at the cited lines):
- **The lines.** The standing lines carry `advance_role` (`storedLineFacts`,
  `sale-line-rows.ts:92-94`, spread at `receipt-standing.ts:123`); the credit keeps it through
  `negatedLine` and FF/13 through `recordSale`. The database refuses neither: `sale_lines_advance_ck`
  (`schema/sales.ts:360-363`) only ties `deduction` to a `deducts_sale_id`, and no file under
  `packages/*/triggers` names `advance_role`. An advance's lines carry no `deducts_sale_id`, so
  neither document can be named as the invoice that took an advance off (`advancesTakenOff`,
  `advance-taken-off.ts:42-80`, reads `deducts_sale_id` only).
- **The money.** `readBillAdvances` values the advance through `correctivesOf`
  (`bill-advances.ts:290-294`), which counts FF/13's correctives once and never the credit or FF/13
  themselves (`packages/db/src/correctives-of.ts:19-33`); `deductAdvances` takes that value and
  stores the receipt's id in `deducts_sale_id` (`advance-deduction.ts:150`). So an R1 on FF/13
  lowers what the bill later takes off, as a correction of the advance does today.
- **Money back after the swap.** The four give-back routes and both refund routes turn FF/13 back
  into the receipt (`correctionSaleOf`, `sale-payments.ts:24-30`; `give-back-api.ts:92`, `:108`,
  `:143`, `:174`, `tender-refund-api.ts:136`, `:152`); the Correct invoice routes work from a
  correction's stored receipt id (`invoice-correction-api.ts:79`, `:125`), and
  `refuseTakenOffAdvance` runs at `invoice-corrections.ts:162`, `:263` and
  `tender-refund-reservation.ts:372`. `recordCorrection` files on `correctionTargetFor`'s answer,
  FF/13 (`record-correction.ts:213`). Task 7.4 pins this by test rather than trusting the read.
- **AEAT.** The table's bill's record carries no advance number: `packages/fiscal-verifactu/src`
  names advances only in `record-remedy-corrective-http.ts:33-67`, which passes the fields through.
  (The credit's and FF/13's own records are P7-7.)
- **Every other reader, unaffected because it keys on the receipt, reaches it through
  `correctionSaleOf`, or meets FF/13 and the credit only where the reports already leave them out:**
  `bill_advances` keeps naming the receipt; Find a bill lists the credit and FF/13 once under the
  table's bill (`find-bill-transactions.ts:36-55`, `:88-125`) and reads deduction lines on the
  bill's own sale only (`find-bill-bills.ts:70`, `:109`; FF/13 has no working order); neither is
  queued as an owed receipt (`owed-receipts.ts:230-262`); the daily reports leave both out
  (`issuedSalesClause`, `packages/reporting/src/business-day.ts:244`), so `top-sellers.ts:72` and
  `category-sales.ts:259-341` count the advance once, an R1 on FF/13 counting under Payments on
  account; `correction-history.ts:352`, `:407` and `cancelled-lines.ts:229` treat FF/13's advance
  line as a correction of the advance is treated today; `cancel-credit.ts:145` copies deduction
  lines naming the receipt; `invoice-document.ts:90` and `transaction-receipt.ts:134` print
  deduction lines through `readFiledLines` (Task 7.2a); `wrong-vat-rates.ts:245`, `:413` skip
  advance lines; `bill-payment-rows.ts:67`, `bill-refunds.ts:218-257`, `bill-balance.ts:207`,
  `:243`, `tender-refund-reservation.ts:261`, `invoice-corrections.ts:679` (`issueAdvanceBill`)
  and `close-of-day.ts:108` key on the bill payment or the receipt.

**Decisions** (mine; the owner or the watcher may overrule):
- **P7-1. Which advances.** Refused when any `sale_lines` row names the receipt (or its replacement)
  in `deducts_sale_id`, not only when `advancesTakenOff` answers. The stricter test also refuses an
  advance whose bill was reopened after its invoice took it off and has not been reprinted: that
  abandoned invoice and its whole credit carry a deduction line naming FS/12, and P7-2's mapping
  would make their reprints say FF/13, which they did not say when issued. With P7-1 every sale
  that deducts a reissued advance was issued after the swap, so the mapping is always right. The
  refusal is its own reason, `advance_taken_off`, worded for both cases (Task 7.2). It is keyed on
  our own sale lines, not on an answer from AEAT. Its wording says what happened and what staff can
  do instead (CLAUDE.md §3: a refusal names a self-service next step).
- **P7-2. Paper names FF/13** by its number and its issue date. Not its R4 "S" replacement, if
  FF/13 was refused: today's paper does not follow an advance's own replacement either
  (`receipt-adjustments.ts:132` joins `deducts_sale_id` straight to the sale).
- **P7-3. The same document wherever staff see it beside that paper:** the Pay window's advance
  list, with FF/13's own figures (`bill-advances.ts:340-360`); the "taken off by" note on an opened
  receipt, which also answers for FF/13 (`transaction-receipt-api.ts:297`); and the accountant
  workbook. In the workbook the table's invoice's "takes off" names FF/13, and FF/13's row carries
  the same payment-on-account cell as the receipt's ("paid by", "taken off by"), so each cell
  points at the other; the receipt's row keeps its cell, since it keeps the money (N2).
- **P7-4. Left naming the receipt (FS/12):** the advance refusals' wording
  (`advance-taken-off.ts:223-235`) and `refundableAdvanceNumbersTakenOffBy` (`:86-106`), staff-only
  lines; Find a bill opens either document by number. One line in the PR thread.
- **P7-5. Guide.** No change: `table-service.md`'s "Make it a full invoice" paragraph (English
  :198-202) covers any receipt, and the till's refusal line covers the advance left refused.
- **P7-6. Adviser.** One sub-point added to question 15 (English and Spanish) in
  `docs/compliance/2026-11-19-adviser-meeting.md`: an advance's ticket made a full invoice, both new
  records describing the operation as the advance's ticket did, and the table's ticket then taking
  off the full invoice by its number and date. Nothing waits for it; if the adviser says no, PR 7's
  admission goes back to refusing every advance.
- **P7-7. The credit and FF/13 copy the receipt's filed description.** (Built by PR 7a, 2026-12-01.) Until then the swap route read
  the department's description afresh (`full-invoice-reissue-api.ts:141`,
  `sale-operation-description.ts:25-41`), while an advance is filed with its own words
  (`advanceOperationDescription`, `bill-advances.ts:71-81`, `:173-177`, built from the bill's tables
  at payment, which are not kept). N15 promises a copy. So the fiscal seat gains an optional read of
  the description a sale was filed with, and the route passes it for every swap, falling back to
  `readSaleOperationDescription` where the seat has none (`fiscal-none`). A filed record cannot be edited, so this is
  fixed before advances are admitted.

#### PR 7a (FISCAL; Task 7.1 alone; about +60 product lines, +200 test lines)

(Built by PR 7a, 2026-12-01.) Until PR 7a, every swap (PR 6, any receipt) re-read the department's CURRENT description
(`full-invoice-reissue-api.ts:141`), not the one the receipt was filed with, so 7a also fixes
ordinary receipts' swaps after a department's wording changes. It lands before 7b.

**Task 7.1 (one implementer): the filed description (P7-7).**
- `packages/fiscal/src/backend.ts` (beside `creditAdmissionFor?`, `:508`): optional
  `filedOperationDescription?(tx, saleId): Promise<string | undefined>`, the description of the
  sale's latest record: **the newest alta row for that sale, by insertion order (`rowid`), a
  description fix (subsanación) included, never an anulación**; `undefined` when the sale has no alta
  row. `packages/fiscal-verifactu`: a new read of `verifactu_records.descripcion_operacion` through
  `verifactu_records_sale_idx`. `filedReceiptFor` (`fiscal-verifactu/src/backend.ts:461`) reads the
  original alta only, so it is not reused. `fiscal-none` leaves the method out. The fake backend
  (`packages/fiscal/src/testing/`) gains it only if a test needs it.
- `apps/server/src/full-invoice-reissue-api.ts:141`: the seat's answer for the receipt (its
  replacement's, where `correctionTargetFor` stands it as one), else `readSaleOperationDescription`. Once the seat
  answers, `readSaleOperationDescription` does not run, so its refusals (`sale.department_missing`,
  `department.operation_description_required`) cannot stop a swap whose receipt was already filed.
- Tests, failing first: the verifactu read answers the filed description, and the latest one after
  a description fix; in `full-invoice-reissue-api.test.ts`, a receipt filed under one
  department description, then the description changed, is made a full invoice: the credit's and
  FF/13's records carry the receipt's.
- Run: those suites, `scripts/module-seams.test.ts`, golden huella and `inmutabilidad` unedited.

#### PR 7b (FISCAL; Tasks 7.2–7.4, after 7a lands; about +150 product lines, +450 test lines, +20 doc lines)

Re-estimated (watcher, 23:11): the server's part alone runs over about seven files, the accountant
workbook's two cells in `partPaymentsAmong`, `linkPaymentsOnAccount` and `:606-614` among them.

**Task 7.2 (one implementer, after PR 7a lands): admit the advance (P7-1).**
- `packages/core/src/record-reissue.ts:277-282`: today line 282 refuses `takes_off_advance` for
  **any** advance role, `payment_on_account` included. Make it test for a `deduction` line
  explicitly (PR 8's case). Replace line 281's refusal with: refuse `advance_taken_off` when a
  `sale_lines` row has `deducts_sale_id` in `either` (`:238`). `sale_lines_deducts_sale_idx`
  (`schema/sales.ts:370`); name it with `indexed by` only if `.toSQL()` shows the planner taking
  another (CLAUDE.md §3). The `advance` reason goes from `ReissueRefusal`.
- `apps/till/src/i18n/codes.ts:1238-1241`: `advance` becomes `advance_taken_off`, EN "This payment
  is on the table's bill, so it cannot become a full invoice. Give the customer the receipt as it
  is." / ES «Este pago está en la cuenta de la mesa, así que no se puede convertir en factura
  completa. Entrega al cliente el ticket tal como está.» (`AS_IT_IS`, `:1181-1184`).
- Tests, failing first, in `packages/core/src/record-reissue.test.ts`: a €30.00 advance at 10 %
  (base €27.27, VAT €2.73) not yet taken off is made a full invoice: the credit's line is −€30.00
  with `advance_role = 'payment_on_account'`, FF/13's €30.00 with the same role and the receipt's
  `lineNo`, neither with a `deducts_sale_id`; an advance a printed bill took off, and one whose bill
  took it off and was reopened but not reprinted, are refused `advance_taken_off`; a receipt with a
  `deduction` line is still refused `takes_off_advance`.
- **Tests that pin today's refusal and change by this decision** (named in the PR's "Changed test
  checks"): `record-reissue.test.ts:811`; `full-invoice-reissue-api.test.ts:355-356` (an advance
  not taken off is now admitted; the case becomes one taken off, refused `advance_taken_off`);
  `apps/till/src/screens/till-receipt-full-invoice.test.ts:84`; `apps/till/src/i18n/codes.test.ts:1941`,
  `:2000`.
- Run those five files, golden huella and `inmutabilidad` unedited.

**Task 7.3a (one implementer, after 7.2): the paper and the Pay window name FF/13.** The swap in
every test happens on a later day than the advance (advance 19/11/2026, swap 25/11/2026), so a
version printing the advance's date, or FF/13's date of operation (the receipt's day), fails.
- One helper beside `correctionSaleOf` in `apps/server/src/sale-payments.ts`: for advance sale ids,
  the full invoice each was made into (`sale_reissues.original_sale_id` → `invoice_sale_id`), with
  its code, number, issue instant and offset; one read per `SQL_VARIABLE_LIMIT` ids.
- `receipt-adjustments.ts:104-153` (`readFiledLines`): a deduction line's `advance.invoiceNumber`
  and `issuedOn` come from that full invoice when there is one (a `left join` of `sale_reissues` on
  `deducts_sale_id` keeps the one query).
- `bill-advances.ts:340-360`: `invoiceNumber`, `issuedAt` and the whole `ticket` (number, total,
  VAT split) are FF/13's when there is one; `saleId` stays the receipt (every money reader keys on
  it).
- Tests, failing first: the €120.00 bill printed after the swap prints «Pago a cuenta n.º FF/13,
  25/11/2026» −€30.00, total €90.00, and its stored and filed figures are €81.82 base and €8.18 VAT,
  as the same bill without the swap; the Pay window lists FF/13, 25/11/2026, €30.00; with €5.00
  given back on FS/12 before the swap, it lists FF/13 at €25.00 (the R5's figures are not FF/13's);
  a control, the same bill without a swap, still prints FS/12, 19/11/2026.
- Run each changed suite, `scripts/corrective-sums.test.ts`, golden huella, `inmutabilidad`.

**Task 7.3b (one implementer, after 7.3a): the receipt note, the heading and the workbook.**
- `transaction-receipt-api.ts:297`: for an opened FF/13, ask `advancesTakenOff` about its receipt
  (`correctionSaleOf`).
- `transaction-receipt.ts:193-200`: the credit, FF/13 and an R1 of FF/13 look up `bill_advances`
  also by the reissue's original receipt (the credit's `credits_sale_id`; `sale_reissues` for FF/13
  and for the sale an R1 corrects), so they keep the bill's label frozen when the advance was
  issued (`bill_advances.order_label`, `bill-advances.ts:200`). The A4 and email copy of FF/13
  (`invoice-document.ts:182`, which reads `readReceiptOrder(sale.workingOrderId)`, null for FF/13)
  takes the same label.
- `accountant-export.ts:196-251` (`partPaymentsAmong`, `linkPaymentsOnAccount`) and `:606-614`:
  P7-3's two cells.
- Tests, failing first: opening FF/13 after the table's invoice took the advance off shows "taken
  off by" that invoice; the receipt view and the A4 copy of FF/13 and of the credit carry the frozen
  label «Mesa 7» after the bill was renamed «Terraza 2» (not the line's own «Pago a cuenta …» text,
  which is copied either way); the workbook's table invoice "takes off" FF/13, and FF/13's row is
  paid by cash and taken off by the table's invoice.
- Run each changed suite.

**Task 7.4 (one implementer, after 7.3b): money back after the swap, and the docs.**
- Tests, in `apps/server/src/advance-corrections.test.ts` (extend): after the swap and before the
  bill takes the advance off, a €10.00 give-back on the advance files an R1 of FF/13 (−€9.09,
  −€0.91), and the bill printed afterwards takes off €20.00; after the bill took it off, Refund on
  the advance's payment and a give-back opened from FF/13 are both refused
  `advance.taken_off_final_invoice`. If one of these already passes, it stays as the pin of the read
  above; if one fails, map FF/13 to its receipt there with `correctionSaleOf` before the refusal
  check, and say so in the PR.
- Docs: P7-6's adviser sub-point; the plan's §1 "Still unavailable" sentence and row A-D7 (built by
  PR 7 for an advance). No backlog entry names PRs 7–9 (`rg -n -i "took an advance off|PRs? 7.?9"
  docs/backlog.md docs/backlog/` found none), so the backlog does not change.
- Run the suite, golden huella, `inmutabilidad`.

**Size, re-estimated per PR (watcher, 23:11):** PR 7a about +60 product lines and +200 test lines;
PR 7b about +150 product lines (core ~15, server ~130, till ~4), +450 test lines and +20 doc lines.
No schema change, no migration. Review: FISCAL, the full wave with two Codex angles, for each; the
owner lands each. The seat read is a cross-package contract change.

**Alternatives.** Map the paper only for sales issued after the credit instead of P7-1's stricter
refusal: it admits the reopened-bill case at the cost of an issue-time comparison in every
deduction reader. For P7-7, rebuild the advance's words from what `bill_advances` keeps: the bill's
tables at payment are not kept, so the rebuild could differ from what was filed. Or keep refusing
every advance (A-D7 as built): the payer is told to keep the receipt.

As built (2026-12-02, PR 7b), where it differs from the tasks above and PR 7's rules:
- An advance already taken off is refused `advance_taken_off`, and the till says "This payment on
  account was already taken off the table's receipt, so it cannot become a full invoice." with the
  usual "as it is" sentence (`apps/till/src/i18n/codes.ts`). PR 8 (2026-12-02) changed "the
  table's receipt" to "the table's bill" there, since that bill may now be a full invoice.
- Task 7.3a's helper in `sale-payments.ts` was removed: `bill-advances.ts`, `receipt-adjustments.ts`
  and `accountant-export.ts` each read the full invoice in the same query as the advance.
- The Pay window also sends the full invoice's sale (`fullInvoiceSaleId`), and the till opens Refund
  on it, so a row showing the full invoice gives money back from the full invoice.
- The frozen heading is read by `apps/server/src/advance-order-label.ts`, which follows corrections,
  credits and full invoices back to the advance however deep; the A4 and email copy of an advance's
  own receipt also takes the bill's heading, order number and takeaway mark from it.
- Task 7.4's tests are in `advance-full-invoice.test.ts`, beside the swap helpers; money given back
  after the table's bill is reopened is in `reopen-with-advance.test.ts`.
- The backlog's A447 now says an advance's ticket can be made a full invoice.

## PR 8 (FISCAL; about +100 product lines, +250 test lines, to be re-estimated): a receipt that took an advance off

**Expand before dispatch** (as PR 7).

**Rules.** Admitted. The standing value is already net of the advance (the receipt's record carries
only what is left). The credit negates every line, the deduction line included; the full invoice
lists the dishes at their prices and the deduction line naming the advance by its own number and
date, as the receipt did. The advance stays as it is. `advancesTakenOff` names the full invoice as
the invoice that took the advance off once its receipt is reissued (follow `sale_reissues`). **Default
if the adviser disagrees:** leave it refused.

### Task 8.1

**Files:** `record-reissue.ts` (drop `takes_off_advance`), `receipt-standing.ts` (the deduction line
kept), `advance-taken-off.ts`. Tests: the €120 − €30 = €90 receipt made a full invoice: credit −€90
(lines −€120 and +€30), full invoice €90 with the deduction line; the advance's screen says "taken
off by FF/14"; the advance's own give-back is unchanged.

- [ ] Steps: failing tests, implement, rerun, commit.

### PR 8 as expanded (2026-12-02, lane A; supersedes Task 8.1's file list where they differ)

Status: cleared by the watcher 2026-12-02 16:01 with two changes, and built (as-built note below). Base `main` `58611039d3`; every line number below is
that commit's and was read, not run. The reader trace read every product file that
`rg -n "deductsSaleId|deducts_sale_id|advanceRole|advance_role|advancesTakenOff" packages apps -g '!*.test.ts'`
lists, and `cancel-credit.ts` and `standing-credit.ts`, which share the standing read; no test was
run for it. FISCAL: the owner lands it; full review wave with two Codex angles. A fresh-context read
(Claude, read only) found no Critical finding; its three Important and two Minor findings are
applied below (a wrong example of a receipt still refused, a control test that could not fail, two
stored shapes with no test, a 0.00 group, and the printed base).

**What staff can do when it lands:** a table paid €30.00 on account on 19/11/2026 and took its own
receipt, FS/12. Its bill (€120.00 of dishes) was printed the same day as FS/20, listing the dishes,
taking off «Pago a cuenta n.º FS/12, 19/11/2026» −€30.00 and coming to €90.00 (10 %: €81.82 base,
€8.18 VAT). On 25/11/2026 the company that paid the bill asks for FS/20 in its name. Staff open
FS/20 in Find a bill and choose Make it a full invoice, as for any receipt (PR 6). Waitron issues the
credit (−€90.00: the dishes −€120.00 and the payment-on-account line +€30.00) and FF/14 (€90.00:
the dishes at €120.00 and «Pago a cuenta n.º FS/12, 19/11/2026» −€30.00), both dated 19/11/2026 as
the day of the sale. The payment on account stays FS/12's; wherever staff see which document took it
off, they see FF/14. Money given back on the bill afterwards goes on FF/14 as an R1, as on any full
invoice. **Still refused:** an unpaid receipt (PR 9).

**How the receipt is stored today** (read): `deductAdvances` (`apps/server/src/advance-deduction.ts:79-153`)
stores the dishes as they were sold and one line per advance and rate with `advance_role =
'deduction'`, `deducts_sale_id` the advance's receipt, a negative gross (−€30.00) and a negative
base (−€27.27, or the difference that makes the rate's line bases sum to the filed base where AEAT's
sign rule would refuse taking off the advance's own figures). The filed figures are what is left
(€90.00). So the stored lines already sum to the filed figures at each rate.

**What PR 7's swap would do with it today, and why that is wrong** (read): `admitReissue` refuses it
(`takes_off_advance`, `packages/core/src/record-reissue.ts:277-281`). Without that refusal,
`receiptStandingAndLines` (`packages/core/src/receipt-standing.ts:79-170`) reads the receipt as
refunds read it (`readCorrectionHistorySources`, `correction-history.ts:305`): the deduction line is
left out of the lines (`:352`), and what it takes off is counted as already taken from the last
dishes (`mealView`, `:402-449`; `deductionsTaken`). FF/14 would then list the last dishes €30.00
cheaper and no payment-on-account line: right total, wrong paper, and no document but FS/20 would
name FS/12.

**Decisions** (mine; the owner or the watcher may overrule):
- **P8-1. The swap repeats the deduction lines as filed.** The swap's standing read leaves out what
  the deduction lines take off when working out what is left of each dish, so each dish stands at
  its own amount less only what refunds and corrections took; it then adds each deduction line as
  stored (line number, base, gross, `advance_role`, `deducts_sale_id`, descriptions). At each rate
  the dishes share what is left of the meal's base once refunds are counted, so with the deduction
  lines added the bases still sum to the filed split. The credit negates every line through
  `negatedLine` (`record-reissue.ts:184-195`), the deduction line included; it keeps its
  `advance_role` and `deducts_sale_id`, since `sale_lines_advance_ck` (`schema/sales.ts:360-363`)
  ties the one to the other, so its paper names FS/12 too (`readFiledLines`,
  `apps/server/src/receipt-adjustments.ts:110-167`, which already prints any sale's deduction line by
  its advance's number, or the advance's own full invoice since PR 7b). Two shapes follow from
  repeating the lines as filed, and both documents carry them as FS/20 was filed: a rate that only a
  deduction line holds (an advance keeps the rate of the day it was paid, the meal takes the rates
  of the day it ends, `mealView` drops such a rate when it nets to nothing, `correction-history.ts:427-429`)
  gives FF/14 the negative group FS/20 filed and the credit the positive one; and a rate whose
  dishes refunds took down to what the advance took off stays as a 0.00 group, as a free item's
  does (`receipt-standing.ts:164-168`).
- **P8-2. Only the swap reads this way.** `receiptStandingAndLines` is also behind `standingCredit`
  (`standing-credit.ts:32`), which Reopen bill's whole credit (`cancel-credit.ts:117`) and a
  whole-invoice correction (`record-correction.ts:632`) use. Their reading is left exactly as it is:
  the new reading is an option only `receiptStandingOf` (`receipt-standing.ts:70`) passes. Its
  callers are the swap (`record-reissue.ts:307`) and `readReceiptStanding` (`:62-67`), exported but
  called by no product code; both comments change to say the deduction lines are kept.
- **P8-3. Which document took the advance off.** `advancesTakenOff`
  (`apps/server/src/advance-taken-off.ts:42-80`) answers the earliest sale with a line deducting the
  advance that is not a corrective; it would answer FS/20, which is issued before its credit and
  FF/14. Its answer stays FS/20's sale id, because every money check that follows it reads money on
  that sale: `moneyLeftOn` (`:119-150`) reads the final invoice's payments, which stay on FS/20
  (N2: FF/14 moved no money), and `refundableAdvanceNumbersTakenOffBy` (`:87-107`) compares it with
  the sale Correct invoice works on, FS/20 (`invoice-corrections.ts:162`, `:185`). Answering FF/14's
  id there would read no money on FF/14 and let a plain refund of FS/12's payment through while
  FS/20 still holds the bill's money: FS/12's €30.00 would be given back twice. What changes is the
  number it answers: FF/14's when the sale was made a full invoice (`sale_reissues.original_sale_id`),
  with FF/14's sale id beside it (a new optional `reissuedAs`). That number reaches the "taken off
  by" note on an opened advance (`transaction-receipt-api.ts:297-301`), the Pay window's "taken off
  on" (`bill-balance.ts:253-267`), the `advance.taken_off_final_invoice` refusal's wording and the
  accountant workbook's cells (`accountant-export.ts:266`, `:747`). The credit and FF/14 are also
  left out of the candidates explicitly (`credits_sale_id` set; named as a `sale_reissues.invoice_sale_id`),
  rather than relying on their issue time.
- **P8-4. The workbook** (`linkPaymentsOnAccount`, `accountant-export.ts:254-282`): FS/20's row
  keeps "takes off FS/12" (it keeps the money, N2), FF/14's row carries the same cell (it repeats
  the deduction line), and FS/12's row says "taken off by FF/14". The credit's row carries no
  payment-on-account cell. `partPaymentsAmong` (`:205-246`) already finds FS/12 from any of the
  three documents' deduction lines.
- **P8-5. Left as they are** (read, unaffected because they key on the bill's own sale, or meet the
  credit and FF/14 only where reports already leave them out): Find a bill's "taken off" sum reads
  the bill's own sale (`find-bill-bills.ts:69-70`; FF/14 has no working order); the daily reports
  leave both documents out (`issuedSalesClause`), so `top-sellers.ts:72`, `:81` and
  `category-sales.ts:259-341` count FS/20's deduction once; the VAT return counts both, net zero
  (N4); `cancelled-lines.ts:229` and `wrong-vat-rates.ts:245`, `:413` skip deduction lines; a
  correction of FF/14 never takes from its deduction line (`correction-history.ts:352`, as for
  FS/20 today, `correction-history.test.ts:1084`); `refuseTakenOffAdvance` and
  `refusePlainRefundOfAdvance` (`advance-taken-off.ts:176-199`) keep reading FS/20's money through
  P8-3; an R4 "S" replacing FF/14 or an R5 "S" replacing its credit copies the deduction line and is
  a corrective, so it is never named (`:61`). Reopen bill stays refused after the swap (N9).
- **P8-6. Refusals.** `takes_off_advance` goes from `ReissueRefusal` (`record-reissue.ts:40`) and the
  till's wording (`apps/till/src/i18n/codes.ts:1250-1253`); `NOT_YET` stays for `unpaid`. A receipt
  whose history refunds cannot read (`sale.correction_history_unusable`) is refused the same way by
  the swap; nothing new is written for it.
- **P8-7. Guide:** no change. `table-service.md` (English :203-207) covers any receipt, and the till
  line it would have needed goes.
- **P8-8. Adviser.** Question 15 (English and Spanish, `docs/compliance/2026-11-19-adviser-meeting.md`):
  the sentence "Tickets that took an advance off, or that are still unpaid, are refused at first and
  will follow the same route later" says a ticket that took an advance off now follows it, and one
  sub-point gives the example above (S/ numbers, in the sheet's style). Question 12's "May a full
  invoice take off an advance invoiced as a ticket" already asks the cross case FF/14 makes. The
  sub-point says FF/14, as a full invoice, prints the payment-on-account line's base and VAT
  (`receipt-adjustments.ts:182-191`), which can be a cent from FS/12's own where AEAT's sign rule
  made the bill work the rest out on its own (question 12's rounding point). If the adviser says no,
  PR 8's admission goes back to refusing.

**Task 8.1 (one implementer): the swap reads and repeats the deduction lines (P8-1, P8-2, P8-6).**
- `packages/core/src/correction-history.ts`: `readCorrectionHistorySources` (`:305`) also answers
  the pieces its deduction lines took (`taken`, from `mealView`), so a caller can leave them out;
  every current caller ignores the new field.
- `packages/core/src/receipt-standing.ts`: `receiptStandingAndLines` takes an option to keep
  deduction lines; with it, `remainingLines` and `basesLeft` read the history with those pieces left
  out of `consumed`, and each deduction line is added from its stored row (`storedLineFacts`), the
  lines in line-number order; without it, nothing changes. `receiptStandingOf` passes it. The
  `ReceiptStanding.lines` comment says the deduction lines are kept as filed.
- `packages/core/src/record-reissue.ts`: drop the `takes_off_advance` check (`:277-281`) and reason.
- `apps/till/src/i18n/codes.ts:1250-1253`: drop the wording.
- Tests, failing first, in `packages/core/src/record-reissue.test.ts`, each receipt stored as
  `deductAdvances` stores it (dishes, a deduction line naming the advance, filed net):
  - the €120.00 receipt that took a €30.00 advance off, made a full invoice: the credit is −€90.00
    (−€81.82, −€8.18), its lines every receipt line negated with the deduction line at +€30.00,
    `advance_role` `deduction`, `deducts_sale_id` the advance; FF/14 is €90.00 with the dishes at
    their full amounts and the deduction line at −€30.00 at the receipt's line number, naming the
    advance; on each document the line bases sum to its filed base;
  - the same receipt with €20.00 given back on one dish before the swap: FF/14 is €70.00, the dishes
    €100.00 with that dish charged what is left, the deduction line −€30.00 as filed, the line bases
    summing to the filed €63.64;
  - a receipt that took two advances off: both deduction lines copied, each naming its own advance;
  - a receipt whose deduction line's base `deductAdvances` adjusted because AEAT's sign rule refused
    taking off the advance's own figures (the sheet's €30.05 meal and €30.00 advance): FF/14 repeats
    that adjusted base, and its line bases sum to the filed €0.04;
  - a receipt that took off an advance at a rate none of its dishes has: FF/14 files the negative
    group at that rate that the receipt filed, the credit the positive one;
  - P8-2's control: `standingCredit` of a receipt with a deduction line and an earlier refund still
    answers no deduction line, as today (the existing `standing-credit`, `cancel-credit` and
    `receipt-standing` suites hold no such receipt, so they could not catch a leak).
- **Tests that pin today's refusal and change by this decision** (named in the PR's "Changed test
  checks"): `record-reissue.test.ts:951-957` (becomes the first case above);
  `apps/server/src/full-invoice-reissue-api.test.ts:398-407` (the `takes_off_advance` row goes);
  `apps/till/src/i18n/codes.test.ts:1945-1949`, `:2001`.
- Run those files, the `standing-credit`, `cancel-credit` and `receipt-standing` suites unchanged,
  golden huella and `inmutabilidad` unedited.

**Task 8.2 (one implementer, after 8.1): which document took the advance off, and the workbook
(P8-3, P8-4).**
- `apps/server/src/advance-taken-off.ts`: `TakenOffBy` gains `reissuedAs?: string`; `advancesTakenOff`
  leaves out the credit and FF/14 and answers FF/14's number (and id in `reissuedAs`) for a final
  invoice made a full invoice, in its one query (`left join` of `sale_reissues` on the sale and of
  the full invoice and its series).
- `apps/server/src/accountant-export.ts`: `linkPaymentsOnAccount` also sets `takesOff` for
  `final.reissuedAs`.
- Tests, failing first, in `apps/server/src/advance-full-invoice.test.ts` (a new `describe`,
  reusing its helpers), with FS/12 on 19/11/2026, FS/20 printed the same day and swapped on
  25/11/2026:
  - FF/14's receipt view and A4 copy print the dishes, «Pago a cuenta n.º FS/12, 19/11/2026»
    −30,00 and total 90,00; the credit's print that line at +30,00 and total −90,00;
  - with FS/12 made a full invoice (FF/13) before the bill took it off, FF/14 prints «Pago a cuenta
    n.º FF/13» with FF/13's issue date (two documents swapped on one bill, tested together);
  - opening FS/12 shows "taken off by FF/14"; the bill's Pay window lists FS/12 "taken off on FF/14";
    control: without the swap, both name FS/20;
  - after the swap, Refund on FS/12's payment is refused `advance.taken_off_final_invoice`, naming
    FF/14 with €90.00 left to give back from the bill. The PR records once (not committed) that
    answering FF/14's sale id in `advancesTakenOff` makes this refund go through;
  - €10.00 given back from FF/14 files an R1 of FF/14 whose lines are dishes only, and the Pay
    window still lists FS/12 at €30.00;
  - the workbook: FS/20's and FF/14's rows "take off FS/12", FS/12's row is "taken off by FF/14",
    the credit's row has no payment-on-account cell.
- Docs: P8-8's adviser text; the plan's §1 "Still unavailable" sentence and row A-D7 (a receipt that
  took an advance off is built by PR 8). No backlog entry names PR 8 (`rg -n -i "took an advance
  off|takes off a payment" docs/backlog.md docs/backlog/` found none); A447 is unchanged.
- Run each changed suite, `scripts/corrective-sums.test.ts`, golden huella, `inmutabilidad`.

**Size, re-estimated:** about +60 product lines (core ~35, server ~25, till −4), +450 test lines,
+20 doc lines. No schema change, no migration. Two tasks, one pull request.

As built (2026-12-02, PR 8), where it differs from the above:
- The watcher's two changes: the test with FS/12 made FF/13 before the bill took it off was not
  written, and the `TakenOffBy` comment in `advance-taken-off.ts` says `saleId` is always the sale holding the money and
  `invoiceNumber` may be its full invoice's.
- FF/14's printed roll gives prices without VAT («Precios sin IVA»): the dishes at 109,09 and the
  payment-on-account line at −27,27. Its A4 copy gives −30,00 for that line.
- More till wording changed than P8-6 lists: `document.taken_off_by` reads "Taken off by
  {number}", and `advance.taken_off_final_invoice`, its two variants and `advance_taken_off` say
  "the table's bill" where they said "the table's receipt". The guide's sentence on finding what
  took a part payment off changed with them, in English and Spanish (P8-7 said no change).
- `docs/backlog/fiscal.md`'s advances section names PR 8.
- Question 15's sub-point says the payment-on-account line's base on FF/14 can differ from FS/12's
  own, not that it is a cent from it: a probe with seven 1.05 dishes less a 7.33 advance gave
  three cents.

**Alternatives.** Keep the reading refunds use (FF/14 lists the last dishes €30.00 cheaper, no
payment-on-account line): no new reading, but FF/14 hides that an advance was paid, and nothing
but FS/20 names FS/12. Or keep refusing (A-D7 as built): the company is told to keep the receipt.

## PR 9 (FISCAL; about +105 and −25 product lines, +575 test lines, re-estimated 2026-12-02): an unpaid or deferred receipt

**Expand before dispatch** (as PR 7).

**Rules.** Two kinds, both admitted; in both the debt stays recorded on the receipt, the one
place money is taken. (i) Issued but not settled (an unpaid departure, a printed bill, the day's
close): a later payment settles the receipt (`settleSale`; the coverage trigger already counts the
full invoice's correctives, Task 2.2); outstanding lists the receipt with the full invoice's number
beside it. (ii) Closed as a deferred payment (settled with a `deferred` tender,
`deferred-close.ts:161-173`): the accountant's deferred sheet (`listDeferredPaymentInvoices`,
`deferred-payment-export.ts:37`) keeps the receipt's row and gains a `reissuedAs` column beside
`replacedBy` (`:27-28`) naming the full invoice, so the accountant chases the full invoice's number.
In both, the full invoice's paper prints the receipt's bank details (Task 9.1 makes
`receipt-deferred-payment.ts` follow the link; see Task 4.4b's as-built note) and what is owed. **Default if the adviser disagrees:** leave it
refused.

### Task 9.1

**Files:** `record-reissue.ts` (drop `unpaid`), `receipt-deferred-payment.ts` (bank details follow the
link), `deferred-close.ts` (a `reissued` state, either side), `deferred-payment-export.ts`, the deferred-payments
list and collection lookups (find with `rg -ln "deferred" apps/server/src/*.ts -g '!*.test.ts'`), the paper.
Tests: an issued, unsettled €9.00 receipt made a full invoice, then paid €9.00 in cash, settles the
receipt, and outstanding listed it with FF/15 beside it before; an R1 of −€3.00 on FF/15 first makes
the payment €6.00 (€9.00 refused `sale.tender_shortfall`); a receipt closed as a deferred payment made
a full invoice: the export row names FF/15 in `reissuedAs`, and FF/15's paper prints the bank details.

- [ ] Steps: failing tests, implement, rerun, commit.

### PR 9 as expanded (2026-12-02, lane A; supersedes PR 9's rule (i) and Task 9.1's file list and tests where they differ)

Status: **cleared, with the owner's answer to P9-1 built in; the added part waits for the watcher's
read.** (2026-12-03: the watcher cleared the added part on 2026-12-02 21:33, the entry "## WATCHER
2026-12-02 21:33" in `~/waitron-campaign/questions.md`.) The watcher cleared this section on 2026-12-02 19:42 with two changes, both applied here
(P9-4's paper tests are the roll's only; no hold on dispatch), and wrote that Task 9.1, the deferred
kind, may be built now (`~/waitron-campaign/questions.md`, the entry "## WATCHER 2026-12-02 19:42 —
TILL-REDESIGN-FISCAL PR 9"). The owner answered P9-1 that evening: "Build the unpaid ones too"
(the entry "## WATCHER 2026-12-02 20:08 — PR 9 P9-1: the owner wants the unpaid receipts built
too", same file). Task 9.2 builds that answer, under **Added 2026-12-02 (unpaid receipts, owner's
answer)** at the end of this section. The watcher reviews only that part and the lines elsewhere
in the section marked "(revised 2026-12-02)", which point to it. A fresh-context read of that
addition ran on `312a4e4c20` (read and run): one Important finding (no test failed with the main
Cancel guard deleted), five Minor ones and a check on question 2; all are applied in a second
commit, and the lines they changed are marked "(fresh read, 2026-12-02)". D8 (spec line 26: "Receipts that
are an advance, that took an advance off, or that are still unpaid are refused by the first pull
requests and built by later pull requests of the same plan"; the owner: "ok, but make sure it is
part of the plan") is now met in full. A fresh-context read (read and run) found two Important
and six Minor findings, all applied on 2026-12-02 in a second commit. Base `main` `f2dccfd0d8`; every line number below
is that commit's and was read, not run, unless a run is named. PR 8 (#4989, branch
`feat/a-full-invoice-8-advance-taken-off`, not yet on `main`) changes the same refusal list in
`admitReissue`, the same block of till wording, question 15's sentence on unpaid tickets and this
plan's §1 and A-D7, so **PR 9 is built after PR 8 lands**; where PR 8 moves a line I cite, its
line on that branch is in brackets (`git show origin/feat/a-full-invoice-8-advance-taken-off:<file>`).
FISCAL: the owner lands it; full review wave with two Codex angles.

**Reader trace.** `rg -l "saleSettlements|sale_settlements|\"deferred\"|'deferred'|outstanding|unpaid|settleSale" packages apps -g '!*.test.ts' -g '!**/testing/**' -g '*.ts' -g '!**/i18n/**' -g '!*.d.ts'` listed 613 files, nearly all
till and dashboard wording, so it was narrowed to the server and the packages:
`rg -l "saleSettlements|sale_settlements|deferredClosures|deferred_closures|unpaidDepartures|unpaid_departures|method = 'deferred'|\"deferred\"" packages apps -g '*.ts' -g '!*.test.ts' -g '!**/testing/**' -g '!apps/till/**' -g '!apps/dashboard/**' -g '!**/schema/**'`
(48 files). I read the matching lines of all 48, and the whole function around each match in the
files that read a receipt's settlement, tenders or deferred closure; plus every caller that
`rg -n "settleSale\(|settleIssuedOrder\(|issueUnpaidInvoice\(|creditWholeInvoice\(|readDeferredPayment|listOutstandingSales" packages apps -g '!*.test.ts'`
lists, and the till files that decide where **Make it a full invoice** shows (named in P9-1). Two
runs settle one claim each (P9-3).

**What staff can do when it lands:** on Monday 30/11/2026 a driver from Acme SL takes 1 beer
(€3.00) and 2 chips (€6.00) at the Counter, €9.00 at 10 % (€8.18 base, €0.82 VAT), and the bill
is closed as a deferred payment. At the Counter that issues a receipt only (a Counter bill cannot
be closed as a deferred payment with a full invoice: `refuseUnavailableFullInvoice`,
`deferred-close.ts:166`, `working-order-invoice.ts:79-90`), FS/123, which prints «Pago aplazado.
Pagar por transferencia bancaria a la cuenta indicada, con referencia FS/123.» and the venue's
IBAN (`packages/country-es/src/receipt-labels.ts:114-118`). On Wednesday 02/12/2026 Acme's
accounts office asks for an invoice in its name before it pays. Staff open FS/123 in Find a bill
and press **Make it a full invoice**, as for any receipt (PR 6). Waitron issues the credit FS/140
(−€9.00: −€8.18, −€0.82) and FF/15 to Acme SL (€9.00: €8.18, €0.82), both dated 30/11/2026 as the
day of the sale. FF/15's paper says «Pago aplazado. Pagar por transferencia bancaria a la cuenta
indicada, con referencia FF/15.» with the IBAN, and no amount owed; the credit's paper says nothing
about payment. The accountant's deferred payments sheet for 30/11 keeps FS/123's row, €9.00, and
names FF/15 in a new column, so the transfer is chased under FF/15's number. Nothing changes when
the money arrives: Waitron records no payment for a deferred bill, now or later (guide
`table-service.md:1409-1410`). **Unpaid receipts** (a table's printed bill waiting for payment, a
bill the day's close issued, a bill whose guests left without paying) are built too, by Task 9.2
(revised 2026-12-02; see **Added**).

**How such a receipt is stored today** (read):
- *Issued, not settled.* `issueUnpaidInvoice` (`apps/server/src/working-order-invoice.ts:349-391`)
  records the sale with `settlement: { kind: "deferred" }` (`:380`), which writes no tender and no
  `sale_settlements` row (`packages/core/src/record-sale.ts:94-99`). Its callers: Print the bill
  (`meal-end.ts:157`), the day's close (`close-of-day.ts:135`), an unpaid departure
  (`unpaid-departure.ts:123`, which also writes an `unpaid_departures` row, `:284-292`), and a
  deferred close (`deferred-close.ts:185`, settled in the same transaction). The first three work
  on a table's bills only (`meal-end.ts:107`, `close-of-day.ts:169`, `unpaid-departure.ts:90`). The
  bill stays `placed`. A later payment calls `settleSale` through `settleIssuedOrder`
  (`till-sale.ts:527-535`; `bill-payment-settlement.ts:354`), which is due the sale's total plus
  `correctivesOf` (`packages/core/src/settle-sale.ts:46-55`, `:89-102`), and the coverage trigger
  checks the same sum (`packages/db/triggers/core.sql:138-157`).
- *Closed as a deferred payment.* `closeBillDeferredTx` (`deferred-close.ts:90-251`) issues the
  invoice if the bill has none (`:182-185`), refuses a bill whose invoice was already corrected,
  paid or voided (`:154-158`, `:303-318`), settles it with **one** tender of method `deferred` for
  the whole total (`:193-207`), and writes a `deferred_closures` row naming the sale (`:237-249`).
  That is the only writer of a `deferred` tender: bill payments are cash or card only
  (`packages/db/src/schema/bill-payments.ts:23`), and `rg -n "method: \"deferred\"|method: 'deferred'"
  apps packages -g '!*.test.ts'` finds only `deferred-close.ts:198`, types and a development script
  (`apps/server/scripts/receipt-look.ts:596`). The receipt is settled, its bill
  `settled`. Refund offers nothing on a `deferred` tender (pinned at
  `apps/server/src/tender-refund-balance.test.ts:216-222`).

**What the swap does with it today, and why** (read): `admitReissue` refuses both kinds with reason
`unpaid`: no settlement row, or any tender of method `deferred`
(`packages/core/src/record-reissue.ts:291-299` [`:284-292`]). Without it, the swap would write a
credit and a full invoice for a receipt that is still owed. For the deferred kind nothing would go
wrong with the money (the receipt keeps its tender and its settlement, N2), but FF/15's paper would
say only «Pago aplazado.» with no bank details: `readDeferredPayment` follows a sale back only
through replacements (`apps/server/src/receipt-deferred-payment.ts:20-33`), so it answers nothing
for FF/15, and the A4 layout then falls back to the bare words (`invoice-layout.ts:462-464`) and
the roll to the tender's own line (`receipt-document.ts:320-322`, `:358-359`); and the deferred
sheet would not name FF/15. For the unsettled kind, see **Added** (revised 2026-12-02).

**Decisions** (mine; the owner or the watcher may overrule):
- **P9-1. Which unpaid receipts (owner). Answered 2026-12-02: all of them** (revised 2026-12-02).
  This bullet proposed that a receipt with no payment recorded stay refused. Asked, the owner
  picked "Build the unpaid ones too" (`~/waitron-campaign/questions.md`, the entry "## WATCHER
  2026-12-02 20:08 — PR 9 P9-1: the owner wants the unpaid receipts built too"). Task 9.1 builds the
  deferred kind as cleared; Task 9.2 builds the unsettled kind (**Added**). Two readings from the
  question still hold, and Task 9.2 acts on both. First, no till screen offers **Make it a full
  invoice** on an unsettled receipt: the button is drawn only on a receipt opened as a past document
  (`apps/till/src/screens/till-ticket-view.ts:915`), and none of the eight callers of
  `#openHistoricalReceipt` (`rg -n "this.#openHistoricalReceipt\(" apps/till/src/till-app.ts`, each
  read: `till-app.ts:7968-7976`, `:8146-8153`, `:8078-8085`, `:15779`, `:19389-19400`,
  `:22904-22914`, `:860`, `:23945`) opens one; Find a bill lists an unsettled receipt as a bill, not
  a transaction (`find-bill-transactions.ts:114-116`; `find-bill-bills.ts:55`, `:115-119`). Second,
  once swapped, an unsettled receipt's bill is still `placed`, so Nothing was served and Reopen bill
  can reach it (`lockPlacedOrder`, `working-order-counter.ts:251-275`); **Added** says what each
  then does, as run.
- **P9-2. What the credit and the full invoice carry.** As in every swap: the receipt's standing
  lines and VAT split (`receiptStandingOf`, `record-reissue.ts:307`), the receipt's day, the receipt's filed description
  (PR 7a), no tender and no settlement (`record-reissue.ts:99`, `settlement: { kind: "deferred" }`,
  which here means "nothing taken", as for every swap). A deferred receipt stands at its own
  figures: deferred close refuses an invoice that was already corrected (`deferred-close.ts:154-158`),
  and Correct invoice can give nothing back on it afterwards, since no tender is refundable
  (`invoice-corrections.ts:171-186`, `money_short`). The fresh reader's run (2026-12-02, not
  repeated by me) showed it: a Counter bill closed as a deferred payment for €18.00, with only
  `admitReissue`'s change made, is made a full invoice; then Correct invoice's preview on the receipt
  is refused `money_short` with nothing to give back, Correct invoice on the full invoice
  `invoice_correction.not_settled`, Refund offers no payment, Cancel and Reopen bill are refused
  `working_order.not_placed`, deferred close is refused `final_without_deferral`, and
  `readDeferredPayment` answers nothing for the full invoice and the credit (P9-4's step not yet
  made).
- **P9-3. Where the debt stays and how it is paid (N2).** On the receipt: its `deferred` tender, its
  settlement and its `deferred_closures` row are untouched, and the sheet keys on that row
  (`deferred-payment-export.ts:55-56`). The money arrives outside Waitron and nothing records it
  (guide `table-service.md:1409-1410`), so no settlement path changes. For the record, and for the
  alternative: `settleSale` and the coverage trigger already count the full invoice's correctives
  against the receipt (Task 2.2): the trigger's third and fourth branches read `sale_reissues`
  (`triggers/core.sql:150-155`), and `correctivesOf` has the same two (`correctives-of.ts:19-33`).
  Runs: `pnpm --filter @waitron/core exec vitest run src/settle-sale.test.ts -t "receipt made a full
  invoice" --reporter=default` (Tests 1 passed, 23 skipped; the case at `settle-sale.test.ts:693-735`:
  €9.00 refused `sale.tender_shortfall` with due €6.00 after a −€3.00 R1 on the full invoice, €6.00
  settles) and `pnpm --filter @waitron/db exec vitest run src/schema/sale-settlements.test.ts
  --reporter=default` (Tests 12 passed; the trigger copy at `:227-290`).
- **P9-4. The full invoice's paper prints the bank details.** `deferredTenderQuery`
  (`receipt-deferred-payment.ts:20-33`) gains one recursive step: from a sale that is a
  `sale_reissues.invoice_sale_id` to its `original_sale_id` (through `sale_reissues_invoice_key`).
  So FF/15, and an R4 "S" replacing FF/15 (replacement, then full invoice, then receipt), find the
  receipt's `deferred` tender. It never follows `credits_sale_id`: the credit took no money and asks
  for none. The three callers then carry the account with no change of their own: the receipt roll
  (`receipt-print.ts:319`), the A4 and email copy (`invoice-document.ts:157`) and the till's
  on-screen receipt (`till-receipt-preview.ts:20`). The roll's and A4's instruction quotes `band.invoiceNumber`
  (`invoice-layout.ts:467`, `receipt-document.ts:374`), the number the same band prints as the
  document's own heading (`receipt-document.ts:170`, `invoice-layout.ts:124`), so FF/15's says FF/15. FF/15's payment lines are already the receipt's (`readSalePayments`,
  `sale-payments.ts:70-102`, PR 5b), and a deferred document prints the instruction in place of an
  owed amount (`receipt-document.ts:369-381`), so no "owed" line appears. Its doc comment
  (`:5-9`) names the new step.
- **P9-5. The deferred sheet names the full invoice.** `DeferredPaymentInvoice` gains
  `reissuedAs: string | null` beside `replacedBy` (`deferred-payment-export.ts:27-28`): the latest
  version of the full invoice made from the row's sale, that is its R4 "S" replacement when AEAT
  refused it and it was put right, else the full invoice itself (`sale_reissues.original_sale_id =
  deferred_closures.sale_id`, then a left join of the replacement through
  `sales_one_replacement_uq`, as `correctives-of.ts:26-32` reaches it), with its number from its
  series, read in the rows query (`:42-63`). That is the number the customer's latest paper quotes,
  since the replacement's paper finds the tender through P9-4 and quotes its own number. One step
  only, as `replacedBy` names one; a replacement of that replacement is not followed. The sheet gets one
  column after **Replaced by**: EN "Made full invoice", ES «Pasada a factura completa»
  (`apps/server/src/i18n/deferred-payment-export.ts`). The row keeps the receipt's own type,
  customer (none) and figures, as `replacedBy` leaves them; a refund on FF/15 already appears under
  **Corrected by**, since that column reads `correctivesOf` (`:80`), which also takes in the
  replacement's own correctives and leaves the replacement out (`correctives-of.ts:21-32`).
- **P9-6. Outstanding lists and Find a bill: no change for the deferred kind** (revised 2026-12-02:
  Task 9.2 adds the full invoice's number to Find a bill's bill search, **Added**). PR 9's rule
  said outstanding lists name the full invoice beside the receipt. A deferred receipt is settled, so no outstanding list holds
  it: `listOutstandingSales` reads unsettled sales only (`list-outstanding-sales.ts:53-58`) and has
  no product caller (`rg` finds only `packages/core/src/index.ts:37`); Find a bill's bill rows are
  open, placed or not-handed-over bills and leave deferred ones out (`find-bill-bills.ts:50-56`).
  In Find a bill's transactions FF/15 already shows the receipt's way of paying
  (`find-bill-transactions.ts:109-113`) and the receipt's table (PR 4a's scope).
- **P9-7. Deferred close's `reissued` state (moved here by Task 4.4b's as-built note): not built.**
  Deferred close cannot meet a swapped receipt: a swap still needs a settled receipt, whose bill is
  `settled`, which deferred close refuses (`final_without_deferral`, `deferred-close.ts:122`, pinned
  at `deferred-close-refusal.test.ts:346-354`); the credit and the full invoice have no bill
  (`record-reissue.ts:91-102` passes no working order). (Revised 2026-12-02: after Task 9.2 a
  swapped receipt can be unsettled, and deferred close then admits it and settles the receipt as for any issued bill; still
  no `reissued` state is needed, since P9-5's `reissuedAs` names the full invoice either way.) That
  test's name says "which only a paid receipt can be"; it becomes "a bill whose receipt was paid and
  then made a full invoice" (name only).
- **P9-8. Refusals** (revised 2026-12-02). `unpaid` goes entirely, in Task 9.2: no receipt is
  refused for being unpaid. Its till wording (`apps/till/src/i18n/codes.ts:1254-1257` [`:1250-1253`])
  and `NOT_YET` (`:1193-1196`, used by nothing else once PR 8 lands) are deleted, and the wording
  this bullet proposed is not written. Task 9.1 leaves both as they are. Every other refusal is
  unchanged. After the swap of a deferred receipt, Cancel and Reopen bill stay refused
  `working_order.not_placed` (the bill is `settled`, N9), and Refund or Correct invoice from FF/15
  or FS/123 gives nothing back, as on FS/123 before the swap (P9-2, the fresh reader's run).
- **P9-8b. The receipt's own paper is left quoting its own number, on purpose.** A reprint of FS/123
  after the swap still asks for the transfer quoting FS/123: `readDeferredPayment` finds FS/123's own
  tender, and the instruction quotes the printed document's number (P9-4). It is the document the
  customer was first given; the sheet's row for FS/123 names FF/15 beside it (P9-5), so the
  accountant matches a transfer quoting either. Do not "fix" it to quote FF/15.
- **P9-9. Left as they are** (read; each keys on the receipt's bill, sale or tenders, or meets the
  credit and FF/15 only where an earlier PR already decided): the daily figures' deferred total sums
  the receipt's tender (`daily-sales-figures.ts:56-72`), which the swap does not touch; the orders
  list and order detail key on the bill and leave both documents out or show PR 4b's block
  (`orders-list.ts:162-178`, `orders-detail.ts:685-692`); `parties.ts:715-717`, `party-close.ts:177-181`,
  `meal-end.ts:232-238`, `served-dishes.ts:23-70`, `order-group-reads.ts:505`,
  `order-group-release.ts:132-138`, `working-order-table-state.ts:232`, `bill-reopen-state.ts:19-23`,
  `owed-receipts.ts:72-82` and `unpaid-departure.ts` key on working orders or departures, which
  neither document has; `bill-refunds.ts:154-161`, `tender-refund-balance.ts:95-97`,
  `advance-taken-off.ts:126-131` and `invoice-corrections.ts:157-161`, `:258-262` read the
  receipt's settlement (FF/15 maps to the receipt first, `correctionSaleOf`, `sale-payments.ts:24-30`);
  `invoice-document.ts:67-70`, `transaction-receipt.ts:112-115` and `till-sale.ts:125`, `:240-244`
  read the printed sale's settlement and tender block, which `readSalePayments` already routes to
  the receipt for FF/15; `handover-return.ts:162`, `:239`, `:499-500` copies settlements and tenders
  by sale and PR 4b's `sale_reissues` rows; `record-sale.ts`, `settle-sale.ts`, `bill-advances.ts:187`,
  `bill-payment-settlement.ts:426` and `working-order-invoice.ts:380` are writers. The VAT return and
  the accountant's other sheets count the pair as for any swap (N4).
- **P9-10. Guide and adviser.** Guide: one sentence at the end of the deferred-payment section's
  paragraph on the bank account (English after `table-service.md:1419`, Spanish after `:1520`): "If
  the customer later asks for a full invoice, make the receipt a full invoice from **Find a bill**:
  it asks for the transfer quoting the full invoice's number." / «Si el cliente pide después una
  factura completa, pasa el ticket a factura completa desde **Buscar cuenta**: pide la transferencia
  con el número de la factura completa como referencia.» It changes what staff do: without it nobody
  would know a deferred Counter receipt can become an invoice. Adviser (question 15): Task 9.2
  writes the text for both kinds (revised 2026-12-02; **Added**), with a sub-point giving the
  example above (S/ and F/ numbers, in the sheet's style): the debt stays recorded against the
  ticket, and the full invoice asks for the transfer quoting its own number. If the adviser says no,
  the admission goes back to refusing.

**Task 9.1 (one implementer, after PR 8 lands): admit a deferred receipt, and its paper and sheet.**
- `packages/core/src/record-reissue.ts:291-299` [`:284-292`]: drop the `deferred` tender read; refuse
  `unpaid` only when there is no settlement row. The `tenders` import stays (the pending-refund read
  uses it, `:262-265`).
- `apps/server/src/receipt-deferred-payment.ts`: P9-4's step and doc comment.
- `apps/server/src/deferred-payment-export.ts` and `apps/server/src/i18n/deferred-payment-export.ts`:
  P9-5.
- `apps/till/src/i18n/codes.ts`: no change in this task (revised 2026-12-02: Task 9.2 deletes
  `unpaid` and `NOT_YET`).
- Guide: P9-10's sentence (revised 2026-12-02: the adviser's text moves to Task 9.2). This plan:
  §1's "Still unavailable … receipts still unpaid" and row A-D7 say PR 9 builds both kinds (revised
  2026-12-02); §1 item 3 ("Who approved it") records the owner's answer to P9-1, with its date and
  where it is recorded; §5's `deferred-close.ts` row points at P9-7; "Order, and overlaps" says PR 9 is built after PR 8, where it now reads "PR 6 → PRs 7, 8, 9
  in any order". No backlog entry names PR 9 or unpaid receipts
  (`rg -n -i "still unpaid|deferred.*full invoice|full invoice.*deferred|unpaid receipt" docs/backlog.md docs/backlog/`
  found none on this topic), so the backlog does not change.
- **Tests, failing first.** The server cases use `deferredCloseVenue`'s Counter bill closed as a
  deferred payment for €18.00 (€16.36 base, €1.64 VAT, as `deferred-payment-export.test.ts:241-254`
  prints it) and `reissue(venue, receiptId)` (`apps/server/src/testing/reissued-receipt.ts:157-182`):
  - `packages/core/src/record-reissue.test.ts`: the €9.00 receipt settled by one `deferred` tender
    (the setup of the case titled "refuses a receipt closed as a deferred payment") is made a full
    invoice: credit −€9.00 (−€8.18, −€0.82), full invoice €9.00 to the customer; neither has a tender
    or a settlement; the receipt keeps its one `deferred` tender of €9.00 and its settlement. A
    receipt with no settlement is still refused `unpaid` (the case titled "refuses a receipt nobody
    has paid yet", unchanged until Task 9.2 makes it an admission). Cases are named by title
    because PR 8 moves their lines.
  - `apps/server/src/receipt-deferred-payment.test.ts`: `readDeferredPayment` answers the account for
    the full invoice made from a deferred receipt, and for an R4 "S" replacing that full invoice
    (`insertCorrective(…, { replaces: true })`, as `:77-88` does), and nothing for its credit, nor for
    the full invoice made from a cash receipt (control: without the new step the first assertion
    fails, which is the case to watch fail); the existing plan check (`:104-112`) still finds tenders
    through `tenders_sale_idx` with no `SCAN t`. On the 58 mm roll only (the watcher's change of 2026-12-02
    19:42: one paper, no A4 or email repeat), the full invoice prints the instruction quoting its own number and the IBAN, never paid or owed (as
    `:183-208` asserts for a replacement); the credit prints no payment, nothing owed and no
    `deferredPayment` (as `reissue-payments.test.ts:84-93` does for a card receipt's credit).
  - `apps/server/src/deferred-payment-export.test.ts`: that bill closed, then its receipt made a
    full invoice: the receipt's row
    keeps type F2, €18.00 and no customer, and names the full invoice's number in `reissuedAs`; the
    workbook's row carries it in the column after **Replaced by**, headed as P9-5 says in English and
    Spanish; the credit and the full invoice get no row; a deferred receipt not made a full invoice
    has `reissuedAs: null` and an empty cell; after that full invoice is replaced by an R4 "S"
    (`insertCorrective(…, { replaces: true })` on it), the row's `reissuedAs` names the R4's number,
    and the R4's roll quotes that same number in its transfer instruction (P9-5).
  - `apps/server/src/reissue-corrections.test.ts` (or beside the deferred cases above): after the
    swap of the deferred receipt, `readCorrectableNow` (`invoice-corrections.ts:226`) answers a
    `correctable` of 0 for the receipt, and for the full invoice once mapped through
    `correctionSaleOf` (`sale-payments.ts:24-30`), as the routes map it (P9-2).
- **Tests that pin today's refusal and change by this decision** (named in the PR's "Changed test
  checks"): `packages/core/src/record-reissue.test.ts`'s case "refuses a receipt closed as a deferred
  payment" (`:964-974` at this commit; becomes the first case above);
  the till's wording checks move to Task 9.2 (revised 2026-12-02).
  **Shape only** (a new key or cell, same behaviour): `deferred-payment-export.test.ts:82-96`
  (gains `reissuedAs: null`), `:197` (`slice(9)` gains an empty fourth cell), `:241-254` (the row
  gains an empty last cell). **Name only:** `deferred-close-refusal.test.ts:346` (P9-7).
  Unchanged and still passing until Task 9.2 changes them (revised 2026-12-02):
  `full-invoice-reissue-api.test.ts:389` (`unpaid` for a sale with no settlement); `codes.test.ts:2002` (no refusal sends staff to somebody else); and two till tests
  that fake a `reason: "unpaid"` refusal, `apps/till/src/full-invoice-reissue-flow.test.ts:257-258`
  (reads its words through `codeMessage`, so the new wording passes) and
  `apps/till/src/screens/till-ticket-view.test.ts:2730` (measures the refusal line's edges; no
  words).
- Run those files, `apps/server/src/reissue-payments.test.ts`, `apps/server/src/guide-content.test.ts`,
  `scripts/guide-links.test.ts`, `scripts/corrective-sums.test.ts` (root project), and, unedited,
  `packages/fiscal-verifactu/src/inmutabilidad.test.ts` and the golden huella files
  (`sale-amount.huella.test.ts`, `correction-amount.huella.test.ts`, `money-conversion.huella.test.ts`).

**Size, re-estimated:** about +24 and −6 product lines (core −6, server +20, guide +4), about +155
test lines (revised 2026-12-02: the till wording moved to Task 9.2, and the A4 and email paper tests
were dropped), about +20 doc lines (adviser, plan). No schema change, no migration, no new error
code. Task 9.1 and Task 9.2 (**Added**) are one pull request.

**Alternatives.**
- **Build the unsettled kind too.** Chosen by the owner on 2026-12-02 (revised 2026-12-02); built
  by Task 9.2 (**Added**), which replaces the sketch that stood here.
- **Leave both refused (A-D7 as built).** A company that pays a Counter bill later by transfer
  never gets a full invoice for it.

#### Added 2026-12-02 (unpaid receipts, owner's answer)

**The answer.** Asked whether a receipt with no payment recorded should stay refused, the owner
picked **"Build the unpaid ones too"** (`~/waitron-campaign/questions.md`, the entry "## WATCHER
2026-12-02 20:08 — PR 9 P9-1: the owner wants the unpaid receipts built too"). The watcher, in the
same entry: build it "with the guards that keep Cancel and Reopen bill from acting on a receipt
once its full invoice exists", test each layer once, and aim well under +45 product and +350 test
lines. Base for this part: `main` `32501607fa`. `git diff --stat f2dccfd0d8 32501607fa -- apps
packages` prints nothing, so the line numbers above still hold; PR 8's lines are in brackets, as
above.

Words used below: a **receipt** is a simplified invoice (series FS); a **full invoice** names a
company (series FF); the **credit** is the negative receipt the swap writes. A bill is
**settled** once Waitron has recorded it fully paid; each payment recorded against a sale is a
**tender**. **Nothing was served** is the till's Cancel. **Reopen bill** credits a printed bill and
copies its dishes to a new bill. An **R1** is a corrective invoice for a sale that was undone (VAT
law art. 80); an **R4** is one for any other reason. An **annulment** is AEAT's record saying an
invoice should never have existed.

**What was read and what was run.**
- Read at `32501607fa`: every reader of a bill's issued sale, found with `git grep -n
  "readOutstandingSaleForOrder(\|readIssuedSales(\|hasInvoice(\|lockPlacedOrder(\|stillOwedOnIssuedBill(\|paidOnIssuedBill("
  32501607fa -- apps/server packages ':!*.test.ts' ':!**/testing/**'`; every settlement writer, with
  `git grep -n "settleIssuedOrder(\|settleIssuedOwingNothing(\|settleSale(" 32501607fa -- apps
  packages ':!*.test.ts'`; and every path that credits, annuls or reopens a bill's invoice, with
  `git grep -n "creditWholeInvoice(\|cancelPermission(\|recordVoid(\|reopenToSplitIn(\|splitAfterPrint(\|cancelPlacedOrder(\|billReopenRefusal(\|correctionTargetFor("
  32501607fa -- apps packages ':!*.test.ts' ':!**/testing/**'`.
- Run by me: a scratch test in a throwaway worktree at `32501607fa` (in a `mktemp -d` folder, since
  deleted), with the `unpaid` line of `admitReissue` removed. It used the server's own fixtures
  (`provisionOrderVenue`, `seatedWith`, `printed`, `payInCash`, `split`, `departed`,
  `placedIssuedBill`, and `reissue` from `testing/reissued-receipt.ts`). Command: `pnpm --filter
  @waitron/server exec vitest run src/zz-probe-unpaid-swap.test.ts --reporter=default`; Tests 9
  passed at its last run, after the changes named in cases D, G and H. Its cases printed what they found rather than asserting it; each outcome quoted below
  names its case (A to H).
- Run by me, with three of Task 9.2's server changes applied in that worktree (the two in
  `cancel-credit.ts` and the one in `owed-receipts.ts`): `pnpm --filter
  @waitron/server exec vitest run src/cancel-unserved.test.ts src/split-after-print.test.ts
  src/full-invoice-credit.test.ts src/split-after-print.money.test.ts src/owed-receipts.test.ts
  src/cancel-placed-order.kitchen.test.ts src/reopen-with-advance.bill-actions.test.ts
  --reporter=default`: Test Files 7 passed, Tests 195 passed. `pnpm --filter @waitron/core exec
  vitest run src/record-reissue.test.ts`: 2 failed (the two cases that pin `unpaid`), 37 passed.
  `pnpm --filter @waitron/server exec vitest run src/full-invoice-reissue-api.test.ts
  src/deferred-close-refusal.test.ts`: 1 failed (the `unpaid` row), 58 passed.
- Two helpers traced the till's paths and the money readers. One ran its own scratch test (since
  deleted) whose swap repeated `recordReissue`'s writes. Their claims are marked "(helper, read)" or
  "(helper, run)"; I checked the cited lines of the till paths but did not repeat their runs.

**What staff can do** (worked example, 2026):
- *(a) A table's printed bill, part paid, made a full invoice, then paid.* Thursday 03/12, table 6:
  two set lunches at €15.00 and two small beers at €3.00, €36.00 at 10 % (€32.73 base, €3.27 VAT).
  At 15:10 staff print the bill: receipt FS/151, waiting for payment. One guest pays €10.00 in cash
  (**An amount**). The other wants an invoice for Acme SL. Staff open **Pay** on the bill and choose
  **Full invoice instead**. On a printed bill that opens FS/151 as Find a bill opens a receipt, and
  staff press **Make it a full invoice** (PR 6's form). Waitron writes the credit FS/152 (−€36.00:
  −€32.73, −€3.27) and FF/17 to Acme SL (€36.00: €32.73, €3.27), both dated 03/12, and prints FF/17,
  then the credit (N6). FF/17's paper lists the €10.00 paid and €26.00 still owed: while the receipt
  is unpaid, its payment lines are the bill's payments (helper, run; `sale-payments.ts:70-100`,
  `receipt-payments.ts:189-200`). The bill still asks for €26.00. The credit and FF/17 belong to no
  bill (`record-reissue.ts:91-129` passes no working order). A bill's amount due is its own sale's
  total plus that sale's correctives (`sale-due.ts:32-64`), and those leave the credit out: it sets
  `credits_sale_id`, not `corrects_sale_id` (`record-reissue.ts:118`, `correctives-of.ts:4-13`). The
  Acme guest pays €26.00 by card. That payment settles FS/151 (`bill-payment-settlement.ts:332-365`)
  with two tenders, €10.00 cash and €26.00 card, each naming its bill payment (`:315-324`). The
  credit and FF/17 get none. Case B ran this: a €48.00 printed bill, €20.00 paid, swapped, then
  €28.00 paid. The receipt was settled once, with tenders of €20.00 and €28.00, each holding a bill
  payment id. Nothing new prints, since the original printed at Print the bill. In case A, the
  receipt's one print job, from Print the bill, stayed its only one. The day's takings count €10.00
  cash and €26.00 card once (helper, run; `packages/reporting/src/cash-up.ts:105-119`). The
  accountant's invoice sheet holds FS/151 +€36.00, FS/152 −€36.00 and FF/17 +€36.00, as for any
  swap (N4; helper, run). The till's payment screen names FS/151, the bill's own sale. That is left
  as it is, as P9-8b leaves the receipt's own paper.
- *(b) A bill the day's close issued.* Table 3 is still open when Wednesday 02/12 ends. The close
  issues FS/149 for its €30.00 bottle of wine (€27.27 base, €2.73 VAT), dated at the day's end and
  printed nowhere (`close-of-day.ts:84-88`, `:118-142`). On Thursday morning the guest asks for an Acme
  invoice before paying. Staff take the same steps: **Pay**, **Full invoice instead**, **Make it a
  full invoice**. The credit FS/150 and FF/16 are both dated 02/12 (D10). Paying settles FS/149, as
  in (a). Then the till asks the box to print "the receipt original if one is still owed"
  (`till-app.ts:20888-20900`, which calls `POST /api/sales/:id/receipt` with `ifOwed`,
  `till-sale-receipt-routes.ts:338-358`, which asks `owesOriginal`, `owed-receipts.ts:63-110`).
  That check never looks at the swap, so today it would print FS/149's original after the customer
  got FF/16, a receipt that is already credited. Case G ran this: a Counter bill issued with no
  paper, swapped, then paid. The request queued one original of the receipt; with Task 9.2's
  condition it queued none. A day's close bill is always on an open table: the close finishes no
  table, and **Finish table** refuses while a printed bill is unpaid and not left unpaid
  (`party-close.ts:187-196`) (helper, read).
- *(c) Guests who left without paying.* On Friday 04/12, two people from Acme leave table 9
  owing one beer and two chips, €9.00 (€8.18 base, €0.82 VAT). Staff record the unpaid departure,
  which issues FS/160; with no other bill open, the table is finished. On Saturday 05/12 Acme's office asks for an invoice
  before it pays. Staff open **Find a bill**, whose bills strip lists the bills left unpaid
  (`till-find-bill-screen.ts:230-238`, `find-bill-bills.ts:142-147`), and tap the bill. In its
  collection window they choose **Full invoice instead**, then **Make it a full invoice**, and
  email FF/18 (€9.00, dated 04/12, which shows €9.00 owed). The departure stays recorded against
  FS/160. Case E ran it: departure, swap, then €18.00 collected in cash; the receipt was settled and
  the departure row kept. Case F ran the other order (swap, then departure); the departure's answer
  named the receipt. When Acme's person comes in to pay, staff find the bill the same way: by
  FS/160, by the table or, after Task 9.2, by FF/18's number or "Acme". They collect €9.00 in cash
  or by card, which settles FS/160 on the day they pay. If Acme pays by bank transfer instead, the till
  cannot close the bill as a pay-later bill: the collection window takes cash or card only
  (`find-bill-dialog.ts:329-360`), and the till offers pay-later close only on a table's or the
  Counter's Pay (`till-app.ts:11233-11275`). The box itself would accept it (fresh read,
  2026-12-02; question 2). That predates PR 9.
- A bill left unpaid that already holds a part payment opens in Pay, not the collection window
  (`till-app.ts:7896-7911`, `find-bill-bills.ts:128-130`). A Counter order issued and still waiting
  for payment reaches Pay or the collection window too. **Full invoice instead** is in both places.

**Where staff press it** (helper, read; I checked the lines cited). No screen opens an unsettled
receipt as a past document today (P9-1's reading of `#openHistoricalReceipt`'s eight callers).
Find a bill's transactions leave unsettled receipts out on purpose (`find-bill-transactions.ts:114-116`,
pinned at `find-bill-transactions.test.ts:200`, `:218`). Pay offers **Full invoice instead** only
on a bill not yet printed (`pay-invoice-choice.ts:118-133`, `open.printed !== true`). Task 9.2 adds
a way in at both places that take an unsettled receipt's money: Pay on a printed bill (a table's,
or one that Find a bill opens there, `till-app.ts:7896-7911`), and Find a bill's collection window
(`find-bill-dialog.ts`). On Pay it is a branch of its own, keyed on `open.printed === true` and the
balance naming its sale, whatever the surface (fresh read, 2026-12-02). Today's offer needs an open
party or the Counter's own panel (`pay-invoice-choice.ts:122-133`), so it would never show for a
part-paid bill whose guests left, which Find a bill opens in Pay as a printed Counter-surface bill
(`till-app.ts:7896-7911`). `printed` is true there (`:7908`), on a table bill with a receipt and on
a Counter order with one (`:21735-21744`). In each, **Full invoice instead** (the existing words, `invoice.full_instead`,
EN `strings.ts:856`, ES `:3981`) opens the bill's receipt through `#openHistoricalReceipt`. There
PR 6's **Make it a full invoice** does the rest (`till-ticket-view.ts:915`). Back then returns to
Find a bill, as it does after a part payment's own ticket (`till-app.ts:22904-22914`). The till gets
the receipt's sale id from the bill's balance (`readBillBalance`, `bill-balance.ts:232`) and from
Find a bill's bill row, whose query already selects it (`find-bill-bills.ts:87`). Both screens use
the shared pieces as they stand on `main` (the watcher's entry of 2026-12-02 16:47).

**The guards: every route that can act on an unsettled receipt's bill, and what it does after the
swap.** Each was read at the lines cited; "case" names a run above.

| Route (till words) | Server path | After the swap, with only `unpaid` removed | Task 9.2 |
|---|---|---|---|
| Take a payment, whole or part (Pay; collection window) | `POST /api/working-orders/:id/payments` → `bill-payment-settlement.ts:332-365` → `settleIssuedOrder` (`till-sale.ts:527-550`) | settles the receipt; the tenders go on the receipt (cases A, B, E, F). The till's settlement window then shows the receipt (`getFiledTicket(billId)`, `GET /api/sales/:workingOrderId`, `readSettledTicket`, `till-sale.ts:217-300`) | nothing; the window is kept (P9-14) |
| Nothing was served (Cancel) | `POST /api/working-orders/:id/cancel` (`till-drawer-and-cancel-routes.ts:113-142`) → `cancelPlacedOrder` (`working-order-counter.ts:185-225`) | **annuls the receipt** while its credit and full invoice stand. `cancelPermission` reads the customer and correctives of the receipt itself (`cancel-credit.ts:56-73`), so it answers `sale.void` and `recordVoid` runs (`working-order-counter.ts:208-209`). Case D: answer `filed: "cancellation"`, a `sale_voids` row and an `anulacion` record for the receipt | acts on the full invoice. `cancelPermission` asks `correctionTargetNamesACustomer` (`correction-history.ts:194-203`), which follows the swap, so it answers `sale.rectify`. `creditWholeInvoice` then files an R1 on the full invoice to its customer and settles the receipt owing nothing (`cancel-credit.ts:102-148`), as Nothing was served does on a printed full invoice (`full-invoice-credit.test.ts:177-215`). Case D with the change: R1 −€18.00 on the full invoice, no annulment. Control D0, with no swap: still a cancellation |
| The same, when a corrective reached the receipt before the swap | as above | the credit is the receipt's whole total set against the full invoice's lines (`cancel-credit.ts:115-127`), and is refused. Case H: receipt €30.00 less a −€12.00 corrective, full invoice €18.00; Cancel refused `sale.correction_exceeds_total` (remaining 18.00, correction −30.00) | `creditWholeInvoice` takes `standingCredit` whenever the target is not the bill's own sale (one condition at `:116`). (2026-12-09: A1643 PR 8 replaced this condition: `creditToZero` takes `standingCredit` only when the target holds corrections, and otherwise reverses the target's own lines at the target's own total.) Case H with the change: R1 −€18.00. Such a corrective reaches an unpaid receipt only through the Fiscal filing page's corrective remedy (`packages/fiscal-verifactu/src/record-remedy-corrective.ts`), since Correct invoice needs a settled sale (`invoice-corrections.ts:157-161`) |
| Reopen bill; Pay's **Items** on a printed bill | `POST /api/working-orders/:id/split-after-print` → `reopenToSplitIn` (`split-after-print.ts:109-147`); `pay-for-items.ts:399-436` | Reopen bill credits the full invoice with an R4 to its customer and reopens the dishes on a new bill set as a full invoice to the same customer (`creditWholeInvoice` at `split-after-print.ts:121-128` through `correctionTargetFor`; `invoicedCustomer`, `:333-350`; `authorizeReopenedCredit`, `correction-reopen.ts:26-33`), as on a printed full invoice (`full-invoice-credit.test.ts:474-491`). Case C: R4 −€48.00 naming the customer's tax id, number FR/1; new bill F1 "Acme SL"; old bill abandoned; receipt settled. **Items** is refused `sale.correction_unsupported` naming the full invoice, as on a printed full invoice (`pay-for-items.ts:425-428`; `full-invoice-credit.test.ts:545-557`) (read) | nothing on the server; the dialogs' words (below) |
| Record unpaid departure | `unpaid-departure.ts:66-152` | records the debt against the receipt (case F) | nothing |
| Close as deferred payment (a table's or the Counter's Pay) | `closeBillDeferredTx` (`deferred-close.ts:90-251`) | admitted: its "already corrected" check reads `correctivesOf`, which leaves the credit and the full invoice out (`:303-330`). It settles the receipt with one `deferred` tender and writes the `deferred_closures` row naming it (helper, run) | the till then opens the full invoice, not the receipt (P9-14). Without that, `#onDeferredClosed` and `#onCounterDeferredClosed` (`till-app.ts:11532-11585`) open the documents window on the receipt through `getFiledTicket(billId)`, offering to print or email the credited receipt with a transfer instruction quoting the receipt's number; and a full invoice printed at a swap made before the close showed an amount owed, not bank details. P9-4 and P9-5 name the full invoice on any print or reprint of it and on the sheet (fresh read, 2026-12-02) |
| The day's close | `close-of-day.ts:194-202`, `:245-270` | leaves alone a bill that already has an invoice | nothing |
| Print the bill | `meal-end.ts:120-121` | refused `meal_end.already_issued` | nothing |
| Answer "Has this table paid?" on a bill copied at a restore | `copied-bill-answer.ts:31-112` | files nothing either way | the swap itself refuses `copied_bill.unanswered` while the receipt's bill awaits that answer (`refuseUnansweredCopiedBill`, `copied-bill-mark.ts:17`), as Cancel and Reopen do (`working-order-counter.ts:273-274`), because the old box may already have credited it. Existing code and wording (`apps/till/src/i18n/codes.ts:178-181`), which tells staff to answer the question on the bill, then try again |
| Refund a part payment | `bill-refunds.ts` | money only: no corrective or annulment is written there (command below the table) | nothing |
| Correct invoice, Give back, Refund a payment | `invoice-corrections.ts:157-161`, `:258-262`; `tender-refund-balance.ts:95-102` | before payment: refused `invoice_correction.not_settled`, and nothing to refund; after payment: as for any swap (PR 5) | nothing |
| The receipt original owed after payment | `owed-receipts.ts:63-110` | prints the credited receipt (case G) | `stillOwed` adds "not made a full invoice" (no `sale_reissues` row naming the sale as its original) |
| The swap itself | `full-invoice-reissue-api.ts:73-82` → `admitReissue` | (the subject) | `unpaid` goes; `refuseUnansweredCopiedBill` is added |

The refund row's receipt: `git grep -n "recordCorrection\|recordVoid" 32501607fa --
apps/server/src/bill-refunds.ts` printed nothing.

**The till's Nothing was served and Reopen bill dialogs.** They choose their words by the bill's
customer, which the till takes from the bill's staged invoice choice (`till-app.ts:20131-20148`;
`parties.ts:678`). A swapped receipt's bill names nobody there, so the dialog would say "If the
receipt printed, get it back from the guests" and "Corrective receipt … issued" while the box
files a corrective invoice to Acme. `readPartyBills` (`parties.ts:590-704`) gains `reissuedTo`, the
legal name of the full invoice's customer when the bill's receipt was made one, and the till passes
`bill.recipient?.legalName ?? bill.reissuedTo ?? null` at `till-app.ts:20143`. The dialog's
full-invoice words (`cancel-credit-dialog.ts:240`, `:300-307`, `:428-448`) then apply unchanged.
Another till learns `reissuedTo` only at its next read of the party's bills (fresh read,
2026-12-02): the swap writes no party revision (`full-invoice-reissue-api.ts:102-159`; read). The
till's live `billDraft` subscription lists `sales` and `sale_reissues` among its tables
(`apps/till/src/api/live-connection.ts:85-104`), but whether a notice there makes another till read
the party's bills again was not traced. Until it does, that till's dialog shows the receipt's
words; what the box files is the same, since the box decides it.

**Refusals.** No receipt is refused for being unpaid. `unpaid` goes from `ReissueRefusal` and
`admitReissue` (`record-reissue.ts:32-41`, `:291-299` [`:284-292`]), and from the till's words with
`NOT_YET` (P9-8, revised). A card payment still under way is no reason to refuse: whatever it takes
is received on the bill and settles the receipt (`bill-payment-settlement.ts:332-365`), and the swap
moves no money. The one refusal added uses an existing code, `copied_bill.unanswered`. No new error
code.

**Readers after swap-then-pay** (helper, run unless marked; P9-9's list stands for the rest):
- Counted once, on the payments' own days: cash-up and takings by method (`cash-up.ts:105-119`);
  bills closed per department (`packages/reporting/src/closed-bills.ts:16-29`); sales by VAT rate
  and counts, which leave the credit and the full invoice out (N3; `business-day.ts:231-248`). The
  VAT return counts all three documents, which net to one sale whether or not it is paid (N4; read).
- `listOutstandingSales` lists the receipt while unpaid and drops it once paid
  (`list-outstanding-sales.ts:53-58`). It has no product caller (P9-6).
- Named by the receipt's number only: the orders list in Sales & takings (`orders-list.ts:106-114`,
  its search at `:256-259`, as PR 4b left it, P9-9), the departure's answer, the Pay answer and the
  sheet of payments taken on another card machine. Left as they are: the receipt is where the money
  and the debt live (N2), and the order detail already shows the swap (PR 4b).
- Find a bill's bill row shows the receipt's number and what is still owed (`find-bill-bills.ts:87`,
  `:96-131`). Its search reads the bill's name, party, tables, order number and the receipt's number
  (`:262`), so FF/18 or "Acme" finds nothing (helper, run). Task 9.2 adds the full invoice's number
  and customer to that search, so a person holding FF/18 can find the bill to pay it.
- The deferred payments sheet after swap-then-defer lists the receipt's row (helper, run). P9-5's
  `reissuedAs` names the full invoice there.

**Decisions** (mine; the watcher may overrule):
- **P9-11. Nothing was served and Reopen bill act on the full invoice; they do not refuse.** The
  watcher asked for guards that keep them from acting on the receipt. Acting on the full invoice is
  such a guard, and it is what both already do on a printed full invoice, which is how the swapped
  bill now stands. A refusal would leave a company's full invoice for a meal nobody ate with no way
  to cancel it short of payment, since Correct invoice needs a settled sale; CLAUDE.md §3 asks a
  refusal to offer a way through. Cost: two changed lines in `cancel-credit.ts`, and one test each.
  Alternative: refuse both with one new code, its English and Spanish words and a test each, about
  the same size.
- **P9-12. A credited receipt's original is no longer owed** (`owed-receipts.ts`). The same
  condition covers a paid receipt swapped before its original printed, which the job that prints
  owed originals would still print today (`owedSales`, `owed-receipts.ts:244-268`, reads no swap;
  read, not run).
- **P9-13. Where staff press it:** as above. The cheaper alternative is question 1.
- **P9-14. After a swapped bill is closed as pay later, the till opens the full invoice; after it is
  paid, the settlement window stays on the receipt** (fresh read, 2026-12-02). Pay later: staff need
  the full invoice's paper with the bank details (P9-4), and the receipt's window would offer the
  credited receipt instead. Cost: `readSettledTicket` (`till-sale.ts:217-300`) answers `reissuedAs`
  (the full invoice's sale id and number, read through `sale_reissues`), about +5 server lines;
  `#onDeferredClosed` and `#onCounterDeferredClosed` (`till-app.ts:11532-11585`) open it with
  `#openHistoricalReceipt` in place of `#showTicket` when it is there, about +6 till lines; one
  `till-app` test. Paid: the settlement window shows the change to give and the payment just taken
  (`#showTicket`'s `settlementForTicket`, `till-app.ts:21086`), which the full invoice's past-document
  view does not; it offers a copy of the receipt, which nobody asks staff to hand over, and the full
  invoice, reprinted from Find a bill, lists the payment (helper, run). Accepted, at no cost; the
  same redirect there would cost about +15 till lines more and lose the change shown.

**Task 9.2 (one implementer, after Task 9.1, same pull request): admit an unpaid receipt, with its
guards.**
- `packages/core/src/record-reissue.ts`: `unpaid` leaves `ReissueRefusal` (`:41` [`:40`]); the
  settlement read and the refusal go (what Task 9.1 left of `:291-299` [`:284-292`]), and so does
  the `saleSettlements` import.
- `apps/server/src/full-invoice-reissue-api.ts`: `admit` (`:73-82`) calls
  `refuseUnansweredCopiedBill(tx, workingOrderIds)`.
- `apps/server/src/cancel-credit.ts`: `cancelPermission` asks `correctionTargetNamesACustomer` in
  place of the receipt's own customer (`:62-66`); `creditWholeInvoice` takes `standingCredit` when
  `target !== invoice.id` (`:116`). (2026-12-09: A1643 PR 8 replaced this condition: `creditToZero` takes `standingCredit` only when the target holds corrections, and otherwise reverses the target's own lines at the target's own total.)
- `apps/server/src/owed-receipts.ts`: `stillOwed` (`:63-104`) adds "no `sale_reissues` row has this
  sale as its original".
- `apps/server/src/find-bill-bills.ts`: the row answers the `sale_id` it already selects (`:87`), and
  the search (`:262`) adds the full invoice's number and customer, read through `sale_reissues`.
- `apps/server/src/bill-balance.ts`: `readBillBalance` (`:232`) answers the issued sale's id.
- `apps/server/src/parties.ts`: `readPartyBills` (`:590-704`) answers `reissuedTo`.
- `apps/server/src/till-sale.ts`: `readSettledTicket` (`:217-300`) answers `reissuedAs` (P9-14).
- `apps/till/src`: the API types for those four fields; `state/pay-invoice-choice.ts` offers
  **Full invoice instead** on a printed bill whose balance names its sale, whatever the surface (a
  branch beside today's `offered`, `:122-133`); `widgets/find-bill-dialog.ts` shows it; `till-app.ts`
  opens the receipt for both through `#openHistoricalReceipt`, passes `reissuedTo` to the cancel
  dialog (`:20143`), and opens the full invoice after a pay-later close (`:11532-11585`, P9-14); `i18n/codes.ts` deletes `unpaid` (`:1254-1257`
  [`:1250-1253`]) and `NOT_YET` (`:1193-1196`).
- Guide, one sentence each, English after `table-service.md:209` and Spanish after `:224` (lines at
  `32501607fa`; the file has moved on `main` since): "A printed bill not yet paid, or one whose
  guests left without paying, can be made a full invoice too: choose **Full invoice instead** on
  **Pay**, or in the window **Find a bill** opens for that bill, then **Make it a full invoice**. The
  bill is then paid as usual." / «Una cuenta impresa aún sin cobrar, o una cuyos clientes se fueron
  sin pagar, también se puede pasar a factura completa: elige **Factura completa en su lugar** en
  **Cobrar**, o en la ventana que **Buscar cuenta** abre para esa cuenta, y después **Pasar a factura
  completa**. La cuenta se cobra después como siempre.» It changes what staff do: nothing else
  tells them that an unpaid bill can become a company's invoice.
- Adviser, question 15 (English and Spanish, `docs/compliance/2026-11-19-adviser-meeting.md`, as PR
  8 leaves it, `:377`, `:670` on its branch): "a ticket still unpaid is refused at first and will
  follow it later" becomes "a ticket not yet paid, or closed as a deferred payment, follows it too
  (added on the day it lands): a payment taken later is recorded against the ticket, which keeps
  the debt" / «un tique aún sin pagar, o cerrado como pago aplazado, sigue el mismo camino (añadido
  el día en que se incorpore): el cobro posterior se registra contra el tique, que conserva la
  deuda». Two sub-points, in S/ and F/ numbers: P9-10's deferred example and example (c). This
  replaces P9-10's adviser text.
- This plan (Task 9.1 already does §1, A-D7 and §1 item 3): N9 says "A paid or deferred receipt's
  bill is settled, so Cancel and Reopen bill are refused `working_order.not_placed`. An unpaid
  receipt's bill is still placed (PR 9): Nothing was served files an R1 and Reopen bill an R4 on the
  full invoice, as on a printed full invoice, and the receipt is never annulled." §5's
  `cancel-credit.ts` row says the same. No backlog entry names unpaid receipts (Task 9.1's `rg`), so
  the backlog does not change.
- **Tests, failing first** (each layer once; the assertion that fails if the behaviour is deleted
  is named):
  - `packages/core/src/record-reissue.test.ts`: the case "refuses a receipt nobody has paid yet"
    (`:959-962` [`:1245-1248`]) becomes "makes a receipt nobody has paid yet a full invoice, writing
    no settlement": credit −€9.00, full invoice €9.00, and no settlement or tender on any of the
    three. It fails if `unpaid` comes back.
  - `apps/server/src/full-invoice-unpaid.test.ts` (new; `provisionOrderVenue`, `seatedWith`,
    `printed`, `payInCash`, `placedIssuedBill`): (1) a €48.00 printed table bill takes €20.00 in
    cash and is made a full invoice through `POST /api/transactions/:saleId/full-invoice`. Its
    balance answers the receipt's sale id and €28.00 outstanding. €28.00 in cash then settles the
    bill: the receipt holds one settlement and tenders of €20.00 and €28.00, each with a bill
    payment id, and the credit and the full invoice hold none. It fails if the route refuses, or
    if the money lands anywhere but the receipt. (2) A Counter bill issued with no paper is made a
    full invoice and paid; `POST /api/sales/:billId/receipt` with `ifOwed` then queues no job for
    the receipt, where the same steps without the swap queue one. It fails if `stillOwed`'s new
    condition is deleted (case G).
  - `apps/server/src/full-invoice-credit.test.ts`, in "Nothing was served on a printed full
    invoice" (fresh read, 2026-12-02: (1a) is new; the earlier text said (1b) failed with either
    change deleted, which was wrong):
    - (1a) one Tarta, printed with Print anyway, made a full invoice, then Cancel: the party's bills
      read names Acme in `reissuedTo`; Cancel files one R1 of −€18.00 on the full invoice to its
      customer, writes no `sale_voids` row and no annulment record, and settles the receipt. It
      fails if the `cancelPermission` change (`:62-66`) is deleted: case D filed a cancellation,
      and the fresh read's run filed an annulment.
    - (1b) Tarta and House salad, the salad credited first (the file's `creditLine`), then made a
      full invoice: Cancel files one R1 of −€18.00 on the full invoice. It fails only if the `:116`
      change is deleted (case H: `sale.correction_exceeds_total`). The `cancelPermission` change
      does not matter here: the earlier corrective already sends Cancel down the corrective path
      through the receipt's own "has a corrective" read (`cancel-credit.ts:67-72`); the fresh read
      put back only that change and this case still answered `corrective`.
    - (2) In "Reopen bill on a printed full invoice", a receipt made a full invoice and then
      reopened files an R4 on the full invoice and opens a bill set as a full invoice to the same
      customer (case C).
  - `apps/server/src/copied-bill-mark.refusals.test.ts`: a marked bill's receipt (the file's
    `mark`) is refused `copied_bill.unanswered` by Make it a full invoice, with nothing written.
  - `apps/server/src/find-bill-bills.test.ts`: a bill left unpaid, then made a full invoice, is found
    by the full invoice's number and by "Acme", and its row carries the receipt's sale id.
  - `apps/server/src/deferred-close.test.ts` (fresh read, 2026-12-02: moved and renamed; P9-5's
    lookup does not depend on the order): "still closes a bill whose receipt was made a full invoice
    as a pay-later bill". An issued Counter bill (`t.counterOrder("placed", true)`) made a full
    invoice, then closed: one `deferred_closures` row and one `deferred` tender on the receipt. It
    fails if deferred close's "already corrected" check (`deferred-close.ts:303-330`) comes to count
    the swap.
  - `apps/server/src/full-invoice-unpaid.test.ts` case (1) also reads `GET /api/sales/:billId` after
    the payment: it answers `reissuedAs` naming the full invoice (P9-14).
  - `apps/till/src/state/pay-invoice-choice.test.ts`: **Full invoice instead** is offered on a printed
    bill whose balance names its sale, on a table, on the Counter and on a part-paid bill whose
    guests left opened from Find a bill, and not on a printed bill whose balance names none.
  - Till, at the `till-app` level (fresh read, 2026-12-02: so deleting the wiring fails them):
    pressing **Full invoice instead** on Pay for a printed bill, and in the collection window,
    opens that bill's receipt (one test each); the Nothing was served dialog of a bill whose party
    read carries `reissuedTo` shows the full invoice's words naming Acme, which fails if the
    `?? bill.reissuedTo` at `till-app.ts:20143` is deleted; a pay-later close of a bill whose ticket
    carries `reissuedAs` opens the full invoice, not the receipt's documents window (P9-14).
- **Changed test checks** (named in the PR): the core case above; `full-invoice-reissue-api.test.ts:389`
  [`:379`] loses its `unpaid` row; `apps/till/src/i18n/codes.test.ts:1950-1954` [`:1945-1949`] and
  `:2002` [`:1996`] lose `unpaid`; `apps/till/src/full-invoice-reissue-flow.test.ts:258` and
  `apps/till/src/screens/till-ticket-view.test.ts:2730` fake `nothing_left` in place of `unpaid`
  (the same checks of a refusal's words and edges). **Name only:** `deferred-close-refusal.test.ts:346`
  becomes "a bill whose receipt was paid and then made a full invoice". Unchanged:
  `find-bill-transactions.test.ts:200-218` (unsettled receipts are still not transactions).
- Run those files, `cancel-unserved.test.ts`, `split-after-print.test.ts`,
  `split-after-print.money.test.ts`, `owed-receipts.test.ts`, `guide-content.test.ts`,
  `scripts/guide-links.test.ts`, `scripts/corrective-sums.test.ts` (root project), and, unedited,
  `packages/fiscal-verifactu/src/inmutabilidad.test.ts` and the golden huella files.

**Size of Task 9.2, re-estimated after the fresh read:** about +80 and −20 product lines (core −7;
server about +33 and −4: the swap's copied-bill check +1, `cancel-credit.ts` +1 −4, the owed
original's condition +7, Find a bill's sale id and full-invoice search join +8, the balance's sale
id +3, `reissuedTo` +8, `reissuedAs` +5; till about +45 and −8: types +4, Pay's branch +6, Pay's
wiring +6, the collection window +10, `till-app` handlers +12, P9-14 +6, the dialog +1, `codes.ts`
−8; guide +4), about +420 test lines (core ±10; server about +230; till about +190, four of them
`till-app` tests at about +40 each; `codes.test.ts` −10), about +20 doc lines. No schema change, no
migration, no new error code. That is well above the +45 product and +350 test lines aimed at
(fresh read, 2026-12-02: the first estimate, +55 and +250, was low). The causes: the till's two ways
in (about +40 product and +150 test lines), and the reads the till needs for them and for the
dialogs (`reissuedTo`, `reissuedAs`, the sale ids). With question 1's cheaper option, Task 9.2 would
be about +45 and −20 product lines and +290 test lines; without P9-14, 11 product and about 50 test
lines fewer.

**Questions** (my recommended default first):
1. **Where staff press it** (watcher, or the owner for the screens). Default: **Full invoice
   instead** on Pay for a printed bill and in Find a bill's collection window, as above. Cheaper:
   list unsettled receipts among Find a bill's transactions (one condition at
   `find-bill-transactions.ts:114-116`) and add no till code. That reverses the choice pinned at
   `find-bill-transactions.test.ts:200-218`. Every printed or left-unpaid bill would then also
   appear there as a transaction marked "Unpaid" (`find-bill-row.ts:60`), and staff at a table would
   have to go to Find a bill rather than Pay.
2. **A company paying by bank transfer for a bill its guests left unpaid** (watcher; fresh read,
   2026-12-02). Only the till's entry is missing. Run: in a throwaway worktree at `32501607fa`
   (since deleted), a €18.00 table bill recorded as left unpaid (`departed`) and then sent to
   `closeBillDeferredTx` (`deferredCloseKit`, with the bill's own edit state) was closed: answer
   `classification: "deferred_payment"`, the bill `settled`, one `deferred_closures` row, and the
   departure row kept. The route adds only sign-in and device-profile checks
   (`deferred-close-api.ts:140-215`; read). A bill whose guests left after a part payment stays
   refused, `prior_payment` (`deferred-close.ts:149-150`; read). Cost of the missing entry: a
   **Close as deferred payment** choice in the collection window, using the till's existing pay-later
   flow, about +30 till lines, +60 test lines and one guide sentence in each language. Default:
   outside PR 9, as its own small change, since it has nothing to do with the swap; the watcher
   decides whether to queue it. Backlog Q42 (`docs/backlog.md:1919`) covers only bills closed
   from Pay.
3. **P9-11** (watcher). Default: act on the full invoice, as above; the alternative is a refusal
   with one new code.

#### PR 9 as built (2026-12-03)

- **DEVIATION, size.** Product code +255/−70 against the accepted ~+105/−25 (counted with
  `git diff --numstat` against the base, `.test.` and `testing/` files as tests, Markdown apart).
  The extra is the till's two ways in to **Full invoice instead**, the return to where staff were
  after a pay-later close, the party's customer name, the receipt's link to its full invoice (naming
  the full invoice's replacement once it has one), searching Find a bill by the full invoice's
  number, its replacement's number and its customer, and opening no Give money back over the receipt
  or full invoice these open. Tests +691/−49 against the watcher's aim of about +400 (2026-12-02
  22:12); the finish-branch review's fixes added about +160 of them, including the fix for the flaky
  `till-app-deferred-close.test.ts`.
- **Tests dropped** in `0c3c5d4f84`: `deferred-close.test.ts` "still closes a bill whose receipt
  was made a full invoice as a pay-later bill"; `full-invoice-credit.test.ts` "on a receipt made a
  full invoice before payment, files the R4 on the full invoice and opens a bill for the same
  customer"; and the table and Counter rows of `pay-invoice-choice.test.ts`. Its reason: the two
  server cases "still passed in a throwaway checkout where every server change on this branch
  except the one that lets an unpaid receipt be made a full invoice was undone, while a control
  case failed there; so they test code the branch does not change", and without Pay's two rows
  "turning the offer off or dropping the receipt it names still fails a test (the till-level table
  case, and the found-bill row)".

#### PR 9b as built (2026-12-05)

Question 2's missing till entry, built as its own change.

- **What staff can do.** In **Find a bill**, the collection window of a bill whose guests left
  without paying offers **Close as deferred payment** beside **Full invoice instead**. It is offered
  on a device allowed to close bills that way, while money is still owed, while no whole payment on
  the bill is unanswered, and, for a table's bill, when the read carried its edit state. It opens
  the existing pay-later window; confirming closes the bill as a deferred payment and opens the
  documents window on it. Cancel goes back to the collection window; after a send with no answer it first reads
  whether that send closed the bill.
- **Server.** `readDeferredCloseFacts` (`apps/server/src/deferred-close.ts`) adds a `close` block to
  Find a bill's single bill read (`GET /api/bills/:workingOrderId`): the bill's revision, the issued
  sale's total, and the invoice type, recipient, receipt language and delivery in the form the close
  compares them; null for a bill with no sale, for a bill whose guests have not left without paying,
  and for a device whose profile may not close bills as deferred. The close's own comparison is unchanged.
  `find-bill-deferred-close.test.ts` closes a bill from exactly those values after the venue's
  receipt language changed.
- **Till.** `foundDeferredOffer` (`apps/till/src/state/deferred-close.ts`) builds the offer from the
  read. The controller `FoundDeferredClose` (`apps/till/src/state/found-deferred-close.ts`) opens the
  window, opens the documents window once the bill is closed, and handles Cancel. `till-app.ts`
  holds only the branch points.
- **DEVIATION, size.** Counted with `git diff --numstat $(git merge-base origin/main HEAD)..HEAD`, `.test.` and `testing/`
  files as tests, Markdown apart: product +342/−74 (server +32/−6, till +310/−68) against the
  cleared ~+100; tests +894/−2 against ~+150; Markdown +44/−8. The largest product parts are the
  collection window, `find-bill-dialog.ts` (+78/−18), the controller (+74), `till-app.ts` (+77/−44, 19,967 lines against its cap of 19,986) and the server
  read (+32/−6). The owner's 2026-12-05 choice to draw Find a bill's two actions as outlined rows
  like frame bf accounts for +62/−21 of product and +199/−3 of tests, counted from 4022eaf6db.

---

## Seams with plans 1 and 2

- **Plan 1** (`2026-11-28-substitution-1-correctives.md`, lane L): partial refunds become "S" and the
  filed record names the latest version, while a corrective's row keeps hanging from the original or
  its replacement (spec §3) — the rule `correctionTargetFor` keeps here, extended to receipt → full
  invoice → its replacement. Both plans touch `correction-target.ts` and its test (create or extend:
  whichever lands first creates `packages/core/src/correction-target.test.ts`, the second extends
  it), `correction-history.ts`, and the till's correction wordings; the second to land rebases. A
  refund after the swap needs nothing more from plan 1 than any R1 does.
- **Plan 2** (lane L, its PR 6b / P8): a different customer for a full invoice is an R4 "I" to zero
  naming the old customer, then a new F1 that takes its money from the old F1. **This plan widens the
  link to carry that:** `sale_reissues` names an `original_sale_id` (any credited document), a
  `credit_sale_id` and an `invoice_sale_id`, and every reader in §5 reads it as "the original keeps
  the money; the credit and the new full invoice moved none; the new full invoice's correctives
  count against the original". What plan 2 adds in its own PR: the trigger's admission of an R4 "I"
  as the credit (today it accepts only a negative F2 crediting a receipt, Task 2.1), and a fifth
  `correctivesOf` condition leaving an R4 that is a link's credit out of the original's sum (an R4
  sets `corrects_sale_id`, so the first branch would count it; this plan's credit does not, because
  it uses `credits_sale_id`). Plan 2 does not need a second link table.

## Order, and overlaps

D → PR 0 ∥ archive push + PR 1a → PR 1b → PR 2 → PR 3a → PR 3b → PR 4a ∥ (PR 4b → PR 4c) →
PR 5a ∥ PR 5b → (PR 0's answer) →
PR 6 → PRs 7 and 8 in any order → PR 9 (it changes the refusal list PR 8 changed). Only PR 2
rebuilds core's baseline.

- **Lane L, plans 1 and 2:** see the section above.
- **CORRECT-FULL-INVOICE** PR 2a (#4448) already files R1 on a full invoice, which Task 4.5 relies on.
- **Lane O:** R3 draws the button and opens PR 6's screen; O5's fields are reused without its save
  (`2026-11-28-o-o5-invoice-details.md:15-19`); PAY-2 and PAY-3 first wherever they are on `main`.
- **The watcher:** lane A's F3 plan file needs its own dated pointer to this plan
  (`~/waitron-campaign/`, not in the repository).
