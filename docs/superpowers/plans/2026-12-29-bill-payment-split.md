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

Move shared helpers, including idle sign-out, box updates and `acme`, once into
`test/bill-payment-app-fixture.ts`. Give the fixture read and write access to each file’s
local `let api` so `mountApp`, `sent` and `itemsSent` share it. Keep both direct
`api = stubApi(...)` assignments and every `el.api` change. In each file register
`usePressClock()` once before `beforeEach` sets English and calls `resetBillPayDrafts()`.
Keep `afterEach(cleanupWidgets)` and all `onTestFinished` callbacks.
Move the English guard’s path and its pinned list entry to choices with all three findings.

## Verify the move

Run `pnpm --filter @waitron/till exec vitest run --maxWorkers=2 --reporter=json` with the
original file before and all five files after, relative to `apps/till`. Run serially.
Require all passes and identical sorted full suite and case names, retaining duplicates
and dropping only file paths. Report elapsed minutes before and after.
Run `pnpm exec vitest run --maxWorkers=2 scripts/english-only.test.ts scripts/vitest-duration-sequencer.test.mjs`
with the moves staged. Check placement across all 12 Till jobs. The unchanged table assigns
253.2 seconds to payments and the sequencer uses the mean for new files. Compare actual
PR test-step minutes for the jobs receiving the suites. Overlapping file times cannot be added.

Land-check:
product: 0-0
tests: 11500-12800
files:
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/till-app-bill-choices.test.ts
- apps/till/src/till-app-bill-balances.test.ts
- apps/till/src/till-app-bill-reader.test.ts
- apps/till/src/till-app-bill-refunds.test.ts
- apps/till/test/bill-payment-app-fixture.ts
- packages/db/src/english-only-server-nz-keeps.ts
- scripts/english-only.test.ts
- docs/superpowers/plans/2026-12-29-bill-payment-split.md
