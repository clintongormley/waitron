import { appendFileSync, mkdtempSync } from "node:fs";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { openVenueDatabase, readDeploymentEnvironment } from "@waitron/db";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { appliedSchemaVersion, manifestSets } from "@waitron/migrations";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { seedModuleSettings } from "../test/module-settings.js";
import { verifyBackupArtifact } from "./backup-verification-entry.js";
import type { BackupVerificationTarget } from "./backup-verification-protocol.js";
import * as targetRuntime from "./backup-verification-target.js";
import { createCloudRecoveryClient } from "./cloud-recovery.js";
import { ALL_MODULES } from "./modules.js";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import {
  runStagedRestore,
  stageRestoreRequest,
  validateArchiveForStaging,
  type ArchiveFileRestoreRequest,
} from "./restore-request.js";
import { useBackupVerificationFixture } from "./testing/backup-verification-fixture.js";
import { createFakeTimersHourClock, recoverySelectPastWaits } from "./testing/hour-test-clock.js";
import { fixturePasswordHash } from "./testing/known-secret-hashes.js";
import { migrationsRootWith } from "./testing/migrations-ahead.js";
import { HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";

vi.mock("./backup-verification-target.js", { spy: true });
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));

const CLOUD_KEY = "synthetic-cloud-grant-key";
const WORKFORCE_ES = manifestSets().find((set) => set.name === "workforce-es")!;

const scratch = mkdtempSync(join(tmpdir(), "older-checker-"));
/** Today's migrations with one more in the workforce-es module. */
const laterRoot = migrationsRootWith(join(scratch, "later"), {
  [WORKFORCE_ES.name]: [{ tag: "9999_later_step", sql: "CREATE TABLE `later_step` (`id` text);" }],
});
/** Today's migrations with other bytes in the workforce-es module's first one. */
const changedRoot = migrationsRootWith(join(scratch, "changed"), {});
appendFileSync(join(changedRoot, WORKFORCE_ES.name, "0000_baseline.sql"), "\n");
afterAll(() => rm(scratch, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

const today = useBackupVerificationFixture();
const changed = useBackupVerificationFixture(changedRoot);

const boxDescription = (migrationsRoot: string | null) =>
  targetRuntime.buildBackupVerificationTarget({
    modules: ALL_MODULES,
    migrationsRoot,
    runtime: { release: "box", revision: "d".repeat(40), fingerprint: "e".repeat(64) },
  });
const moduleNumber = (target: BackupVerificationTarget) =>
  target.modules.find((module) => module.name === WORKFORCE_ES.name)!.schema;

/** A Cloud copy of the fixture's venue that the fixture's own real checker passed. */
async function checkedCopy({ create }: typeof today) {
  const f = await create();
  await seedPersons(f.db, {
    displayName: "Copied administrator",
    role: "admin",
    passwordHash: fixturePasswordHash("fixture-only-password"),
  });
  await seedModuleSettings(f.db, { "fiscal-none": false });
  await f.captureToCloud(CLOUD_KEY);
  const result = await verifyBackupArtifact(f.request, f.deps);
  expect(result).toMatchObject({ status: "passed", reason: "none" });
  const verification = {
    protocol: result.protocol,
    target: f.request.target,
    policyDigest: result.policyDigest,
    requestDigest: result.requestDigest,
    archiveSha256: result.measuredArchive!.sha256,
    archiveBytes: result.measuredArchive!.bytes,
    pointId: f.request.pointId,
  };
  return { file: f.deps.artifactPath, request: f.request, verification };
}

/** An empty box, `box`, whose Cloud offers `copy`. */
async function emptyBox(
  { file, request, verification }: Awaited<ReturnType<typeof checkedCopy>>,
  box: BackupVerificationTarget,
  migrationsRoot: string | null,
  environment: "production" | "copy" = "production",
) {
  vi.mocked(targetRuntime.currentBackupVerificationTarget).mockReturnValue(box);
  const stateDir = await mkdtemp(join(scratch, "state-"));
  const venueDir = join(stateDir, "venue");
  const { pointId, venueId } = request;
  const point = {
    id: pointId,
    venueId,
    capturedAt: request.capturedAt,
    modules: request.archive.modules,
    digest: verification.archiveSha256,
    size: verification.archiveBytes,
    objectKey: `snapshots/${pointId}`,
    verification: "verified",
    kind: "snapshot",
    deleting: false,
    deletedAt: null,
  };
  const timeServiceSynchronised = async () => true;
  const later = new Date(Date.now() + 60 * 60_000).toISOString();
  const client = createCloudRecoveryClient({
    stateDir,
    origin: "https://cloud.example.test",
    environment,
    snapshotProtocol: 2,
    target: () => box,
    download: (_grant, path) => copyFile(file, path),
    fetch: (async (url, init) => {
      const action = String(url).split("/").at(-1)!;
      const { payload } = JSON.parse(String(init?.body)) as { payload: string };
      const requestId = (JSON.parse(Buffer.from(payload, "base64url").toString()) as unknown[])[2];
      if (action === "start" || action === "status")
        return Response.json({
          version: 2,
          requestId,
          state: action === "start" ? "awaiting_owner" : "approved",
          operationId: action === "start" ? null : requestId,
          expiresAt: later,
        });
      return Response.json({
        version: 2,
        point,
        verification,
        operationExpiresAt: later,
        ...(action === "read"
          ? {
              location: { endpoint: "https://store.example.test", bucket: "b", region: "local" },
              credentials: { accessKeyId: "a", secretAccessKey: "s", sessionToken: "t" },
              recoveryKey: CLOUD_KEY,
              expiresAt: later,
            }
          : {}),
      });
    }) as typeof fetch,
  });
  return {
    venueDir,
    record: join(stateDir, "flows/restore/record.json"),
    choose: async () => {
      await client.start();
      return client.select(pointId, venueId);
    },
    /** The restore's new installation, chosen on the setup page from the copy Cloud offers. */
    newInstallation: async () => {
      vi.useFakeTimers({ toFake: ["Date", "performance"], now: Date.now() });
      const prepare = createSetupRecoveryPreparation({
        stateDir,
        venueDir,
        stagingDir: join(stateDir, "interactive"),
        migrationsRoot,
        modules: ALL_MODULES,
        coordinator: createFirstSetupCoordinator(),
        cloudRecovery: client,
        timeServiceSynchronised,
        bucket: {
          litestreamBin: "/unused",
          now: () => new Date(),
          log: () => {},
          restoreGeneration: async () => {},
        },
      });
      const sourceId = verification.archiveSha256;
      const preparation = {
        binding: {
          module: "fiscal-verifactu",
          action: "restore" as const,
          eventId: "older-checker",
          sourceId,
          targetNodeId: request.sourceNodeId,
        },
        context: { selectedSourceId: sourceId, oldBoxGone: true, soleRecovery: true },
        nodeRecoverySecret: HELD_MASTER_KEY_TEXT,
      };
      const source = { kind: "cloud" as const, pointId, masterKey: HELD_MASTER_KEY_TEXT };
      const selected = (await recoverySelectPastWaits(
        createFakeTimersHourClock(),
        {
          prepare: (proposal, device) =>
            prepare(source, { ...preparation, proposal }, undefined, device),
        },
        { onBox: false },
      )) as { input: unknown };
      return {
        recoveryOperation: { binding: preparation.binding, input: selected.input },
        nodeRecoverySecret: HELD_MASTER_KEY_TEXT,
        recoveryContext: preparation.context,
      };
    },
    stage: (operation: Partial<ArchiveFileRestoreRequest> = {}) =>
      client.restore(
        (request) =>
          stageRestoreRequest(
            stateDir,
            { ...request, masterKey: HELD_MASTER_KEY_TEXT, ...operation },
            (candidate, authority) =>
              validateArchiveForStaging(
                candidate,
                {
                  stateDir,
                  migrationsRoot,
                  modules: ALL_MODULES,
                  oldBoxGone: true,
                  now: () => new Date(),
                },
                authority,
              ),
          ),
        pointId,
      ),
    restart: () =>
      runStagedRestore({
        stateDir,
        venueDir,
        migrationsRoot,
        log: () => {},
        timeServiceSynchronised,
        readEnvironment: async (fallback) =>
          environment === "copy" ? (fallback ?? "preproduction") : environment,
      }),
  };
}

it("places a checked Live archive on a blank box with no configured environment", async () => {
  const cloud = await emptyBox(await checkedCopy(today), boxDescription(null), null, "copy");
  await cloud.choose();
  await cloud.stage(await cloud.newInstallation());
  expect(await cloud.restart()).toBe(true);
  const store = await openVenueDatabase(cloud.venueDir);
  try {
    expect(await readDeploymentEnvironment(store.venue)).toBe("production");
  } finally {
    await store.close();
  }
});

it.each([
  ["from another release with the same migrations", null, 0],
  ["one workforce-es migration behind", laterRoot, 1],
])(
  "restores a copy passed by a checker %s",
  async (_label, root, ahead) => {
    const copy = await checkedCopy(today);
    const box = boxDescription(root);
    expect(box.digest).not.toBe(copy.request.target.digest);
    expect(moduleNumber(box)).toBe(moduleNumber(copy.request.target) + ahead);
    const cloud = await emptyBox(copy, box, root);

    await cloud.choose();
    await cloud.stage(await cloud.newInstallation());
    await cloud.restart();

    const store = await openVenueDatabase(cloud.venueDir);
    try {
      const { rows } = await store.venue.execute(
        sql`select legal_name, (select count(*) from verifactu_records) as records,
        (select count(*) from sqlite_schema where name = 'later_step') as later from taxpayer`,
      );
      expect(rows).toEqual([{ legal_name: "Fixture restaurant", records: 4, later: ahead }]);
      expect(await appliedSchemaVersion(store, WORKFORCE_ES)).toBe(moduleNumber(box));
    } finally {
      await store.close();
    }
  },
  120_000,
);

it("refuses a copy whose migration was changed, at the choice under the same number and at staging under a higher one", async () => {
  const copy = await checkedCopy(changed);

  const same = await emptyBox(copy, boxDescription(null), null);
  await expect(same.choose()).rejects.toMatchObject({ code: "cloud.unavailable" });

  const higher = await emptyBox(copy, boxDescription(laterRoot), laterRoot);
  await higher.choose();
  await expect(higher.stage()).rejects.toMatchObject({
    code: "provisioning.database_ahead",
    params: { set: "workforce-es" },
  });
  await expect(readFile(higher.record)).rejects.toMatchObject({ code: "ENOENT" });
}, 120_000);
