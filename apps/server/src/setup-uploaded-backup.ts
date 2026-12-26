import { AppError, isAppError } from "@waitron/shared";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { link, mkdir, mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseBackupArchiveKey } from "./backup-keys.js";
import { errnoOf } from "./errno.js";
import "./errors.js";
import { freeBytes } from "./free-bytes.js";
import {
  MAX_ARCHIVE_UPLOAD_BYTES,
  receiveSetupArchive,
  type ArchiveUpload,
} from "./setup-archive-upload.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";

/** `WBK1` and version 2. A configuration export starts with the same letters and a 1, and no
 * master key opens it. */
const BACKUP_START = Buffer.from("WBK1\x02");

export interface UploadedBackup {
  readonly id: string;
  /** The name the file came with; the box never finds the file by it. */
  readonly name: string;
  readonly size: number;
  /** ISO time read from the name; absent when it is not a backup's own name. */
  readonly takenAt?: string;
}

export interface UploadedBackupLimits {
  maxBytes?: number;
  reserveBytes?: number;
}

export type TakenUploadedBackup = Pick<ArchiveUpload, "artifactPath" | "byteLength" | "dispose">;

export interface UploadedBackupStore {
  /** Refuses a file of `size` bytes that `receive` would refuse now, before its body. Holds and
   * writes nothing. */
  assertTakes(size: number): Promise<void>;
  /** Keeps the request's body as the one uploaded file. `admit` is asked once the whole file is
   * in; when it throws, the file goes and the earlier one stays. */
  receive(request: Request, name: string, admit: () => Promise<void>): Promise<UploadedBackup>;
  current(): UploadedBackup | null;
  /** A second name for the file's bytes, which a later upload cannot change or remove. The caller
   * may move it away. An id that was replaced is refused as `restore.copy_changed`. */
  take(id: string): Promise<TakenUploadedBackup>;
}

/** The body, refused at its first five bytes when it is not a backup and at the byte that passes
 * `maxBytes`. */
function checkedBody(
  body: ReadableStream<Uint8Array<ArrayBuffer>>,
  maxBytes: number,
): ReadableStream<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader();
  let length = 0;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const next = await reader.read();
      if (next.done) {
        if (length < BACKUP_START.length) throw new AppError("restore.upload_not_backup", {});
        return controller.close();
      }
      const expected = BACKUP_START.subarray(length, length + next.value.length);
      if (!expected.equals(next.value.subarray(0, expected.length)))
        throw new AppError("restore.upload_not_backup", {});
      length += next.value.length;
      if (length > maxBytes) throw new AppError("restore.upload_too_large", {});
      controller.enqueue(next.value);
    },
  });
}

export function createUploadedBackupStore(
  stagingDir: string,
  {
    maxBytes = MAX_ARCHIVE_UPLOAD_BYTES,
    reserveBytes = START_FREE_SPACE_FLOOR,
  }: UploadedBackupLimits = {},
): UploadedBackupStore {
  let receiving = false;
  let kept: { about: UploadedBackup; file: ArchiveUpload } | null = null;

  const assertNotReceiving = () => {
    if (receiving) throw new AppError("restore.upload_in_progress", {});
  };
  const assertFits = async (bytes: number, dir: string) => {
    if (bytes > maxBytes) throw new AppError("restore.upload_too_large", {});
    const free = await freeBytes(dir);
    if (free === null || free - bytes < reserveBytes)
      throw new AppError("restore.upload_no_space", {});
  };

  return {
    async assertTakes(size) {
      assertNotReceiving();
      let dir = stagingDir;
      while (!existsSync(dir)) dir = dirname(dir);
      await assertFits(size, dir);
    },

    async receive(request, name, admit) {
      assertNotReceiving();
      receiving = true;
      let file: ArchiveUpload | undefined;
      try {
        await mkdir(stagingDir, { recursive: true, mode: 0o700 });
        await assertFits(Number(request.headers.get("content-length")), stagingDir);
        if (request.body === null) throw new AppError("restore.upload_not_backup", {});
        const { headers, signal } = request;
        const body = checkedBody(request.body, maxBytes);
        file = await receiveSetupArchive({ headers, signal, body }, stagingDir, {
          maxBytes,
          reserveBytes,
        });
        await admit();
        signal.throwIfAborted();
        const takenAt = parseBackupArchiveKey(name)?.timestamp.toISOString();
        const about = {
          id: randomUUID(),
          name,
          size: file.byteLength,
          ...(takenAt === undefined ? {} : { takenAt }),
        };
        const replaced = kept;
        kept = { about, file };
        file = undefined;
        await replaced?.file.dispose();
        return about;
      } catch (error) {
        throw isAppError(error) && error.code === "restore.archive_resource_limit"
          ? new AppError("restore.upload_no_space", {})
          : error;
      } finally {
        try {
          await file?.dispose();
        } finally {
          receiving = false;
        }
      }
    },

    current: () => kept?.about ?? null,

    async take(id) {
      if (kept?.about.id !== id) throw new AppError("restore.copy_changed", {});
      const { file } = kept;
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      const dir = await mkdtemp(join(stagingDir, "uploaded-"));
      const dispose = () => rm(dir, { recursive: true, force: true });
      const artifactPath = join(dir, "archive");
      try {
        await link(file.artifactPath, artifactPath);
      } catch (error) {
        await dispose();
        throw errnoOf(error) === "ENOENT" ? new AppError("restore.copy_changed", {}) : error;
      }
      return { artifactPath, byteLength: file.byteLength, dispose };
    },
  };
}
