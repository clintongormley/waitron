import { backupKey, sealingPublicKey } from "@waitron/credentials";
import { SEALED_RECOVERY_ENTRY, TRADING_ENV_ENTRY } from "../archive-entries.js";
import { SEALED_NAMES } from "../archive-recovery.js";
import { packArchive, type ArchiveEntry } from "../backup-archive.js";
import { sealNodeState } from "../sealed-state.js";
import { RECOVERY_FILES } from "../state-secrets.js";
import { HELD_MASTER_KEY, HELD_MASTER_KEY_TEXT } from "./recovery-key.js";
import type { ArchiveRequest } from "../restore-request.js";
import type { RestoreTarget } from "../restore-gate.js";
import type { WaitronModule } from "@waitron/module";
import { encryptArtifactFileUnderBackupKey } from "../artifact-cipher-file.js";
import { encryptArtifactUnderBackupKey } from "../artifact-cipher.js";
import { backupKeyFrameInput } from "../backup-key-record.js";
import { remarked } from "./backup-mark.js";
import { heldBackupKey, HELD_MASTER_KEY_DAY } from "./backup-key.js";

/** Writes `plaintext` to `path` as a version 2 file under backup key `n` (1 unless given) of
 * `masterKey` made on `day`, as a backup run holding that key writes it. */
export async function writeMasterKeyArchive(
  path: string,
  plaintext: Uint8Array,
  masterKey: Uint8Array,
  n = 1,
  day = HELD_MASTER_KEY_DAY,
): Promise<void> {
  await encryptArtifactFileUnderBackupKey(
    (async function* () {
      yield plaintext;
    })(),
    path,
    backupKeyFrameInput(heldBackupKey(masterKey, n, day)),
  );
}

/** {@link writeMasterKeyArchive}'s file as bytes. */
export function masterKeyArchiveBytes(
  plaintext: Uint8Array,
  masterKey: Uint8Array,
  n = 1,
  day = HELD_MASTER_KEY_DAY,
): Buffer {
  return encryptArtifactUnderBackupKey(
    plaintext,
    backupKeyFrameInput(heldBackupKey(masterKey, n, day)),
  );
}

/** Pack a restore fixture with the current archive layout, marked under backup key 1 of
 * `masterKey`. Supply explicit recovery files when a test uses their contents. */
export function packSealedArchive(
  entries: readonly ArchiveEntry[],
  masterKey: Uint8Array = HELD_MASTER_KEY,
): Buffer {
  const recovery = entries.filter(({ name }) => SEALED_NAMES.has(name));
  const present = new Set(recovery.map(({ name }) => name));
  for (const relativePath of RECOVERY_FILES) {
    const name = `secrets/${relativePath}`;
    if (name !== TRADING_ENV_ENTRY && !present.has(name))
      recovery.push({ name, bytes: Buffer.alloc(0) });
  }
  const packed = [
    ...entries.filter(({ name }) => !SEALED_NAMES.has(name)),
    { name: SEALED_RECOVERY_ENTRY, bytes: sealNodeState(recovery, sealingPublicKey(masterKey)) },
  ];
  return packArchive(remarked(packed, backupKey(masterKey, 1)));
}

export async function stageArchiveFixture(
  stateDir: string,
  candidate: ArchiveRequest<RestoreTarget>,
  modules?: readonly WaitronModule[],
  migrationsRoot: string | null = null,
  checkAuthority = true,
) {
  const activeModules = modules ?? (await import("../modules.js")).ALL_MODULES;
  const { stageRestoreRequest, validateArchiveForStaging } = await import("../restore-request.js");
  return stageRestoreRequest(
    stateDir,
    { ...candidate, masterKey: candidate.masterKey ?? HELD_MASTER_KEY_TEXT },
    (request, authority) =>
      validateArchiveForStaging(
        request,
        {
          stateDir,
          modules: activeModules,
          migrationsRoot,
          oldBoxGone: true,
          now: () => new Date(),
        },
        checkAuthority ? authority : undefined,
      ),
  );
}
