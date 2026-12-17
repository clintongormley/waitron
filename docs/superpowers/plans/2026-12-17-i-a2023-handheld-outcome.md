# A2023 · Confirm a card payment in Find a bill

## Reuse search

- Traced `orManagerFinalises` from [#5670](2026-12-08-a1945-collection-window-reader.md) through Pay and confirmation. Compared [A2092’s choices](../specs/2026-12-16-a2092-card-no-answer.md#choice-and-late-answers) and [slices 1 and 3](2026-12-16-a2092-card-no-answer.md) with `apps/server/src/payments-resolution-routes.ts:405–600`. **Count as paid and Charge again let a waiter continue while the original stays pending.** A manager records a confirmed result. App paths below start in `src/`.

| What Check again found | What Find a bill offers |
| --- | --- |
| SumUp found nothing | After the wait, A2093 offers the waiter both choices. On this base SumUp can mark an uncertain attempt failed after 15 minutes (`packages/payments-sumup/src/provider.ts:592–601`). A2092 plans further checks. While the provider might still charge (`attempting`), keep Check again and A2093’s choices when due. No manager link or dashboard sentence. Only an uncertain failure eligible for dashboard confirmation gets the link. Agree the never-answered case with lane E through the watcher before building. |
| Restored bill with a pending card and no provider row | Offer both manager outcomes before **Paid on the old box** (`bill-payments-loop.ts:72–91`, `widgets/copied-bill-dialog.ts`). Check 3b’s timer rule when it lands. Even a counted card remains pending. No bill payment means no decision. |
| Different amount | The box applies the actual charge, bill first (`bill-payment-settlement.ts:775–809`). Keep shortfall and Overpaid. Abandoned orders have a separate dashboard record (`packages/payments/src/reconcile.ts:413–442`). Retaining or releasing a partial refund is a different decision (`payments-resolution-routes.ts:250–403`). Propose leaving both out. |

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Till §§7.7–7.13 ba–be (26 Nov), A1945 Task 0 P0–P2/C3–C4 (9 Dec), approval c5 (11–12 Dec), PIN rules (13 Dec).
- A2093 frames 10–14/20–23. Lane I watcher, 17 Dec 09:39, recorded “Yes, build it (Recommended)” for the waiter choices. Verify receipt behaviour separately. Build after A2092 slice 3b lands, watcher clearance and owner approval of A2023 drawings through P and the desk. **Owner lands.**

## Pieces used

- Till `widgets/{find-bill-dialog,bill-payments-list,recovery-refusal,approval-step,supervisor-override-dialog}.ts`. Use a `wt-button` link action within the till. `recoveryLink` accepts dashboard addresses only. Reuse `wt-step-sheet`, `wt-combobox`, `wt-input`, `wt-form-actions` from `packages/ui/src/components/` and `formatMoney` from `packages/shared/src/money-format.ts`. Follow dashboard `screens/payments-screen.ts:1762–1853` for outcome and required note. Each app keeps its translations and PIN controls.

## One pull request · 3 hours · about 320 product lines including translations and guides, 300 test lines

1. Start with failing till tests in `till-app-{find-bill-pay,handheld-pay}.test.ts` and `find-bill-bills.test.ts` on the server. Replace both dashboard prompts in `widgets/{presented-pay-dialog,bill-pay-messages,bill-pay-confirmation}.ts`. Open the exact bill and card through `screens/{found-bill-opening,till-find-bill-screen}.ts`. Keep eligible bills reachable in `find-bill-bills.ts`. Check Cancel, two cards, no reader, restored bills, another device and balance refresh.
2. Connect till `api/payments-api.ts` to server `bill-payments-api.ts`. Share the dashboard decision and `payments-api.ts` ownership check. Require payment.take, device and zone access, exact bill/card, provider confirmation note and hardware.manage PIN even for a signed-in manager (`approver-pin.ts`, `authorizeByPin`). Recheck authority, ownership, clock and state at write. Test wrong PIN, wrong bill, live charge and late answer in `bill-payments-api.test.ts`. Rerun `payments-api.stuck.test.ts` and profile and zone guards.
3. **Fiscal effect.** Use 3b’s `completeBillPayment` and `failBillPayment` with manager and note. No new charge or refund. Received can issue an advance or final invoice. Draw and test the till’s print or email flow for any new document (`screens/ticket-delivery.ts` and its test). Dashboard confirmation alone queued no print in `payments-api.stuck.test.ts:1360`. Keep any issued receipt once. Not charged after counting restores the shortfall through A2092’s notice and Find a bill. Update `guide/{en,es}/table-service.md` and `docs/backlog.md`.
