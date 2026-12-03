import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileDurable } from "@waitron/provisioning";
import { errnoOf } from "./errno.js";
import { reachDisk } from "./sync-path.js";

export interface CloudHandoverKeys {
  successorCloudPublicKey: string;
  successorTunnelPublicKey: string;
}

export function readCloudHandoverKeys(value: unknown): CloudHandoverKeys | undefined {
  if (value === null || typeof value !== "object") return;
  const { successorCloudPublicKey, successorTunnelPublicKey } = value as Partial<CloudHandoverKeys>;
  if (typeof successorCloudPublicKey !== "string" || typeof successorTunnelPublicKey !== "string")
    return;
  const wireguard = Buffer.from(successorTunnelPublicKey, "base64");
  if (wireguard.length !== 32 || wireguard.toString("base64") !== successorTunnelPublicKey) return;
  try {
    const key = createPublicKey({
      key: Buffer.from(successorCloudPublicKey, "base64url"),
      format: "der",
      type: "spki",
    });
    if (
      key.asymmetricKeyType !== "ed25519" ||
      key.export({ format: "der", type: "spki" }).toString("base64url") !== successorCloudPublicKey
    )
      return;
    return { successorCloudPublicKey, successorTunnelPublicKey };
  } catch {
    return;
  }
}

function encodePrivateKey(key: KeyObject): string {
  return key.export({ format: "der", type: "pkcs8" }).toString("base64url");
}

function publicKey(encoded: string, type: "ed25519" | "x25519"): Buffer {
  const key = createPrivateKey({
    key: Buffer.from(encoded, "base64url"),
    format: "der",
    type: "pkcs8",
  });
  if (key.asymmetricKeyType !== type) throw new Error("Invalid saved handover key");
  return createPublicKey(key).export({ format: "der", type: "spki" });
}

export async function keepCloudHandoverKeys(operationDir: string): Promise<CloudHandoverKeys> {
  const path = join(operationDir, "cloud-keys.json");
  if (
    !(await lstat(path).catch((error: unknown) => {
      if (errnoOf(error) !== "ENOENT") throw error;
    }))
  ) {
    const keys = {
      cloudPrivateKey: encodePrivateKey(generateKeyPairSync("ed25519").privateKey),
      tunnelPrivateKey: encodePrivateKey(generateKeyPairSync("x25519").privateKey),
    };
    // The destination duty accepts one copy at a time under the venue lock. An unpublished
    // staging file can be replaced because no acceptance has used its keys.
    await writeFileDurable(path, JSON.stringify(keys), 0o600);
  }
  const info = await lstat(path);
  if (!info.isFile() || info.size > 4096 || (info.mode & 0o077) !== 0)
    throw new Error("Invalid saved handover keys");
  const keys = JSON.parse(await readFile(path, "utf8"));
  await reachDisk(operationDir);
  return {
    successorCloudPublicKey: publicKey(keys.cloudPrivateKey, "ed25519").toString("base64url"),
    successorTunnelPublicKey: publicKey(keys.tunnelPrivateKey, "x25519")
      .subarray(-32)
      .toString("base64"),
  };
}
