# A2492 · Open the other bill from Finish table

## Reuse search

Serving in the sheet would need live groups and quantities for every open or paid bill.
`sent-orders.ts` and `table-service-actions.ts` check the selected bill. Reuse
`host.switchBill(id)` in `finish-table.ts` to reach those controls.

## Reproduction

Lane I used a running server and Chromium at `277a6f3a54`. Simulated SumUp phone payment moved
Octopus to Bill 2. After cash settled the rest, the till opened Bill 2. On Bill 1, **Finish table**
returned 409 `party.unserved_dishes` with cancellation choices only. “Finish Table s1” /
“1 dish not served on Bill 2” / “Octopus”. Five more presses reached empty Tables —
**Close → Table s1 · Bill 1 → Bill 2 → Serve all → Finish table**.
Lane I’s `receipts/a2492/screen.txt` shows Tables. The final assertion in `run.log` failed.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings), Taking dishes off a bill, `c7`, `c7b`, `c11`
  and [One refund window](../specs/2026-12-08-one-refund-window-design.md) O17, owner approved 8 Dec 2026.
  Keep the cards free of grey explanations (23 Dec).
- Order `b1`, `b6` and [order screen §2](../specs/2026-12-09-phone-order-screen-quieter-design.md#2-the-dishes-done-then-what-needs-doing-then-the-new-order), owner approved 9 Dec 2026.

## Pieces used

- Extend `widgets/finish-table-dialog.ts` with `wt-button.ts` beside each other bill’s heading.
  Keep `wt-step-sheet.ts`, `wt-choice-tile.ts` and `wt-foot-button-bar.ts` (`packages/ui/src/components/`).
- Keep `state/bill-state.ts` labels, `dish-format.ts` counts, `cancel-sheet.ts` amounts,
  `reason-steps.ts`, `approval-step.ts` and `recovery-refusal.ts`.

## One change

1. Before building, get lane P’s review of the drawing and words, then watcher clearance.
2. In `till-app-parties-closing.test.ts`, watch **Open Bill 2 shows Octopus still unserved**
   fail for the missing button. Staying must keep Bill 1 and any edited choices.
3. After the usual unsaved-changes check, dismiss the sheet and switch by bill ID.
   Never serve, cancel or close automatically. Leave invoices, prices and splits alone.
4. Update the label and `table-service.md#finish-paid-table` in English, Spanish, Catalan,
   Valencian and Galician. Rerun the test and confirm **Open Bill 2 → Serve all → Finish table**
   takes three presses. Get lane P’s pass before requesting landing.

Land-check:
product: 15-45
tests: 25-75
files:
- apps/till/src/widgets/finish-table-dialog.ts
- apps/till/src/screens/finish-table.ts
- apps/till/src/till-app-parties-closing.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/plans/2026-12-27-i-a2492-finish-table.md
