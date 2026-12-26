import { AppError, isAppError, hasCode } from "@waitron/shared";
import {
  createS3FileStore,
  createS3FolderStore,
  newestUpload,
  normalisePrefix,
  readPointer,
  type BucketConfig,
  type S3ObjectStore,
} from "@waitron/stream";
import { BACKUP_KEY_PREFIX, parseBackupArchiveKey } from "./backup-keys.js";
import {
  checkedRestoreBucket,
  restoreFolders,
  DISCOVERY_LIMIT,
  LIST_LIMIT,
} from "./restore-stream.js";
import { S3Backend } from "./s3-backend.js";

type Backup = { prefix: string; nodeId: string } & (
  | { kind: "live"; takenAt: string | null }
  | { kind: "file"; takenAt: string; key: string; size: number }
);

async function listFiles(bucket: BucketConfig, signal: AbortSignal) {
  const backend = new S3Backend("restore", createS3FileStore(bucket));
  try {
    return await backend.list(BACKUP_KEY_PREFIX, { signal });
  } catch (error) {
    if (isAppError(error) && hasCode(error, "backup.destination_request_failed"))
      throw new AppError("backup.stream_request_failed", { ...error.params, operation: "list" });
    throw error;
  } finally {
    backend.close();
  }
}

export async function findStorageBackups(
  input: BucketConfig,
  signal: AbortSignal,
  deps: {
    openStore?: (bucket: BucketConfig) => S3ObjectStore;
    listFiles?: typeof listFiles;
  } = {},
) {
  const backups: Backup[] = [];
  const bucket = checkedRestoreBucket(input);
  const open = deps.openStore ?? createS3FolderStore;
  async function collect(folder: BucketConfig, store: S3ObjectStore) {
    const { prefix } = folder;
    const files = await (deps.listFiles ?? listFiles)(folder, signal);
    for (const { key, size } of files) {
      const parsed = parseBackupArchiveKey(key);
      if (parsed)
        backups.push({
          kind: "file",
          prefix,
          key,
          size,
          nodeId: parsed.nodeId,
          takenAt: parsed.timestamp.toISOString(),
        });
    }
    const read = await readPointer(store, undefined, { signal, requireRecovery: true });
    if (read) {
      const { nodeId, generation } = read.pointer.body;
      const date = await newestUpload(store, generation, {}, { signal });
      backups.push({ kind: "live", prefix, nodeId, takenAt: date?.toISOString() ?? null });
    }
  }
  const root = open(bucket);
  await collect(bucket, root);
  const listed = await root.listFolders("", { signal, limit: LIST_LIMIT });
  const folders = restoreFolders(listed);
  const incomplete = listed.length >= LIST_LIMIT || folders.length > DISCOVERY_LIMIT;
  if (incomplete && !backups.length)
    throw new AppError("restore.stream_folder_required", { folders: [] });
  if (!incomplete) {
    for (const folder of folders) {
      let child: BucketConfig;
      try {
        child = checkedRestoreBucket({
          ...bucket,
          prefix: normalisePrefix(bucket.prefix) + folder,
        });
      } catch (error) {
        if (
          isAppError(error) &&
          (hasCode(error, "setup.request_invalid") ||
            hasCode(error, "backup.stream_config_unsafe")) &&
          error.params.field === "prefix"
        )
          continue;
        throw error;
      }
      await collect(child, open(child));
    }
  }
  backups.sort((a, b) =>
    a.takenAt === b.takenAt
      ? 0
      : a.takenAt === null || (b.takenAt !== null && a.takenAt > b.takenAt)
        ? -1
        : 1,
  );
  return { backups, incomplete };
}
