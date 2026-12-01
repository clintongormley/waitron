import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ALL_MODULES } from "@waitron/composition";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPassword, hashPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { VenueRequest } from "@waitron/provisioning";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { establishNodeSigningKey, loadKeyRing, sealingPublicKey } from "@waitron/credentials";
import {
  buildBackupVerificationTarget,
  verifyBackupArtifact,
} from "./backup-verification-entry.js";
import type { BackupVerificationRequest } from "./backup-verification-protocol.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { parseEnvFile } from "./env-file.js";
import { mintMasterKey } from "./testing/master-key.js";
import { HELD_MASTER_KEY } from "./testing/recovery-key.js";
import { seedInstalledDemo } from "./demo-seed.js";
import { provisionVenue, venueModuleConfig } from "./provision.js";
import { createSealedStateRefresher } from "./sealed-state.js";
import { runCloudArchive } from "./testing/cloud-archive.js";
import { writeTradingEnv } from "./trading-config.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("verifies a captured Demo backup with practice sales and no fiscal signing certificate", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-demo-verification-"));
  try {
    const environment = "preproduction" as const;
    const venue: VenueRequest = {
      country: "ES",
      taxId: "73000001W",
      legalName: "Demo Venue SL",
      name: "Demo Venue",
      fiscalTerritory: "ES-common",
      invoiceLocales: ["es-ES"],
      addressLine1: "1 Main Street",
      addressLine2: null,
      postalCode: "28013",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
      seriesCode: "A",
      correctiveSeriesCode: "R",
      admin: {
        displayName: "Demo manager",
        pinHash: hashPin("1234"),
        passwordHash: hashPassword("Local integration password"),
        email: "manager@example.test",
      },
    };
    const provisioned = await provisionVenue(
      {
        ownerDb: suite.db,
        moduleConfig: venueModuleConfig({ overrides: new Map() }, "ES-common"),
        database: "venue",
        stateDir,
      },
      {
        environment,
        initialAllocation: { kind: "throwaway", hostEnvironment: environment },
        venue,
      },
    );
    await seedInstalledDemo(suite.db, provisioned, venue);
    expect(suite.db.all(sql`select 1 from verifactu_records limit 1`)).toHaveLength(1);
    const { nodeId } = provisioned;
    const now = () => new Date();
    await ensureBoxSecrets({ stateDir, hostnames: ["localhost"], now, listIpv4: () => [] });
    await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
    await establishNodeSigningKey(
      suite.db,
      suite.node,
      loadKeyRing(parseEnvFile(await readFile(join(stateDir, "secrets.env"), "utf8"))),
      nodeId,
    );
    await writeTradingEnv(stateDir, {
      nodeId,
      environment,
      developmentMode: true,
      onboardingIntent: "demo",
    });
    await writeFile(
      join(stateDir, "backup.env"),
      "WAITRON_BACKUP_RECOVERY_KEY=synthetic-box-backup-key\n",
      { mode: 0o600 },
    );
    const capture = { db: suite.db, node: suite.node, modules: ALL_MODULES, environment, stateDir };
    const refresher = createSealedStateRefresher({
      ...capture,
      nodeId,
      resolvers: {},
      readSealingKey: async () => sealingPublicKey(HELD_MASTER_KEY),
      now,
      log: () => {},
      status: { failedSince: null, errorCode: null },
    });
    expect(await refresher.refresh()).toBe("sealed");

    const artifactPath = join(stateDir, "input.enc");
    const scratchRoot = join(stateDir, "verification-scratch");
    await mkdir(scratchRoot);
    const targetDeps = {
      modules: ALL_MODULES,
      migrationsRoot: null,
      runtime: { release: "demo-test", revision: "a".repeat(40), fingerprint: "b".repeat(64) },
    };
    const signal = AbortSignal.timeout(60_000);
    let input: { request: BackupVerificationRequest; secret: string } | undefined;
    await runCloudArchive(
      { ...capture, sourceNodeId: nodeId },
      "synthetic-cloud-grant-key",
      now(),
      signal,
      async (grant, file, metadata) => {
        await copyFile(file, artifactPath);
        const request: BackupVerificationRequest = {
          protocol: "backup-data-restore/v1",
          captureId: grant.id,
          pointId: grant.id,
          venueId: grant.venueId,
          sourceInstallationId: grant.installationId,
          sourceNodeId: metadata.sourceNodeId,
          capturedAt: metadata.capturedAt,
          archive: {
            sha256: metadata.digest,
            bytes: metadata.size,
            manifestVersion: 1,
            environment,
            modules: metadata.modules,
          },
          backupKey: { version: grant.keyVersion, reference: "demo-test-key" },
          target: buildBackupVerificationTarget(targetDeps),
          verifierImage: "registry.example/waitron@sha256:" + "d".repeat(64),
          attempt: {
            jobId: "demo-test-job",
            number: 1,
            claimId: "demo-test-claim",
            controllerScope: "demo-test-controller",
            childToken: "demo-test-child",
            deadline: new Date(Date.now() + 60_000).toISOString(),
          },
        };
        input = { request, secret: grant.recoveryKey };
      },
    );
    expect(input).toBeDefined();
    const { request, secret } = input!;
    const result = await verifyBackupArtifact(request, {
      ...targetDeps,
      artifactPath,
      scratchRoot,
      recoveryKey: { ...request.backupKey, secret },
      signal,
      now,
    });
    expect(await readdir(scratchRoot)).toEqual([]);
    expect(result).toMatchObject({ status: "passed", reason: "none", activation: "not_attempted" });
    expect(result.modules).toHaveLength(request.target.modules.length);
    expect(result.modules.every((module) => module.status === "passed")).toBe(true);
    expect(
      result.modules.find((module) => module.name === "fiscal-verifactu")?.checks,
    ).toContainEqual({
      code: "history",
      status: "passed",
    });
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});
