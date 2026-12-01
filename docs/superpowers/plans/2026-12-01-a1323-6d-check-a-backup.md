# A1323 PR 6d · Check a backup

A manager can check the newest scheduled archive with its master key from Backups. The box opens a
private scratch copy, checks its sealed recovery files and opens one vault credential. It removes the
scratch copy and shows the last successful check on the Recovery pack card. Follow A1323 D15,
PR 6d, mock-up 04 and §6. The design ledger in `~/waitron-campaign/a1323-plan-draft.md` records
owner “Accept all” for Q6 on 23 November 2026. The implementation choices below are proposed.

1. **Find and check the archive.** Add `apps/server/src/backup-master-key-check.ts`. Read saved
   folder and archive bucket settings with `readArchiveSettings`, including when the schedule is
   off. Use `buildBackupBackend` and `ownArchiveStamp` to choose this box’s newest archive by
   capture time. Fetch that file with `getFile` and `withDestinationCall`. If it has vanished, list
   once more. A destination that fails to list gives a read error. Use private `RESTORE_STAGING_DIR`
   scratch and let scheduled backups keep their turn. Before fetching, require the stored file’s
   size plus `START_FREE_SPACE_FLOOR` using `freeBytes`. Reuse `openingKeyFor` and
   `validateArtifactFile`, including its decode space check. Pass the configured modules, migration
   root, environment, both keys and private paths. Read the capture time from the manifest. Load the
   ring from the copy’s `secrets.env` as `restore-stream.ts` does. Open one credential with
   `openStagedCopy`, `listCredentials` and `getCredential`. If the venue vault is empty, propose
   checking the copy’s sealed node signing key via `readNodeSigningKey`, as emergency copy
   placement does. Close the copy and clients and remove scratch in `finally`. Never place a copy,
   call restore hooks or use an opened secret outside the local check.
2. **Route and date.** Add `POST /api/backup/check` in `backup-recovery-pack-api.ts`, wired in
   `boot.ts` with the archive validation inputs. Reuse HTTPS, same-origin, `system.manage`, fresh
   sign-in and the existing typed-key limiter. Run one check at a time through the existing backup
   API turn. In `errors.ts` register `backup.check_no_archive` for an empty listing and
   `backup.check_secrets_unopenable` for a failed packet open or vault read. A mistyped key for a
   current-key archive gets the field error. If it needs an older key, name it and let the manager
   enter it. Unreadable or incompatible archives, low space and cleanup failure get a backup error
   with no key rotation advice. After cleanup and a final session check, `recordActivity` writes
   `backup.master_key_checked`, subject this node, actor the manager, data `{ archiveAt, keyName }`.
   Register it in `packages/db/src/activity-kinds.ts`. Use `readActivityForSubject` in the pack
   status read for display only. Name the key with the displayed check date, including an older one.
3. **Card.** In Dashboard’s `api/backup-api.ts`, `screens/recovery-pack-card.ts`,
   `widgets/backup-check-dialog.ts` and `i18n`, add the action, the date and the shared master-key
   field. Use the EN/ES copy in §6, including Cancel and the existing Make a new master key and
   Report a problem flows. Refresh status after success and follow the forms and draft-scope rules.
   Update `guide/{en,es}/backups.md` and the A1323 backlog entry.
4. **Tests first.** `backup-master-key-check.route.test.ts` uses real archived files. Cover newest
   selection, cleanup and success activity, named older key and typo on the current key, empty
   listing, broken sealed secrets, broken vault key, low space and refusal before archive access
   without permission or HTTPS. `backup-check-dialog.test.ts` and `.unsaved.test.ts` cover the date,
   retry, refusal actions and draft discard. Run the card/API suites, activity registry checks,
   `personal-log-params` and `errors-reachable`. Check the rendered card and dialog in both themes
   and at phone width. Two Claude run-it reviews. The owner lands the PR.

**For the watcher.** The first cut checks scheduled folders and archive buckets. Cloud archive
reads use the Cloud recovery approval flow. Continuous bucket copies are a different format. Say
which copies this action can check for venues with only those sources. The card would show checks
from the last 30 days, using the existing activity log’s retention and no new saved status document.
Clear those limits and the empty-vault fallback before build. Estimate 240–310 product lines for
source selection, auth, cleanup and the card, plus 180–230 test lines and guide/backlog edits.
