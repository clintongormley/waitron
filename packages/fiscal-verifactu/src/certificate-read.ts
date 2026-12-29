import { getCountryPack } from "@waitron/country-packs";
import { readTaxpayer } from "@waitron/db";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { foldForSearch } from "@waitron/shared";
import { checkCandidate, parseCandidate } from "./certificate-candidate.js";
import type { CertificateDetails } from "./certificate-file.js";
import { venueTimeZone } from "./certificate-install.js";
import { latestInstall } from "./certificate-record.js";

export type ReadFileDeps = Parameters<NonNullable<FiscalCertificateSeat["readFile"]>>[0];

type Issued = Pick<CertificateDetails, "organisation" | "taxId" | "person" | "validUntil">;

/** A person's name counts only with a valid personal tax ID, as in `inspectSetupAeatCert`. */
export function issuedTo({ organisation, taxId, person, validUntil }: Issued) {
  const id = person && getCountryPack("ES")?.taxIdentifier?.validate(person.taxId);
  const named =
    person && id?.valid && id.kind !== "entity"
      ? { legalName: person.legalName, taxId: id.normalized }
      : { legalName: organisation, taxId };
  const kind = organisation === null && taxId === null ? ("person" as const) : ("company" as const);
  return { holder: { kind, ...named }, validUntil: validUntil.toISOString() };
}

const nameKey = (name: string) => foldForSearch(name).replace(/[\s.,]/g, "");

export function nameDiffers(legalName: string | null, saved: string) {
  return legalName !== null && nameKey(legalName) !== nameKey(saved);
}

/** Says whose certificate a file holds. It asks AEAT nothing and changes nothing. */
export async function readCertificateFile(deps: ReadFileDeps, rawBody: unknown, now: Date) {
  const file = parseCandidate(rawBody);
  // `withWriteLock`, not `withTransaction`, which would drain waiting change-log rows.
  const saved = await deps.db.withWriteLock(async () => {
    await deps.authorize(deps.db);
    const taxpayer = await readTaxpayer(deps.db);
    if (taxpayer === null) throw new Error("taxpayer is empty: there is nobody to compare with");
    const timeZone = await venueTimeZone(deps.db);
    return { taxpayer, timeZone, installed: await latestInstall(deps.db, deps.nodeId) };
  });
  deps.signal.throwIfAborted();
  // Only a live restaurant's tax ID can never change.
  const taxId = deps.environment === "production" ? saved.taxpayer.taxId : null;
  const checked = await checkCandidate(
    file,
    { taxId, timeZone: saved.timeZone, notFingerprint: null },
    now,
    { signal: deps.signal },
  );
  deps.signal.throwIfAborted();
  if (!checked.ok) {
    const { answer, opened } = checked;
    return { ...answer, ...(opened === undefined ? {} : issuedTo(opened)) };
  }
  const { fingerprint } = checked.details;
  const issued = issuedTo(checked.details);
  return {
    outcome: "read",
    ...issued,
    fingerprint,
    installed: fingerprint === saved.installed?.fingerprint,
    nameDiffers: nameDiffers(issued.holder.legalName, saved.taxpayer.legalName),
  };
}
