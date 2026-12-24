import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { backupKey, LARGEST_BACKUP_KEY_NUMBER } from "@waitron/credentials";
import { AppError, decodeMasterKeyCode } from "@waitron/shared";
import { BACKUP_MARK_ENTRY, COPY_KEY_ENTRY } from "./archive-entries.js";
import { backupKeyBytes } from "./artifact-cipher-file.js";
import type { BackupKeyFrameInput } from "./artifact-cipher.js";
import type { ArchiveInputEntry } from "./backup-archive-file.js";
import type { ArchiveEntry } from "./backup-archive.js";
import { digestFile } from "./handover-capture.js";
import "./errors.js";

const MARK_KEY_INFO = "waitron.backup-mark.v1";

interface BackupMark {
  readonly keyNumber: number;
  readonly mac: Buffer;
}

function refuse(reason: string): never {
  throw new AppError("backup.archive_invalid", { reason });
}

const nameOf = (input: ArchiveInputEntry) =>
  input.kind === "file" ? input.name : input.entry.name;

async function markMac(
  inputs: readonly ArchiveInputEntry[],
  key: Uint8Array,
  signal?: AbortSignal,
): Promise<Buffer> {
  const covered: [name: string, sha256: string, bytes: number][] = [];
  for (const input of inputs) {
    const name = nameOf(input);
    if (name === BACKUP_MARK_ENTRY || name === COPY_KEY_ENTRY) continue;
    if (input.kind === "file") {
      const { sha256, bytes } = await digestFile(input.path, signal);
      covered.push([name, sha256, bytes]);
    } else {
      const { bytes } = input.entry;
      covered.push([name, createHash("sha256").update(bytes).digest("hex"), bytes.length]);
    }
  }
  const secret = Buffer.from(hkdfSync("sha256", key, "", MARK_KEY_INFO, 32));
  return createHmac("sha256", secret).update(JSON.stringify(covered)).digest();
}

export async function backupMarkEntry(
  inputs: readonly ArchiveInputEntry[],
  { backupKey, keyNumber }: Pick<BackupKeyFrameInput, "backupKey" | "keyNumber">,
  signal?: AbortSignal,
): Promise<Extract<ArchiveInputEntry, { kind: "bytes" }>> {
  const mac = (await markMac(inputs, backupKey, signal)).toString("hex");
  const bytes = Buffer.from(JSON.stringify({ version: 1, keyNumber, mac }));
  return { kind: "bytes", entry: { name: BACKUP_MARK_ENTRY, bytes } };
}

/** The archive's entries but its mark, the database as an empty one. They are copies: validation
 * tidies their names, and the mark covers the names as the archive spells them. */
export function unmarkedEntries(inputs: readonly ArchiveInputEntry[]): ArchiveEntry[] {
  return inputs
    .filter((input) => nameOf(input) !== BACKUP_MARK_ENTRY)
    .map((input) =>
      input.kind === "bytes" ? { ...input.entry } : { name: input.name, bytes: new Uint8Array() },
    );
}

/** Refuses an archive without exactly one well-formed mark. Says nothing about whether it matches. */
export function readBackupMark(inputs: readonly ArchiveInputEntry[]): BackupMark {
  const marks = inputs.flatMap((input) =>
    input.kind === "bytes" && input.entry.name === BACKUP_MARK_ENTRY ? [input.entry.bytes] : [],
  );
  if (marks.length === 0) refuse("mark_missing");
  if (marks.length > 1) refuse("mark_invalid");
  let mark: { version?: unknown; keyNumber?: unknown; mac?: unknown } | null;
  try {
    mark = JSON.parse(Buffer.from(marks[0]!).toString("utf8")) as typeof mark;
  } catch {
    return refuse("mark_invalid");
  }
  const { version, keyNumber, mac } = mark ?? {};
  if (
    version !== 1 ||
    typeof keyNumber !== "number" ||
    !Number.isInteger(keyNumber) ||
    keyNumber < 1 ||
    keyNumber > LARGEST_BACKUP_KEY_NUMBER ||
    typeof mac !== "string" ||
    !/^[0-9a-f]{64}$/.test(mac)
  )
    return refuse("mark_invalid");
  return { keyNumber, mac: Buffer.from(mac, "hex") };
}

export interface BackupMarkKeys {
  readonly masterKey?: string;
  /** A backup key the caller holds, for a file opened with another key and no master key. */
  readonly markKey?: Uint8Array;
  readonly recoveryKey: string;
}

/** Refuses an archive whose mark is missing, malformed, or not the one these keys make.
 * `recoveryKey` counts only when it opened the file as a backup key: a Cloud copy's is Cloud's own,
 * so with neither other key such a copy is refused. */
export async function checkBackupMark(
  inputs: readonly ArchiveInputEntry[],
  keys: BackupMarkKeys,
  openedUnderBackupKey: boolean,
): Promise<void> {
  const { keyNumber, mac } = readBackupMark(inputs);
  const key =
    keys.masterKey !== undefined
      ? backupKey(decodeMasterKeyCode(keys.masterKey), keyNumber)
      : (keys.markKey ?? (openedUnderBackupKey ? backupKeyBytes(keys.recoveryKey) : undefined));
  if (key === undefined) return refuse("mark_unchecked");
  if (!timingSafeEqual(await markMac(inputs, key), mac)) refuse("mark_mismatch");
}
