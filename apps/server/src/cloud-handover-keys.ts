import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { writeFileDurable } from "@waitron/provisioning";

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

export interface CloudHandoverTarget {
  sourceInstallationId: string;
  successorTunnelPublicKey: string;
  /** Present only when the former box had access from outside off. */
  remoteAccess?: false;
}

export function newCloudHandoverKeys() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    cloudPrivateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
    successorCloudPublicKey: publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64url"),
  };
}

export async function keepCloudHandoverKeys(
  operationDir: string,
  target: CloudHandoverTarget,
): Promise<CloudHandoverKeys> {
  const { cloudPrivateKey, successorCloudPublicKey } = newCloudHandoverKeys();
  // Only the serial acceptance step can replace this file. A recorded acceptance reuses its bytes.
  await writeFileDurable(
    join(operationDir, "cloud-keys.json"),
    JSON.stringify({ ...target, cloudPrivateKey }),
    0o600,
  );
  return {
    successorCloudPublicKey,
    successorTunnelPublicKey: target.successorTunnelPublicKey,
  };
}
