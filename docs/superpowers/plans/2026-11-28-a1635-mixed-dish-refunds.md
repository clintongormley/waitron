# A1635 · Refund portions alongside other dishes

Pick one of three €14.50 burgers alongside a €4.00 drink. Other dishes stay selectable and
Refund starts at €18.50. Once the corrective is issued, the next Refund lists two burgers
at €29.00 and omits the drink. Goodwill keeps all dish counts and shows the remaining balance.
The watcher relayed “The other lines should remain selectable” at 11:52 and “there would only
be 2 burgers on the receipt at that stage” at 17:56 on 28 November. The 16:21 note clears the
per-line allocation, and the 23:22 note clears this plan with the changes below.
[Handheld design §7.12](../specs/2026-11-26-till-handheld-redesign-design.md)

- [ ] **Read what is left.** Lane I writes the shared read used by `apps/server/src/give-back-read.ts`.
  Subtract counts on that invoice's filed `invoice_corrections` from the sold counts and take the
  remaining money from `readCorrectableNow`. A correction without counts changes only money.
  A whole-line refund drops the row as today. After a counted refund, offer only the portions left
  and omit the “Already refunded” note for those counts.
  Lane L's [Task 8a](2026-11-28-substitution-1-correctives.md) imports this read for the corrected
  paper and decides how it shows the €4.50. This PR keeps the filed line quantities as they are.
  Until Lane L's paper lands, a receipt already corrected by differences still prints
  “Beef burger (in part)”. This PR lands when this read passes on receipts and full invoices.

- [ ] **Pick and quote.** In till `widgets/give-back-{lines,draft,dialog}.ts` and
  `api/give-back-types.ts`, keep a count per picked dish, including single dishes. Show the
  quoted cents per row and keep the total editable. In the server's `give-back-plan.ts`,
  reuse `cancelled-lines.ts` and `cancellation-refund-value.ts` for exact default portion
  cents. Weight a lower total by the menu prices of the portions selected. `give-back-plan.ts`
  caps each row at the lesser of the ticked portions' value and its refundable cents. Require
  positive cents per counted row. Refuse a total above the selection and offer **An amount**.
  The €4.50 left on a returned €14.50 burger refunded for €10 is available only under **An amount**.
- [ ] **Send and resume.** In `give-back-press.ts`, `give-back.ts` and till `state/give-back.ts`,
  use the existing quote, replay and refund-the-rest paths. Compare IDs, counts and cents
  by value before releasing money and revalidate at correction open. Add the approved allocation
  of ticked counts and per-line cents, keyed by invoice line, to `invoice_corrections` in
  `packages/db/src/schema/invoice-corrections.ts`. Freeze the new column in
  `invoice_corrections_guard_update` in `packages/db/triggers/core.sql`.
  Same-ID replay returns the saved result and changed input is refused. A fresh-ID rest for
  an unstarted corrective carries its exact allocation and rechecks live balances. Preserve
  the receipt's separate cancellation refund and the full invoice's corrective cancellation links.
- [ ] **Allocate settled money.** In core's `correction-{allocation,history}.ts`, reuse the VAT
  calculation for the supplied cents. Use the saved allocation for Close and filing in
  `invoice-corrections.ts` and for checks in `invoice-correction-{legs,alerts}.ts`. When any money
  is filed, keep the ticked counts and spread the cents paid over rows in proportion to the cents
  approved on each row.

Watch the focused tests fail before building and pass after. In `give-back-read.test.ts`, cover
receipts and full invoices with a burger and drink selected for €18.50, a €10 counted refund
leaving two portions worth €29.00 and €33.50 owed, and €14.50 goodwill leaving three portions.
`give-back.test.ts` exercises the row cap, the €15 mixed split (€11.76 burger and €3.24 drink),
stale quotes moving zero money, replay and exact rest after cancellation. `correction-allocation.test.ts`
covers only the VAT split. `invoice-corrections.test.ts` and `invoice-correction-cards.test.ts`
cover split payments and cancellation links, with one short-payment case for counts and paid
cents. The schema `invoice-corrections.test.ts` pins frozen allocations. Till
`give-back-dialog.test.ts` and `give-back-dialog.unsaved.test.ts` pin mixed picks and draft recovery.

Estimate 400 handwritten production lines including the shared read, 320 test lines and about 80
generated lines from rebuilding core's starting migration. Queue the rebuild behind Lane L's PR 1a
and CORRECT-FULL-INVOICE PR 4b. First PR line says it resets every venue. Run the schema guards and
unedited fiscal `write-path.e2e.test.ts` and `inmutabilidad.test.ts`. Update both table-service
guides and the backlog. Compare 390 px pictures in both languages and themes for Lane P and
the owner. The owner lands the fiscal PR.
