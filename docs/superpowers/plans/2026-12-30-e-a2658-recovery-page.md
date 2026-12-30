# A2658 · Sign in and cancel a backup after a failed start

## Reuse search

In `apps/server/src/`, `rg 'emailInput|passwordMissing|choiceMissing'` found the two sign-in handlers. Keep the browser’s required-field check (`guide-pages.ts:53–86`). `rg 'Save it again|preparing|backupRequest'` found the saved page, browser cookie and download tests. Reuse all three.

**Cloud gap.** `rg 'cloudBackupEnabled|storedAt|capturedAt'` found no daily-only setting for frame 25. Without a storage stream, enabled Cloud archives also select live Cloud (`backup-settings-document.ts:48`, `stream-host.ts:490–495`, `start-failure-box.ts:170–179`). Keep 17 for unknown live time, generic steps for other scheduled storage and 26 for none. After publication, `cloud/snapshots/state.json` records the capture start as `storedAt`, even for monthly copies. This optional time can survive a lost copy (`backup-sweep.ts:302,547`, `cloud-archive-target.ts:236–240,352,401–402,422–423`). No new storage, inferred time or Cloud change.

## Current design

- In `DESIGN.md`, see “Proving who you are on a box that did not start” for form pictures 03–08, 20 and 38, and “What the page of a box that did not start says, in this order” for the saved file. The owner approved the whole page on 29 December 2026 at 21:32 (“Yes, as drawn (Recommended)”). The `pB-recovery` mockups entry points to their replacement, `~/waitron-campaign-p/designs/a2555-whole/pictures/`. Empty fields follow A2565, 28 December.
- Lane E `questions.md`, watcher 30 December 12:22, narrowed 12:13 to “keep my 00:33 decision; fix the email and Cancel only”. Frame 25 has no unbuilt entry in DESIGN.md.

## Pieces used

- `guide-pages.ts` card, field styles, buttons and `formLine`, `carry-on.ts` email input, `recovery-sign-in.ts` password and key controls.
- `start-failure-page.ts` header and language links, `recovery-backup-page.ts` key form, spinner, steps, filename and both sizes. Keep existing words.

## Scope cleared by the watcher on 30 December at 12:32

The watcher narrowed the plan after Claude’s review. Show Lane P a browser picture of a blank email. Leave sign-in alone if the script marks the field red. Keep frame 17 for Cloud with no confirmed time and ask P to confirm that reading.

From **Save it again**, Cancel on the master-key form returns to Check Downloads with the same filename and sizes. Use the existing browser cookie and saved result. For a first save or a different browser show the first page. Leave Cancel during preparation and sending alone. Keep no earlier job.

In the after-retry case in the download suite, follow both links and check the file details and the other browser. Run the server recovery and start-failure tests. Show P the result before pushing. The watcher’s gate handles landing.

```text
Land-check:
product: 4-30
tests: 10-40
files:
- docs/superpowers/plans/2026-12-30-e-a2658-recovery-page.md
- apps/server/src/recovery-backup-page.ts
- apps/server/src/recovery-surface.ts
- apps/server/src/backup-supervisor.download.test.ts
```
