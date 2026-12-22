# SumUp's hosted payment page: what a test account showed

22 December 2026, for the [online ordering design](../superpowers/specs/2026-12-22-online-ordering-design.md), sections 7 and 10 (piece 1). Run against
SumUp's sandbox merchant M1Z03T0H (`"sandbox":true`, registered in Italy), with SumUp's own page driven in headless Chromium and
[SumUp's test cards](https://developer.sumup.com/online-payments/testing/). No real card or live account was used. Scripts, replies and pictures, on the owner's Mac only:
`~/waitron-campaign-shared/receipts/online-ordering-sumup-20261222/`.

## What happened

| Tried | Result |
| --- | --- |
| Create with `hosted_checkout.enabled` | 201, `PENDING`, with a `hosted_checkout_url` |
| Create again with the same `checkout_reference` | 409 `DUPLICATED_CHECKOUT` |
| Find by our own reference (`GET /v0.1/checkouts?checkout_reference=`) | Found |
| Pay with a card | `PAID`, one `SUCCESSFUL` transaction |
| After paying | SumUp's own "Payment successful" page. **Nobody is sent back**: 30 seconds later the page was still there. A "Back to merchant website" button holds our `redirect_url` |
| Declined (€11.00 always is) | `FAILED`, and the page offers **Try Again** |
| **Bank declines, then another card on the same page** | **`FAILED`, then `PAID`** |
| Cancel an unpaid one (`DELETE`) | 200, then `EXPIRED`. Cancelling again: 409 `CHECKOUT_EXPIRED` |
| Cancel a paid one | 409 |
| Cancel after a decline, then Try Again with a good card | 200; the card is refused; stays `EXPIRED` |
| Cancel while the customer has the page open, then they pay | The card is refused; stays `EXPIRED` with no transaction |
| **Cancel while the customer is at the bank's check** | **409, still `PENDING`. They then approved, and it became `PAID`** |
| Customer closes the page at the bank's check | `PENDING`, with a `PENDING` transaction, and cancelling answers 409. Still so after 4 minutes |
| Two phones open the same page and both pay | One `SUCCESSFUL` transaction; the second phone is told Payment Declined |
| Refund €2.30, then €10.00, of €12.30 | 201 each; `amount` is in cents |
| Refund €1.00 more | 400 `max_amount`, `max_refundable_amount` 0 |

## What it means for the build

1. **Only `PAID` and `EXPIRED` are final.** `FAILED` is not: the same page can still take the money.
2. **A time, a dish or a bill is released only after SumUp answers 200 to the cancellation, or reports `EXPIRED`.** A 409 means the payment may still go through: ask for
   the result, and if it is still `PENDING`, keep holding and keep asking.
3. **The box must find the result by itself.** The customer may never press the button on SumUp's last page.
4. A lost reply to a creation is recovered by looking up our own reference, not by creating a second one with a new reference.

## Not shown

- **SumUp's notification (`return_url`).** No temporary public address could be made to work that day, so nothing was tested. It waits for a real address through Cloud.
- How long a payment left at the bank's check stays `PENDING`. SumUp says a page lasts
  [30 minutes](https://developer.sumup.com/online-payments/checkouts/hosted-checkout/); being timed.
- Apple Pay and Google Pay: both buttons were on the page, neither was used.
- Anything on a live account, including whether Santet's own SumUp account may take online payments.
