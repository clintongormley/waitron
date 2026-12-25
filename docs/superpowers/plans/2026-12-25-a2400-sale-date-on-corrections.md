# A2400: a correction by differences carries the sale's day

Status: built 2026-12-25; cleared by the watcher, with the venue reset, the same day at 19:25. Fiscal: the owner lands it. The prototype (made on 5bee650af3) and output files named below are in lane L's campaign folder, not in this repository.

**As built (2026-12-25):** the workbook's note also changed, in all five languages: it no longer says "by substitution". At the watcher's request, a record the monthly check against AEAT cannot place is now listed as not checked instead of stopping that month, and none of our records is taken for missing in a month that has one (`reconcile.ts`, `reconcile-sweep.ts`, `reconcile-runtime.ts`). Questions 1 and 2 were answered yes: runs 51833037698 and 51851507755.

A correction "by differences" (AEAT's type "I") states only the change, for example minus 25.95. One "by substitution" ("S") states the new figures. Today only "S" tells AEAT the day the sale happened (`FechaOperacion`). After this change "I" does too, when it is issued on a later day than the sale.

**Example.** A receipt of 25.95 (23.59 + 2.36 VAT at 10%), Wednesday 30 September, 22:00. On 1 October the guest gets all of it back: R/1, R5 "I", −25.95.

| | Today | After |
| --- | --- | --- |
| Filed with AEAT | no operation date | `30-09-2026` |
| Printed and emailed | nothing | "Fecha de la operación  30 sept 2026" |
| VAT, third quarter / fourth quarter | 2.36 / 0.00 | the same |
| Corrections report, fourth quarter | −23.59 / −2.36, belongs to the third | the same |

## Reuse search

Searched inside the worktree with `git grep`: `supplyDay|supply_day`, `operationDate|fechaOperacion|FechaOperacion`, `saleDay`, `restatesSaleId is null`, `recordCorrection(`, `sales_supply_day_ck`.

| Found | Decision |
| --- | --- |
| `sales.supply_day`, and the day `recordCorrection` already works out for "S" (`packages/core/src/record-correction.ts:553`) | Extended: the "S only" condition goes |
| `fechaOperacionFor` (`packages/fiscal-verifactu/src/backend.ts`) | Used as it is |
| `verifactu_records.fecha_operacion`, and its reader `fromRegistroRow` | Used as they are |
| `saleDayOf` (`packages/orders-sales/src/invoice-typing.ts:95`) and the `saleDate` label | Used as they are |
| `saleVatDay` in the accountant's workbook | Used, with one condition changed |
| A new column or helper | Not needed |

**Current design:** the "Fecha de la operación" row on receipts and A4 invoices, as built; "S" corrections already print it. **Pieces used:** that row and its label. No new words.

## Why, in AEAT's words

[AEAT's questions page](https://sede.agenciatributaria.gob.es/Sede/iva/sistemas-informaticos-facturacion-verifactu/preguntas-frecuentes/procedimientos-facturacion.html), downloaded 2026-12-25: «¿Qué fecha de operación debe hacerse constar en una factura rectificativa? La fecha de realización de la operación correspondiente a la factura original que se está rectificando.» It makes no exception for "I". AEAT's test service accepted all 13 records of run 51798965286.

## Which day is used

The corrected sale's own stored day, or else its issue day. It is written only when earlier than the correction's issue day. Run in the prototype (`output-prototype.txt`; today's behaviour is in `output-today.txt`):

| Case | Day filed |
| --- | --- |
| Refunded in full the next day | the receipt's issue day |
| 10.00 back as "S", then the last 15.95 as "I": names R/1 | the receipt's day, not R/1's |
| Refused by AEAT and issued again on 5 October | the receipt's day |
| Refused receipt replaced with its real day, then refunded | the replacement's real day |
| Sale that already has an earlier day (seeded; an advance or an invoice issued late stores one) | that earlier day |
| Full invoice (R1 "I"), shown on A4 | the invoice's day |
| Sold 23:50, refunded 00:10 | the day before: calendar day, not working day |
| Refunded the same day | none; nothing changes |

- **One same-day case does change.** If the receipt itself carries an earlier day, a refund on the receipt's issue day now carries that earlier day too.
- **A sale from before this change** works, because its stored row is read.
- **A sale dated later than its correction** (a clock that was wrong) writes no date.

## Places that write or refuse it

1. `packages/core/src/record-correction.ts:553`, `:585`, `:633`: stores and passes the day only for "S". Now for both.
2. `packages/fiscal-verifactu/src/backend.ts:740`: drops the day unless "S" or a replacement. Now keeps it.
3. `packages/fiscal-verifactu/src/registro-row.ts:142`: refuses it on "I". Now accepts it on R1, R4 and R5; R2, R3 and F3 stay refused.
4. `packages/db/src/schema/sales.ts`: database rule `sales_supply_day_ck` refuses the row. With "I" allowed it would forbid nothing, so it is removed.

Every product caller goes through `recordCorrection`, so refunds, reopened bills, partial corrections, refused corrections and a move to another customer all follow.

## Who reads the stored day

| Reader | Effect |
| --- | --- |
| Receipt paper, A4, email | Now show the day. They should: "S" already does, the invoicing rules (RD 1619/2012 art. 6.1.i, per our 27 October research) ask for it, and paper then matches the record |
| Tax office list and CSV | Operation column and date filter now find "I" under the sale's day |
| **Accountant's workbook** (`apps/server/src/accountant-export.ts:582`) | **Must be edited.** Otherwise the refund moves into the sale's month. After the edit it stays in its own month, with the sale's date beside it |
| VAT return, modelo 303, corrections report | Must not change. All 48 output lines identical before and after |
| Issuing a refused correction again | Carries the sale's day (run) |
| Restore and handover checks | Rebuild the record from its row, date included. Covered by the `fiscal-verifactu` suite; no real restore or handover was run |
| Looking a record up at AEAT (`imputationMonth`) | Will ask under the sale's month (read, not run) |

**Fingerprint.** The date is not part of it. `write-path.e2e.test.ts` (golden values) and `inmutabilidad.test.ts`: 20 passed, both files unedited. In `correction-form.test.ts` the filed text gains only the `FechaOperacion` element; the fingerprint is the same.

## Tasks

**1. Database, core and filing.** Files: numbers 1 to 4 above, plus comments in `packages/fiscal/src/backend.ts` and `schema/verifactu-records.ts`. Rebuild the starting database with `pnpm --filter @waitron/db db:generate`; do not copy the prototype's generated files. Failing tests first:
- `record-correction.test.ts`: "stores and files the receipt's day, $name, on a later correction by differences and on the one issued again for it" (two cases)
- `record-payload-admission.test.ts`: "stores the operation date of an %s by differences" (R1, R4, R5)
- `registro-row.roundtrip.test.ts`: "round-trips an R1 by differences with its operation date"
- `sales.test.ts`: "stores a supply day on a corrective by differences"

Also add "stores and files no day of operation on a correction by differences issued the same day". It passes today and guards the same-day case.

**2. Workbook, lists and paper.** Failing tests first:
- `accountant-export.test.ts`: "lists a correction by differences under its own issue day, with the earlier sale day it files beside it"
- `tax-office-list.kinds.e2e.test.ts`: "finds each correction of yesterday's receipt, restating it or by differences, by yesterday's operation date"

**3. Documents.** Dated notes, not rewrites, in:
- `docs/backlog/fiscal.md` (about `:1683`)
- `docs/superpowers/plans/2026-11-15-later-sale-date.md:46`
- `docs/compliance/2026-11-19-adviser-meeting.md`, both languages: point (b) at `:797` names only substitutions, and the FR/3 examples at `:396`, `:446`, `:749` and `:799` give no operation date

**Commands**, one at a time: `pnpm exec vitest run --maxWorkers=2 <files>` in each package; at the root, `scripts/schema-constraints.test.ts` and the starting-migration and trigger guards. Then typecheck `core`, `db`, `fiscal`, `fiscal-verifactu` and `server`.

## Existing assertions that change

| Where | Before | After |
| --- | --- | --- |
| `packages/db/src/schema/sales.test.ts:1098` | refuses the day on "I" | stores it |
| same, `:1212` | also refuses it on "I" | that half goes |
| `scripts/schema-constraints.test.ts:861` | lists `sales_supply_day_ck` | removed |
| `record-payload-admission.test.ts:119`, `:142` | R5 "I" and R4 "I" refused | R2 "I" and R3 "I" refused instead |
| `registro-row.roundtrip.test.ts:169` | R1 "I" refused | stored and read back |
| `correction-form.test.ts:212` | no `FechaOperacion` | `01-03-2026` |
| `tax-office-list.kinds.e2e.test.ts:383`, `:511-525` | `null`; found under 2 March | `2026-03-01`; found under 1 March |
| `apps/server/src/receipt-issuer.test.ts:536` | no `saleDay` | `2026-10-14` |
| same, `:611` | title ends "nor on its corrective" | drop that part; its hand-made row shows nothing about real corrections. Not in the prototype |
| `packages/core/test/seeded-corrections.ts:28` (helper) | blanks the day | keeps it |

## Evidence

- **New tests against today's code:** all of the "failing tests first" above fail. The same-day guard and the edited constraint list pass, as expected.
- **Undoing one line at a time:** undoing the workbook line fails 2 tests, the `backend.ts` condition 1, the "only when earlier" check 24, and the sale's own stored day 1.
- **Wider runs with the prototype:** `core` 994 passed. `fiscal-verifactu` 6,163 passed, and its 4 failures were assertions in the table above. `reporting` 438 passed. In `apps/server`, 463 files touching corrections were run; the one failure was the workbook moving, fixed by the edit.

## Size

Product: 20 lines added and 36 removed, comments included, plus 4 generated lines added. That is the top of the expected 10 to 20. Tests: 115 added, 43 removed. The ranges below count added lines.

```
Land-check:
product: 15-30
tests: 100-140
files:
- packages/core/src/record-correction*.ts
- packages/core/test/seeded-corrections.ts
- packages/db/src/schema/sales*.ts
- packages/db/drizzle/**
- packages/fiscal/src/backend.ts
- packages/fiscal-verifactu/src/backend.ts
- packages/fiscal-verifactu/src/registro-row*.ts
- packages/fiscal-verifactu/src/record-payload-admission.test.ts
- packages/fiscal-verifactu/src/correction-form.test.ts
- packages/fiscal-verifactu/src/schema/verifactu-records.ts
- apps/server/src/accountant-export*.ts
- apps/server/src/tax-office-list.kinds.e2e.test.ts
- apps/server/src/receipt-issuer.test.ts
- scripts/migration-baseline-epoch.json
- scripts/schema-constraints.test.ts
- docs/backlog/fiscal.md
- docs/compliance/2026-11-19-adviser-meeting.md
- docs/superpowers/plans/2026-11-15-later-sale-date.md
```

## Questions

1. **May this change reset the test venues?** Removing the database rule means a new starting database, so existing test venues must be set up again.
   - **A, recommended and prototyped:** yes. Store the day on the sale, as "S" does. The PR title starts "Reset test venues: FISCAL:" and it waits its turn in the watcher's queue of database changes.
   - **B, not prototyped:** no reset. Paper, the tax office list and the workbook would each work the day out from the corrected sale. That is about 30 lines (an estimate), with the same rule in several places, so paper could come to differ from the record.
   - Filing the day without storing it or working it out is ruled out: paper would then disagree with what AEAT holds.
2. **One more AEAT test run before the owner sees the PR?** Recommended: yes. The run had no receipt that was never corrected and then refunded in full in one step, which is the commonest case. The same run should look up one dated "I" under the sale's month, since only sending has been tried.
3. **Does lane P need to look at the paper?** Recommended: one picture of a refund receipt. The row is existing, but it now appears on more papers.

## Not run

- Typecheck, lint and format check on the prototype. The command holding them was refused by this session's permissions, so they were not tried again. The builder must run them.
- The remaining `apps/server` test files (about 1,300), and the till, Dashboard and browser suites.
- A picture of the printed or A4 page; their text was checked.
- An old venue starting on the new database, a real restore or handover holding such a row, and option B.
- The missing AEAT case and the lookup in question 2.
- `main` has moved since 5bee650af3. The builder starts from current `main`.
