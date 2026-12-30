# A2594 · Technical details in first setup

## Reuse search

- `rg 'didNotStart|mayHaveSales|salesReadable' apps/setup/src` · Both `first-setup-session.ts` reads select `didNotStart` when `resolution === true`, `mayHaveSales !== false` and `salesReadable !== false`, including inconclusive checks.
- `rg 'resolutionApp|reportMessage|readLog|boxSecrets|ENOENT' apps/server/src` · Reuse #7795’s report. Setup’s browser report lacks the log. Strict reads in `box-env.ts` skip missing files.

## Current design

The pictures approved on 29 Dec at 07:53 exclude Setup (`~/waitron-campaign-p/designs/a2594/builder-notes.md`, rule 3). The watcher requested part two at 09:20. Apply the same layout to the pages in `DESIGN.md` 2322–2331.

## Pieces used by file

Design rule change: Add Technical details last under both failed-start titles when sales may exist. Keep Setup’s Report a problem dialog and browser history. The box’s setup QR screen has neither title and stays unchanged.

- `setup-app.ts` and `setup-recovery.ts` · Use Setup’s regular text link as in `handover-screen.ts` (no `wt-link` found in `packages/ui/src`), with six translations through `BOX_CANNOT_START` and `initial-owner-strings.ts`. Include loading, Retry, spare steps, full disk and Restore settings. Omit when unreachable, sending or restarting. Keep the existing leave warning for a typed key. Back returns to an empty field.
- `first-setup-entry.ts` · Reuse #7795’s uncached details, download and delivery check only. Keep the start identifier. Leave `/recovery-api/status` to recovery. For `failedStart` use the parent report. Open `/?report&from-setup`. Back keeps the language through `/?recover`.
- Direct setup · Use the page’s actual title and settings refusal. Only settings check delivery for `credentials.missing`. The early file check has code `provisioning.database_unreachable` and sends nothing. Never borrow an older receipt or count. Keep the current inspection failure from both catch sites and `first-setup-resolution.ts`. Use `pageLog` and `failureDetail` once for a failed start, never per status poll. Date older errors. Omit a code when none was recorded.
- Shared prerequisite proposed for #7795 · At every `boxSecrets` entry including `first-setup-launch.ts`, check the configured box’s key ring at startup and per report, respecting `keyRingVariables` from the environment. If missing, hide both log and extracted reason on page and download. Keep cause and available code. A never-configured box needs no ring. This cannot identify a lost optional `backup.env`. Otherwise use #7795’s masks and 200 latest nonempty `waitron.log` lines from `spare.logDir` or `resolveLogDir`, independent of `venue.db`.

## Tests first

Run listed suites singly in each app with `pnpm exec vitest run --maxWorkers=2`, failing then passing.

- [ ] `first-setup-resolution.boot` · Put `soloSettings`’ 32-byte key in `secrets.env`. Log it, the planted admin password and `alice@example.com` in a line and failure detail. Require `***`, `a***e@e***e.com` and visible markers on page and download. Reject originals and escapes. Remove the file before startup and between reads. Require hidden notice, cause and code without markers. Check late acceptance, this start’s inspection error, and no stale receipt.
- [ ] `node-entry-setup-open` and `start-failure-box` · Check early versus counted failures, missing secrets, an environment key and unchanged permissions.
- [ ] `setup-app-recovery-page` · Check link placement, HTTP, unusable copy, both titles, loading, Retry, sending, offline, restart and Back with a typed key and chosen language. Inspect both themes headlessly at 390/1280 px. Update five guides.

```text
Land-check:
product: 100-160
tests: 100-160
files:
- apps/server/src/first-setup-entry.ts
- apps/server/src/node-entry.ts
- apps/server/src/first-setup-resolution.ts
- apps/server/src/recovery-surface.ts
- apps/server/src/start-failure-page.ts
- apps/server/src/start-failure-report.ts
- apps/server/src/i18n/start-failure-page.ts
- packages/shared/src/i18n/box-cannot-start.ts
- apps/setup/src/i18n/initial-owner-strings.ts
- apps/setup/src/setup-app.ts
- apps/setup/src/screens/setup-recovery.ts
- apps/server/src/first-setup-resolution.boot.test.ts
- apps/server/src/node-entry-setup-open.test.ts
- apps/server/src/start-failure-box.test.ts
- apps/setup/src/setup-app-recovery-page.test.ts
- apps/server/src/guide/*/box-status.md
- docs/developers/conventions-ui.md
- .claude/rules/data.md
- docs/superpowers/plans/2026-12-29-d-a2594-setup-details.md
```
