import { AppError, isAppError } from "@waitron/shared";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { errnoOf } from "./errno.js";
import { freeBytes } from "./free-bytes.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";
import "./errors.js";
/** The most a backup file downloaded or uploaded through a browser may hold: 4 GB as the screens show it. */
export const MAX_ARCHIVE_UPLOAD_BYTES = 4_000_000_000;
export const MAX_CONFIGURATION_UPLOAD_BYTES = 64 * 1024 * 1024;
export interface ArchiveUpload {
  artifactPath: string;
  byteLength: number;
  /** The file is read where it lies on a USB drive, which can be pulled meanwhile. */
  onDrive?: true;
  fields: Map<string, string>;
  dispose(): Promise<void>;
}
export interface ArchiveUploadOptions {
  fields?: readonly string[];
  exactFields?: boolean;
  maxBytes?: number;
  oversizeIsInvalid?: boolean;
  reserveBytes?: number;
  /** The route takes a JSON body naming a file on a USB drive or the uploaded one; without it the
   * body is the file. */
  drive?: boolean;
  /** The route moves its file away, so a file on a drive is copied onto the box's own disk. */
  moves?: boolean;
  /** Called with a drive request's fields before its file is checked or copied, so a refusal of
   * a small field costs no copy. */
  check?(fields: ReadonlyMap<string, string>): void;
}
function invalid(field = "artifact"): AppError {
  return new AppError("setup.request_invalid", { field });
}
export function capacity(): AppError {
  return new AppError("restore.archive_resource_limit", {});
}
export type ReceiveArchive = (
  request: Request,
  options?: ArchiveUploadOptions,
) => Promise<ArchiveUpload>;
export async function receiveSetupArchive(
  request: Pick<Request, "headers" | "body" | "signal">,
  stagingDir: string,
  options: ArchiveUploadOptions & {
    storage?: { size: number; progress(bytes: number, total: number): void };
  } = {},
): Promise<ArchiveUpload> {
  const { storage } = options;
  const max = storage?.size ?? options.maxBytes ?? MAX_ARCHIVE_UPLOAD_BYTES;
  const declared = Number(request.headers.get("content-length"));
  const oversize = () =>
    storage
      ? new AppError("restore.copy_changed", {})
      : options.oversizeIsInvalid
        ? invalid()
        : capacity();
  if (declared > max) {
    await request.body?.cancel();
    throw oversize();
  }
  if (!request.body) throw invalid();
  let dir: string | undefined;
  let byteLength = 0;
  try {
    await mkdir(stagingDir, { recursive: true, mode: 0o700 });
    dir = await mkdtemp(join(stagingDir, "upload-"));
    const artifactPath = join(dir, "artifact");
    const dispose = () => rm(dir!, { recursive: true, force: true });
    const input = Readable.fromWeb(
      request.body as import("node:stream/web").ReadableStream<Uint8Array>,
    );
    const bound = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        byteLength += chunk.length;
        if (byteLength > max) return done(oversize());
        freeBytes(dir!)
          .then((free) => {
            if (
              free === null ||
              free - chunk.length < (options.reserveBytes ?? START_FREE_SPACE_FLOOR)
            )
              done(capacity());
            else {
              storage?.progress(byteLength, storage.size);
              done(null, chunk);
            }
          })
          .catch(done);
      },
    });
    await pipeline(input, bound, createWriteStream(artifactPath, { flags: "wx", mode: 0o600 }), {
      signal: request.signal,
    });
    if (storage && byteLength !== storage.size) throw new AppError("restore.copy_changed", {});
    if (byteLength === 0) throw invalid();
    request.signal.throwIfAborted();
    return { artifactPath, byteLength, fields: new Map(), dispose };
  } catch (error) {
    await request.body?.cancel().catch(() => {});
    if (dir) await rm(dir, { recursive: true, force: true });
    if (["ENOSPC", "EDQUOT"].includes(errnoOf(error) ?? "")) throw capacity();
    if (isAppError(error) || request.signal.aborted) throw error;
    throw invalid();
  }
}
