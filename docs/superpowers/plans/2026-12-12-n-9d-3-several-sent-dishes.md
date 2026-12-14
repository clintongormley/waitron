# 9d-3: Cancel, Discount or Move several sent dishes at once (lane N, 2026-12-12)

Status: cleared by the watcher, 2026-12-12 20:46; the drawing waits for the owner.

Replaces an earlier plan (9d-3a), withdrawn and not committed, and the 9d-3 section of
[the 9d plan](2026-11-30-till-redesign-order-9d-selecting.md). **Owner, 12 Dec 12:05:** "Yes, several at once" (before it: "doesn't
frame bi show it happening for multiple selected dishes ... then we want the multiple selection action as well"); one
reason and one manager PIN for all the dishes ("one correction" is the watcher's wording). Cleared by the watcher 12 Dec
20:46 with four changes, all made below. Code read at main `565cc40163` and `06927e19ef`; nothing in this first part was run.

## What staff can do afterwards
Hold a sent dish, tap more, then Cancel, Discount or Move them together. Any of the three covers all ticked dishes or none.

## Drawing
The "sent dishes selected" mock-up of 12 Dec, in light and dark (shown to the owner, not committed), beside `bi` 1.
- Sent and new dishes are never ticked together: holding a sent dish gives sent rows tick boxes, holding a new one gives
  new rows theirs, as `bi` 1 draws.
- Foot: Cancel (outlined red, in the bin's place), Discount, Move. An action is unavailable while a ticked dish cannot
  take it, for example Move while the kitchen has started one.
- `bi` 1's caption says only that "the bin gives way to Comp and Void". Two things here are new, and lane P
  (PICTURES-9D3-DRAWING), then the owner, decide them:
  - the header's button reads **Done**, not Cancel, because two Cancels on one screen, one of which takes dishes off a
    bill, is a trap. New dishes keep Cancel.
  - Cancel sits on the left of the foot, where the bin is for new dishes.
- `Design rule change:` Selection bar, if lane P and the owner accept both. 'a dark bar with "N selected", the actions
  (anything destructive red and last) and Cancel' becomes the same words, then "; while sent dishes are ticked on the till,
  the header says Done, and the foot's red Cancel comes first, where the bin is for new dishes". If not, the header keeps
  Cancel and the foot puts its Cancel last, as the rule says today.
- Cancel and Discount open today's sheets for all the dishes, without How many (sent-dish spec §8).

## How each action treats a mixture
- **Cancel, bill not paid.** One answer covers all. "Not started yet" shows only when the box knows of none that is
  started; "Started, still charge" only when every ticked dish has been fired, because the box refuses to keep the charge
  of a dish never fired. With "Started, don't charge", the dishes never fired just come off and the others carry the reason.
- **Bill paid.** Holding a dish does not start selecting. Reopen gives the one correction (owner's refund design, 8 Dec, O3,
  §6: "No Cancel or Discount rows on a closed bill, and no 'Cancel and refund'").
- **Receipt printed, not paid.** Refused as today; Reopen bill comes first and files one correction however many dishes
  change (`split-after-print.ts:80`, read).
- **Discount.** Free or a percentage, given to each dish. No € amount for several: it could mean each or shared, and the
  whole-bill discount already takes an amount. (My call.)
- **Approval.** One PIN. Each dish's record names the approver. (2026-12-13, as built in PR 4 on the watcher's 11:10
  answer: a dish's record names the manager only when that dish needed the PIN.)
- **Discount limits count the whole request.** A reason's limit and the bill's limit are judged against the discounts the bill
  already holds (`compRequestOf` in `adjustment-limits.ts`, through `readReasonStanding` and `readHeldTakes`). So the box
  gives the dishes their discounts one after another in one transaction, with today's code, and the second dish is judged
  with the first already counted. The preview does the same and then undoes it all (`withWriteUndone`, as a single dish's
  preview does already), so it asks for the PIN, or refuses, where saving would.
- **Kitchen slips.** One per different dish in each ticked row; the same dish ticked in two rows gets two slips;
  a row broken up by an earlier cancel gets one per portion (below).

## Leaves out
Paid bills; the Counter; whole set menus (their dishes can still be ticked); an amount in € for several dishes.

## Pull requests (each leaves main working, in this order; none over 3 hours)
| | What lands | Product code | Tests |
|---|---|---|---|
| **1. Move** (till) | Holding a sent dish selects; foot with Move only, up to 100 dishes; the box already accepts this | +330 / −40 | +450 |
| **2. Cancel** (box) | One request for several dishes of one unpaid bill, all or none; nothing on screen yet | +230 / −40 | +450 |
| **3. Cancel** (till) | Cancel in the foot, its sheet and the PIN step | +200 / −30 | +350 |
| **3b. Discount calculator** (box) | Reprices only the dish groups a discount touches; its own PR before 4 (watcher, 2026-12-13 12:27) | +28 / −6 | +900 |
| **3c. Discount calculator, one line** (box) | Re-costs only the invoice rows a discount moves inside a dish group, so one order line of many dishes is helped too (watcher, 2026-12-13 14:07, cleared 16:45) | +226 / −44 | +270 |
| **3d. Discount, fewer readings per dish** (box) | A several-dish discount works out the bill's held discounts at most twice per dish and once more for the request, not about seven times per dish, with one trading check and one replay record; 100 dishes save in 0.78–0.81 s in the box's image, against 1.90–2.10 s before and 0.60–0.62 s to cancel them (watcher, 2026-12-14 02:33) | +209 / −72 | +1,060 |
| **4. Discount** (box) | One request and one preview for several dishes, all or none; nothing on screen yet | +180 / −30 | +350 |
| **5. Discount** (till) | Discount in the foot, its sheet and the PIN step | +200 / −30 | +300 |

- **Start:** PR 2 can start now, since it shows nothing. PRs 1, 3 and 5 wait for the drawing's approval.
- **PR 2's model is Finish table** (`finish-party-service.ts:221`): one transaction that cancels each dish with today's
  code (`cancelItem`), re-reading the party's and the bill's revision between dishes, one replay key, one PIN check. Finish
  always keeps the charge, so the new part is taking charges off, and the "this would close the bill" question and any
  invoice coming ONCE, at the end.
- **Who lands PR 2:** this lane, after lane L reads the final diff. If the diff touches `issueIfFullyPaid`, `packages/core`
  or `packages/fiscal-verifactu`, the owner lands it.
- **Fiscal:** taking the last unpaid dish off a part-paid bill can issue its invoice. PR 2 calls that step once and changes
  no filing code; golden huella and `inmutabilidad` unedited. Full review wave, Codex twice, for PRs 2 to 5.
- **Full files:** `till-app.ts` has no free line, `till-table-order-screen.ts` 13, `till-table-order-sent-dishes.ts` 18.
  New code goes in a new `screens/sent-selecting.ts`; lines move out where a file needs a hook. No cap is raised.

## Current design and pieces (lane rule 5)
- **Current design:** `bi` 1 (owner, 27 Nov); till redesign spec §4 and §14.4; sent-dish sheets spec §2, §3 and §8 (1 Dec);
  one refund window §6, frame 1b (owner, 8 Dec): no Cancel or Discount on a closed bill;
  c3 to c5 (8 Dec; built and approved 12 Dec). A1984 `b4` (9 Dec) keeps a TAP opening the dish's sheet; holding is ours.
- **Pieces:** `wt-selecting-header`, `wt-foot-button-bar`, `OrderSelection` and `Gestures`, `followRow`, `wt-step-sheet`,
  `wt-answer-row`, `reason-steps.ts`, `approvalStep`, `orderStep`, `till-move-station-sheet`. Nothing new is drawn.

## Others
- It changes what #5805 made a hold do (open the dish): a hold now selects, and a tap still opens.
- Lane K's A1984 PR 6 changes the same rows; whoever lands second rebases. Each phone and wide till, per one-UI rule.

---

## 9d-3 PR 2: cancel several sent dishes in one request (box only; nothing on screen)

Part of the plan above (cleared 12 Dec 20:46). Code read at main `06927e19ef`. A fresh reader
built the loop as a scratch function on 12 Dec (main `0bf3e338fc`), ran it on real fixtures and said BUILD WITH CHANGES; its
eight changes are in. The scratch code was not kept.

**Result:** the till can send one request that cancels several sent dishes of one unpaid table bill, all or none, with one
reason and one manager PIN. PR 3 puts it on the screen.

### Route
`POST /api/parties/:id/cancel-items`, in a new file `apps/server/src/cancel-items-api.ts` (the route) beside
`cancel-items.ts` (the work), mounted where `mountLineCancelApi` is. Body:
- once: `submissionId`, `expectedEdit`, `expectedPartyRevision`, `expectedBillRevision`, `outcome` (`remove_charge` or
  `keep_charge`), `preparationStarted?`, `reasonId?`, `note?`, `approver?`, `closeConfirmed?`
- `dishes`: 1 to 100 of `{ lineId, lineIds?, expectedContext }`, no line named twice across `lineId` and `lineIds`. No quantity:
  each dish goes with everything on it still cancellable, as the sheets open without How many.

No `refundHandoff` and no `withFree`: paid bills are left out. A bill that is settled when read is refused
`tab.not_open` (`assertTabOpen`; 2026-12-13, as built in PR 4: another party's settled bill is refused `bill.other_party`
first), checked INSIDE the replayed command, so a retry after a lost reply to a request that closed
the bill is answered, not refused. The check is explicit because `cancelItem` accepts `keep_charge` on a paid bill. Every dish must be on the one bill.
Answer: `{ revision, billRevision, invoice? }`. Share `parseAsk`'s field checks with `line-cancel-api.ts` by moving them to
`line-cancel-input.ts`, not by copying.

### The work
One transaction, one replay key (`runServiceCommand`, party scope, kind `line.cancel-items`), as `finishPartyService` does, with
`requireReopenedBillParty(tx, id, expectedEdit.billId)` as its last argument, as `line-cancel.ts` passes it: without it a
reopened bill at a finished table is refused `party.not_open` (run by the reader).
Unlike Finish table, trading admission is checked by each `cancelItem` and by the issue step, not before the replay lookup, so
a resend is answered even once the box has stopped admitting writes. A row's `lineIds` are compared whatever their order.
Before the first write: the bill is open, the two revisions match, and EVERY dish's `expectedContext` still holds
(`requireRowCancellationContext`).
For each dish, in line order, call today's `cancelItem` with:
- the party's revision as the previous dish's cancel returned it, and the bill's re-read before each dish
- its context and its still-cancellable quantity re-read. **Set menus:** cancelling one dish can regroup the bill, so a row's
  portions stop being one row (bill: 3 Soups and 1 Hake, a Daily menu of Soup and Hake plus a row of two Soups; cancelling
  the menu's Soup moves one Soup of the row into the menu, and the row is then refused `lineIds`). When a row is refused so,
  its portions still on the bill are cancelled one at a time, each with a freshly read context. That case alone prints one
  slip per fired portion, and leaves a record for each portion that was started, or that the request says was started; with the
  charge kept, every portion leaves one. Reordering does not avoid it.
- a submission id derived from the request's and the dish's line id, as Finish table derives it
- `preparationStarted` only for a dish fired to the kitchen (a component with `firedAt`); a dish never fired just comes off,
  with no reason recorded, since `cancelItem` refuses the flag on it (`invalid("preparationStarted")`)
- `completeAdjustment` left out, so no dish can close the bill by itself.

After the last dish, for `remove_charge` only, once, inside the outer command: `issueIfFullyPaid` and `replayPrepayMadeHere`, as
the single route calls them (it completes for `remove_charge` alone). The savepoint for the closing question is outside the
outer command, so nothing of it is left when the question is asked. `revision` and `billRevision` are read after issuing. The
same `bill.cancel_would_close` question unless `closeConfirmed`, naming the bill's total before the whole request and after
it. A refusal at any dish undoes every dish.

`keep_charge` with a dish never fired is refused whole, as `cancelItem` refuses it today.
For `remove_charge`, a reason is required before anything is written when any dish is started or `preparationStarted` is true.
For `keep_charge` it is optional (sent-dish spec §2, owner, 1 Dec).

**The PIN:** checked ahead once (`approverToCheck`), only for the started dishes of a `remove_charge`, stopping at the first that
needs approval, then handed to each dish as
Finish table hands it. A wrong PIN counts as one attempt. Each dish's record names the approver.

Do not change `issueIfFullyPaid`, `packages/core` or `packages/fiscal-verifactu`: if that looks necessary, stop and say so.
If `cancelItem` needs a change, keep it to a new optional argument; say why.

### Tests (failing first; `cancel-items-api.test.ts`, with the fixtures `line-cancel-api.test.ts` and
`finish-party-service.test.ts` use)
1. Two started dishes, one reason, one PIN: both charges come off; two records with the reason and approver; a kitchen slip
   for each; the bill's and the party's revision in the answer match what is stored.
2. A mixture: one started, one fired but not started, one never fired, "started, don't charge": the never-fired one leaves no
   record.
3. `keep_charge`, with and without a reason: both stay charged and neither is left to serve; with one never-fired dish it is refused and nothing changes.
4. All or none: the second dish's context is stale; the first is still on the bill, no slip is queued, no record is written.
5. The last unpaid dishes of a part-paid bill: the first request gets `bill.cancel_would_close` with the totals before and
   after ALL the dishes and changes nothing; with `closeConfirmed` one invoice is issued, once.
   A bill that only passes through "fully paid" between the first and the last dish is judged on its end state.
6. Sent twice with one `submissionId`: the second answers the same and cancels nothing more, also when the first closed the
   bill, and when the first was answered with the closing question and then resent with `closeConfirmed`; the same id with another dish
   list is refused as a reused id is today.
7. A PIN where only the SECOND dish needs approval: worked out once, outside the write lock (model:
   `line-cancel-api.test.ts:1099`). A wrong PIN: refused, nothing changed, one attempt counted. No PIN where one is needed: `adjustment.approval_required`.
8. Refused: a settled bill, a dish of another bill, a line named twice, 0 dishes, 101 dishes, a whole set menu, a stale party
   or bill revision, a person whose device profile cannot take orders, a table outside the device's zones.
9. Two dishes of one set menu together; a grouped row (`lineIds`) beside a single dish; and the 3 Soups and 1 Hake bill above,
   both "not started" and "started, don't charge".
10. A reopened bill at a finished table (the `reopened-party-guard.test.ts` fixture).
11. Prepay "made here" replay for several dishes (model: `line-cancel-api.test.ts:1207`), and `keep_charge` on a part-paid
   bill, which must not try to close it.

Golden huella and `inmutabilidad` unedited. The server suites for line cancel, adjustments, Finish table and part payments run
whole. Route lists: `till-api.profile-actions.test.ts` fails until the route is added; add it by hand to
`till-api.profile-zones.test.ts`, `till-device-proof.test.ts` and, since it can issue an invoice,
`fingerprint-refusal.implicit.test.ts` (nothing reminds you of those three). Not to disk-full's open list. No
`pnpm protection-list`: no schema change and not an A1308 slice.
