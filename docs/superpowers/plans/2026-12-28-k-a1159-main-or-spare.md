# A1159-6 · Main or spare after 07–08 · #7511 · fix/k-a1159-retire

## Reuse search

`rg 'sendRecovery|successor_unconfirmed|oldBoxQuestion|oldBoxGone|soleRecovery|successorGone' apps packages docs/developers` found two decisions. Extend `SetupRecovery`, `sendRecovery` and `takeRecoveryDestination` in `screens/setup-recovery.ts`. Reuse `waitForRecovery`, `setup-app.ts`’s routing and `screens/connect-screen.ts`’s join. Keep `old-box-question.ts` for stopped setup and backup checks. The refusal before moving files carries an ID or null, never a write time (`apps/server/src/restore-handover.ts:140–150`).

## Current design

- Lane P’s `~/waitron-campaign-p/designs/a1159-6/`, frames 10, 11 and 13, `builder-notes.md` Behaviour 10–12 and `source/words.mjs`. Owner, 28 Dec 2026 00:23, “Yes, as drawn (Recommended)” (`desk/done/a1159-setup-stops-6.md`, K’s `questions.md`). Supersedes versions 2–5 and DESIGN.md’s December 13–14 old-box question here.
- **Proposed split for watcher clearance.** #7490 stays unchanged. #7501 offers recovery. #7506 adds 07–08 and a fresh choice if sales appear. #7511 lets you join as a spare after either choice and restart. Exclude 09 and 19.

## Pieces used

- Render both choices with one helper in `screens/old-box-question.ts` for later reuse. Keep the setup shell, `pageTitleStyles`, paragraphs and `#focusAfterUpdate`. Follow `role-screen.ts` for grouped `wt-choice-row` buttons and `connect-screen.ts` for `wt-form-actions.error` and ghost Back. Use `shortNodeId` from `@waitron/shared`.
- **Design rule change:** replace the sales recovery tick with two heading-only rows, spare first. P owns DESIGN.md.

## Tests first · paths under apps/setup/src

Run each named suite alone with `pnpm --filter @waitron/setup exec vitest run --maxWorkers=2 src/<file>`. See the changed assertion fail, implement, rerun and check counts.

- [ ] In `setup-app-recovery-page.test.ts` replace both sales tick tests. Only `mayHaveSales: true` plus `restore.successor_unconfirmed` opens 10, or 11 for a named box. Assert focused title, both owner sentences, row order, no tick and accessibility. Back clears the choice and refocuses 07 without sending. **Confirm with P and L** whether to show 1 and 1,250 unsent records on entry and Back only, as drawn. This changes the “through confirmation” assertion. Keep the no-sales tick test unchanged.
- [ ] For both starting rows assert identical inspection, revision, owner generation and sales flag, first unconfirmed then exactly one confirmed resend. Main preserves Recover → `role` or Set up again → `mode`. Spare → `connect` for either. Keep original choice separate from restart destination. Reuse the inert wrapper and disable Back while sending. Return focus to the pressed row on failure. Keep confirmation and destination on disk-full retry. For Spare use frame 14’s “The box is restarting” during the wait and offline retry. Test refusal alert and retry, conflict refresh without replay, lost reply without resending and `connect` consumed once only on unclaimed restart. Keep HTTPS, locked sales and handover rechecks, filing marks and files intact. No password, wipe or automatic join.
- [ ] In `screens/connect-screen.test.ts` change the introduction expectation, retain address and Join checks. Focus 13’s title on recovery entry inside the component with tabindex −1. Back opens Join or recover after the move. Check Valencian fallback. Use all six locales, remove unused `otherBox`. In `i18n/box-word.test.ts` allow only “main Waitron server” alongside existing exceptions and still catch “main server”. Update interrupted-setup guidance only. Run server `guide-backup-recovery.test.ts` and `guide-content.test.ts` likewise. P compares headless 390/1280 px, both themes including Galician. L checks filing before owner landing.

- [ ] In server `node-entry-setup-open.test.ts` confirm Move with sales, restart and verify the join passes the existing venue and credential checks.

## Next increment on #7511 before owner handoff

Until this next step a person can be asked twice. Carry Main and any named box across that restart in the existing one-use tab destination, consumed only on an unclaimed start. File, location and Cloud share `recovery-copy.ts` → `restore-check.ts`. Location also asks before preview in `restore-bucket-screen.ts:564`. Replace both prompts together, including late refusals. Show 10–12 between Review and Restore, combining 11’s title with 12’s absolute time when both exist. Carry an explicit Main choice from entry or the same backup unless a new box is named. Spare opens 13 without restoring. Remove “The old box and any spare box are switched off.” then, retaining `newer` and `alone`. Main must supply the fiscal `oldBoxGone` declaration (`packages/fiscal-verifactu/src/setup/recovery-hour.ts:66`) independently of skipping a live check or confirming a successor. Both rows confirm Move, so that flag cannot identify Main.

Leave command-line restore, stopped setup and 14–21 separate. Reuse O’s sizes and report. When the box stops answering, 16–18 stay as they are, never 20.

## Size · additions since 905e273471 for this increment only

At that commit #7511 over #7506 adds 10 product and 249 test lines including support. With this step expect 120–200 and 359–449. Against main the group already adds 829 and 1,507 respectively, over the original 300 product lines. Ask the watcher about the split and size before building.

```text
Land-check:
product: 110-190
tests: 110-200
files:
- apps/setup/src/screens/old-box-question.ts
- apps/server/src/node-entry-setup-open.test.ts
- apps/setup/src/screens/setup-recovery.ts
- apps/setup/src/setup-app.ts
- apps/setup/src/screens/connect-screen.ts
- apps/setup/src/i18n/initial-owner-strings.ts
- apps/setup/src/i18n/strings/start.ts
- apps/setup/src/i18n/strings/start-gl.ts
- apps/setup/src/i18n/strings/start-eu.ts
- apps/setup/src/setup-app-recovery-page.test.ts
- apps/setup/src/screens/connect-screen.test.ts
- apps/setup/src/i18n/box-word.test.ts
- apps/server/src/guide/*/backup-recovery.md
- apps/server/README.md
- docs/operations/backups-and-support.md
- docs/operations/first-live-fiscal-setup.md
- docs/operations/hour-recovery.md
- docs/superpowers/plans/2026-12-28-k-a1159-main-or-spare.md
```
