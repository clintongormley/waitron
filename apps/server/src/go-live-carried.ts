import { tryGetCredential, type KeyRing } from "@waitron/credentials";
import { readTaxpayer, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readSavedSmtp } from "./email-delivery.js";
import "./errors.js";
import type { GoLiveRequest } from "./go-live-build.js";

/** Practice's certificate, unless it is for another taxpayer: then it is not opened. */
async function savedCertificate(tx: Transaction, ring: KeyRing, live: GoLiveRequest["venue"]) {
  const practice = await readTaxpayer(tx);
  if (practice?.country !== live.country || practice.taxId !== live.taxId) return undefined;
  return (await tryGetCredential(tx, ring, { purpose: "fiscal.aeat" })) ?? undefined;
}

/** The saved mail address as the fields `parseEmailSettings` makes it from. */
async function savedMailLogin(tx: Transaction, ring: KeyRing) {
  const saved = await readSavedSmtp(tx, ring);
  if (saved === null) return undefined;
  try {
    const url = new URL(saved.url);
    return {
      server: url.hostname,
      port: Number(url.port),
      encryption: url.protocol === "smtps:" ? "tls" : "starttls",
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      from: saved.from,
    };
  } catch {
    // The caught error can hold the address, and so the password.
    throw new AppError("credentials.unusable", { purpose: "email.smtp", field: "url" });
  }
}

/** What was typed, and what practice has saved where nothing was. */
export async function carriedSettings(
  tx: Transaction,
  ring: KeyRing,
  { venue, aeatCert, email }: GoLiveRequest,
): Promise<{ aeatCert: unknown; email: unknown }> {
  return {
    aeatCert: aeatCert === undefined ? await savedCertificate(tx, ring, venue) : aeatCert,
    email: email === undefined ? await savedMailLogin(tx, ring) : email,
  };
}
