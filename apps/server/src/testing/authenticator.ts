import type { KeyRing } from "@waitron/credentials";
import { setFreshManagementSignIn } from "./fresh-management-sign-in.js";
import { withTransaction, type Database } from "@waitron/db";
import {
  beginOwnTotpEnrollment,
  finishOwnTotpEnrollment,
  startManagementSession,
} from "@waitron/identity";
import { generateSync } from "otplib";

/** Enrols an authenticator through the profile screen's own two calls; returns its secret. */
export async function enrolAuthenticator(
  db: Database,
  personId: string,
  keyRing: KeyRing,
): Promise<string> {
  return (await enrolWithRecoveryCodes(db, personId, keyRing)).secret;
}

export async function enrolWithRecoveryCodes(db: Database, personId: string, keyRing: KeyRing) {
  return withTransaction(db, async (tx) => {
    const { token } = await startManagementSession(tx, { method: "password", personId });
    await setFreshManagementSignIn(tx, token);
    const { enrollmentId, secret } = await beginOwnTotpEnrollment(tx, {
      managementSessionId: token,
      keyRing,
    });
    const { codes } = await finishOwnTotpEnrollment(tx, {
      managementSessionId: token,
      enrollmentId,
      code: generateSync({ secret }),
      keyRing,
    });
    return { secret, codes };
  });
}

/**
 * A six-digit code that no step the verifier accepts around now produces for `secret`. The secret
 * is random per run, so a fixed code would occasionally be an accepted one.
 */
export function wrongTotpCode(secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const accepted = new Set(
    [-60, -30, 0, 30, 60].map((offset) => generateSync({ secret, epoch: now + offset })),
  );
  return ["000000", "111111", "222222", "333333", "444444", "555555"].find(
    (code) => !accepted.has(code),
  )!;
}

export const TOTP_KEY_RING: KeyRing = { current: { version: 1, key: Buffer.alloc(32, 0x5) } };
