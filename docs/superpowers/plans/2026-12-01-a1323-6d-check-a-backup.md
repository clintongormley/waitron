# A1323 PR 6d · Check a backup

A manager can check the newest scheduled archive with its master key from Backups. The box opens a
private scratch copy and one credential, removes the scratch copy and shows the last successful
check. Follow A1323 D15, PR 6d and §6. The design ledger in `~/waitron-campaign/a1323-plan-draft.md`
records owner “Accept all” for Q6 on 23 November 2026. The layout is in
`~/waitron-campaign/a1323-mockups/04-backups-card.html`. The choices below are proposed.

1. **Archive.** Add `apps/server/src/backup-master-key-check.ts`. Follow the fetch, validate and
   discard pattern in `admin-shutdown-backup.ts`. Read saved folder and archive bucket settings
   with `readArchiveSettings`, even with the schedule off. Use `buildBackupBackend` and
   `ownArchiveStamp` to choose this box’s newest archive by capture time. Fetch that file with
   `getFile` and `withDestinationCall` using the request’s abort signal. Relist once if the file
   vanishes. Use private `RESTORE_STAGING_DIR` scratch. Before fetching, require twice the listed
   size plus `START_FREE_SPACE_FLOOR` using `freeBytes`. Reuse `openingKeyFor` and
   `validateArtifactFile` with the configured modules, migration root, environment, both keys and
   private paths. Read capture time from the manifest, load the ring from the copy’s `secrets.env`
   and open one credential via `openStagedCopy`, `listCredentials` and `getCredential`. Proposed
   for an empty vault: use `readNodeSigningKey` on the copy, as emergency placement does, and
   refuse as unopenable secrets if the signing key is missing. Close the copy and clients and
   remove scratch in `finally`. The check ends at validation, before restore or provider work.
2. **Route and date.** In `backup-recovery-pack-api.ts` and `boot.ts`, add `POST /api/backup/check`
   with `{ masterKey }`. Use HTTPS, same origin, `system.manage`, fresh sign-in at admission and
   the shared typed-key limiter. Decode before downloading. Admit one backup check at a time
   and reuse `recovery.rate_limited` for another attempt. After cleanup, check the session and
   permission again. Write `backup.master_key_checked` with `recordActivity`, subject this node,
   actor the manager, data `{ archiveAt, keyName }`. Register it in `packages/db/src/activity-kinds.ts`.
   Use `readActivityForSubject` in the pack status read for display only. Keep the §6 label, with
   date and key name as the row value, including when a check used an older key.
3. **Replies and card.** Register and map `backup.check_no_archive` (404),
   `backup.check_older_key` with `keyName` (403) and `backup.check_secrets_unopenable` (422). A
   wrong key gets the field error unless the archive header names an older key, which gets its
   own refusal and can be entered in a fresh attempt. A sealed-packet reason or an absent sealed
   entry, `credentials.*`, or an absent fallback signing key gets the secrets refusal. Route
   missing manifest or dump, incompatible or damaged archive, and transfer or cleanup failures to
   the existing `backup.archive_invalid` wording. Keep the existing disk-space and rate-limit
   messages. In Dashboard’s `api/backup-api.ts`, `screens/recovery-pack-card.ts`,
   `widgets/backup-check-dialog.ts` and `i18n`, use the shared master-key field, §6 EN/ES copy and
   the existing key-change and problem-report actions. Show busy feedback while allowing Cancel
   to abort the request. Refresh status after success. Follow the forms and draft-scope rules.
   Update `guide/{en,es}/backups.md` and the A1323 backlog entry.
4. **Tests first.** `backup-master-key-check.route.test.ts` uses real archives. Cover newest
   selection, cleanup and success activity, named older key and typo on the current key, empty
   listing, broken sealed secrets, broken vault key, low space and refusal before archive access
   without permission or HTTPS. `backup-check-dialog.test.ts` and `.unsaved.test.ts` cover the date,
   retry, refusal actions and draft discard. Run the card/API suites, activity registry checks,
   `backup-staging-touchers`, `personal-log-params` and `errors-reachable`. Check the rendered card
   and dialog in both themes and at phone width. Two Claude run-it reviews. The owner lands the PR.

**For the watcher.** Clear the scheduled-folder and archive-bucket scope, with explicit wording
for Cloud-only and continuous-copy-only venues. Clear the empty-vault fallback and the date’s
30-day activity-log retention. The 240–310 product line estimate counts both destination reads,
safe scratch handling and the shared dialog’s form and refusal wiring. Tests take 180–230 lines.
