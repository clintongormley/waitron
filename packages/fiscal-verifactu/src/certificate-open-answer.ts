import { createSecureContext } from "node:tls";
import crypto, { type KeyObject, type X509Certificate } from "node:crypto";
import {
  describeCertificate,
  openCertificateFile,
  type CertificateDetails,
  type OpenResult,
} from "./certificate-file.js";

export interface Identity {
  key: string;
  chain: string[];
}

export type RewrittenResult =
  | { ok: true; details: CertificateDetails; rewritten?: Buffer; identity?: Identity }
  | Exclude<OpenResult, { ok: true }>;

/**
 * macOS's `security export` derives every key from the passphrase's UTF-8 bytes taken one character
 * each, as OpenSSL 1.0 did, so Node calls a passphrase outside ASCII wrong; forge reads that
 * spelling.
 */
function readSpelling(reason: string, passphrase: string): string | null {
  if (reason === "old_encryption") return passphrase;
  if (reason !== "passphrase_wrong") return null;
  const spelling = Buffer.from(passphrase, "utf8").toString("latin1");
  return spelling === passphrase ? null : spelling;
}

/**
 * Opens the file; one Node refuses as old encryption, or a file macOS's `security` command exported
 * under a passphrase outside ASCII, is opened again once rewritten under the passphrase as typed.
 * The converter is loaded only then: loading node-forge costs every other open time inside the
 * opener's deadline.
 */
export async function openOrRewrite(pfx: Buffer, passphrase: string): Promise<RewrittenResult> {
  const opened = openCertificateFile(pfx, passphrase);
  if (opened.ok) return opened;
  const readAs = readSpelling(opened.reason, passphrase);
  if (readAs === null) return opened;
  const { rewriteOldCertificate } = await import("./certificate-convert.js");
  const rewritten = rewriteOldCertificate(pfx, passphrase, { readAs });
  if (rewritten === null) return opened;
  const again = openCertificateFile(rewritten, passphrase);
  return again.ok ? { ...again, rewritten } : opened;
}

// Node 26 provides parsePKCS12 ahead of the workspace declarations.
const { parsePKCS12 } = crypto as typeof crypto & {
  parsePKCS12(
    file: Buffer,
    options: { passphrase: string },
  ): {
    privateKey: KeyObject | null;
    certificate: X509Certificate | null;
    additionalCertificates: X509Certificate[];
  };
};

function prepareConnection(file: Buffer, passphrase: string): RewrittenResult | undefined {
  try {
    const { privateKey, certificate, additionalCertificates } = parsePKCS12(file, { passphrase });
    if (!privateKey || !certificate || !certificate.checkPrivateKey(privateKey)) return;
    const key = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
    const chain = [certificate, ...additionalCertificates].map((cert) => cert.toString());
    // Parsing alone accepts keys and issuers that TLS refuses.
    createSecureContext({ key, cert: chain.join("\n") });
    const details = describeCertificate(certificate);
    if (details.ok) return { ...details, identity: { key, chain } };
  } catch {
    // Let the admission reader distinguish old exports from a wrong password.
  }
  return undefined;
}

/** The opener child's JSON answer to its JSON input. */
export async function answerOpener(input: string): Promise<string> {
  const { pfx, passphrase, rewriteOld, prepare } = JSON.parse(input) as {
    pfx: string;
    passphrase: string;
    rewriteOld: boolean;
    prepare?: boolean;
  };
  const file = Buffer.from(pfx, "base64");
  if (prepare) {
    const ready = prepareConnection(file, passphrase);
    if (ready) return JSON.stringify(ready);
  }
  const result: RewrittenResult = rewriteOld
    ? await openOrRewrite(file, passphrase)
    : openCertificateFile(file, passphrase);
  if (prepare && result.ok) {
    const ready = result.rewritten && prepareConnection(result.rewritten, passphrase);
    if (!ready?.ok) throw new Error("Cannot prepare certificate");
    return JSON.stringify({ ...ready, rewritten: result.rewritten!.toString("base64") });
  }
  return JSON.stringify(
    result.ok && result.rewritten !== undefined
      ? { ...result, rewritten: result.rewritten.toString("base64") }
      : result,
  );
}
