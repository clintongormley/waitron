# A980 · Staff actions in a personal data download

## Reuse search

`rg -n 'readHistory|personalDataServerParts|byTime' apps/server/src` found
`personal-data-workforce-decisions.ts`. Follow its enabled-module check. After the initial lock
and before rechecking access (`personal-data-export-api.ts:90–105`), use `readHistory` on
payments, refunds and adjustments separately. Yield every 100 source rows even for sparse
matches to limit each read turn (S2c decision 4).

`rg -n 'creditedTo|credited_to' packages/db/src/schema packages/adjustments/src` led to
`packages/db/src/schema/adjustments/adjustments.ts:114–117`. Only requester and approver
have person indexes. Separate credits preserve the no-scan test for `adjustments.json`
and keep dish names and reasons private for someone who only received credit.

Keep the paged reads separate from `packages/payments/src/personal-data.ts`, which reads
holds in one locked turn. The separate credits file follows the adjustments module's presence and
keeps the paged credit read independent of the indexed request and approval read.
Correction, 20 December: Adjustments is mandatory in this build
(`packages/composition/src/modules.ts:380–383`). The absent-module test supplies a reduced
module list. Only Payments has a switch of the two.

## Finish line

The watcher specified “Order numbers, amounts and times only, never invoice numbers” in
Lane D’s queue, A980-WHO-DID-WHAT (20 December, 01:57), with measurement or separate read turns.

Under [revision 2, s12 and O5](../specs/2026-10-22-a980-data-protection-design.md) (22 October
answers), staff can see payments they requested or resolved, refunds they authorised or confirmed, orders
they last parked and adjusted dishes credited to them. An authorised admin gets the same copy.
New rows give only order number, applicable amounts, time and resolution or refund outcome. No invoice numbers, internal IDs,
notes, card details, fiscal reads, schema, permission or screen changes. No pictures.
One PR of about **175 production lines, 290 test lines and 35 guide/backlog lines**.

## Tests first, by layer

Paths below start at `apps/server/src/` unless given from the root. For each behaviour run
`pnpm exec vitest run src/<file>.test.ts --reporter=default` in its package. Watch the named
case fail on missing data or wording, implement just that change, then rerun the file green.

- [ ] **Payment reads.** In new `personal-data-order-actions.test.ts`, “keeps each person's
  payment roles separate” uses `useVenueDb`, prepares the export, then inserts rows before
  building. Assert exact arrays for split and overlapping roles, different requested and
  captured amounts, a null actor, failed and successful resolutions and refunds. In new
  `personal-data-order-actions.ts`, register through `personalDataServerParts` in
  `personal-data-export-api.ts`. Page payments once. In `payment-actions.json`, filter
  `requests` by `payments.requested_by` (`requestedAmount ?? amount`, `createdAt`) and
  `resolutions` by `payments.resolved_by` (`amount`, `resolvedAt`). For `refunds`
  use the import from `bill-payment-settlement.ts` (`@waitron/payments/src/schema/payment-refunds.js`), then
  filter `payment_refunds.authorized_by`, take the refund's own amount and creation time
  and join through `paymentId` to the payment. Join orders by `workingOrderId`. Sort each
  list with `byTime` before projecting `order, amount, at` plus resolution `outcome` or refund `state` using `centsToDecimal`.
- [ ] **Credit reads.** Same new pair, “keeps credit when the dish is gone” checks
  `adjustments.credited_to` independently of requester, approver and guest attribution.
  Write `adjustment-credits.json` entries from the adjustment and order alone. Assert
  `order, listValue, takenOff, at` from order number, nominal value, reduction and creation
  time with distinct amounts. Test each module absent independently and omit empty files.
  Remove the stale credit comment in `packages/adjustments/src/personal-data.ts`.
- [ ] **Counter.** In `personal-data-service-actions.test.ts`, “lists an order only for
  whoever parked it last” changes who parked it and when, keeping the first person's allergy answer.
  Extend the existing orders read in `personal-data-service-actions.ts`. Filter roles separately.
  Add `parkedOrders` to `service-actions.json` with only order number and `parkedAt` as `at`
  for `working_orders.parked_by`, regardless of current order status.
- [ ] **Coverage.** Move those five columns from `NOT_YET` to `READ` in
  `packages/{payments,adjustments}/src/personal-data.coverage.test.ts` and
  `personal-data-actions.coverage.test.ts`. Include `credited_to` in adjustments and
  `requested_by, resolved_by, amount, requested_amount, created_at, resolved_at` in payments.
  Keep the existing actor check for refunds without adding a field inventory. Point the guards
  to the order and service action tests. Run all three
  classification suites and both packages' existing `src/personal-data.test.ts` files.
- [ ] **ZIP and wording.** Extend the primary-mode case in `boot.personal-data-export.test.ts`
  for matching self/admin payment files, README listing and colleague omission.
  In `i18n/personal-data-readme.test.ts`, “describes payments, credits and the last park” checks
  English and Spanish. Update `i18n/personal-data-readme.ts` and
  `guide/{en,es}/{staff,data-protection}.md`. Explain that only the latest park survives.
  The refund list includes people who confirmed a refund as well as those who authorised it
  (`payments-resolution-routes.ts:155–160`, `tender-refund-sends.ts:319–328`). Resolutions
  show captured or failed. A dish can appear in both staff-actions.json and adjustment-credits.json. A payment or refund can appear in both
  `actions.json` and `payment-actions.json`, so counting both can double count it.
  Run `i18n/personal-data-readme.test.ts`, `personal-data-readme.test.ts` (both files need
  English and Spanish entries), `personal-data-export-api.*.test.ts` and `guide-content.test.ts`. Remove only the five covered gaps from [A980](../../backlog/data-protection.md).
