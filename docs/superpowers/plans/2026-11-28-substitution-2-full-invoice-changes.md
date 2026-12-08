# Substitution 2: splitting, cancelling and changing the customer of a full invoice — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every implementer is dispatched as `subagent_type: "implementer"`.

**Goal:** Staff can reopen (split), pay part of, or cancel a printed full invoice (part A, D4), and
can change the customer on a past full invoice (part B, D5), with Waitron filing the corrective
invoices decided on 2026-11-28.

**Architecture:** Splitting and cancelling reuse today's whole-credit path (`creditWholeInvoice`),
which learns three things: to credit a full invoice by differences ("I") to zero, naming the same
customer, in the full correctives' series; to credit **any** invoice that already holds
corrections, receipt or full invoice, by minus what its latest version stands at; and to say whether
the credit is an **R4** (a split: the sale went ahead, only who gets the paper changes) or an **R1**
(a cancel: the sale is undone, VAT law art. 80.Dos). The bills after a split start as full invoices
for that customer. A customer change is a new action in Find a bill: the same tax number files an
**R4 by substitution** ("S") with the same amounts and the corrected customer; a different tax number
files an R4 "I" to zero and a new full invoice (F1) to the new customer. Whether a corrective is R1 or
R4 is stored on the sale, not guessed from its shape.

**Tech stack:** TypeScript, Hono server, Drizzle on `node:sqlite`, Lit till, Vitest (Node and
browser), the `@waitron/verifactu` library and its live AEAT test mode.

**Spec:** `docs/superpowers/specs/2026-11-28-corrections-by-substitution-design.md` (on `main` at
`dc97abe4b7`): D4 and D5, its section 2 rows "Split or cancel a printed full invoice" to "Invoice the meal to a
different customer", and section 5 points 2 and 3. Plan 1 (D1–D3) is
`docs/superpowers/plans/2026-11-28-substitution-1-correctives.md`; plan 3 (D6–D10) is
`docs/superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md`, both on `main` at `dc97abe4b7`
and read there.

Status: written 2026-11-28 for lane L; revised the same day after one fresh-context review and the watcher's read; awaiting the watcher's clearing. 2026-12-07: PR 8 expanded by lane L, read once in fresh context and cleared by the watcher (PR 8's status below). FISCAL: the owner lands every pull request. Lane L builds it. Line numbers are `main` at
`dc97abe4b7`, read, not run, unless a run is named (#4560 landed as `9eae032090` before it). Lines on
unlanded branches name the branch and its head.

**PR 0's answers, part A (AEAT's test service, 2026-11-28 23:23 UTC, run
[46201306917](https://github.com/waitron-io/verifactu/actions/runs/46201306917) on verifactu `main`
`457a965`, `cases=part-a`, exit 0).** A1 (an F1 credited to zero, R4 "I"), A2 (the same as an R1 "I"),
A3 (one dish credited, R1 "I", then the rest, R4 "I") and A4 (an R1 "S" one dish lower, then an R4 "I"
to zero naming that restatement): every record `Correcto`, and each found once, `Correcto`, on lookup.

**PR 0's answers, part B (AEAT's test service, 2026-11-29 20:10–20:32 UTC, run
[46304877213](https://github.com/waitron-io/verifactu/actions/runs/46304877213) on verifactu `main`
`81fa433`, all cases, exit 1).** Part A's cases ran again and were all `Correcto`. B2 (an R4 "S" with
`Destinatarios` identical to the F1's), B4's R1 "S", and B5 (A1's pair, then an F1 to customer B
with `FechaOperacion` the day before) were `Correcto`, each found once on lookup. **B1's R4 "S", B3's R1 "S" and
B4's R4 "S" were refused, `Incorrecto` with `CodigoErrorRegistro` 1239:** "Error en el bloque
Destinatario.. El NIF no está identificado en el censo de la AEAT.. NIF:[identity].
NOMBRE_RAZON:Renamed Customer SL." Lookup found none of the three. Those three are the records that sent customer A's tax number
under the made-up name "Renamed Customer SL"; the same tax number under its registered name was
`Correcto` in the same run (each case's F1, B2, B4's R1 "S"). So AEAT checks a recipient's name
against its tax number, and these cases do not show whether an R4 or R1 "S" that corrects a name
to the registered one is accepted. PR 4 and PR 7, which B1, B3 and B4 gate, wait for the watcher.

**Case B6 (AEAT's test service, 2026-12-07 11:26–11:28 UTC, run
[47809942256](https://github.com/waitron-io/verifactu/actions/runs/47809942256) on verifactu `main`
`11d552f1a1`, mode `full-invoice-changes`, `cases=b6`, exit 0; verifactu#171).** Its three records were
each `Correcto` and each lookup answered `ConDatos`: the F1 to customer A of €90.00 (€120.00 at 10 % and
an opposite-sign group of −€30.00 at 21 %), the R4 "I" to zero naming it (−€120.00 at 10 %, +€30.00
at 21 %), and the F1 to customer B repeating the original with the day before as `FechaOperacion`. So
P19 is admitted (Task 20a).

**Part B rerun with a misspelt name (AEAT's test service, 2026-11-30 08:07–08:28 UTC, run
[46378840924](https://github.com/waitron-io/verifactu/actions/runs/46378840924) on verifactu `main`
`58a5c9d`, mode `full-invoice-changes`, exit 0; the owner's choice (a) of 29 Nov 23:27, built as
verifactu#162).** B1, B3 and B4 now send their F1 to customer A's tax number under the registered name
with two neighbouring letters swapped, and the closing "S" under the registered name. All 22 records
were `Correcto` and each lookup answered `ConDatos`: the three misspelt F1s, B4's R1 "S" still under
the misspelt name, B1's R4 "S", B3's R1 "S" and B4's R4 "S" naming B4's restatement, each under the
registered name, and part A, B2 and B5 as before. So AEAT accepted a recipient name a typing slip
away from the registered one, where it refused the made-up "Renamed Customer SL" (1239, run
46304877213), and accepted an "S" that carries the registered name in place of the misspelt one. How
far a name may differ before AEAT refuses it is not shown. Log: lane L
`ci-logs/a1643-partb-2/live.log`.

**Words.** A *receipt* is a simplified invoice (AEAT's F2). A *full invoice* names the customer (F1).
A *corrective* is a new invoice correcting an earlier one: R1 for art. 80 causes (money back,
discounts, a sale undone), R4 for "the rest", R5 for any receipt's. *By differences* ("I") carries
only the change; *by substitution* ("S") carries the corrected figures and the figures it replaces.
The *latest version* is the original or its newest restatement (plan 1's `latestVersionOf`; its
column `restates_sale_id`). *What it stands at* is the latest version's figures. *To zero* means a
corrective by differences of minus what the invoice stands at. The *customer block* is what AEAT's
record carries about the customer (`Destinatarios`): name and tax number, never the address.

**Two parts.** Part A (PR 0's A cases, PRs 1a, 1b, 2, 3) delivers D4 and needs nothing from part B or from plans 1 and
3. Part B (PR 0's B cases, PRs 4 to 8) delivers D5, and needs plan 1's restatements and plan 3's link. The owner
can land part A and defer part B.

---

## Should this exist?

1. **The need**, in the owner's words (design §1): splitting or cancelling a printed full invoice,
   "yes" to including it, with option "b" for the new bills; changing a full invoice's customer was
   "proposed in the session and kept in scope by 'Please build the plans to get this all
   implemented'". Today all of it is refused or missing: Reopen bill, Pay for items on a printed bill
   and Nothing was served refuse a full invoice (`apps/server/src/bill-reopen-state.ts:26-35`,
   `sale.correction_unsupported`; the till hides both actions, `till-table-order-screen.ts:7114-7115`),
   any invoice already corrected cannot be credited in full (`sale.correction_not_whole`,
   `packages/core/src/record-correction.ts:494-500`), and nothing changes an issued invoice's customer
   (the record fix refuses it, `packages/fiscal-verifactu/src/record-remedy-http.ts:101-118`). Staff
   then leave a wrong or unsplittable invoice standing, or the accountant issues correctives by hand
   outside Waitron's numbering and its chain with AEAT. **Once it lands** staff can reopen, pay part
   of and cancel a printed full invoice, also one corrected before, and fix or change its customer
   from Find a bill or while giving money back. **Still unavailable:** a customer change on an
   invoice AEAT refused for its customer block (A1089's "no writer at all", `docs/backlog.md:215`),
   and Cancel or Reopen of a bill whose receipt plan 3 swapped for a full invoice (plan 3's N9).
   **Simplest alternative:** refuse as today. It does not meet the ask. A smaller build that does:
   every customer change as an R4 "I" to zero plus a new F1, never an R4 "S". It drops PRs 4 and 7
   and most of the dependency on plan 1, but issues two documents and cancels an invoice whose only
   fault is a misspelt name; the owner chose the R4 "S" for that (D5). **Extras beyond the ask:** one
   stored column saying R1 or R4 (Task 1); crediting a corrected receipt to zero comes with the
   corrected full invoice's, since the code is the same (P13).
2. **True size** (estimate; by file, then three times for production, as CORRECT-FULL-INVOICE's
   "True size"): about 3,100 production and 5,950 test lines over ten pull requests, plus the
   library PR. Generated: core's starting migration and its snapshot, once per part (PR 1a, PR 5b),
   about 20 and 40 lines. Table at the end.
3. **Who approved it.** D4 and D5 and their quotes are in the design's §1 table, status "approved by
   the owner in session waitron-84, 2026-11-28". R1 for a cancel and R4 for a split are the main
   session's change to this plan's brief (2026-11-28). Every default below is lane L's and UNVERIFIED
   until the watcher clears the plan. The types are best guesses the adviser confirms (section "For
   the adviser"); the build does not wait for the answer.

## Decisions, each with a default

The build goes ahead on each default.

| # | Decision | Default (lane L) | Who |
| --- | --- | --- | --- |
| P1 | The type for a **split** (Reopen bill, Pay for items on a printed bill) | R4 "I" to zero naming the customer as the latest version names it, `full_corrective` series: the sale went ahead and only who gets the paper changes, AEAT's «Resto» | adviser |
| P2 | **Nothing was served** on a full invoice | R1 "I" to zero, same customer and series: the sale is undone, art. 80.Dos, as the adviser sheet's question 6 reasons for a dish that never came. Not an annulment (*anulación*), as today's code already chooses for a customer-named invoice (`cancel-credit.ts:57`): the customer may hold the paper. | adviser |
| P3 | What bills made after **Reopen bill** start as | The reopened bill: a full invoice for the latest version's customer, with the printed bill's delivery. A new bill that Move dishes or Pay for items makes **from a reopened bill** set for a full invoice starts with that bill's choice. Staff may change the customer or switch any to a receipt (owner's option "b"), **except** the reopened bill while it holds payments carried from the printed bill: today's lock refuses F1 → F2 once a bill has a received payment (`working-order-invoice.ts:153-166`). Moves and Pay for items on any other bill are unchanged. | owner |
| P4 | Pay for items on a printed full invoice | It reopens the bill (P1), and the person paid out starts with the reopened bill's choice (P3), shown on Pay with Change and Receipt instead before paying (PR 3). On a bill not reopened from a printed one, nothing changes: today's new bill copies no invoice choice (`pay-for-items.ts:283-292`). | owner |
| P5 | Where the corrective to zero goes on Reopen bill and Nothing was served | The way the original went (CORRECT-FULL-INVOICE PR 4a's `sendFiledCorrective`), with no choice in those windows; Find a bill prints or emails it again (that item's PR 4b/5). | owner |
|    | _2026-11-29: since CORRECT-FULL-INVOICE PR 4b, `sendFiledCorrective` sends only the way it is given and, given none, sends nothing and tries to record a failed attempt. The calls and tests below that pass no way, or send the original's way, predate PR 4b: each must pass the way explicitly_ | |
| P6 | "Same customer with corrected details" or "a different customer" | The same tax number, identifier type and issuing country, after the country pack's normalising, is a details fix (R4 "S"); anything else is a different customer (R4 "I" + new F1). So a mistyped tax number is put right by cancelling and reissuing: heavier, and legal in our reading. | owner, adviser |
| P7 | An address-only change | Still an R4 "S": the paper changes, though the record's customer block equals the original's. | adviser |
| P8 | The new F1 to a different customer | Issued now in the full-invoice series, carrying the original's date of operation (`FechaOperacion`), as plan 3's D10 does, so the VAT stays in the original's quarter. Its money stays on the old F1, which keeps its payments, as plan 3's N2 does for a receipt; the R4 credit and the new F1 move none; the new F1's later correctives count against the old F1. One row of plan 3's `sale_reissues` links the three (PR 5b). | adviser |
| P9 | Where staff change the customer | **Change customer** on a past full invoice in Find a bill, a full screen on lane O's field block (O5a-0), beside Give money back; for details and amounts together, a **Customer** line in Give money back's corrective block (PR 7). | owner |
| P10 | Who may change the customer | Whoever holds `sale.rectify` ("Issue corrective receipts and invoices"), else a PIN from someone who does, after the zone and profile check Give money back runs (`checkAccess`, `tender-refund-authorization.ts:76`). | owner |
| P11 | Refused for now, each with a next step | A different customer on a printed bill not yet paid ("Reopen the bill and choose the customer there"); any customer change while a give-back is open ("Finish it in Money back under way first"); a different customer on an unpaid deferred invoice or one that took an advance off, until PR 8; a different customer on a full invoice that is itself a link's new invoice (moved once already, or plan 3's swap of a receipt), because its money sits two links back ("You can still correct this customer's details"). | owner |
| P12 | The tax-office list's R4 wording, now that R4 is not only a replacement | "Corrective invoice (other causes)" / «Factura rectificativa (resto)» for every R4, in place of CORRECT-FULL-INVOICE D11's "replacing another". | owner |
| P13 | Crediting an invoice that holds corrections | A whole credit of minus what it stands at, naming the latest version (plan 1's S3), for receipts and full invoices alike; today it refuses `sale.correction_not_whole`. Plan 1's S9 leaves this to plan 2. So Reopen bill and Nothing was served work after an earlier give-back on a receipt too. | owner |

_2026-12-05, beside P11: A1643 PR 5a's route refuses any change on a bill not paid yet with
`customer_change.reopen_first`, a fix of the same customer's details included, not only a different
customer (`isPaid`, `apps/server/src/customer-change.ts`)._

_2026-12-07, beside P11: PR 8's expansion (P14–P20) settles the third refusal. A pay-later invoice
and one that took off a payment on account made as a receipt are admitted; the rest stay refused,
with words that say only what failed. Those words supersede P11's next steps._

**The owner's 25 November answer** ("once we have issued a full invoice … keep with full invoices,
and not switch back to receipts", CORRECT-FULL-INVOICE design §6, answer 2) and **option "b"** of 28
November cover different things in this plan's reading: every document issued **against** a full
invoice stays a full invoice's corrective (R1 or R4, never an R5; core's guard,
`correction-eligibility.ts:7-21`, stays), while the bills after a split are **new sales**, and option
"b" lets staff make any of them a receipt. PR 2's description says so to the owner.

## For the adviser

The main session adds these to question 15 of `docs/compliance/2026-11-19-adviser-meeting.md`:

1. P1: R4 "I" to zero for splitting a printed full invoice; the new bills as full invoices or receipts.
2. P2: R1 "I" to zero for cancelling a full invoice where nothing was served, not an annulment.
3. P6: a mistyped tax number put right by an R4 "I" to zero and a new F1, not an R4 "S".
4. P7: an R4 "S" whose customer block is unchanged because only the address was wrong.
5. P8: the new F1 to a different customer dated today with the original's date of operation.
6. P14: a pay-later full invoice moved to another customer, whose new invoice asks for the transfer
   under its own number.
7. P16 and P17: the new invoice to customer B repeating the line that takes off a payment on account
   made as a receipt; and whether it may take off an advance invoiced to customer A.
8. P18: whether an advance's own full invoice may go to another customer, before or after the final
   invoice takes it off.

## Dependencies

| On | What this plan assumes, without designing it | Needed by |
| --- | --- | --- |
| **Plan 1** | PR 1: `restates_sale_id`, `restated_total`, `restated_vat_breakdown`, the trigger that refuses a restatement once the target holds a correction by differences (its S2), `latestVersionOf(tx, targetId)` and `figuresOfVersion(tx, saleId)` (its Task 2), `restatement-figures.ts` (its Task 2), `byRestatement` and the backend's `rectifiesSaleId` and `restatement: { replaced; restated }` (Tasks 3 and 5), `restatementFields` in `restatement-record.ts` (Task 6a), `correctionRecordType`'s `replacement` argument and admission's `not_simplified` for a restatement (Task 6b). PR 2: `apps/server/src/restated-invoice.ts` (Task 8a) and the tax-office list (Task 10). PR 4: the full invoice's A4 page for an "S" (Task 14). Its PR 0 may carry this plan's cases. | part B (PR 0's B cases, PR 4 onward). Part A uses none of it, except the check against `figuresOfVersion` (Task 4) and `correctionRecordType`'s merged signature (Task 2) when plan 1's PR 1 tasks land first. |
| **Plan 3** | PR 2: Task 2.1's `sale_reissues` (`original_sale_id`, `credit_sale_id`, `invoice_sale_id`, each with a unique index) and its trigger `sale_reissues_check_pair`; Task 2.2's `correctivesOf` branches and coverage trigger (a link's new invoice's correctives count against the original) and `correctionTargetFor` (a linked original answers its new invoice). PR 3: Task 3.3's internal `writeSale` in `record-sale.ts`. PRs 4a/4b: every reader of its §5 following `sale_reissues`. Its "Seams with plans 1 and 2" names what PR 5b adds. Its PRs 8 and 9 (a receipt that took an advance off, an unpaid one). | PR 5b; PR 8 |
| **CORRECT-FULL-INVOICE** (lane L) | PR 4a #4560 (landed, `9eae032090`): `sendFiledCorrective` in `apps/server/src/corrective-delivery.ts`; the choose-way branch (`feat/correct-full-invoice-choose-way`, head `8732f4f400`, not pushed): `readCorrectiveChoice`, `parseCorrectiveDelivery`, `checkCorrectiveDelivery`, `sendFiledCorrective`'s `chosen`, the till's `widgets/corrective-choice.ts`; PR 4b's `invoice_corrections.delivery` and its rebuild; PR 5's past R1 in Find a bill | PR 2 (4a); PRs 5a, 7 (choose-way, 4b, 5) |
| **Lane O** (`docs/superpowers/plans/2026-11-28-o-o5-invoice-details.md`, cleared by the watcher 2026-11-28 04:17) | O5a-0's `apps/till/src/widgets/invoice-details-fields.ts` (`till-invoice-details-fields`, `check()` → `{ recipient, send, typedAddress }`); O5a's full screen; O5b's `widgets/pay-invoice-line.ts` | PR 3 (O5a, O5b); PR 6 (O5a-0) |

Plan 1 and plan 3 may still rename things before they land. The first step of each PR that
consumes them reads their landed Interfaces and writes any rename into the PR description.

**Core's starting migration** is rebuilt by plan 1 PR 1, plan 3 PR 2, CORRECT-FULL-INVOICE PR 4b and
this plan's PRs 1a and 5b. Whichever lands second takes `main`'s copy of the migration during the
rebase (`git checkout --ours`) and reruns `pnpm --filter @waitron/server migration-baseline rebuild
--set core` (CLAUDE.md §3). One rebuild per part (PR 1a, PR 5b): PR 5b's also adds PR 7's column, so part B resets
venues once, and part A carries nothing of part B if the owner defers it.

## Global constraints

- Every corrective of a full invoice is filed in the `full_corrective` series and names a customer;
  none is ever an R5 (owner, 25 November, answer 2).
- No registered business address refuses `fiscal.taxpayer_domicile_missing` **before** any number is
  taken or any money moves (`requireTaxpayerDomicile`, `packages/core/src/correction-eligibility.ts:55-59`).
- A corrective that changes no customer copies the customer block **as filed** from the latest
  version's record; only a customer change builds a new one (`buildDestinatarios`,
  `packages/fiscal-verifactu/src/backend.ts:882`).
- A refusal says what happened and what each choice does, and never sends the person to somebody
  else (CLAUDE.md §3).
- Till words in English and Spanish; "corrective invoice" / «factura rectificativa» (owner, 25 November,
  answer 3); a screen change updates `guide/en` and `guide/es` with shared `{#id}` headings.
- At their caps (`scripts/product-file-size-limits.json:35-42`): `till-app.ts` 25,244 of 25,250,
  `screens/till-ticket-view.ts` 1,246 of 1,250, `screens/till-table-order-screen.ts` 7,479 of 7,500,
  `widgets/bill-pay-dialog.ts` 2,431 of 2,500. Move code out before adding. `packages/fiscal-verifactu/src/backend.ts`
  is 957 of the default 1,000.
- A schema change's PR opens with "Resets every venue: core's starting migration is rebuilt."
- A new till route adds refusing cases and inventory rows to `till-api.profile-actions.test.ts`, zone
  rows to `till-api.profile-zones.test.ts`, and its place in `till-api.session-person.test.ts`'s lists.
- A new `eq(sales.correctsSaleId, …)` or `corrects_sale_id =` line takes an entry in
  `scripts/corrective-sums.test.ts`'s `ALLOWED`; a new file that records incidents joins
  `scripts/alert-codes.test.ts`'s `INCIDENT_CODE_SOURCES`.

## Review focus

1. **An invoice already corrected**, then reopened, cancelled or moved to another customer: the credit
   takes off what it stands at, never the original's total, and its lines reverse what is left of each
   line, with a free item's share and a divided set menu (CLAUDE.md §3) adding up per rate. Task 4.
2. **An address-only change**: the R4 "S" record's customer block equals the original's; the paper
   shows the new address. Task 10.
3. **A different customer across a quarter's end**: the original's quarter keeps its VAT once; today's
   quarter nets to zero. Task 14.
4. **A press sent twice, or racing a give-back**: a resend answers as the first and files nothing more;
   a change while a give-back is open or a card refund pending is refused with nothing written. Tasks 13, 14.
5. **A foreign customer** (another identifier type or issuing country, AEAT's `IDOtro`) renamed: the
   same-customer rule compares identity after normalising, so it files an R4 "S" carrying `IDOtro`. Task 13.

---

# Part A — split and cancel a printed full invoice (D4)

## PR 0 — AEAT's test service accepts the new shapes (verifactu library)

In `~/workspace/repos/verifactu`, as plan 1's PR 0 and lane A's `canje` (verifactu #158) do it: one
mode in `scripts/live-aeat.mjs` (builder plus branch, through `submitChainedProbe`), its tests in
`scripts/live-aeat.test.mjs`, its name in `.github/workflows/live-aeat.yml`'s options. Each case is its
own chain, one record per request. Test service only. **If plan 1's PR 0 is not yet built, lane L
adds these cases to its `restatement-corrections` mode and this PR is dropped.**

### Task 0: the `full-invoice-changes` mode

| Case | Records | Gates |
| --- | --- | --- |
| A1 | F1 to customer A (NIF) at 10 % and 21 %; R4 "I" to zero: F1's `Desglose` negated, `Destinatarios` A as sent, no `ImporteRectificacion` | PR 2 |
| A2 | the same with R1 "I" to zero (run 37286368370's R1 "I" took off part of an F1, not all) | PR 2 |
| A3 | F1 to A; R1 "I" of one dish; R4 "I" of the rest, naming the F1 | PR 2 |
| A4 | F1 to A; R1 "S" (the shape of plan 1's PR 0 case C); R4 "I" of minus its restated figures, naming the R1 "S" | PR 2 once plan 1 PR 4 is on `main` |
| B1 | F1 to A; R4 "S": same `Desglose` and `ImporteTotal`, `ImporteRectificacion` the F1's base and tax, A's NIF with another name | PR 4 |
| B2 | the same with `Destinatarios` identical to the F1's (P7, address-only) | PR 4 |
| B3 | F1 to A; R1 "S" one dish lower, A's NIF with another name | PR 7 |
| B4 | F1 to A; R1 "S"; R4 "S" naming that R1 "S", its restated figures rectified, another name | PR 4 |
| B5 | A1's pair, then an F1 to customer B (another NIF) with `FechaOperacion` yesterday | PR 5b |

- [ ] **Step 1: failing tests**: the builder's records for each case as values (`TipoFactura`,
  `TipoRectificativa`, `ImporteTotal`, `Desglose`, `ImporteRectificacion`, `Destinatarios`,
  `FacturasRectificadas`), the library's `validate` empty for every record, and the exit decision (0
  only when every case runs and is `Correcto`).
- [ ] **Step 2:** `node --test scripts/live-aeat.test.mjs`; FAIL on the missing builder.
- [ ] **Step 3:** implement; stop and send nothing more if the Madrid day changes mid-case.
- [ ] **Step 4:** `node --test scripts/live-aeat.test.mjs`, `npm run lint`, `npm run format:check`; exit 0.
- [ ] **Step 5:** commit `-s`, PR. After the owner lands it, `gh workflow run live-aeat.yml --repo
  waitron-io/verifactu --ref main -f mode=full-invoice-changes`; the run id and each answer go in this
  plan's header. A refusal stops the PR it gates; the lane writes to the watcher with the
  `CodigoErrorRegistro`.

Part A's cases can run alone (mode argument `part-a`) if part B is deferred.

---

## PR 1 — the packages credit a full invoice, or a corrected invoice, to zero (nothing calls it)

Two pull requests. **PR 1a** (Tasks 1–3) holds the rebuild; its first line: "Resets every venue:
core's starting migration is rebuilt." **PR 1b** (Tasks 4–5) follows it. Risk triggers: fiscal,
migration (1a). Full path, two Codex reviews, each.

Today a corrective's type is guessed: R4 when it is a replacement, else R1
(`packages/orders-sales/src/invoice-typing.ts:96`; the tax-office list in SQL,
`apps/server/src/tax-office-list.ts:63-73`). Plan 1 stores no R1/R4 type, so Task 1 adds it.

### Task 1: store why a corrective was issued

**Files:**

- Modify: `packages/db/src/schema/sales.ts` (column and check beside `sales_replaces_original_ck`, `:148-151`)
- Generated: core's starting migration and snapshot
- Test: `packages/db/src/schema/sales.test.ts`

**Interfaces:** Produces `sales.correction_reason`, `correctionReason("correction_reason")` (an `enumType`, checked by `sales_correction_reason_value_ck`),
null exactly when `corrects_sale_id` is null (`sales_correction_reason_ck`). "article_80" is R1 (or R5);
"other" is R4 (or R5).

- [ ] **Step 1: failing tests**: a corrective with no reason is refused; an ordinary sale with one is
  refused; each value is stored; any other value is refused.
- [ ] **Step 2:** `pnpm --filter @waitron/db exec vitest run src/schema/sales.test.ts`; FAIL.
- [ ] **Step 3:** add them; `pnpm --filter @waitron/server migration-baseline rebuild --set core`;
  fixtures that insert correctives directly gain the field (grep `correctsSaleId:` in `src/testing/`
  and tests).
- [ ] **Step 4:** run it, then `scripts/schema-constraints.test.ts`, `scripts/append-only-triggers.test.ts`,
  `scripts/behavioural-triggers.test.ts`, `scripts/starting-migrations.test.ts` and
  `packages/fiscal-verifactu/src/inmutabilidad.test.ts`; PASS.
- [ ] **Step 5:** commit.

### Task 2: the record builder files an R4 "I", or an R1 "I", to zero

**Files:**

- Modify: `packages/fiscal-verifactu/src/correction-record-type.ts:8-26` (plan 1's Task 6b changes the same signature; whichever lands second merges both arguments, below)
- Modify: `packages/fiscal-verifactu/src/backend.ts:567-700` (type `:635`, customer block `:655-656`)
- Modify: `packages/fiscal/src/backend.ts:503-507`, its fake, `packages/fiscal-none/src/backend.ts`
- Test: `correction-record-type.test.ts`, `backend.test.ts`

**Interfaces:** Produces `correction: { …; reason: "article_80" | "other" }` and, merged with plan 1's
Task 6b:

```ts
correctionRecordType(
  original: { tipo_factura: unknown; tipo_rectificativa: unknown },
  namesCustomer: boolean,
  replacement: boolean, // plan 1: an "S" original counts as a replacement only when its sale's replaces_original is set
  reason: "article_80" | "other", // this plan
): "R1" | "R4" | "R5" | undefined
```

R4 for an F1, or an R4 "S" with `replacement`, naming a customer, with "other"; R1 for the same with
"article_80", as today; R5 for an F2, or an R5 "S" with `replacement`, naming nobody, whatever the
reason; `undefined` otherwise. If this plan lands first, `replacement` is passed as `tipo_rectificativa
=== "S"` (today's reading, `:12`), and plan 1's Task 6b replaces it with the sale's `replaces_original`.

- [ ] **Step 1: failing tests**: the grid gains the reason (F1 + customer + "other" → R4; + "article_80"
  → R1; R4 "S" with `replacement` + "other" → R4; F2 + "other" → R5; F3 and an earlier "I" stay
  `undefined`). An R4 "I"
  against an F1 carries `TipoFactura` R4, `TipoRectificativa` I, the **stored** `Destinatarios` even
  when the sale names another customer, no `ImporteRectificacion`, and `validate` returns nothing.
- [ ] **Step 2:** `pnpm --filter @waitron/fiscal-verifactu exec vitest run src/correction-record-type.test.ts src/backend.test.ts`; FAIL.
- [ ] **Step 3:** implement; the copy condition at `:655` becomes "R1 or R4". If `backend.ts` would pass
  1,000 lines, move `recordCorrection`'s input building into a new `correction-record-input.ts`.
- [ ] **Step 4:** those, plus `src/write-path.e2e.test.ts src/inmutabilidad.test.ts src/correction-amount.huella.test.ts`; PASS.
- [ ] **Step 5:** commit.

### Task 3: core takes the reason and credits a full invoice in full

**Files:** `packages/core/src/record-correction.ts` (input `:39-117`, call `:150-154`, row
`:360-385`, backend call `:405-421`), `packages/core/src/correction-eligibility.ts:24-32`,
`packages/core/src/record-replacement.ts`; test `record-correction.test.ts`, `record-replacement.test.ts`.

**Interfaces:** `RecordCorrectionInput.reason?: "article_80" | "other"`, stored and passed on. A whole
credit of a full invoice must state it; "other" is refused on a partial credit and without
`fullInvoice`. Absent elsewhere: "article_80"; a replacement stores "other".
`requireWholeCreditReason(fullInvoice, wholeInvoice, reason, saleId)` (named `requireFullInvoiceNotWholeCredit` before PR 1a) refuses
`fullInvoice && wholeInvoice` with no reason, and "other" without both.

- [ ] **Step 1: failing tests**: a whole credit of an F1 with "other" writes a `full_corrective` sale,
  total minus the F1's, the reason, the stored customer and the current registered address, and an R4
  "I"; with "article_80" an R1 "I"; either with no registered address refuses
  `fiscal.taxpayer_domicile_missing`, no number taken; "other" on a partial or without `fullInvoice`
  refuses `sale.correction_unsupported`; `:689`'s case passes with a reason and refuses without one; a
  receipt's corrective stores "article_80".
- [ ] **Step 2–5:** `pnpm --filter @waitron/core exec vitest run src/record-correction.test.ts src/record-replacement.test.ts` FAIL; implement; PASS with `pnpm --filter @waitron/core test:coverage` at 98/98/98/95; commit.

**PR 1a leaves:** nothing changes for anyone; the packages can file a full invoice's credit to zero as
R1 or R4.

### Task 4: crediting an invoice that holds corrections (P13), PR 1b

**Files:**

- Create: `packages/core/src/standing-credit.ts`
- Modify: `packages/core/src/record-correction.ts` (`wholeInvoiceBreakdown`, `:483-536`)
- Modify: `apps/till/src/i18n/codes.ts:548-551` (`sale.correction_not_whole`)
- Modify: `scripts/corrective-sums.test.ts` (an entry for `standing-credit.ts`'s read)
- Test: new `packages/core/src/standing-credit.test.ts`; `record-correction.test.ts`

**Interfaces:**

- Produces `standingCredit(tx, targetId: SaleId): Promise<{ total: string; vatBreakdown: VatBreakdownLine[]; lines: RecordSaleLine[] }>`:
  minus the target's stored figures plus every corrective's change (`correctivesOf`), per rate in
  whole cents; its lines reverse what is left of each invoice line (`readCorrectionAmountHistory`,
  `correction-history.ts:221`, then `remainingLines`, `correction-allocation.ts:189`), each naming the
  line in `correctsLineId`; lines with nothing left are left out. The figures must also equal minus
  `figuresOfVersion(latestVersionOf(target))`, else `sale.correction_history_unusable`. **Who adds
  that check:** if plan 1's pull request holding its Task 2 (`figuresOfVersion`) is on `main` when
  PR 1b is built, PR 1b adds it, with a test of a restated target; if PR 1b lands first, plan 1's pull
  request holding its Task 3 adds it there, beside its own check of the same sum, with the same test,
  and its description says so. Lane L builds both.
- `wholeInvoice` admits a target holding corrections when `total`, the breakdown and the lines equal
  `standingCredit`'s; otherwise `sale.correction_not_whole`. A target at zero refuses it too. Which
  version the record names is plan 1's (its S3: the latest).

- [ ] **Step 1: failing tests**: a 9.00 receipt with −3.00 given back is credited −6.00 at 5.45/0.55,
  its lines minus what is left; an F1 with an R1 "I" of one dish gives an R4 "I" of the rest; a free
  item's share and a divided set menu (CLAUDE.md §3) add up per rate; two rates where one is all given
  back leaves that rate out; a target at zero refuses; an uncorrected invoice gives exactly today's
  credit (the existing whole-credit cases pass unedited).
- [ ] **Step 2:** `pnpm --filter @waitron/core exec vitest run src/standing-credit.test.ts src/record-correction.test.ts`; FAIL.
- [ ] **Step 3: implement.** (Moved to Task 8 by PR 1b.) The till's words for `sale.correction_not_whole`, now reached only when
  the invoice changed between reading and pressing: "This invoice was corrected while you were working.
  Open the bill again to see what is left, then try again." / «Esta factura se ha rectificado mientras
  trabajabas. Vuelve a abrir la cuenta para ver lo que queda e inténtalo de nuevo.»
- [ ] **Step 4:** those, `pnpm --filter @waitron/core test:coverage`, `pnpm exec vitest run scripts/corrective-sums.test.ts`,
  the till's `codes.test.ts`; PASS.
- [ ] **Step 5:** commit.

### Task 5: readers say R4 or R1

**Files:** `packages/orders-sales/src/invoice-typing.ts:77-101` (R4 when the reason is "other"; `inFull`
stays on `replacesOriginal`); `apps/server/src/tax-office-list.ts:63-73` and the `tax_office.kind.*`
words (P12); the accountant export's labels only where one says "replacement" for an R4 "I". Tests:
`packages/orders-sales/src/receipt-issuer.test.ts`, `apps/server/src/tax-office-list.kinds.e2e.test.ts`,
`apps/server/src/receipt-issuer.test.ts`.

- [ ] **Step 1: failing tests**: an R4 "I" types R4 and prints the full-invoice corrective layout with
  negative lines and the customer (not "replaces in full", not 0,00 €); an R1 "I" to zero types R1 and
  prints the same way; a partial R1 is unchanged; the tax-office list shows P12's words; A1407's R4
  replacement still types R4 with `inFull`.
- [ ] **Step 2–5:** FAIL, implement, PASS; look at both from `receipt-look.ts` (80 mm and A4, Spanish
  and English; pictures stay in the working folder); commit.

**PR 1b leaves:** nothing changes for anyone. Sale-path read changed: no.

---

## PR 2 — Reopen bill and Nothing was served on a printed full invoice (server and till, one PR)

One PR, so that no `main` answers "reopen the bill first" (`advance-taken-off.ts:145-151`) while the
till still hides Reopen bill (`till-table-order-screen.ts:7114`). #4560 is on `main` (`9eae032090`); waits for
PR 0's cases A1 to A3. Risk triggers: fiscal, money. Full path, two Codex reviews.

Today: Reopen bill and Pay for items on a printed bill reach `refuseSplitBill`
(`split-after-print.ts:145-154`), which refuses a customer-named invoice (`bill-reopen-state.ts:26-35`);
Nothing was served sends one to the corrective path (`cancel-credit.ts:57`), which core refuses
(`creditWholeInvoice`, `cancel-credit.ts:91-129`, files with no `fullInvoice`). Cancel already refuses
a bill holding money or served dishes (`working-order-counter.ts:199-200`), so a cancelled full invoice
always had nothing served (P2).

### Task 6: `creditWholeInvoice` credits a full invoice, or a corrected one

**Files:**

- Modify: `apps/server/src/cancel-credit.ts:91-129` (total, breakdown and lines from `standingCredit` in place of `-invoice.total` and `reversedLines`, `:107-110`)
- Modify: `apps/server/src/working-order-counter.ts:207` (passes "article_80" and the person), `apps/server/src/split-after-print.ts:120` (passes "other" and the person)
- Modify: `apps/server/src/working-order-context.ts:64-72` (`TillSaleDeps.invoiceEmailAvailable?`, passed at boot as Give money back's deps are)
- Test: new `apps/server/src/full-invoice-credit.test.ts`

**Interfaces:** `creditWholeInvoice(tx, deps, cfg, invoice, authz, credit: { reason: "article_80" | "other"; personId: string })`.
The reason is read only when the target names a customer. For such a target it asks the regime first
(`backend.correctionAdmissionFor`, as `correction-history.ts:190` does), files with `fullInvoice`, the
reason and the `full_corrective` series, then `sendFiledCorrective(tx, deps, cfg, { id: correctiveSaleId,
requestedBy: credit.personId }, correctiveSaleId)` (P5). The F3 check at `:103` stays until plan 3
removes F3.

- [ ] **Step 1: failing tests**: Nothing was served on a printed F1 files one R1 "I" to zero naming the
  customer, settles the F1 owing nothing, abandons the bill, and sends the corrective the way the F1
  went (A4, email, receipt printer); no registered address writes nothing; a receipt with an earlier
  give-back is now cancelled for what is left (P13); a receipt with none is unchanged.
- [ ] **Step 2:** `pnpm --filter @waitron/server exec vitest run src/full-invoice-credit.test.ts`; FAIL.
- [ ] **Step 3:** implement. **Step 4:** it, plus `src/cancel-credit*.test.ts src/working-order-counter*.test.ts`; PASS. **Step 5:** commit.

### Task 7: Reopen bill lets a full invoice through, and the bills after it start as one

**Files:**

- Modify: `apps/server/src/bill-reopen-state.ts:26-35` (the customer refusal and its comment go)
- Modify: `apps/server/src/split-after-print.ts:326-356` (`openSplitBill` sets the choice)
- Modify: `apps/server/src/bill-actions.ts:341-411` (`moveDishes`: a new bill made from a reopened bill set for a full invoice takes its choice)
- Create: `copyInvoiceChoice(tx, fromBillId, toBillId)` in `apps/server/src/merge-invoice.ts` (the fields `carryMergeInvoice` keeps, `:158-166`)
- Modify: `apps/server/src/pay-for-items.ts:395-430` (`reopenIfPrinted` keeps refusing a printed full invoice with `sale.correction_unsupported` until PR 3: three lines, removed there)
- Modify: `apps/server/src/reopen-with-advance.test.ts:997-1034`
- Test: `apps/server/src/full-invoice-credit.test.ts`, `apps/server/src/bill-actions*.test.ts`

**Interfaces:**

- The reopened bill: `invoiceType` "F1", the `recipient*` columns from the target's sale row
  (`counterparty*`; the target is `correctionTargetFor`, `packages/core/src/correction-target.ts:12-18`,
  until PR 4 reads the latest version), and the printed bill's `invoiceDelivery`.
- `moveDishes` with `toBillId === null`: when the source's `reopenedFrom` is set and its `invoiceType`
  is "F1", `copyInvoiceChoice(source, new bill)` before the dishes move (the limit check reads the
  type, `:404`). A move to an existing bill, and every move from a bill not reopened, are unchanged
  (`checkMoveInvoice`, `:315-330`, still returns null unless every dish moves).

- [ ] **Step 1: failing tests**: Reopen bill on a printed F1 files an R4 "I" to zero and opens a bill
  for the same customer and delivery; Move dishes of some dishes from it to a new bill gives that bill
  the same choice; Pay for items from it gives the person paid out an F1 for that customer; a move from
  an ordinary open F1 bill to a new bill still carries nothing; the reopened bill holding a carried
  payment refuses F2 with `invoice.choice_locked`, a moved-to bill switches to F2; Pay for items on a
  printed F1 still refuses; `:997` takes `:864`'s RA-D4 shape for a full invoice (Refund a payment on
  the advance says reopen first; the reopen files an R4 naming Harbour Foods; the advance is given back
  on the reopened bill).
- [ ] **Step 2:** `pnpm --filter @waitron/server exec vitest run src/full-invoice-credit.test.ts src/reopen-with-advance.test.ts`; FAIL.
- [ ] **Step 3:** implement; `advance-taken-off.ts:145` needs no edit.
- [ ] **Step 4:** them, plus `src/split-after-print*.test.ts src/pay-for-items*.test.ts src/advance-taken-off*.test.ts src/bill-actions*.test.ts`; PASS.
- [ ] **Step 5:** commit.

### Task 8: the till offers them; words and guides

**Files:**

- Modify: `apps/till/src/screens/till-table-order-screen.ts:7110-7148` (drop `!namesCustomer(bill)` from `reopens`) and `:514-515` (cut the comment saying the server refuses it; `namesCustomer` stays for `:5472`)
- Modify: `apps/till/src/widgets/cancel-credit-dialog.ts`, the Reopen bill window, `apps/till/src/i18n/strings.ts` (`:2244-2271` and the Spanish from `:4724`)
- Modify: `apps/server/src/guide/en/table-service.md:132-148`, `:779-792`, and `guide/es/table-service.md`'s twins (`:833-838` and the full-invoice section)
- Test: `apps/till/src/till-app-parties-closing.test.ts` (it pins the cancel's refusals; the menu cases go beside them), `apps/till/src/widgets/cancel-credit-dialog.test.ts`, `apps/server/src/guide-content.test.ts`

If `till-app.ts` needs a line, move one block out first.

Also here, moved from Task 4 by PR 1b (it would have been untrue before this PR sends the credit):
`apps/till/src/i18n/codes.ts`'s `sale.correction_not_whole` takes Task 4 Step 3's words, and
`sale.correction_history_unusable`, which today talks only of refunds, gets words that also fit a
whole credit.

| Key | English | Spanish |
| --- | --- | --- |
| `cancel_credit.scope_full` | Only when nothing was served. {customer} gets a corrective invoice that cancels this invoice. | Solo si no se sirvió nada. {customer} recibe una factura rectificativa que anula esta factura. |
| `cancel_credit.approval_full` | If you cannot issue corrective invoices yourself, someone who can approves it with their PIN next. | Si no puedes emitir facturas rectificativas, alguien que pueda lo aprueba después con su PIN. |
| `cancel_credit.done_full` | Corrective invoice {number} for {customer} issued. The bill is cancelled. | Factura rectificativa {number} para {customer} emitida. La cuenta está anulada. |
| `split.scope_full` | This cancels the invoice to {customer} with a corrective invoice and reopens the bill. Each new bill starts as a full invoice to {customer}; you can change that. | Esto anula la factura a {customer} con una factura rectificativa y reabre la cuenta. Cada cuenta nueva empieza como factura completa a {customer}; puedes cambiarlo. |
| `split.done_full` | Corrective invoice {number} for {customer} issued. The bill is reopened. | Factura rectificativa {number} para {customer} emitida. La cuenta está reabierta. |

Guides: "Nothing was served" (`en :787-791`, `es :833-838`) loses "names no customer" and gains, for a
full invoice, that the paper stays with the customer, that a corrective invoice cancels it, and that
it needs **Issue corrective receipts and invoices**, not **Void sales**. "Once the bill is printed or
has taken a payment, it stays a full invoice" (`en :147-148`) becomes: printed and not reopened, or
holding a payment (P3). Reopen bill's paragraph says the new bills start as full invoices for the same
customer.

- [ ] **Step 1: failing tests**: on a printed F1 with no payment the menu shows Nothing was served and
  Reopen bill; with a payment only Reopen bill; the windows show the `_full` lines with the customer
  and number; a receipt's are unchanged; the guides keep their ids.
- [ ] **Step 2:** `pnpm --filter @waitron/till exec vitest run <those files>`; FAIL.
- [ ] **Step 3:** implement. **Step 4:** PASS with the till's `codes.test.ts`. Pictures at 390 × 844 light
  and dark, English and Spanish: the menu, both windows, both end lines; in the PR, never committed.
- [ ] **Step 5:** commit.

**Leaves:** D4 for Reopen bill, Move dishes after it, and Nothing was served. Sale-path read changed:
yes (Reopen reads the target's customer). The description quotes the owner's two answers and P1–P3, P5, P13,
and names for the owner one assertion rewritten on purpose because D4 requires it:
`apps/server/src/reopen-with-advance.test.ts:997-1034`, which today expects Reopen bill on a printed
full invoice to answer 409 `sale.correction_unsupported` and now expects the reopen.

---

## PR 3 — Pay for items on a printed full invoice (server and till)

Waits for PR 2, O5a and O5b. Risk triggers: fiscal, money. Full path.

### Task 9: the server reopens it and takes a choice with the payment

**Files:** `apps/server/src/pay-for-items.ts` (`PayForItemsRequest`, `:304-324`, gains `invoice`;
`retryPrintOf`, `:326`, fingerprints it; PR 2's guard goes), `apps/server/src/bill-payments-api.ts`
(parse it); test new `apps/server/src/pay-for-items-full-invoice.test.ts`.

**Interfaces:** `PayForItemsRequest.invoice?: { invoiceType: "F2" } | { invoiceType: "F1"; recipient; delivery? }`,
accepted only when the source is a printed full invoice or a bill reopened from one, checked with
`checkedInvoiceRecipient` and `checkedInvoiceChoiceDelivery` (as `setOrderInvoiceChoice`,
`working-order-invoice.ts:129-175`) before anything moves, and applied to the new bill after the move.
Absent: the reopened bill's choice (Task 7).

- [ ] **Step 1: failing tests**: Pay for items with cash on a printed F1 reopens it with an R4 and
  issues an F1 to the same customer; with `{ invoiceType: "F2" }` a receipt; with another customer an
  F1 to them; `invoice` on an ordinary open bill refuses `management.request_invalid`; an invalid
  recipient moves nothing and collects no card; a resend with a different `invoice` answers
  `submission.id_reused`; F2 over the €3,000 receipt limit is refused as a receipt payment is today.
- [ ] **Step 2–5:** FAIL, implement, PASS with `src/pay-for-items*.test.ts`, commit.

### Task 10a: Pay for items shows the choice

**Files:** `apps/till/src/widgets/bill-pay-dialog.ts` (O5b's `pay-invoice-line` in the items kind,
properties only), `apps/till/src/state/pay-for-items.ts` (sends `invoice` when changed), the opener of
O5a's screen in "this payment only" mode in a new file beside O5a's, both guides' Pay for items
paragraph; tests `state/pay-for-items.test.ts` and the Pay dialog's items suite.

- [ ] **Step 1: failing tests**: on a printed full invoice or a bill reopened from one, Pay for items
  shows "Full invoice · {customer}" with Change and Receipt instead; Change → save sends nothing to the
  bill and the payment carries `invoice`; Receipt instead sends `{ invoiceType: "F2" }`; any other bill
  shows no line.
- [ ] **Step 2–5:** FAIL, implement, PASS, pictures at 390 × 844 light and dark, commit.

**Leaves:** D4 whole (P4).

---

# Part B — change a full invoice's customer (D5)

Each PR here waits for plan 1's PRs 1, 2 and 4 on `main`, and its PR 0 B case. The owner may defer
part B; part A does not depend on it.

## PR 4 — the packages can restate a full invoice for its customer (nothing calls it)

Risk triggers: fiscal. Full path, two Codex reviews.

### Task 11: `sameCustomer` and core's customer restatement

**Files:** Create `packages/core/src/same-customer.ts`, `packages/core/src/record-customer-correction.ts`;
modify `packages/core/src/errors.ts`, `scripts/alert-codes.test.ts` (only if the new file records an
incident); tests `same-customer.test.ts`, `record-customer-correction.test.ts`.

**Interfaces:**

- `sameCustomer(a: Counterparty, b: Counterparty): boolean`: equal after `recipientIdentifierResult`
  (`@waitron/country-packs`) normalises both: identifier type, issuing country and tax number (P6).
- `recordCustomerCorrection(tx, backend, { origin, nodeId, seriesId, correctsSaleId, counterparty, authz, clock, operationDescription }): Promise<{ saleId; fiscal }>`.
  Refuses, each before a number: an invoice naming nobody, a corrective, an F3, a voided one, one at
  zero; a counterparty not `sameCustomer` with the latest version's (`sale.customer_different`,
  `{ saleId }`); a target holding a correction by differences (`sale.customer_fix_after_difference`,
  `{ saleId }`, worded before plan 1's S2 trigger would refuse the insert). Then `checkedCounterparty`
  and `requireRecipientAddress` (`packages/core/src/counterparty.ts:7-33`), `requireTaxpayerDomicile`,
  `recordCorrection`'s authorization. Writes a `full_corrective` sale: total 0, no lines, an empty VAT
  breakdown, reason "other", the new customer and the registered address, `corrects_sale_id` the
  target, `restates_sale_id` = `latestVersionOf(target)`, `restated_total` and
  `restated_vat_breakdown` = `figuresOfVersion(latest)`. Calls the backend with `rectifiesSaleId` the
  latest version, `restatement: { replaced: figures, restated: figures }` and `customerChange: true`.

  _2026-12-02, as built in PR 4 after its review: the series and the `sale.rectify` authorization
  come before the checks that read the invoice's customer or figures, as in `recordCorrection`; it
  also refuses a credit (`sale.correction_not_admitted`, `credit`), a history that does not add up
  (`sale.correction_history_unusable`, through `latestVersionFigures`) and details that change
  nothing (`sale.customer_unchanged`), which PR 5a words for the till. The order as built is the doc
  comment on `recordCustomerCorrection`._
  _2026-12-05: PR 5a changes nothing in the till; the till's words for `sale.customer_unchanged` move
  to Task 17 (PR 6)._

- [ ] **Step 1: failing tests**: the same NIF with spaces or lower case is the same; another NIF, a
  passport of the same number, another issuing country are not. An F1 of 36.30 € (two rates) gives one
  row as above, the fake backend seeing replaced = restated = 36.30; after plan 1's R1 "S" it names
  that "S" and carries its restated figures; each refusal takes no number.
- [ ] **Step 2–5:** `pnpm --filter @waitron/core exec vitest run src/same-customer.test.ts src/record-customer-correction.test.ts` FAIL; implement; PASS with core's coverage; commit.

### Task 12: the record, and every later corrective names the corrected customer

**Files:** `packages/fiscal/src/backend.ts:503-507` (`customerChange?: true`), its fake;
`packages/fiscal-verifactu/src/backend.ts` (with `customerChange`, `Destinatarios` from
`buildDestinatarios(sale.counterparty)`; otherwise copied from the **latest version's** stored record,
as plan 1's `rectifiesSaleId` names it, not the original's); `packages/core/src/record-correction.ts:239-246`
(the customer copied onto a full invoice's corrective is the latest version's row's);
`apps/server/src/split-after-print.ts` (`openSplitBill` reads `latestVersionOf`'s customer); tests
`backend.test.ts`, `record-correction.test.ts`, `full-invoice-credit.test.ts`.

- [ ] **Step 1: failing tests**: the R4 "S" record has `Desglose` and `ImporteTotal` the F1's,
  `ImporteRectificacion` its base and tax, `Destinatarios` the new name, `FacturasRectificadas` the
  latest version, and `validate` is empty; an address-only change files the original's customer block
  (Review focus 2); a later give-back's R1 "S" names the corrected customer; Reopen bill after a
  customer fix starts the bill with the corrected customer and files its R4 "I" naming the R4 "S".
- [ ] **Step 2–5:** FAIL, implement, PASS (plus the fiscal-verifactu trio of Task 2 Step 4), commit.

### Task 10b: the paper

**Files:** plan 1's `apps/server/src/restated-invoice.ts` and its A4 page (`invoice-layout.ts`, plan 1
Task 14) print the corrective's own row's customer; test `apps/server/src/receipt-issuer.test.ts`.

- [ ] **Step 1: failing test**: the R4 "S" prints «Factura rectificativa», the new customer and
  address, the F1's lines and total, the amount of the change 0,00 €, naming the version it replaces;
  80 mm and A4. **Step 2–5:** FAIL, implement, PASS, look (`receipt-look.ts`), commit.

**Leaves:** nothing changes for anyone.

---

## PR 5 — Change customer on the server (5a details, 5b another customer)

Waits for PR 4 and the choose-way branch on `main`; 5b also for plan 3's PRs 2, 3, 4a and 4b. Risk triggers:
fiscal, money (5b), permissions. Full path, two Codex reviews each.

### Task 13: the read and the details fix (5a)

**Files:** Create `apps/server/src/customer-change.ts`, `apps/server/src/customer-change-api.ts`
(registered where `give-back-api.ts` is); modify `apps/server/src/till-api-errors.ts`,
`apps/server/src/errors.ts`, `scripts/corrective-sums.test.ts` as needed; tests new
`apps/server/src/customer-change.test.ts` and the three inventory suites.

**Interfaces:**

- `GET /api/transactions/:saleId/customer-change` (passive) → `{ customer; latestNumber; offered: boolean; refusal?: { code }; delivery: CorrectiveChoice }`
  (`CorrectiveChoice` from `readCorrectiveChoice`).
- `POST /api/transactions/:saleId/customer-change` with `{ submissionId, recipient, correctiveDelivery?, override? }`
  → `{ kind: "details"; corrective: { number; customer; sent } } | { kind: "reissued"; corrective; invoice: { number; customer; sent } }`.
  Order: `checkAccess`; the PIN step as `give-back-api.ts:126-134` builds it (`overrideOf`,
  `overrideToCheck`, `withPinCheckAhead`), with `sale.rectify` where that route checks `sale.refund`
  (`:131`); in one `withIssuanceTransaction`: P11's refusals (`customer_change.reopen_first`,
  `customer_change.give_back_open`, `customer_change.unpaid_unsupported`), the pending-card refusals
  Give money back makes, `checkCorrectiveDelivery` on `correctiveDelivery`, then `recordCustomerCorrection` when
  `sameCustomer`, else Task 14; then `sendFiledCorrective(…, chosen)`. The same `submissionId` answers as
  the first; another body under it refuses `submission.id_reused`. Until 5b, a different customer
  refuses `sale.customer_different`, and a target holding a correction by differences refuses
  `sale.customer_fix_after_difference`; from 5b both reissue.
  _2026-12-05: as built, PR 5a never uses `customer_change.unpaid_unsupported`: it refuses every bill
  not paid yet with `customer_change.reopen_first`._

- [ ] **Step 1: failing tests**: the read offers a paid F1 with the latest customer, and not a receipt,
  a corrective or an F1 at zero; a corrected name files one R4 "S" sent the chosen way (print, email)
  or the original's way with none; a placed unpaid bill with a new tax number, an open give-back, no
  registered address each refuse with nothing written; no `sale.rectify` needs a PIN; another zone's
  till is refused; a resend files nothing more; a passport customer renamed files `IDOtro` (Review
  focus 5); profile and zone rows.
- [ ] **Step 2–5:** FAIL, implement, PASS, commit.

### Task 14: a different customer (5b)

**First line: "Resets every venue: core's starting migration is rebuilt."** The money follows plan 3's
widened link ("Seams with plans 1 and 2"): the old F1 keeps its payments, the R4 credit and the new F1
move none, and the new F1's correctives count against the old F1. No second link table.

**Files:**

- Modify: `packages/db/triggers/core.sql`: `sale_reissues_check_pair` (plan 3 Task 2.1) also admits a row whose original names a customer and is no corrective; whose credit has `corrects_sale_id` the original or its replacement, `correction_reason` "other" and the original's customer; and whose new invoice names a customer, corrects nothing and credits nothing. `sale_settlements_check_coverage` (`:118-130`, as plan 3 Task 2.2 leaves it) gains the condition below.
- Modify: `packages/db/src/correctives-of.ts`: a fifth condition, so a corrective that is any link's `credit_sale_id` is left out of every branch (`not exists (select 1 from sale_reissues ri indexed by sale_reissues_credit_key where ri.credit_sale_id = s.id)`).
- Modify: `packages/db/src/schema/` (`invoice_corrections.customer`, JSON, null allowed, for PR 7, and `AND new.customer IS old.customer` in `invoice_corrections_guard_update`, beside PR 4b's `delivery`); rebuild
- Create: `packages/core/src/record-customer-reissue.ts` (it joins `sale_reissues`' writers in `scripts/write-path-tables.json`)
- Modify: `apps/server/src/customer-change.ts`; `scripts/corrective-sums.test.ts` (the new condition's reason)
- Test: `packages/db/src/correctives-of.test.ts`, `packages/db/src/schema/sale-reissues.test.ts`, new `packages/core/src/record-customer-reissue.test.ts`, new `apps/server/src/customer-change-reissue.test.ts`

**Interfaces:**

- `recordCustomerReissue(tx, backend, { origin, nodeId, originalSaleId, counterparty, recipientAddress, fullSeriesId, correctiveSeriesId, authz, clock, operatorId, locale, invoiceLocales, operationDescription }): Promise<{ creditSaleId; invoiceSaleId }>`.
  Refuses before anything is written: P11's cases, among them an original that is any link's
  `invoice_sale_id` (`sale.reissue_not_admitted`, reason `already_moved`, beside plan 3's reasons).
  Then, in one transaction: the credit through `recordCorrection` (`wholeInvoice`, `fullInvoice`,
  reason "other", Task 4's `standingCredit`); the new F1 through plan 3's `writeSale` with the standing
  lines un-negated, the credit's VAT split negated, the new customer, and `supply_day` the original's
  day of operation (P8); the `sale_reissues` row.
- The route's `reissued` answer (Task 13). The new F1 goes the chosen way through
  `requestPrintDelivery` / `requestEmailDelivery` (`till-sale-receipt-routes.ts:250-290`); the R4 the
  original's way (`sendFiledCorrective`).

- [ ] **Step 1: failing tests**:
  - `correctives-of.test.ts`: an F1 of 36.30 € with its R4 credit and a link sums 36.30 € (the credit
    left out); a later R1 of −5 € on the new F1 makes it 31.30 €; an R4 "I" with no link still counts;
    the coverage trigger agrees on the same rows.
  - `sale-reissues.test.ts`: the widened trigger admits the full-invoice row and refuses a credit that
    is an R1, one naming another customer, and a new invoice naming nobody; plan 3's receipt rows
    still pass.
  - `customer-change-reissue.test.ts`: a paid F1 to A moved to B gives an R4 "I" −36.30 € naming A and
    an F1 36.30 € to B with the F1's lines and `FechaOperacion` the original's day, no outstanding sale
    and nothing "waiting for payment" (orders list); Give money back opened from the old F1 in Find a
    bill corrects the new F1 and pays back the old F1's tender; after an R1 "S" the credit takes its
    restated figures and the F1 carries what is left; the VAT return over both quarters (Review focus
    3); top sellers count each dish once; moving the new F1 again refuses `already_moved`; an unpaid
    deferred F1 and one that took an advance off refuse with nothing written; a resend files nothing.
- [ ] **Step 2:** `pnpm --filter @waitron/db exec vitest run src/correctives-of.test.ts src/schema/sale-reissues.test.ts` and the core and server files; FAIL.
- [ ] **Step 3:** implement; rebuild; run Task 1 Step 4's schema suites and `scripts/write-path-tables.test.ts`.
- [ ] **Step 4:** PASS, plus `customer-change.test.ts`, reporting's VAT movements tests, `src/orders-list*.test.ts`, `src/find-bill*.test.ts`.
- [ ] **Step 5:** commit.

If it passes about 80 tool calls, split it into the database half (trigger, `correctivesOf`, column)
and the writer and route half.

**Leaves:** (5a) the server fixes a customer's details; (5b) it moves an invoice to another customer.
No till offers either until PR 6.

---

## PR 6 — Change customer in Find a bill (till)

Waits for PR 5b and O5a-0. Risk triggers: none of its own; the owner lands it.

### Task 15: room first, and the button

**Files:** Create `apps/till/src/widgets/ticket-actions.ts`: `screens/till-ticket-view.ts`'s
receipt-actions row (`:1151-1220`) moves there unchanged (lane A's Make it a full invoice adds a button
to the same row; whoever lands second rebases). Move one block out of `till-app.ts` (25,244 of 25,250)
into a new file for the opener. Then the **Change customer** button on a past full invoice the read
offers. Tests: the view's existing suites pass unedited after the move; one new case for the button.

- [ ] Steps: failing button test → run → move (suites green), then add → PASS → commit.

### Task 16: the screen

**Files:** Create `apps/till/src/widgets/customer-change-screen.ts` (`wt-dialog full-screen` with
`wt-full-screen-panel`, as O5a's), on `till-invoice-details-fields`; `apps/till/src/api/customer-change-api.ts`;
`apps/till/src/state/customer-change.ts`; tests `customer-change-screen.test.ts`, `.unsaved.test.ts`,
`.a11y.test.ts`, `state/customer-change.test.ts`.

The top bar "Change customer", Back to the invoice; the block filled with the latest customer and the
delivery offers; under it one line that follows the tax number as typed; the foot's one button. Forms
rules: required marks, errors after the first press under each field, one bottom message, the button
quiet and disabled until a field changes (`draftScopeFor`, `saveActionState`), never disabled by a
server refusal.

- [ ] **Step 1: failing tests**: opening fills the latest customer; the line and the button switch with
  the tax number; errors only after a press; disabled until changed; Back with changes asks; the press
  sends the body the server expects (written literally); axe in both themes.
- [ ] **Step 2–5:** FAIL, implement, PASS, commit.

### Task 17: the press, refusals, end lines, guides, pictures

**Files:** the screen and state; `apps/till/src/i18n/strings.ts`, `codes.ts`; both guides' Find a bill
section (`table-service.md:195` onward and the Spanish twin).

| Key | English | Spanish |
| --- | --- | --- |
| `customer_change.title` | Change customer | Cambiar cliente |
| `customer_change.same` | The customer gets a corrective invoice with these details. The amounts stay the same. | El cliente recibe una factura rectificativa con estos datos. Los importes no cambian. |
| `customer_change.other` | Another customer: the invoice to {old} is cancelled with a corrective invoice, and a new invoice is issued to this customer. | Otro cliente: la factura a {old} se anula con una factura rectificativa y se emite una factura nueva a este cliente. |
| `customer_change.confirm_same` | Issue corrective invoice | Emitir factura rectificativa |
| `customer_change.confirm_other` | Issue new invoice | Emitir factura nueva |
| `customer_change.done_same` | Corrective invoice {number} for {customer} {sent}. | Factura rectificativa {number} para {customer}: {sent}. |
| `customer_change.done_other` | Invoice {number} for {customer} {sent}. Corrective invoice {corrective} cancels {old}. | Factura {number} para {customer}: {sent}. La factura rectificativa {corrective} anula {old}. |
| `customer_change.reopen_first` | This bill is not paid yet, so its customer is not changed here. Choose Reopen bill on the table, then choose the customer there with the right details. | Esta cuenta aún no está pagada, así que aquí no se cambia su cliente. Elige Reabrir cuenta en la mesa y luego elige allí el cliente con los datos correctos. |
| `customer_change.give_back_open` | Money is still being given back on this invoice. Finish it in Money back under way, then change the customer. | Aún se está devolviendo dinero de esta factura. Termínalo en Devolución en curso y luego cambia el cliente. |
| `customer_change.unpaid_unsupported` | This invoice is not fully paid or took an advance off, so it cannot go to another customer yet. You can still correct this customer's details. | Esta factura no está pagada del todo o descontó un anticipo, así que aún no puede pasar a otro cliente. Sí puedes corregir los datos de este cliente. |
| `sale.customer_unchanged` | These details are the same as on the invoice, so nothing was issued. Change a detail to correct it, or leave the invoice as it is. | Estos datos son los mismos que los de la factura, así que no se ha emitido nada. Cambia algún dato para corregirla o deja la factura como está. |
| `sale.customer_different` | This is another customer (another tax number, document type or issuing country), and an invoice cannot go to another customer yet, so nothing was issued. You can still correct this customer's details under the same tax number, document type and issuing country. | Es otro cliente (otro número fiscal, tipo de documento o país de expedición) y aún no se puede pasar una factura a otro cliente, así que no se ha emitido nada. Sí puedes corregir los datos de este cliente con el mismo número fiscal, tipo de documento y país de expedición. |
| `sale.customer_fix_after_difference` | This invoice already has a corrective invoice that took money off it, so its customer details cannot be corrected yet. Nothing was issued, and the invoice keeps its details. | Esta factura ya tiene una factura rectificativa que le descontó dinero, así que aún no se pueden corregir los datos del cliente. No se ha emitido nada y la factura conserva sus datos. |

_2026-12-05: the last three rows are proposed wording for PR 6, added after A1643 PR 5a. The route
refuses `sale.customer_different` and `sale.customer_fix_after_difference` only until PR 5b, from which
both reissue._

_2026-12-07 (as built, PR 6): each refusal says what failed and stops (owner, 2026-12-05, lane rule
4), so the second sentences of reopen_first, give_back_open, unpaid_unsupported, customer_unchanged
and customer_different are cut; give_back_open reads "A refund on this invoice is still under way."
(the till names that action Refund); customer_unchanged reads "These details match the invoice, so
nothing was issued."; unpaid_unsupported became one sentence per reason core gives with
`sale.reissue_not_admitted` (not fully paid, which no route reaches; took an advance off, or was taken off another bill as
one; is an advance), worded by `customer_change.not_fully_paid`, `customer_change.advance_taken_off`
and `customer_change.is_advance`; sale.customer_different and sale.customer_fix_after_difference
are not worded, as the route moves the invoice instead (apps/server/src/customer-change.ts, MOVES);
`already_moved` reads "This invoice already replaces another invoice, or was replaced by one, so it
cannot go to another customer." (core gives it for either side of a `sale_reissues` link, a full
invoice made from a receipt included)
(`customer_change.already_moved`); reopen_first, not_fully_paid, advance_taken_off and is_advance
drop "here" and "yet"._

`{sent}` reuses CORRECT-FULL-INVOICE PR 5's "is printing" / "is being emailed to …" / "has been
emailed to …".

- [ ] **Step 1: failing tests**: the PIN step when the person lacks the right; each refusal under its
  field or at the bottom; both end lines; the guides keep their ids.
- [ ] **Step 2–4:** FAIL, implement, PASS. Pictures at **390 × 844 light and dark**, English and Spanish,
  and 1280 × 800: filled, another tax number, an error, the PIN step, both end lines; differences from
  O5a's screen listed. In the PR, never committed.
- [ ] **Step 5:** commit.

**Leaves:** D5's first and third rows for staff.

---

## PR 7 — details and amounts together: one R1 "S" (server and till)

Waits for plan 1 PR 4 (R1 "S" on Give money back), CORRECT-FULL-INVOICE PR 4b and PR 5, and PR 6.
No reset: PR 5b added the column. Risk triggers: fiscal, money. Full path.

### Task 18: the give-back carries a corrected customer, stored with it

**Files:** the give-back press and `fileCorrectionIn`
(`apps/server/src/invoice-corrections.ts`): `customer` taken at the press, refused unless
`sameCustomer` and unless the give-back leaves the invoice above zero, stored when the give-back opens,
read from the row when it files; `RecordCorrectionInput.counterparty` with `fullInvoice` (R1 "S" with
`customerChange`); the till's `widgets/corrective-choice.ts` (a Customer row with Change, opening the
block); both guides' Give money back section. Tests `apps/server/src/give-back-customer.test.ts`,
`record-correction.test.ts`, the till's `give-back-dialog.corrective.test.ts`.

- [ ] **Step 1: failing tests**: goodwill of 5 € with a corrected name files one R1 "S" carrying both;
  filed after a late card answer it still names the corrected customer; the trigger refuses a change of
  the stored customer; another tax number refuses `sale.customer_different` before money moves, its
  words naming Change customer as the next step; a give-back of everything left hides the row; the till
  sends `customer` only when changed.
- [ ] **Step 2–5:** FAIL, implement, PASS, pictures 390 × 844 light and dark, commit.

**Leaves:** D5's second row.

_2026-12-08 (as built, PR 7): a refusal says what failed and stops (lane rule 4), so Step 1's
"naming Change customer as the next step" is not built: `sale.customer_different` reads "This is a
different customer from the invoice's.", and `sale.customer_fix_after_difference` "An earlier
refund's corrective invoice lists only the money taken off, so this invoice's customer details
cannot be corrected.". The give-back
carries a customer only when core would restate the invoice (`correctionRestates`), not whenever it
stays above zero; otherwise the preview offers no Customer line and a press carrying one is refused
`give_back.customer_not_correctable`. The press also sends `customerShown`, the customer the preview
offered, and is refused `give_back.customer_changed` when the invoice's customer has changed since; the
checks run again where a card reader's correction opens. When less money goes back than planned
and that amount can no longer be restated (File now filing 36.95 of a planned 36.99 on 37.00), the
corrective files by differences naming the latest customer (core's `counterpartyIfRestating`). Files: `apps/server/src/give-back-customer.ts`
and `correction-change.ts`; the till's `widgets/corrective-customer.ts` and `widgets/change-row.ts`
(the corrective line and the Customer line); tests in `give-back-dialog.customer.test.ts`. The same
PR makes Change customer and Make full invoice refuse `left_not_invoiceable` when what is left on
the invoice would fail the record check on a new one._

---

## PR 8 — a different customer for an unpaid invoice, or one that took an advance off

Status: expansion written 2026-12-07 by lane L, read once in fresh context, and cleared by the
watcher on 2026-12-07 08:27 with four changes, applied below and recorded in lane L's
`questions.md`. Task 0b's case B6 (verifactu#171) ran on 2026-12-07: `Correcto`, run 47809942256
(this plan's header), so P19 is admitted. Tasks 20a and 20b are built once #5426 (PR 5b),
PR 6 and PR 7 are on `main`. Plan 3's PR 8 (#4989) and PR 9 (#5027) are on `main` and on
the branch below. Every `file:line` below is branch `feat/a1643-pr7-give-back-customer` at `03a627fdd8`,
which holds PRs 5b, 6 and 7, unless it says otherwise. Each was read, not run, unless a run is
named. Risk triggers: fiscal, money, a cross-package contract (core's refusal reasons, which the
till words). Full path, two Codex reviews; the owner lands it. No schema change and no migration.

**Words.** A *pay-later bill* is one closed as a deferred payment: Waitron settles it with one
`deferred` tender, and the customer pays by bank transfer outside Waitron. Waitron never records
that transfer (plan 3's P9-3). A *payment on account* is an advance: money paid before the meal and
taken off the final bill by a *deduction line* that names the advance's own document
(`deducts_sale_id`).

**Should this exist?** The need: D8 is about receipts ("Receipts that are an advance, that took an
advance off, or that are still unpaid are refused by the first pull requests and built by later
pull requests of the same plan"; the owner: "ok, but make sure it is part of the plan"). This plan
applies the same rule to a full invoice's change of customer. The owner's D5 covers any full
invoice's customer: change it, and file "a different customer altogether" as a corrective to zero
plus a new invoice (the watcher's clearing, 2026-12-07 08:27). **Once it lands**, staff can move to another customer a
full invoice that took off a payment on account made as a receipt. A pay-later invoice can
already be moved (PR 5b, below); after PR 8 the accountant's sheet also names the new invoice the
transfer is asked under. **Simplest alternative:** refuse every case here. For a pay-later invoice
that means adding a refusal PR 5b does not have. A meal whose bill took off an advance then never
goes to another customer.

**What the branch does today** (read; one run). The route refuses every bill not settled with
`customer_change.reopen_first` before core is asked (`apps/server/src/customer-change.ts:103-109`,
`:207-208`). Core's checks are `admitCustomerReissue` (`packages/core/src/record-customer-reissue.ts:170-243`).
They refuse `unpaid` (no settlement row, `:208-212`), which the route's earlier refusal leaves
unreachable (`customer-change.ts:130`, `:207-208`; `moveToCustomer` is called only from there) and `advance_taken_off` for both directions in
one query: the invoice has a deduction line, or another invoice deducts it (`:217-226`). They also
refuse `is_advance` (a `bill_advances` row, `:228-232`). **A pay-later full invoice is already
admitted:** it is settled, and nothing reads its `deferred` tender. Run:
`pnpm exec vitest run src/deferred-payment-export.test.ts -t "moved to another customer" --reporter=default`
in `apps/server` on the branch printed "Tests 1 passed | 10 skipped". That test closes a table's
full invoice as a pay-later bill and moves it (`deferred-payment-export.test.ts:327-370`, status
200). Its row then shows the move's credit under "Corrected by", `correctionsTotal` −12.00 and
`reissuedAs` null. So the accountant's sheet shows the debt cancelled and does not name the
invoice the transfer is now asked under. The `customer_change.unpaid_unsupported` key that Tasks 13 and 17
name was never built: the till's words for core's reasons are in
`apps/till/src/state/customer-change-words.ts:9-15`.

**Decisions** (lane L's defaults; the build goes ahead on each):

| # | Decision | Default (lane L) | Who |
| --- | --- | --- | --- |
| P14 | A pay-later full invoice moved to another customer | Admitted, as PR 5b already does. The old invoice keeps its `deferred` tender, its settlement and its `deferred_closures` row. The new invoice prints the transfer instruction under its own number; a reprint of the old one prints «Pago aplazado.» with no instruction and no IBAN (P21). The accountant's sheet reads the old invoice's row as it reads a receipt made a full invoice: its own figures, the move's credit left out, and the new invoice named in the column now headed "Made full invoice", renamed EN "Invoiced again as" / ES «Emitida de nuevo como» since it names both. **If the adviser disagrees:** refuse it as `unpaid` when the invoice holds a `deferred` tender, as plan 3's swap did before its PR 9. | adviser; owner for the words |
| P15 | A full invoice issued and not yet paid (a printed bill, a bill from the day's close, guests who left without paying) | Where Reopen bill can reopen the bill: refused `customer_change.reopen_first`, as P11 and the 2026-12-05 note have it. Where Reopen bill also refuses, nothing can change the customer until Task 21 lands. Reopen bill refuses a bill left unpaid (`bill.left_unpaid`) and a Counter bill (`bill.not_at_table`) (`apps/server/src/bill-reopen-state.ts:18-23`). **The owner: "Build it"** (picker, 2026-12-07 09:10): Task 21 below builds it, following plan 3's Task 9.2. The debt stays on the old invoice, and a later payment settles it: `correctivesOf` counts the new invoice's correctives and leaves out the link's credit. Plan 3's guards on Nothing was served, Reopen bill and the owed original already follow any `sale_reissues` row (`cancel-credit.ts:118`, `:132-134`; `owed-receipts.ts:95-96`). The rest is a Change customer row in Find a bill's collection window and, on Pay, the full invoice line with Change (Task 21's P25, **for the owner to confirm** against the words "a tile … on Pay"). Task 21 is built after A1914 (the watcher, 2026-12-07 12:13), which makes Reopen bill reopen a bill left unpaid, so it admits Counter bills and leaves bills left unpaid to Reopen bill (P27). Task 21 estimates about 85 production and 420 test lines, plus pictures. | owner, decided |
| P16 | A full invoice that took off a payment on account made as a receipt | Admitted. The move reads the invoice as plan 3's swap reads a receipt (its P8-1): the credit negates every line, the deduction line included, and the new invoice repeats that line as filed, naming the advance. The advance's money stays on the advance and the meal's money on the old invoice. Wherever staff see which document took the advance off, they see the new invoice. **If the adviser disagrees:** refused again, as today. | adviser |
| P17 | One that took off an advance whose own document names a customer (a full invoice, or a receipt since made one) | Stays refused `advance_taken_off`. The new invoice to customer B would take off an advance invoiced to customer A. Whether B's invoice may take off VAT invoiced to A is a best guess for the adviser, not a known rule. **If the adviser says yes:** one condition goes, and it follows P16. | adviser |
| P18 | An advance's own full invoice, taken off or not | Stays refused, all as `is_advance`. The table's final invoice takes the advance off, and that invoice is usually the meal's customer's. Once taken off, the final invoice's stored and printed deduction line names the old document (its AEAT record carries only per-rate totals, "AEAT's shapes" below), so moving the advance would leave that paper naming a cancelled invoice. Before it is taken off, moving it would set up P17's case. | adviser |
| P19 | An invoice whose advance sits at a VAT rate none of its dishes has | Its record holds a group of the opposite sign to its total, as plan 3's P8-1 found for a receipt. The new invoice would file that group again, and the credit would file it with the sign swapped. Task 0b's case B6 showed AEAT's test service this shape: all three records `Correcto` (run 47809942256, 2026-12-07). **Admitted**, as P16; no refusal of its own is built. | answered by B6 |
| P20 | Words of the refusals PR 8 keeps | Each says only what failed: the owner's rule wins over P11's next steps ("Reopen the bill and choose the customer there", "You can still correct this customer's details"), which are superseded for every refusal kept. Words below. | owner |
| P21 | A reprint of a pay-later invoice that a move cancelled | Prints «Pago aplazado.» only, no transfer instruction and no IBAN, so the customer is not asked to pay under the cancelled number as well as under the new one. Plan 3's P9-8b chose the other way for a receipt made a full invoice (its reprint still quotes the receipt); that stays unless the owner aligns the two. **The owner: "Keep it as built (Recommended)"** (picker, 2026-12-07 09:10): the old invoice's reprint prints only «Pago aplazado.» with no transfer details. | owner, decided |

**AEAT's shapes.** The record Waitron files carries per-rate groups built from the sale's VAT
split (`Desglose`, `packages/fiscal-verifactu/src/backend.ts:338`), not its lines or how it was
paid. So P14's and P16's common case is B5's shape exactly: an R4 "I" to zero and an F1 to
customer B with the day of the sale as `FechaOperacion`. B5 was `Correcto` in run 46304877213 and
again in run 46378840924 (this plan's header). P19's shape is B6, `Correcto` in run 47809942256.

### Task 0b: case B6 (verifactu library, run before Task 20a is dispatched)

**Files:** the library's `full-invoice-changes` mode (Task 0). B6: an F1 of €90.00 with dishes at
10 % (€109.09 base, €10.91 VAT) and an advance taken off at 21 % (−€24.79, −€5.21); then an R4 "I"
to zero (10 %: −€109.09, −€10.91; 21 %: +€24.79, +€5.21); then an F1 to customer B repeating the
original, with `FechaOperacion` the day before.

- [x] Run it as part B's cases ran, record the run in this plan's header, and write P19's answer
  into Task 20a before it is dispatched. Light path, as PR 0. Done 2026-12-07: run 47809942256,
  `Correcto`.

### Task 19: a pay-later full invoice (P14)

_2026-12-07, after the plan read: the sheet and reprint parts of this task were built on PR 5b
(#5426, commits 9d937ce76d, 234e53bdb6, 5c318930ca) on the watcher's 07:57 decision to fix the
sheet before #5426 lands: the sheet reads `correctivesOf` for every row and names the new invoice
under "Invoiced again as", and a reprint of a moved pay-later invoice prints «Pago aplazado.» with no
instruction (P21, which the owner kept on 2026-12-07). What stays here is the guides' sentence; the
rest of Step 1 moved to Task 20b (the watcher's clearing, 2026-12-07 08:27). The rest below is kept
as the record of the design._

**Files:** `apps/server/src/deferred-payment-export.ts`: the reissues query drops
`originalIsReceipt` (`:119-128`), so a moved invoice's row names its new invoice, and the corrections
query (`:92-96`) reads `correctivesOf` for every row, as it does for a receipt's. That leaves the
move's credit out (a link's credit is left out of every branch, `packages/db/src/correctives-of.ts:33-34`)
and counts the new invoice's own correctives on the old invoice's row. So the row shows the debt
still standing, under the new invoice's number. The new invoice gets no row of its own, as a
receipt's full invoice gets none: the sheet lists the bills closed as pay-later, and the old invoice
is that bill's. `apps/server/src/receipt-deferred-payment.ts`: `readDeferredPayment` answers
`{ account: null }` for a full invoice that a `sale_reissues` row names as its original, so both
layouts take their no-account branch (`apps/server/src/receipt-document.ts:411-412`,
`apps/server/src/invoice-layout.ts:474`) and print «Pago aplazado.» only (P21). Also
`apps/server/src/i18n/deferred-payment-export.ts:17`, `:34` (the renamed column), both guides'
Change customer paragraph (`apps/server/src/guide/en/table-service.md:214-222` and the Spanish twin:
"a pay-later invoice can go to another customer too; the new invoice asks for the transfer under
its own number"). Tests: `apps/server/src/customer-change-reissue.test.ts`,
`deferred-payment-export.test.ts`.

**Worked example.** Thursday 19/11/2026: table 5 eats four set lunches at €12.10, €48.40 at 10 %
(€44.00 base, €4.40 VAT). Invoice FF/30 goes to Harbour Foods SL, and the bill is closed as
pay-later. FF/30 prints «Pago aplazado. Pagar por transferencia bancaria a la cuenta indicada, con
referencia FF/30.» and the venue's IBAN. On Wednesday 02/12 Harbour says Lighthouse Supplies SA
should have been invoiced. Staff open FF/30 in Find a bill, choose Change customer, type
Lighthouse's details and press Issue new invoice. Waitron files FR/8: an R4 "I" of −€48.40 (−€44.00,
−€4.40) correcting FF/30 and naming Harbour. It also files FF/41 to Lighthouse: €48.40 (€44.00,
€4.40), issued 02/12, with 19/11 as its date of operation. **Money:** no money moves, and nothing is
owed in Waitron's records, as before the move. FR/8 and FF/41 hold no tender and no settlement
(`record-customer-reissue.ts:136`). **Who owes:** Lighthouse, by transfer quoting FF/41. FF/41's
paper asks for the transfer under its own number, because the bank-details reader follows a link's
new invoice back to its original (`apps/server/src/receipt-deferred-payment.ts:33`) (read, not run).
A reprint of FF/30 says «Pago aplazado.» with no transfer instruction (P21). **Screens:** a
pay-later bill is in no bill list (plan 3's P9-6), and Find a bill's transactions show FF/30 (moved)
and FF/41. Give money back on either finds no payment to give back, as before. The **sheet** for
19/11: FF/30's row, Harbour, 48.40, nothing under "Corrected by", invoiced again as FF/41.

- [ ] **Step 1:** add the guides' sentence above to both guides' Change customer paragraph; commit.
  Its tests are in Task 20b.

### Task 20a: core admits it and files the credit (P16–P19)

**Files:**
- `packages/core/src/standing-credit.ts`: `standingCredit` and `standingCreditAndLines` (`:29-53`)
  take an optional `keepDeductions`, passed to `receiptStandingAndLines` (`receipt-standing.ts:92-99`),
  the reading plan 3's swap uses (`receiptStandingOf`, `:75-82`).
- `packages/core/src/record-correction.ts`: `RecordCorrectionInput` gains `keepDeductions?: true`,
  which only the move passes. `standingFor` (`:776-817`) passes it to
  `standingCredit` (`:799`). Without it, for an invoice that already holds corrections,
  `standingFor` compares the credit's lines with a reading that leaves the deduction line out and
  refuses `sale.correction_not_whole` (`:816`). Only the move passes it. A give-back's correction,
  Reopen bill's and Nothing was served's credits (`cancel-credit.ts:131-142`) and every other
  caller keep today's reading.
- `packages/core/src/record-customer-reissue.ts`: split the query at `:217-226`. The invoice's own
  deduction lines are admitted when every advance they name is a receipt never made a full invoice
  (no customer, no `sale_reissues` row as original). Otherwise it refuses `advance_taken_off`
  (P17). An invoice another invoice deducts joins `is_advance` (P18). P19's shape (an advance at a
  rate none of the dishes has) is admitted like any other P16 invoice, since B6 was `Correcto`. `:238` and the `recordCorrection` call (`:99-112`) pass `keepDeductions`. The doc
  comment (`:160-169`) says so.

**The credit's shape.** On an invoice nothing has corrected, Reopen bill's credit already reverses
the deduction line (`reversedLines`, `cancel-credit.ts:131-142`, `:176-213`; run on the branch:
`pnpm exec vitest run src/cancel-credit.test.ts -t "reverses its deduction line" --reporter=default`
in `apps/server`, "Tests 1 passed | 7 skipped", a unit case of `reversedLines`). So the move's
credit (dishes −€120.00, payment-on-account line +€30.00) is the shape Reopen bill already files.
What is new is that shape on an invoice that already holds corrections.

- [ ] **Step 1: failing tests** in `packages/core/src/record-customer-reissue.test.ts` and
  `record-correction.test.ts`:
  - The move in the worked example below. Each document's line bases add up to its filed base.
  - After €20.00 given back first (an R1 "S"): the credit is −€70.00 with the deduction line at
    +€30.00, and the new invoice €70.00 with it once at −€30.00; neither is refused
    `sale.correction_not_whole`.
  - With two advances, both lines are copied.
  - Controls, each on an invoice holding a deduction line and an earlier give-back: a further
    give-back's correction never takes from the deduction line, as today; Reopen bill's credit
    leaves the deduction line out, as today.
  - Refusals, each writing nothing: an advance invoiced as a full invoice, `advance_taken_off`
    (P17); the advance's own full invoice, taken off or not, `is_advance` (P18).
  - P19: a move of an invoice whose advance sits at 21 % and its dishes at 10 % files B6's shape:
    the credit's 21 % group is +€30.00 and the new invoice's −€30.00. Changed test checks, named in the PR: `:419-468` (the advance's half becomes
    `is_advance`) and `:470-505`.
- [ ] **Step 2–5:** FAIL, implement, PASS with core's coverage; golden huella, `inmutabilidad`,
  `scripts/corrective-sums.test.ts`; commit.

### Task 20b: what staff and the accountant see, and the words (after 20a)

**Files:**
- Nothing changes in `apps/server/src/advance-taken-off.ts`. `advancesTakenOff` (`:56-111`) already
  follows any `sale_reissues` row to name the new invoice (`reissuedAs`). It leaves out the credit,
  a corrective (`:82`), and the new invoice, a link's invoice (`:84-89`). `linkPaymentsOnAccount`
  (`accountant-export.ts:258-282`) already marks both documents (read, not run). The tests below
  pin it.
- Till: `apps/till/src/i18n/strings.ts:341-344` and `:3339-3342`; `apps/till/src/i18n/codes.ts:531-534`;
  `customer-change-words.ts`. `customer_change.not_fully_paid` is left as it is: no route reaches
  it (above), so its words wait for Task 21.

| Key | English | Spanish |
| --- | --- | --- |
| `customer_change.advance_taken_off` | This invoice took off a payment on account invoiced to a customer, so it cannot go to another customer. | Esta factura descontó un pago a cuenta facturado a un cliente, así que no puede pasar a otro cliente. |
| `customer_change.is_advance` | This invoice is a payment on account, so it cannot go to another customer. | Esta factura es un pago a cuenta, así que no puede pasar a otro cliente. |
| `customer_change.reopen_first` | This bill is not paid yet, so its customer cannot be changed. | Esta cuenta aún no está pagada, así que no se puede cambiar su cliente. |

`reopen_first` loses "here" («aquí»): for a bill left unpaid or a Counter bill there is no other
place to change it (P15). Task 21 rewords it once more, for the owner, since it then meets
only bills Reopen bill can reopen.

**Worked example.** On 19/11/2026 a table pays €30.00 on account and gets receipt FS/12. Its final
bill, FF/20 to Harbour Foods SL, lists €120.00 of dishes, takes off «Pago a cuenta n.º FS/12,
19/11/2026» −€30.00 and comes to €90.00 at 10 % (€81.82 base, €8.18 VAT). It is paid €90.00 by card.
On 02/12 it is moved to Lighthouse. Waitron files FR/9: an R4 "I" of −€90.00 (−€81.82, −€8.18)
correcting FF/20 and naming Harbour. Its lines are the dishes at −€120.00 and the payment-on-account
line at +€30.00, naming FS/12. It also files FF/42 to Lighthouse: €90.00, the dishes at €120.00 and
«Pago a cuenta n.º FS/12, 19/11/2026» −€30.00, with 19/11 as its date of operation. **Money:** the
€90.00 card payment stays on FF/20 and the €30.00 on FS/12; FR/9 and FF/42 move none.
**Screens:** FS/12 opened says "Taken off by FF/42".
Refund on FS/12's payment is refused (`advance.taken_off_final_invoice`), naming FF/42 with €90.00
left on the bill. That figure is read from FF/20, which holds the money, so the €30.00 cannot go
back twice (plan 3's P8-3). €10.00 given back from FF/20 in Find a bill files an R1 of FF/42 to
Lighthouse, with dishes only, and pays back FF/20's card. In the accountant's workbook, the rows for
FF/20 and FF/42 take off FS/12, FS/12's row is taken off by FF/42, and FR/9's row has no
payment-on-account cell. The daily figures and the VAT return are as for any move (PR 5b).

- [ ] **Step 1: failing tests**:
  - `apps/server/src/customer-change-reissue.test.ts`: one end-to-end case for the worked example
    above: deposit receipt FS/12 names FF/42, and the workbook marks FF/20 and FF/42 as taking off
    FS/12. The rest is already covered and is not tested again: `advancesTakenOff` and
    `linkPaymentsOnAccount` follow any reissue link (plan 3's `advance-full-invoice.test.ts:1042`
    and `:1142`), and PR 5b covers a give-back after a move. About half the test lines Task 20b
    had (the watcher's clearing, 2026-12-07 08:27).
  - From Task 19, in `customer-change-reissue.test.ts`, a table's full invoice closed as pay-later
    (`closeBillDeferredTx`): the move files the R4 "I" and the F1 of Task 19's worked example.
    FF/30's `deferred` tender, settlement and `deferred_closures` row are unchanged; the credit and
    the new invoice hold none. FF/41's roll and A4 copy print the instruction quoting FF/41, with
    the IBAN and no amount owed. FF/30's reprint, roll and A4, prints «Pago aplazado.» and neither
    the instruction nor the IBAN. Controls: a pay-later invoice not moved still prints both; a paid
    invoice moved prints neither; a receipt made a full invoice still quotes the receipt on its
    reprint (plan 3's P9-8b).
  - From Task 19, `deferred-payment-export.test.ts:327-370` expects `correctedBy` empty,
    `correctionsTotal` 0.00 and FF/41's number in `reissuedAs`, not the credit, −12.00 and null;
    and the Spanish heading «Emitida de nuevo como». It is a changed test check, named in the PR.
    Where PR 5b's commits already hold one of these Task 19 cases, it is not written again.
  - The till's `customer-change-words.test.ts` and `codes.test.ts`: the three rows above.
- [ ] **Step 2–5:** FAIL, implement, PASS; commit.

**Leaves (PR 8):** P11's third refusal lifted where P14 and P16 admit it; the rest refused with
words that say only what failed. P15's gap is closed by Task 21 (PR 8b), below.

### Task 21: Change customer on an unpaid full invoice (PR 8b; P15; the owner said "Build it", 2026-12-07 09:10)

Status: written in full 2026-12-07 for lane L; revised the same day after one fresh-context read (0
Critical, 5 Important, 8 Minor, all applied); not yet cleared by the watcher. Its own pull request,
PR 8b. **Depends on: PR 8 and A1914** (queued in lane L by the watcher, 2026-12-07 12:13; the owner,
landing #5456: "queue a fix for reopening bills marked as left unpaid"). Once A1914 lands,
`billReopenRefusal` no longer answers `bill.left_unpaid`, so Reopen bill reopens a bill left unpaid
and the customer is chosen there. Task 21 is built after it, so its rule (P22) admits Counter bills
and any other refusal Reopen bill still makes. Risk triggers: fiscal (an R4 "I" and a new F1 filed
for an invoice nobody has paid yet), money (where the debt stays and what a later payment is due),
and a cross-package contract (core's `ReissueRefusal` loses `unpaid`, which the till words). Full
path, two Codex reviews; the owner lands it. **No schema change, no migration, no new error code.**

Every `file:line` here is branch `feat/a1643-pr7-give-back-customer` at `03a627fdd8`, read, unless
a run is named. **The probe** (run): a throwaway worktree at `03a627fdd8` in a `mktemp -d` folder,
since deleted, with only two lines removed: core's `unpaid` refusal
(`packages/core/src/record-customer-reissue.ts:212`) and the route's `isPaid` refusal
(`apps/server/src/customer-change.ts:207-208`). A scratch test reused `customer-change.test.ts`'s
setup and printed what it found; its cases are named A, B and C below. Command, in `apps/server`:
`pnpm exec vitest run src/zz-probe-t21.test.ts --reporter=default`, "Tests 1 failed | 2 passed (3)":
case B failed in the scratch test's own seeding call. After fixing that call,
`… -t "B:" --reporter=default` gave "Tests 1 passed | 2 skipped (3)". Case B ran on a bill left
unpaid; after A1914 such a bill is Reopen bill's, but the money path it ran (the payment route
settling the bill's own sale, due its total plus `correctivesOf`) is the same for a Counter bill.

**Words.** An *unsettled* invoice was issued and has no `sale_settlements` row: nobody has paid it
yet. The *collection window* is the window Find a bill opens on a bill still owed, with the ways to
pay (`apps/till/src/widgets/find-bill-dialog.ts`). *Reopen bill* credits a printed bill and copies
its dishes to a new bill (`reopenToSplitIn`, `apps/server/src/split-after-print.ts:118-156`). A
*move* is PR 5b's change to another customer: an R4 "I" to zero naming the old customer, plus a new
F1 to the new one with the original's date of operation, linked by one `sale_reissues` row.

**Should this exist?** Once it lands, staff can send a company an invoice in its own name for a
meal not yet paid when Reopen bill cannot reopen the bill: a printed bill moved to the Counter. The
company then pays the bill as usual. Today Change customer refuses every unpaid bill
(`customer_change.reopen_first`, `customer-change.ts:207-208`), and Reopen bill refuses a Counter
bill too, so nothing in Waitron can do it. **Simplest alternative:** keep refusing until the bill
is paid, then use PR 5b's move. That works only for a company willing to pay against an invoice
made out to someone else.

**Which unpaid bills, and why** (read, and case A run). A full invoice is issued unpaid by Print the
bill, the day's close and an unpaid departure (`issueUnpaidInvoice`'s callers: `meal-end.ts:157`,
`close-of-day.ts:135`, `unpaid-departure.ts:123`), each on a table's bill only (`readFamilyBill`
by party, `meal-end.ts:228`; `close-of-day.ts:169` joins `parties`; `unpaid-departure.ts:90`), and
by deferred close, which settles it in the same transaction (`deferred-close.ts:185`). So:

| The bill | Reopen bill (`billReopenRefusal`, `apps/server/src/bill-reopen-state.ts:12-26`) | Task 21 |
| --- | --- | --- |
| A table's printed bill, or the day's close bill, its table still open | reopens it | still refused `customer_change.reopen_first` (P15) |
| Guests left without paying | today `bill.left_unpaid`; after A1914, reopens it | after A1914, refused `customer_change.reopen_first` (P27) |
| A printed table bill moved to the Counter. Case A: a served, printed full invoice moved with `POST /api/bills/:id/move` to `{ counter: { zoneId: null } }` answered 200; the bill was then `party_id` null and `placed`, and `split-after-print` answered 409 `bill.not_at_table` | `bill.not_at_table` | admitted |

A bill left unpaid cannot become a Counter bill: moving one answers `party.not_open`
(`apps/server/src/unpaid-departure.test.ts:239-265`, read). `billReopenRefusal`'s third answer,
`bill.not_issued`, cannot meet an issued invoice as long as the invoice's id is passed to it (P22's
check passes it). The refusals staff can clear and then reopen (a payment under way, a refund
pending, dishes not served) are not read there (`bill-reopen-state.ts:6-11`), so those bills stay
`reopen_first`. A bill copied at a restore whose "Has this table paid?" is not answered is refused
`copied_bill.unanswered` before anything is written (`refuseUnansweredCopiedBill`,
`apps/server/src/copied-bill-mark.ts:17`), as plan 3's swap refuses it
(`full-invoice-reissue-api.ts:79`): the old box may already have credited it.

**Worked example** (case A's bill and case B's figures: Steak and House salad, lines €22.73 and
€10.91 base at 10 %). On Friday 04/12/2026 table 7 has a steak and a house salad, €37.00 at 10 %
(€33.64 base, €3.36 VAT). The bill is printed as FF/50 to Harbour Foods SL. The guests say
Harbour's driver will pay at the bar, so staff move the bill to the Counter and the table is
finished. On Monday 07/12, before anyone has paid, Harbour's office says Lighthouse Supplies SA
should have been invoiced. On a phone, staff open **Find a bill** and tap the Counter bill; its
collection window shows **Change customer** beside the ways to pay. On the till, the same tap opens
the Counter's **Pay**, whose line "Full invoice · Harbour Foods SL" has **Change**
(`till-app.ts:5424-5434` picks the window: a phone, which cannot load the Counter bill, gets the
collection window). They type Lighthouse's details and press **Issue new invoice**. Waitron files
FR/10, an R4 "I" of −€37.00 (−€33.64, −€3.36) correcting FF/50 and naming Harbour, and FF/51 to
Lighthouse, €37.00 (€33.64, €3.36), issued 07/12 with 04/12 as its date of operation; each goes out
as PR 5b sends it. The till shows FF/50 with the end line "Invoice FF/51 for Lighthouse Supplies SA
is printing. Corrective invoice FR/10 cancels FF/50."

- **Money.** Nothing moves. The bill still owes €37.00: in case B the balance after the move
  answered `total` 37.00, `outstanding` 37.00, `reissued: true` and `saleId` the old invoice. FR/10
  and FF/51 hold no tender and no settlement (`record-customer-reissue.ts:136`). On Wednesday 09/12
  the driver pays €37.00 in cash, which settles FF/50 (read: the payment route's
  `settleIssuedOrder` settles the bill's own sale). **No check for a payment under way is needed:**
  whatever a card payment in progress takes is received on the bill and settles the old invoice,
  which keeps the debt. The fresh read's probe showed it: €10.00 paid, then the move, then the rest
  paid onto the old invoice.
- **A correction before payment.** A corrective reaches an unpaid invoice only from the Fiscal
  filing page's corrective remedy (`packages/fiscal-verifactu/src/record-remedy-corrective.ts:49-69`);
  Give money back needs a settled sale. Case B filed a corrective of −€5.50 (−€5.00, −€0.50) on the
  new invoice through `recordCorrection`, the core call that remedy makes. The balance then answered
  `total` 31.50 and `outstanding` 31.50. A €37.00 cash payment was refused 409
  `bill.allocation_changed`, its preview applying €31.50 with €5.50 change. €31.50 answered 200
  `received`. That left one settlement and one €31.50 tender, both on the old invoice, and none on
  the credit or the new invoice. The brief's −€5.00 was not run: the probe's −€5.00 line on a €4.55
  base was refused `sale.correction_breakdown_invalid` by its own seeding, so it used a figure whose
  10 % split is exact.
- **Finding it, and the number shown.** Find a bill's bill search already reads the number and
  customer of any link's new invoice (`apps/server/src/find-bill-bills.ts:264-280`), so "FF/51" or
  "Lighthouse" finds the bill (read). The bill row (`find-bill-bills.ts:239`) and the collection
  window's summary (`find-bill-dialog.ts:403`) still show FF/50. **Accepted**, as plan 3's unpaid
  swap accepted the receipt's number on the bill and on Pay ("Named by the receipt's number only …
  the receipt is where the money and the debt live", plan 3 PR 9 as expanded): the bill's debt and
  its payment are FF/50's, and the search finds it by FF/51.
- **The owed original.** After payment the till asks for "the receipt original if one is still
  owed"; `stillOwed` leaves out a sale that a `sale_reissues` row names as original
  (`apps/server/src/owed-receipts.ts:92-97`), for receipts and full invoices alike, so FF/50's
  original is not printed again (read).

**Move, then close as a pay-later bill** (read, not run). Find a bill's pay-later offer is for a
bill whose guests left without paying only (`foundDeferredOffer`,
`apps/till/src/state/deferred-close.ts:157-158`), which a Counter bill never is (above). The Counter's
Pay offers it switched off, `deferred_close.counter_full_invoice`, when the till holds the bill's
invoice choice as a full invoice (`state/deferred-close.ts:75-78`; `#counterFullInvoice`,
`till-app.ts:7467-7473`, from the bill's read at `:5060` and `:6466`). A phone's Pay on a found
Counter bill does not load it (`#canLoadFoundCounterBill`, `:13658-13660`), so there the offer is
open; and the box accepts a pay-later close of an issued Counter bill, checking the full-invoice
choice only before issuing (`refuseUnavailableFullInvoice`, `deferred-close.ts:166`). So a moved
Counter bill can reach it, on a phone. What happens then: the close settles FF/50 with its
`deferred` tender, and the till opens the closed bill's newest invoice rather than FF/50
(`#showDeferredTicket` follows `reissuedAs`, `till-app.ts:8021-8026`, which `readSettledTicket`
reads for any link, `apps/server/src/till-sale.ts:277-293`). FF/51's paper, printed or emailed from
there, asks for the transfer under FF/51 (Task 19: the bank-details reader follows a link's new
invoice back to the original's tender). What is wrong is the pay-later sheet before the press: it
names the bill's own choice, Harbour (`deferredView`, `state/deferred-close.ts:286-297`). P28 makes
it name Lighthouse.

**Nothing was served after the move** (run, case C). It files an R1 on the new invoice. A full
invoice printed with Print anyway, nothing served, was moved to the Counter and then to Lighthouse;
`POST /api/working-orders/:id/cancel` answered 200 `filed: "corrective"`. The sale's correctives
were the move's R4 (−€37.00 on the old invoice, reason `other`, Harbour's tax number) and one R1
(−€37.00 on the new invoice, `article_80`, Lighthouse's tax number); there was no `sale_voids` row,
and the old invoice was settled owing nothing. That is plan 3's guards following any `sale_reissues`
row, as P15 said: `cancelPermission` answers `sale.rectify` through
`correctionTargetNamesACustomer` (`apps/server/src/cancel-credit.ts:63`), `creditToZero` credits
`correctionTargetFor` (`:118`), which follows any link (`packages/core/src/correction-target.ts:19-37`),
taking `standingCredit` when the target is not the bill's own sale (`:132-134`), and
`creditWholeInvoice` settles the old invoice (`:91`). Reopen bill takes the same path
(`reopenToSplitIn` calls `creditWholeInvoice`, `split-after-print.ts:130`) on a Counter bill later
moved into a table (read, not run). In the till, Nothing was served is offered from a table's
dialog only: `#open` returns for a bill with no party (`apps/till/src/screens/cancel-credit.ts:74-77`),
and `:149` is the till's one `cancelOrder` call (`rg -n "cancelOrder\(" apps/till/src`). So a
moved Counter bill never reaches it from a till. A moved bill brought back to a table does, and the
dialog then names `bill.recipient?.legalName ?? bill.reissuedTo` (`:86`), the old customer, while
the box files the R1 to the new one. Task 21 puts `reissuedTo` first: `readPartyBills` answers it
for any link, a moved full invoice included (`apps/server/src/parties.ts:668-680`).

**Decisions** (lane L's defaults; the build goes ahead on each):

| # | Decision | Default | Who |
| --- | --- | --- | --- |
| P22 | Which unpaid bills | Admitted when `billReopenRefusal` for the invoice's bill refuses for the bill's own state, built after A1914: `bill.not_at_table`, and any other such refusal Reopen bill keeps (not `bill.left_unpaid`, P27). Otherwise `customer_change.reopen_first`, as P15 keeps it. **Alternative:** admit every unsettled full invoice and drop `reopen_first`, one condition fewer, but against P15. | owner, decided (P15) |
| P23 | A fix of the same customer's details (an R4 "S") on those bills | Admitted too. The screen offers both, and the tax number typed decides which is filed; refusing the lighter change where the heavier one is allowed would make no sense. An R4 "S" files a total of 0 (Task 11), so what the bill owes does not change. **Alternative:** a details fix stays `reopen_first`; the route then needs the tax number before its unpaid check. | owner |
| P24 | Where the "not paid" rule lives | In the route, which reads the bill; core does not read bills. Core drops `unpaid` from `admitCustomerReissue` and from `ReissueRefusal`. `customer_change.not_fully_paid` and its row in `MOVE_REFUSALS` are deleted: with Task 21, nothing produces `unpaid` (run: `rg -n '"unpaid"' packages/core/src -g '!*.test.ts'` lists only `record-reissue.ts:39` and the refusal deleted here). So its words are settled by deleting them. Core's tests can then no longer guard P22; the route's tests are its controls (below). **Alternative:** keep `unpaid` behind a flag the route passes; the till's key then stays unreachable anyway. | watcher |
| P25 | How Pay offers it — **for the owner to confirm** | Frame `q` 2's full invoice line, "Full invoice · Harbour Foods SL" with **Change**, whose Change opens Change customer, with no **Receipt instead**; shown only when the read offers it. The collection window gets the tile (`bf`'s action row). **This differs from the owner's recorded words** ("a Change customer tile … on Pay", the P15 picker of 2026-12-07 09:10): the approved Pay frame shows a chosen full invoice as a line with Change, not a tile. **Alternative:** the same tile on Pay, as the words say, which no Pay frame shows. | owner, to confirm |
| P26 | What a press opens, and where Back goes | The collection window closes and the till opens the invoice as Find a bill opens a past document (`#openHistoricalReceipt`); Pay leaves through `#openReceiptFromPay(open, saleId, false)` (`till-app.ts:13778-13787`), which opens the invoice with `returnTo: "origin"`. `#openHistoricalReceipt` alone gives up silently outside Find a bill or a ticket (`:5562-5570`, `:5600`), so Pay must not call it directly. Then Change customer starts over the invoice. Back from the screen returns to the invoice, where the end line shows (`customer-change-flow.ts`); Back from the invoice returns where the person came from: Find a bill, or the screen Pay was opened from. **Alternative:** Change customer over the collection window or Pay, Back returning there: the flow needs a second way back, about +25 till lines. | owner (screens) |
| P27 | Bills left unpaid, once A1914 lands | Not admitted: Reopen bill reopens them, and the customer is chosen there, so they answer `reopen_first` like any bill Reopen bill can reopen. Built after A1914, so the case is a control, not an admission. **Alternative:** admit a bill left unpaid whatever Reopen bill says (one more condition on `unpaid_departures`), so staff can change its customer without reopening it. | watcher |
| P28 | A moved Counter bill closed as pay-later (reachable on a phone, above) | The pay-later sheet names the newest invoice's customer: the bill balance's `reissued` (`apps/server/src/bill-balance.ts:105-106`, `:298`) becomes `reissuedTo: { legalName; taxId }`, read from the link's new invoice, and `deferredView` prefers it to the bill's own choice. After the close the till already opens FF/51, whose paper asks for the transfer under its own number (above), and FF/50 is not quoted. **Alternative:** the box refuses a pay-later close of an issued Counter full invoice (`refuseUnavailableFullInvoice` at `deferred-close.ts:166` also for an issued sale naming a customer), matching the till's switched-off offer; then nothing about the sheet changes. | watcher |

**Current design** (lane rule 5; DESIGN.md "## Current drawings" on `main`, read). **No approved
frame shows Change customer in Find a bill's collection window or on Pay, and the Current drawings
list has no entry for the Change customer screen itself or for the collection window.** The build
follows the nearest approved frames:

- **Payment (guest's bill, Pay, ways to pay, cash, reader, Paid):** `till/q` 2, "A full invoice
  chosen": one line saying who the invoice is for, with Change. Spec: till redesign §7.1–7.11.
  Approved 26 Nov. It lacks a printed invoice already issued, a Change that opens Change customer,
  and the line without **Receipt instead**.
- **After payment (Find a bill, receipt, refund, change how paid):** `till/bf` 1, the receipt
  screen's action rows (Print again, Make it a full invoice, Refund). Spec: till redesign
  §7.12–7.13. Approved 26 Nov. It lacks the collection window and a Change customer row; `be`, the
  list, does not change.
- The Change customer screen, its PIN step and its end lines are PR 6's as built (its pictures in
  PR 6's thread), not a listed drawing.
- Set aside: none. `till/q` 1's **Full invoice instead** link is for a bill not yet printed and
  does not change.

**Pieces used** (lane rule 5; `docs/developers/shared-pieces.md` and DESIGN.md's Buttons and Refusal
line rules, read). No new piece and no new format.

| On screen | Piece, by file |
| --- | --- |
| Change customer row in the collection window | `till-receipt-customer-change` (`apps/till/src/screens/till-receipt-customer-change.ts`): it reads `GET /api/transactions/:saleId/customer-change` and draws `wt-choice-tile` (`packages/ui/src/components/wt-choice-tile.ts`, `size="row"`, `check-position="none"`, icon `page`) only when the read offers. It sits in the window's existing actions block, beside Full invoice instead and Close as deferred payment (`find-bill-dialog.ts:408-439`) |
| Pay's full invoice line with Change | `till-pay-invoice-line` (`apps/till/src/widgets/pay-invoice-line.ts:183-230`), given an invoice with no delivery and `receiptAllowed` false |
| The invoice opened behind the screen | the past-document ticket `#openHistoricalReceipt` opens (`screens/till-ticket-view.ts`), from Pay through `#openReceiptFromPay` |
| The Change customer screen | `till-customer-change-screen` (`apps/till/src/widgets/customer-change-screen.ts`): `wt-dialog` full screen, `wt-full-screen-panel`, `wt-top-bar`, `till-invoice-details-fields`, `wt-foot-button-bar` |
| The corrective invoice's line and its Change | `correctiveLine` (`widgets/corrective-choice.ts:132`) on PR 7's `ChangeRow` (`widgets/change-row.ts`) |
| The PIN step | `supervisor-override-dialog` with `readApprovers` (`widgets/give-back-steps.js`), as the screen already draws it |
| Refusal line, field errors | `formMessage` and the screen's `wt-form-actions` error, worded by `customerChangeRefusal` (`apps/till/src/state/customer-change-words.ts`) |
| End line on the invoice | `customerChangeDone` (`customer-change-words.ts`) through `CustomerChangeFlow.lineFor` (`customer-change-flow.ts`) |
| What the bill owes | the collection window's summary (`find_bill.owes`) and Pay's total, unchanged |
| The pay-later sheet's customer (P28) | `deferredView`'s existing customer line (`state/deferred-close.ts:286-297`), with a different source |

Pay's line is `pay-invoice-line.ts`'s own text and Change, not PR 7's `ChangeRow`; whether Pay
moves onto that piece is outside this task (run: `rg -n "change-row" apps/till/src/widgets/pay-invoice-line.ts`
finds nothing). The new row has no hint, where its neighbours have one (`full_invoice.make_hint`,
`deferred_close.title_hint`, "pay later"); it is the found invoice's own Change customer row, which
has none either (`ticket-actions.ts:69-80`), and giving it one would change that row too. **The PR
writes a `Design rule change:` line:** "Find a bill's collection window holds Change customer as an
action row, beside Full invoice instead and Close as deferred payment, with no hint, as on the found
invoice"; "Pay on a printed full invoice shows `q` 2's full invoice line, whose Change opens Change
customer, with no Receipt instead; the line, and with it the customer's name, shows only where the
change is offered"; and, under P28, "the pay-later sheet names the newest invoice's customer".

**Files:**

- `apps/server/src/customer-change.ts`: a new `unpaidAdmitted(tx, ids)` reads the `working_order_id`
  of `ids.contactId`, that bill's `party_id`, and calls `billReopenRefusal(tx, workingOrderId,
  partyId, ids.contactId)`, passing the invoice's id, without which it answers `bill.not_issued` for
  a table bill. True for `bill.not_at_table` and any other refusal of the bill's own state Reopen
  bill keeps after A1914, never for `bill.left_unpaid` (P27; if `billReopenRefusal` still answers it,
  A1914 has not landed and Task 21 waits); false for an answer of none and for a sale with no bill. `offersChange` (`:130`) goes on, for an
  unpaid sale it admits, as for a paid one. `changeCustomer` (`:207-208`) refuses `reopen_first`
  only when the bill is unpaid and not admitted; when admitted it calls
  `refuseUnansweredCopiedBill(tx, [workingOrderId])` and goes on. The doc comments at `:60-64`,
  `:111-115` and `:189-198` say so. About +20 lines.
- `packages/core/src/record-customer-reissue.ts`: delete the settlement read and refusal
  (`:208-212`) and the `saleSettlements` import; "a paid full invoice" (`:66`) and "one not paid
  yet" (`:165`) go from the doc comments. `packages/core/src/record-reissue.ts:39`: `"unpaid"` leaves
  `ReissueRefusal`. About −8.
- `apps/server/src/bill-balance.ts` (P28): `reissued` (`:105-106`, `:298`) becomes `reissuedTo`,
  the link's new invoice's legal name and tax number (its readers in the till take
  `reissuedTo !== undefined` where they read `reissued`). About +4.
- Till: `apps/till/src/api/find-bill-api.ts:87-89`: the collection bill gains `invoiceSaleId`, set
  at `till-app.ts:5446-5447` from `row.saleId` when `row.invoiceType === "F1"`.
  `widgets/find-bill-dialog.ts`: the actions block (`:408-439`) also holds
  `till-receipt-customer-change` for `invoiceSaleId`; the dialog catches its `customer-change-open`
  and closes with `#back({ customerChange: detail })`; `FindBillCloseDetail` (`:36`) gains
  `{ customerChange: CustomerChangeOpen }`. `customer-change-flow.ts`: `startOver(open, opened)`
  awaits the given opening, then `start(open)`, and holds the read and its cache for Pay.
  `till-app.ts`: the `find-bill-close` handler (`:15157-15163`) passes a `customerChange` detail to
  `startOver` with `#openHistoricalReceipt`; `#onPayChooseInvoice` (`:7569-7577`) gains the branch
  for a printed full invoice the read offers, `#requestLeave(() => startOver(open,
  #openReceiptFromPay(open, saleId, false)))`; Pay's line takes `{ name: view.customer.legalName,
  delivery: null, receiptAllowed: false }`. `till-app.ts` is 15,791 of its 15,835 cap
  (`scripts/product-file-size-limits.json:34`); these add about +12. `state/pay-invoice-choice.ts:126-131`:
  a printed bill whose held invoice is a full invoice answers its `balance.saleId` as
  `invoiceSaleId`. `state/deferred-close.ts` (P28): `deferredView` (`:286-297`) and
  `counterDeferredOffered` (`:95-117`) carry the balance's `reissuedTo`. `screens/cancel-credit.ts:86`:
  `bill.reissuedTo ?? bill.recipient?.legalName ?? null`. `state/customer-change-words.ts:10` and
  `i18n/strings.ts:339-340`, `:3337-3338`: `not_fully_paid` deleted. `widgets/bill-pay-dialog.ts`
  (2,499 of 2,500) is not touched.
- Guides, one sentence each, after the Change customer paragraph (English
  `apps/server/src/guide/en/table-service.md:214`, Spanish `apps/server/src/guide/es/table-service.md:228-236`),
  as the table below says.

**Words** (rule 4: each refusal says only what failed):

| Key | English | Spanish | Change |
| --- | --- | --- | --- |
| `customer_change.not_fully_paid` | (deleted) | (deleted) | nothing produces `unpaid` (P24) |
| `customer_change.reopen_first` — **for the owner** | This bill is not paid yet and can still be reopened, so its customer cannot be changed. | Esta cuenta aún no está pagada y todavía se puede reabrir, así que no se puede cambiar su cliente. | replaces Task 20b's "This bill is not paid yet, so its customer cannot be changed.", which is untrue beside the unpaid Counter bills Task 21 changes. It names what stops the change (the bill can still be reopened) and stays true after A1914, when a bill left unpaid gets it |
| `copied_bill.unanswered` | This bill came from the copy this box started from, and “Has this table paid?” has not been answered yet. | Esta cuenta viene de la copia con la que arrancó este servidor y todavía no tiene respuesta a «¿Ha pagado esta mesa?». | unchanged (`apps/till/src/i18n/codes.ts:177-180`); newly reached from Change customer, through `codeMessage` |
| guide | An unpaid invoice whose bill was moved to the Counter can go to another customer too: choose **Change customer** in the window **Find a bill** opens for that bill, or **Change** beside the full invoice on **Pay**. The bill is then paid as usual. | Una factura aún sin cobrar cuya cuenta pasó al mostrador también puede pasar a otro cliente: elige **Cambiar cliente** en la ventana que **Buscar cuenta** abre para esa cuenta, o **Cambiar** junto a la factura completa en **Cobrar**. La cuenta se cobra después como siempre. | new sentence |

**Tests that change** (named in the PR's "Changed test checks"):
`packages/core/src/record-customer-reissue.test.ts:410-416`, "refuses an F1 not paid yet with
nothing written", becomes the admission below; `apps/till/src/state/customer-change-words.test.ts:43-46`
(the English `reason: "unpaid"` case) and `:105` (its key row) go; no `codes.test.ts` row pins
`customer_change.reopen_first`'s words (run: `rg -n "reopen_first" apps/till/src/i18n/codes.test.ts`
finds nothing). **Unchanged,
and the controls for P22:** core's tests can no longer guard P22 once `unpaid` leaves core (P24), so
the route's tests are its controls: `apps/server/src/customer-change.test.ts:273-274` (a table's
printed unpaid invoice is not offered), `:790-808` (it is refused `reopen_first`, nothing written)
and `apps/server/src/customer-change-reissue.test.ts:622-635` (the same refusal for a move, nothing
written). They fail if the new check admits a bill Reopen bill can reopen.

- [ ] **Step 1: failing tests** (each property has one owner; the assertion that fails if the
  behaviour is deleted is named):
  - `packages/core/src/record-customer-reissue.test.ts`: "moves an F1 not paid yet, writing no
    settlement": the credit and the new invoice are written, and no `sale_settlements` or `tenders`
    row exists for any of the three. Fails if `unpaid` comes back.
  - New `apps/server/src/customer-change-unpaid.test.ts`, on `customer-change.test.ts`'s setup
    (`seatedWith`, `fixture.chooseFullInvoice`, `printed`, `printBill`, `observedMoveBillBody`, the
    unpaid departure route):
    - (1) The worked example on a Counter bill (case A's move): the read offers it; the move answers
      `reissued`; the bill's balance owes €37.00 and names Lighthouse in `reissuedTo`; €37.00 in
      cash settles the old invoice with one tender, and the credit and the new invoice hold none.
      Fails if either gate comes back, or if the money lands anywhere but the old invoice.
    - (2) The correction before payment, on the same kind of bill: the money effect is seeded
      through `recordCorrection` directly, as `testing/order-venue.ts`'s `credit` does, not through
      the Fiscal filing page's remedy route. After a −€5.50 corrective on the new invoice the
      balance owes €31.50, €37.00 is refused `bill.allocation_changed`, and €31.50 settles the old
      invoice. Task 14's `correctives-of.test.ts` owns the sum; this case owns the payment route
      using it for a moved, unpaid bill.
    - (3) Control for P27: a printed full invoice whose guests left without paying is refused
      `customer_change.reopen_first`, with no sale written, and the read does not offer it. Fails
      if Task 21 admits bills left unpaid once A1914 is in; it would fail before A1914, which is why
      Task 21 waits for it.
  - `apps/server/src/copied-bill-mark.refusals.test.ts`: a printed full invoice moved to the
    Counter, marked with the file's `mark` (`:64`), is refused `copied_bill.unanswered` by Change
    customer, with no sale written. Fails if the check is deleted.
  - Till: `widgets/find-bill-dialog.test.ts`: a collection bill with `invoiceSaleId` whose read
    offers draws the Change customer row, and pressing it closes with `{ customerChange }`. Control:
    a read that does not offer draws no row. `state/pay-invoice-choice.test.ts`: a printed bill
    holding a full invoice answers its sale id; a printed receipt still answers `receiptSaleId`
    (existing control). `customer-change-flow.test.ts`: `startOver` awaits the opening, then shows
    the screen. `till-app-customer-change.test.ts`, at the `till-app` level so deleting the wiring
    fails them: the collection window's row opens the invoice (the ticket shows FF/50) and then the
    screen, and Back from the invoice returns to Find a bill; Pay's Change on a Counter bill opens
    the invoice through `#openReceiptFromPay` (the ticket shows FF/50, which fails if Pay calls
    `#openHistoricalReceipt` alone) and then the screen, and Back from the invoice returns to the
    Counter. `state/deferred-close.test.ts` (P28): a Counter balance carrying `reissuedTo` gives the
    pay-later sheet Lighthouse, and one without gives the bill's own customer (control). Beside
    plan 3's `reissuedTo` case (`apps/till/src/till-app-parties-closing.test.ts`): the Nothing was
    served dialog of a bill whose party read carries `recipient` Harbour and `reissuedTo` Lighthouse
    names Lighthouse. Fails if the order at `cancel-credit.ts:86` goes back.
- [ ] **Step 2:** run them: `pnpm --filter @waitron/core exec vitest run src/record-customer-reissue.test.ts`,
  in `apps/server` `pnpm exec vitest run src/customer-change-unpaid.test.ts src/copied-bill-mark.refusals.test.ts --reporter=default`,
  and the till files; FAIL, each for the reason named.
- [ ] **Step 3:** implement as **Files** says.
- [ ] **Step 4:** PASS, plus `customer-change.test.ts`, `customer-change-reissue.test.ts`,
  `split-after-print.test.ts`, `cancel-unserved.test.ts`, `owed-receipts.test.ts`,
  `deferred-close.test.ts`, `guide-content.test.ts`, `scripts/guide-links.test.ts`,
  `scripts/corrective-sums.test.ts` (root project), and, unedited,
  `packages/fiscal-verifactu/src/inmutabilidad.test.ts` and the golden huella files
  (`sale-amount.huella.test.ts`, `correction-amount.huella.test.ts`,
  `money-conversion.huella.test.ts`). Nothing touches `computeHuella`, chaining, numbering or the
  append-only triggers.
- [ ] **Step 5:** pictures at 390 × 844, light and dark, English and Spanish, and 1280 × 800: the
  collection window with the row (a Counter bill on a phone), the Counter's Pay with the full
  invoice line, the screen over the invoice, the end line on the invoice, the pay-later sheet naming
  the new customer. In the PR, never committed. Commit.

**Size, re-checked after the revision:** about +85 and −15 production lines (server +24 with P28's
balance field; core −8; till about +55 and −6, P28's sheet included; guides +4) and about +420 test
lines (server about +220 with the left-unpaid control; core ±15; till about +185 with P28's case).
A1914 changes none of it: it moves the left-unpaid case to Reopen bill, and Task 21's case (1)
moves to a Counter bill of the same size. Below P15's 180 and 550: the server already settles the
old invoice and counts the new invoice's correctives (case B), and the till reuses the tile element
and Pay's line. One pull request, one implementer, about 55 to 75 tool calls; no split.

**Leaves (PR 8b):** a full invoice not yet paid goes to another customer wherever Reopen bill cannot
reopen its bill (after A1914, a bill on the Counter); elsewhere Reopen bill is the way, and Change
customer still refuses with words that say only what failed. Nothing goes to
`docs/backlog/fiscal.md`.

---

## True size

| PR | Tasks | By file (production / test) | Expect | Generated |
| --- | --- | --- | --- | --- |
| PR 0 (library) | 0 | 130 / 360 | 390 / 1,050 | none |
| PR 1a / 1b | 1–3 / 4–5 | 100 / 180; 70 / 150 | 300 / 440; 210 / 360 | 1a: core's starting migration, about 20 |
| PR 2 | 6–8 | 120 / 340 | 360 / 980 | none |
| PR 3 | 9–10a | 90 / 200 | 270 / 600 | none |
| PR 4 | 11, 12, 10b | 120 / 240 | 360 / 580 | none |
| PR 5a / 5b | 13 / 14 | 110 / 120; 130 / 260 | 330 / 290; 390 / 620 | core's starting migration, about 40 |
| PR 6 | 15–17 | 160 / 210 | 480 / 780 | none |
| PR 7 | 18 | 60 / 140 | 180 / 340 | none |
| PR 8 (and Task 0b, library) | 19, 20a, 20b | 70 / 320, before the watcher's cuts to Tasks 19, 20a and 20b (Task 0b: 30 / 40) | 210 / 800, less about half of Task 20b's tests (Task 0b: 90 / 120) | none |
| PR 8b | 21 | 85 / 420 (Task 21's estimate) | 255 / 1,050 | none |

About **3,100 production and 5,950 test lines**, plus the library's and Task 21's. Tasks of 50 to 80 tool calls; an
implementer passing 150 stops at a passing point, commits and hands over.

**Order.** Part A: PR 0 (part A's cases), PRs 1a and 1b, PR 2, PR 3 (after O5a and O5b). Part B:
PR 4 (after plan 1's PRs 1, 2, 4 and PR 0's part B cases), 5a, 5b (after plan 3's PRs 2, 3, 4a, 4b),
6 (after O5a-0), 7 (after CORRECT-FULL-INVOICE PR 4b/5), 8 (after PR 7; Task 0b before Task 20a, then 20a, then 20b), 8b (Task 21, after PR 8 and A1914). Each leaves
`main` green and working, as its "Leaves" says. Full path with two Codex run-it reviews: PRs 1a, 1b, 2, 3,
4, 5a, 5b, 7, 8, 8b; light path: PR 0 (and Task 0b), 6. Every PR keeps the fresh plan-vs-spec read and the Codex seat. The
owner lands each.

## What this plan does not do

- A customer change on an invoice AEAT refused for its customer block (A1089, `docs/backlog.md:215`);
  PR 5's route could serve it later.
- Cancel or Reopen of a bill whose receipt plan 3 swapped for a full invoice: refused as plan 3's N9 says.
- Several invoices onto one customer change; one invoice split between customers without reopening.
- An annulment for a full invoice (P2 keeps the corrective).
- Changing the R4 replacement switch (`FULL_INVOICE_REPLACEMENT_ON`, `put-right.ts:24-29`).

## Docs that change with it

CORRECT-FULL-INVOICE's design §7, first and fourth bullets, and its plan's "What this plan does not do"
first bullet get a dated pointer to this plan (PR 2 and PR 5a). `docs/backlog/fiscal.md` loses any
entry PR 2 or PR 6 finishes.
