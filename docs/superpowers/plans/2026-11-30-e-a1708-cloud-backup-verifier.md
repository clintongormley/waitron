# A1708 PR 6b — Cloud backup data verification

The owner asked “ideally we'd just have one master key which unlocks everything” (4 November,
[A1323](../../backlog/box.md#a1323-one-master-key-for-the-venue)). The A1323 draft’s Q7 records
“Accept all” (23 November, about 16:58) for “Cloud's verifier stops opening credentials”.
Lane E’s watcher assigned D14 and PR 6b on 30 November at 19:02.

Cloud will authenticate an archive and verify its database data without opening venue credentials.
The delivered key still opens the outer archive and its legacy recovery files. PR 6c seals those
files to the master key and changes restore.

- [ ] **Fail first.** Reseal the production archive fixture in
  `apps/server/src/backup-verification.installed.test.ts` with unusable, nonempty
  `secrets.env` and TLS bytes and malformed optional `backup.env`. Keep the outer key, database
  and trading identity/environment valid. Expect `passed/none`, `activation: "not_attempted"`,
  unchanged source and empty scratch. Observe `unavailable/secret_unavailable` first. Keep the
  genuine archive and wrong outer key controls.

- [ ] **Place and check the databases.** Keep `backup-verification-compatibility.ts`’s
  path, file presence, identity/environment, owner, journal and vault-purpose checks. In
  `backup-verification.ts`, after compatibility and `readCopyNode`, refuse otherwise admissible
  empty required files with the existing `unavailable/secret_unavailable`. Delete
  `backup-verification-secrets.ts`, including ring, inner backup-key and TLS checks.
  Use `placeBackupDatabase` for the venue and node copies. Keep outer authentication, request
  bindings, integrity, read-only queries, limits and cleanup. The shutdown rehearsal keeps
  `placeBackupData` and `resolveBackupKeyInputs`.

- [ ] **Verify stored data and public evidence.** Update policies and results together.
  Keep `vault:` ownership declarations. Remove legacy env inputs from these owners.

  | Owner and production file | Final checks and entries | Checks to preserve |
  | --- | --- | --- |
  | Composition `credentials-backup-verification.ts` and Credentials `backup-verification.ts` | `data`, no entries | Encrypted row equality, shape, known purposes and uniqueness |
  | Identity `backup-verification.ts` | `data`, no entries | Joins, hashes, public passkeys and TOTP envelope shape |
  | Payments `backup-verification.ts` | `data`, `immutable`, no entries | Existing data and references, matching credential presence on both copies, active-reader and zero-schema rules |
  | VeriFactu `backup-verification.ts` and `backup-verification-secrets.ts` | `chain`, `history`, `entries`; optional `secrets/module-evidence/fiscal-verifactu/hour-history.json` | Chains, immutable certificate rows, hour history and authority. Keep source/taxpayer, unambiguous latest certificate installation and credential-row presence checks, including the empty preproduction case |
  | Composition `node-backup-verification.ts` and DB `backup-evidence.ts` | `data`; required `node.dump` | Signing-row shape and existing size refusal, matching Ed25519 public key across copies, membership and keyless rules |

  Delete VeriFactu’s `captured_certificate` effect with its `secret` check. Retire verifier-only
  credential readers and Stripe/SumUp callbacks in `src/card-provider.ts`. Keep runtime helpers.

- [ ] **Verify.** Run server `src/backup-verification`, `src/backup-data-placement.test.ts`,
  `src/backup-supervisor.test.ts`, `src/cloud-recovery-v2.test.ts` and
  `src/restore-request.verification.test.ts` with Vitest. Repoint installed, permission and settings
  placement spies. Assert no legacy files are placed. Keep the supervisor spy and trading identity
  refusals. Run changed verifier suites in Composition (including credentials, node and inventory),
  Credentials (including its export pin), Identity, Payments, Stripe, SumUp, VeriFactu and DB
  (`src/backup-evidence.test.ts`). Run affected typechecks and the unedited VeriFactu
  `src/write-path.e2e.test.ts` and `src/inmutabilidad.test.ts`.

- [ ] **Handoff.** Update A1323 and the verifier boundary in `docs/developers/conventions-data.md`.
  Tell Lane G which owner checks and policy digests changed. `secret_invalid`,
  `secret_format_unsupported` and inner `decryption_unavailable` cease. Outer-key decryption
  failures remain. `secret_unavailable` remains for missing/mismatched delivered keys, empty
  required files and missing fiscal credentials when required. A pass covers data, including
  opaque credential rows. Use a test restore to check credential, TLS and certificate usability.
  Keep v1 and exact-target admission. Follow [release qualification](../../operations/backup-verifier-release.md)
  with G using the new build, image and bundled target before snapshot admission.

Estimate 100 production and 150 test lines added or replaced, 450 production and 800–1,200 test
lines removed. The watcher clears implementation and the owner lands the PR.
