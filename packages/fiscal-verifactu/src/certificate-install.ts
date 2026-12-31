import { credentialRevision, putCredential, type KeyRing } from "@waitron/credentials";
import { readVenue, type Database, type Transaction } from "@waitron/db";
import type { FiscalDutyLog } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import { prepareCandidate, rememberInstalled, type CertMaterial } from "./aeat-transport.js";
import {
  checkCandidate,
  expiredBy,
  invalid,
  parseCandidate,
  refused,
  type FileRefusal,
} from "./certificate-candidate.js";
import type { CertificateDetails } from "./certificate-file.js";
import { recordInstall } from "./certificate-record.js";
import "./errors.js";

interface InstallBody {
  pfxBase64: string;
  passphrase: string;
  expectedRevision: string | null;
}

export function parseInstallBody(raw: unknown): InstallBody {
  const { body, pfxBase64, passphrase } = parseCandidate(raw);
  const { expectedRevision } = body;
  if (expectedRevision !== null && typeof expectedRevision !== "string") {
    throw invalid("expectedRevision");
  }
  return { pfxBase64, passphrase, expectedRevision };
}

export async function venueTimeZone(tx: Transaction): Promise<string> {
  let timeZone: string;
  try {
    timeZone = (await readVenue(tx)).timeZone;
  } catch (error) {
    if (error instanceof AppError && error.code === "venue.not_found") return "UTC";
    throw error;
  }
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

type Local =
  | { ok: true; details: CertificateDetails; pfxBase64: string; material: CertMaterial }
  | { ok: false; answer: FileRefusal };

export async function checkLocally(
  body: Pick<InstallBody, "pfxBase64" | "passphrase">,
  read: { taxId: string; timeZone: string; installedFingerprint: string | null },
  now: Date,
  signal?: AbortSignal,
): Promise<Local> {
  const checked = await checkCandidate(
    body,
    { taxId: read.taxId, timeZone: read.timeZone, notFingerprint: read.installedFingerprint },
    now,
    { prepare: true, ...(signal === undefined ? {} : { signal }) },
  );
  if (!checked.ok) return checked;
  const { details, pfx } = checked;
  if (!checked.identity) return refused("unavailable");
  const pfxBase64 = checked.rewritten?.toString("base64") ?? body.pfxBase64;
  const material = { pfx, passphrase: body.passphrase, certKind: details.kind };
  prepareCandidate(material, checked.identity, details);
  return { ok: true, details, pfxBase64, material };
}

interface CheckedInstall {
  local: Extract<Local, { ok: true }>;
  timeZone: string;
  expectedRevision: string | null;
  /** The AEAT address that accepted the file, and when. */
  checkedEndpoint: string;
  checkedAt: Date;
}

/** Stores a checked file and its install record. A file that has expired meanwhile is answered,
 * with nothing written: a caller that wrote something before must throw then. */
export async function writeInstall(
  tx: Transaction,
  deps: { ring: KeyRing; nodeId: string; clock: () => Date },
  { local, timeZone, expectedRevision, checkedEndpoint, checkedAt }: CheckedInstall,
  personId: string,
) {
  const { details, pfxBase64, material } = local;
  const writtenAt = deps.clock();
  const tooLate = expiredBy(details, timeZone, writtenAt);
  if (tooLate !== null) return tooLate;
  const current = await credentialRevision(tx, { purpose: "fiscal.aeat" });
  if (current !== expectedRevision) throw new AppError("fiscal.certificate_changed", {});
  await putCredential(tx, deps.ring, {
    personId,
    purpose: "fiscal.aeat",
    value: { pfxBase64, passphrase: material.passphrase, certKind: details.kind },
  });
  await recordInstall(tx, {
    nodeId: deps.nodeId,
    installedAt: writtenAt,
    source: "dashboard",
    personId,
    ...details,
    checkedEndpoint,
    checkedAt,
  });
  return { revision: await credentialRevision(tx, { purpose: "fiscal.aeat" }) };
}

/** Only once `writeInstall`'s transaction has committed. */
export function finishInstall(
  deps: { db: Database; log?: FiscalDutyLog },
  { local: { details, material }, checkedEndpoint }: CheckedInstall,
  revision: string | null,
): void {
  if (revision !== null) rememberInstalled(deps.db, revision, material);
  deps.log?.("info", "fiscal.certificate_installed", {
    fingerprint: details.fingerprint,
    validFrom: details.validFrom.toISOString(),
    validUntil: details.validUntil.toISOString(),
    endpoint: checkedEndpoint,
  });
}
