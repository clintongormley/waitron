# A2321 · Give money back after a partial advance refund

## Reuse search

Lane I queue A2321, lane L’s `pr-6918-read.md` findings 2 and 4. At `51d2dc5ea1`, searched `apps`, `packages` and `docs` with `rg` for `standingDeductions`, `fileNow`, `filing_refused` and `markIncidentHandled`.

- Follow the preview in `correction-history.ts` through `earlierCorrectionsOf` and `rowsAddedBy`. The latest correction alone can omit unchanged deductions.
- Keep `settleReopenedBill` and `closeReopenedBill`. Paired and ordinary retries share `fileCorrectionIn`. Lane I’s `a2321/main-control.log` and patch (main `6623a155ef`, line 521) show one open refusal after filing a €10 refund without an advance. Buttons were untested.

**Current design** · [Refunds](../../../DESIGN.md#current-drawings), [one refund window §4](../specs/2026-12-08-one-refund-window-design.md#4-how-it-looks), frames `4-refund` and `7-receipt` approved 8 Dec 2026. Keep A2256’s later method choices (22–23 Dec) and §2.5’s advance first (17 Dec). No separate drawing for this wait. Keep the existing window and the Alerts row (13 Dec).

**Pieces used** · Keep Dashboard’s `widgets/alert-row.ts` and `alert-format.ts`. The till’s `widgets/give-back-under-way.ts` draws progress and actions (`wt-button`, `wt-form-actions`). Keep `packages/shared/src/money-format.ts` and `give-back-result.ts`.

For the further €3 refund, searched for `correctionPaymentSales`, `mayLeaveOwing` and `keptCentsSql`. Reuse the current deduction status, the bill’s excess limit and tender reservation. Include plain refunds of the backed-out advance in the bill’s money.

## One PR · Red then green

- [ ] **“€12 goodwill after a partial advance refund by cash / card”** in `reopened-bill-money.test.ts`. Reuse `advanceBills` and `settledBillSteps`. Reopen €35 (€20 advance + €15 later), cancel €9, return €5 from the later payment and €4 from the advance. On the settled €26, watch both previews succeed and presses fail with 409 `sale.correction_amount_invalid`. Require €10 then €2 once, together for cash, separately on two cards. Verify the €16 advance credited to zero and the bill up €4 to €14. A €10 control keeps the €16 deduction.
- [ ] Share original and added deductions through `correction-target.ts` and `index.ts`, tracking reversals by line ID. In `correctionPaymentSales` preserve payment order and ownership. Pass the surviving line to `movedSinceTakenOff` (€16, not €20). A payment-only fix may expose `sale.correction_approval_invalid` at approval. In `refuseUnlessBackOutCredit` match the surviving line by advance target. Preserve `backed_out`, `other_sale`, completed refund and exact credit checks. Extend the core approval test to attempt another credit against the replaced and then reversed deduction. Expect `backed_out` and no further credit.
- [ ] Extend **“retries both corrections after the second is refused without paying twice”** and **“keeps the refund and raises one filing_refused alert…”**. Observe the offered split and stale alerts. Assert the server returns `fileNow: null` for the reopened advance and still offers a split for the ordinary refund. Repeat the second refusal after the alert opens. Require two payouts, no filings and one open alert. Retry files advance then bill once, without another payout or drawer opening. Both suites must see only the matching refusal handled.
- [ ] In `fileNowOf` return `fileNow: null` for an advance while `billOfAdvance` and `isReopenedIn` show its bill reopened. Keep ordinary choices and write guards. Return a separate reopened-bill indication. Test the till window shows “The bill is still open. The refund document has not been issued.” in all five staff languages. With all the money returned, Check again and Close stay and Finish and Stop here disappear. Verify visually in both themes at phone and desktop sizes. Update the five table-service guides on checking progress.
- [ ] Move `openAlert` into a new `correction-incidents.ts`. Inside `fileCorrectionIn`, after marking filed, call `markIncidentHandled` as system for the open payment-check filing refusal and unfinished warning matching sale and correction ID. A failed second filing rolls this back too. Keep the handling helper there. Shorten the fileNowOf comment (539–541) and the readInvoiceCorrection summary (518), updating the null contract at 138–140 within the file limit.

The watcher extended this PR at 17:53 on 23 December (Lane I questions, sizes confirmed 17:57). After the €12, reopen again and discount €3. In `reopened-bill-money.test.ts` require that excess back before and after Print, with no second credit of the advance and no edit to a filed document. Keep other advance refusals. In `invoice-correction-alerts.test.ts` check a different correction’s alert stays open, Finish clears the matching alert when filing is impossible and a late refusal checks the correction is still open. Use the all-refunded till state and drop the guide promise about money left. The simulated void of a reopened advance stays outside this change. Allow up to 220 product and 240 test lines.

Run one file at a time with `pnpm --filter @waitron/<package> exec vitest run src/<file> --maxWorkers=2`. Rerun green with server `give-back-advances.test.ts` and core `record-correction.approval.test.ts`. No new payout path, job, schema or alert text. Claude reviewed the plan. The watcher cleared it with the till sentence and revised sizes on 23 December at 16:38 and included the unfinished warning at 16:58 (Lane I questions). Two finish-branch reviews and lane P pass before requesting owner landing through the watcher.

```
Land-check:
product: 55-220
tests: 75-240
files:
- packages/core/src/correction-target.ts
- packages/core/src/index.ts
- packages/core/src/correction-approval.ts
- apps/server/src/correction-payments.ts
- apps/server/src/bill-refunds.ts
- apps/server/src/tender-refund-reservation.ts
- apps/server/src/closed-bill-money.ts
- apps/server/src/give-back-advances.test.ts
- apps/server/src/invoice-corrections.ts
- apps/server/src/invoice-correction-alerts.ts
- apps/server/src/correction-incidents.ts
- apps/server/src/reopened-bill-money.test.ts
- apps/server/src/invoice-correction-alerts.test.ts
- packages/core/src/record-correction.approval.test.ts
- apps/till/src/api/invoice-correction-types.ts
- apps/till/src/widgets/give-back-under-way.ts
- apps/till/src/widgets/give-back-under-way.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/corrections*.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/plans/2026-12-23-i-a2321-advance-refund.md
```
