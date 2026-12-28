import { allocationRows } from "@waitron/fiscal-verifactu/test/allocation-rows.js";
import { WRONG_MASTER_KEY } from "./testing/master-key.js";
import { seriesWithNextNumber, advanceSeriesTo } from "@waitron/db/testing/seed.js";
import {
  external,
  suite,
  node,
  binding,
  root,
  hostDrives,
  stageRequest,
  key,
  archiveHost,
  stageHourFixture,
  bucketCommand,
  agreeInternet,
  interactiveHost,
  clock,
  boot,
} from "../test/hour-recovery-host.js";
import { selectPastWaits } from "./testing/hour-test-clock.js";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { copyFile, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { invoiceSeries, openVenueDatabase } from "@waitron/db";
import { ALL_MODULES } from "@waitron/composition";
import { createFirstSetupCoordinator, readModulePreparationHistory } from "@waitron/provisioning";
import { encodeMinuteIdentity } from "@waitron/fiscal-verifactu/src/hour-identity.js";
import { AppError } from "@waitron/shared";
import { runRestoreHooks, restoreFromArtifact } from "./restore.js";
import {
  createInteractiveRecoveryPreparation,
  createSelectedRecoveryPreparation,
  createSetupRecoveryPreparation,
} from "./recovery-preparation.js";
import { measureDeviceReading, type ModuleOperationHost } from "@waitron/module";
import { buildManifest } from "./backup-manifest.js";
import { decryptArtifact, encryptArtifact } from "./artifact-cipher.js";
import { writeStreamRestore } from "./restore-stream.js";
import { runStagedRestore } from "./restore-request.js";
import { Hono } from "hono";
import { mountSetup } from "./setup-api.js";
import { createHash } from "node:crypto";
import { createCloudRecoveryClient } from "./cloud-recovery.js";
import { receiveRestoreArchive } from "./drive-backup-files.js";

describe("selected-hour admission before archive placement", () => {
  it.each(["archive", "stream"] as const)(
    "the default staged %s restore refuses a wrong master key before replacing the destination",
    async (kind) => {
      const f = await archiveHost(kind);
      const recoveryOperation = { binding: f.options.binding, input: f.outcome.input };
      await stageHourFixture(
        f.roots.stateDir,
        kind === "archive"
          ? {
              artifact: f.restore.artifact,
              recoveryKey: "archive password",
              environment: "preproduction",
              recoveryOperation,
              nodeRecoverySecret: WRONG_MASTER_KEY,
            }
          : {
              kind: "stream",
              databasePath: f.database,
              entries: f.entries,
              environment: "preproduction",
              recoveryOperation,
              nodeRecoverySecret: WRONG_MASTER_KEY,
            },
      );
      await writeFile(join(f.roots.venueDir, "venue.db"), "original destination database");
      await suite.node.archiveTo(join(f.roots.venueDir, "node.db"));
      await writeFile(join(f.roots.stateDir, "trading.env"), "original destination identity");
      await expect(runStagedRestore(f.restore)).rejects.toMatchObject({
        code: "promotion.break_glass_invalid",
      });
      expect(await readFile(join(f.roots.venueDir, "venue.db"), "utf8")).toBe(
        "original destination database",
      );
      expect(await readFile(join(f.roots.stateDir, "trading.env"), "utf8")).toBe(
        "original destination identity",
      );
    },
  );

  it("retains an unstored-credential request after its injected admission refuses", async () => {
    const f = await archiveHost();
    await stageHourFixture(f.roots.stateDir, {
      artifact: f.restore.artifact,
      recoveryKey: "archive password",
      environment: "preproduction",
    });
    const wrong = createSelectedRecoveryPreparation({ ...f.options, secret: WRONG_MASTER_KEY });
    await expect(
      runStagedRestore({ ...f.restore, withModuleOperations: wrong.runner(f.outcome.input) }),
    ).rejects.toMatchObject({ code: "promotion.break_glass_invalid" });
    expect(
      JSON.parse(await readFile(join(f.roots.stateDir, "flows/restore/record.json"), "utf8")),
    ).toHaveProperty("request");
    expect(await readFile(join(f.roots.stateDir, "flows/restore/key"), "utf8")).toBe(
      "archive password",
    );
  });

  it("checks fresh isolation before replacing the destination or its identity", async () => {
    const f = await archiveHost();
    await writeFile(join(f.roots.venueDir, "venue.db"), "original destination database");
    await suite.node.archiveTo(join(f.roots.venueDir, "node.db"));
    await writeFile(join(f.roots.stateDir, "trading.env"), "original destination identity");
    f.isolation.oldMachineOffline = false;
    await expect(
      restoreFromArtifact({
        ...f.restore,
        modules: f.service.modules,
        withModuleOperations: f.service.runner(f.outcome.input),
      }),
    ).rejects.toMatchObject({
      code: "sif.allocation_invalid",
      params: { reason: "old_machine_active" },
    });
    expect(await readFile(join(f.roots.venueDir, "venue.db"), "utf8")).toBe(
      "original destination database",
    );
    expect(await readFile(join(f.roots.stateDir, "trading.env"), "utf8")).toBe(
      "original destination identity",
    );
  });

  it("refuses another encrypted archive with the same database and key before replacement", async () => {
    const f = await archiveHost();
    await writeFile(join(f.roots.venueDir, "venue.db"), "original destination database");
    await suite.node.archiveTo(join(f.roots.venueDir, "node.db"));
    const artifact = encryptArtifact(
      decryptArtifact(f.restore.artifact, "archive password"),
      "archive password",
    );
    await expect(
      restoreFromArtifact({
        ...f.restore,
        artifact,
        modules: f.service.modules,
        withModuleOperations: f.service.runner(f.outcome.input),
      }),
    ).rejects.toMatchObject({ code: "module.operation_invalid" });
    expect(await readFile(join(f.roots.venueDir, "venue.db"), "utf8")).toBe(
      "original destination database",
    );
  });

  it.each(["missing", "refusing"] as const)(
    "refuses a %s module history reader without replacing the surviving database",
    async (kind) => {
      const f = await archiveHost();
      await suite.db.archiveTo(join(f.roots.venueDir, "venue.db"));
      await suite.node.archiveTo(join(f.roots.venueDir, "node.db"));
      const before = await suite.db.select(seriesWithNextNumber).from(invoiceSeries);
      const modules = f.options.modules.map((module) =>
        module.name !== binding.module
          ? module
          : {
              ...module,
              operations: {
                ...module.operations!,
                readRecoveryHistory:
                  kind === "missing"
                    ? undefined
                    : async () => {
                        throw new AppError("sif.allocation_invalid", { reason: "history_invalid" });
                      },
              },
            },
      );
      const service = createSelectedRecoveryPreparation({ ...f.options, modules });
      await expect(
        restoreFromArtifact({
          ...f.restore,
          modules: service.modules,
          withModuleOperations: service.runner(f.outcome.input),
        }),
      ).rejects.toMatchObject(
        kind === "missing"
          ? { code: "module.operation_invalid" }
          : {
              code: "sif.allocation_invalid",
              params: { reason: "history_invalid" },
            },
      );
      const retained = await openVenueDatabase(f.roots.venueDir);
      try {
        expect(await retained.venue.select(seriesWithNextNumber).from(invoiceSeries)).toEqual(
          before,
        );
      } finally {
        await retained.close();
      }
    },
  );

  it("places the selected bucket point and preserves every recovered counter", async () => {
    const f = await archiveHost("stream");
    const original = await suite.db.select(seriesWithNextNumber).from(invoiceSeries);
    await writeStreamRestore({
      ...f.restore,
      databasePath: f.database,
      entries: f.entries,
      modules: f.service.modules,
      withModuleOperations: f.service.runner(f.outcome.input),
    });
    const placed = await openVenueDatabase(f.roots.venueDir);
    try {
      const after = await placed.venue.select(seriesWithNextNumber).from(invoiceSeries);
      for (const row of original)
        expect(after.find((entry) => entry.id === row.id)).toEqual({
          ...row,
          retiredAt: expect.any(Date),
        });
      expect(
        after
          .filter((row) => row.retiredAt === null)
          .map(({ code, nextNumber }) => ({ code, nextNumber })),
      ).toEqual([
        { code: "A-0CNQT", nextNumber: 1 },
        { code: "FF-0CNQT", nextNumber: 1 },
        { code: "R-0CNQT", nextNumber: 1 },
        { code: "RF-0CNQT", nextNumber: 1 },
      ]);
      expect(await allocationRows(placed.venue)).toHaveLength(2);
    } finally {
      await placed.close();
    }
  });

  it("a reconstructed committed recovery refreshes no clocks or hour intent", async () => {
    const f = await archiveHost();
    await restoreFromArtifact({
      ...f.restore,
      withModuleOperations: f.service.runner(f.outcome.input),
    });
    const restored = await openVenueDatabase(f.roots.venueDir);
    try {
      await advanceSeriesTo(restored.venue, node.nodeId, 917);
      const rows = await restored.venue.select(seriesWithNextNumber).from(invoiceSeries);
      const allocations = await allocationRows(restored.venue);
      const journal = await readModulePreparationHistory(f.roots, binding.module);
      vi.setSystemTime(new Date("2026-10-17T14:40:00Z"));
      external.internet.mockClear();
      const reconstructed = createSelectedRecoveryPreparation(f.options);
      await runRestoreHooks({
        db: restored.venue,
        nodeDb: restored.node,
        node,
        modules: ALL_MODULES,
        log: () => {},
        withModuleOperations: reconstructed.runner(f.outcome.input, { refresh: true }),
      });
      expect(external.internet).not.toHaveBeenCalled();
      expect(await restored.venue.select(seriesWithNextNumber).from(invoiceSeries)).toEqual(rows);
      expect(await allocationRows(restored.venue)).toEqual(allocations);
      expect(await readModulePreparationHistory(f.roots, binding.module)).toEqual(journal);
    } finally {
      await restored.close();
    }
  });

  it("refreshes again when the same reconstructed runner retries refused clock admission", async () => {
    const f = await archiveHost();
    boot.id = "after-switch-off";
    const reconstructed = createSelectedRecoveryPreparation(f.options);
    const runner = reconstructed.runner(f.outcome.input, { refresh: true });
    await expect(
      restoreFromArtifact({ ...f.restore, withModuleOperations: runner }),
    ).rejects.toMatchObject({
      code: "sif.allocation_invalid",
      params: { reason: "second_clock_missing" },
    });
    external.internet.mockImplementation(async () => ({
      source: "internet",
      result: "usable",
      instantMs: Date.now(),
      uncertaintyMs: 0,
      wallStartedMs: Date.now(),
      wallFinishedMs: Date.now(),
      monotonicStartedMs: performance.now(),
      monotonicFinishedMs: performance.now(),
    }));
    await restoreFromArtifact({ ...f.restore, withModuleOperations: runner });
    const restored = await openVenueDatabase(f.roots.venueDir);
    try {
      expect(
        (await restored.venue.select(seriesWithNextNumber).from(invoiceSeries))
          .filter((row) => row.retiredAt === null)
          .map((row) => row.code),
      ).toEqual(["A-0CNQT", "FF-0CNQT", "R-0CNQT", "RF-0CNQT"]);
      expect(await allocationRows(restored.venue)).toHaveLength(2);
    } finally {
      await restored.close();
    }
  });

  it("refreshes each new placement admission when a reconstructed runner is reused", async () => {
    const f = await archiveHost();
    external.internet.mockImplementation(async () => ({
      source: "internet",
      result: "usable",
      instantMs: Date.now(),
      uncertaintyMs: 0,
      wallStartedMs: Date.now(),
      wallFinishedMs: Date.now(),
      monotonicStartedMs: performance.now(),
      monotonicFinishedMs: performance.now(),
    }));
    const reconstructed = createSelectedRecoveryPreparation(f.options);
    const runner = reconstructed.runner(f.outcome.input, { refresh: true });
    const context = {
      db: suite.db,
      nodeDb: suite.node,
      node,
      sourceId: f.options.binding.sourceId,
    };
    await runner.checkBeforePlacement!(context);
    vi.advanceTimersByTime(31_000);
    await runner.checkBeforePlacement!(context);
    expect(await allocationRows(suite.db)).toHaveLength(1);
    expect(
      (await suite.db.select(seriesWithNextNumber).from(invoiceSeries)).map(
        (row) => row.nextNumber,
      ),
    ).toEqual([123, 123, 123, 123]);
  });

  it.each(["archive", "stream"] as const)(
    "reconstructs selected-hour preparation for staged %s recovery",
    async (kind) => {
      const f = await archiveHost(kind);
      const credentials = {
        environment: "preproduction" as const,
        recoveryOperation: { binding: f.options.binding, input: f.outcome.input },
        nodeRecoverySecret: key.secret,
        recoveryContext: {
          selectedSourceId: f.options.selected.sourceId,
          oldBoxGone: true,
          soleRecovery: true,
        },
      };
      await stageHourFixture(
        f.roots.stateDir,
        kind === "archive"
          ? { ...credentials, artifact: f.restore.artifact, recoveryKey: "archive password" }
          : { ...credentials, kind: "stream", databasePath: f.database, entries: f.entries },
      );
      external.internet.mockImplementation(async () => ({
        source: "internet",
        result: "usable",
        instantMs: Date.now(),
        uncertaintyMs: 0,
        wallStartedMs: Date.now(),
        wallFinishedMs: Date.now(),
        monotonicStartedMs: performance.now(),
        monotonicFinishedMs: performance.now(),
      }));
      const journal = await readModulePreparationHistory(f.roots, binding.module);
      expect(await runStagedRestore(f.restore)).toBe(true);
      const restored = await openVenueDatabase(f.roots.venueDir);
      try {
        const rows = await restored.venue.select(seriesWithNextNumber).from(invoiceSeries);
        expect(rows.filter((row) => row.retiredAt === null).map((row) => row.code)).toEqual([
          "A-0CNQT",
          "FF-0CNQT",
          "R-0CNQT",
          "RF-0CNQT",
        ]);
        expect(rows.filter((row) => row.retiredAt !== null).map((row) => row.nextNumber)).toEqual([
          123, 123, 123, 123,
        ]);
        expect(await allocationRows(restored.venue)).toHaveLength(2);
      } finally {
        await restored.close();
      }
      expect(await readModulePreparationHistory(f.roots, binding.module)).toEqual(journal);
      expect(await runStagedRestore(f.restore)).toBe(false);
      expect(
        (await readdir(f.roots.stateDir)).filter((name) => name.startsWith("restore-request")),
      ).toEqual([]);
    },
  );

  it.each([true, false])(
    "a staged restore's start with no internet clock takes its waiting page's reading: %s",
    async (supplied) => {
      const f = await archiveHost();
      await stageHourFixture(f.roots.stateDir, {
        environment: "preproduction",
        recoveryOperation: { binding: f.options.binding, input: f.outcome.input },
        nodeRecoverySecret: key.secret,
        recoveryContext: {
          selectedSourceId: f.options.selected.sourceId,
          oldBoxGone: true,
          soleRecovery: true,
        },
        artifact: f.restore.artifact,
        recoveryKey: "archive password",
      });
      const received = { wall: Date.now(), monotonic: performance.now() };
      const issued = { wall: received.wall - 200, monotonic: received.monotonic - 200 };
      const reading = measureDeviceReading(issued, received.wall, received, false);
      boot.id = "after-switch-off";
      const placed = runStagedRestore({
        ...f.restore,
        ...(supplied
          ? {
              startClockConfirmation: () => ({
                reading,
                boot: { bootId: boot.id, uptimeMs: received.monotonic, wallMs: received.wall },
              }),
            }
          : {}),
      });
      if (supplied) await expect(placed).resolves.toBe(true);
      else
        await expect(placed).rejects.toMatchObject({
          code: "sif.allocation_invalid",
          params: { reason: "second_clock_missing" },
        });
    },
  );

  it("a staged restore's start tells its waiting page when the chosen minute was issued", async () => {
    const f = await archiveHost();
    await stageHourFixture(f.roots.stateDir, {
      environment: "preproduction",
      recoveryOperation: { binding: f.options.binding, input: f.outcome.input },
      nodeRecoverySecret: key.secret,
      recoveryContext: {
        selectedSourceId: f.options.selected.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
      artifact: f.restore.artifact,
      recoveryKey: "archive password",
    });
    const noted: number[] = [];
    // Switched off since the page's select, so the start waits for its time.
    boot.id = "after-switch-off";
    await expect(
      runStagedRestore({
        ...f.restore,
        startClockChosenMinute: (issuedAtMs) => void noted.push(issuedAtMs),
      }),
    ).rejects.toMatchObject({ params: { reason: "second_clock_missing" } });
    const { identity } = f.outcome as unknown as { identity: string };
    expect(noted).toHaveLength(1);
    expect(encodeMinuteIdentity(noted[0]!)).toBe(identity);
  });

  it("the restore page's preparation gives the module no start confirmation", async () => {
    const f = await interactiveHost();
    const hosts: ModuleOperationHost[] = [];
    const modules = ALL_MODULES.map((module) => {
      const operations = module.operations;
      const configure = operations?.configure;
      if (operations === undefined || configure === undefined) return module;
      return {
        ...module,
        operations: {
          ...operations,
          configure: (host: ModuleOperationHost) => {
            hosts.push(host);
            return configure(host);
          },
        },
      };
    });
    const session = createInteractiveRecoveryPreparation({ ...f.options, modules });
    await f.invoke({ action: "clock-challenge" }, {}, session);
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.every((host) => host.startClockConfirmation === undefined)).toBe(true);
  });

  it.each(["bad source", "coerced old-box flag", "coerced sole flag", "missing key"])(
    "refuses staged recovery context with %s before writing a request",
    async (reason) => {
      const f = await archiveHost();
      const context = {
        selectedSourceId: reason === "bad source" ? "" : f.options.selected.sourceId,
        oldBoxGone: reason === "coerced old-box flag" ? "true" : true,
        soleRecovery: reason === "coerced sole flag" ? "true" : true,
      };
      const before = await readdir(f.roots.stateDir);
      await expect(
        stageHourFixture(f.roots.stateDir, {
          artifact: f.restore.artifact,
          recoveryKey: "archive password",
          environment: "preproduction",
          recoveryOperation: { binding: f.options.binding, input: f.outcome.input },
          ...(reason === "missing key" ? {} : { nodeRecoverySecret: key.secret }),
          recoveryContext: context as never,
        }),
      ).rejects.toMatchObject({ code: "server.config_invalid" });
      expect(await readdir(f.roots.stateDir)).toEqual(before);
    },
  );

  it.each([
    ["archive", "offline"],
    ["stream", "offline"],
    ["archive", "old seller"],
    ["stream", "old seller"],
    ["archive", "parallel recovery"],
    ["stream", "parallel recovery"],
    ["archive", "wrong key"],
    ["stream", "wrong key"],
  ] as const)(
    "retains staged %s recovery after a reconstructed %s refusal",
    async (kind, reason) => {
      const f = await archiveHost(kind);
      const credentials = {
        environment: "preproduction" as const,
        recoveryOperation: { binding: f.options.binding, input: f.outcome.input },
        nodeRecoverySecret: reason === "wrong key" ? WRONG_MASTER_KEY : key.secret,
        recoveryContext: {
          selectedSourceId: f.options.selected.sourceId,
          oldBoxGone: reason !== "old seller",
          soleRecovery: reason !== "parallel recovery",
        },
      };
      await stageHourFixture(
        f.roots.stateDir,
        kind === "archive"
          ? { ...credentials, artifact: f.restore.artifact, recoveryKey: "archive password" }
          : { ...credentials, kind: "stream", databasePath: f.database, entries: f.entries },
      );
      await advanceSeriesTo(suite.db, node.nodeId, 456);
      await suite.db.archiveTo(join(f.roots.venueDir, "venue.db"));
      await suite.node.archiveTo(join(f.roots.venueDir, "node.db"));
      await writeFile(join(f.roots.stateDir, "trading.env"), "staged destination identity");
      const previous = await suite.db.select(seriesWithNextNumber).from(invoiceSeries);
      const allocations = await allocationRows(suite.db);
      const marker = await readFile(join(f.roots.stateDir, "flows/restore/record.json"), "utf8");
      const journal = await readModulePreparationHistory(f.roots, binding.module);
      if (reason === "offline") boot.id = "after-switch-off";
      if (reason !== "offline")
        external.internet.mockImplementation(async () => ({
          source: "internet",
          result: "usable",
          instantMs: Date.now(),
          uncertaintyMs: 0,
          wallStartedMs: Date.now(),
          wallFinishedMs: Date.now(),
          monotonicStartedMs: performance.now(),
          monotonicFinishedMs: performance.now(),
        }));
      for (let attempt = 0; attempt < 2; attempt++) {
        await expect(runStagedRestore(f.restore)).rejects.toMatchObject({
          code: reason === "wrong key" ? "promotion.break_glass_invalid" : "sif.allocation_invalid",
        });
        const retained = await openVenueDatabase(f.roots.venueDir);
        try {
          expect(await retained.venue.select(seriesWithNextNumber).from(invoiceSeries)).toEqual(
            previous,
          );
          expect(await allocationRows(retained.venue)).toEqual(allocations);
        } finally {
          await retained.close();
        }
        expect(await readFile(join(f.roots.stateDir, "trading.env"), "utf8")).toBe(
          "staged destination identity",
        );
        expect(await readFile(join(f.roots.stateDir, "flows/restore/record.json"), "utf8")).toBe(
          marker,
        );
        expect(await readModulePreparationHistory(f.roots, binding.module)).toEqual(journal);
        expect(
          (
            await readdir(join(f.roots.stateDir, "scratch")).catch((error: unknown) => {
              if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
              throw error;
            })
          ).filter((name) => name.startsWith("restore-entry-")),
        ).toEqual([]);
      }
    },
  );

  it("interactive preparation keeps browser comparisons across freshly validated private copies and stages the selected hour", async () => {
    const f = await interactiveHost();
    const rows = await suite.db.select(seriesWithNextNumber).from(invoiceSeries);
    await f.compare();
    expect(await f.invoke({ action: "preview" })).toMatchObject({
      status: "preview",
      identity: "0CNSM",
    });
    const selected = (await f.selectPastWaits()) as { input: unknown };
    expect(selected).toMatchObject({
      status: "selected",
      identity: "0CNSP",
      input: {
        allocation: {
          installationIdentity: "0CNSP",
          series: [
            { code: "A-0CNSP", purpose: "standard" },
            { code: "FF-0CNSP", purpose: "full" },
            { code: "R-0CNSP", purpose: "corrective" },
            { code: "RF-0CNSP", purpose: "full_corrective" },
          ],
        },
      },
    });
    expect(await suite.db.select(seriesWithNextNumber).from(invoiceSeries)).toEqual(rows);
    expect(
      JSON.stringify(await readModulePreparationHistory(f.roots, binding.module)),
    ).not.toContain(key.secret);
    await stageHourFixture(f.roots.stateDir, {
      ...f.restore,
      recoveryOperation: { binding: f.request.binding, input: selected.input },
      nodeRecoverySecret: key.secret,
      recoveryContext: f.request.context,
    });
    agreeInternet();
    expect(await runStagedRestore(f.restore)).toBe(true);
    const restored = await openVenueDatabase(f.roots.venueDir);
    try {
      const result = await restored.venue.select(seriesWithNextNumber).from(invoiceSeries);
      expect(result.filter((row) => row.retiredAt === null).map((row) => row.code)).toEqual([
        "A-0CNSP",
        "FF-0CNSP",
        "R-0CNSP",
        "RF-0CNSP",
      ]);
      expect(result.filter((row) => row.retiredAt !== null).map((row) => row.nextNumber)).toEqual([
        123, 123, 123, 123,
      ]);
    } finally {
      await restored.close();
    }
  });

  it.each([
    ["source", { code: "restore.copy_changed" }],
    ["binding", { code: "module.operation_invalid" }],
    ["node", { code: "module.operation_invalid" }],
    ["module", { code: "module.operation_invalid" }],
    ["isolation", { code: "module.operation_invalid" }],
    ["parallel", { code: "module.operation_invalid" }],
  ])(
    "interactive preparation refuses changed %s before spending an hour",
    async (fault, refusal) => {
      const f = await interactiveHost();
      await f.compare();
      const changed = structuredClone(f.request);
      if (fault === "source") changed.context.selectedSourceId = "different-selected-copy";
      if (fault === "binding") changed.binding.sourceId = "different-selected-copy";
      if (fault === "node") changed.binding.targetNodeId = "00000000-0000-4000-8000-000000000002";
      if (fault === "module") changed.binding.module = "fiscal-none";
      if (fault === "isolation") changed.context.oldBoxGone = false;
      if (fault === "parallel") changed.context.soleRecovery = false;
      const history = await readModulePreparationHistory(f.roots, binding.module);
      await expect(f.select(changed)).rejects.toMatchObject(refusal);
      expect(await readModulePreparationHistory(f.roots, binding.module)).toEqual(history);
    },
  );

  it.each(["archive", "bucket", "cloud"])(
    "interactive HTTP %s preparation authenticates the actual selected copy and preserves comparisons",
    async (kind) => {
      const bucket = kind === "bucket" ? await bucketCommand() : undefined;
      const f =
        bucket?.f ?? (await archiveHost("archive", kind === "archive" ? "master-key" : "password"));
      vi.setSystemTime(
        new Date(kind === "bucket" ? "2026-10-16T14:40:00Z" : "2026-10-16T13:40:00Z"),
      );
      let cloud: ReturnType<typeof createCloudRecoveryClient> | undefined;
      const pointId = "047bacd4-df70-4881-a835-c6dd75ae7ecf";
      if (kind === "cloud") {
        const point = {
          id: pointId,
          venueId: node.streamId,
          capturedAt: new Date().toISOString(),
          modules: (
            await buildManifest({
              db: suite.db,
              node: suite.node,
              modules: ALL_MODULES,
              environment: "preproduction",
              now: new Date(),
            })
          ).modules,
          digest: createHash("sha256").update(f.restore.artifact).digest("hex"),
          size: f.restore.artifact.length,
          objectKey: `snapshots/${pointId}`,
          verification: "verified",
          kind: "snapshot",
          deleting: false,
          deletedAt: null,
        };
        const expiresAt = new Date(Date.now() + 900000).toISOString();
        cloud = createCloudRecoveryClient({
          stateDir: f.roots.stateDir,
          origin: "https://cloud.example.test",
          environment: "preproduction",
          download: async (_grant: unknown, path: string) => writeFile(path, f.restore.artifact),
          fetch: async (url, init) => {
            const action = new URL(String(url)).pathname.split("/").at(-1);
            const body = JSON.parse(String(init?.body)) as { payload: string };
            const requestId = JSON.parse(Buffer.from(body.payload, "base64url").toString())[2];
            if (action === "start" || action === "status")
              return Response.json({
                requestId,
                state: action === "start" ? "awaiting_owner" : "approved",
                expiresAt,
                operationId: action === "start" ? null : requestId,
              });
            if (action === "info") return Response.json({ point, operationExpiresAt: expiresAt });
            if (action === "read")
              return Response.json({
                point,
                location: {
                  endpoint: "https://store.example.test",
                  bucket: "copy",
                  region: "local",
                },
                credentials: {
                  accessKeyId: "unused",
                  secretAccessKey: "unused",
                  sessionToken: "unused",
                },
                recoveryKey: "archive password",
                expiresAt,
                operationExpiresAt: expiresAt,
              });
            throw new Error(`Unexpected Cloud action ${action}`);
          },
        });
        await cloud.start();
        await cloud.status();
      }
      const coordinator = createFirstSetupCoordinator();
      const prepareRecovery = createSetupRecoveryPreparation({
        ...f.roots,
        stagingDir: join(root, "interactive-validation"),
        modules: ALL_MODULES,
        migrationsRoot: null,
        coordinator,
        cloudRecovery: cloud,
        bucket: {
          litestreamBin: "/unused",
          now: () => new Date(),
          log: () => {},
          openStore: bucket?.deps.openStore,
          restoreGeneration: async ({ outPath }) => {
            await copyFile(f.database, outPath);
          },
        },
      });
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          firstSetup: { coordinator, assertOtherAllowed: async () => {} },
          prepareRecovery,
          stageRecovery: prepareRecovery.stage,
          discardStagedRecovery: prepareRecovery.discard,
          receiveArchive: receiveRestoreArchive(join(root, "interactive-validation"), hostDrives()),
        },
        () => {},
      );
      const stage = async () => {
        const socket = new TLSSocket(new Socket());
        try {
          const response = await app.request(
            "https://box.test/setup-api/recovery/stage",
            await stageRequest(f.restore.artifact, "browser-http"),
            { incoming: { socket } },
          );
          const body = await response.json();
          expect(response.status, JSON.stringify(body)).toBe(200);
          return body.stagedId as string;
        } finally {
          socket.destroy();
        }
      };
      const source = bucket
        ? {
            kind: "bucket",
            bucket: bucket.bucket,
            masterKey: key.secret,
          }
        : kind === "cloud"
          ? { kind: "cloud", pointId, masterKey: key.secret }
          : // The page stages the file once, then prepares from the staged copy.
            { kind: "staged", stagedId: await stage() };
      const prior = bucket
        ? JSON.parse(await readFile(bucket.command.operationPath, "utf8")).binding
        : f.options.binding;
      const request = {
        binding: { ...prior, eventId: "browser-http" },
        context: {
          selectedSourceId: bucket ? bucket.selected.sourceId : f.options.selected.sourceId,
          oldBoxGone: true,
          soleRecovery: true,
        },
        nodeRecoverySecret: key.secret,
      };
      const send = async (proposal: unknown) => {
        const socket = new TLSSocket(new Socket());
        try {
          const response = await app.request(
            "https://box.test/setup-api/recovery/preparation",
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ source, preparation: { ...request, proposal } }),
            },
            { incoming: { socket } },
          );
          const body = await response.json();
          expect(body).not.toHaveProperty("nodeRecoverySecret");
          expect(response.status, JSON.stringify(body)).toBe(200);
          expect(response.headers.get("cache-control")).toBe("no-store");
          return body;
        } finally {
          socket.destroy();
        }
      };
      const rows = await suite.db.select(seriesWithNextNumber).from(invoiceSeries);
      agreeInternet();
      const selected = await selectPastWaits(clock, async () => {
        const challenge = await send({ action: "clock-challenge" });
        const compared = await send({
          action: "compare-clocks",
          browser: { challengeId: challenge.id, instantMs: Date.now() },
        });
        return send({ action: "select", comparisonId: compared.id });
      });
      expect(selected).toMatchObject({
        status: "selected",
        identity: kind === "bucket" ? "0CNVJ" : "0CNSP",
        binding: request.binding,
      });
      expect(await suite.db.select(seriesWithNextNumber).from(invoiceSeries)).toEqual(rows);
      expect(await allocationRows(suite.db)).toHaveLength(1);
      const journal = JSON.stringify(await readModulePreparationHistory(f.roots, binding.module));
      expect(journal).not.toContain(key.secret);
      expect(journal).not.toContain("archive password");
      expect(journal).not.toContain(f.restore.recoveryKey);
      expect(journal).not.toContain("synthetic-secret");
      if (source.kind === "staged") {
        // As the page does once it is done with the staged copy.
        const socket = new TLSSocket(new Socket());
        try {
          const discarded = await app.request(
            "https://box.test/setup-api/recovery/stage/discard",
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ stagedId: source.stagedId }),
            },
            { incoming: { socket } },
          );
          expect(discarded.status).toBe(200);
        } finally {
          socket.destroy();
        }
      }
      expect(
        await readdir(join(root, "interactive-validation"), { recursive: true }).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return [];
            throw error;
          },
        ),
      ).toEqual(source.kind === "staged" ? ["staged-recovery"] : []);
      expect(
        (
          await readdir(join(f.roots.stateDir, "scratch")).catch((error: unknown) => {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
            throw error;
          })
        ).filter((name) => name.startsWith("stream-restore-")),
      ).toEqual([]);
    },
  );
});
