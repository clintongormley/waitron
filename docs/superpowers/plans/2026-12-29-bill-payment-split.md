## Reuse search

I ran `rg -n '^describe|^it\(|api =|usePressClock' apps/till/src/till-app-bill-payments.test.ts`
and `rg -n 'mountApp|stubApi|usePressClock' apps/till/test/{bill-pay-app,draft-app-fixture}.ts`.
Reuse `bill-pay-app.ts` for stubs, drafts and payment actions. Follow the draft fixture’s
per-file setup. `rg -n 'till-app-bill-payments' packages/db/src scripts apps/till/test-durations.json`
found the English guard and the timing entry.

## Split the till’s bill payment tests

Bill payments took **95.7–97.5%** of Till 1’s test step in **10/10** successful jobs
(`receipts/test-speed/file-shares.tsv`, 29 December). The step took 4.33–5.93 minutes.
Move whole suites and standalone cases as announced to C, I and K. Keep every name,
parameter row, assertion and local hook. No product changes or new checks.

Group suites and cases by starting line in `till-app-bill-payments.test.ts` at `fd81be4518`.
All destinations share the `till-app-bill-` prefix.

| Destination | Subjects | Original lines |
| --- | --- | --- |
| `payments.test.ts` | Retries, pending payments, quiet Pay, box updates, unsent dishes | 2421–4468, 12569–12595, 13074–13215 |
| `choices.test.ts` | Station and payment choices, invoices, dialog steps, tips, language and delivery | 245–2391, 4860–5015, 7164–7223, 12331–12568, 12627–13073 |
| `balances.test.ts` | Held balances, Find bill, part payments, Counter, overpayment Retry and cash | 2392–2420, 4469–4859, 5016–7163, 9655–9690, 13216–13551, 13774–end |
| `reader.test.ts` | Card reader payments | 7224–9654 |
| `refunds.test.ts` | Giving back payments and refunding a ticket | 9691–12330, 13552–13773 |

Follow `apps/till/test/draft-app-fixture.ts`. In `apps/till/test/bill-payment-app-fixture.ts`
export the live `api` binding set by `mountApp`. Use a local stub for each direct mount if
no helper reads the binding there. Otherwise set it in the fixture. Register the existing
press clock, locale, draft reset and cleanup hooks once there. Keep all case callbacks.
Share `sent`, `itemsPreview`, `cashShareOfWholeCard`, `acme` and idle/update helpers.
Keep single-file helpers local, including `itemsSent` in choices. Move the English guard’s
path and pinned entry to choices with all three findings. Add refunds to the box-update
references in `docs/developers/conventions-ui.md`.

## Verify the move

Run `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 --reporter=json` with
the original file before and all five after. Save JSON in lane receipts. Require passes
and identical sorted full names including duplicates (525 passes, 524 distinct names
in 3.94 minutes on the original). If main changes this file, refresh the baseline on the
new base and carry over every new case by subject before repeating the comparison.
Divide the original 253.2 seconds across the five files in proportion to local file times
as in A2128. Record estimates in `apps/till/test-durations.json` and the calculation in
`docs/developers/ci-and-gates.md`. Check placement and compare the slowest of all
12 till test steps and the affected jobs in minutes before and after.
Run `pnpm exec vitest run --maxWorkers=2 scripts/english-only.test.ts scripts/vitest-duration-sequencer.test.mjs`
with moves staged. Check till types, lint and changed-file formatting at pre-push.

Land-check:
product: 0-0
tests: 11500-12800
files:
- apps/till/test-durations.json
- docs/developers/ci-and-gates.md
- docs/developers/conventions-ui.md
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/till-app-bill-choices.test.ts
- apps/till/src/till-app-bill-balances.test.ts
- apps/till/src/till-app-bill-reader.test.ts
- apps/till/src/till-app-bill-refunds.test.ts
- apps/till/test/bill-payment-app-fixture.ts
- packages/db/src/english-only-server-nz-keeps.ts
- scripts/english-only.test.ts
- docs/superpowers/plans/2026-12-29-bill-payment-split.md
