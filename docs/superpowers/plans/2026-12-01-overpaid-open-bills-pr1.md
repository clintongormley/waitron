# Overpaid open bills · PR 1

The watcher assigned the first server slice on 1 December at 05:26 and cleared it at 05:49 in
Lane F questions.md. The owner's answers in `desk/done/20261124-2247-L-overpaid-open-bills.md`
(24 November) were "y" at 23:09 to the five points and "yes build it, and make the cash back an
assignable permission" at 23:2x to the revised design.
[Design §§1, 5–6, 8, 10–12](../specs/2026-11-24-overpaid-open-bills-design.md).
Main includes Till Give money back #4300 (`787644b5f502530bffab35ea875ef270376b1f34`), its
cleanup #4344 (`c19dad836f1cdad2b678941a0b148291003332ca`), and A1515-1 PR 2 #4280
(`584f5fc894bb4694af4b30ed0237d8b672fffedf`).

A cancel, discount, held-order edit, move or split may leave an uninvoiced bill with extra money.
The existing balance shows zero due and the extra to give back or keep as a tip, as in drawings 1
and 5. More dishes can use the extra. The bill must cover its advances (payments with their own
receipt). Cancelling to empty is allowed. Moving the last dish off a bill holding money is refused.

## Server work

- Replace `bill-payment-rows.ts` edit-only excess checks and discount snapshots with the existing
  `refuseBelowAdvances` in `bill-advances.ts`. Check the effective total after set-menu regrouping
  and held discounts in `working-order-{removal,line-edits,open}.ts`, `set-menu-dish-release.ts`
  and `bill-discounts-give.ts`. Keep the bill ID and exact shortfall in `bill.below_advances`.
- In `adjustments-apply.ts`, check the proposed effective total in preview and the same rule on
  write. Use `plan.asked.after` for a whole-bill discount. For a line edit with held discounts,
  use `withWriteUndone` around the existing line writes and read `storedOrderTotal`. Keep the
  recorded cancel reduction. A1621 D12's discount list goes with the old refusal.
  `bill.below_advances` carries no discount list.
- In `bill-actions.ts`, `table-actions.ts` and `working-order-transfer.ts`, check edited sources
  and existing destinations after regrouping and discount sharing. Read `takesEveryDish` before
  the move, including a loose split leaving a draft. After the in-flight and advance checks,
  refuse an emptied source as `bill.received_exceeds_total {workingOrderId, excess}` for plain
  applied money or `bill.payments_received {workingOrderId}` for a tip-only balance. Reuse the
  advance check in `pay-for-items.ts` and keep its all-items refusal.
- Keep payment-in-progress checks, refund and settlement paths, and the existing payment and
  closing limits. A bill that still has extra money files nothing on the edit. The existing
  refund, tip and exact-payment paths settle it. Move and Split may show a generic advance
  refusal until PR 4 adds edit-specific wording and removes the till's cancel-below-paid prompt.

## Test first

- `bill-overpaid.test.ts` and `bill-payments-api.test.ts` cover an edit leaving extra and no
  invoice, a later exact settlement filing once, and cancelling to empty, refunding, then
  finishing with no filing. Move the reservation assertion to a balance read. Run the existing
  pending-payment and refund cases for each affected write guard. Add only missing cases for a
  distinct guard, with the refusal code and no changed rows.
- `adjustments-bill-payments.test.ts`, `bill-discounts-{api,give}.test.ts` and
  `advance-money.test.ts` compare preview and write. Cancel the €12 dish on a €20 bill with
  €5 held off and €5 paid. A plain payment leaves €2 extra. An advance refuses by €2 and the
  bill stays as it was. Cover a held percentage discount added after a part payment (A1621 D12).
- `set-menu-dish-adjustments.test.ts` and `set-menu-regroup-paths.test.ts` cover D25. Cancel
  Hake on a €14 Daily with €10 paid and keep Soup at €6 with €4 extra. Keep the D24 reduction.
- `move-dishes.test.ts`, `party-table-actions.test.ts` and
  `reopen-with-advance.bill-actions.test.ts` cover a partial move, last-dish refusal and
  rollback below an advance. Run the declined-card put-back in `pay-for-items.card.test.ts`
  with a remaining advance, and pin the Counter checkout rollback in `bill-payments-api.test.ts`.
  Reconcile the 17 files referencing the old error by caller, keeping whole-bill move controls.

Run the affected server files and typecheck. With both fiscal suites untouched, run
`pnpm --filter @waitron/fiscal-verifactu exec vitest run src/write-path.e2e.test.ts src/inmutabilidad.test.ts`.
Estimate +120/−80 production lines and +250–360/−140–230 test lines. Update `docs/backlog.md`.
PRs 2–4 cover day close, cash for card and till controls. PR 1 reuses the schema and filing paths.
On its own, PR 1 lets more edits leave an overpaid bill open with no receipt or alert at day close.
PRs 1 and 2 land separately and ship together in the first version that reaches venues.
Two Claude run-it reviews, a fresh read of fixes and exact-head CI precede the owner’s landing.
Relay D25 to Lane B.
