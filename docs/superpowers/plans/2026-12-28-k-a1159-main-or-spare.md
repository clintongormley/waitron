# A1159-6 · Main or spare after 07–08 · #7511 · fix/k-a1159-retire

## Reuse search

`rg 'sendRecovery|successor_unconfirmed|oldBoxQuestion|oldBoxGone|soleRecovery|successorGone' apps packages docs/developers` found two decisions. Extend `SetupRecovery`, `sendRecovery` and `takeRecoveryDestination` in `screens/setup-recovery.ts`. Reuse `waitForRecovery`, `setup-app.ts`’s routing and `screens/connect-screen.ts`’s join. Keep `old-box-question.ts` for stopped setup and backup checks. The refusal before moving files carries an ID or null, never a write time (`apps/server/src/restore-handover.ts:140–150`).

## Current design

- Lane P’s `~/waitron-campaign-p/designs/a1159-6/`, frames 10, 11 and 13, `builder-notes.md` Behaviour 10–12 and `source/words.mjs`. Owner, 28 Dec 2026 00:23, “Yes, as drawn (Recommended)” (`desk/done/a1159-setup-stops-6.md`, K’s `questions.md`). Supersedes versions 2–5 and DESIGN.md’s December 13–14 old-box question here.
- **Watcher clearance, 28 December 03:39, K’s questions.md.** #7490 stays unchanged. #7501 offers recovery. #7506 adds 07–08 and a fresh choice if sales appear. #7511 lets you join as a spare after either choice and restart. Exclude 09 and 19.

## Pieces used

- Render both choices with one helper in `screens/old-box-question.ts` for later reuse. Keep the setup shell, `pageTitleStyles`, paragraphs and `#focusAfterUpdate`. Follow `role-screen.ts` for grouped `wt-choice-row` buttons and `connect-screen.ts` for `wt-form-actions.error` and ghost Back. Use `shortNodeId` from `@waitron/shared`.
- **Design rule change:** replace the sales recovery tick with two heading-only rows, spare first. P owns DESIGN.md.

## Tests first · paths under apps/setup/src

Run each named suite alone with `pnpm --filter @waitron/setup exec vitest run --maxWorkers=2 src/<file>`. See the changed assertion fail, implement, rerun and check counts.

- [ ] In `setup-app-recovery-page.test.ts` replace both sales tick tests. Only `mayHaveSales: true` plus `restore.successor_unconfirmed` opens 10, or 11 for a named box. Assert focused title, both owner sentences, row order, no tick and accessibility. Back clears the choice and refocuses 07 without sending. **Confirm with P and L** whether to show 1 and 1,250 unsent records on entry and Back only, as drawn. This changes the “through confirmation” assertion. Keep the no-sales tick test unchanged.
- [ ] For both starting rows assert identical inspection, revision, owner generation and sales flag, first unconfirmed then exactly one confirmed resend. Main preserves Recover → `role` or Set up again → `mode`. Spare → `connect` for either. Keep original choice separate from restart destination. Reuse the inert wrapper and disable Back while sending. Return focus to the pressed row on failure. Keep confirmation and destination on disk-full retry. Use frame 14’s title and line after Main, Spare and Start again. Remove startingAgain and the old boxRestarting words. Test one failed press, retry and `connect` consumed once only on unclaimed restart. Keep HTTPS, locked sales and handover rechecks, filing marks and files intact. No password, wipe or automatic join.
- [ ] In `screens/connect-screen.test.ts` change the introduction expectation, retain address and Join checks. Focus 13’s title on recovery entry inside the component with tabindex −1. Back opens Join or recover after the move. Check Valencian fallback. Use all six locales, remove unused `otherBox`. In `i18n/box-word.test.ts` allow only “main Waitron server” alongside existing exceptions and still catch “main server”. Update interrupted-setup guidance only. Run server `guide-backup-recovery.test.ts` and `guide-content.test.ts` likewise. P compares headless 390/1280 px, both themes including Galician. L checks filing before owner landing.

- [ ] In the confirmed Move case in server `node-entry-setup-open.test.ts`, check that neither a restaurant nor saved credentials remain active. No server change. Keep new tests to 80–130 lines.

## Owner handoff and separate backup PR

Recover from backup still asks about the old box again for now. Until pages 01–06, a setup stopped before any sale still shows the old “Another box may have taken over” tick. The owner gets the group with those limits.

Plan the backup step separately on #7511 with lane L. File, location and Cloud share `recovery-copy.ts` → `restore-check.ts`. Location also asks in `restore-bucket-screen.ts`. Main must still check for a writing box and show 12 if found (`restore-stream.ts:158,271`). Spare never answers that question. Remove the switch-off tick in that step, preserving the filing declaration. Pages 01–06 and 14–21 follow separately.

## Size over #7506 including the removal of deletion routes

```text
Land-check:
product: 100-190
tests: 330-380
files:
- apps/server/README.md
- apps/server/src/errors.ts
- apps/server/src/first-fiscal-hour-refusals.e2e.test.ts
- apps/server/src/first-fiscal-hour.e2e.test.ts
- apps/server/src/first-setup-damaged-record.test.ts
- apps/server/src/first-setup-entry.ts
- apps/server/src/first-setup-resolution.route.test.ts
- apps/server/src/first-setup-resolution.ts
- apps/server/src/first-setup-stamp-order.boot.test.ts
- apps/server/src/first-setup-start-again-held-damaged.test.ts
- apps/server/src/first-setup-start-again-held-recovery.test.ts
- apps/server/src/first-setup-start-again-held-wipe.test.ts
- apps/server/src/first-setup-start-again-hour.test.ts
- apps/server/src/first-setup-start-again.test.ts
- apps/server/src/first-setup-stop.e2e.test.ts
- apps/server/src/first-setup-stop.held.test.ts
- apps/server/src/guide/*/backup-recovery.md
- apps/server/src/node-entry-setup-open.test.ts
- apps/server/src/setup-first-fiscal-api.disk-full.test.ts
- apps/server/src/setup-first-fiscal-api.ts
- apps/server/src/start-again-full-disk.e2e.test.ts
- apps/server/test/start-again-held-fixture.ts
- apps/setup/src/api/client.ts
- apps/setup/src/api/first-setup-types.ts
- apps/setup/src/i18n/box-word.test.ts
- apps/setup/src/i18n/initial-owner-strings.ts
- apps/setup/src/i18n/strings/start-eu.ts
- apps/setup/src/i18n/strings/start-gl.ts
- apps/setup/src/i18n/strings/start.ts
- apps/setup/src/screens/connect-screen.test.ts
- apps/setup/src/screens/connect-screen.ts
- apps/setup/src/screens/old-box-question.ts
- apps/setup/src/screens/setup-recovery.ts
- apps/setup/src/setup-app-recovery-page.test.ts
- apps/setup/src/setup-app-resolution.test.ts
- apps/setup/src/setup-app.ts
- apps/setup/src/start-again-wipe.test.ts
- apps/setup/src/start-again-wipe.ts
- apps/setup/test/held-database-browser.ts
- apps/setup/test/missing-database-browser.ts
- apps/setup/test/wipe-browser.ts
- docs/backlog.md
- docs/backlog/self-service-refusals.md
- docs/developers/testing-guide.md
- docs/operations/backups-and-support.md
- docs/operations/first-live-fiscal-setup.md
- docs/operations/hour-recovery.md
- docs/superpowers/plans/2026-12-28-k-a1159-main-or-spare.md
- packages/diagnostics/src/instrument-fetch.test.ts
- packages/diagnostics/src/path-patterns.ts
- packages/provisioning/README.md
- packages/provisioning/src/environment-recovery-move.test.ts
- packages/provisioning/src/environment-recovery-move.ts
```
