import type { ApiError } from "./client.js";

/** The backup file the box holds from an upload. */
export interface UploadedBackup {
  id: string;
  /** The name it had on the device it came from. */
  name: string;
  size: number;
  /** Absent when its name is not a backup's own. */
  takenAt?: string;
}

const MAX_UPLOAD_BYTES = 4_000_000_000;
/** `WBK1` and version 2. A configuration export starts with the same letters and a 1. */
const BACKUP_START = [0x57, 0x42, 0x4b, 0x31, 2];

/** Refuses, as the box would, a file that is too big or not a backup. */
export async function assertBackupFile(file: File): Promise<void> {
  if (file.size > MAX_UPLOAD_BYTES) throw { code: "restore.upload_too_large" } satisfies ApiError;
  const start = new Uint8Array(await file.slice(0, BACKUP_START.length).arrayBuffer());
  if (!BACKUP_START.every((byte, at) => start[at] === byte))
    throw { code: "restore.upload_not_backup" } satisfies ApiError;
}

/** `fetch` cannot say how much of a body has gone, so this is an `XMLHttpRequest`. An aborted send
 * never settles. */
export function sendBackupFile(
  url: string,
  file: File,
  onSent: (bytes: number) => void,
  signal: AbortSignal,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return;
    const xhr = new XMLHttpRequest();
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.upload.addEventListener("progress", (event) => onSent(event.loaded));
    xhr.addEventListener("error", () =>
      reject({ code: "restore.connection_interrupted" } satisfies ApiError),
    );
    xhr.addEventListener("load", () =>
      resolve(new Response(xhr.responseText, { status: xhr.status })),
    );
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.send(file);
  });
}
