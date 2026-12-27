# A2521 · Change a paid collection order before preparation

## Reuse search

- **If preparation starts or falls due while paying, keep the order unchanged.** Stop checkout, return any extra charge to its card and file nothing for the attempt.
- Traced `apps/server/src/collection-cancel*.ts`. Reuse the order key, deadline and replay checks. For edits extend staff’s `bill-reopen.ts` → `bill-reopen-change.ts` → `bill-reopen-close.ts`. Table edits (`guest-dish.ts`) exclude paid dishes.

## Current design

- Owner, 27 Dec 2026 18:16, “Yes, but only the pencil”. Lane P’s `designs/a2520/round-2` frames 7–11 supersede round one and A2510’s read-only order. Keep c1 frames 1–2 and [online ordering §5](../specs/2026-12-22-online-ordering-design.md#5-collection), approved 22 Dec, built pages approved 24 Dec (`DESIGN.md:4843–4875`).

## Pieces used

- `git show feat/g-a2510-guest-order` (dbff1bbf88), `apps/customer-menu/src/`. Extend `collection-received.ts` and `guest-table.ts` rows, totals and history. Keep `formatClockTime`, `formatMoney`, × 1 and `customer-menu-dish.ts`’s tappable `editDishRow` (“Change Burger”, pencil/spinner). No hint.
- `guest-basket.ts` keeps choices, stepper, Save/Remove, `guest-amount.ts` weights and `guest-set-menu.ts` sets. Stage edits and **Add dishes** locally. Reuse `main.ts`’s `formMessage`, `wt-foot-button-bar` and `wt-button`. Undo all, Confirm or Pay. Empty invokes Cancel confirmation. At cutoff discard edits and restore Back to menu.

## What the guest authorises alone

1. In `customer-menu-public.ts` and new `collection-edit.ts`, extend `previewReopenedBill` (undo every write). Repeat inside the final transaction. Verify the signed order key, revision, receipt, price and trading clock before `prepare_at`, early release or cancellation. Preserve unchanged prices. Check additions and changed choices for sold out, combined maximum, routing and kitchen capacity at the booked time, counting the order once (`guest-order.ts`, `collection-times.ts`).
2. **More than the box holds.** Charge only the shortfall. In `collection-checkout.ts`, `online-payment*.ts` and `bill-payments-loop.ts`, keep one pending SumUp payment with draft, revision and request ID. End it at checkout timeout or preparation, whichever comes first. Decline or expiry leaves the order intact. Verify reference, currency and cents. Record a received bill payment without a new tender or settlement. Link its card row to the sale. Return rejected charges through the same bill refunds below. Keep existing recovery for charges after checkout release.
3. **Confirm or verified payment.** Reopen, apply dishes, reserve returns, close and queue email together. Roll back on refusal. Use the original recipient only (`partial-corrective.ts`, not the staff sender fallback). Exclude removals from kitchen and bag slip (`collection-release.ts`). Send returns after commit via `excessShares` and `bill-refunds.ts`. If one fails, keep the edit and show the debt (`bill.overpaid`). Reconcile uncertain returns before another payment or return, including after restart. Honour timely cancellation while awaiting the result. Retry only the unpaid balance.

## What gets filed

Independent examples in euros. Assume one €6 lemonade line and one €28.50 food line. Base + VAT per line (`packages/menu/src/pricing.ts:221–242`).

| Receipt | Card | Lemonade 21% | Food and coffee 10% | Filed |
|---|---:|---:|---:|---:|
| Original F2 | +34.50 | 4.96 + 1.04 | 25.91 + 2.59 | 34.50 |
| One fewer lemonade | −3.00 | 2.48 + 0.52 | 25.91 + 2.59 | 31.50 |
| Add coffee | +2.00 | 4.96 + 1.04 | 27.73 + 2.77 | 36.50 |

Store −2.48 base and −0.52 VAT or +1.82 and +0.18. File one corrected receipt (R5/S) replacing 30.87 + 3.63. A same-price dish swap files a zero change immediately. After a failed €3 return, adding coffee costs nothing further and leaves €1 due back. Cancelling instead returns €34.50 against a €31.50 credit.

**Watcher decision before build.** After a correction by differences, the box cannot restate the receipt (`core.sql:1025`, `bill-reopen-change.test.ts:562`). Recommend checking `correction-restatement.ts` before checkout and using the existing staff difference document where needed. Hiding edits would narrow the owner's request.

## Database proposal for lane L

- Rebuild the core starting database and reset venues. In `packages/db/src/schema/`, add nullable `guest_edit_id` to reopenings and service cancellations. In `bill_reopenings_reopener_ck` and `line_service_cancellations_actor_ck`, require exactly one of person, day close or guest edit. Guests have no staff authoriser or closer, close by email and remove only unstarted dishes. Pass the guest explicitly through `openCheckedBill`, `deleteDishes` and `correction-reopening.ts`.
- In `packages/db/triggers/core.sql`, freeze drafts in `bill_payments_guard_update`. Bind the request to order, version, payment or refund IDs and VAT figures in `bill_reopenings_check_insert` and `bill_reopenings_guard_update`. Extend `sales_customer_original_ck` and `sales_customer_correction_insert` (612–659) only for matching guest corrections. Allow automatic reissue only against that verified first correction (`record-correction.ts:700`).
- Extend `refunds_actor_ck` and `refunds_guard_update` for linked guest card payments. Cancel edited orders by reopening to zero (`fileWholeCredit`), preserving the cancellation timestamp. After coffee, credit −36.50 (R5/I) and return 34.50 and 2.00 separately. Leave unedited cancellation unchanged.

Future stages, tests first (1,200–1,800 product and 1,400–2,100 test lines plus generated database files). Check authority and VAT in database and `bill-reopen-change` tests, limits, replay, restart, returns, email and kitchen in `collection-view` and `bill-payments-loop`, then edits in `customer-menu-app`. Add a dated §5 note. Lane P owns DESIGN.md. No table changes. Lane L reviews before the owner decides.

```text
Land-check:
product: 0-0
tests: 0-0
files:
- docs/superpowers/plans/2026-12-27-a2521-paid-collection.md
```
