# A2658 · Sign in and cancel a backup after a failed start

## Reuse search

In `apps/server/src/`, `rg 'emailInput|passwordMissing|choiceMissing'` found two handlers to extend. Keep the browser’s required-field check (`guide-pages.ts:53–86`). `rg 'Save it again|preparing|backupRequest'` found the saved page, browser cookie and download tests. Reuse all three.

**Cloud gap.** `rg 'cloudBackupEnabled|storedAt|capturedAt'` found no daily-only setting for frame 25. Without a storage stream, enabled Cloud archives also select live Cloud (`backup-settings-document.ts:48`, `stream-host.ts:490–495`, `start-failure-box.ts:170–179`). Keep 17 for unknown live time, generic steps for other scheduled storage and 26 for none. After publication, `cloud/snapshots/state.json` records the capture start as `storedAt`, even for monthly copies. This optional time can survive a lost copy (`backup-sweep.ts:302,547`, `cloud-archive-target.ts:236–240,352,401–402,422–423`). No new storage, inferred time or Cloud change.

## Current design

- `DESIGN.md:2353–56,2374–79,2388,6221` points to `~/waitron-campaign-p/designs/a2555-whole/`, replacing December’s earlier recovery drawings. Owner approved `design.md` (“What I settled”) and frames 03–08, 20–25 and 38 on 29 December 2026 at 21:32. Empty fields follow A2565, 28 December.
- Lane E `questions.md`, watcher 30 December 12:22, narrowed 12:13 to “keep my 00:33 decision; fix the email and Cancel only”. Frame 25 has no unbuilt entry in DESIGN.md.

## Pieces used

- `guide-pages.ts` card, field styles, buttons and `formLine`, `carry-on.ts` email input, `recovery-sign-in.ts` password and key controls.
- `start-failure-page.ts` header and language links, `recovery-backup-page.ts` key form, spinner, steps, filename and both sizes. Keep existing words.

## One PR before A2646

Run each named check to see it fail first, then rerun the changed suites with `pnpm --filter @waitron/server exec vitest run --maxWorkers=2` and their paths, one run at a time.

- [ ] **Empty email with scripts off.** In `recovery-safe-mode.test.ts` post spaces with a password. In `start-failure-page.browser.test.ts` submit unfinished setup without scripts. Mark every blank field red with `aria-invalid`, focus the first and omit the generic line. Cover both blank. In `recovery-start-again.test.ts:301` also expect the entered email back when just the password is missing. Distinguish blank from omitted in `recovery-administrator.ts` and `recovery-start-again.ts`. Render through `recovery-sign-in.ts`. Preserve wrong-credential, key and password-free setup behaviour.
- [ ] **Cancel after Save it again keeps Check Downloads.** In one `backup-supervisor.download.test.ts` variant follow Cancel from the key form, after a wrong key or failed repeat, during preparation and during sending. In `recovery-surface.ts` let the existing return to `/` show the saved page in its language only for a matching browser cookie. In `recovery-backup.ts` keep the previous name and size on the replacement job only for that browser. Restore those details before awaiting cancellation, isolating the aborted job’s callbacks by job identity. Leave active transfers running. Check first-save Cancel goes home, another browser sees no filename and retries stay blocked after save.

Also run the server tests for recovery-administrator, recovery-environment.boot, recovery-start-again, recovery-surface and start-failure-box. For P include two Design rule change lines correcting DESIGN.md:2354 and :2364. The owner said “Yes, land it (Recommended)” about #7889 as built (:2388), without naming these differences.

Show Lane P both fixes at phone and desktop widths in both themes before pushing. Record the Cloud distinction in the PR and ask P to confirm it. The watcher’s gate lands it. Estimated additions follow.

```text
Land-check:
product: 40-80
tests: 55-100
files:
- docs/superpowers/plans/2026-12-30-e-a2658-recovery-page.md
- apps/server/src/recovery-administrator.ts
- apps/server/src/recovery-start-again.ts
- apps/server/src/recovery-sign-in.ts
- apps/server/src/recovery-start-again.test.ts
- apps/server/src/recovery-backup.ts
- apps/server/src/recovery-surface.ts
- apps/server/src/recovery-safe-mode.test.ts
- apps/server/src/start-failure-page.browser.test.ts
- apps/server/src/backup-supervisor.download.test.ts
```
