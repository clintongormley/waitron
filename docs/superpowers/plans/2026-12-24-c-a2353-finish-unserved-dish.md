# A2353 · Finish table gives back an unserved dish worth more than the last payment

Branch `fix/c-a2353-finish-unserved-dish`, on #7055 (A2333, `d515721c7b`). One pull request. FISCAL (`bill-refunds.ts` matches `fiscal-paths.txt`): lane C's fiscal reader reads it, the owner lands it.
"Ran" = I ran it, on that head or on a prototype since removed. "Read" = code only. Everything behind a "ran" is in `receipts/a2353/`: `prototype-product.diff`, `probes/`, `base-server.txt`, `proto-server.txt`, `pictures/`.

## Reuse search

Searched `apps/server/src`, `apps/till/src`, `docs` in this worktree with `rg` for `bill.overpaid`, `exceeds_bill`, `closeSettledReopenedBill`, `refundDestinations`, `excessShares`, `reopenedOverpaid`, `finishRefunds`, `openOverpaid`, `finish_overpaid`, `uw_left`, `hasTicket`, `cancellationTenders`, `keep-as-tip`.

| Found | Used? |
| --- | --- |
| Refund of a payment on account on a reopened bill, whose close files both corrections (A2333, `bill-refunds.ts:344-364`) | **As is.** It already does the money and the filing |
| `reopenedOverpaid`: what a reopened bill holds over its total | **As is** |
| `refundDestinations.overpaid` (`bill-balance.ts:237`): the ways offered, one press over several payments | **Extended** to payments on account, on a reopened bill |
| Refund window: one press in cash for several payments, one tile per card, "€14.45 left to refund." | **As is** |
| Finish sheet "Bill 1 is overpaid by €7.80.", with Refund and Finish table (`finish-table.ts:236-413`) | **As is**, opened from one more place |
| `refundableOf`, `refundOffered`, `refundMethodAllowed` | **As is**, for the amount Finish offers |
| `bill.overpaid_changed` and its words | **As is**, for the second till |
| A2327: refund on a printed, unpaid bill | Not used: this bill is paid and reopened |
| Lane F's plan 3a-ii (till refund over a payment on account, not built) | Partly delivered here. Left to F: the "Paid in advance" row and its drawing |

**Current design:** one-refund-window spec, O17 and §4 row 6b (owner, 8 Dec 2026), O19 (owner, 14 Dec 2026), frame `4-refund`, and its newer drawings `~/waitron-campaign-h/receipts/a2256/revision-2/` (owner, 22 Dec 2026, "Yes, build it"), which DESIGN.md's Refunds entry lists for the refund window; Finish sheet from DESIGN.md's Finish table entry. **Pieces used:** `finish-table-dialog.ts`, `finish-overpaid-sheet.ts`, `bill-refund-dialog.ts`. **No new screen, button or sentence, so no drawing.**

## Outcome

Bill 28.90: 26.70 paid on account with its own receipt, then 2.20. A 7.80 dish was never served.
Staff press **Finish table**, then **Cancel and refund €7.80**, then **Refund €7.80**. The table closes by itself. That is as many presses as an ordinary bill needs today; I read "one press" as the one **Refund** press (question 1).
With two cards, each needing part, the window shows what is left after this refund, and the Finish sheet then offers the rest.

## Should this exist?

Yes. Today nothing goes back and the table cannot be finished with the refund. Nothing is stored in a new way: no table, column, error code or sentence. **Simpler, rejected:** offering only 2.20 (wrong amount), "Cancel, still charge" (refused by the watcher), and letting the bill close below its payments on account (it would need an invoice under zero).

## Cause (ran)

1. **Box.** Finish reopens the bill, takes the dish off and closes it in one step. The close cannot issue a 21.10 bill holding 26.70 on account: `advance-deduction.ts:90`, renamed `bill.overpaid` at `bill-reopen-change.ts:164`. All of Finish is undone. The limit is exact: 21.10 on account passes, 21.11 is refused.
2. **Till.** The 2.20 offered counts only the payments on the bill's own receipt (`finish-table.ts:461`).
3. **Box.** The balance never offers a payment on account as a way to refund (`bill-balance.ts:248`).

## Route

1. **Finish on the box** (`finish-party-service.ts`). After taking the dishes off, if the bill comes to less than its payments on account, it stays reopened and the table stays open. The answer is `state: "open"` with the amount. Every other bill closes as today.
2. **Ways offered** (`bill-balance.ts`). On a reopened bill whose ordinary payments cannot cover the extra, payments on account count too, in this order (watcher, 24 December 12:02): one ordinary payment that holds the whole extra; if none, one payment on account that holds it all; if neither, ordinary payments first, then payments on account for the rest. Here all 7.80 comes from the 26.70. **The prototype sorts them all by size instead, so it is not to be copied here.** A booking's payment never counts.
3. **Amount offered** (till). Add what the bill's payments on account can still give back on this device.
4. **After Finish** (till). On `open`, open Refund for that bill, or the Finish sheet if several bills hold extra. When nothing is left, finish the table without another press.
5. **Keep as tip** is hidden while the extra lies on a payment on account: the box refuses it today (`bill.below_advances`, ran). _As built: hidden once the bill has its own receipt, holds a payment on account, and its ordinary payments can give back less than the extra (`excessCanBeTip`, `bill-money-notice.ts`)._
6. **Second till** (`bill-refunds.ts`, 6 lines). A refund of extra that is already gone answers `bill.overpaid_changed`, "What this bill was paid over its total has changed.", instead of a sentence about dishes and goodwill.
7. `finish-table.ts` has 998 lines and the limit is 1,000, so the refund sums in `#readFinishDishes` move to `finish-table-pricing.ts` first, unchanged.

**What is filed** when all 7.80 comes from the payment on account: its receipt goes from 26.70 to 18.90, and the bill's own stays 2.20 with a correction of 0.00 (ran, `base-a2346-probe.txt`, by hand on today's code).

## As built (24 December 2026)

The box review (`receipts/a2353/box-review.md`) found three cases the route above missed. All three are fixed, each with a test:

1. **One cent stopped the correction.** With two VAT rates, a rounding cent landed on a payment on account's line, and the correction was refused after the money had gone back. The cent now goes to the split between base and VAT (`settleBases`, `bill-reopen-change.ts`, a file this plan did not name). At most one cent moves for each dish row and payment on account, as closed and as priced now; above that the close is refused and the existing alert is raised.
2. **A dish already partly given back.** Finish now refuses with `bill.dish_holds_goodwill` before any money moves.
3. **Another dish already given back.** Finish counts that money, so it answers `open` where it used to be refused.

The walk of the till against a real box found one more. "Refunded €7.80 in cash." disappeared after about a tenth of a second, when the table closed by itself. It now stays at the top of the next screen, and the window for a receipt that was not delivered opens even when the table closes first, unless another table is open by then, when the message at the top says it instead (`till-bill-refund.ts`, `refund-outcome.ts`, `till-app.ts`).

The branch review found three more, each fixed:

1. **Another till changed the bill in between.** Refund opens by itself only at the amount the box answered to Finish. Otherwise the Finish sheet lists the bill at its present amount.
2. **A bill whose own receipt is corrected to zero** can be reopened, and finished, while a payment on account is still charged (`refuseClosedAtZero`, `bill-reopen.ts`). It used to be refused with `bill.closed_at_zero`.
3. **Find a bill** no longer offers Keep as tip where the box refuses it.

**After #7098 (A2335) landed.** Finish now shows amounts from the box before the press, for a paid set menu and, since #7117 (A2377), for a bill where a free dish holds a share of the price. _(25 December 2026: since #7151 (A2350), also for a bill whose receipt has been corrected.)_ That quote and the press use one rule, `readFinishMoney` (`finish-party-service.ts`):

- Money on a payment on account is quoted and given back: 19.00 on account + 2.00, 19.00 not served, offers 19.00.
- A booking's payment is still refused with `advance.exceeds_bill`, but only when the booking alone is more than what is left. #7098's quote counted the guest's payments on account too.
- A dish already part refunded is refused with `bill.dish_holds_goodwill` in the quote as well, on every bill the box quotes. The till shows that sentence and offers to keep the charge.
- The box no longer answers a quote with `bill.overpaid`. The till still words it, because a check from #7098 pins that.

One check from #7098 changed, as "Outcome" and "Route" step 1 require: an advance of 10.00 above a 6.00 meal is now quoted and refunded, not refused (`finish-party-discounts.test.ts`).

#7051 (A2295) landed too. Its second try at a rounding cent runs first; what is still left goes to the split between base and VAT.

**The second fiscal read and lane P's reading of the pictures** (`receipts/a2353/fiscal-read-2.md`, `impeccable-1.md`) led to these:

- **A booking's payment and goodwill together.** Finish compared the booking's payment with what the dishes left come to, and did not take off what had already been given back, so it could take the dishes off and offer to refund money the booking holds. It now takes that off first, and refuses with `advance.exceeds_bill`. Finish makes this check once, after all the ticked dishes are off, so the amount named is the final one (`refuseBelowAdvances` in `bill-advances.ts`, called from `finish-party-service.ts`). The quote for a paid set menu or a free dish still checks dish by dish, so the amount it names can be a halfway one.
  _25 December 2026 (A2361): the quote now covers any bill with a discount on a dish that still costs something, and checks once, after all the chosen dishes are off. It
  still checks dish by dish when together they would leave money owing._
- **The refusal names the amounts on an ordinary bill too:** "The booking's payment (€10.00) is more than this bill would come to (€2.00).", and each dish offers "Cancel, still charge".
- **A declined card refund opened by Finish** keeps the refund window open, with the red line in it.
- **After the first of two refunds** the Finish sheet opens with the sentence that says the first is recorded.
- **#7136** landed: it took collection at the counter out of Finish. The rebase keeps that.

**The third fiscal read** (`receipts/a2353/fiscal-read-3.md`) found two roads the first of these missed: moving a dish off a reopened bill after goodwill, and goodwill larger than the bill's own receipt, where the booking's payment read 0.00. One rule now covers both, in `refuseBelowAdvances`:

- **An edit of a reopened bill holding a booking's payment is refused when the bill would be overpaid by more than its other payments can still give back.** It applies to moves as well as to Finish and discounts, and answers `advance.exceeds_bill` with what the bill would come to. It does not use the goodwill figure, which also contains the payments' reversed deductions once goodwill is larger than the bill's own receipt.
- When the dishes left are worth less than what was already given back, the amount named is €0.00, never below zero (`refuseBelowAdvances`).
- A throwaway script ran 700 random bills (seeds 1 to 700; bookings, goodwill above and below the own receipt, moves, one to four reopenings). With the rule, 1,943 closes, none stuck, and money kept equal to money declared each time. The same bills on `3ac7219336` gave 57 stuck or unequal. At each bill's first difference, 36 edits were newly refused, and each of those bills ended stuck or unequal on `3ac7219336`.

**On the till** (25 December), a move, a cancelled dish or extra, and a discount refused this way show the same sentence as Finish: "The booking's payment (€10.00) is more than this bill would come to (€5.00)." (`overBooking`, `refusal-errors.ts`). On the Cancel sheet it goes when the count changes. At Finish on an ordinary bill it goes when staff change an answer (lane P's second read, `impeccable-2.md`, change 1). The till's tests use made-up box answers.

**Left open:** with no printer, the till offers only the bill's own corrected receipt, not the payment on account's (`docs/backlog/fiscal.md`, the entry on receipts that must be printed or emailed).

## If something fails

| What happens | Result |
| --- | --- |
| Refund window closed without refunding | Table open, bill 7.80 over, nothing filed: 28.90 kept and declared (ran, box). The Finish sheet offers Refund (ran, till) |
| Card declined | Nothing moved; the refund window stays open, says so in red, and offers the same ways again (ran, box; the till with a made-up answer) |
| Card with no answer | Finish waits, with "still waiting for the card provider" and Try again. Once the box finds the refund, the bill closes and Finish works (ran, box and till separately) |
| Hand-keyed card | "Refunded on the terminal", as today (ran) |
| Filing refused after the money went back | Money goes back once, an alert is raised, the bill stays open, and the box files on its next pass. Until then money kept is 21.10 and declared 28.90; after it, both 21.10 (ran). The till closes the sheet and shows the refund on the order (ran) |
| Paid yesterday | Works with an administrator's approval (ran). Asking for that approval is today's code (read) |
| Person without the right to refund | The window's own PIN step, as today (read) |
| Same Finish press twice, or same refund press twice, even after the table closed | Same answer, card asked once (ran) |
| Two tills refund 7.80 at once | 7.80 once; the other is told the amount changed (ran) |
| Another till finishes from an old screen | `party.out_of_date` (ran) |
| Nobody refunds before the day close | The day close skips a bill that already has a receipt (`isDue`, `close-of-day.ts`, read). So the table stays open, with 28.90 kept and 28.90 declared, until someone refunds |

A2349 leaves the bill's own Refund out of `refundsSeen`, so nothing here has to send it (read, its plan). Check again when it lands.

## Cases (all ran on the box; the base refused with `bill.overpaid` unless noted)

The totals ran on the prototype. The splits over several payments below follow the watcher's order and have not run: the build's tests prove them.

| Paid | Not served | Prototype: refund | Kept = declared |
| --- | --- | --- | --- |
| 26.70 on account + 2.20, cash | 7.80 | 7.80, one press | 21.10 |
| the same, 26.70 hand-keyed: back to card, or in cash | 7.80 | 7.80, one press | 21.10 |
| the same, both on a card reader | 7.80 | 7.80, one press | 21.10 |
| the same, both by phone (see Limits) | 7.80 | 7.80, one press | 21.10 |
| 14.45 on account + 14.45, cash, or two cards refunded in cash | 18.90 | 14.45 ordinary + 4.45 on account, one press | 10.00 |
| two card readers, back to each card | 18.90 | 14.45 ordinary, then 4.45 on account: two presses | 10.00 |
| the same, a part kept as a tip | 18.90 | to be run again in the new order: Keep is hidden while the extra lies on a payment on account | 10.00 plus the tip |
| 10.00 + 10.00 on account + 8.90, cash | 18.90 | 8.90 ordinary + 10.00 on account, one press; one advance receipt corrected, not two (the prototype got this wrong: it needs its own test) | 10.00 |
| 28.00 on account + 0.90, cash | everything | 28.90, one press | 0.00 |
| set menu, 19.00 on account + 2.00 | 19.00 of it | 19.00 offered, as the price check said; refund not pressed | not checked |
| two bills at one table, one of them ordinary | 7.80 on each | 7.80 on each, then Finish closes the table | 21.10 each |
| booking 1,000.00 + 300.00 on account + 100.00 (base: `advance.exceeds_bill`) | 350.00 | 100.00 ordinary + 250.00 on account, one press | 1,050.00 |
| the same booking | everything | refused `advance.exceeds_bill`, on the base too | unchanged |
| **Must not change:** 26.70 ordinary + 2.20; 20.00 on account + 8.90 | 7.80 | as on the base: closes, then 7.80 | 21.10 |

On the till, against made-up box answers: 7.80 offered, one Refund press and the table closes; window closed; no answer; filing refused; two hand-keyed cards (ran, 5 cases).

## Tests, failing first

- `finish-party-advances.test.ts` (new, box): the table above, each checking money kept, money declared, both corrections, the bill, the table and the chain check. Plus Finish's own answers: `open`, the same Finish press twice, two bills, booking, set menu to the end. A declined card, no answer, a refused filing and a repeated refund press are not repeated here: `reopened-advance-refund.test.ts` covers them on the same refund route.
- In the same file, the balance: payments on account offered only on a reopened bill and only when ordinary money falls short; a booking's never.
- Till, in `till-app-parties-closing.test.ts`: the five cases above; two bills; a device that may not refund that card. `bill-money-notice.test.ts` and the Finish sheet: Keep hidden.
- **Proof by deletion:** remove each of steps 1, 2, 3 and 6, and see its test fail.

**Changed test checks: none expected.** With the prototype, 59 box test files (1,503 tests) and 16 till files (1,069 tests) passed unedited (ran). Two small changes came after those runs: step 6, then checked with 7 refund and reopening files, and the till's way out after a refused filing, then checked with `till-app-parties-closing.test.ts` only. All passed. No golden huella, `inmutabilidad` or `packages/fiscal*` file is touched.

## Tasks

1. Box: steps 1, 2 and 6, with their tests.
2. Till: step 7's move alone, no test edited. Then steps 3, 4 and 5, with their tests.
3. Walk it on the practice venue, till against box: cash, reader and two cards, at 390 px and wide, in Spanish and English. Pictures to lane P. Update `docs/backlog*`. Dated notes: on the payment order at frame 4 of `docs/superpowers/specs/2026-12-08-one-refund-window-design.md`; and in lane F's plan, replacing 3a-ii's "cash, newest card, then advances" and its 5.00 + 4.00 example, and saying Keep as tip stays hidden here only until 3c, because the owner's 20 December rule offers it wherever Refund is.

**One pull request.** The prototype adds 106 product lines. The box part cannot land first: today's till would read `open` as closed and leave the table. After #7026 (A2313, on `main`) this branch needs a rebase in `finish-party-service.ts`, `bill-balance.ts` and `bill-refunds.ts`; the Dashboard's refunds only take closed bills, so step 2 does not reach them (read).

## Limits

- Phone payments were tested with a stand-in for the provider, not SumUp itself.
- A dish ordered while the refund waits does not get the bill's discount.
- After a refused filing, pressing Finish by hand says "A bill for this table is still unpaid." until the box files. That is today's sentence for any open bill (question 3).
- While a card refund has no answer, the sheet shows Refund and Keep greyed.
- A device that may not refund to a card still offers less at Finish than the bill is over, as today. _(25 December 2026, A2387: each dish offered a refund now shows its whole amount; what the device may give back decides only which dishes are offered one.)_
- A booking payment larger than what was served, less anything already given back, still blocks Finish, and on a reopened bill a move or a discount too.
- A refund from one of several payments on account can leave one or two cents between base and VAT on the bill's own receipt. If the bill is reopened later, the next close by print then files one correction of 0.00 that puts them right, even with nothing changed.

## Decided by the watcher, 24 December 12:02 (plan cleared; `receipts/a2353/watcher-read.txt`)

1. "One press" is the one **Refund** press after "Cancel and refund €7.80".
2. One payment that can hold it all, first an ordinary one, then one on account: 7.80 from the 26.70. No owner question; say it in one line when this goes to the owner for landing (their example of 22 December, #6820, had no payment on account).
3. The "still unpaid" sentence after a refused filing stays.

## Landing: A2353 Finish table and payments on account

The ranges below were raised on 25 December from 240-320 and 750-900 to what the branch is: 404 product lines and 999 test lines added against `7150c308f2`, with 19 guide lines besides.

Land-check:
product: 380-440
tests: 950-1000
files:
- apps/server/src/adjustments-apply.ts
- apps/server/src/bill-advances.ts
- apps/server/src/line-cancel.ts
- apps/server/src/finish-party-*
- apps/server/src/bill-balance*
- apps/server/src/bill-refunds*
- apps/server/src/bill-reopen-change.ts
- apps/server/src/bill-reopen.ts
- apps/server/src/errors.ts
- apps/server/src/guide/*/table-service.md
- apps/server/src/testing/advance-bills.ts
- apps/till/src/api/finish-table-types.ts
- apps/till/src/screens/finish-table*
- apps/till/src/screens/find-tip-sheet.ts
- apps/till/src/screens/till-find-bill-screen.test.ts
- apps/till/src/screens/bill-money-notice*
- apps/till/src/widgets/finish-overpaid-sheet*
- apps/till/src/widgets/finish-table-dialog.ts
- apps/till/src/screens/refund-outcome.ts
- apps/till/src/screens/till-bill-refund.ts
- apps/till/src/state/till-app-types.ts
- apps/till/src/state/adjustment-refusal-field.ts
- apps/till/src/state/bill-windows.ts
- apps/till/src/state/counter-error.ts
- apps/till/src/state/discount-answers.ts
- apps/till/src/state/refusal-errors.ts
- apps/till/src/screens/cancel-selected.ts
- apps/till/src/screens/till-adjustments.ts
- apps/till/src/widgets/discount-sheet*
- apps/till/src/widgets/extra-cancel-sheet*
- apps/till/src/till-app-adjustments.test.ts
- apps/till/src/till-app-move-dishes.test.ts
- apps/till/src/till-app-table-service.test.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-parties-closing.test.ts
- docs/backlog*
- docs/superpowers/plans/2026-12-08-f-overpaid-advance-correction.md
- docs/superpowers/plans/2026-12-08-one-refund-window.md
- docs/superpowers/plans/2026-12-23-o-a2313-dashboard-corrections.md
- docs/superpowers/plans/2026-12-24-c-a2333-second-advance-refund.md
- docs/superpowers/plans/2026-12-24-c-a2353-finish-unserved-dish.md
- docs/superpowers/plans/2026-12-24-h-a2335-refunds.md
- docs/superpowers/specs/2026-12-02-overpaid-bills-simpler-design.md
- docs/superpowers/specs/2026-12-08-one-refund-window-design.md
