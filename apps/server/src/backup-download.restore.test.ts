import { recordSale } from "@waitron/core";
import { invoiceSeries, openVenueDatabase, sales, withTransaction } from "@waitron/db";
import { VerifactuBackend } from "@waitron/fiscal-verifactu/src/backend.js";
import {
  saleInput,
  steadyClock,
  storedRecord,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { decodeMasterKeyCode, seriesId } from "@waitron/shared";
import * as store from "@waitron/store";
import { and, eq, isNull, sql } from "drizzle-orm";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { agreeInternet, clock, host, key, node, root, suite } from "../test/hour-recovery-host.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { createBackupDownload } from "./backup-download.js";
import { createStagingTurn } from "./backup-staging-turn.js";
import { BackupSupervisor } from "./backup-supervisor.js";
import { formatEnvFile } from "./env-file.js";
import { ALL_MODULES } from "./modules.js";
import { previewRecoveryArchive } from "./recovery-backup-preview.js";
import { createSelectedRecoveryPreparation } from "./recovery-preparation.js";
import { restoreFromArtifactFile } from "./restore.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { backupKeyEnv, heldBackupKey } from "./testing/backup-key.js";
import { TRADING_BOOT_KEY_ENV } from "./testing/boot-trading-fixture.js";
import { recoverySelectPastWaits } from "./testing/hour-test-clock.js";
import { WRONG_MASTER_KEY } from "./testing/master-key.js";

afterEach(() => vi.restoreAllMocks());

async function sell() {
  const [standard] = await suite.db
    .select({ id: invoiceSeries.id })
    .from(invoiceSeries)
    .where(and(eq(invoiceSeries.purpose, "standard"), isNull(invoiceSeries.retiredAt)));
  const saleClock = {
    ...steadyClock,
    now: () => ({ ...steadyClock.now(), instant: new Date(clock.wall()) }),
  };
  const backend = new VerifactuBackend({
    db: suite.db,
    clock: saleClock,
    environment: "preproduction",
    deploymentEnvironment: "preproduction",
  });
  return withTransaction(suite.db, (tx) =>
    recordSale(
      tx,
      backend,
      saleInput({ nodeId: node.nodeId, seriesId: seriesId(standard!.id), clock: saleClock }),
    ),
  );
}

it("saves a sale while the copy runs, and restores with the master key and no other", async () => {
  const f = await host();
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  const source = join(root, "source-state");
  for (const file of RECOVERY_FILES) {
    await mkdir(dirname(join(source, file)), { recursive: true });
    const value =
      file === "secrets.env"
        ? formatEnvFile(TRADING_BOOT_KEY_ENV)
        : file === "trading.env"
          ? formatEnvFile({ WAITRON_NODE_ID: node.nodeId, WAITRON_ENV: "preproduction" })
          : "Synthetic recovery fixture";
    await writeFile(join(source, file), value);
  }
  const held = heldBackupKey(decodeMasterKeyCode(key.secret));
  const supervisor = new BackupSupervisor({
    buildConfig: async () => undefined,
    readSingletonRole: () => "primary",
    venueDir: dirname(suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file),
    modules: ALL_MODULES,
    environment: "preproduction",
    stateDir: source,
    nodeId: node.nodeId,
    jitterSeed: "download",
    readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
    log: () => {},
    stagingTurn: createStagingTurn(),
  });
  onTestFinished(() => supervisor.stop());
  const download = await createBackupDownload({
    supervisor,
    db: suite.db,
    nodeId: node.nodeId,
    stateDir: source,
    readBoxEnv: async () => backupKeyEnv(held),
    now: () => new Date(),
    changed: () => {},
    wake: () => {},
    log: () => {},
  });
  const before = await sell();
  let during: Awaited<ReturnType<typeof sell>> | undefined;
  const realCopy = store.archiveInWorker;
  // The copy counts as running until it returns, and it returns only after the sale is saved.
  vi.spyOn(store, "archiveInWorker").mockImplementation(async (...copy) => {
    await realCopy(...copy);
    during = await sell();
  });
  download.start("00000000-0000-4000-8000-000000000051");
  await download.job().pass({ now: new Date(), signal: new AbortController().signal });
  expect(await storedRecord(suite.db, during!.fiscal.recordId)).toBeDefined();
  const view = download.view();
  if (view.status !== "ready") throw new Error(`not ready: ${JSON.stringify(view)}`);

  const saved = (await download.open(view.id))!;
  const artifactPath = join(root, saved.name);
  await writeFile(artifactPath, await saved.handle.readFile());
  await saved.handle.close();
  const restore = {
    ...f.roots,
    artifactPath,
    recoveryKey: held.key,
    masterKey: key.secret,
    stagingDir: join(root, "restore-staging"),
    migrationsRoot: null,
    modules: ALL_MODULES,
    environment: "preproduction" as const,
    log: () => {},
  };
  await expect(
    previewRecoveryArchive({
      ...restore,
      recoveryKey: heldBackupKey(decodeMasterKeyCode(WRONG_MASTER_KEY)).key,
      masterKey: WRONG_MASTER_KEY,
    }),
  ).rejects.toMatchObject({ code: "recovery.passphrase_invalid" });
  const selected = await previewRecoveryArchive(restore);
  const { readRecoveryFacts: omitted, ...options } = f.options;
  void omitted;
  const recovery = createSelectedRecoveryPreparation({
    ...options,
    ...restore,
    selected,
    binding: { ...options.binding, sourceId: selected.sourceId },
    readIsolation: async () => ({
      oldMachineAbsent: false,
      oldMachineOffline: true,
      noParallelRecovery: true,
    }),
  });
  agreeInternet();
  const prepared = (await recoverySelectPastWaits(clock, recovery, { onBox: false })) as {
    input: unknown;
  };
  await restoreFromArtifactFile({
    ...restore,
    modules: recovery.modules,
    withModuleOperations: recovery.runner(prepared.input),
  });
  const restored = await openVenueDatabase(f.roots.venueDir);
  onTestFinished(() => restored.close());
  const ids = (await restored.venue.select({ id: sales.id }).from(sales)).map(({ id }) => id);
  expect(ids).toContain(before.saleId);
  expect(ids).not.toContain(during!.saleId);
});
