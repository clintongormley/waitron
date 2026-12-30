import { credentialRevision, putCredential, type KeyRing } from "@waitron/credentials";
import {
  readVenue,
  readTaxpayer,
  withTransaction,
  type Database,
  type DeploymentEnvironment,
  type Transaction,
} from "@waitron/db";
import type { CertificateAccepted, FiscalDutyLog } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import {
  aeatEndpointFor,
  mtlsFetch,
  prepareCandidate,
  rememberInstalled,
  type CertMaterial,
} from "./aeat-transport.js";
import { checkWithAuthority, type CheckTransport } from "./certificate-check.js";
import {
  checkCandidate,
  expiredBy,
  invalid,
  parseCandidate,
  refused,
} from "./certificate-candidate.js";
import { normaliseTaxId, type CertificateDetails } from "./certificate-file.js";
import { latestInstall, recordInstall } from "./certificate-record.js";
import "./errors.js";

export const CERTIFICATE_REFUSAL_REASONS = [
  "too_large",
  "unavailable",
  "unreadable",
  "old_encryption",
  "no_private_key",
  "passphrase_wrong",
  "expired",
  "not_yet_valid",
  "same",
  "other_taxpayer",
  "unreachable",
  "closed",
  "not_accepted",
  "aeat_refused",
  "aeat_fault",
  "aeat_http",
  "check_failed",
] as const;

type RefusalReason = (typeof CERTIFICATE_REFUSAL_REASONS)[number];

export interface InstallAnswer {
  outcome: "installed" | "refused";
  reason: "installed" | RefusalReason;
  field?: "file" | "passphrase";
  details?: Record<string, string | number>;
}

export interface InstallDeps {
  db: Database;
  ring: KeyRing;
  nodeId: string;
  environment: DeploymentEnvironment;
  authorize(tx: Transaction): Promise<{ personId: string }>;
  log?: FiscalDutyLog;
  transport?: CheckTransport;
  checkTimeoutMs?: number;
  /** Read after AEAT answers and again in the final write; `now` is only when the request began. */
  clock?: () => Date;
  accepted?: CertificateAccepted;
}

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
  | { ok: false; answer: InstallAnswer };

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

/**
 * Installs a replacement AEAT certificate once every local check and AEAT's own answer pass. The
 * answer is the request's normal result; only a malformed body, a refused authorisation or a vault
 * changed since the card was read throw.
 */
export async function installCertificate(
  deps: InstallDeps,
  rawBody: unknown,
  now: Date,
): Promise<InstallAnswer> {
  const body = parseInstallBody(rawBody);
  const clock = deps.clock ?? (() => new Date());
  const refuse = (answer: InstallAnswer): InstallAnswer => {
    deps.log?.("info", "fiscal.certificate_refused", {
      reason: answer.reason,
      ...(answer.field === undefined ? {} : { field: answer.field }),
    });
    return answer;
  };

  // Decision 18 (A795 plan): one logical change split across two transactions on purpose, so no
  // transaction is open while AEAT answers (up to 30 seconds) and sales go on meanwhile
  // (./certificate-install.concurrency.test.ts records one). One read transaction authorises and
  // reads what the checks need; the checks and the live check run with none; one short write
  // transaction authorises again, since a session may have ended meanwhile, and refuses if the
  // vault changed after the card was read, if the certificate has expired since the local check, or if
  // the tax ID is no longer the one that was checked.
  const read = await withTransaction(deps.db, async (tx) => {
    await deps.authorize(tx);
    const taxpayer = await readTaxpayer(tx);
    if (taxpayer === null) {
      throw new Error("taxpayer is empty: there is no taxpayer to check a certificate against");
    }
    const timeZone = await venueTimeZone(tx);
    const latest = await latestInstall(tx, deps.nodeId);
    return { taxpayer, timeZone, installedFingerprint: latest?.fingerprint ?? null };
  });

  const local = await checkLocally(
    body,
    {
      taxId: read.taxpayer.taxId,
      timeZone: read.timeZone,
      installedFingerprint: read.installedFingerprint,
    },
    now,
  );
  if (!local.ok) return refuse(local.answer);

  const checked = await checkWithAuthority({
    material: local.material,
    taxpayer: { legalName: read.taxpayer.legalName, taxId: read.taxpayer.taxId },
    timeZone: read.timeZone,
    now,
    transport: deps.transport ?? {
      endpointFor: aeatEndpointFor(deps.environment),
      fetchFor: mtlsFetch,
    },
    ...(deps.checkTimeoutMs === undefined ? {} : { timeoutMs: deps.checkTimeoutMs }),
  });
  if (!checked.ok) return refuse({ outcome: "refused", reason: checked.reason });

  const checkedAt = clock();

  const install = {
    local,
    timeZone: read.timeZone,
    expectedRevision: body.expectedRevision,
    checkedEndpoint: checked.endpoint,
    checkedAt,
  };
  const result = await withTransaction(deps.db, async (tx) => {
    const { personId } = await deps.authorize(tx);
    const checkedFor = normaliseTaxId(read.taxpayer.taxId);
    const taxpayerNif = normaliseTaxId((await readTaxpayer(tx))?.taxId ?? "");
    if (taxpayerNif !== checkedFor)
      return refused("other_taxpayer", "file", {
        nif: local.details.taxId ?? checkedFor,
        taxpayerNif,
      });
    const written = await writeInstall(tx, { ...deps, clock }, install, personId);
    if ("revision" in written)
      await deps.accepted?.(tx, { revision: written.revision, taxId: read.taxpayer.taxId });
    return written;
  });
  if ("answer" in result) return refuse(result.answer);
  if (!("revision" in result))
    return refuse(refused(result.reason, "file", { date: result.date }).answer);
  finishInstall(deps, install, result.revision);

  return {
    outcome: "installed",
    reason: "installed",
    details: { checkedAt: checkedAt.toISOString() },
  };
}
