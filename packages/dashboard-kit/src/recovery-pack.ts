import type { DashboardRequest, DownloadedFile } from "./request.js";
export interface MadeRecoveryPack {
  pdf: Blob;
  fileName?: string;
  number: number;
  /** The box's own time for the pack, the same instant its status read reports. */
  madeAt: string;
  /** The new master key as printed, and its name; only when the box made one. */
  masterKey?: { key: string; name: string };
}
function decodedName(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
/** True for a string spelled exactly as `Date#toISOString` spells a real instant. */
export function isInstant(value: string): boolean {
  const at = new Date(value);
  return !Number.isNaN(at.getTime()) && at.toISOString() === value;
}
/** `GET /api/backup/recovery-pack` — LOCAL copy of `apps/server/src/backup-recovery-pack-status.ts`'s
 * `PackStatus`, with what the route adds. */
export interface RecoveryPackStatus {
  latest: null | { number: number; madeAt: string; madeByName: string | null };
  /** Cloud's emergency start is open and the last pack has no Waitron Cloud QR code. */
  cloudMissing: boolean;
  /** The last pack does not say where the copies are now, or names a place no longer used; null when
   * the box cannot read where they are. False with no pack, and when no copies are set up now. */
  copiesChanged: boolean | null;
  /** The pack with the master key before the current one, and when the current one was made. */
  keep: null | { keyName: string; replacedAt: string };
  backupsUseOlderKey: boolean;
  /** The venue's current master key, and the pack that showed it, if one did. */
  masterKey: { name: string; pack: number | null } | null;
  /** The venue's time zone, which the pack's pages are dated in. */
  timeZone: string;
  /** A new master key was made and the box has not yet taken it. */
  newKeyWaiting?: boolean;
  canCheckBackup?: boolean;
  lastBackupCheck?: { at: string; keyName: string } | null;
  /** The box's backup key; null while it holds none it can use. */
  backupKey: {
    number: number;
    fingerprint: string;
    /** Null when the key was never changed. */
    changedAt: string | null;
    /** False with no master key too. */
    fromCurrentMasterKey: boolean;
  } | null;
}
/**
 * Refuses, as `recovery.pack_invalid`, an answer without its pack headers (the made-at one an exact
 * ISO instant) or whose body does not start `%PDF-` and end `%%EOF` (whitespace after it allowed);
 * nothing between is read. A non-2xx that is not the box's refusal rejects as `connection.failed`.
 */
export async function makeRecoveryPack(
  request: DashboardRequest,
  body: { locale: string } & ({ masterKey: string } | { newMasterKey: true }),
): Promise<MadeRecoveryPack> {
  const file = await request<DownloadedFile>("/api/backup/recovery-pack", "POST", body, {
    as: "file",
    headers: [
      "X-Waitron-Recovery-Pack",
      "X-Waitron-Recovery-Pack-Made-At",
      "X-Waitron-Master-Key",
      "X-Waitron-Master-Key-Name",
    ],
    refusals: "envelope",
  });
  const pdf = file.blob;
  const number = file.headers?.["X-Waitron-Recovery-Pack"] ?? "";
  const madeAt = file.headers?.["X-Waitron-Recovery-Pack-Made-At"] ?? "";
  const masterKey = file.headers?.["X-Waitron-Master-Key"] ?? undefined;
  const encodedName = file.headers?.["X-Waitron-Master-Key-Name"] ?? undefined;
  const masterKeyName = encodedName === undefined ? undefined : decodedName(encodedName);
  if (
    (masterKey === undefined) !== (encodedName === undefined) ||
    masterKey === "" ||
    masterKeyName === null ||
    masterKeyName === ""
  )
    throw { code: "recovery.pack_invalid" };
  if (
    pdf.type !== "application/pdf" ||
    pdf.size === 0 ||
    pdf.size > 8 * 1024 * 1024 ||
    !/^[1-9][0-9]*$/.test(number) ||
    !isInstant(madeAt) ||
    (await pdf.slice(0, 5).text()) !== "%PDF-" ||
    !/%%EOF\s*$/.test(await pdf.slice(-16).text())
  )
    throw { code: "recovery.pack_invalid" };
  return {
    pdf,
    ...(file.fileName && { fileName: decodedName(file.fileName) ?? file.fileName }),
    number: Number(number),
    madeAt,
    ...(masterKey === undefined || masterKeyName === undefined
      ? {}
      : { masterKey: { key: masterKey, name: masterKeyName } }),
  };
}
export function getRecoveryPackStatus(request: DashboardRequest): Promise<RecoveryPackStatus> {
  return request<RecoveryPackStatus>("/api/backup/recovery-pack", "GET", undefined, {
    passive: true,
  });
}
/** A new master key's pack sends back the key it showed: the box takes the key only then. */
export function markRecoveryPackReceived(
  request: DashboardRequest,
  packNumber: number,
  masterKey: string,
  signal?: AbortSignal,
): Promise<{ backupKeyChanged: false } | undefined> {
  return request<{ backupKeyChanged: false } | undefined>(
    `/api/backup/recovery-pack/${packNumber}/received`,
    "POST",
    { masterKey },
    signal === undefined ? undefined : { signal },
  );
}

export type PasswordSignInResult =
  { personId: string; offerPasskey: boolean } | { changeRequired: "invitation" | "password_reset" };

export function passwordLogin(
  request: DashboardRequest,
  input: { email: string; password: string; totp?: string; recoveryCode?: string },
) {
  return request<PasswordSignInResult>("/management-api/session", "POST", input);
}
export type FreshSignInBody = (
  | { method: "password"; password: string }
  | { method: "passkey"; challengeHandle: string; response: unknown }
) & { totp?: string; recoveryCode?: string };

export function confirmFreshSignIn(request: DashboardRequest, body: FreshSignInBody) {
  return request<void>("/management-api/session/me/fresh-sign-in", "POST", body);
}

export function logout(request: DashboardRequest) {
  return request<void>("/management-api/session", "DELETE");
}

export function confirmedPack(
  status: RecoveryPackStatus | null,
  name: string,
  number: number,
): boolean {
  return status?.masterKey?.name === name && status.masterKey.pack === number;
}
