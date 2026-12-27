# A2492 · Mark sent dishes served at Finish table

## Reuse search

`rg 'markServed|serveListed|dishReleased|switchBill'` found the split and print actions.
Current orders already covers paid bills and marks which dishes can be served, including
the check for held extras (`apps/server/src/order-group-reads.ts:512–528,743`).
Reuse that and the split’s **Mark sent dishes served**. Opening Bill 2 via
`finish-table.ts` would take an extra press and need new wording.

## Reproduction

Lane I used a running server and Chromium at `277a6f3a54`. Simulated SumUp phone payment moved
Octopus to Bill 2. After cash settled the rest, the till opened Bill 2. On Bill 1, **Finish table**
returned 409 `party.unserved_dishes` with cancellation choices only. “Finish Table s1” /
“1 dish not served on Bill 2” / “Octopus”. Five more presses reached empty Tables —
**Close → Table s1 · Bill 1 → Bill 2 → Serve all → Finish table**.
Lane I’s `receipts/a2492/screen.txt` shows the sheet (488–501), Served (852) and empty
Tables (888). The probe looked for Open Bill 2 after leaving the table. Disregard that assertion.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), Taking dishes off a bill, `c7`, `c7b`, `c11`
  and [One refund window](../specs/2026-12-08-one-refund-window-design.md) O17, owner approved 8 Dec 2026.
  Keep the cards free of grey explanations (23 Dec).
- Order `b1`, `b6` and [order screen §2](../specs/2026-12-09-phone-order-screen-quieter-design.md#2-the-dishes-done-then-what-needs-doing-then-the-new-order), owner approved 9 Dec 2026.

## Pieces used

- Use the `wt-button.ts` action from `widgets/cancel-credit-dialog.ts` once above the bill groups.
  Keep `wt-step-sheet.ts`, `wt-choice-tile.ts` and `wt-foot-button-bar.ts` (`packages/ui/src/components/`).
- Keep `state/bill-state.ts` labels, `dish-format.ts` counts, `cancel-sheet.ts` amounts,
  `reason-steps.ts`, `approval-step.ts` and `recovery-refusal.ts`.

## One change

1. Before building, get lane P’s review of the drawing and words, then watcher clearance.
2. In `till-app-parties-closing.test.ts`, first see **Serve Bill 2 from Bill 1** fail.
   Assert only the listed, released remainder goes to Serve. No cancellation, refund or second Finish.
3. In `screens/finish-table.ts`, match listed lines to grouped and ungrouped Current orders by ID.
   Reuse `servableDishes`, `serveListed`, the existing permission and `meal_end.mark_served` in all
   six languages. Follow `screens/cancel-credit.ts` for the party request and refusal. On success
   dismiss, refresh and offer the usual Served bar with Undo. Keep Bill 1 selected. Leave prices, invoices and splitting alone.
4. In `widgets/finish-table-dialog.ts` and its tests, preserve the leave check for edited answers.
   Disable Serve while busy, loading reasons or awaiting confirmation. Hide it during approval or without eligible dishes.
   Update all five guides. Repeat the run expecting **Mark sent dishes served → Finish table**.
   Get lane P’s pass before requesting landing.

Lane P drew the action and the existing served notice on 27 December. The watcher cleared
sharing the success handling in `table-service-actions.ts` at 05:16 that day. Verify Undo
reverses only the portions just served from the sheet.

The watcher cleared Lane P’s first read on 27 December at 05:26. Identify held dishes in
all six languages, put the spinner on Serve, and keep ticketless sent dishes distinct from
unsent ones. Cover these and rereading after a lost reply or changed table in the till tests.

Land-check:
product: 45-155
tests: 55-185
files:
- apps/till/src/widgets/finish-table-dialog*.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/screens/serve-at-finish.ts
- apps/till/src/state/bill-windows.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/till/src/i18n/strings/settlement-eu.ts
- apps/till/src/screens/table-service-actions.ts
- apps/till/src/till-app.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/plans/2026-12-27-i-a2492-finish-table.md
