# Part payments and an unanswered card payment

For a table bill, use **Items** for particular dishes, **An amount** for an amount
towards the bill, or **Split equally** for the people still to pay. Review the amount applied,
tip and change before taking payment. **Move dishes** with **+ New bill** puts whole dishes on
another bill; a part-paid bill's dishes may go too, as long as what stays still covers what it has
been paid, a card payment in progress included.
**Items** moves the chosen dishes to a bill of their own, paid at once; it reopens a printed
bill first. Choosing every dish left to pay pays the whole bill.

These are the current table-payment actions. The separate payment-window and bill/table
redesigns remain pending until their implementations land.

## Check the same payment after a lost answer

Choose **Check again** before taking payment again. If the reader stops waiting
and **Count as paid** appears, you can count the card towards the bill while the box keeps
checking it. A later decline leaves the balance due again. If you take a replacement payment
instead and both payments go through, refund the excess.

To investigate an unknown result, ask a manager to open **Check card payments** under **Sales and tax** on the dashboard. Under **Bill payments**,
check the listed payment with its provider. If the answer remains unclear, keep the bill unresolved
and check the provider's transaction or ask its support.

For example, losing the page's reply after the customer uses the reader does not tell you
whether the provider took the money. Check that transaction before asking the customer to pay again.

## Record a confirmed provider outcome

First check the specific payment or refund in the provider's dashboard or with its support.
An empty dashboard or unchanged total is insufficient.

Choose **Record confirmed outcome**, select the confirmed result, enter the
provider-confirmation note and manager PIN, then save. Recording a confirmed result describes
what happened at the provider; it is not a request to take or refund money.

If you record a card refund as **Not refunded**, the box keeps checking for a week
from the time it sent the request. If the provider gives the pending refund a number,
the box keeps checking daily after that week. A late confirmation changes the recorded
outcome. Check the bill before giving cash back, as the guest could receive both refunds.

## Resolve a held payment with a different amount

Use [Resolve a held card payment](../../apps/server/src/guide/en/modules.md#resolve-held-payment)
to check the amount and record **Refunded** or **Put on a bill** with a manager PIN.

## Print a refund acknowledgment

Open a completed refund from the bill’s payments or, once invoiced, in **Bills**. Choose
**Print** for the first copy. For seven days, you can reprint it from
**Print queue** on the dashboard. Choose **Older print jobs** to see past the latest 100.
A bill refund keeps its payment reference after you issue the invoice. The first print uses the
bill’s receipt language or the venue default. A refund from a receipt keeps the original
invoice number and defaults to its receipt language.

## Implementation references

The [table screen](../../apps/till/src/screens/till-table-order-screen.ts) and
[payment dialog](../../apps/till/src/widgets/bill-pay-dialog.ts) supply the payment choices.
The [Check card payments page](../../apps/dashboard/src/screens/payments-screen.ts) supplies
provider checks, confirmed outcomes and held-payment records. Their labels and required
confirmation wording live in the [till](../../apps/till/src/i18n/strings.ts) and
[dashboard](../../apps/dashboard/src/i18n/strings.ts) strings.
