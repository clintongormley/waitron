# A2594 · Technical details in first setup

## Reuse search

- `rg 'didNotStart|mayHaveSales|salesReadable' apps/setup/src` · Both `first-setup-session.ts` reads select `didNotStart` when `resolution === true`, `mayHaveSales !== false` and `salesReadable !== false`, including inconclusive checks.
- `rg 'resolutionApp|reportMessage|readLog|boxSecrets|ENOENT' apps/server/src` · Reuse #7795’s report. Setup’s browser report lacks the log. Strict reads in `box-env.ts` skip missing files.

## Current design

The pictures approved on 29 Dec at 07:53 exclude Setup (`~/waitron-campaign-p/designs/a2594/builder-notes.md`, rule 3). The watcher requested part two at 09:20. Apply the same layout to the pages in `DESIGN.md` 2322–2331.

## Pieces used by file

- Only on “Waitron did not start”, replace Report a problem with one quiet Technical details link last. Share six translations through `BOX_CANNOT_START`. Cover Retry in `setup-app.ts` (Move unavailable or inspection missing) and `setup-recovery.ts`’s choices, full disk, spare steps and `restore-settings.ts` form.
- `first-setup-entry.ts` · For matching responses share the public, uncached report routes and start identifier from `recovery-surface.ts`. With `failedStart`, use the existing recovery report. Open `/?report&from-setup`. Back keeps the language through `/?recover`.
- Direct setup precedes counting. Show fixed cause and available code first. Settings report `credentials.missing` to Cloud. The early file check logs `provisioning.database_unreachable` locally only. Omit absent codes for other interruptions. Date older errors.
- `recovery-secrets.ts` · For both Setup paths, have `boxSecrets` validate file values alone with `loadKeyRing` initially and per report. Missing `secrets.env` leaves old keys unknown. Reject the read to hide log and extracted reason from both outputs, keeping cause and code. Otherwise reuse the secret and partial email masks in `start-failure-report.ts`. Its 200 latest nonempty lines come from `waitron.log` under `spare.logDir` or `resolveLogDir`, independent of `venue.db`.

## Tests first

Run listed suites singly in each app with `pnpm exec vitest run --maxWorkers=2`, failing then passing.

- [ ] `first-setup-resolution.boot` · Put `soloSettings`’ 32-byte key in `secrets.env`. Log it, the planted admin password and `alice@example.com` in a line and failure detail. Require `***`, `a***e@e***e.com` and visible markers on page and download. Reject originals and escapes. Remove the file before startup and between reads. Require hidden notice, cause and code without markers. Check late acceptance.
- [ ] `node-entry-setup-open` and `start-failure-box` · Check early versus counted failures, missing secrets and unchanged permissions.
- [ ] `setup-app-recovery-page` · Check link placement, HTTP, unusable copy, language through Back and unchanged header on other titles and restart. Inspect both themes headlessly at 390/1280 px. Update five guides.

```text
Land-check:
product: 100-160
tests: 100-160
files:
- apps/server/src/first-setup-entry.ts
- apps/server/src/node-entry.ts
- apps/server/src/recovery-secrets.ts
- apps/server/src/recovery-surface.ts
- apps/server/src/start-failure-page.ts
- apps/server/src/start-failure-report.ts
- apps/server/src/i18n/start-failure-page.ts
- packages/shared/src/i18n/box-cannot-start.ts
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
