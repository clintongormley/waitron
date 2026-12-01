import { createHash, createPublicKey, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError, isCalendarDate, keySymbols } from "@waitron/shared";
import "./errors.js";
import { derive, MASTER_KEY_BYTES, sealingPrivateKey } from "./master-key-derive.js";

export const LARGEST_BACKUP_KEY_NUMBER = 0xffff_ffff;

declare const sealingPublicKeyBrand: unique symbol;
/** The sealing pair's public half as SPKI DER: the only key a sealed packet is sealed with. */
export type SealingPublicKey = Buffer & { readonly [sealingPublicKeyBrand]: true };

export function makeMasterKey(): Buffer {
  return randomBytes(MASTER_KEY_BYTES);
}

export function authorityKey(masterKey: Uint8Array): Buffer {
  return derive(masterKey, "authority");
}

export function masterKeyCheckValue(masterKey: Uint8Array): string {
  return createHash("sha256").update(authorityKey(masterKey)).digest("hex");
}

export function authorityKeyMatches(authority: Uint8Array, checkValue: string): boolean {
  if (authority.length !== 32 || !/^[0-9a-f]{64}$/.test(checkValue)) return false;
  const expected = createHash("sha256").update(authority).digest();
  return timingSafeEqual(expected, Buffer.from(checkValue, "hex"));
}

export function masterKeyMatches(masterKey: Uint8Array, checkValue: string): boolean {
  return authorityKeyMatches(authorityKey(masterKey), checkValue);
}

/** N runs from 1 to 0xffffffff: what a version 2 archive frame's four-byte field can name. */
export function backupKey(masterKey: Uint8Array, n: number): Buffer {
  if (!Number.isInteger(n) || n < 1 || n > LARGEST_BACKUP_KEY_NUMBER) {
    throw new AppError("master_key.derivation_input_invalid", { input: "backup_key_number" });
  }
  return derive(masterKey, `backup-key.${String(n)}`);
}

export function diskRoot(masterKey: Uint8Array): Buffer {
  return derive(masterKey, "disk-root");
}

export function diskKeyFromRoot(root: Uint8Array, boxId: string): Buffer {
  return Buffer.from(hkdfSync("sha256", root, "", `disk.${boxId}`, 32));
}

export function diskKey(masterKey: Uint8Array, boxId: string): Buffer {
  const root = diskRoot(masterKey);
  try {
    return diskKeyFromRoot(root, boxId);
  } finally {
    root.fill(0);
  }
}

/** The sealing pair's public half as SPKI DER. The private half is never returned. */
export function sealingPublicKey(masterKey: Uint8Array): SealingPublicKey {
  return createPublicKey(sealingPrivateKey(masterKey)).export({
    format: "der",
    type: "spki",
  }) as SealingPublicKey;
}

export function masterKeyId(publicKey: Uint8Array): Buffer {
  return createHash("sha256").update(publicKey).digest().subarray(0, 8);
}

export function masterKeyName(publicKey: Uint8Array, day: string): string {
  return masterKeyNameOf(masterKeyId(publicKey), day);
}

/** `YYYY-MM-DD · XXXX`: the day given, then the first 4 of the 13 symbols that print the id. */
export function masterKeyNameOf(id: Uint8Array, day: string): string {
  if (!isCalendarDate(day)) {
    throw new AppError("master_key.name_day_invalid", {});
  }
  return `${day} · ${keySymbols(id).slice(0, 4)}`;
}

/** The day a master key's name begins with: `YYYY-MM-DD · XXXX`. */
export function masterKeyDayOf(name: string): string {
  const day = name.slice(0, 10);
  if (!isCalendarDate(day)) {
    throw new AppError("master_key.name_day_invalid", {});
  }
  return day;
}
