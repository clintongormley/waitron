# Overpaid open bills · PR 2

At day close, issue the receipt for the table bill’s total and hold the extra for a refund. The
owner answered “y” at 23:09 on 24 November to the five points and said “yes build it, and make
the cash back an assignable permission” at 23:2x (`desk/done/20261124-2247-L-overpaid-open-bills.md`,
lines 19–22). Claude reviewed the plan, and the watcher cleared it at 07:16 on 1 December in
Lane F `questions.md`.
[Design §§0, 3–4, 7, 10–12](../specs/2026-11-24-overpaid-open-bills-design.md).

Main has Give money back (#4300, `787644b5f502530bffab35ea875ef270376b1f34`) and A1515-1 PR 2
(#4280, `584f5fc894bb4694af4b30ed0237d8b672fffedf`). #4845 lands before this branch is built.
Both ship in the first version that reaches venues, per the watcher’s 05:47 note. Budget about
250 added production lines and 250–350 added test lines. Reuse issuance, payments, refunds and
settlement. PR 3 covers cash for a card. PR 4 covers the till, Sales presentation, Find a bill and
staff guides. This slice changes no schema or fiscal rules.

## Tests first, then the smallest changes

1. **Issue once.** In `close-of-day.test.ts` and `close-of-day.later-sale-date.test.ts`, cover a €30
   bill holding €35 and a €0 bill with a dish and money held. Each gets one receipt and fiscal
   record, with no settlement, refund or receipt print job. A rerun adds nothing. `close-of-day.ts`
   accepts the overpaid standing before discount writes and skips zero settlement while money is
   held. Keep the existing issuance and business-day dating through `working-order-invoice.ts` and
   `sale-day.ts`. The operation date belongs to the opening business day and the issue timestamp
   is when the close ran. Empty bills and unfired dishes stay open. Keep existing pending-money,
   advance, restore and ordinary zero-close cases.
2. **Give back and finish.** In `bill-overpaid.test.ts` and `bill-refunds.card.test.ts`, cover an
   issued bill with excess. Refuse an amount above it, a tip refund on this path and a waiter
   without approval. Keep the bill unsettled through a partial or pending refund. Finish only
   after exact cash or recovered card completion, with one receipt record and no new sale. Keep
   one drawer job across cash replay and none for card. `bill-refunds.ts` allows this only for an
   unpaid day-close receipt, using the existing `sale.refund` authority, device and replay checks.
   Reuse `bill-payment-settlement.ts` and `settleIssuedOrder` with exact coverage. Forward the saved
   refund `completedAt` from cash/manual and `tender-refund-sends.ts` to date `working_orders.settled_at`,
   including a €0 receipt. The zero option applies only to the issued branch. Refund an unissued
   €0 bill with remaining dishes and assert it still files nothing. Keep as tip stays on its
   separate uninvoiced-only path. Keep today’s receipt print when a non-zero issued bill is
   marked paid (`bill-payment-settlement.ts:326`), and assert the print job at settlement.
3. **Show the extra.** Extend `alert-sources.test.ts`. Add a bill-scoped alert in `alert-sources.ts` and register it in `boot.ts`
   with its area claim and English and Spanish dashboard words. Test issued, unfired and empty
   bills, including staff refunding part and then all. Read eligible old open bills independently
   of the close’s candidates so empty ones are included. Count received money after refunds,
   excluding pending reservations. Use the dashboard alert in the spec’s wording table for
   issued bills. Omit the sentence about issuing a receipt at day close for bills still open
   without one, in English and Spanish. The alert clears at zero.
4. **Report across cutover.** In `closed-bills.test.ts`, `daily-close.test.ts` and
   `report-api.test.ts`, check the opening day’s €30 sales and VAT gross, €35 cash and the
   later day’s €5 cash out and closed-bill count. In `closed-bills.ts`, a settled €0 day-close
   receipt counts on the day it was settled only if a completed refund on that bill finished
   after the receipt was issued.
   Otherwise it counts on its opening day. While unsettled it counts on no day. Test a refund
   before issuance, and a bill whose extra is partly refunded before close and fully refunded after.
   Reread the opening day’s report after settlement.
   Put “Held to give back” in the daily-close data (`daily-sales-figures.ts`, `report-api.ts`) for
   the receipts the close issued for that opening day. Subtract completed refunds and compare each
   filed total against received plain applied money at the day boundary. Exclude tips and later
   movements. Clamp each bill’s extra at zero. Assert that later partial and full refunds leave
   the figure unchanged. For unissued bills, Keep as tip can change applied money without dating
   the conversion (`packages/db/triggers/core.sql:75–79`), so the alert covers those bills. Leave
   the email as it is.

The baseline passed 261 server and 32 reporting cases. Run the named suites red then green,
server and reporting typechecks, the alert guards, and the unchanged VeriFactu golden huella
(`src/write-path.e2e.test.ts`) and `src/inmutabilidad.test.ts` suites. Two Claude run-it reviews,
a fresh read of fixes and current-head CI precede the owner’s landing. Get the owner’s approval
of the alert pictures before landing the alert. If the work runs long, open steps 1–2 as the first
PR and follow with the alert and report. Start after #4845 lands.
