# A2023 · Confirm a card payment in Find a bill

## Reuse search

- Traced `orManagerFinalises` from [#5670](2026-12-08-a1945-collection-window-reader.md) through Pay and compared [A2092’s choices](../specs/2026-12-16-a2092-card-no-answer.md) with Dashboard confirmation in `payments-resolution-routes.ts:405–600`. Reuse confirmation for restored cards. Leave partial refunds and different amounts outside this step.
- A2023 covers only a restored bill with a pending card payment and no provider row. In **Find a bill**, the manager opens the step from that card and chooses **Received** or **Not charged** before **Paid on the old box** (`bill-payments-loop.ts:72–91`, `widgets/copied-bill-dialog.ts`). Follow [A2092 slice 3b](2026-12-16-a2092-card-no-answer.md) for timing. A counted card remains pending. No bill payment means no decision.
- A2023 adds no manager link to the approved A2093 frames 10–14 and 20–23. While SumUp is still attempting the charge, keep both manager answers blocked (`payments-resolution-routes.ts:569`) and show only A2093’s choices until the evidence changes.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Till §§7.7–7.13 ba–be (26 Nov), A1945 Task 0 P0–P2/C3–C4 (9 Dec), approval c5 (11–12 Dec), PIN rules (13 Dec).
- The owner answered “Yes, build it (Recommended)” on 17 Dec at 09:39 (`desk/done/20261216-1838-p-a2093-reader-gives-up.md`). **Count as paid** issues and prints the receipt immediately. A later **Not charged** leaves that receipt in place and puts the shortfall back on the bill.
- The watcher cleared this plan with corrections on 17 Dec at 10:27. Build only after A2092 slice 3b lands and the owner approves the A2023 drawings through P and the desk. **Owner lands.**

## Pieces used

- App paths start in `src/`. Till `widgets/{find-bill-dialog,bill-payments-list,approval-step,supervisor-override-dialog}.ts`. Use a `wt-button` link action within the till. Reuse `wt-step-sheet`, `wt-combobox`, `wt-input`, `wt-form-actions` from `packages/ui/src/components/` and `formatMoney` from `packages/shared/src/money-format.ts`. Follow dashboard `screens/payments-screen.ts:1762–1853` for outcome and required note. Each app keeps its translations and PIN controls.

- 17 Dec drawing review. Put the small outlined **Record confirmed outcome** button and the **Restored bill** line in `widgets/bill-payments-list.ts` itself. Keep **Pay** available while the card has no answer and the bill still has a balance.
- On **Paid**, use the part-paid screen’s sizing for **Back** so the Spanish label fits at 390 px.

## One pull request · 3 hours · about 320 product lines including translations and guides, 300 test lines

1. **Build the restored-bill step first.** Start with failing tests in `till-app-{find-bill-pay,handheld-pay}.test.ts` and `find-bill-bills.test.ts`. Keep eligible bills reachable in `find-bill-bills.ts`. Open the selected card through `screens/{found-bill-opening,till-find-bill-screen}.ts`. Use `overrideToCheck(…, checkedAnyway = true)` (`pin-check-ahead.ts:55`) to ask even a signed-in manager for their PIN. Add no new PIN check. Check Cancel, two cards, no reader, another device and balance refresh.
2. Move Dashboard confirmation (`payments-resolution-routes.ts:552–599`) into one function shared with `bill-payments-api.ts`. Reuse the `payments-api.ts` ownership check. Recheck authority, ownership, clock and state at write. Test shared refusals once in `payments-api.stuck.test.ts`. Connect till `api/payments-api.ts` to the new route. In `bill-payments-api.test.ts` test only what the till route adds — `payment.take`, device and zone access, exact bill and card, and the `hardware.manage` PIN (`approver-pin.ts`, `authorizeByPin`). Rerun profile and zone guards.
3. **Fiscal effect.** Use 3b’s `completeBillPayment` and `failBillPayment` with the manager and required note. **Received** can issue an advance or final invoice. Draw and test print or email for any new document (`screens/ticket-delivery.ts` and its test). For a counted card, check that the receipt is issued only once and **Not charged** restores the shortfall in A2092’s notice and Find a bill. Update `guide/{en,es}/table-service.md` and `docs/backlog.md`.
