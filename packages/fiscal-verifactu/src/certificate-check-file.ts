import { getCountryPack } from "@waitron/country-packs";
import { credentialRevision } from "@waitron/credentials";
import { readTaxpayer } from "@waitron/db";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import { aeatEndpointFor, mtlsFetch, type CertMaterial } from "./aeat-transport.js";
import { dateFault, invalid, parseCandidate, taxpayerFault } from "./certificate-candidate.js";
import { checkWithAuthority, type CheckResult, type CheckTransport } from "./certificate-check.js";
import { normaliseTaxId } from "./certificate-file.js";
import { checkLocally, venueTimeZone } from "./certificate-install.js";
import { latestInstall } from "./certificate-record.js";
import { beginCheck, rememberValidAnswer } from "./certificate-valid-answer.js";
import { openStored, readMaterial } from "./certificate-validate.js";
import "./errors.js";

type Check = NonNullable<FiscalCertificateSeat["check"]>;
export type CheckDeps = Parameters<Check>[0] & { transport?: CheckTransport };

/** AEAT's numbers for a tax ID it does not know. */
const UNKNOWN_TAX_ID = /^Codigo\[(4104|4107|1109)\]\./;

/** Null when the installed certificate is the one to check. */
function parseFile(raw: unknown) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw invalid("body");
  return "pfxBase64" in raw || "passphrase" in raw ? parseCandidate(raw) : null;
}

function refusal(checked: Exclude<CheckResult, { ok: true }>) {
  if (checked.reason === "aeat_fault" && UNKNOWN_TAX_ID.test(checked.details.faultReason))
    return { reason: "tax_id_unknown", field: "taxId" } as const;
  return { reason: checked.reason };
}

async function openFile(...asked: Parameters<typeof checkLocally>) {
  const local = await checkLocally(...asked);
  if (local.ok) return { ...local, certificate: { fingerprint: local.details.fingerprint } };
  const { reason, details: { date } = {} } = local.answer;
  return { ok: false, answer: { reason, ...(date ? { date: String(date) } : {}) } } as const;
}

async function openInstalled(
  read: { material: CertMaterial | null; timeZone: string; revision: string | null },
  taxId: string,
  now: Date,
  signal: AbortSignal,
) {
  const { material, timeZone, revision } = read;
  const details = material && (await openStored(material, signal));
  if (!material || !details) return { ok: false, answer: { reason: "unreadable" } } as const;
  const badDate = dateFault(details, timeZone, now);
  if (badDate !== null) return { ok: false, answer: badDate } as const;
  const badTaxId = taxpayerFault(details, taxId);
  if (badTaxId !== null) return { ok: false, answer: { reason: badTaxId.reason } } as const;
  return { ok: true, details, material, certificate: { revision } } as const;
}

/** Asks AEAT about a file, or the installed certificate, for a name and tax ID that need not be the
 * saved ones. It writes nothing itself; a valid answer is remembered for the person. */
export async function checkCertificate(
  deps: CheckDeps,
  rawBody: unknown,
  now: Date,
): ReturnType<Check> {
  const { db, environment, signal } = deps;
  const file = parseFile(rawBody);
  // `withWriteLock`, not `withTransaction`, which would drain waiting change-log rows.
  const read = await db.withWriteLock(async () => {
    const asked = await deps.authorize(db);
    const saved = await readTaxpayer(db);
    if (environment === "production" && asked.taxId !== normaliseTaxId(saved?.taxId ?? ""))
      throw new AppError("sif.identity_change_waiting", { reason: "live", field: "taxId" });
    return {
      asked,
      kept: beginCheck(db, asked.personId),
      timeZone: await venueTimeZone(db),
      installedFingerprint: (await latestInstall(db, deps.nodeId))?.fingerprint ?? null,
      material: file === null ? await readMaterial(deps) : null,
      revision: await credentialRevision(db, { purpose: "fiscal.aeat" }),
    };
  });
  signal.throwIfAborted();
  const { asked, timeZone } = read;
  const { legalName, taxId } = asked;

  const opened = await (file === null
    ? openInstalled(read, taxId, now, signal)
    : openFile(file, { ...read, taxId }, now, signal));
  signal.throwIfAborted();
  if (!opened.ok) return opened.answer;

  const checked = await checkWithAuthority({
    material: opened.material,
    taxpayer: { legalName, taxId },
    timeZone,
    now,
    signal,
    transport: deps.transport ?? {
      endpointFor: aeatEndpointFor(environment),
      fetchFor: mtlsFetch,
    },
  });
  signal.throwIfAborted();
  if (!checked.ok) return refusal(checked);
  const checkedAt = deps.clock();
  const tooLate = dateFault(opened.details, timeZone, checkedAt);
  if (tooLate !== null) return tooLate;

  const id = getCountryPack("ES")?.taxIdentifier?.validate(taxId);
  const nameBound = environment !== "production" && id?.valid === true && id.kind !== "entity";
  rememberValidAnswer(read.kept, {
    certificate: opened.certificate,
    taxId,
    ...(nameBound ? { boundName: legalName } : {}),
    checkedAt,
    checkedEndpoint: checked.endpoint,
    validFrom: opened.details.validFrom,
    validUntil: opened.details.validUntil,
  });
  if (file === null && deps.accepted)
    await db.withWriteLock(async () => {
      const revision = await credentialRevision(db, { purpose: "fiscal.aeat" });
      const saved = (await readTaxpayer(db))?.taxId ?? "";
      if (revision === read.revision && normaliseTaxId(saved) === taxId)
        await deps.accepted!(db, { revision, taxId: saved });
    });
  return { reason: "valid", ...(nameBound ? { nameBound } : {}) };
}
