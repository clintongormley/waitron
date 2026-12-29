import { openCertificate } from "./certificate-open.js";
import { credentialRevision, putCredential, type KeyRing } from "@waitron/credentials";
import {
  readVenue,
  readTaxpayer,
  withTransaction,
  type Database,
  type DeploymentEnvironment,
  type Transaction,
} from "@waitron/db";
import type { FiscalDutyLog } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import {
  aeatEndpointFor,
  mtlsFetch,
  prepareCandidate,
  rememberInstalled,
  type CertMaterial,
} from "./aeat-transport.js";
import { checkWithAuthority, type CheckTransport } from "./certificate-check.js";
import { localDate } from "./certificate-dates.js";
import { CERTIFICATE_MAX_BYTES } from "./certificate-limits.js";
import { normaliseTaxId, type CertificateDetails } from "./certificate-file.js";
import { latestInstall, recordInstall } from "./certificate-record.js";
import { isBase64 } from "./provisioning-secret.js";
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
}

interface InstallBody {
  pfxBase64: string;
  passphrase: string;
  expectedRevision: string | null;
}

function invalid(field: string): AppError {
  return new AppError("fiscal.certificate_request_invalid", { field });
}

function parseBody(raw: unknown): InstallBody {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw invalid("body");
  const body = raw as Record<string, unknown>;
  const { pfxBase64, passphrase, expectedRevision } = body;
  if (typeof pfxBase64 !== "string" || !isBase64(pfxBase64)) throw invalid("pfxBase64");
  if (typeof passphrase !== "string" || passphrase.length === 0) throw invalid("passphrase");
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

function refused(
  reason: RefusalReason,
  field: "file" | "passphrase",
  details?: Record<string, string | number>,
): { ok: false; answer: InstallAnswer } {
  return {
    ok: false,
    answer: {
      outcome: "refused",
      reason,
      field,
      ...(details === undefined ? {} : { details }),
    },
  };
}

function expiredBy(details: CertificateDetails, timeZone: string, at: Date) {
  // The same boundary as `certificateStage`: expired at the exact end instant.
  if (at.getTime() < details.validUntil.getTime()) return null;
  return { reason: "expired", details: { date: localDate(details.validUntil, timeZone) } } as const;
}

export function dateFault(details: CertificateDetails, timeZone: string, at: Date) {
  const expired = expiredBy(details, timeZone, at);
  if (expired !== null) return expired;
  if (at.getTime() >= details.validFrom.getTime()) return null;
  const date = localDate(details.validFrom, timeZone);
  return { reason: "not_yet_valid", details: { date } } as const;
}

export function taxpayerFault(details: CertificateDetails, taxId: string) {
  const taxpayerNif = normaliseTaxId(taxId);
  if (details.taxId === null || details.taxId === taxpayerNif) return null;
  return { reason: "other_taxpayer", details: { nif: details.taxId, taxpayerNif } } as const;
}

async function checkLocally(
  body: InstallBody,
  read: { taxId: string; timeZone: string; installedFingerprint: string | null },
  now: Date,
): Promise<Local> {
  const pfx = Buffer.from(body.pfxBase64, "base64");
  if (pfx.length > CERTIFICATE_MAX_BYTES) return refused("too_large", "file");
  const opened = await openCertificate(pfx, body.passphrase, { rewriteOld: true, prepare: true });
  if (!opened.ok) {
    if (opened.reason === "unavailable")
      return { ok: false, answer: { outcome: "refused", reason: "unavailable" } };
    return refused(opened.reason, opened.reason === "passphrase_wrong" ? "passphrase" : "file");
  }
  const { details } = opened;
  const badDate = dateFault(details, read.timeZone, now);
  if (badDate !== null) return refused(badDate.reason, "file", badDate.details);
  if (details.fingerprint === read.installedFingerprint) return refused("same", "file");
  const badTaxId = taxpayerFault(details, read.taxId);
  if (badTaxId !== null) return refused(badTaxId.reason, "file", badTaxId.details);
  const pfxBase64 = opened.rewritten?.toString("base64") ?? body.pfxBase64;
  if (!opened.identity) return { ok: false, answer: { outcome: "refused", reason: "unavailable" } };
  const material = {
    pfx: opened.rewritten ?? pfx,
    passphrase: body.passphrase,
    certKind: details.kind,
  };
  prepareCandidate(material, opened.identity, details.fingerprint);
  return { ok: true, details, pfxBase64, material };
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
  const body = parseBody(rawBody);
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
  // vault changed after the card was read, or if the certificate has expired since the local check.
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
  const { details, pfxBase64 } = local;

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
  if (!checked.ok) {
    return refuse({
      outcome: "refused",
      reason: checked.reason,
      ...("details" in checked ? { details: checked.details } : {}),
    });
  }

  const checkedAt = clock();

  const result = await withTransaction(deps.db, async (tx) => {
    const { personId } = await deps.authorize(tx);
    const writtenAt = clock();
    const tooLate = expiredBy(details, read.timeZone, writtenAt);
    if (tooLate !== null) return refused(tooLate.reason, "file", tooLate.details).answer;
    const current = await credentialRevision(tx, { purpose: "fiscal.aeat" });
    if (current !== body.expectedRevision) throw new AppError("fiscal.certificate_changed", {});
    await putCredential(tx, deps.ring, {
      personId,
      purpose: "fiscal.aeat",
      value: { pfxBase64, passphrase: body.passphrase, certKind: details.kind },
    });
    await recordInstall(tx, {
      nodeId: deps.nodeId,
      installedAt: writtenAt,
      source: "dashboard",
      personId,
      kind: details.kind,
      fingerprint: details.fingerprint,
      organisation: details.organisation,
      taxId: details.taxId,
      issuer: details.issuer,
      validFrom: details.validFrom,
      validUntil: details.validUntil,
      checkedEndpoint: checked.endpoint,
      checkedAt,
    });
    return { revision: await credentialRevision(tx, { purpose: "fiscal.aeat" }) };
  });
  if (!("revision" in result)) return refuse(result);
  if (result.revision !== null) rememberInstalled(deps.db, result.revision, local.material);

  deps.log?.("info", "fiscal.certificate_installed", {
    fingerprint: details.fingerprint,
    validFrom: details.validFrom.toISOString(),
    validUntil: details.validUntil.toISOString(),
    endpoint: checked.endpoint,
  });
  return {
    outcome: "installed",
    reason: "installed",
    details: { checkedAt: checkedAt.toISOString() },
  };
}
