# A2477 · One email to managers when invoices may be missing at the tax agency

## Reuse search

Owner, 26 December 2026, 23:09, “Yes, one email (Recommended)” (`desk/done/a2467-email-tax-alerts.md`). Lane L reads this plan before the build.

- Use the stop in `submission-alerts.ts` and individual cases. The summary in `filing-cases.ts` includes records accepted with errors. `drain.ts:1614–1626` can open a refusal without a new incident. `staff-notices.ts` can warn after one failed send.
- `git diff origin/main...<branch>` at `78949f9192` shows #7412 (`fix/l-a2476-empty-list`) and `feat/l-a2469-corrected-twice` share only `docs/backlog/fiscal.md`. Neither touches the files below. Leave L’s `packages/fiscal/src/backend.ts` and `apps/server/src/bill-refund-alerts.ts` alone. No mail for an unreadable list or two boxes correcting one receipt.

## Current design

[Box warnings](../../../DESIGN.md#current-drawings), 24 December 2026, A2357 #7125, no separate drawing. Lane P supplies one subject and body in English, Spanish, Catalan, Valencian and Galician. Say invoices may be missing and where to check in Alerts. Omit customer and invoice details.

## Pieces used

[Emails](../../../DESIGN.md#emails), 24 December 2026. Keep `noticeEmail` and [`renderEmail`](../../developers/shared-pieces.md#email), venue name and logo, heading, body and matching plain text. No main figure, red or warning sign. Use the manager’s `localLanguage` for this message to include Galician (`manager-email-recipients.ts:87`).

## One small change · 100–150 product lines

- [ ] First watch the focused tests fail. Add an optional read-only `needsAttention(tx, nodeId)` to the fiscal outbox in `contribution.ts` and `slot.ts`. Check all submissions for a stop (`detenido`) or a refused record (`rechazado`) with an open case. Exclude corrections this installation reissues itself under `refused-correction.ts:57–86`, even before the clock check. A refused original or repeat still counts with the same code, 1112.
- [ ] In `boot.ts` give `createBoxEmailDuty` that check and `returnStopAlertSource(returnStops)`. Each minute on a filing primary, include `handover.return_stopped` only with `hours: false`. Ignore delays and internet retries. No filing, Dashboard or Cloud changes.
- [ ] Queue one `box_alert` per active manager with `system.manage` when any cause starts. Keep the same key per person across overlapping causes and changing counts. Mark these mail rows open, exempt them from startup cancellation and reuse them after restart. Only a successful check that finds all causes gone clears the mark and cancels pending mail. No recovery email. Lane L should check the restart case because `return-stop-alert.ts` remembers refusals only in memory.

**Focused tests** · Rerun `pnpm exec vitest run --maxWorkers=2 <named files>` per package.

- `submission-alerts.test.ts` “stopped or refused” covers each alone, delay, accepted with errors and resolution. `refused-correction.test.ts` “automatic correction” contrasts the original, correction and refused repeat.
- `box-alert-email.duty.test.ts` “one until clear” counts mail across overlap, failed read, restart, clearance and recurrence. `boot.box-emails.test.ts` “old invoices only” excludes hours and non-filing boxes. `box-alert-mail.test.ts` “manager warning” checks recipients and both formats in five languages.

Land-check:
product: 100-150
tests: 100-180
files:
- docs/superpowers/plans/2026-12-27-a2477-tax-alert-email.md
- apps/server/src/boot.ts
- apps/server/src/boot.box-emails.test.ts
- apps/server/src/box-alert-email.ts
- apps/server/src/box-alert-email.duty.test.ts
- apps/server/src/box-alert-mail.ts
- apps/server/src/box-alert-mail.test.ts
- apps/server/src/i18n/box-emails.ts
- packages/fiscal/src/contribution.ts
- packages/fiscal-verifactu/src/slot.ts
- packages/fiscal-verifactu/src/submission-alerts.ts
- packages/fiscal-verifactu/src/submission-alerts.test.ts
- packages/fiscal-verifactu/src/refused-correction.test.ts
