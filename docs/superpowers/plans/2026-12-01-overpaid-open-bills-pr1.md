# Overpaid open bills · PR 1

The watcher assigned the first server slice in Lane F questions.md on 1 December at 05:26.
[Design §§1, 5–6, 8, 10–12](../specs/2026-11-24-overpaid-open-bills-design.md).
Main includes Till Give money back #4300 (`787644b5f502530bffab35ea875ef270376b1f34`), its
cleanup #4344 (`c19dad836f1cdad2b678941a0b148291003332ca`), and A1515-1 PR 2 #4280
(`584f5fc894bb4694af4b30ed0237d8b672fffedf`).

## What staff get

A cancel, discount, held-order edit, move or split may leave an uninvoiced bill with extra money.
The existing balance shows zero due and the extra to give back or keep as a tip, as in drawings 1
and 5. Sending more dishes can use the extra. The bill must still cover its remaining advances
(payments with their own receipt). Staff can cancel every dish, but cannot move the last dish
off a bill that still holds money. Card payments and refunds in progress still block edits.

## Server work

- Replace `bill-payment-rows.ts` edit-only excess checks and discount snapshots with the existing
  `refuseBelowAdvances` in `bill-advances.ts`. Check the effective total after set-menu regrouping
  and held discounts in `working-order-{removal,line-edits,open}.ts`, `set-menu-dish-release.ts`
  and `bill-discounts-give.ts`. Keep the bill ID and exact shortfall in `bill.below_advances`.
- In `adjustments-apply.ts`, check the proposed effective total in preview and the same rule on
  write. Reuse the calculated whole-bill total or the existing rolled-back write probe where held
  discounts make the preview's line total insufficient. Keep the recorded cancel reduction.
- In `bill-actions.ts`, `table-actions.ts` and `working-order-transfer.ts`, check edited sources
  and existing destinations after regrouping and discount sharing in the same transaction. Keep
  the final-dish refusal on item moves and loose splits, including when a draft remains. Reuse the
  existing money-held check and preserve the named-source response the till uses. Share the
  advance check with `pay-for-items.ts`, preserving its distinct all-items and printed-bill paths.
- Keep payment-in-progress checks, refund and settlement paths, and the existing payment and
  closing limits. A bill that still has extra money files nothing on the edit. The bill can
  settle through the existing refund, tip or exact-payment path. Use the existing advance
  refusal. Move and Split may show a generic refusal until PR 4 adds edit-specific wording.

## Test first

- `bill-overpaid.test.ts` and `bill-payments-api.test.ts` cover an edit leaving extra and no
  invoice, a later exact settlement filing once, and cancelling to empty, refunding, then
  finishing with no filing. Keep the existing in-flight refusal and reservation assertions.
- `adjustments-bill-payments.test.ts`, `bill-discounts-{api,give}.test.ts` and
  `advance-money.test.ts` compare preview and write. Cancel the €12 dish on a €20 bill with
  €5 held off and €5 paid. A plain payment leaves €2 extra. An advance refuses by €2 and the
  bill stays as it was. Cover a held percentage discount added after a part payment (A1621 D12).
- `set-menu-dish-adjustments.test.ts` and `set-menu-regroup-paths.test.ts` cover D25. Cancel
  Hake on a €14 Daily with €10 paid and keep Soup at €6 with €4 extra. Keep the D24 reduction.
- `move-dishes.test.ts`, `party-table-actions.test.ts` and
  `reopen-with-advance.bill-actions.test.ts` cover a partial move, last-dish refusal and
  rollback when a source or destination drops below its advance. Reconcile other old refusal
  assertions by caller, keeping the pending-payment and whole-bill move controls.

Run the affected server files and typecheck. With both files untouched, run
`pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts src/inmutabilidad.test.ts`.
Estimate +120/−80 production lines and +220–320/−120–200 test lines. Update `docs/backlog.md`
and leave day close, cash for card and new till controls to PRs 2–4. This slice uses the existing
schema and filing paths. Build after Claude’s plan read and watcher clearance. Two Claude run-it
reviews, a fresh read of fixes and exact-head CI precede the owner’s landing. Relay D25 to Lane B.
