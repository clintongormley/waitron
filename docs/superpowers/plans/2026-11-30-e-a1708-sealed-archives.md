# A1708 PR 6c · Seal archive recovery files to the master key

**Finish line.** The archive key opens the sales data in a saved local or Cloud copy. The venue’s
master key opens the recovery files. For Cloud restore, enter it under the chosen copy on the box.
The owner asked for “one master key which unlocks everything” and decided to seal the box’s secrets.
See [A1323](../../backlog/box.md#a1323-one-master-key-for-the-venue), PR 6c and Q5/D8/D21 in the 23 November
design. #4796 supplies keyless verification and #4424 supplies copy selection. The owner lands 6c.

- [ ] **Capture.** In `archive-entries.ts` and `backup-sweep.ts`, reuse the packet helpers in
  `sealed-state.ts` and select the public key for the capture’s numbered backup key. Seal the required
  recovery files (`secrets.env`, `tls/*` and optional `backup.env`) in `sealed.wsp`. Keep `trading.env`
  and `secrets/module-evidence/*` at their current paths for identity, environment and fiscal
  evidence. Keep both outer frames and the bucket row.
  Fail capture through the existing backup failure path if the named public key is missing. In
  `backup-sweep-file.test.ts`, open a real capture with its outer key and check the database, packet
  and absence of plain key files. Open the packet with the master key and check `secrets.env`.
- [ ] **Check the data.** In `backup-verification-archive.ts`, `backup-verification.ts` and
  `backup-verification-compatibility.ts`, check the packet’s id using `packetMasterKeyId`. Cloud’s
  outer frame has no recipient id, so require a matching public key in the copy’s `master_keys`.
  Report `sealed_key_mismatch` when none matches. The allowed-entry and presence checks in
  `backup-verification-compatibility.ts` require `trading.env` and `sealed.wsp`. Keep 6b’s empty-file
  refusal for `trading.env` and keep the existing identity, environment and module checks. Let `admin-shutdown-backup.ts` and `backup-data-placement.ts` check and place the database
  only. Compare the packet id to the local file header’s id. Cover a missing packet, a foreign key,
  an older recorded key and successful shutdown read-back in the installed verifier and shutdown tests.
- [ ] **Open and stage.** Thread the supplied master key through `setup-operation-routes.ts`,
  `setup-recovery-preparation-api.ts`, `recovery-preparation.ts`, `recovery-backup-preview.ts` and
  `restore-command.ts`. In `restore.ts`, accept `sealed.wsp` in the archive entry check, including the
  emergency database-only path. In `restore.ts` and `restore-request.ts`, open the packet while the request
  holds the key. Use the existing stream-entry staging pattern to store the opened entries at mode
  0600 alongside the derived authority and outer key. Bind them to the validated archive’s existing
  source id and recheck it on restart. Reuse secret placement and cleanup, including Cloud’s
  `backup.env` filter. Keep raw master-key and sealing private-key bytes out of staging and logs.
  Prove incorrect keys refuse before staging, correct keys restore the certificate, and a restart
  and emergency database-only copy both succeed. Start in `restore-artifact-file.test.ts`,
  `setup-api.cloud-recovery.test.ts` and `handover-copy-from-backup.test.ts`.
- [ ] **Use one field.** Reuse the master-key control in `recovery-copy.ts` under the selected copy in
  `cloud-restore-screen.ts`. Send the same value to the box’s preview and restore routes through
  `setup-app.ts` and `api/client.ts`, reusing it for the recovery review. Check field refusals and
  two languages in `cloud-restore-screen.test.ts` and the running screen. Update the backup-recovery
  guides and A1323. Update `cloud-backup-fixture.ts`, `cloud-recovery-client-fixture.ts` and the
  installed verifier fixture (`testing/backup-verification-fixture.ts`). Tell Lane G about the verifier verdict and the master key needed for restore.

**Gate.** First see each new assertion fail. Expect about 400 added program lines and 500 added
test lines, plus fixture changes. Run changed suites, restart and stream cases, scratch/staging,
durable-write and guide guards, and the unedited fiscal write-path and `inmutabilidad` suites.
Finish-branch runs two Claude reviews. PR 6d owns Check a backup.
