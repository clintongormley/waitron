# A2263 · Pay again when Charge never reached the box

## Reuse search

- `rg -n 'checkBillReaderPayment|findSubmission|earlierItemsBill|runServiceCommand' apps` found Pay’s check and the box’s saved commands. Extend both. An empty balance can race a delayed Charge. Stop requires an active reader.
- `git show 6923867ca4:apps/till/src/state/bill-payment-checks.ts` (#6829 over #6819) · Keep `answeredBy` and `screens/found-bill-refresh.ts` for bills settled elsewhere. Plan only while #6819 is open.

## Current design

- [Current drawings](../../../DESIGN.md#current-drawings) · Till redesign §§7.1–7.11, `ah` 2 and `ba–bd` (owner, 26 Nov 2026). Keep A1945 Task 0’s P0 window (9 Dec) with shared Pay inside (21 Dec, A2229).
- [A2092](../specs/2026-12-16-a2092-card-no-answer.md) · “What the owner decided”, frames 1/5–7 (16 Dec), “Choice and late answers”, 10–14 (17 Dec). A2263 narrows line 22 only for a key the box closes.

## Pieces used

- `apps/till/src/widgets/` · `bill-pay-dialog.ts` confirmation, `quiet-pay.ts` total and buttons, `bill-payments-list.ts` pending rows, `pay-refusal.ts` and `recovery-refusal.ts` red line. Keep existing money formatting and placement.

## One PR · Box first, then Pay

Run each file before and after its change with `pnpm --filter @waitron/<app> exec vitest run src/<file>`. See the delayed Charge fail first. Keep the opposite order green.

1. **“Check beats delayed Charge”** in `apps/server/src/bill-payments-api.test.ts`. Hold the reader POST before delivery. Check, restart over the same database, check again, release and await Charge. Expect unknown and a reader call today. Require `not_received` twice, late `submission.id_reused`, zero `provider.collect` calls, no payment or dish move. **“Charge wins”** pauses `readerOnStripe` at collection after the pending row commits. Check keeps the reservation, then reports one charge.
2. In `bill-payments-api.ts` keep device, permission and zone checks. Only for `/check` with `closeIfMissing: true`, when `findSubmission` (including reopens and refunds) and `earlierItemsBill` both miss, require write admission and save `reader.missing` via `runServiceCommand` in that transaction. Reply only after commit. Extend `parties.ts`’s `isServiceCommandRecorded` with an optional kind. Reject that kind on the original bill under `reader-missing:<submissionId>` inside both reader transactions, before insertion in `bill-payments.ts` and before moving dishes in `pay-for-items.ts`. Verify fresh keys and other bills still work. Command conflicts, failed writes and missing provider rows never release Pay.
3. **“Lost Charge releases only this bill”** in `apps/till/src/till-app-bill-payments.test.ts` and **“Back clears the warning”** in `till-app-find-bill-pay.test.ts`. Lose Charge and the automatic check. Press **Check again**. Replace today’s lock with “The box didn’t receive this card payment.” Verify **Charge**, **Cash** and **Other card machine** for the remainder. Only Ana’s next payment sends a fresh key. Cover automatic recovery too.
4. `state/pay-for-items.ts` opts in for Pay’s saved reader request. `api/payments-api.ts` maps only `not_received` to a local refusal before the missing-bill fallback. In `state/bill-payment-results.ts` skip `markUnknown`, call `settle()` and clear only the latest matching window warning via `state/presented-reader.ts`. Reuse `onBillPayRefused` and its refresh. Keep unknown replies locked, other cards and late receipts intact. Translate the line and correct “Wi-Fi dropped” in all five guides.

No new table, timeout, provider, direct Counter, receipt or filing changes. Two Claude money reviews, fresh fixes read and lane P’s phone/wide pass in both themes before requesting watcher landing. Any filing change goes to the owner.

Land-check:
product: 40-60
tests: 100-160
files:
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-payments-api.test.ts
- apps/server/src/bill-payments.ts
- apps/server/src/parties.ts
- apps/server/src/pay-for-items.ts
- apps/till/src/api/payments-api.ts
- apps/till/src/state/pay-for-items.ts
- apps/till/src/state/bill-payment-results.ts
- apps/till/src/state/presented-reader.ts
- apps/till/src/widgets/pay-refusal.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/pay.ts
- apps/till/src/i18n/strings/pay-gl.ts
- apps/till/src/till-app-bill-payments.test.ts
- apps/till/src/till-app-find-bill-pay.test.ts
- apps/server/src/guide/*/table-service.md
