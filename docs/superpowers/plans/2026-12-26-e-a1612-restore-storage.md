# A1612 · Restore a backup on a replacement box

## Reuse search

Searched `apps/{setup,server}/src`, `packages`, `DESIGN.md` and the UI guides for `setup-drive-backups`, `parseBackupArchiveKey`, `readPointer` and `wt-box-time-dialog`. Extend the location form and USB list. Reuse first setup’s clock choices and the shared window. Use the USB restore space rule in `drive-backup-files.ts`. The backup check filters out the lost box’s files. The continuous copy alone misses scheduled-only venues (lane E, `receipts/a1612/facts.md`).

## Current design

The owner approved `a1612-1.png` on 26 December 2026 at 13:05, “Yes, build it (Recommended)” in `desk/done/20261226-0502-e-a1612-restore-storage.md`. Lane P’s `~/waitron-campaign-p/designs/a1612/` contains `design.md` § What a person sees and `builder-notes.md` which cover frames 0–9. Replace the 13 December location, inline clock and retry states. Keep the existing review warnings and live shortcut (`DESIGN.md` lines 4876–4891).

## Pieces used

- Setup uses `role-screen.ts` choices, `restore-bucket-screen.ts` fields and pack, `drive-backups.ts` radios with `form-styles.ts`, `old-box-question.ts` ticks and `restore-facts.ts` details. Keep `i18n/t.ts` dates and shared `bytes-format.ts` sizes and `short-node-id.ts` IDs.
- Keep `packages/ui/src/components/wt-{input,master-key-input,button,form-actions,box-time-dialog}.ts` for fields, buttons, refusal lines and clocks.

## PR 1 · Check the time during restore · 1 h 45

- [ ] **Clock** · `recovery-hour-automatic.browser.test.ts` — “asks once and continues once”. Share `first-hour.ts`’s comparison with `recovery-hour.ts` through `clock-wait.ts`. Use `seconds` and omit `required`. Cover agreement, disagreement, correction and both missing-clock choices including the on-box warning. Internet confirmation closes the window. Leave fiscal behaviour, countdown, handover and emergency switch unchanged.
- [ ] **Page** · `restore-check.test.ts` — “Close keeps answers and cancels this attempt”. Reuse Cancel. Pass retry state and action through `setup-contract.ts` to `restore-check.ts`. Put Try again or Check again beside Cancel. Replace Keep this page open with the failure. Update guide clock steps and remove just the clock bullet.

Land-check:
product: 90-190
tests: 100-220
files:
- docs/superpowers/plans/2026-12-26-e-a1612-restore-storage.md
- packages/module/src/setup-contract.ts
- packages/fiscal-verifactu/src/setup/first-hour.ts
- packages/fiscal-verifactu/src/setup/clock-wait.ts
- packages/fiscal-verifactu/src/setup/recovery-hour*.ts
- apps/setup/src/screens/restore-check*.ts
- apps/setup/src/screens/recovery-hour.test.ts
- apps/server/src/guide/*/backup-recovery.md
- docs/backlog.md
- docs/backlog/box.md

## PR 2 · Restore from your own storage without USB · 2 h 45

- [ ] **Storage** · New `restore-storage.test.ts` — “finds both kinds before the master key”. Reuse folder validation only. Keep `locateBucketCopy` and command-line restore unchanged. Send the exact chosen live folder. Search only for the new list in the entered folder and its direct children even with a live copy. Proposed above 24 children or on truncation, show only direct backups if present, otherwise ask for the exact folder. Combine `readPointer`’s box ID and `newestUpload` with `S3Backend.list` sizes and parsed file dates and IDs.
- [ ] **Server** · `setup-drive-routes.test.ts` — “rejects unlisted files”. Keep secure setup checks. Recheck the selected folder and name. Review that live copy or download one file with space for its size plus the startup floor. Stream byte counts to Setup from `S3FileStore.readStream`. Release busy on disconnect. `setup-api.test.ts` — “restores the reviewed bytes”. Extend `receiveRestoreArchive` to reuse the temporary file by ID through preview, preparation and restore. Preserve key, source and old-box checks. Extend staged recovery’s single slot with the encrypted file. Hold through countdown, move at final restore and clear on discard, replacement, an hour idle or boot. Leave Cloud unchanged.
- [ ] **Browser** · `restore-bucket-screen.test.ts` — “Find backups then Review backup”. Enter details once. Show an empty result above the buttons or one list, newest first. Show five then Show more, including USB. Only USB keeps filenames and Look again. Label Live backup. Select newest unless several boxes contributed (show short IDs) or a live date is Unknown (put it first). In either case select nothing. Put key and pack below. Lock all but Back during download. Back stops file downloads and ignores late replies. Focus the first added row on Show more. Keep the old-box question here and wrong-key refusal under the key. Show “The selected backup is no longer available.” and refresh if it vanished. Back from review keeps choice and key. Back from the list keeps storage details for a fresh search.
- [ ] **Return** · `setup-app-live-backup.test.ts` — “reviews the file’s saved live location and returns to the list”. From USB show the live row alone, selected with the key, auto-review and show refusals there. Retire only Setup’s `shell.bucket.only_backup_files` and its uses. Keep the server code for the command line. Update Join or recover and guide § Choose your copy. Delete A1612.

Land-check:
product: 420-740
tests: 350-650
files:
- apps/server/src/errors.ts
- apps/server/src/setup-api-errors.ts
- apps/server/src/setup-request-fields.ts
- apps/server/src/s3-backend.ts
- apps/setup/src/restore-refusal.ts
- apps/setup/src/setup-app.test.ts
- docs/developers/shared-pieces.md
- docs/developers/design-system.md
- apps/server/src/restore-storage*.ts
- apps/server/src/restore-stream*.ts
- apps/server/src/setup-drive-routes*.ts
- apps/server/src/setup-api.test.ts
- apps/server/src/setup-api-deps.ts
- apps/server/src/boot-setup.ts
- apps/server/src/drive-backup-files.ts
- apps/server/src/setup-archive-upload.ts
- apps/server/src/setup-recovery-preparation-api.ts
- apps/server/src/recovery-preparation.ts
- apps/server/src/setup-operation-routes.ts
- apps/setup/src/api/client.ts
- apps/setup/src/api/restore-storage.ts
- apps/setup/src/events.ts
- apps/setup/src/live-backup.ts
- apps/setup/src/bucket-errors.ts
- apps/setup/src/setup-app.ts
- apps/setup/src/setup-app-live-backup.test.ts
- apps/setup/src/screens/restore-bucket*.ts
- apps/setup/src/screens/restore-check.ts
- apps/setup/src/screens/restore-screen.ts
- apps/setup/src/screens/recovery-copy*.ts
- apps/setup/src/widgets/drive-backups*.ts
- apps/setup/src/i18n/strings/start*.ts
- apps/setup/src/i18n/strings/restore*.ts
- apps/setup/src/i18n/strings/shell*.ts
- apps/server/src/guide/*/backup-recovery.md
- docs/backlog.md
- docs/backlog/box.md

For each PR, watch named tests fail then pass. Run changed suites and `guide-backup-recovery.test.ts` singly with `--maxWorkers=2`. Update screens and guides in English, Spanish, Catalan, Valencian and Galician. Compare phone and wide views in both themes. Include `Design rule change:` in each PR. After lane P passes, file a landing request with this section and its report. The watcher handles landing.
