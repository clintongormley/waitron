# A1323 PR 6d · Check a backup

A manager can check the newest scheduled archive with its master key from Backups. The box opens the
archive and its sealed recovery files in private scratch, opens one vault credential when the copy
has one, and clears scratch. The Recovery pack card shows the last successful check. Follow A1323
D15, PR 6d, mock-up 04 and §6 wording, accepted by the owner on 23 November 2026 in Q6 (“Accept all”).

1. **Check the archive.** Add `apps/server/src/backup-master-key-check.ts`. Read the configured
   scheduled folder and archive bucket through `readArchiveSettings` and `buildBackupBackend`.
   Reuse backup status’s archive-name parser to select the newest real archive for this box by
   capture time. Fetch only that file with `getFile` and `withDestinationCall`. Use private scratch
   under `RESTORE_STAGING_DIR` and the existing staging turn for selecting and fetching so retention
   cannot delete the selected archive mid-read. Close destination clients and remove scratch in
   `finally`. Reuse `openingKeyFor` and `validateArtifactFile` with the supplied key and private
   destination paths. Use the resulting manifest timestamp in the success answer. Load the ring
   from the copy’s `secrets.env` as `restore-stream.ts` does. Open one credential with
   `openStagedCopy`, `listCredentials` and `getCredential`, then close the copy. A vault with no
   rows can pass after its ring opens. No restore hooks, live database replacement, key changes,
   credential output or provider calls using the opened credential.
2. **Route and date.** In `backup-recovery-pack-api.ts` and `boot.ts`, add
   `POST /api/backup/check` with `{ masterKey }`, using the recovery pack’s HTTPS, same-origin,
   permission (`system.manage`) and typed-key attempt rules. Ask for the archive’s key, which can
   be older than the venue’s current key. Reuse the wrong-key refusal and its named key from
   `openingKeyFor`. Give distinct replies for an empty listing and unopenable sealed secrets or
   vault. Source read and scratch errors use the existing general backup error. After cleanup and
   a final session check, `recordActivity` writes `backup.master_key_checked` with the archive time
   and manager id. Register the kind in `packages/db/src/activity-kinds.ts`. Use
   `readActivityForSubject` in the pack status read for the last check’s date, for display only.
3. **Card.** In Dashboard’s `api/backup-api.ts`, `screens/recovery-pack-card.ts`,
   `widgets/backup-check-dialog.ts` and `i18n`, add the action, the date and the shared master-key
   field. Use the EN/ES copy in §6, including Cancel and the existing Make a new master key and
   Report a problem flows after a secrets refusal. Refresh pack status after success. Follow the
   shared forms and draft-scope rules. Update `guide/{en,es}/backups.md` and the A1323 backlog entry.
4. **Tests first.** In `backup-master-key-check.route.test.ts` use real scheduled archives in a
   scratch fixture. Assert that the newest wins, success records once and clears scratch, empty or
   wrong key records nothing, the named older key works, and an unreadable sealed packet or vault
   leaves no success. Assert refusal before archive access without permission or HTTPS. In
   `backup-check-dialog.test.ts` and `.unsaved.test.ts` check the displayed date, retry with the
   named key, the secrets refusal’s actions and draft discard. Run the existing recovery pack card
   and API suites and applicable activity, staging and error guards. Show the card and dialog in
   both themes and at phone width. Use two Claude run-it reviews; the owner lands the PR.

**Source decision for the watcher.** “Newest archive” here covers a configured scheduled folder or
archive bucket. A continuous bucket copy has a different format, and Waitron Cloud archive reads
require the Cloud recovery approval flow. Use explicit wording for Cloud-only setups to avoid
implying they have no backups. No new Cloud read or approval flow in this PR. Estimate 260–340
product lines and 180–240 test lines, plus the guide and backlog edits.
