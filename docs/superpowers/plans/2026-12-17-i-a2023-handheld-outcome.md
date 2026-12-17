# A2023 · Confirm a card payment’s outcome on the handheld

## Reuse search

- Traced `orManagerFinalises` in [#5670’s Pay window](2026-12-08-a1945-collection-window-reader.md) and confirmation. Keep **Check again** without a reader. Replace the sentence with a link to **that card in Find a bill** when eligible. Never link to Dashboard.
- Compared [A2092’s spec](../specs/2026-12-16-a2092-card-no-answer.md#choice-and-late-answers) and [plan](2026-12-16-a2092-card-no-answer.md) (1, 3a–b, 4) with dashboard `screens/payments-screen.ts` and server `payments-resolution-routes.ts:250–600`. **A2093 lets waiters continue. Managers confirm results.** App paths start in `src/`.

| After Check again | Who can decide |
| --- | --- |
| SumUp finds nothing | **Count as paid** and **Charge again** leave the card pending. Today’s 15-minute failure (`packages/payments-sumup/src/provider.ts:592–601`) leaves a manager decision. A2092 keeps checking instead. The server refuses both outcomes while `attempting`. |
| Restored bill, pending card without a provider record | A2092 specifies no timeout here. Keep both confirmed outcomes (`bill-payments-loop.ts:72–91`). No bill payment means no decision. |
| Different amount | Apply the actual charge, bill first (`bill-payment-settlement.ts:775–809`). Keep A2092’s shortfall/Overpaid handling. Leave **Refunded / Put on a bill** on Dashboard. It records action already taken on abandoned orders (`packages/payments/src/reconcile.ts:413–442`, `payments-held-routes.ts`). |

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Till redesign §§7.7–7.13 `ba–be` (26 Nov), A1945 Task 0 P0–P2/C3–C4 (9 Dec), approval `c5` (11–12 Dec) with PIN rules (13 Dec).
- Start from A2093 frames 10–14/20–23, slice 3b (watcher reported owner approval 17 Dec 09:39). Before building, get owner approval of A2023 drawings via P and the desk, Claude’s plan review and watcher clearance. **Owner lands each cut.**

## Pieces used

- Till `widgets/{find-bill-dialog,bill-payments-list,recovery-refusal,approval-step,supervisor-override-dialog}.ts` for window, card, refusal and manager PIN. Use `packages/ui/src/components/wt-{step-sheet,combobox,input,form-actions,button}.ts` for steps, fields and actions, `packages/shared/src/{money-format,date-time}.ts` for amounts and time.

## Independent cuts · estimates in added lines · failing tests first

1. **Confirmed outcome · 2½ h · 230 product / 260 test.** Move dashboard fields and wording to `packages/ui/src/card-outcome.ts`. Require **Payment received** or **Payment not charged**, provider confirmation note and manager PIN. In till `widgets/{presented-pay-dialog,bill-pay-messages,bill-pay-confirmation}.ts` and `screens/found-bill-opening.ts`, open the card before **Paid on the old box**. Keep affected tables reachable beyond the unpaid/Counter filter (`find-bill-bills.ts`, `screens/till-find-bill-screen.ts`, `find-bill-bills.test.ts`). Test both outcomes, Cancel, another device and balance refresh in `till-app-{find-bill-pay,handheld-pay}.test.ts`.
2. **Partly refunded SumUp payment · 2¾ h · 240 product / 280 test.** Only this case offers keep/release. Reuse Dashboard’s preview. **Retain on this bill** requires a pending payment and unchanged allocation between bill and tip. **Confirm full refund** needs SumUp proof. Failed payments allow only release. Dashboard uses manager sign-in alone here. Test changed evidence, release and repeat taps in `bill-payments-api.test.ts` and `till-app-bill-payments.test.ts`.

**Both cuts.** Till `api/payments-api.ts` → server `bill-payments-api.ts`. Share `payments-resolution-routes.ts` decisions and `payments-api.ts` ownership checks. Verify bill/card match, `payment.take`, device, reader-card profile and zone. Use in-place `hardware.manage` sign-in with the manager’s PIN (`pin-check-ahead.ts`, `authorizeByPin`). Recheck authority, ownership, clock and state after waits. Test wrong PIN, wrong bill, active charge and competing answers in `bill-payments-api.test.ts` and `till-api.{profile-actions,profile-zones,session-person}.test.ts`. Rerun `payments-api.stuck.test.ts` and `payments-screen.bill-recovery.test.ts`.

**Fiscal effect.** Reuse `completeBillPayment` and `failBillPayment` unchanged. Record manager and note. No charge or refund. Receipt or retention of funds can issue an advance or final invoice. Test settlement without a second receipt after Count as paid. Keep delivery unchanged (`payments-api.stuck.test.ts:1360` queued no print). Update `guide/{en,es}/table-service.md` and remove A2023 from `docs/backlog.md` when complete.
