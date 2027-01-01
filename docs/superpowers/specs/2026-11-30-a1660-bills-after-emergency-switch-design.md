# A1660 — Bills left from before an emergency switch: a way out

Status: **the owner's answers are in (30 November, 14:03–14:21); PLAN FOR APPROVAL of the revised
pieces** (lane B). The owner chose each of C1–C6 by picker after seeing the picture; the watcher
relayed them in lane B's `questions.md` (notes 14:03, 14:07, 14:14, 14:21), quoted under each choice
below. After approval, each piece gets its plan, a fresh read, and comes back for approval.

Picture (not committed, per the mock-ups rule):
`~/waitron-campaign-shared/mockups/2026-11-30-a1660-bills-after-switch/a1660-light.png`.

Background research, with every scenario traced through the code:
`~/waitron-campaign-b/receipts/a1660-research.md` (29 November, read before #4601 landed). The
claims below were checked again on `main` at `b20f7230f9`, and the new ones at `a6ea5cca76`.

## What the owner asked

- 29 November, on #4601: "we need to either keep the bills mount as in an error state I'm producer
  reports that can be processed by the accountant all we need to be able to reset their status and
  treat them as a normal bill within the system" (dictated). Read as: keep them marked and produce a
  report for the accountant, or let staff reset a bill to normal, or both.
- 29 November 09:39: "this could happen during a service, there will be open bills with people
  ordering food, food waiting to be sent etc. we can't just lock those bills. so either they are
  still open and we continue as normal (maybe missing a few items from the order), or they have been
  closed and maybe paid and maybe reopened or even refunded. still we need to be able to deal with
  those situations, perhaps with a manual override to change the state of the bill."
- On matching: "Why don't we add the bill ID to the sales so that we can match those 2 bits of
  information?"
- The standing rule for rare payment tangles (21 November, on #3941): "we should handle the basics
  well, but defer the too complex stuff to the accountant."

## What happens today

- **The bills are not locked.** An emergency switch, and a restore, mark every open and printed bill
  "from before the switch" (`apps/server/src/bills-left-for-staff.ts:4-10`). Only two things read
  that mark: Close as paid later refuses a bill the old box opened
  (`apps/server/src/deferred-close.ts:139`), and the end-of-day close skips it, every day
  (`apps/server/src/close-of-day.ts:177`, `:255`). Ordering, sending, Pay, split, move and the rest
  work as on any bill, and the till shows nothing.
- **The real danger is a second invoice.** If the old box charged a table in its last seconds and
  the spare's copy missed it, the spare still shows the table owing, and Pay issues a second invoice
  (#4601's description: a test showed it on its base commit too). When the old box comes back, it
  returns its invoices, but each returned sale is stored **without its bill number**
  (`packages/fiscal-verifactu/src/handover-return.ts:450`), so nothing can match the two. The
  Servers page says so: "The list does not identify duplicates"
  (`apps/server/src/guide/en/servers.md:343`).
- **A card payment caught mid-way can be marked failed while the card was charged.** The spare's
  payment checker fails any pending payment with no card-reader row (`apps/server/src/bill-payments-loop.ts:72-78`),
  a rule written for one box. After a switch, the reader's row may simply not have reached the copy.
  _(2026-11-30: piece 1 changed this; such a payment on a marked bill now waits for a manager.)_
- **How much the spare can miss:** normally 1 to 2 seconds of work, reasoned from Litestream's
  one-second defaults, never measured on a crash. Nobody is warned until the copy is over 60 seconds
  behind (`apps/server/src/alert-sources.ts:137`, research Part 2).

## The owner's rule for everything else

"All of these cases are edge cases, i don't think we can solve them all automatically. let's make
the solution here to produce a report for the accountant, who can sort things out manually"
(14:21). Anything this design meets that is not named below goes on the accountant's list, not into
new code.

## The pieces, revised to the answers

| # | Piece | What staff or the accountant get | Size (estimate) | Lands |
| - | ----- | -------------------------------- | --------------- | ----- |
| 1 | Never fail a card payment copied from the old box | **Landed** as #4767 | — | — |
| 2 | Ask on each bill (C1, C3, C4, C5) | Before payment is taken on a bill from before the switch, open or printed, the till asks "Has this table paid?" (frame 2). **Not paid: treat as a normal bill** clears the mark. **Paid on the old box** asks for the old invoice number or "Not known" and ends the bill with no new invoice, recording who and when. Any staff may answer | ~800–1,000 lines, two pull requests (the box's two actions and its database rule; then the till's sheet and guide) | owner (it decides no invoice is issued) |
| 3 | Keep the bill number and close by itself (C2, the 14:03 answer) | When the old box hands back its invoices, each keeps its bill number. A bill the old box sold and the spare has not closes itself as paid on the old box, with the old invoice number and no staff step; a till with that bill open closes it with a one-line note. A bill staff closed as paid on the old box shows its invoice as received | ~500–700 lines + the regenerated starting migration (every venue reset once) | owner (fiscal) |
| 4 | The accountant's list (C6) | On Servers, per emergency switch: every bill from before the switch and how it ended, each returned invoice and its bill, invoices typed by staff and not yet received, and every bill with two invoices, with a CSV download (frame 3) | ~500 lines | lane (reads only) |
| 5 | Cancel the old box's receipt for a bill the spare invoiced again (C5) | When the old box hands back a receipt it printed for a bill the spare has since invoiced itself, and the old box took no payment on it, Waitron files a correction to zero against the old receipt by itself. Until it is filed, or if the old box never returns, the bill is on the accountant's list | ~600–900 lines | owner (fiscal; new ground) |

Piece 3 narrowed (2026-12-05): a bill closes by itself only while it holds what it held when it was
first marked, checked by a fingerprint stored when an emergency switch marks it (the watcher's ruling of 2026-12-05
03:31; [plan](../plans/2026-12-01-a1660-piece3-close-by-itself.md), Decisions 1 and 3).

Piece 4 settled (2026-12-05): the download is a spreadsheet (.xlsx), not a CSV; the bills are one
list with a **Marked by** column ("Emergency switch" or "Restore"), not one section per switch; and
the list sits on **System → Handover intervals**, below Returned invoices, not on Servers. The
watcher settled these three open questions on 2026-12-05 at 06:30, within the owner's C6 (30
November, 14:21). The watcher also ruled on 2026-12-05 at 12:57 that the dashboard calls the event
"emergency switch" in English and "traspaso de emergencia" in Spanish, as the till does
([plan](../plans/2026-12-05-a1660-piece4-accountants-list.md), open questions 1–3). As built
(2026-12-05), C4's "not yet received" reads "From staff's answer; no returned invoice is linked to
this bill".

_2027-01-01 (A2771): the Returned invoices list and the list of past switches were removed; this list is now the first on the page._

Each piece is its own pull request or pair, and leaves `main` working on its own. Order: 2, 3, 4,
then 5, the newest fiscal ground, last. Frame 1 (Pay refused, naming the old invoice) is gone: the
owner chose that a bill the old box sold closes by itself (14:03).

**Piece 2, what the database must allow.** Today a printed bill's mark may be set but never cleared
(`working_orders_enforce_transition` in `packages/db/triggers/core.sql`; 2026-11-30, piece 2a added the clearing branch). C5's answer treats printed bills as normal, so the rule gains
that branch. A printed bill whose receipt reached the copy already holds that receipt, so once
treated as normal, payment on it settles that receipt as on any printed bill. This is how the page
reads the code; piece 2's plan checks it by running it.

**Piece 3, what the hand-back already carries.** Each returned sale arrives with the bill it was
sold on (`packages/fiscal-verifactu/src/handover-return.ts:277` reads `sale.working_order_id`), and
the receiver drops it as it stores the sale (`:461`, `:733`). Sales can never be changed once
written (`packages/db/src/classification.ts:35`), so the bill number goes in a small table beside
the returned sale (C2), together with the bill a reopened bill replaced and the bill Pay for items
took dishes from.

**Piece 5, what it needs first.** The hand-back carries sales, fiscal records, tenders, settlements,
refunds, voids, deliveries and reissues, but no invoice lines (`handover-return.ts`, every
`returned.*` part), and Waitron's correction is built from the original's lines
(`sale.correction_lines_mismatch`, `packages/core/src/record-correction.ts:516`). So the piece
either adds the lines to the hand-back (both boxes must run the new version) or builds the
correction from the old record's own tax breakdown. Its plan chooses, and the tax adviser should
confirm that cancelling the earlier receipt, rather than the spare's later one, is right.

## The owner's answers

**C1. How staff are warned: ask on each bill** (14:07, the owner chose this over the one sentence at
the switch). Every bill from before the switch asks "Has this table paid?" before payment is taken
on it (frame 2). The sentence at the switch is dropped.

**C2. Where the bill number goes: a small table** (14:07, "Small table (Recommended)", after asking
"why do you prefer another table over adding a field to the existing table?" and hearing that sales
cannot be changed once written).

**C3. Who may answer: any staff** (14:14), with no permission, chosen over Void sales.

**C4. Closing as paid on the old box before it has returned its invoices: allowed** (14:14, "Allow
it (Recommended)"). The accountant's list shows such a close as "not yet received" until the invoice
arrives (frame 3, Table 9).

**C5. Printed bills are treated as normal** (14:14). The owner: "a printed bill has already created
a receipt (which may or may not have been filed with AEAT). So if we have the old receipt number, we
can cancel the old receipt. Do we do that in Waitron or manually with a report to the accountant? if
the bill hasn't been paid then we can issue a new receipt and go from there", then "if it comes back
from the old box, then we cancel it automatically. if it doesn't then we report it to the
accountant". That is piece 5.

**C6. One bill with two invoices: a report** (14:21). Asked "what do we need to be able to issue a
refund?", and told a refund must point at an existing receipt or invoice, the owner said: "if we
don't yet have the data from the old server, then i think we have to refund the second payment, the
one taken on the new main box. But all of these cases are edge cases [...] let's make the solution
here to produce a report for the accountant". So the list marks the double, staff refund the spare's
payment by the existing routes if the guests ask, and nothing is automatic.

**Before the answers (14:03).** Asked "if we (waitron) know it was already paid on the old box then
why isn't it already marked as paid here?", the owner chose "Close automatically (Recommended)":
piece 3.

## What this does not do

- Refund a guest who paid twice: the list marks it and staff refund the spare's payment by the
  existing routes (C6).
- Recover a part payment the old box took, with no invoice, if the old box never returns. Staff
  record it on the spare by hand (cash as cash, card as a hand-keyed card); the guide says so.
- Find dishes the old box took in its last second and the spare never saw. Only the waiter can
  notice when the guests are asked (piece 2).

## Should this exist?

- **The need** is the owner's, quoted above, and each choice is the owner's answer.
- **Simplest alternative:** pieces 2 and 4 alone, so staff decide every bill by hand and the
  accountant gets the list. It cannot close a bill the old box sold, or cancel its receipt, without
  a person; pieces 3 and 5 are the owner's "close automatically" and "cancel it automatically".
- **True size:** about 2,400–3,100 hand-written lines over pieces 2 to 5, plus the regenerated
  starting migration for piece 3 (thousands of generated lines).
- **Approval:** the asks are in lane B's queue (`~/waitron-campaign-b/queue.md`, item A1660); the
  answers are the watcher's relays of the owner's picker choices in lane B's `questions.md`,
  30 November 14:03–14:21. This revision is not approved yet.
