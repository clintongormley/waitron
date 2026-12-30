import { openingKeyFor } from "../backup-file-key.js";
import { encryptArtifactUnderBackupKey } from "../artifact-cipher.js";
import { backupKeyFrameInput } from "../backup-key-record.js";
import type { BackupKeyRecord } from "../backup-env-writer.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { allocationRows } from "@waitron/fiscal-verifactu/test/allocation-rows.js";
import { advanceSeriesTo, seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { seedModuleSettings } from "../../test/module-settings.js";
import { sealFixtureArtifact } from "../../test/fixture-salt.js";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";
import {
  invoiceSeries,
  openVenueDatabase,
  stampDeployment,
  withTransaction,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
import {
  withOperationAuthority,
  type OperationBinding,
  type ProvisionedNode,
} from "@waitron/module";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { createHourPreparation } from "@waitron/fiscal-verifactu/src/hour-preparation.js";
import { compareHourClocks } from "@waitron/fiscal-verifactu/src/hour-clock.js";
import { activatePreparedModuleAllocation } from "@waitron/fiscal-verifactu/src/allocation-preparation.js";
import { verifactuIdentities } from "@waitron/fiscal-verifactu";
import { seedTaxpayers, TAXPAYER_A } from "@waitron/fiscal-verifactu/test/fixtures.js";
import { mintMasterKey } from "./master-key.js";
import { ALL_MODULES } from "../modules.js";
import { buildManifest } from "../backup-manifest.js";
import { packSealedArchive, stageArchiveFixture } from "./master-key-archive.js";
import { decodeMasterKeyCode } from "@waitron/shared";
import { previewRecoveryArchive } from "../recovery-backup-preview.js";
import { recoveryStreamSourceId } from "../recovery-source.js";
import { createSelectedRecoveryPreparation } from "../recovery-preparation.js";
import { runStagedRestore, stageRestoreRequest } from "../restore-request.js";
import { restoreFromArtifact } from "../restore.js";
import { writeStreamRestore } from "../restore-stream.js";
import { nodeDumpEntry } from "./node-copy.js";
import {
  createFakeTimersHourClock,
  recoverySelectPastWaits,
  selectPastWaits,
  type HourTestClock,
} from "./hour-test-clock.js";
import { SERIES_BASES } from "@waitron/db/testing/series-bases.js";

vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
// A `vi.fn`, so a suite can hand one case the real observer, which asks the time-service reader.
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: vi.fn(async () => ({
    source: "internet",
    result: "usable",
    instantMs: Date.now(),
    uncertaintyMs: 0,
    wallStartedMs: Date.now(),
    wallFinishedMs: Date.now(),
    monotonicStartedMs: performance.now(),
    monotonicFinishedMs: performance.now(),
  })),
}));
export async function stagedHourRestore(
  { db, node: nodeDb }: { db: Database; node: NodeDatabase },
  kind: "archive" | "stream",
  eventId: string,
  seams: {
    clock?: HourTestClock;
    /** Defaults to a browser on another device. */
    requestFromBox?: () => boolean;
    interactive?: boolean;
    /** The invoice codes the backed-up box was set up with. */
    bases?: typeof SERIES_BASES;
    published?: {
      backup: BackupKeyRecord;
      node: ProvisionedNode;
      key: Awaited<ReturnType<typeof mintMasterKey>>;
    };
  } = {},
) {
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime(new Date("2026-10-16T11:40:00Z"));
  const clock = seams.clock ?? createFakeTimersHourClock();
  const client = { onBox: (seams.requestFromBox ?? (() => false))() };
  /** A clock of the suite's own keeps the faked `Date` beside it; the default one already is. */
  const follow = () => {
    if (clock.wall() !== Date.now()) vi.setSystemTime(clock.wall());
  };
  follow();
  const root = await mkdtemp(join(tmpdir(), "live-hour-restore-"));
  const roots = { stateDir: join(root, "state"), venueDir: join(root, "venue") };
  await mkdir(roots.stateDir);
  await mkdir(roots.venueDir);
  const cleanup = async () => {
    vi.useRealTimers();
    await rm(root, { recursive: true, force: true });
  };
  async function seedSource() {
    await seedTaxpayers(db);
    await stampDeployment(db, "preproduction");
    const key = await mintMasterKey(db);
    await seedPersons(db, {
      displayName: "Backup administrator",
      role: "admin",
      passwordHash: "fixture-admin-hash",
    });
    const node = { nodeId: TAXPAYER_A.nodeId };
    const initial: OperationBinding = {
      module: "fiscal-verifactu",
      action: "setup",
      eventId: "original",
      sourceId: "original",
      targetNodeId: node.nodeId,
    };
    let value: unknown = null;
    const setup = createHourPreparation({
      withState: async (_binding, body) =>
        body({
          get value() {
            return value;
          },
          history: [],
          async replace(next) {
            value = next;
          },
        }),
      monotonicNow: () => clock.monotonic(),
      read: async () => ({
        scope: { taxpayerNif: "89890001K", environment: "preproduction" },
        bases: seams.bases ?? SERIES_BASES,
        contextKey: "first",
        history: [{ reference: "empty", complete: true, records: [] }],
        clock: compareHourClocks(
          ["box", "browser"].map((source) => ({
            source: source as "box" | "browser",
            result: "usable" as const,
            instantMs: clock.wall(),
            uncertaintyMs: 0,
            wallStartedMs: clock.wall(),
            wallFinishedMs: clock.wall(),
            monotonicStartedMs: clock.monotonic(),
            monotonicFinishedMs: clock.monotonic(),
          })),
          Date.parse("2026-10-15T00:00:00Z"),
        ),
      }),
    });
    await withOperationAuthority(initial, "administrator", async (authority) => {
      const selected = await selectPastWaits(clock, () => {
        follow();
        return setup.select({
          binding: initial,
          authority,
          comparisonId: "comparison",
          confirmed: true,
        });
      });
      if (selected.status !== "selected") throw new Error("initial hour not selected");
      await setup.prepare({ binding: initial, authority, input: selected.input }, (prepared) =>
        withTransaction(db, (tx) => activatePreparedModuleAllocation(tx, node, prepared)),
      );
    });
    await advanceSeriesTo(db, node.nodeId, 123);
    await seedModuleSettings(db, { "fiscal-none": false });
    return { key, node };
  }
  try {
    const { key, node } = seams.published ?? (await seedSource());
    clock.set(Date.parse("2026-10-16T12:40:00Z"));
    follow();
    const password = "synthetic archive encryption key";
    const databasePath = join(root, "backup.db");
    const manifest = await buildManifest({
      db,
      node: nodeDb,
      modules: ALL_MODULES,
      environment: "preproduction",
      now: new Date(),
    });
    const entries = [
      await nodeDumpEntry(nodeDb, root),
      { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
      {
        name: "secrets/trading.env",
        bytes: Buffer.from(`WAITRON_NODE_ID=${node.nodeId}\nWAITRON_ENV=preproduction\n`),
      },
      { name: "secrets/node-key.enc", bytes: Buffer.from("synthetic sealed node key") },
      { name: "secrets/cluster-id", bytes: Buffer.from("cluster") },
      {
        name: "secrets/credentials.key",
        bytes: Buffer.from(Buffer.alloc(32, 7).toString("base64")),
      },
    ];
    await db.archiveTo(databasePath);
    const plaintext = packSealedArchive(
      [...entries, { name: "db.dump", bytes: await readFile(databasePath) }],
      decodeMasterKeyCode(key.secret),
    );
    const artifact = seams.published
      ? encryptArtifactUnderBackupKey(plaintext, backupKeyFrameInput(seams.published.backup))
      : sealFixtureArtifact(plaintext, password);
    const encryptionKey = seams.published
      ? await openingKeyFor({ artifact }, key.secret)
      : password;
    const restore = {
      ...roots,
      stagingDir: root,
      migrationsRoot: null,
      modules: ALL_MODULES,
      environment: "preproduction" as const,
      artifact,
      recoveryKey: encryptionKey,
      masterKey: key.secret,
      log: () => {},
    };
    const preview = await previewRecoveryArchive(restore);
    const sourceId =
      kind === "archive" ? preview.sourceId : await recoveryStreamSourceId(databasePath, entries);
    const binding: OperationBinding = {
      module: "fiscal-verifactu",
      action: "restore",
      eventId,
      sourceId,
      targetNodeId: node.nodeId,
    };
    const selected = { ...preview, activationSourceId: sourceId };
    const options = {
      ...roots,
      modules: ALL_MODULES,
      coordinator: createFirstSetupCoordinator(),
      binding,
      node,
      secret: key.secret,
      database: () => db,
      nodeDatabase: () => nodeDb,
      selected,
      testClock: clock,
      readIsolation: async () => ({
        oldMachineAbsent: false,
        oldMachineOffline: true,
        noParallelRecovery: true,
      }),
    };
    const service = createSelectedRecoveryPreparation(options);
    const outcome = (await recoverySelectPastWaits(clock, service, client, follow)) as {
      input: unknown;
    };
    const common = {
      environment: "preproduction" as const,
      recoveryOperation: { binding, input: outcome.input },
      nodeRecoverySecret: key.secret,
      recoveryContext: {
        selectedSourceId: selected.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
    };
    if (seams.interactive !== true) {
      if (kind === "archive")
        await stageArchiveFixture(roots.stateDir, {
          ...common,
          artifact,
          recoveryKey: encryptionKey,
          masterKey: key.secret,
        });
      else
        await stageRestoreRequest(roots.stateDir, {
          ...common,
          kind: "stream",
          databasePath,
          entries,
        });
    }
    const nextEvent = async () => {
      const next = createSelectedRecoveryPreparation({
        ...options,
        binding: { ...binding, eventId: binding.eventId + "-another" },
      });
      return recoverySelectPastWaits(clock, next, client, follow);
    };
    const journalPath = join(roots.stateDir, "module-records/fiscal-verifactu.json");
    const journal = () => readFileSync(journalPath, "utf8");
    const snapshot = async () => {
      const copy = await openVenueDatabase(roots.venueDir);
      try {
        return {
          allocations: await allocationRows(copy.venue),
          registrations: await copy.venue.select().from(verifactuIdentities),
          series: await copy.venue.select(seriesWithNextNumber).from(invoiceSeries),
        };
      } finally {
        await copy.close();
      }
    };
    const seedDestination = async () => {
      await db.archiveTo(join(roots.venueDir, "venue.db"));
      await nodeDb.archiveTo(join(roots.venueDir, "node.db"));
      const copy = await openVenueDatabase(roots.venueDir);
      try {
        await advanceSeriesTo(copy.venue, node.nodeId, 777);
      } finally {
        await copy.close();
      }
      return {
        rows: await snapshot(),
        bytes: await readFile(join(roots.venueDir, "venue.db")),
        nodeBytes: await readFile(join(roots.venueDir, "node.db")),
      };
    };
    const advanceCounters = async () => {
      const copy = await openVenueDatabase(roots.venueDir);
      try {
        await advanceSeriesTo(copy.venue, node.nodeId, 917);
      } finally {
        await copy.close();
      }
    };
    return {
      ...roots,
      root,
      key,
      encryptionKey,
      binding,
      journalPath,
      journal,
      snapshot,
      seedDestination,
      advanceCounters,
      nextEvent,
      cleanup,
      runInteractive: () => {
        const prepared = {
          ...restore,
          modules: service.modules,
          withModuleOperations: service.runner(outcome.input),
        };
        return kind === "archive"
          ? restoreFromArtifact(prepared)
          : writeStreamRestore({ ...prepared, databasePath, entries });
      },
      run: (
        log: Parameters<typeof runStagedRestore>[0]["log"] = () => {},
        extra: Partial<Parameters<typeof runStagedRestore>[0]> = {},
      ) => runStagedRestore({ ...restore, log, ...extra }),
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
