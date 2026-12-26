# A1612 PR 3 · Review a scheduled backup without downloading it again

## Reuse search

Searched `apps/{setup,server}/src`, `packages/stream/src` and the PR 2 plan for `downloadStorageBackup`, `findStorageBackups`, `takeDownload`, `selectionId` and `parseBackupArchiveKey`.

- **Reuse** `recovery-preparation.ts`’s existing encrypted file, download ID, staging, discard and one-hour expiry. `hour-recovery-staged.test.ts` already covers retaining the file through clock preparation.
- **Extend** `recovery-copy.ts` and `restore-bucket-screen.ts` to distinguish changing the master key from choosing another backup. Reuse `sameBucket` and `StorageSelection`.
- **Reuse** `restore-storage.ts`’s `listFiles`, `checkedRestoreBucket`, `restoreFolders`, `normalisePrefix` and archive-name parser. Keep full discovery for Find backups and refresh only.

## Finish line · 2 hours

The watcher directed “Repeat download and repeat search go to PR 3” (`~/waitron-campaign-e/questions.md:614`, 26 December 2026, 17:58). Claude’s `receipts/a1612/list-review-2.md`, findings 3 and 4, recorded three downloads for three Reviews and 51 requests before a download with 24 folders.

A person can correct a mistyped master key, retry an interrupted preview or return from review without downloading the same scheduled file again. Starting a download checks the chosen folder and file without searching every other backup.

## Build and tests

- [ ] **Keep the encrypted download.** In `apps/setup/src/screens/recovery-copy.ts`, invalidate the preview when the key changes and preview the retained download with the current key. Keep it through Back to the same list and a refused restore. Carry its reference through `events.ts` and `setup-app.ts`’s existing storage return. In `screens/restore-bucket-screen.ts`, identify the selection by storage location, folder and filename. Release the current staged copy on changing selection, leaving the list or abandoning restore. Preserve cancellation, late-reply disposal and successful restore handoff. On expiry, forget the download and retry the same choice once. Refresh if a fresh download is unavailable. A key edit invalidates the preview locally. Keep any unpacked copy on the server until replacement so its encrypted file transfers with it (`recovery-preparation.ts` lines 654–657).
  - `screens/recovery-copy.test.ts` — “retries preview with the corrected key and one download”, “retries an interrupted preview without downloading again”.
  - `screens/restore-bucket-screen.test.ts` — “Back keeps the selected download”, “the same filename in another folder downloads separately”, “an expired download retries the chosen file without another search”.
  - `setup-app-live-backup.test.ts` — replace the immediate discard check at line 550. After refusal, transfer ownership from `setup-app.ts` line 2518 to the rebuilt recovery component. Check no discard at refusal, one download across a corrected key and repeated Review, then discard on leaving or closing.
- [ ] **Check only the chosen file.** In `apps/server/src/restore-storage.ts`, replace the download’s full discovery call. Share the child listing and scheduled file filtering with discovery. Refuse children when either listing limit makes discovery incomplete. Accept the entered folder directly. For a child, check membership against the existing bounded folder listing and exclusions. List scheduled files only in the selected folder, require the exact valid archive name and current positive size, then use the existing space check and stream. Preserve refusal of unlisted folders and files.
  - `apps/server/src/setup-drive-routes.test.ts` — “downloads a root file without discovering children”, “checks one selected child among 24 without reading siblings or live copies”. Extend the existing unlisted-file test for deeper, excluded and over-limit folders.

## Verification and limits

Watch each named regression fail first, then pass. Run changed suites and `restore-storage.test.ts` and `hour-recovery-staged.test.ts` individually, headless, with `--maxWorkers=2`. Check actual download, listing and discard calls after each operation finishes.

No visual, wording, guide, USB, Cloud, live-copy, clock or fiscal changes. No new storage cache, endpoint or expiry policy. Obtain Claude’s plan review and watcher clearance before building. After `finish-branch`, file the landing request for the watcher.

**Estimated additions** — 65–120 product lines and 100–180 test lines across nine files.

**Watcher update, 26 December 19:33** — When the local download expires, try the chosen file once more before refreshing the list. Drop damaged files. Show download progress only during the transfer. No further picture review is needed for hiding that line on reuse. Keeping the old unpacked copy through replacement can temporarily use extra disk space. See Lane E’s `retry-run-2.md`, finding 4.

Land-check:
product: 65-120
tests: 100-210
files:
- apps/setup/src/screens/recovery-copy.ts
- apps/setup/src/screens/recovery-copy.test.ts
- apps/setup/src/screens/restore-bucket-screen.ts
- apps/setup/src/screens/restore-bucket-screen.test.ts
- apps/setup/src/events.ts
- apps/setup/src/setup-app.ts
- apps/setup/src/setup-app-live-backup.test.ts
- apps/server/src/restore-storage.ts
- apps/server/src/setup-drive-routes.test.ts
