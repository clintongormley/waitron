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
