# A2485: the old box's return completes when both boxes cancelled the same receipt

**Asked by** the watcher, 28 December 2026, 00:11 and 00:14 (lane I's `questions.md`; A2485 in lane A's queue): build the cure lane L tried. No owner approval is recorded; the owner lands it. Lane L reads the branch before the push.

**Example.** Receipt A/1 (25.00) is printed, not paid, when an emergency switch happens. Both boxes cancel it, then the old box sells A/3 (5.00). Today the old box's return stops at its cancellation for good, so A/3 may never reach the tax agency and is never in the reports. Afterwards each box keeps its own cancellation, the return completes, and A/3 is filed and reported.

## Reuse search

Searched `packages/fiscal-verifactu/src`, `packages/core`, `packages/reporting` and `apps/server/src` for `anulacion`, `sale_voids`, `verifactu_records_identidad_uq` and `return_record_clash`. Used: the return (`handover-return.ts`), `taken-over-box.ts` (gains the monthly comparison), `cancel-bill.ts`, `split-after-print-fixture.ts`, and `activatedTakeover` in `return-records.real.test.ts`. The index follows `incidents_open_dedup` (`packages/db/src/schema/incidents.ts:67`). Not used: skipping only the clashing record, because a box's chain must have no gaps. Not a screen change.

## What changes

1. The unique index `verifactu_records_identidad_uq` also counts the box, for cancellations only.
2. The clash check in `storeBatch` follows the same rule.
3. The sale is already marked cancelled on the new box, so the old box's own mark is dropped, only when the database refuses it because the sale already has a mark, and a cancellation record of
   that sale from a box other than the sender is held. This also answers "complete" for a mark whose
   own cancellation record never arrives; one transaction writes both (`record-void.ts:85-102`), and a
   clash on the record still stops the return.

**Two differences from lane L's patch, found by running it:**

- **Its rule for point 3 misses a common case.** It looks for the old box's cancellation in the same batch as the mark. The mark travels with the receipt's first record, and a batch holds at most 100 rows. With 22 paid sales between A/1 and its cancellation, the return never completed. The rule above completes, and is shorter.
- **`handover-return.ts` is at its 1,000-line limit**, so the patch fails `product-file-size.test.ts`. Move `correctionsAfterTargets`, unchanged, to `returned-issues.ts`: 972 lines are left.

**Starting database.** Take the turn from the watcher, then `pnpm --filter @waitron/server migration-baseline rebuild --set fiscal-verifactu`. It resets every venue; the pull request's first line says so. #7529 changes the same date file (`scripts/migration-baseline-epoch.json`): whichever lands second takes main's copy and rebuilds. #7573 changes `handover-return.ts` too. One line at the index: from go-live, a change that rebuilds this table takes the index out first, as at `incidents_open_dedup`.

## Tests (at most 200 lines, each seen failing first)

- [ ] **`handover-return.test.ts`, about 65 lines.** Both cancel, with 22 paid sales between the receipt and the old box's cancellation, so two batches. Every batch answers `{ complete: true }`, twice; two cancellation records and one mark are held. Without the cure: `fiscal.return_record_clash`; with lane L's rule: `{ complete: false }`. **An earlier box's cancellation passed on** by a second box to a third that cancelled too is stored as well. **Control, new because no case covers it:** the old box sends a second cancellation of its own at its next chain place, and still gets `fiscal.return_record_clash`. It fails if the clash check ignores cancellations altogether (run).
- [ ] **`old-box-sold.test.ts`, about 75 lines.** Through the till's real Cancel: old box had filed its cancellation, so the agency gets the issuing box's first; was offline, so it gets the new box's first. `returnedTo` gives `[true]`, A/3 is accepted, its 5.00 is in the day's figures, and the accountant's list shows A/3 and one cancellation of A/1. After the last filing, the monthly comparison with the stand-in agency, run with the new box's own scope, checks all 5 records and reports no conflict, and there is no alert.
- [ ] **`return-records.real.test.ts`, about 55 lines.** The signed route answers 200 for invoices and working hours, the state is `return_complete`, no stop alert. Without the cure: 409.

Run **unedited**: the cases at `handover-return.test.ts:1529` and `:1564`, `schema-constraints`, `append-only-triggers`, `behavioural-triggers`, `starting-migrations`, `product-file-size`, `inmutabilidad`, `write-path.e2e`, `sale-read-plans`, `returned-invoices`, `handover-two-boxes`. All passed on a trial build. **Edited, found by the review:** `record-replacement-storage` named the index by its four columns; SQLite reports an index over an expression by its name, so the test now expects the name.

## Other readers of cancellations

- Most only ask whether one exists (read). Reports and the accountant's and tax office lists read the sale's mark, which stays single.
- The monthly comparison with the agency reported nothing wrong, and a copied database holding both passed the chain check (run). A full restore was not run.
- `record-remedy.ts:156` takes whichever cancellation comes first. **Left alone:** it matters only when one was set aside because the agency refused the receipt, and the new box cannot cancel a receipt the agency refused or has not answered (`backend.ts:206` and `:595`). The one route left, a correction made on the new box and refused after both cancelled, is too unlikely to widen this item.

## Documents, same pull request

`docs/backlog/fiscal.md:1233`: delete "both cancel it (A2485);". `docs/backlog/replication-cloud.md:838` (A1342-3): a dated note that a second box's cancellation is no longer a record clash, with the open points below. `conventions-data.md` and the guides do not state the old rule.

## What stays open (also in the pull request)

- The old box's reason, and who cancelled there, are not kept on the new box.
- Both boxes correcting the same refused record still stops the return.
- The agency's test service accepted a second cancellation from another installation in both orders: "Correcto", no error code, and its look-up then showed the invoice as "Anulado" with the second cancellation's fingerprint (28 December 2026, runs 52191901733 and 52195356154; `docs/compliance/verifactu-findings.md`, section 20). Were it ever to refuse one, 3001 would open one filing case and one alert that no button puts right (`put-right.ts:57`, read), with A/3 still filed; 3000 (duplicate) would record a conflict (`drain.ts:1470`, `:1963`) and, on the new box's own cancellation, stop the new box selling (`sif.allocation_invalid`, run by the plan's reader), as it can on main today without a return. Neither came.
- Three refusals in a row with the same code, future dates aside, would hold the records behind them, with one tried every hour (`drain.ts:73`, today's rule; read).

Land-check:
product: 50-90
tests: 120-200
files:
- packages/fiscal-verifactu/src/handover-return.ts
- packages/fiscal-verifactu/src/returned-issues.ts
- packages/fiscal-verifactu/src/schema/verifactu-records.ts
- packages/fiscal-verifactu/src/reconcile.ts
- packages/fiscal-verifactu/src/record-replacement-storage.test.ts
- packages/fiscal-verifactu/src/verify.test.ts
- packages/fiscal-verifactu/src/drain.test.ts
- packages/fiscal-verifactu/drizzle/*
- scripts/migration-baseline-epoch.json
- packages/fiscal-verifactu/src/handover-return.test.ts
- packages/fiscal-verifactu/test/takeover-fixture.ts
- apps/server/src/old-box-sold.test.ts
- apps/server/src/testing/taken-over-box.ts
- apps/server/src/return-records.real.test.ts
- docs/compliance/verifactu-findings.md
- docs/backlog/fiscal.md
- docs/backlog/replication-cloud.md
- docs/superpowers/plans/2026-12-28-a-a2485-double-cancel.md

Of the product lines about 20 are new, 36 moved and 16 generated. The title starts "FISCAL, resets test venues:". The watcher cleared both differences on 28 December, 00:41, if lane L agreed; lane L agreed at 00:48.
