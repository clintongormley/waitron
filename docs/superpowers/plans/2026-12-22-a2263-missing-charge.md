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

1. **“Check beats delayed Charge”** in `apps/server/src/bill-payments-api.test.ts`. Hold Check inside its write lock. Start each reader POST (`/payments`, `/item-payments`) through its preliminary reads until it waits for that lock. Finish Check, then await Charge. Expect unknown and a reader call today. Require `not_received`, late `submission.id_reused`, zero `provider.collect` calls and no payment or dish move. Repeat Check after restart. **“Charge wins”** pauses collection after the pending row commits. Check keeps the reservation, then reports one charge.
2. Keep device, permission and zone checks in `bill-payments-api.ts`. Only on `/check` with `closeIfMissing: true`, when `findSubmission` (including reopens and refunds) and `earlierItemsBill` both miss, require write admission. In that transaction use `runServiceCommand` on the original bill with key `reader-missing:<submissionId>`, kind `reader.missing`, arguments `{ workingOrderId }` and result `not_received`. Reply after commit. Under the same database write lock, reject a recorded key via `isServiceCommandRecorded` on reader starts after replay lookup in `beginBillPayment` before basket work, and in `billFor` on `fromBillId` before moving dishes. Verify fresh keys and other bills work. Conflicts, failed writes and missing provider rows never release Pay.
3. **“Lost Charge releases only this bill”** in `apps/till/src/till-app-bill-payments.test.ts` and `till-app-pay-for-items.test.ts`, **“Back clears the warning”** in `till-app-find-bill-pay.test.ts`. Lose Charge and the automatic check. Press **Check again**. Expect “The box didn’t receive this card payment.” Verify **Charge**, **Cash** and **Other card machine** for the remainder and a fresh key on the next payment, including Items. Cover automatic recovery too.
4. Only `takePayment` in `state/pay-for-items.ts` opts in on a saved reader check. Other callers keep empty bodies. `api/payments-api.ts` maps only `not_received` to a local refusal before the missing-bill fallback. In `state/bill-payment-results.ts` skip `markUnknown`, call `settle()` without an error so Items also drops the old key, and clear only the latest matching window warning via `state/presented-reader.ts`. Reuse `onBillPayRefused` and its refresh. Keep unknown replies locked, other cards and late receipts intact. Translate the line and correct “Wi-Fi dropped” in all five guides.

Await the decision on A2092 line 22 before building. Direct Counter, tender Pay and background checks retain their current behaviour. No new table, timeout, provider, receipt or filing changes. Two Claude money reviews, fresh fixes read and lane P’s phone/wide pass in both themes before requesting watcher landing. Any filing change goes to the owner.

Land-check:
product: 40-60
tests: 100-160
files:
- apps/server/src/bill-payments-api.ts
- apps/server/src/bill-payments-api.test.ts
- apps/server/src/bill-payments.ts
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
- apps/till/src/till-app-pay-for-items.test.ts
- apps/till/src/till-app-find-bill-pay.test.ts
- apps/server/src/guide/*/table-service.md
