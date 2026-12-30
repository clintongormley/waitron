# A2689 · Count Mia’s booking payment once after a switch

## Reuse search

- Searched for `advanceUsedElsewhereSql` and `advancesTakenOff`. Reuse the check behind Pay and A2591’s Move (`packages/db/src/correctives-of.ts`, A2632 in `docs/developers/conventions-data.md`). Pass this bill’s ID to preserve the same-bill exception.
- Extend `readBillAdvances` in `apps/server/src/bill-advances.ts`. Pay subtracts the credit’s gross. Close uses its VAT amounts. Keep the credit linked at zero, as `advancesWithin` does, so `changedDeductions` can reverse the earlier deduction.
- **Current design** — Pay stays as drawn (`DESIGN.md`, Payment, `ah` 2, till redesign §7.1–7.11, owner approved 26 November 2026).
- **Pieces used** — Keep `paymentsList` in `apps/till/src/widgets/bill-payments-list.ts` unchanged. Only the server’s figures change.

## PLAN FOR APPROVAL

Start from #7964 and rebase onto main when it lands. Confirm overlap with Lane L first (asked 20:13, A2652).

- [ ] In `booking-payment-used-elsewhere.test.ts`, use `paidThere()` and `answerNotPaid`. Apply Mia’s €10 here before `returnedTo` brings back the other bill’s receipt. Take €5 on the €15 meal, clear deliveries and reopen. Without Move, reproduce €0 due instead of €10 (`receipts/a2591/joined-7964.log:15`). Expect no offer, €10 cash to settle and `filed(now)` of €30 for both meals.
- [ ] In the existing grouped read, only while this bill is reopened and another bill still uses the booking payment, zero its gross, VAT amounts and payment `left`. Preserve the first close and payment history. Add no refusal. Leave the chain, hash and numbering alone.
- [ ] Require `pnpm --filter @waitron/server exec vitest run --maxWorkers=2 src/booking-payment-used-elsewhere.test.ts` to pass alone and with A2591’s Move case unchanged (line 101 at `1e10df8c21`, line 102 in the joined run). Check same-bill and released payments still work. Run `write-path.e2e.test.ts` and `inmutabilidad.test.ts` unedited. Lane L or O checks the money once. Request landing through the watcher. The owner lands before A2591.

Clarify the reopening exception in the A2632 developer note and check the backlog against the result. Leave A2652’s refund and tip cases open.

Land-check:
product: 1-25
tests: 10-30
files:
- apps/server/src/bill-advances.ts
- apps/server/src/booking-payment-used-elsewhere.test.ts
- docs/superpowers/plans/2026-12-30-i-a2689-spent-booking.md
- docs/developers/conventions-data.md
- docs/backlog.md
