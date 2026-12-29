# A2594 · Technical details after a failed start

## Reuse search

In `apps/server/src` at `15b8d94a8e` (#7684, #7750). Rebase over #7760 if second.

- `rg 'readLog|reportMessage|acceptedFor' start-failure-*.ts recovery-surface.ts start-reports.ts` → reuse the download reader, `/?report` and delivery check. With unreadable `venue.db`, `node-entry.ts:562,633–644` still targets `WAITRON_LOG_DIR/waitron.log` (default `<state>/logs/waitron.log`). Read its last 200 nonempty lines. Seek the latest start’s error across the whole file.
- **Watcher decision** · `rg 'resolutionApp|mayRecover|logDir' first-setup-entry.ts` → unlike Open setup within recovery, standalone setup precedes counting. It gets a log directory and missing-settings delivery status, without a current failure report. The request includes setup. Recommend builder note 3’s unchanged `setup-recovery.ts` and `restore-settings.ts` as drawn, with separate follow-up for Setup.

## Current design

Owner, 29 Dec 07:53, “Yes, as drawn (Recommended)” · `~/waitron-campaign-p/designs/a2594/`, pictures 01–10 over text, `builder-notes.md`, `rules-check.md`.

## Pieces used by file

- `start-failure-report.ts` shares the download’s masking. Keep URL passwords hidden on write. Reapply `secretMask` (known environment and box-file secrets) and `maskEmail` (partial) after decoding, then HTML-escape. Extend `start-reports.ts` to supply the reported code for matching failure and release, otherwise the state code. Cloud gets no log. Have the details poll of `report-sent` replace its sentence on each change. Show receipt on acceptance, unsent only when certain, neither while sending or after a lost reply or refusal.
- `recovery-surface.ts` and `start-failure-page.ts` replace Report a problem with one quiet link last on failure pages and answers, excluding forms and restart. Reuse `startFailureText` in `start-failure-cause.ts`, the card, menus and buttons. Standalone HTML follows `detail-list.ts`, `wt-text-preview.ts`, `diagnostics-screen.ts` and `wt-form-actions.ts` for facts, reason, log and sticky actions because the app components are unavailable. Six languages, no sign-in or caching.

- Share the first page’s effective title and red line through Keep and unfinished Move. Include the moved folder in both outputs when known. Mark starts without their own log entry at the caller (full disk before boot, failed reset, early setup refusal). Date an older error explicitly. Log and state timestamps can differ on the same attempt.

## Tests first

Proposed for watcher clearance. Six translations and the drawn layout raise the estimate above 200 product lines. Keep tests within 250.

In `apps/server`, run `pnpm exec vitest run --maxWorkers=2` per listed suite, failing then passing.

- [ ] `node-entry.test.ts` · Include `/?report` in `reportAndPage`. Log the key and admin password from `plantSecrets` plus `alice@example.com` in lines and error. Require `***`, `a***e@e***e.com` and visible node ID in both `/?report` and `/recovery-api/report`. Reject original and escaped values. `recovery-secrets.test.ts` · Unreadable settings or secrets under eight characters hide log and reason.
- [ ] `start-reports.test.ts` · Unreadable database, matched code, late acceptance, confirmed unsent, silence for uncertain or refused delivery. `recovery-surface.test.ts` · Keep and Move, 201 lines, newest first only onscreen, literal markup, empty log, incomplete start, normal failure and logged refusal. `node-entry.full-disk.test.ts` and `first-setup-resolution.boot.test.ts` · Date older details on full disk, failed reset and early refusal.
- [ ] Both browser suites below · Replace unsent with silence then receipt, language through Back from a form, local times, sticky Back and Download details, scroll after failed retry, exit on success. Inspect both themes at 390/1280 and box at 1920 (columns from 1200, no download). Update five guides and rules below. Name the design rule change in the PR.

```text
Land-check:
product: 350-450
tests: 155-250
files:
- apps/server/src/node-entry.ts
- apps/server/src/first-setup-launch.ts
- apps/server/src/testing/start-failure-report.ts
- apps/server/src/node-entry.full-disk.test.ts
- apps/server/src/first-setup-resolution.boot.test.ts
- apps/server/src/start-failure-report.ts
- apps/server/src/start-reports.ts
- apps/server/src/recovery-surface.ts
- apps/server/src/start-failure-page.ts
- apps/server/src/i18n/start-failure-page.ts
- apps/server/src/node-entry.test.ts
- apps/server/src/recovery-secrets.test.ts
- apps/server/src/start-reports.test.ts
- apps/server/src/recovery-surface.test.ts
- apps/server/src/start-failure-page.browser.test.ts
- apps/server/src/box-screen-page.browser.test.ts
- apps/server/src/guide/*/box-status.md
- .claude/rules/data.md
- docs/developers/conventions-ui.md
- docs/developers/testing-guide.md
- docs/operations/first-live-fiscal-setup.md
- docs/superpowers/plans/2026-12-29-d-a2594-start-details.md
```
