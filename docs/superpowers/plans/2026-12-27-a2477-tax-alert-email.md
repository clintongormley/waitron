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

- [ ] First watch the focused tests fail. Add an optional read-only `needsAttention(tx, nodeId)` to the fiscal outbox in `contribution.ts` and `slot.ts`. Share the stopped count in `submission-alerts.ts`. Include open refused records except IDs returned by the existing exported `refusedCorrectionsDue(tx, nodeId, Number.MAX_SAFE_INTEGER)`. This leaves automatic corrections quiet even if clock confirmation never comes. A refused original or repeat still counts with code 1112.
- [ ] Give the minute check in `createBoxEmailDuty` that read and the old box’s invoice stops on a filing primary. Reuse the membership filter and completion rule in `return-stop-alert.ts`. Exclude hours and temporary clock leads. Queue one `box_alert` per active manager with `system.manage` across overlapping causes. No recovery email.
- [ ] Store the new warning’s random ID and outstanding return keys (box and part) in its open mail parameters, including sent rows. Exempt it from `transientBoxAlertMail()`. Recover the ID and recipients from those rows on restart or takeover with the same data. An empty map at startup clears nothing. Keep each remembered key until that part completes or membership excludes it. After a successful read finds all causes gone, clear the marks and cancel pending sends together. A recurrence gets a fresh ID.

**Limits for watcher review.** Venue mail server only. Cloud needs its own approved message type. Only the Dashboard’s stopped state counts as stopped. Delays of any length, configuration and certificate waits alone stay out. No filing, retry or Dashboard changes. A box without the mail rows cannot recognise a previous send.

**Focused tests** · Rerun `pnpm exec vitest run --maxWorkers=2 <named files>` per package.

- `submission-alerts.test.ts` “stopped or refused” covers each alone, delay, accepted with errors and resolution. `refused-correction.test.ts` “automatic correction” contrasts the original, correction and refused repeat.
- `box-alert-email.duty.test.ts` “one until clear” counts mail across overlap, failed read, restart and a second send after clearance. `boot.box-emails.test.ts` “old invoices only” restarts before a refused return retries and excludes hours, clock leads and non-filing boxes. `box-alert-mail.test.ts` “manager warning” checks recipients and both formats in five languages.

Land-check:
product: 100-180
tests: 100-260
files:
- apps/server/src/filing-warning.ts
- apps/server/src/return-records.test.ts
- apps/server/src/guide/*/box-status.md
- docs/backlog/box.md
- packages/fiscal-verifactu/src/receipt-and-invoice-held.ts
- packages/fiscal-verifactu/src/refused-correction.ts
- docs/superpowers/plans/2026-12-27-a2477-tax-alert-email.md
- apps/server/src/boot.ts
- apps/server/src/return-stop-alert.ts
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

## 27 December 2026 · Build decisions

The watcher waived the Lane L read and cleared the simpler restart option at 03:13.
The minute check remembers the warning in memory, like other temporary box warnings.
A restart can repeat it or cancel a pending send. The five box-status guides describe
that limit. Cloud delivery remains in docs/backlog/box.md. Lane P supplied the words
and the watcher cleared the Open Alerts button and plain link at 03:25.

The watcher’s 03:40 decision supersedes the original storage and timing steps above.
Two consecutive minute checks must see a warning before the box queues mail.
The email check treats a reopened bill or a pending answer for the original as
an automatic wait. The retry still needs a closed bill and an accepted original.
A refused invoice stays in memory across clock waits and later batches until
the sender completes its return or leaves the membership. The Dashboard keeps
its own stop rules. The boot check lives in `filing-warning.ts` beside
`return-stop-alert.ts` so the two sources can be tested independently.
Lane P passed the email at 6f79d1ae1a. The fixes leave its wording and layout unchanged.

At 03:53 the watcher requested “Check Alerts in the dashboard.” in place of
the promise that Alerts shows the reason. Lane P supplied the four translations.
The watcher waived new pictures and a second read for this sentence.
