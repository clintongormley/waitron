# A2375 · The guest’s phone while staff review again

## Reuse search

On #7577 (`6625bb3d4d`), `payGuestOrder` saves the revision. The phone ignores renewed waiting (`main.ts:882`). Allergy withdrawals look like ordinary ones (`guest-send.ts:655,845`).

## Current design

[DESIGN.md](../../../DESIGN.md#current-drawings) 5066–5103, 5183–5209. Owner approvals in December 2026 include [Online ordering §6](../specs/2026-12-22-online-ordering-design.md#6-table-codes) and s1 2–4, s6 1–2 (22nd), sending (24th), **Change order** (25th) and A2375 `4-waiting`, `5-accepted` without a deadline (26th). The watcher settled both changes below on 27 Dec (lane I’s `questions.md`, 21:14 and 21:27).

## Pieces used

Keep the rows and `formatMoney` in `customer-menu-place.ts`, the announcement and `wt-button` actions in `main.ts`, and `guest-table-party.ts`’s `wt-step-sheet` with Remove and Call waiter.

## Smallest change

- [ ] In `guest-send.ts`, only when `details.reviewedAt` is set, return surviving dish keys, prices and total to the ordering phone on both waiting and pay. Pair dishes with non-null prices, one per set (`guest-order.ts:296–300`). In `guest-table-send.ts` pair original body keys with guest rows once and keep each key through further cuts. Discard stale replies before saving.
- [ ] Update both the saved and open summary, including when staff accept between polls. Set `needsWaiter` true. Call `table-checkout.ts`’s `closeOrderForm` on every waiting reply and on a changed payable order. Leave submissions alone. Announce the change, keep Change order and show Pay with the revised total only after acceptance.
- [ ] At Staff Pay or repeat Accept, close an order with an unseen allergy match. Save a distinct reason for the phone’s existing refused reply. In `applyRefusal` bypass the generic refusal so a free table keeps its order target. Reuse the draft move and refresh in `customer-menu-live.ts`. Restore answers from the pending body without a refusal argument to `TableParty.restore`. Keep the basket. After checking again, open **Contains a selected allergen** for matching dishes only. The guest decides.

## Checks

First fail `guest-send.test.ts` on two revisions, one price per set and missed warnings at both actions. In `customer-menu-app.test.ts` use `payFirstBasket` for direct Pay, a stale open form, €8 left, acceptance between polls and reload before the reply. At a free table check the milk sheet opens unaided with both dishes kept and nothing sent. Ordinary withdrawal stays quiet. Rerun each file separately with `--maxWorkers=2`. Send both themes at 390 px and wide in English and Spanish to lane P, who owns DESIGN.md.

Rooms stay closed. Leave permissions, payment rules and renames alone. Update the shared backlog after landing.

On 27 December at 22:59 the watcher cleared the larger ranges below for the notices and the review fixes (Lane I, questions.md). The phone names missing dishes and shows the changed total when a remaining price changes and the total differs from the original.

```
Land-check:
product: 80-190
tests: 100-260
files:
- apps/server/src/guest-send.ts
- apps/server/src/guest-send.test.ts
- apps/customer-menu/src/guest-table-send.ts
- apps/customer-menu/src/guest-table-send.test.ts
- apps/customer-menu/src/guest-basket.ts
- apps/customer-menu/src/table-checkout.ts
- apps/customer-menu/src/customer-menu-place.ts
- apps/customer-menu/src/customer-menu-page-styles.ts
- apps/customer-menu/src/main.ts
- apps/customer-menu/src/customer-menu-live.ts
- apps/customer-menu/src/customer-menu-refusal.ts
- apps/customer-menu/src/customer-menu-app.test.ts
- docs/superpowers/plans/2026-12-27-i-a2375-phone-review.md
```
