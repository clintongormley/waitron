import { credentialRevision } from "@waitron/credentials";
import type { FiscalCertificateSeat } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import {
  checkLocally,
  finishInstall,
  parseInstallBody,
  venueTimeZone,
  writeInstall,
} from "./certificate-install.js";
import { forgetValidAnswer, readValidAnswer } from "./certificate-valid-answer.js";
import "./errors.js";

type PrepareSave = NonNullable<FiscalCertificateSeat["prepareSave"]>;

/** The part of a save that concerns the certificate: only a file AEAT accepted, for this person,
 * tax ID and, where the answer is bound to one, name. */
export const prepareCertificateSave: PrepareSave = async (deps, asked, certificate) => {
  const { db, clock } = deps;
  const { personId, legalName, taxId } = asked;
  const notValidated = () => new AppError("fiscal.certificate_not_validated", {});
  const remembered = readValidAnswer(db, personId);
  const fits = remembered?.taxId === taxId && (remembered.boundName ?? legalName) === legalName;
  const valid = fits ? remembered : null;
  if (certificate === undefined)
    return {
      async write(tx) {
        const revision = await credentialRevision(tx, { purpose: "fiscal.aeat" });
        if (revision === null) return;
        if (valid === null || !("revision" in valid.certificate)) throw notValidated();
        if (valid.certificate.revision !== revision) throw notValidated();
      },
      committed: () => forgetValidAnswer(db, personId),
    };

  const body = parseInstallBody(certificate);
  const timeZone = await db.withWriteLock(async () => {
    if ((await credentialRevision(db, { purpose: "fiscal.aeat" })) !== body.expectedRevision)
      throw new AppError("fiscal.certificate_changed", {});
    return venueTimeZone(db);
  });
  if (valid === null) throw notValidated();
  const local = await checkLocally(body, { taxId, timeZone, installedFingerprint: null }, clock());
  if (!local.ok) throw notValidated();
  const { fingerprint } = local.details;
  if (!("fingerprint" in valid.certificate) || valid.certificate.fingerprint !== fingerprint)
    throw notValidated();

  const install = {
    local,
    timeZone,
    expectedRevision: body.expectedRevision,
    checkedEndpoint: valid.endpoint,
    checkedAt: valid.checkedAt,
  };
  let revision: string | null = null;
  return {
    async write(tx, writer) {
      const written = await writeInstall(tx, deps, install, writer);
      if (!("revision" in written)) throw notValidated();
      revision = written.revision;
    },
    committed() {
      finishInstall(deps, install, revision);
      forgetValidAnswer(db, personId);
    },
  };
};
