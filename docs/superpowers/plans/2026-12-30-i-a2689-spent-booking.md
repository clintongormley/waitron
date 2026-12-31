# A2689 · Count Mia’s booking payment once after a switch

## Reuse search

- Searched for `advanceUsedElsewhereSql` and `advancesTakenOff`. Reuse the check behind Pay and A2591’s Move (`packages/db/src/correctives-of.ts`, A2632 in `docs/developers/conventions-data.md`). Pass this bill’s ID to preserve the same-bill exception.
- Extend `readBillAdvances` in `apps/server/src/bill-advances.ts`. Pay subtracts the credit’s gross. Close uses its VAT amounts. Keep the credit linked at zero, as `advancesWithin` does, so `changedDeductions` can reverse the earlier deduction.
- **Current design** — Pay stays as drawn (`DESIGN.md`, Payment, `ah` 2, till redesign §7.1–7.11, owner approved 26 November 2026).
- **Pieces used** — Keep `paymentsList` in `apps/till/src/widgets/bill-payments-list.ts` unchanged. Only the server’s figures change.

## A €15 meal on each bill

Start from #7964 and rebase when it lands. Check overlap with L on A2652 (asked 20:13). Leave refunds, tips, the first close, chain, hash and numbering alone.

- [ ] In `booking-payment-used-elsewhere.test.ts`, use `paidThere`, `answerNotPaid` and `returnedTo`. Apply Mia’s €10 here before the old box reports spending it elsewhere. Take €5 and reopen. Reproduce €0 due without Move, then require €10 due, no offer, €10 cash to settle, €15 total, nothing owed or overpaid and €30 filed across both meals. Without that cash, check day close leaves €10 owed.
- [ ] When another bill still uses that booking payment, zero its credit, VAT split and payment left on reopening and after this bill’s receipt stops deducting it. Keep the link. Exclude that spent money from `overBillSql` in `closed-bill-money.ts` so it cannot appear as a refund or tip.
- [ ] In core’s `record-correction.ts`, allow a reopened bill to reverse this deduction without replacing it only for a linked booking payment proved spent elsewhere by the same check. Test that exception and the refusal without that evidence in `record-correction.reopening.test.ts`. Preserve existing exceptions. Stop for the watcher if this needs wider permission.
- [ ] Run both suites, `overpaid-bills`, `find-bill-bills` and unchanged fiscal `write-path.e2e` and `inmutabilidad` with two workers. Repeat with A2591’s Move assertion unchanged (line 101 at `1e10df8c21`, 102 joined). Clarify A2632 in the developer notes and check the backlog. L or O reads the money once. The owner lands through the watcher before A2591.

## Second bill and limits after a switch · 31 December 2026

The watcher cleared Lane L’s follow-up at 00:13. Follow `reopened_from` in
`advanceUsedElsewhereSql` for both Pay and reopening. Test the €5 payment applied
on both boxes, on the old box alone and without a switch. Time Find a bill before and after.

Two limits remain. If the old box split €10 of dishes onto a new bill after the copy,
this box lacks the link and can ask for €10 too much. If the other meal used only €5
of a €10 payment, this box can omit the whole payment and ask for €5 too much.

Lane L’s third read found that if the bill was already paid here using the €10,
reopening asked for €10 more in both cases, up from zero. The second-bill fix
and its three cases requested by the watcher at 00:13 bring the branch to
70 added product lines and 130 added test lines.

Land-check:
product: 10-70
tests: 20-130
files:
- packages/db/src/correctives-of.ts
- apps/server/src/bill-advances.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/booking-payment-used-elsewhere.test.ts
- packages/core/src/record-correction.ts
- packages/core/src/record-correction.reopening.test.ts
- docs/superpowers/plans/2026-12-30-i-a2689-spent-booking.md
- docs/developers/conventions-data.md
- docs/backlog.md
