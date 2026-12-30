import { credentialRevision, tryGetCredential, type KeyRing } from "@waitron/credentials";
import { readTaxpayer, type Transaction } from "@waitron/db";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { AppError, isAppError } from "@waitron/shared";
import {
  aeatEndpointFor,
  certMaterialFrom,
  mtlsFetch,
  prepareCandidate,
  type CertMaterial,
} from "./aeat-transport.js";
import { dateFault, taxpayerFault } from "./certificate-candidate.js";
import { checkWithAuthority, type CheckTransport } from "./certificate-check.js";
import { venueTimeZone } from "./certificate-install.js";
import { openCertificate } from "./certificate-open.js";
import { latestInstall } from "./certificate-record.js";
import type { CertificateValidation } from "./certificate-validate-types.js";
import "./errors.js";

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

/** The stored certificate, or null when what is stored cannot be used. */
export async function readMaterial(deps: {
  db: Transaction;
  ring: KeyRing;
}): Promise<CertMaterial | null> {
  try {
    const stored = await tryGetCredential(deps.db, deps.ring, ref);
    if (stored === null) throw new AppError("credentials.missing", ref);
    return certMaterialFrom(stored, ref);
  } catch (error) {
    if (!isAppError(error) || error.code === "credentials.missing") throw error;
    return null;
  }
}

async function readStored(deps: ValidateDeps) {
  const taxpayer = await readTaxpayer(deps.db);
  if (taxpayer === null) throw new Error("taxpayer is empty: there is nobody to check against");
  const timeZone = await venueTimeZone(deps.db);
  const material = await readMaterial(deps);
  const recorded = (await latestInstall(deps.db, deps.nodeId))?.fingerprint;
  return { taxpayer, timeZone, material, recorded };
}

/** Opens the stored certificate as filing does, ready to ask AEAT with; null when it does not open. */
export async function openStored(material: CertMaterial, signal?: AbortSignal) {
  // Without `rewriteOld`: filing opens the stored file as it is, so a rewritten copy could pass here
  // and still fail there.
  const opened = await openCertificate(material.pfx, material.passphrase, {
    prepare: true,
    ...(signal === undefined ? {} : { signal }),
  });
  if (!opened.ok || !opened.identity) return null;
  prepareCandidate(material, opened.identity, opened.details);
  return opened.details;
}

async function examine(
  deps: ValidateDeps,
  { taxpayer, timeZone, material, recorded }: Awaited<ReturnType<typeof readStored>>,
  now: Date,
): Promise<CertificateValidation> {
  if (material === null) return { reason: "unreadable" };
  const details = await openStored(material);
  if (details === null) return { reason: "unreadable" };
  const unrecorded = recorded !== undefined && recorded !== details.fingerprint;
  const say = (answer: CertificateValidation): CertificateValidation =>
    unrecorded ? { ...answer, unrecorded } : answer;
  const badDate = dateFault(details, timeZone, now);
  if (badDate !== null) return say(badDate);
  if (taxpayerFault(details, taxpayer.taxId) !== null) return say({ reason: "other_taxpayer" });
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
  return say(dateFault(details, timeZone, deps.clock()) ?? { reason: "valid" });
}

/** Checks the stored certificate as filing would use it, and itself changes nothing. */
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
  await deps.db.withWriteLock(async () => {
    await authorizeUnchanged();
    if (answer.reason !== "valid" || answer.unrecorded) return;
    const { taxId } = stored.taxpayer;
    if ((await readTaxpayer(deps.db))?.taxId === taxId)
      await deps.accepted?.(deps.db, { revision: expectedRevision, taxId });
  });
  return answer;
}
