# Overpaid open bills · PR 2 · Plan for approval

At day close, issue the receipt for the table bill’s total and hold the extra for a refund. The
owner answered “y” at 23:09 on 24 November to the five points and said “yes build it, and make
the cash back an assignable permission” at 23:2x (`desk/done/20261124-2247-L-overpaid-open-bills.md`).
Lane F `questions.md` at 06:54 on 1 December asks for “OVERPAID-BILLS PR 2’s one-page plan
(day close: receipt, alert and dating) for Claude’s read and PLAN FOR APPROVAL”.
[Design §§0, 3–4, 7, 10–12 and builder probes](../specs/2026-11-24-overpaid-open-bills-design.md).

PR 1 (#4845) lands first. Both ship in the first version that reaches venues (Lane F 05:47, recorded in the
PR 1 plan). Estimate about 250 added production lines and 250–350 added test lines. Reuse existing
rows, receipt issuance and settlement. No schema, migration, reset, fiscal-chain or golden-test
changes. PR 3 owns card cash-back and its permission and figures. PR 4 owns till and dashboard
screen work, including Find a bill wording, Finish, refund controls, Sales display and guides.

## Tests first, then the smallest changes

1. **Issue once.** In `apps/server/src/close-of-day{,-job}.test.ts`, close a €30 bill holding €35
   and a €0 bill with a dish still on it and money held. Check one receipt and fiscal record,
   no settlement, refund or receipt print job, and Finish refused. A rerun adds nothing.
   Empty bills and unfired dishes stay open with the usual refund and tip rules. Keep pending
   money, advance, restore and ordinary zero-close controls. In `close-of-day.ts:89–157,161–226`, admit overpaid
   bills before writing discounts and skip immediate zero settlement while extra remains. Keep
   issuance and staged delivery in `working-order-invoice.ts:305–387`. Pin the actual issue date
   and the earlier operation date from the opening business day’s end (`sale-day.ts:49–64`) in
   `close-of-day.later-sale-date.test.ts`.
2. **Give back and finish.** Extend `bill-overpaid.test.ts` and `bill-refunds.card.test.ts` with
   an issued bill. Deny a waiter without approval and an amount above the extra. Keep the bill
   unsettled through partial or pending refunds. Finish after exact cash or recovered card
   completion. Check one drawer job across cash replay, none for card and one fiscal record.
   Cover the issued €0 case and the Pay, Print, Keep as tip, Left without paying, deferred close, void,
   split, merge and Correct invoice refusals. In `bill-refunds.ts:207–322`, allow a fresh refund
   of an issued bill only on a placed, unpaid day-close receipt. Cap the applied refund at the live
   excess and the chosen plain payment’s remainder, with `sale.refund` or its holder’s PIN. Keep
   replay, device, in-flight and uninvoiced-only tip checks (`bill-overpaid.ts:80`). Pass the
   saved `completedAt` from cash/manual and card (`tender-refund-sends.ts:303–350`) into the issued branch of
   `bill-payment-settlement.ts:215–327`, including zero. Set `working_orders.settled_at` to that
   instant and reuse `settleIssuedOrder` with exact coverage (`packages/db/triggers/core.sql:138`).
   Keep the original tender dates, agreed tips and receipt number. The table can then finish normally.
3. **Show and count it.** Test an ongoing alert through `alert-sources.test.ts` and the Find a bill
   result through `find-bill-bills.test.ts`. Register a `report.view` source in `boot.ts:3969`
   with a stable key per bill and English and Spanish copy in `apps/dashboard/src/i18n/alert-messages.ts`. Show the table and actual net extra
   after cutover. Name the receipt for issued bills and say the bill stayed open for empty and
   unfired exceptions. Update after a partial refund and clear at zero. Exclude reservations.
   Add `overpaid` alongside zero `stillOwed` in `find-bill-bills.ts:127–134,229–235` and its result
   types. `parties.ts:804–815` already supplies both values to the floor.
4. **Report across cutover.** In `closed-bills.test.ts` and `daily-report-mail.test.ts`, pin opening
   day sales and VAT gross of €30 and cash of €35, next-day cash out of €5 and one closed bill.
   Cover the zero receipt too. On reread the earlier count stays put. In reporting’s
   `closed-bills.ts:22–25`, keep the opening-day exception for zero receipts settled as issued and count zero receipts
   settled by refund on `wo.settled_at`, using the matching completed refund to tell them apart.
   `business-day.ts:231–240` dates automatic sales by opening day. `cash-up.ts:98–116` dates money
   by its movement.
   Add “Held to give back” / “Pendiente de devolver” to `daily-sales-figures.ts`, the daily-close
   read in `report-api.ts` and `daily-report-mail.ts` with its EN/ES copy. Proposed figure is the
   extra on that day’s automatic receipts at cutover, from received plain payments less completed
   refunds before the boundary and the filed amount. Keep later refunds out of that total.

Confirm the report scope for unissued exceptions with the watcher. Coordinate the optional new
email field with Cloud before the box sends it. `cloud-email.ts:364–366` sends structured facts.
Cloud `45854b0f3` validates them in `packages/registration/src/relay-payload.ts:285` and renders the
email in `relay-paid-templates.ts:44–64`.

Run the named suites red then green, server/reporting typechecks and the existing VeriFactu
`write-path.e2e.test.ts` and `inmutabilidad.test.ts`. The baseline passed 261 server and 32
reporting tests. Claude’s plan read precedes watcher clearance. Full fiscal review and current-head
CI precede the owner’s landing.
