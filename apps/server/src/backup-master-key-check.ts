import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  getCredential,
  isPurpose,
  listCredentials,
  loadKeyRing,
  masterKeyId,
  readNodeSigningKey,
  type KeyRing,
} from "@waitron/credentials";
import { readMasterKeyPublicKeys, withTransaction, type Database } from "@waitron/db";
import { AppError, diskFullIn, hasCode, isAppError } from "@waitron/shared";
import { requireBackupReadSpace } from "./restore-space.js";
import { makeBackupReadScratch } from "./admin-shutdown-backup.js";
import { SEALED_RECOVERY_ENTRY } from "./archive-entries.js";
import { SEALED_NAMES } from "./archive-recovery.js";
import { readArchiveSettings } from "./archive-settings.js";
import { readArtifactFileHeader } from "./artifact-cipher-file.js";
import { buildBackupBackend } from "./backup-backends.js";
import { withDestinationCall } from "./backup-destination-call.js";
import { headerKeyName, headerOpeningKey, masterKeyHeader } from "./backup-file-key.js";
import { BACKUP_KEY_PREFIX, ownArchiveStamp } from "./backup-keys.js";
import { parseEnvFile } from "./env-file.js";
import { errnoOf } from "./errno.js";
import "./errors.js";
import { openStagedCopy, validateArtifactFile, type ValidationFileDeps } from "./restore.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import type { StorageBackend, StoredObject } from "./storage-backend.js";

export type BackupCheckConfig = Pick<
  ValidationFileDeps,
  "environment" | "migrationsRoot" | "modules"
>;

type CheckInput = BackupCheckConfig & {
  stateDir: string;
  nodeId: string;
  db: Database;
  ring: KeyRing;
  masterKey: string;
  signal: AbortSignal;
};

function unreadableSecrets(): AppError {
  return new AppError("backup.check_secrets_unopenable", {});
}

async function openArchiveKey(artifactPath: string, input: CheckInput) {
  const header = masterKeyHeader(await readArtifactFileHeader(artifactPath));
  const keyName = headerKeyName(header);
  try {
    return { keyName, recoveryKey: headerOpeningKey(header, input.masterKey) };
  } catch (error) {
    if (!isAppError(error) || !hasCode(error, "promotion.break_glass_invalid")) throw error;
    const keys = await readMasterKeyPublicKeys(input.db);
    if (keys.slice(0, -1).some((key) => masterKeyId(key).equals(header.masterKeyId)))
      throw new AppError("backup.check_older_key", { masterKeyReference: keyName });
    throw new AppError("promotion.break_glass_invalid", {});
  }
}

async function openCredential(
  copy: Awaited<ReturnType<typeof validateArtifactFile>>,
  nodeId: string,
) {
  const env = copy.secretEntries.find(({ name }) => name === "secrets/secrets.env");
  if (env === undefined) throw unreadableSecrets();
  const ring = loadKeyRing(parseEnvFile(Buffer.from(env.bytes).toString("utf8")));
  const store = await openStagedCopy(dirname(copy.databasePath));
  try {
    const opened = await withTransaction(store.venue, async (tx) => {
      const [credential] = await listCredentials(tx);
      if (credential === undefined) return false;
      if (!isPurpose(credential.purpose)) throw unreadableSecrets();
      await getCredential(tx, ring, { purpose: credential.purpose });
      return true;
    });
    if (!opened && (await readNodeSigningKey(store.node, ring, nodeId)) === null)
      throw unreadableSecrets();
  } finally {
    await store.close();
  }
}

function vanished(error: unknown): boolean {
  return (
    errnoOf(error) === "ENOENT" ||
    (isAppError(error) &&
      hasCode(error, "backup.destination_request_failed") &&
      error.params.status === 404 &&
      error.params.name === "NoSuchKey")
  );
}

export async function checkBackupMasterKey(
  input: CheckInput,
): Promise<{ archiveAt: string; keyName: string }> {
  const backends: StorageBackend[] = [];
  let root: string | undefined;
  try {
    try {
      const settings = await readArchiveSettings(input.db, input.ring);
      if (!settings?.destinations.length) throw new AppError("backup.check_no_archive", {});
      const { signal, nodeId } = input;
      for (const destination of settings.destinations)
        backends.push(buildBackupBackend(destination));
      const call = <T>(run: Parameters<typeof withDestinationCall<T>>[2]) =>
        withDestinationCall(signal, settings.destinationTimeoutMs, run);
      root = await makeBackupReadScratch(input.stateDir, "check-");
      const artifactPath = join(root, "archive");
      for (let attempt = 0; ; attempt++) {
        let newest: { backend: StorageBackend; object: StoredObject; at: Date } | undefined;
        for (const backend of backends) {
          const objects = await call((request) => backend.list(BACKUP_KEY_PREFIX, request));
          for (const object of objects) {
            const at = ownArchiveStamp(object.key, nodeId);
            if (at && (!newest || at > newest.at)) newest = { backend, object, at };
          }
        }
        if (!newest) throw new AppError("backup.check_no_archive", {});
        // The encrypted file, plaintext and extracted dump can overlap.
        await requireBackupReadSpace(root, START_FREE_SPACE_FLOOR + 3 * newest.object.size);
        const { backend, object } = newest;
        try {
          await call((request) => backend.getFile(object.key, artifactPath, request));
          break;
        } catch (error) {
          if (attempt !== 0 || !vanished(error)) throw error;
        }
      }
      signal.throwIfAborted();
      const { keyName, recoveryKey } = await openArchiveKey(artifactPath, input);
      const copy = await validateArtifactFile({
        ...input,
        recoveryKey,
        artifactPath,
        stagingDir: root,
        stateDir: join(root, "state"),
      });
      signal.throwIfAborted();
      await openCredential(copy, nodeId);
      return { keyName, archiveAt: copy.manifest.createdAt };
    } finally {
      try {
        for (const backend of backends) backend.close();
      } finally {
        if (root !== undefined) await rm(root, { force: true, recursive: true });
      }
    }
  } catch (error) {
    const errno = errnoOf(error);
    if (errno === "ENOSPC" || diskFullIn(error))
      throw new AppError("restore.archive_resource_limit", {});
    if (isAppError(error)) {
      if (
        error.code.startsWith("backup.check_") ||
        hasCode(error, "promotion.break_glass_invalid") ||
        hasCode(error, "backup.staging_space_low") ||
        hasCode(error, "restore.archive_resource_limit") ||
        hasCode(error, "backup.destination_cancelled")
      )
        throw error;
      if (
        error.code.startsWith("credentials.") ||
        (hasCode(error, "backup.artifact_invalid") &&
          (error.params.reason === "sealed_key_mismatch" ||
            error.params.reason.startsWith("sealed_packet."))) ||
        (hasCode(error, "restore.archive_incomplete") &&
          (error.params.missing === SEALED_RECOVERY_ENTRY ||
            SEALED_NAMES.has(error.params.missing)))
      )
        throw unreadableSecrets();
    }
    throw new AppError(
      "backup.archive_invalid",
      { reason: "check_failed" },
      {
        reason: isAppError(error) ? error.code : (errno ?? "unknown"),
      },
    );
  }
}
