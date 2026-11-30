# A1660 — Bills left from before an emergency switch: a way out

Status: **draft for the owner's decisions** (lane B, 2026-11-30). Nothing here is cleared. The
choices marked **C1–C6** need the owner; each has a recommendation. After the answers, a plan
follows, gets a fresh read, and comes back for approval.

Picture (not committed, per the mock-ups rule):
`~/waitron-campaign-shared/mockups/2026-11-30-a1660-bills-after-switch/a1660-light.png`.

Background research, with every scenario traced through the code:
`~/waitron-campaign-b/receipts/a1660-research.md` (29 November, read before #4601 landed). The
claims below were checked again on `main` at `b20f7230f9`.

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

## The proposal: five pieces, in order

| # | Piece | What staff or the accountant get | Size (estimate) | Lands |
| - | ----- | -------------------------------- | --------------- | ----- |
| 1 | Never fail a card payment copied from the old box | A payment caught mid-way waits for a manager instead of being failed, so the guest is not charged twice | ~20 lines + tests | lane |
| 2 | Tell staff at the switch | The switch's done page and the guide say: bills being paid when the old box stopped may already be paid, ask those tables; and "anything after 21:03:17 may be missing" (the copy's last change, already read at `apps/server/src/handover-emergency-check.ts:81`) | ~40 lines + EN/ES guide | lane |
| 3 | Keep the bill number when the old box hands back its invoices, and match | Pay on a bill the old box already sold is refused and names the old invoice (picture, frame 1). A returned paid invoice the spare already holds closes its printed bill by itself | ~500–700 lines | owner (fiscal) |
| 4 | The manager's way out on a marked bill | **Treat as a normal bill** (clears the mark) and **Close as paid on the old box** (ends the bill with no new invoice, recording who and which old invoice) (frames 1 and 2) | ~700–900 lines | owner (it decides no invoice is issued) |
| 5 | The accountant's list | On Servers, per emergency switch: every marked bill and how it ended, each returned invoice and its bill, every bill with two invoices, with a CSV download (frame 3) | ~500 lines | lane (reads only) |

Each piece is its own pull request and leaves `main` working on its own. Pieces 1 and 2 need no
decision beyond this page.

## Choices for the owner

**C1. How staff are warned.** (a) The sentence at the switch and in the guide only; (b) also a mark
on each bill that was being paid in the copy (printed, bill asked for, payment pending), with a
"have these guests paid?" step before Pay (~250 more lines). **Recommended: (a).** The spare
normally misses a second or two, so few bills are affected, and piece 3 catches the real double
invoice once the old box returns.

**C2. Where the bill number goes** (the owner's "add the bill ID to the sales").
(a) A small table beside the returned sale holding its bill number and the bills it came from
(a reopened bill names the one it replaced; Pay for items names its source); (b) on the returned
sale itself. Sales can never be changed once written (`packages/db/src/classification.ts:35`), so (b) works only when the spare holds the
bill and has not sold it, and every screen that reads "a bill with a sale" would then meet an open
bill holding a paid sale; none of those was traced. **Recommended: (a)** — the same idea, kept
beside the sale. Either way it needs a database change, so every venue is reset once.

**C3. Who may use the way out.** **Recommended:** both actions need **Void sales** (supervisors and
managers by default; others get the existing approver PIN step). Its help already covers "authorise
recording that a party left without paying", the nearest thing today to ending a bill with no
invoice. Alternative: Manage boxes (administrators only), which is stricter but means a supervisor
on a busy night must find the administrator.

**C4. Closing as paid on the old box before it has returned its invoices** — or when it never will.
(a) Allowed, on a supervisor's word, with the old invoice number if the guests have it or "Not
known"; the accountant's list shows it as "not yet received" until the invoice arrives
(frame 2, frame 3 Table 9); (b) refused until the old box returns its invoices. **Recommended:
(a).** It is the only way out when the old box is dead, and the list makes every such close
visible to the accountant. The cost: it is also a way to make takings disappear, guarded only by
the permission and the list.

**C5. Treat as a normal bill on a printed bill too.** Today the database lets an open bill's mark
change, but a printed bill's mark may only be set, never cleared (`packages/db/triggers/core.sql:1088`).
**Recommended: yes, on both** — a printed bill is the one most likely to sit unpaid at the end of
the day. It adds one branch to that database rule.

**C6. When one bill has two invoices** (frame 3, Table 4). **Recommended:** Waitron lists it; staff
credit the spare's own invoice through the existing corrective routes and give the money back by
hand; Waitron does not correct the old box's invoice (its invoice lines are not handed back, so
that is not possible today: `sale.correction_lines_mismatch`, `packages/core/src/record-correction.ts:516`). The tax adviser should confirm that
crediting the later invoice, rather than the earlier one, is right.

## What this does not do

- Correct an invoice the old box issued: its invoice lines do not travel back (open under A1342).
- Recover a part payment the old box took, with no invoice, if the old box never returns. Staff
  record it on the spare by hand (cash as cash, card as a hand-keyed card); the guide says so.
- Find dishes the old box took in its last second and the spare never saw. Only the waiter can
  notice; piece 2's sentence tells them to check.

## Should this exist?

- **The need** is the owner's, quoted above: a way out of these bills, and matching by bill number.
- **Simplest alternative:** pieces 1, 2 and 5 with no matching, so staff decide every marked bill by
  hand and the accountant gets the list. It is cheaper (no database change) but cannot stop a
  second invoice when the old box returns, which is the one case the owner's matching idea solves.
- **True size:** about 1,800–2,200 hand-written lines over five pull requests, plus the regenerated
  starting migration for C2 (thousands of generated lines).
- **Approval:** the asks above are recorded in lane B's queue (`~/waitron-campaign-b/queue.md`,
  item A1660, quoting the owner on 29 November). This page is not approved yet.
