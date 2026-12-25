# A2313-1d and A2382: the overpaid warning for an open bill, and a returned kept tip on a printed receipt

Two small faults, one pull request, branch `fix/c-a2313-1d-overpaid-open-bill`, from main fdab30f87e or later.
Asked by: the watcher, 24 December 2026 19:05 and 19:14 (A2313-1d) and the queue's A2382 block (found by lane L's fiscal reader).
Neither has been put to the owner by name; the owner's rule behind the first is that an alert keeps its instruction.

## Reuse search
- `git show 3463fb07c3 -- apps/dashboard/src/i18n/alert-messages.ts`: #7074 removed `SETTLE_OVERPAID` ("Settle it in Find a bill or receipt on a till."), in five languages, one and many. **Used as it was.**
- `alertWords` / `OVERPAID_RECEIPTS` in `apps/dashboard/src/i18n/alerts.ts`: the way a second sentence is already added. **Used.**
- `renderOverpaidWarning` (Sales & takings) takes its words from the same `alertMessage`. **Used**, so both places agree.
- `netOfRefunds` and `receivedBeforeTip` already give a payment's own money. **Used**; nothing new is stored.
- `rg "keep-as-tip" apps/server/src`: `bill-overpaid.test.ts` and `report-api.overpaid.test.ts` already keep and return tips. **Helpers used.**

## Current design and pieces
- Warning: the alert row and the Sales & takings banner as built on main; no look changes, one sentence comes back.
- Receipt: as built; one wrong line goes.

## 1. The warning (A2313-1d)
- `outstandingBills` returns whether each bill is still open (`working_orders.status <> 'settled'`: `placed` counts too). The alert's params and the report's `overpaid` gain `open: true` only when at least one of the bills is open; nothing is added when all are closed, so today's checks for closed bills stay as they are.
- `alertMessage("bill.overpaid", ...)` adds the settle sentence when `params.open`. With closed and open bills together it is added too: the till's Find settles both (DESIGN.md, the overpaid entry).
- `renderOverpaidWarning` takes `open` too. DESIGN.md's overpaid entry says the Sales & takings banner has "no sentence about where to settle them", written with #7074, which this instruction from the watcher follows: lane P says whether the banner gets the sentence or only the bell; built in both, and the pull request says `Design rule change:`.
- `report-api.overpaid.test.ts:403` gains `open` in what it expects.
- The link to Sales & takings stays in every case.
- The one check that pins an open bill (`alert-sources.test.ts`, "warns of a bill left open and overpaid…") gains `open: true`; nothing else in it changes.

## 2. The receipt (A2382) — corrected after the fresh plan read (24 December, 42 cases run through the real routes)
- Not only the returned tip is wrong. Three kinds of bill differ: one **reopened** (the tender's tip never held the kept tip: "Propina -10" beside "Devolución -10"), one **never closed before the keep** (the tender's tip already holds it: right today, and subtracting `keptTipAmount` would break it), one **closed by the day close** (a card charged 22.00 prints 15.00, then 19.00).
- **Repair, in `readBillTenderLines`:** the payment's own money, net of its refunds, is the source, not the tender's. So a kept tip now PRINTS ("Propina 10,00") on a receipt issued after the keep, and on a day-close receipt printed again. Without it a part returned can never add up. Tell the watcher.
- `refundsListedAgain`, `settledRefunds` and advances are unchanged.
- **Tests, through the real routes:** the three kinds of bill, cash and card, a guest's own tip on the card, all and part returned: payments, change, tip and refunds add up to the printed total. One table of cases, not one test each. Look once at the emailed copy's document, which uses the same reader.
- **An older receipt** (staff can print it again from Find a bill, `POST /api/transactions/:saleId/reprint`) must still add up to its own total. Example: 37.00 in cash, a 12.00 dish cancelled, 12.00 kept: the first receipt prints 37.00 against its 37.00 total, as before this change. The first version compared the time of the keep with the receipt's; the finish-branch review (24 December) showed it wrong after a clock step, when one refund mixed two tips, and when the tip was kept after the bill closed again. **The rule now uses amounts, never times:** where the payments hold less meal money than the receipt's total, the last kept tips count as meal money again, up to what is missing, and a refund is listed only for the part of it that comes off tips still showing. Only a receipt the bill has closed again since hides anything (a later close filed another receipt, by the order the rows were written).
- **Left as it is, said in the pull request:** cash still undecided after a day close prints the cash given against the smaller total. A refund of meal money made at a later correction is also listed on the older receipts, as on main, and a tip kept on a payment taken after the bill was reopened prints on the older receipts; an earlier kept tip can then print as meal money in its place.
- Printing only: no record, sum or hash changes. Golden huella and `inmutabilidad` unedited.

The Land-check sizes were 10-110 and 60-220; the finish-branch review's repairs raised them.

Land-check:
product: 10-170
tests: 60-430
files:
- apps/server/src/overpaid-bills.ts
- apps/server/src/overpaid-bill-alert.ts
- apps/server/src/receipt-payments.ts
- apps/server/src/sale-payments.ts
- apps/server/src/bill-payment-money.ts
- apps/server/src/till-sale.ts
- apps/server/src/*.test.ts
- apps/dashboard/src/i18n/alert*
- apps/dashboard/src/api/reporting-api.ts
- apps/dashboard/src/widgets/overpaid-bills.ts
- apps/dashboard/src/screens/dashboard-sales-screen.test.ts
- apps/server/src/guide/*/sales.md
- docs/superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md
- docs/backlog.md
- docs/backlog/*.md
