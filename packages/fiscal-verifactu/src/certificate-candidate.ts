import { AppError } from "@waitron/shared";
import { localDate } from "./certificate-dates.js";
import { normaliseTaxId, type CertificateDetails } from "./certificate-file.js";
import type { InstallAnswer } from "./certificate-install.js";
import { CERTIFICATE_MAX_BYTES } from "./certificate-limits.js";
import { openCertificate } from "./certificate-open.js";
import { isBase64 } from "./provisioning-secret.js";
import "./errors.js";

export function invalid(field: string): AppError {
  return new AppError("fiscal.certificate_request_invalid", { field });
}

export function parseCandidate(raw: unknown) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw invalid("body");
  const body = raw as Record<string, unknown>;
  const { pfxBase64, passphrase } = body;
  if (typeof pfxBase64 !== "string" || !isBase64(pfxBase64)) throw invalid("pfxBase64");
  if (typeof passphrase !== "string" || passphrase.length === 0) throw invalid("passphrase");
  return { body, pfxBase64, passphrase };
}

export function refused(
  reason: InstallAnswer["reason"],
  field?: InstallAnswer["field"],
  details?: InstallAnswer["details"],
): { ok: false; answer: InstallAnswer; opened?: CertificateDetails } {
  return {
    ok: false,
    answer: {
      outcome: "refused",
      reason,
      ...(field === undefined ? {} : { field }),
      ...(details === undefined ? {} : { details }),
    },
  };
}

export function expiredBy(
  details: Pick<CertificateDetails, "validUntil">,
  timeZone: string,
  at: Date,
) {
  // The same boundary as `certificateStage`: expired at the exact end instant.
  if (at.getTime() < details.validUntil.getTime()) return null;
  return { reason: "expired", date: localDate(details.validUntil, timeZone) } as const;
}

export function dateFault(
  details: Pick<CertificateDetails, "validFrom" | "validUntil">,
  timeZone: string,
  at: Date,
) {
  const expired = expiredBy(details, timeZone, at);
  if (expired !== null) return expired;
  if (at.getTime() >= details.validFrom.getTime()) return null;
  return { reason: "not_yet_valid", date: localDate(details.validFrom, timeZone) } as const;
}

export function taxpayerFault(details: CertificateDetails, taxId: string) {
  const taxpayerNif = normaliseTaxId(taxId);
  if (details.taxId === null || details.taxId === taxpayerNif) return null;
  return { reason: "other_taxpayer", details: { nif: details.taxId, taxpayerNif } } as const;
}

/** Opens the file and makes the checks the box can make alone. A null `taxId` or `notFingerprint`
 * skips that check. A refusal of a file that did open carries what it says as `opened`. */
export async function checkCandidate(
  file: { pfxBase64: string; passphrase: string },
  against: { taxId: string | null; timeZone: string; notFingerprint: string | null },
  now: Date,
  options: { prepare?: boolean; signal?: AbortSignal } = {},
) {
  const pfx = Buffer.from(file.pfxBase64, "base64");
  if (pfx.length > CERTIFICATE_MAX_BYTES) return refused("too_large", "file");
  const opened = await openCertificate(pfx, file.passphrase, { rewriteOld: true, ...options });
  if (!opened.ok) {
    if (opened.reason === "unavailable") return refused("unavailable");
    return refused(opened.reason, opened.reason === "passphrase_wrong" ? "passphrase" : "file");
  }
  const { details } = opened;
  const refuse = (...why: Parameters<typeof refused>) => ({ ...refused(...why), opened: details });
  const badDate = dateFault(details, against.timeZone, now);
  if (badDate !== null) return refuse(badDate.reason, "file", { date: badDate.date });
  if (details.fingerprint === against.notFingerprint) return refuse("same", "file");
  const badTaxId = against.taxId === null ? null : taxpayerFault(details, against.taxId);
  if (badTaxId !== null) return refuse(badTaxId.reason, "file", badTaxId.details);
  return { ...opened, pfx: opened.rewritten ?? pfx };
}
