import { createPrivateKey, createPublicKey, generateKeyPairSync } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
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

export async function keepCloudHandoverKeys(operationDir: string): Promise<CloudHandoverKeys> {
  const path = join(operationDir, "cloud-keys.json");
  try {
    await lstat(path);
  } catch (error) {
    if (errnoOf(error) !== "ENOENT") throw error;
    const cloud = generateKeyPairSync("ed25519"),
      tunnel = generateKeyPairSync("x25519");
    const candidate = {
      cloudPrivateKey: cloud.privateKey
        .export({ format: "der", type: "pkcs8" })
        .toString("base64url"),
      tunnelPrivateKey: tunnel.privateKey
        .export({ format: "der", type: "pkcs8" })
        .toString("base64url"),
      successorCloudPublicKey: cloud.publicKey
        .export({ format: "der", type: "spki" })
        .toString("base64url"),
      successorTunnelPublicKey: tunnel.publicKey
        .export({ format: "der", type: "spki" })
        .subarray(-32)
        .toString("base64"),
    };
    await writeFileDurable(path, JSON.stringify(candidate), 0o600, { overwrite: false }).catch(
      (failure: unknown) => {
        if (errnoOf(failure) !== "EEXIST") throw failure;
      },
    );
  }
  const info = await lstat(path);
  if (!info.isFile() || info.size > 4096 || (info.mode & 0o077) !== 0)
    throw new Error("Invalid saved handover keys");
  const candidate = JSON.parse(await readFile(path, "utf8"));
  const keys = readCloudHandoverKeys(candidate);
  const derive = (privateKey: string) =>
    createPublicKey(
      createPrivateKey({
        key: Buffer.from(privateKey, "base64url"),
        format: "der",
        type: "pkcs8",
      }),
    ).export({ format: "der", type: "spki" });
  if (
    !keys ||
    derive(candidate.cloudPrivateKey).toString("base64url") !== keys.successorCloudPublicKey ||
    derive(candidate.tunnelPrivateKey).subarray(-32).toString("base64") !==
      keys.successorTunnelPublicKey
  ) {
    throw new Error("Invalid saved handover keys");
  }
  await reachDisk(dirname(path));
  return keys;
}
