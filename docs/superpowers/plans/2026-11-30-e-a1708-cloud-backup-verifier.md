# A1708 PR 6b — Cloud backup data verification

The owner asked “ideally we'd just have one master key which unlocks everything” (4 November,
A1323 in [Box backlog](../../backlog/box.md#a1323-one-master-key-for-the-venue)). The Lane E
watcher assigned PR 6b on 30 November at 19:02, following the A1323 draft’s D14 and PR 6b.

Cloud will authenticate an archive and verify its database copy without opening venue credentials.
The delivered Cloud key still opens the outer archive, which still contains legacy recovery files.
PR 6c seals those files to the master key and changes restore.

- [ ] **Fail first.** Use the production archive fixture in
  `apps/server/src/backup-verification.installed.test.ts`. Keep the outer key, database and
  trading identity/environment valid. Reseal with nonempty `secrets.env` lacking a vault key,
  unusable TLS bytes and a malformed optional `backup.env`. Expect `passed/none`,
  `activation: "not_attempted"`, unchanged source and empty scratch. First expect
  `unavailable/secret_unavailable`. Keep the genuine archive and wrong outer key controls.

- [ ] **Verify and place only the data.** In `apps/server/src/backup-verification{,-secrets,-compatibility}.ts`,
  keep required nonempty recovery files and allowed paths. Drop the captured ring, inner key, CA
  and certificate checks and `verifyBackupKeyPlacement`. Keep outer authentication, archive and
  request bindings, trading identity and environment, journal, owner and vault-purpose admission.
  Call `placeBackupDatabase` in `backup-data-placement.ts` to place and migrate the venue and
  node copies without writing recovery files. Keep scratch limits, query-only checks and cleanup.
  Shutdown rehearsal still calls `placeBackupData`, which uses `resolveBackupKeyInputs`.

- [ ] **Keep key-free owner checks.** In the existing `src/backup-verification*.ts` files in
  credentials, identity, payments and fiscal-verifactu, and composition’s credentials and node
  owners, drop credential opening and retire verifier-only helpers after tracing their callers.
  Keep encrypted row equality, shape and known purposes, identity joins and hashes, public passkeys
  and TOTP envelope shape, and payment data, references and active-reader credential presence.
  Drop the Stripe and SumUp verifier-only payload callbacks. Keep fiscal chains, immutable
  certificate rows, hour history, public trust and authority checks. Preserve credential and
  installation evidence presence rules using row metadata, including preproduction’s empty case.
  In `packages/db/src/backup-evidence.ts` keep source membership/public-key checks and keyless
  rules using the node signing row’s presence and shape. Retire private-key pairing.
  Remove legacy secret inputs and secret-opening result checks from owner policies together.
  Keep `vault:` purpose declarations, `node.dump` and the fiscal hour-history entry.

- [ ] **Verify.** Run every changed verifier suite and the real composition inventory checks.
  Use `pnpm --filter @waitron/server exec vitest run src/backup-verification src/backup-data-placement.test.ts src/backup-supervisor.test.ts src/cloud-recovery-v2.test.ts src/restore-request.verification.test.ts`.
  Repoint placement spies and prove the verifier never places legacy files. Retire only assertions
  that require the dropped secret checks. Run the fiscal goldens `src/write-path.e2e.test.ts`
  and `src/inmutabilidad.test.ts` unedited in `@waitron/fiscal-verifactu`.

- [ ] **Handoff.** Update A1323 and the verifier boundary in `docs/developers/conventions-data.md`.
  Give Lane G the real check and reason diff. Expect `secret_invalid` and
  `secret_format_unsupported` to stop being emitted and `decryption_unavailable` to remain for an
  incorrect outer key. Keep the v1 wire contract and exact target admission. Follow
  [release qualification](../../operations/backup-verifier-release.md) with G for the new build,
  image and bundled target before Cloud snapshot admission.

Plan for about 100 production and 150 test lines added or replaced. Allow about 450 production and
800–1,200 test lines removed because several suites test only the retired secret readers. Cloud’s
verifier is the only product path in this slice. Claude reviews the plan, the watcher clears the
build and the owner lands the reviewed PR.
