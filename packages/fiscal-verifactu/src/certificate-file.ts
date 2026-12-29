import { X509Certificate } from "node:crypto";
import { createSecureContext, type PeerCertificate, TLSSocket } from "node:tls";
import type { CertKind } from "./aeat-transport.js";
import { certificateKind } from "./certificate-policy.js";

export type OpenRefusal = "passphrase_wrong" | "old_encryption" | "no_private_key" | "unreadable";

export interface CertificateDetails {
  person?: { legalName: string; taxId: string };
  organisation: string | null;
  taxId: string | null;
  issuer: string | null;
  validFrom: Date;
  validUntil: Date;
  fingerprint: string;
  kind: CertKind;
}

export type OpenResult =
  { ok: true; details: CertificateDetails } | { ok: false; reason: OpenRefusal };

/** Upper case, with spaces and hyphens removed. */
export function normaliseTaxId(value: string): string {
  return value.toUpperCase().replace(/[\s-]/g, "");
}

type Names = Record<string, string | string[] | undefined> | undefined;

function first(names: Names, key: string): string | null {
  const value = names?.[key];
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

// Measured 2026-10-18 on Node v26.11.1 / OpenSSL 4.0.3: a wrong passphrase throws with no code and
// "mac verify failure", an RC2-encrypted file `ERR_CRYPTO_UNSUPPORTED_OPERATION`, and a file with
// no key `ERR_CRYPTO_OPERATION_FAILED` "Unable to load private key from PFX data".
function refusal(error: unknown): OpenRefusal {
  const { code, message } = error as NodeJS.ErrnoException;
  if (code === "ERR_CRYPTO_UNSUPPORTED_OPERATION") return "old_encryption";
  if (code === "ERR_CRYPTO_OPERATION_FAILED" && /private key/i.test(message))
    return "no_private_key";
  if (code === undefined && /mac verify failure/.test(message)) return "passphrase_wrong";
  return "unreadable";
}

// A personal certificate can belong to an adviser. Only company fields identify the taxpayer.
function personalSubject(subject: Names) {
  const surname = subject?.SN;
  const given = subject?.GN;
  const serial = subject?.serialNumber;
  if (
    typeof surname !== "string" ||
    !surname.trim() ||
    typeof given !== "string" ||
    !given.trim() ||
    typeof serial !== "string" ||
    !serial.startsWith("IDCES-")
  )
    return {};
  return { person: { legalName: surname.trim() + " " + given.trim(), taxId: serial.slice(6) } };
}

export function openCertificateFile(pfx: Buffer, passphrase: string): OpenResult {
  try {
    const secureContext = createSecureContext({ pfx, passphrase });
    const socket = new TLSSocket(null as never, { secureContext });
    let peer: PeerCertificate;
    try {
      peer = socket.getCertificate() as PeerCertificate;
    } finally {
      socket.destroy();
    }
    const x509 = new X509Certificate(peer.raw);
    return describeCertificate(x509);
  } catch (error) {
    return { ok: false, reason: refusal(error) };
  }
}

export function describeCertificate(x509: X509Certificate): OpenResult {
  const peer = x509.toLegacyObject();
  const organisation = first(peer.subject as Names, "O");
  const identifier = first(peer.subject as Names, "organizationIdentifier");
  const issuerCn = first(peer.issuer as Names, "CN");
  const issuerO = first(peer.issuer as Names, "O");
  return {
    ok: true,
    details: {
      organisation,
      ...(organisation === null && identifier === null
        ? personalSubject(peer.subject as Names)
        : {}),
      taxId: identifier === null ? null : normaliseTaxId(identifier).replace(/^VAT[A-Z]{2}/, ""),
      issuer: issuerCn && issuerO ? `${issuerCn} (${issuerO})` : (issuerCn ?? issuerO),
      validFrom: x509.validFromDate,
      validUntil: x509.validToDate,
      fingerprint: x509.fingerprint256,
      kind: certificateKind(x509.raw),
    },
  };
}
