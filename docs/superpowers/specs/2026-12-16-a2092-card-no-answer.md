# A2092 · When a card reader gives no answer

**21 December update.** Lane P’s `2026-12-16-card-no-answer/NOTES.md` line 3
records the owner’s “Yes, build it” on 17 December at 09:39 for A2093 frames
10–14 and 20–23. This settles the earlier references to waiting for approval.

## Card payments on 16 December and the watcher’s 22 December update

**When the reader gives up, you choose whether to take another payment or count the card
as paid.** The owner’s 18:17 correction (“even with the payment as pending”, Lane E queue,
A2092) supersedes 18:14’s automatic “Not paid” and [A764’s hold](../../backlog/payments.md#decisions-and-deliberate-limits).
Use the agreed wait from dispatch, two minutes for SumUp and one for Stripe.
Losing the connection or reopening Pay does not restart the wait. There is no extra countdown.

While a €60 card waits on a €120 bill, take the other €60 by card, **Cash** or **Other
card machine**. Only a hold covering everything left during collection greys the latter two. A new card
cannot charge the held amount either. For a second card on the rest, the red line comes
above **Take another** (#6178 at 17:58, A2091 frames 1, 5–7).

Every screen showing an unanswered card offers **Check again**, even without a reader.
Checking never charges the card or cancels an existing payment. On 22 December the watcher
revised the 16 December decision for shared Pay (A2263). If the box has no record of the
request, it blocks that request from charging later before it offers all payment methods again.
The answer stays unconfirmed if the box cannot find the bill or the bill still carries the
copy mark, even after it has ended. Direct Counter and the older tender screen still treat
a missing payment as unconfirmed. A signed-in person in the bill’s zone can check without
permission to take payments. Replace and Count as paid still require that permission.
The box checks every minute while connected and resumes after outages. Stripe’s separate
background check can cancel a waiting payment. Manager resolution remains available.

## Choice and late answers

Lane P’s A2093 drawings (18:32) await approval. When the agreed wait ends, enable all payment methods for a replacement.
Show the last check and both choices together. Leaving keeps the choice open across tills.
The timeout itself releases nothing. Keep Defer payment and Reopen bill unavailable while
any card is unresolved so the answer stays with the original bill.

| Your choice | Charged later | Not charged later |
| --- | --- | --- |
| **Count as paid** beside Check again. Leave the reader alone. | Replace the assumed amount with the actual amount once. | Restore the shortfall in **Find a bill**. |
| Take another payment at the foot. Keep the first card as **No answer**. | Record both. Any excess is **Overpaid** for staff to refund. | Keep the replacement and clear No answer. |

On replacement, request Stop only for an identifiable checkout. If you cannot identify it,
Stop is unavailable. Check for a result. Apply any definite answer first.
Otherwise release just that card’s hold as you accept the replacement request. Record who
chose and when. Counting or replacing €60 on €120 leaves €60, including a guest’s share
or selected dishes. Apply a smaller charge to the bill first. A missing tip creates no debt.
Never refund automatically for these choices.

## Receipt proposal and rules for late answers

1. **Receipt (awaiting the owner’s decision on A2093).** When coverage includes a pending card, keep the order placed and
   show Paid with Pending and no tick. Issue and print or email one receipt through existing
   deferred issuance. Settle only on confirmed funds. Collect a later shortfall on that same
   sale. Keep issued records and invoice numbering intact.
2. **Totals.** Count actual payments and tips once on the business day of `received_at`,
   even if later than the invoice day. Exclude assumptions (`packages/reporting/src/cash-up.ts:114–121`).
3. **Notices.** Even with Pay closed, show one notice per affected bill for a shortfall or
   excess. “S/101 · The €60.00 card payment was not charged. €60.00 is still owed.”
   Use the actual difference for a partial charge or Overpaid. Clear when resolved.
