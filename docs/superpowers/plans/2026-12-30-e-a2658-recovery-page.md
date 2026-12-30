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

- [ ] **Blank email marks Email alone.** In `recovery-safe-mode.test.ts` post spaces with a password. In `start-failure-page.browser.test.ts` submit unfinished setup with a password and scripts off. Expect Email focused and red (`aria-invalid="true"`), no generic line. Distinguish submitted blanks from omitted fields in `recovery-administrator.ts` and `recovery-start-again.ts`. Render through `recovery-sign-in.ts`. Keep omitted-field, wrong-password, key and password-free setup responses.
- [ ] **Cancel after Save it again keeps Check Downloads.** In `backup-supervisor.download.test.ts` follow Cancel from the key form, during preparation and while sending. Both exits point home (`recovery-backup-page.ts:37`, `recovery-backup.ts:204–212`). Through those files and `recovery-surface.ts`, preserve the return choice across refusals. Show the prior filename and size in the chosen language only to the same browser, using its current job. First-save Cancel still goes home. Leave active transfers running and retries blocked after saving.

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
- apps/server/src/recovery-backup-page.ts
- apps/server/src/recovery-backup.ts
- apps/server/src/recovery-surface.ts
- apps/server/src/recovery-safe-mode.test.ts
- apps/server/src/start-failure-page.browser.test.ts
- apps/server/src/backup-supervisor.download.test.ts
```
