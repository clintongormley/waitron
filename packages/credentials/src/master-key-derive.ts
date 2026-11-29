import { createPrivateKey, hkdfSync, type KeyObject } from "node:crypto";
import { AppError } from "@waitron/shared";
import "./errors.js";

export const MASTER_KEY_BYTES = 16;
const SALT = Buffer.from("waitron.master-key.v1", "ascii");
const X25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");

export function derive(masterKey: Uint8Array, info: string): Buffer {
  if (masterKey.length !== MASTER_KEY_BYTES) {
    throw new AppError("master_key.code_invalid", {});
  }
  return Buffer.from(hkdfSync("sha256", masterKey, SALT, Buffer.from(info, "ascii"), 32));
}

/** Kept out of `master-key.ts` and the package's entry so nothing outside the package holds it. */
export function sealingPrivateKey(masterKey: Uint8Array): KeyObject {
  return createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, derive(masterKey, "seal.x25519")]),
    format: "der",
    type: "pkcs8",
  });
}
