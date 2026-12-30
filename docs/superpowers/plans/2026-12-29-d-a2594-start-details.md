# A2594 · Technical details after a failed start

## Reuse search

In `apps/server/src` at `15b8d94a8e` (#7684, #7750). Rebase over #7760 if second.

- `rg 'readLog|reportMessage|acceptedFor' start-failure-*.ts recovery-surface.ts start-reports.ts` → reuse the download reader, `/?report` and delivery check. With unreadable `venue.db`, `node-entry.ts:562,633–644` still targets `WAITRON_LOG_DIR/waitron.log` (default `<state>/logs/waitron.log`). Read its last 200 nonempty lines. Seek the latest start’s error across the whole file.
- First setup follows in A2594 PR 2 (watcher 29 Dec 09:20). `first-setup-entry.ts` reports damaged settings as `credentials.missing`, but sends nothing for a data file caught by the early check. Its problem report has no box log. Plan separately how to hide the log without `secrets.env`.

## Current design

Owner, 29 Dec 07:53, “Yes, as drawn (Recommended)” · `~/waitron-campaign-p/designs/a2594/`, pictures 01–10 over text, `builder-notes.md`, `rules-check.md`.

## Pieces used by file

- `start-failure-report.ts` shares the download’s masking. Keep URL passwords hidden on write. Reapply `secretMask` (known environment and box-file secrets) and `maskEmail` (partial) after decoding, then HTML-escape. Extend `start-reports.ts` to supply the reported code for matching failure and release, otherwise the state code. Cloud gets code, version, time and count without the log. Only acceptance replaces the initial sentence live. Show receipt on acceptance, unsent only when certain, neither while sending or after a lost reply or refusal.
- `recovery-surface.ts` and `start-failure-page.ts` replace Report a problem with one quiet link last on failure pages and answers, excluding forms and restart. Reuse `startFailureText` in `start-failure-cause.ts`, the card, menus and buttons. Standalone HTML follows `detail-list.ts`, `wt-text-preview.ts`, `diagnostics-screen.ts` and `wt-form-actions.ts` for facts, reason, log and sticky actions because the app components are unavailable. Six languages, no sign-in or caching.

- Share the first page’s effective title and red line through Keep and unfinished Move. Keep the folder in the download during restart (#7760). Omit unknown facts and uncounted totals from the screen. Mark starts without their own log entry at the caller (full disk before boot, failed reset). Date an older error explicitly. Log and state timestamps can differ on the same attempt.

## Tests first

Watcher cleared the recovery pages with seven corrections on 29 Dec at 09:20. Use the scroll-state border alone.

In `apps/server`, run `pnpm exec vitest run --maxWorkers=2` per listed suite, failing then passing.

- [ ] `recovery-secrets.test.ts` · Include `/?report` in `reportAndPage`. Log the key and admin password from `plantSecrets` plus `alice@example.com` in lines and error. Require `***`, `a***e@e***e.com` and visible node ID in both `/?report` and `/recovery-api/report`. Reject original and escaped values. `recovery-secrets.test.ts` · Unreadable settings or secrets under eight characters hide log and reason.
- [ ] `start-reports.test.ts` · Unreadable database, matched code, late acceptance, confirmed unsent, silence for uncertain or refused delivery. `recovery-surface.test.ts` · Keep and Move, 201 lines, newest first only onscreen, literal markup, empty log, incomplete start, normal failure and logged refusal. `node-entry.full-disk.test.ts` · Date older details on full disk, failed reset.
- [ ] Both browser suites below · Replace unsent with silence then receipt, language through Back from a form, local times, sticky Back and Download details, reopen details after failed retry, exit on success. Inspect both themes at 390/1280 and box at 1920 (columns from 1200, no download). Update five guides and rules below. Name the design rule change in the PR.

```text
Land-check:
product: 260-340
tests: 120-200
files:
- apps/server/src/node-entry.ts
- apps/server/src/testing/start-failure-report.ts
- apps/server/src/node-entry.full-disk.test.ts
- apps/server/src/start-failure-report.ts
- apps/server/src/start-reports.ts
- apps/server/src/recovery-surface.ts
- apps/server/src/start-failure-page.ts
- apps/server/src/i18n/start-failure-page.ts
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
