import { mkdir } from "node:fs/promises";
import { Readable } from "node:stream";
import { freeBytes } from "./free-bytes.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import { capacity, receiveSetupArchive } from "./setup-archive-upload.js";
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

async function children(root: S3ObjectStore, signal: AbortSignal) {
  const listed = await root.listFolders("", { signal, limit: LIST_LIMIT });
  const folders = restoreFolders(listed);
  const incomplete = listed.length >= LIST_LIMIT || folders.length > DISCOVERY_LIMIT;
  return { folders, incomplete };
}

function scheduledFiles(prefix: string, files: Awaited<ReturnType<typeof listFiles>>) {
  const scheduled: Extract<Backup, { kind: "file" }>[] = [];
  for (const { key, size } of files) {
    const parsed = parseBackupArchiveKey(key);
    if (parsed)
      scheduled.push({
        kind: "file",
        prefix,
        key,
        size,
        nodeId: parsed.nodeId,
        takenAt: parsed.timestamp.toISOString(),
      });
  }
  return scheduled;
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
  let failure: unknown;
  async function collect(folder: BucketConfig, store: S3ObjectStore) {
    const { prefix } = folder;
    const files = await (deps.listFiles ?? listFiles)(folder, signal).catch((error: unknown) => {
      if (folder === bucket || signal.aborted) throw error;
      failure ??= error;
      return [];
    });
    for (const file of scheduledFiles(prefix, files)) backups.push(file);
    try {
      const read = await readPointer(store, undefined, { signal, requireRecovery: true });
      if (read) {
        const { nodeId, generation } = read.pointer.body;
        const date = await newestUpload(store, generation, {}, { signal });
        backups.push({ kind: "live", prefix, nodeId, takenAt: date?.toISOString() ?? null });
      }
    } catch (error) {
      if (signal.aborted) throw error;
      failure ??= error;
    }
  }
  const root = open(bucket);
  await collect(bucket, root);
  const { folders, incomplete } = await children(root, signal);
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
  if (!backups.length && failure) throw failure;
  backups.sort((a, b) =>
    a.takenAt === b.takenAt
      ? 0
      : a.takenAt === null || (b.takenAt !== null && a.takenAt > b.takenAt)
        ? -1
        : 1,
  );
  return { backups, incomplete: incomplete || failure !== undefined };
}

export async function downloadStorageBackup(
  bucket: BucketConfig,
  choice: { prefix: string; key: string },
  stagingDir: string,
  signal: AbortSignal,
  progress: (bytes: number, total: number) => void,
) {
  const root = checkedRestoreBucket(bucket);
  const { prefix, key } = choice;
  if (prefix !== root.prefix) {
    const { folders, incomplete } = await children(createS3FolderStore(root), signal);
    if (incomplete || !folders.some((name) => normalisePrefix(root.prefix) + name === prefix))
      throw new AppError("restore.copy_changed", {});
  }
  const folder = checkedRestoreBucket({ ...root, prefix });
  const selected = scheduledFiles(prefix, await listFiles(folder, signal)).find(
    (item) => item.key === key,
  );
  if (!selected || !(selected.size > 0)) throw new AppError("restore.copy_changed", {});
  const { size } = selected;
  await mkdir(stagingDir, { recursive: true, mode: 0o700 });
  const free = await freeBytes(stagingDir);
  if (free === null || free - size < START_FREE_SPACE_FLOOR) throw capacity();
  signal.throwIfAborted();
  const files = createS3FileStore(folder);
  try {
    const source = await files.readStream(key, { signal });
    try {
      return await receiveSetupArchive(
        {
          headers: new Headers(),
          signal,
          body: Readable.toWeb(source) as Request["body"],
        },
        stagingDir,
        { storage: { size, progress } },
      );
    } finally {
      source.destroy();
    }
  } catch (error) {
    if (isAppError(error) && hasCode(error, "backup.destination_request_failed"))
      throw new AppError("backup.stream_request_failed", { ...error.params, operation: "get" });
    throw error;
  } finally {
    files.close();
  }
}
