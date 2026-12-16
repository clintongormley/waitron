# A2092 · When a card reader gives no answer

## What the owner decided on 16 December

**When the reader gives up, you choose whether to take another payment or count the card
as paid.** The owner’s 18:17 correction (“even with the payment as pending”, Lane E queue,
A2092) supersedes 18:14’s automatic “Not paid” and [A764’s hold](../../backlog/payments.md#decisions-and-deliberate-limits).
The box counts from sending the card, two minutes for SumUp and one for Stripe.
Losing the connection or reopening Pay does not restart the wait. There is no extra countdown.

While a €60 card waits on a €120 bill, take the other €60 by card, **Cash** or **Other
card machine**. Only a hold covering everything left greys the latter two. A new card
cannot charge the held amount either. For a second card on the rest, the red line comes
above **Take another** (#6178 at 17:58, A2091 frames 1, 5–7).

Every screen showing an unanswered card offers **Check again**, even without a reader.
It only asks the provider through the box. It never charges, even if the payment is missing.
The box checks every minute, continues after either choice and resumes after outages.

## Proposed choice and late answers · for the watcher

Lane P’s A2093 drawings (18:32) await approval. Show both choices and the last check time
on Pay, with no second question. Timeout alone neither releases the hold nor pays the bill.
Leaving keeps the choice open on every till. In Find a bill, keep Pay available and grey
out Defer payment and Reopen bill until an answer or choice.

| What you do | If the original card was charged | If it was not charged |
| --- | --- | --- |
| **Count as paid** beside Check again. Show **Pending** on Paid without a tick. | Replace Pending with the actual amount once. Show the tick for a full charge. | Restore the shortfall in **Find a bill**, even after the guest leaves. |
| Take another payment at the foot. Keep the original as **No answer**. | Record both. Show the excess as **Overpaid** for staff to refund there. | Keep the replacement and clear No answer. |

Keep the choice with its card, including a guest’s share or selected dishes. Counting
€60 leaves €60 to pay. Replacing it with €60 cash does too. Ask the reader to stop before
replacement. A stop request leaves the outcome uncertain. Record who chose and when.
Apply any intervening answer first. Never refund automatically.

**Should we adopt these proposals with A2093?** Issue and print or email the usual receipt
once when the bill is covered. Use the existing unpaid invoice path for money still pending.
Collect any shortfall on that receipt. No changes to fiscal records, numbering or filing.

Keep pending cards on the bill, outside card and tip totals. Count each actual payment
once on the business day of `received_at`, including a replacement
(`packages/reporting/src/cash-up.ts:114–121`).

If a counted card fails, show one staff notice per bill even with Pay closed.
“S/101 · The €60.00 card payment was not charged. €60.00 is still owed.”
Update the balance and clear the notice when nothing is owed.
