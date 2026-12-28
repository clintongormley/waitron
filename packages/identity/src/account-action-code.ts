import { purposeKeys, type KeyRing } from "@waitron/credentials";
import { accountActions } from "@waitron/db";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, gt, isNull, lte } from "drizzle-orm";
import type { AccountActionPurpose } from "./account-action.js";
import { normalizeEmail } from "./email.js";

export function normalizeTemporaryPassword(value: string): string {
  return value.replaceAll("-", "").toUpperCase();
}

export function hashCode(key: Buffer, email: string, purpose: string, code: string): string {
  if (purpose === "password_reset") code = normalizeTemporaryPassword(code);
  return createHmac("sha256", key)
    .update(`${normalizeEmail(email)}\0${purpose}\0${code}`, "utf8")
    .digest("hex");
}

export function matchesCode(
  keyRing: KeyRing,
  email: string,
  purpose: AccountActionPurpose,
  code: string,
  codeHash: string,
): boolean {
  const stored = Buffer.from(codeHash, "hex");
  return purposeKeys(keyRing, "account-action-code").some((key) => {
    const supplied = Buffer.from(hashCode(key, email, purpose, code), "hex");
    return stored.length === supplied.length && timingSafeEqual(stored, supplied);
  });
}

export function liveRecoveryCode(nowIso: string) {
  return and(
    isNull(accountActions.usedAt),
    lte(accountActions.createdAt, nowIso),
    gt(accountActions.codeExpiresAt, nowIso),
  );
}
