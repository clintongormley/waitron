# A2521 · Change a paid collection order before preparation

## Reuse search

- **Preparation due or started while paying?** Keep the order unchanged. Stop checkout, return any extra charge to its card and file nothing for the attempt.
- Traced `apps/server/src/collection-cancel*.ts`. Reuse the private key, Cancel deadline and replay checks. Cancellation credits everything. For edits extend staff’s `bill-reopen.ts` → `bill-reopen-change.ts` → `bill-reopen-close.ts`. Table edits (`guest-dish.ts`) exclude paid dishes.

## Current design

- Owner, 27 Dec 2026 18:16, “Yes, but only the pencil”. Lane P’s `designs/a2520/round-2` frames 7–11 supersede round one and A2510’s read-only order. Keep c1 frames 1–2 and [online ordering §5](../specs/2026-12-22-online-ordering-design.md#5-collection), approved 22 Dec, built pages approved 24 Dec (`DESIGN.md:4843–4875`).

## Pieces used

- `git show feat/g-a2510-guest-order` (dbff1bbf88), `apps/customer-menu/src/`. Extend `collection-received.ts` and `guest-table.ts` rows, totals and history. Keep `formatClockTime`, `formatMoney`, × 1 and `customer-menu-dish.ts`’s tappable `editDishRow` (“Change Burger”, pencil/spinner). No hint or gap.
- `guest-basket.ts` keeps choices, stepper, Save/Remove, `guest-amount.ts` weights and `guest-set-menu.ts` sets. Stage edits and **Add dishes** locally. Reuse `main.ts`’s `formMessage`, `wt-foot-button-bar` and `wt-button`. Undo all, Confirm or Pay. Empty invokes Cancel confirmation. At cutoff discard edits and restore Back to menu.

## What the guest authorises alone

1. **Preview and final write** (`customer-menu-public.ts`, new `collection-edit.ts`). Recheck key, revision, receipt, price and trading clock before `prepare_at`, cancellation or early release. Preserve prices on unchanged dishes. Check additions and changed choices for sold out, combined maximum, routing and kitchen capacity at the booked time. Count this order once (`guest-order.ts`, `collection-times.ts`).
2. **More** (`collection-checkout.ts`, `online-payment*.ts`, `bill-payments-loop.ts`). Save one pending SumUp payment per order with draft, revision and request ID. Start its timeout at checkout. Declines allow retry. Expiry changes nothing. Verify reference, currency and cents. Return any unapplied charge.
3. **Confirm or verified payment.** In one transaction reopen, apply dishes, link extra payment to the original sale or reserve returns (`excessShares`, `bill-refunds.ts`), close and queue email to the original address. Keep settlement and its original payment intact. Exclude removals from kitchen and bag slip (`collection-release.ts`). Roll back on refusal. Send returns afterwards. Failure leaves the reduction standing and refund due. After restart check unknown outcomes, alert staff and retry only confirmed shortfalls.

**Independent examples in euros.** Assumed takeaway rates, base + VAT rounded per line (`packages/menu/src/pricing.ts:221–242`).

| Receipt | Card | Lemonade 21% | Other 10% | Filed |
|---|---:|---:|---:|---:|
| Original F2 | +34.50 | 4.96 + 1.04 | 25.91 + 2.59 | 34.50 |
| One fewer lemonade | −3.00 | 2.48 + 0.52 | 25.91 + 2.59 | 31.50 |
| Add cortado | +2.00 | 4.96 + 1.04 | 27.73 + 2.77 | 36.50 |

`recordCorrection` stores the difference. For each example file one corrected receipt (R5/S), replacing 30.87 + 3.63 with the new totals above (`packages/fiscal-verifactu/src/restatement-record.ts:76–86`). Email via `partial-corrective.ts`. `sale-payments.ts` counts both payments less completed returns. Correct the original against its latest version each time. Equal price saves immediately, including changed lines or VAT. **For the watcher** — after a correction by differences, staff’s path files only the difference (`bill-reopen-change.test.ts:562`, `core.sql:1012`). Resolve the single-receipt gap before building. No new fiscal rule.

## Proposed database changes · lane L reads first

- `packages/db/src/schema/` and `packages/db/triggers/core.sql`. Freeze drafts in `bill_payments_guard_update`. Distinguish guests from staff and day close in `bill_reopenings_reopener_ck` (`bill-reopenings.ts:104`) and `line_service_cancellations_actor_ck`. Bind request, latest receipt, payment/refund IDs and VAT changes immutably in `bill_reopenings_check_insert` and `bill_reopenings_guard_update`.
- Extend `correction-reopening.ts`, `sales_customer_original_ck` and `sales_customer_correction_insert` (612–659) only for that guest reopening and matching amounts by rate. Extend `refunds_actor_ck`, `refunds_guard_update` and `invoice_correction_refunds_require_sale_refund` for linked guest card returns. Replace cancellation’s single-payment checks in `collection-cancel*.ts` and SQL. Count each remaining balance once in `invoice-correction-legs.ts`, `closed-bill-money.ts` and `correction-approval.ts`. After coffee, refund 34.50 and 2.00 before filing −36.50 (R5/I), zeroing each rate.
- `packages/payments/src/store.ts:1075` expects confirmed checkout release. Extend `payments_customer_claim_ck`, `payments_guard_update` and SumUp’s `reconciler.ts` to claim an unapplied edit charge once without a sale link. **Rebuild core and payments starting databases. Reset venues. Do not plan to carry old data forward.**

**Future build** · 1,200–1,800 product lines, 1,400–2,100 test lines. Test first in `behavioural-triggers`, `collection-view`, `bill-payments-loop`, `bill-reopen-change` and `customer-menu-app` for forged links, limits, cutoff races, restart, replay, repeat edits, failed refunds, VAT, email and kitchen contents. No table changes or reorder. Watcher takes this to the owner, who lands it.

```text
Land-check:
product: 0-0
tests: 0-0
files:
- docs/superpowers/plans/2026-12-27-a2521-paid-collection.md
```
