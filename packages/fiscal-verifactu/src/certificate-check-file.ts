import { credentialRevision } from "@waitron/credentials";
import { readTaxpayer } from "@waitron/db";
import type { FiscalCertificateSeat, FiscalSampleFailure } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import { aeatEndpointFor, mtlsFetch, type CertMaterial } from "./aeat-transport.js";
import { dateFault, invalid, parseCandidate, taxpayerFault } from "./certificate-candidate.js";
import { checkWithAuthority, type CheckTransport } from "./certificate-check.js";
import { normaliseTaxId } from "./certificate-file.js";
import { checkLocally, venueTimeZone } from "./certificate-install.js";
import { latestInstall } from "./certificate-record.js";
import { beginCheck, rememberValidAnswer } from "./certificate-valid-answer.js";
import { openStored, readMaterial } from "./certificate-validate.js";
import "./errors.js";

type Check = NonNullable<FiscalCertificateSeat["check"]>;
export type CheckDeps = Parameters<Check>[0] & { transport?: CheckTransport };
type Sample = NonNullable<CheckDeps["sample"]>;

/** AEAT's numbers for a tax ID it does not know. */
const UNKNOWN_TAX_ID = /^Codigo\[(4104|4107|1109)\]\./;

/** Null when the installed certificate is the one to check. */
function parseFile(raw: unknown) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw invalid("body");
  return "pfxBase64" in raw || "passphrase" in raw ? parseCandidate(raw) : null;
}

function refusal({ reason, details }: FiscalSampleFailure) {
  if (reason === "aeat_fault" && UNKNOWN_TAX_ID.test(String(details?.faultReason)))
    return { reason: "tax_id_unknown", field: "taxId" } as const;
  return { reason };
}

function sampleRefusal(sent: Awaited<ReturnType<Sample>>): FiscalSampleFailure {
  if (sent.failure) return sent.failure;
  if (sent.status === "uncertain") return { reason: "check_failed" };
  return { reason: "aeat_fault", details: { faultReason: `Codigo[${sent.rejectionCode}].` } };
}

/** Rejects once `signal` aborts; the work itself goes on, and nobody is told how it ends. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason as Error), { once: true });
    work.then(resolve, reject);
  });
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
 * saved ones: with the host's sample invoice where the host gives one, outside production, else with
 * a read-only question. It writes nothing itself; a valid answer is remembered for the person. */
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

  const { material } = opened;
  const transport = deps.transport ?? {
    endpointFor: aeatEndpointFor(environment),
    fetchFor: mtlsFetch,
  };
  let checkedEndpoint: string;
  if (deps.sample && environment === "preproduction") {
    const { pfx, ...rest } = material;
    const secret = { ...rest, pfxBase64: pfx.toString("base64") };
    const sent = await unlessAborted(deps.sample({ legalName, taxId, secret }), signal);
    if (sent.status !== "accepted") return refusal(sampleRefusal(sent));
    checkedEndpoint = transport.endpointFor(material.certKind);
  } else {
    const taxpayer = { legalName, taxId };
    const asking = { material, taxpayer, timeZone, now, signal, transport };
    const checked = await checkWithAuthority(asking);
    signal.throwIfAborted();
    if (!checked.ok) return refusal(checked);
    checkedEndpoint = checked.endpoint;
  }
  const checkedAt = deps.clock();
  const tooLate = dateFault(opened.details, timeZone, checkedAt);
  if (tooLate !== null) return tooLate;

  if (file === null && deps.accepted)
    await db.withWriteLock(async () => {
      const revision = await credentialRevision(db, { purpose: "fiscal.aeat" });
      const saved = (await readTaxpayer(db))?.taxId ?? "";
      if (revision === read.revision && normaliseTaxId(saved) === taxId)
        await deps.accepted!(db, { revision, taxId: saved });
    });
  const nameBound = environment !== "production";
  signal.throwIfAborted();
  rememberValidAnswer(read.kept, {
    certificate: opened.certificate,
    taxId,
    ...(nameBound ? { boundName: legalName } : {}),
    checkedAt,
    checkedEndpoint,
    validFrom: opened.details.validFrom,
    validUntil: opened.details.validUntil,
  });
  return { reason: "valid", ...(nameBound ? { nameBound } : {}) };
}
