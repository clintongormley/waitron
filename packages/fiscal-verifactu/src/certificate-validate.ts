import { credentialRevision, tryGetCredential } from "@waitron/credentials";
import { readTaxpayer } from "@waitron/db";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { AppError, isAppError } from "@waitron/shared";
import {
  aeatEndpointFor,
  certMaterialFrom,
  mtlsFetch,
  prepareCandidate,
  type CertMaterial,
} from "./aeat-transport.js";
import { checkWithAuthority, type CheckTransport } from "./certificate-check.js";
import { dateFault, taxpayerFault, venueTimeZone } from "./certificate-install.js";
import { openCertificate } from "./certificate-open.js";
import { latestInstall } from "./certificate-record.js";
import "./errors.js";

export interface CertificateValidation {
  reason:
    | "valid"
    | "expired"
    | "not_yet_valid"
    | "other_taxpayer"
    | "not_accepted"
    | "aeat_refused"
    | "unreadable"
    | "unreachable"
    | "closed"
    | "aeat_fault"
    | "aeat_http"
    | "check_failed";
  /** Only with `expired` and `not_yet_valid`: the venue-local day, YYYY-MM-DD. */
  date?: string;
  /** Only when true: the certificate checked is not the one the newest install names. */
  unrecorded?: true;
}

export type ValidateDeps = Parameters<NonNullable<FiscalCertificateSeat["validate"]>>[0] & {
  transport?: CheckTransport;
};

const ref = { purpose: "fiscal.aeat" } as const;

function parseBody(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new AppError("fiscal.certificate_request_invalid", { field: "body" });
  const { expectedRevision } = raw as Record<string, unknown>;
  if (expectedRevision !== null && typeof expectedRevision !== "string")
    throw new AppError("fiscal.certificate_request_invalid", { field: "expectedRevision" });
  return expectedRevision;
}

async function readStored(deps: ValidateDeps) {
  const taxpayer = await readTaxpayer(deps.db);
  if (taxpayer === null) throw new Error("taxpayer is empty: there is nobody to check against");
  const timeZone = await venueTimeZone(deps.db);
  let material: CertMaterial | null = null;
  try {
    const stored = await tryGetCredential(deps.db, deps.ring, ref);
    if (stored === null) throw new AppError("credentials.missing", ref);
    material = certMaterialFrom(stored, ref);
  } catch (error) {
    if (!isAppError(error) || error.code === "credentials.missing") throw error;
  }
  const recorded = (await latestInstall(deps.db, deps.nodeId))?.fingerprint;
  return { taxpayer, timeZone, material, recorded };
}

async function examine(
  deps: ValidateDeps,
  { taxpayer, timeZone, material, recorded }: Awaited<ReturnType<typeof readStored>>,
  now: Date,
): Promise<CertificateValidation> {
  if (material === null) return { reason: "unreadable" };
  // Without `rewriteOld`: filing opens the stored file as it is, so a rewritten copy could pass here
  // and still fail there.
  const opened = await openCertificate(material.pfx, material.passphrase, { prepare: true });
  if (!opened.ok || !opened.identity) return { reason: "unreadable" };
  const unrecorded = recorded !== undefined && recorded !== opened.details.fingerprint;
  const say = (answer: CertificateValidation): CertificateValidation =>
    unrecorded ? { ...answer, unrecorded } : answer;
  const badDate = dateFault(opened.details, timeZone, now);
  if (badDate !== null) return say(badDate);
  if (taxpayerFault(opened.details, taxpayer.taxId) !== null)
    return say({ reason: "other_taxpayer" });
  prepareCandidate(material, opened.identity, opened.details.fingerprint);
  const checked = await checkWithAuthority({
    material,
    taxpayer,
    timeZone,
    now,
    signal: deps.signal,
    transport: deps.transport ?? {
      endpointFor: aeatEndpointFor(deps.environment),
      fetchFor: mtlsFetch,
    },
  });
  if (!checked.ok) return say({ reason: checked.reason });
  return say(dateFault(opened.details, timeZone, deps.clock()) ?? { reason: "valid" });
}

/** Checks the stored certificate as filing would use it, and changes nothing. */
export async function validateCertificate(
  deps: ValidateDeps,
  rawBody: unknown,
  now: Date,
): Promise<CertificateValidation> {
  const expectedRevision = parseBody(rawBody);
  const authorizeUnchanged = async () => {
    await deps.authorize(deps.db);
    if ((await credentialRevision(deps.db, ref)) !== expectedRevision)
      throw new AppError("fiscal.certificate_changed", {});
  };
  // `withWriteLock`, not `withTransaction`, which would drain waiting change-log rows. Neither turn
  // is held while the file is opened or AEAT answers, so sales go on meanwhile.
  const stored = await deps.db.withWriteLock(async () => {
    await authorizeUnchanged();
    return readStored(deps);
  });
  const answer = await examine(deps, stored, now);
  deps.signal.throwIfAborted();
  await deps.db.withWriteLock(authorizeUnchanged);
  return answer;
}
