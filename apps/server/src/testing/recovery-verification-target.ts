import { generateKeyPairSync, randomUUID } from "node:crypto";
import type { SavedCloudRecoveryState } from "../cloud-recovery-v2.js";
import {
  backupVerificationTargetDigests,
  type BackupVerificationTarget,
} from "../backup-verification-protocol.js";

export function recoveryVerificationTarget(revision = "e".repeat(40)): BackupVerificationTarget {
  const value = {
    runtime: { release: "2026.10.20", revision, fingerprint: "f".repeat(64) },
    modules: [
      {
        name: "core",
        packageVersion: "1.2.3",
        requires: {},
        schema: 2,
        migrationTable: "__drizzle_migrations_db",
        migrationDigest: "a".repeat(64),
        semanticsVersion: 1,
        policyDigest: "b".repeat(64),
      },
    ],
  };
  return { version: 1, ...value, ...backupVerificationTargetDigests(value) };
}

export function liveState(
  venueId: string,
  sourceNodeId: string,
  pointId: string,
  recoverableAt: string,
): SavedCloudRecoveryState {
  const requestId = randomUUID();
  const keys = generateKeyPairSync("ed25519");
  return {
    version: 2,
    protocol: "backup-data-restore/v1",
    target: recoveryVerificationTarget(),
    live: { venueId, sourceNodeId, recoverableAt },
    requestId,
    pointId,
    code: "12345678",
    environment: "copy",
    origin: "https://cloud.example.test",
    publicKey: keys.publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
    privateKey: keys.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
  };
}
