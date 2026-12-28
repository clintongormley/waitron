import { damagePages } from "../test/damaged-database.js";
import { appendOnlyTriggers } from "@waitron/store";
import { finishReplacedReset, writeReplacedResetMarker } from "./replaced-reset.js";
import { resumeEnvironmentRecovery } from "./recovery-environment.js";
import { lockVenueDatabase } from "@waitron/db";
import { appendHandoverEventTx, beginHandoverOperationTx } from "@waitron/node-db";
import { hasRelinquishmentMark } from "./stop-mark.js";
import { moveSetupFiles, requireSuccessorGone, restoreHandover } from "./restore-handover.js";
import { applyMigrations } from "@waitron/migrations";
import { readVenue, readCurrentMasterKey } from "@waitron/db";
import { randomBytes } from "node:crypto";
import { loadKeyRing, writePairLinkTx, diskRoot, masterKeyId } from "@waitron/credentials";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import {
  chmod,
  symlink,
  stat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import {
  withNodeTransaction,
  CORE_MIGRATIONS,
  invoiceSeries,
  nodes,
  openVenueDatabase,
  stampDeployment,
  taxpayer,
} from "@waitron/db";
import { writeRelinquishmentMark } from "./stop-mark.js";
import { NODE_MIGRATIONS, recordHandoverRestrictionTx } from "@waitron/node-db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readOperationAuthority,
  type ModuleOperationInput,
  type WaitronModule,
} from "@waitron/module";
import { fakeModule, fakeSetlessModule } from "@waitron/module/src/testing/fake-module.js";
import { AppError, decodeMasterKeyCode } from "@waitron/shared";
import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { ALL_MODULES } from "./modules.js";
import { runRestore } from "./restore-command.js";
import { runStagedRestore, stageRestoreRequest } from "./restore-request.js";
import { writeStreamRestore } from "./restore-stream.js";
import { bucketRestoreArgs, bucketRestoreEnv } from "../test/bucket-restore-command.js";
import { withRecoveryKeyOperation } from "./operation-authentication.js";
import { createRecoveryEntryRunner } from "./recovery-entry.js";
import {
  copyStagedCopy,
  restoreFromArtifactFile,
  writeValidated,
  type PlacementDeps,
} from "./restore.js";
import { encryptArtifact } from "./artifact-cipher.js";
import { packSealedArchive } from "./testing/master-key-archive.js";
import { enrolRestoreDiskKey } from "./disk-master-key.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS],
});
const NODE = "d0000000-0000-4000-8000-000000000001";
const binding = {
  module: "test-regime",
  action: "restore",
  eventId: "restore-42",
  sourceId: "archive-42",
  targetNodeId: NODE,
};
const input = { signedAllocation: "opaque-module-payload" };
const dirs: string[] = [];
let nodeKey: string;
beforeEach(async () => {
  await stampDeployment(suite.db, "preproduction");
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "B12345678", legalName: "Restaurant" });
  await seedVenueSettings(suite.db, {
    name: "Restaurant",
    invoiceLocales: ["es"],
  });
  await seedBusinessDay(suite.db, {});
  await suite.db.insert(nodes).values({ id: NODE, name: "Restored node" });
  await suite.db.insert(invoiceSeries).values([
    { nodeId: NODE, code: "A", purpose: "standard" },
    { nodeId: NODE, code: "FF", purpose: "full" },
    { nodeId: NODE, code: "R", purpose: "corrective" },
  ]);
  nodeKey = (await mintMasterKey(suite.db)).secret;
});
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function fixture(module: WaitronModule) {
  const root = await mkdtemp(join(tmpdir(), "restore-operation-placement-"));
  dirs.push(root);
  const stateDir = join(root, "state");
  await mkdir(stateDir);
  const databasePath = join(root, "archive.db");
  await suite.db.archiveTo(databasePath);
  const validated = {
    databasePath,
    nodeDump: (await nodeDumpEntry(suite.node, root)).bytes,
    discard: async () => {},
    manifest: {
      manifestVersion: 1 as const,
      createdAt: "2026-10-12T09:00:00.000Z",
      environment: "preproduction" as const,
      modules: {},
    },
    secretEntries: [
      {
        name: "secrets/trading.env",
        bytes: Buffer.from(`WAITRON_NODE_ID=${NODE}\n`),
      },
    ],
  };
  const deps: PlacementDeps = {
    stateDir,
    venueDir: join(root, "venue"),
    stagingDir: root,
    migrationsRoot: null,
    modules: [module],
    environment: "preproduction",
    migrate: async () => {},
    log: () => {},
    withModuleOperations: ({ db, nodeDb, node }, run) =>
      withRecoveryKeyOperation(
        { db, node: nodeDb, nodeId: node.nodeId },
        binding,
        nodeKey,
        (tx, authority) => run(tx, new Map([[binding.module, { input, binding, authority }]])),
      ),
  };
  return { validated, deps };
}

function regime(hook: NonNullable<WaitronModule["backup"]>["restore"]): WaitronModule {
  return {
    ...fakeModule(binding.module),
    migrations: ALL_MODULES.find((m) => m.name === "core")!.migrations,
    backup: { restore: hook },
  };
}

const successor = "b1111111-0000-4000-8000-000000000002";

it.each(["mark", "restriction", "journal", "wal"] as const)(
  "stops before replacing a former main with a silent successor (%s)",
  async (evidence) => {
    const { validated, deps } = await fixture(regime(async () => ({ report: "restored" })));
    if (evidence === "mark") await writeRelinquishmentMark(deps.stateDir, NODE);
    else {
      if (evidence === "wal") suite.node.all(sql`pragma wal_checkpoint(truncate)`);
      if (evidence === "restriction")
        await withNodeTransaction(suite.node, (tx) =>
          recordHandoverRestrictionTx(tx, {
            nodeId: successor,
            operationId: "another",
            kind: "handed-over",
            successorNodeId: NODE,
            membershipTerm: 1,
          }),
        );
      await withNodeTransaction(suite.node, (tx) =>
        recordHandoverRestrictionTx(tx, {
          nodeId: NODE,
          operationId: "handover",
          kind: "handed-over",
          successorNodeId: successor,
          membershipTerm: 2,
        }),
      );
      await mkdir(deps.venueDir);
      const local = join(deps.venueDir, "node.db");
      if (evidence === "wal") {
        const { file } = suite.node.all<{ file: string }>(sql`pragma database_list`)[0]!;
        for (const suffix of ["", "-wal"])
          await writeFile(local + suffix, await readFile(file + suffix));
      } else await suite.node.archiveTo(local);
      if (evidence === "journal") await writeFile(local + "-journal", "");
    }
    const identity = join(deps.stateDir, "trading.env");
    await writeFile(identity, "original identity");
    await expect(writeValidated(validated, deps)).rejects.toMatchObject({
      code: "restore.successor_unconfirmed",
      params: { successorNodeId: evidence === "mark" ? null : successor },
    });
    expect(await readFile(identity, "utf8")).toBe("original identity");
    await expect(readFile(join(deps.venueDir, "venue.db"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  },
);

it("asks about the former main after a plain reset archives its handover mark", async () => {
  const { deps } = await fixture(regime(async () => ({ report: "restored" })));
  await mkdir(deps.venueDir);
  await writeRelinquishmentMark(deps.stateDir, NODE);
  await writeReplacedResetMarker(deps.stateDir, { phase: "wiping", setAside: false });
  await finishReplacedReset({
    ...deps,
    tunnelDir: join(deps.stateDir, "control"),
    backupsDir: null,
  });
  expect(await hasRelinquishmentMark(deps.stateDir, NODE)).toBe(false);
  await expect(requireSuccessorGone(deps, NODE, false)).rejects.toMatchObject({
    code: "restore.successor_unconfirmed",
    params: { successorNodeId: null },
  });
  await requireSuccessorGone(deps, successor, false);
  await requireSuccessorGone(deps, NODE, true);
});

it("reports a blocked scratch folder when a journal requires a private copy", async () => {
  const { deps } = await fixture(regime(async () => ({ report: "restored" })));
  await mkdir(deps.venueDir);
  await suite.node.archiveTo(join(deps.venueDir, "node.db"));
  await writeFile(join(deps.venueDir, "node.db-journal"), "");
  await writeFile(join(deps.stateDir, "scratch"), "blocked");
  await expect(requireSuccessorGone(deps, NODE, false)).rejects.toMatchObject({ code: "ENOTDIR" });
  await requireSuccessorGone(deps, NODE, true);
});

it.each(["restriction", "operations", "events"])(
  "asks when node_handover_%s is missing",
  async (table) => {
    const { deps } = await fixture(regime(async () => ({ report: "restored" })));
    await mkdir(deps.venueDir);
    const local = join(deps.venueDir, "node.db");
    await suite.node.archiveTo(local);
    {
      using file = new DatabaseSync(local);
      file.exec(`DROP TABLE node_handover_${table}`);
    }
    await expect(requireSuccessorGone(deps, NODE, false)).rejects.toMatchObject({
      code: "restore.successor_unconfirmed",
      params: { successorNodeId: null },
    });
    await requireSuccessorGone(deps, NODE, true);
  },
);

it.each(["outgoing", "incoming", "abandoned", "event", "empty id", "damaged"])(
  "checks local restore evidence with a different source (%s)",
  async (kind) => {
    const { deps } = await fixture(regime(async () => ({ report: "restored" })));
    await mkdir(deps.venueDir);
    const local = join(deps.venueDir, "node.db");
    if (kind === "damaged") await writeFile(local, "unreadable");
    else {
      await withNodeTransaction(suite.node, async (tx) => {
        const ids = { nodeId: NODE, operationId: "handover" };
        if (kind === "event") {
          await appendHandoverEventTx(tx, {
            ...ids,
            kind: "filing_relinquished",
            detail: {},
            envelope: "signed",
          });
        } else if (kind !== "empty id") {
          await beginHandoverOperationTx(tx, {
            ...ids,
            role: kind === "incoming" ? "destination" : "source",
            scenario: "controlled",
            sourceNodeId: kind === "incoming" ? successor : NODE,
            destinationNodeId: kind === "incoming" ? NODE : successor,
            binding: {},
            fingerprint: "f",
            state: kind === "abandoned" ? "abandoned" : "prepared",
            waitingReason: null,
          });
        }
      });
      await suite.node.archiveTo(local);
    }
    if (kind === "outgoing")
      await expect(requireSuccessorGone(deps, NODE, false)).rejects.toMatchObject({
        code: "restore.successor_unconfirmed",
        params: { successorNodeId: successor },
      });
    const check = requireSuccessorGone(deps, kind === "empty id" ? "" : successor, false);
    if (kind === "incoming" || kind === "abandoned") await expect(check).resolves.toBeUndefined();
    else
      await expect(check).rejects.toMatchObject({
        code: "restore.successor_unconfirmed",
        params: { successorNodeId: null },
      });
  },
);

it("does not accept an unauthenticated successor confirmation", async () => {
  const { validated, deps } = await fixture(regime(async () => ({ report: "restored" })));
  await writeRelinquishmentMark(deps.stateDir, NODE);
  await expect(writeValidated(validated, { ...deps, successorGone: true })).rejects.toMatchObject({
    code: "restore.successor_unconfirmed",
  });
});

it("keeps a manually supplied recovery operation when confirming a replacement", async () => {
  const { validated, deps } = await fixture(regime(async () => ({ report: "restored" })));
  await writeRelinquishmentMark(deps.stateDir, NODE);
  const databasePath = await copyStagedCopy(validated, deps.stagingDir);
  const runner = await createRecoveryEntryRunner({
    ...deps,
    copy: { ...validated, databasePath, sourceId: binding.sourceId },
    operation: { binding, input },
    secret: nodeKey,
    context: {
      selectedSourceId: binding.sourceId,
      oldBoxGone: true,
      soleRecovery: true,
      successorGone: true,
    },
  });
  await writeValidated(validated, { ...deps, successorGone: true, withModuleOperations: runner });
  expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toContain(NODE);
});

it("ignores another box's handover mark", async () => {
  const { validated, deps } = await fixture(regime(async () => ({ report: "restored" })));
  await writeRelinquishmentMark(deps.stateDir, successor);
  await writeValidated(validated, deps);
  expect(await readFile(join(deps.stateDir, "trading.env"), "utf8")).toContain(NODE);
});

it("authenticates against the placed database and keeps the scoped authority alive through its hook", async () => {
  let held: ModuleOperationInput | undefined;
  const f = await fixture(
    regime(async (tx, _node, operation) => {
      held = operation;
      expect(operation).toBeDefined();
      expect(operation!.input).toEqual(input);
      expect(readOperationAuthority(operation!.authority, binding)).toEqual({
        operatorId: { kind: "recovery-key", nodeId: NODE, eventId: "restore-42" },
      });
      await seedVenueSettings(tx, { name: "Restored through authority" });
      return { report: "restored" };
    }),
  );
  const restored = await readCurrentMasterKey(suite.db);
  const retire = vi.fn().mockRejectedValue(new AppError("box_host.busy", {}));
  const log = vi.fn();
  await expect(
    writeValidated(f.validated, { ...f.deps, log, retireRestoreDiskKey: retire }),
  ).resolves.toBeUndefined();
  expect(retire).toHaveBeenCalledExactlyOnceWith(
    NODE,
    masterKeyId(restored!.publicKey).toString("hex"),
  );
  expect(log).toHaveBeenCalledWith("warn", "restore.disk_slot_retire_failed", {
    errorCode: "box_host.busy",
  });
  expect(readOperationAuthority(held!.authority, binding)).toBeUndefined();
  const opened = await openVenueDatabase(f.deps.venueDir);
  try {
    expect((await readVenue(opened.venue)).name).toBe("Restored through authority");
    expect((await opened.venue.select().from(invoiceSeries)).map((row) => row.code).sort()).toEqual(
      ["A", "FF", "R"],
    );
  } finally {
    await opened.close();
  }
  expect(await readFile(join(f.deps.stateDir, "trading.env"), "utf8")).toContain(NODE);
});

it.each(["admission", "placed"])(
  "refuses a lost node before migrating the %s copy",
  async (phase) => {
    const f = await fixture(regime(async () => ({ report: "restored" })));
    if (phase === "admission") f.deps.withModuleOperations!.checkBeforePlacement = async () => {};
    let files: string[] | undefined;
    await expect(
      writeValidated(f.validated, {
        ...f.deps,
        migrate: async (directory, sets, options) => {
          if ((directory === f.deps.venueDir) !== (phase === "placed")) return;
          await rm(join(directory, "node.db"));
          try {
            await applyMigrations(directory, sets, options);
          } finally {
            files = await readdir(directory);
          }
        },
      }),
    ).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "node.dump" },
    });
    expect(files).toBeDefined();
    expect(files).not.toContain("node.db");
  },
);

it("reserves the working database and node copy before admission", async () => {
  const { validated, deps } = await fixture(regime(async () => ({ report: "restored" })));
  const check = vi.fn(async () => {});
  deps.withModuleOperations!.checkBeforePlacement = check;
  const bytes = (await stat(validated.databasePath)).size;
  const bavail = 256 * 1024 * 1024 + bytes + 2 * validated.nodeDump.byteLength - 1;
  const statfs = async () => ({ bavail, frsize: 1 });
  await expect(writeValidated(validated, { ...deps, statfs })).rejects.toMatchObject({
    code: "restore.archive_resource_limit",
  });
  expect(check).not.toHaveBeenCalled();
});

it("admission refuses a lost node before placement", async () => {
  const f = await fixture(regime(async () => ({ report: "restored" })));
  f.deps.withModuleOperations!.checkBeforePlacement = async () => {};
  const identity = join(f.deps.stateDir, "trading.env");
  await writeFile(identity, "original identity");
  await expect(
    writeValidated(f.validated, {
      ...f.deps,
      migrate: async (directory) => {
        await rm(join(directory, "node.db"));
      },
    }),
  ).rejects.toMatchObject({ code: "restore.archive_incomplete", params: { missing: "node.dump" } });
  expect(await readFile(identity, "utf8")).toBe("original identity");
});

it("the admission check's folder holds the backup's node copy, not an empty node.db", async () => {
  await suite.node.run(sql`create table backup_marker (v text)`);
  try {
    await suite.node.run(sql`insert into backup_marker values ('backup')`);
    const f = await fixture(regime(async () => ({ report: "restored" })));
    let seen: unknown[] | undefined;
    f.deps.withModuleOperations!.checkBeforePlacement = async () => {
      const [admission] = (await readdir(f.deps.stagingDir)).filter((name) =>
        name.startsWith("restore-admission-"),
      );
      const copy = new DatabaseSync(join(f.deps.stagingDir, admission!, "node.db"), {
        readOnly: true,
      });
      try {
        seen = copy
          .prepare("select v from backup_marker")
          .all()
          .map((row) => row.v);
      } finally {
        copy.close();
      }
    };
    await writeValidated(f.validated, f.deps);
    expect(seen).toEqual(["backup"]);
  } finally {
    await suite.node.run(sql`drop table backup_marker`);
  }
});

it.each(["direct", "staged"] as const)(
  "publishes only the restored key's disk root after %s placement",
  async (kind) => {
    const f = await fixture(regime(async () => ({ report: "restored" })));
    const { stateDir, venueDir } = f.deps;
    const folder = join(stateDir, "disk-root");
    const priorId = "1234567890abcdef";
    await mkdir(folder, { mode: 0o700 });
    await writeFile(join(folder, priorId), Buffer.alloc(32, 1));
    const keyId = masterKeyId((await readCurrentMasterKey(suite.db))!.publicKey).toString("hex");
    const target = join(folder, keyId);
    const diskRootBytes = diskRoot(decodeMasterKeyCode(nodeKey));
    const install = vi.fn(async () => {});
    const enrol = enrolRestoreDiskKey(install, nodeKey)!;
    const retire = async () => {
      expect(await readFile(target)).toEqual(diskRootBytes);
      expect(await readdir(folder)).toHaveLength(2);
    };
    if (kind === "staged") {
      const artifact = Buffer.from("archive supplied to placement fixture");
      await stageRestoreRequest(
        stateDir,
        { artifact, recoveryKey: "backup-key", environment: "preproduction" },
        async () => ({
          diskRoot: await enrol(f.validated),
          adminVerifiers: [],
          masterKeyName: null,
        }),
      );
      const attachment = join(stateDir, "flows/restore/disk-root");
      expect(await readFile(attachment)).toEqual(
        Buffer.concat([Buffer.from(keyId, "hex"), diskRootBytes]),
      );
      await expect(readFile(target)).rejects.toMatchObject({ code: "ENOENT" });
      const applied = await runStagedRestore(
        { stateDir, venueDir, migrationsRoot: null, log: () => {}, retireRestoreDiskKey: retire },
        (args) =>
          writeValidated(f.validated, {
            ...args,
            ...f.deps,
            retireRestoreDiskKey: retire,
            recordFirstStart: args.recordFirstStart,
            clearFirstStart: args.clearFirstStart,
          }),
      );
      expect(applied).toBe(true);
      await expect(readFile(attachment)).rejects.toMatchObject({ code: "ENOENT" });
    } else {
      await writeValidated(f.validated, {
        ...f.deps,
        enrolRestoreDiskKey: enrol,
        retireRestoreDiskKey: retire,
        beforeDatabaseMove: async () => {
          await expect(readFile(target)).rejects.toMatchObject({ code: "ENOENT" });
        },
      });
    }
    expect(await readFile(target)).toEqual(diskRootBytes);
    expect(await readdir(folder)).toEqual([keyId]);
    expect(install).toHaveBeenCalledOnce();
  },
);

it("refuses an inconsistent staged disk root before changing the target installation", async () => {
  const f = await fixture(regime(async () => ({ report: "restored" })));
  const { stateDir } = f.deps;
  const keyId = masterKeyId((await readCurrentMasterKey(suite.db))!.publicKey);
  keyId[0] = keyId[0]! ^ 1;
  const staged = join(stateDir, "flows/restore");
  await mkdir(staged, { recursive: true });
  await writeFile(join(staged, "disk-root"), Buffer.concat([keyId, Buffer.alloc(32, 1)]));
  await writeFile(join(stateDir, "trading.env"), "previous installation");
  const moving = vi.fn();
  const retire = vi.fn(async () => {});
  await expect(
    writeValidated(f.validated, {
      ...f.deps,
      useStagedDiskRoot: true,
      beforeDatabaseMove: moving,
      retireRestoreDiskKey: retire,
    }),
  ).rejects.toMatchObject({ code: "restore.flow_unreadable" });
  expect(moving).not.toHaveBeenCalled();
  expect(retire).not.toHaveBeenCalled();
  expect(await readFile(join(stateDir, "trading.env"), "utf8")).toBe("previous installation");
});

it("finishes restore when writing the disk root fails after database placement", async () => {
  const f = await fixture(regime(async () => ({ report: "restored" })));
  await writeFile(join(f.deps.stateDir, "disk-root"), "blocks the root folder");
  const retire = vi.fn(async () => {});
  const log = vi.fn();
  await expect(
    writeValidated(f.validated, {
      ...f.deps,
      log,
      enrolRestoreDiskKey: enrolRestoreDiskKey(async () => {}, nodeKey),
      retireRestoreDiskKey: retire,
    }),
  ).resolves.toBeUndefined();
  expect(await readFile(join(f.deps.stateDir, "trading.env"), "utf8")).toContain(NODE);
  expect(retire).toHaveBeenCalledOnce();
  expect(log).toHaveBeenCalledWith("warn", "restore.disk_root_write_failed", {
    errorCode: "EEXIST",
  });
});

it.each(["superseded key", "host refusal"] as const)(
  "keeps the previous installation when a local disk backup restore has a %s",
  async (reason) => {
    const typed = nodeKey;
    const correctKey = reason === "host refusal";
    if (!correctKey) nodeKey = (await mintMasterKey(suite.db)).secret;
    const f = await fixture(regime(async () => ({ report: "restored" })));
    const previousIdentity = "previous installation";
    await writeFile(join(f.deps.stateDir, "trading.env"), previousIdentity);
    const write = vi.fn(async () => {
      throw new AppError("box_host.failed", { reason: "host_failed" });
    });
    const moving = vi.fn();
    await expect(
      writeValidated(f.validated, {
        ...f.deps,
        enrolRestoreDiskKey: enrolRestoreDiskKey(write, typed),
        beforeDatabaseMove: moving,
      }),
    ).rejects.toMatchObject({
      code: correctKey ? "box_host.failed" : "promotion.break_glass_invalid",
    });
    expect(write).toHaveBeenCalledTimes(correctKey ? 1 : 0);
    expect(moving).not.toHaveBeenCalled();
    expect(await readFile(join(f.deps.stateDir, "trading.env"), "utf8")).toBe(previousIdentity);
  },
);

it("refuses a wrong master key before hooks or restored identity are published", async () => {
  let entered = false;
  const f = await fixture(
    regime(async () => {
      entered = true;
      return { report: "unexpected" };
    }),
  );
  nodeKey = WRONG_MASTER_KEY;
  await expect(writeValidated(f.validated, f.deps)).rejects.toMatchObject({
    code: "promotion.break_glass_invalid",
  });
  expect(entered).toBe(false);
  await expect(readFile(join(f.deps.stateDir, "trading.env"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("identifies the chosen backup's paper key before authentication can refuse it", async () => {
  const f = await fixture(regime(async () => ({ report: "restored" })));
  const archived = new DatabaseSync(f.validated.databasePath, { readOnly: true });
  let archivedName: unknown;
  try {
    archivedName = archived
      .prepare("select name from master_keys order by number desc limit 1")
      .get()?.name;
  } finally {
    archived.close();
  }
  expect(archivedName).toEqual(expect.any(String));
  await mintMasterKey(suite.db);
  const entries: { code: string; params: Record<string, unknown> | undefined }[] = [];
  f.deps = {
    ...f.deps,
    log: (_level, code, params) => {
      entries.push({ code, params });
    },
  };
  nodeKey = WRONG_MASTER_KEY;
  await expect(writeValidated(f.validated, f.deps)).rejects.toMatchObject({
    code: "promotion.break_glass_invalid",
  });
  expect(entries).toContainEqual({
    code: "restore.recovery_key_selected",
    params: { name: archivedName },
  });
  expect(JSON.stringify(entries)).not.toContain(nodeKey);
});

it("rolls authentication and earlier hook writes back together when a later module refuses", async () => {
  const f = await fixture(
    regime(async (tx) => {
      expect((await tx.select().from(nodes))[0]!.name).toBe("authentication write");
      await seedVenueSettings(tx, { name: "hook write" });
      return { report: "first" };
    }),
  );
  f.deps = {
    ...f.deps,
    modules: [
      ...f.deps.modules,
      {
        ...fakeSetlessModule("second", binding.module),
        backup: {
          restore: async () => {
            throw new AppError("restore.series_conflict", { modules: "second" });
          },
        },
      },
    ],
    withModuleOperations: ({ db, nodeDb, node }, run) =>
      withRecoveryKeyOperation(
        { db, node: nodeDb, nodeId: node.nodeId },
        binding,
        nodeKey,
        async (tx, authority) => {
          await tx.update(nodes).set({ name: "authentication write" });
          return run(tx, new Map([[binding.module, { input, binding, authority }]]));
        },
      ),
  };
  await expect(writeValidated(f.validated, f.deps)).rejects.toMatchObject({
    code: "restore.hook_failed",
    params: { module: "second", code: "restore.series_conflict" },
  });
  const opened = await openVenueDatabase(f.deps.venueDir);
  try {
    expect((await readVenue(opened.venue)).name).toBe("Restaurant");
    expect((await opened.venue.select().from(nodes))[0]!.name).toBe("Restored node");
  } finally {
    await opened.close();
  }
  await expect(readFile(join(f.deps.stateDir, "trading.env"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

it("never authenticates or calls hooks when the restore keeps the target identity", async () => {
  let entered = false;
  const f = await fixture(
    regime(async () => {
      entered = true;
      return { report: "unexpected" };
    }),
  );
  await writeFile(join(f.deps.stateDir, "trading.env"), "target identity");
  await writeValidated(f.validated, {
    ...f.deps,
    skipSecrets: true,
    statfs: async () => ({ bavail: 0, frsize: 1 }),
    withModuleOperations: async () => {
      throw new Error("unexpected authentication");
    },
  });
  expect(entered).toBe(false);
  expect(await readFile(join(f.deps.stateDir, "trading.env"), "utf8")).toBe("target identity");
});

it("snapshots operation inputs issued by the host before an earlier restore hook awaits", async () => {
  const suppliedBinding = { ...binding };
  const f = await fixture(
    regime(async (tx, _node, operation) => {
      expect(operation!.binding).toEqual(binding);
      expect(operation!.input).toEqual(input);
      await seedVenueSettings(tx, { name: "Snapshot kept" });
      return { report: "restored" };
    }),
  );
  await expect(
    writeValidated(f.validated, {
      ...f.deps,
      withModuleOperations: ({ db, nodeDb, node }, run) =>
        withRecoveryKeyOperation(
          { db, node: nodeDb, nodeId: node.nodeId },
          binding,
          nodeKey,
          (tx, authority) => {
            const operations = new Map([
              [binding.module, { input, binding: suppliedBinding, authority }],
            ]);
            return run(tx, operations);
          },
        ),
      modules: [
        {
          ...fakeSetlessModule("earlier", binding.module),
          backup: {
            restore: async () => {
              suppliedBinding.eventId = "changed";
              return { report: "first" };
            },
          },
        },
        ...f.deps.modules,
      ],
    }),
  ).resolves.toBeUndefined();
  const opened = await openVenueDatabase(f.deps.venueDir);
  try {
    expect((await readVenue(opened.venue)).name).toBe("Snapshot kept");
  } finally {
    await opened.close();
  }
});

it.each(["archive", "stream"] as const)(
  "reconstructs operation authority after a staged %s request, without persisting the node key",
  async (kind) => {
    const f = await fixture(
      regime(async (tx, _node, operation) => {
        expect(operation).toBeDefined();
        await seedVenueSettings(tx, { name: "Staged with authority" });
        return { report: "restored" };
      }),
    );
    await stageRestoreRequest(
      f.deps.stateDir,
      kind === "archive"
        ? {
            artifact: Buffer.from("encrypted artifact"),
            recoveryKey: "backup-key",
            environment: "preproduction",
          }
        : {
            kind: "stream",
            databasePath: f.validated.databasePath,
            entries: [
              { name: "node.dump", bytes: f.validated.nodeDump },
              ...f.validated.secretEntries,
            ],
            environment: "preproduction",
          },
    );
    const apply = async (args: Parameters<typeof writeValidated>[1]) => {
      await writeValidated(
        {
          ...f.validated,
          databasePath:
            kind === "stream"
              ? join(f.deps.stateDir, "flows/restore/venue.db")
              : f.validated.databasePath,
        },
        {
          ...f.deps,
          withModuleOperations: args.withModuleOperations,
          recordFirstStart: args.recordFirstStart,
          clearFirstStart: args.clearFirstStart,
        },
      );
    };
    expect(
      await readFile(join(f.deps.stateDir, "flows/restore/record.json"), "utf8"),
    ).not.toContain(nodeKey);
    expect(
      await runStagedRestore(
        {
          stateDir: f.deps.stateDir,
          venueDir: f.deps.venueDir,
          migrationsRoot: null,
          log: () => {},
          withModuleOperations: f.deps.withModuleOperations,
        },
        apply,
        apply,
      ),
    ).toBe(true);
    const opened = await openVenueDatabase(f.deps.venueDir);
    try {
      expect((await readVenue(opened.venue)).name).toBe("Staged with authority");
    } finally {
      await opened.close();
    }
  },
);

it.each(["archive", "bucket"] as const)(
  "passes the trusted operation runner through the %s command without using its backup key as node authority",
  async (kind) => {
    const f = await fixture(
      regime(async (tx, _node, operation) => {
        expect(operation).toBeDefined();
        await seedVenueSettings(tx, { name: "CLI with authority" });
        return { report: "restored" };
      }),
    );
    const file = join(f.deps.stagingDir, "command-input");
    const bucket = {
      endpoint: "https://s3.example.net",
      region: "eu-west-1",
      bucket: "venue-copy",
      prefix: "waitron/",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "not-a-real-secret-0123456789",
    };
    if (kind === "archive") await writeFile(file, "encrypted artifact");
    const apply = async (args: { withModuleOperations?: PlacementDeps["withModuleOperations"] }) =>
      writeValidated(f.validated, { ...f.deps, withModuleOperations: args.withModuleOperations });
    const lines: string[] = [];
    expect(
      await runRestore({
        argv: kind === "archive" ? ["restore", file] : bucketRestoreArgs(bucket),
        env: {
          ...(kind === "bucket" ? bucketRestoreEnv(bucket, nodeKey) : {}),
          WAITRON_BACKUP_RECOVERY_KEY: "backup-key",
          WAITRON_STATE_DIR: f.deps.stateDir,
          WAITRON_VENUE_DIR: f.deps.venueDir,
        },
        out: (line) => {
          lines.push(line);
        },
        restore: apply,
        restoreStream: apply,
        withModuleOperations: f.deps.withModuleOperations,
      }),
    ).toBe(0);
    const opened = await openVenueDatabase(f.deps.venueDir);
    try {
      expect((await readVenue(opened.venue)).name).toBe("CLI with authority");
    } finally {
      await opened.close();
    }
    expect(lines.join("\n")).not.toContain(nodeKey);
  },
);

it("carries the runner through real stream validation and placement", async () => {
  const f = await fixture(
    regime(async (tx, _node, operation) => {
      expect(operation).toBeDefined();
      await seedVenueSettings(tx, { name: "Stream with authority" });
      return { report: "restored" };
    }),
  );
  await writeStreamRestore({
    ...f.deps,
    databasePath: f.validated.databasePath,
    entries: [
      { name: "manifest.json", bytes: Buffer.from(JSON.stringify(f.validated.manifest)) },
      { name: "node.dump", bytes: f.validated.nodeDump },
      ...f.validated.secretEntries,
    ],
  });
  const opened = await openVenueDatabase(f.deps.venueDir);
  try {
    expect((await readVenue(opened.venue)).name).toBe("Stream with authority");
  } finally {
    await opened.close();
  }
});

it("carries the runner through encrypted file validation and placement with a separate backup key", async () => {
  const f = await fixture(
    regime(async (tx, _node, operation) => {
      expect(operation).toBeDefined();
      await seedVenueSettings(tx, { name: "Archive with authority" });
      return { report: "restored" };
    }),
  );
  const artifactPath = join(f.deps.stagingDir, "encrypted-backup");
  const recoveryKey = "backup encryption key, not the node key";
  await writeFile(
    artifactPath,
    encryptArtifact(
      packSealedArchive(
        [
          { name: "manifest.json", bytes: Buffer.from(JSON.stringify(f.validated.manifest)) },
          { name: "db.dump", bytes: await readFile(f.validated.databasePath) },
          await nodeDumpEntry(suite.node, dirname(f.validated.databasePath)),
          ...f.validated.secretEntries,
        ],
        decodeMasterKeyCode(nodeKey),
      ),
      recoveryKey,
    ),
  );
  await restoreFromArtifactFile({ ...f.deps, artifactPath, recoveryKey, masterKey: nodeKey });
  const opened = await openVenueDatabase(f.deps.venueDir);
  try {
    expect((await readVenue(opened.venue)).name).toBe("Archive with authority");
  } finally {
    await opened.close();
  }
});

it.each([true, false])("setup Move asks even without a paired spare (%s)", async (paired) => {
  const { deps } = await fixture(regime(async () => ({ report: "restored" })));
  await mkdir(deps.venueDir);
  if (paired) {
    const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64") });
    await withNodeTransaction(suite.node, (tx) =>
      writePairLinkTx(tx, ring, NODE, {
        role: "streams",
        state: "pending",
        peerNodeId: successor,
        peerPublicKey: "pub",
        storeUrl: "https://spare.test:7443",
        venueId: "venue",
        accessKeyId: "spare-access-key",
        secretAccessKey: "spare-secret-key",
      }),
    );
  }
  await suite.node.archiveTo(join(deps.venueDir, "node.db"));
  const hold = await lockVenueDatabase(deps.venueDir);
  try {
    await requireSuccessorGone(deps, successor, false);
    await expect(moveSetupFiles(deps, successor)).rejects.toMatchObject({
      code: "restore.successor_unconfirmed",
    });
    expect(await readdir(deps.venueDir)).toContain("node.db");
    await moveSetupFiles(deps, successor, true);
    expect(await readdir(deps.venueDir)).not.toContain("node.db");
  } finally {
    hold.release();
  }
});

it("asks about a replacement for restore and setup Move when only the venue database remains", async () => {
  const { deps, validated } = await fixture(regime(async () => ({ report: "restored" })));
  await mkdir(deps.venueDir);
  expect(await restoreHandover(deps, NODE)).toEqual({});
  await writeFile(join(deps.venueDir, "venue.db"), await readFile(validated.databasePath));
  expect(await restoreHandover(deps, NODE)).toEqual({ successorNodeId: null });
  await expect(requireSuccessorGone(deps, NODE, false)).rejects.toMatchObject({
    code: "restore.successor_unconfirmed",
  });
  await expect(moveSetupFiles(deps, NODE)).rejects.toMatchObject({
    code: "restore.successor_unconfirmed",
  });
});

it.each(["venue.db", "node.db"])(
  "confirmed Move leaves locked or inaccessible %s in place",
  async (name) => {
    const { deps, validated } = await fixture(regime(async () => ({ report: "restored" })));
    await mkdir(deps.venueDir);
    const venue = join(deps.venueDir, name);
    if (name === "node.db") await suite.node.archiveTo(venue);
    else await writeFile(venue, await readFile(validated.databasePath));
    const hold = await lockVenueDatabase(deps.venueDir);
    try {
      using db = new DatabaseSync(venue);
      db.exec("pragma locking_mode=exclusive; begin exclusive");
      const original = await readFile(venue);
      await expect(moveSetupFiles(deps, NODE, true)).rejects.toMatchObject({
        code: "setup.not_ready",
      });
      db.exec("rollback");
      db.close();
      await chmod(venue, 0);
      await expect(moveSetupFiles(deps, NODE, true)).rejects.toMatchObject({
        code: "setup.not_ready",
      });
      await chmod(venue, 0o600);
      expect(await readFile(venue)).toEqual(original);
    } finally {
      hold.release();
    }
  },
);

const setupMoveHandoverEvidenceCases = [
  ["confirmed", "mark"],
  ["open", "refuse"],
  ["open missing", "ask"],
  ["open damaged journal", "ask"],
  ["orphan log", "ask"],
  ["open partial", "refuse"],
  ["open -wal", "ask"],
  ["open -journal", "ask"],
  ["open unreadable", "ask"],
  ["missing", "ask"],
  ["damaged", "ask"],
  ["scratch failure", "refuse"],
  ["write failure", "refuse"],
  ["event failure", "refuse"],
  ["wrong id", "mark"],
  ["empty id", "mark"],
  ["restriction damage", "mark"],
  ["operations damage", "ask"],
  ["event alone", "mark"],
] as const;
it.each(setupMoveHandoverEvidenceCases)(
  "setup Move with %s handover evidence",
  async (evidence, expected) => {
    const { deps, validated } = await fixture(regime(async () => ({ report: "restored" })));
    await mkdir(deps.venueDir);
    const venue = join(deps.venueDir, "venue.db");
    if (evidence === "open") await writeFile(venue, await readFile(validated.databasePath));
    if (evidence === "open unreadable") await writeFile(venue, "not a database");
    if (evidence === "open damaged journal") {
      const bytes = await readFile(validated.databasePath);
      await writeFile(venue, bytes.fill(42, 0, 100));
      await writeFile(venue + "-journal", "leftover");
    }
    if (evidence === "open partial") {
      {
        using file = new DatabaseSync(venue);
        file.exec(
          "create table broken(id); create table ledger(id); insert into ledger values (1)",
        );
        for (const { definition } of appendOnlyTriggers(["ledger"]))
          file.exec("create trigger " + definition);
      }
      damagePages(venue, "broken");
    }
    if (evidence.startsWith("open -")) {
      await writeFile(venue, "short");
      await writeFile(venue + evidence.slice(5), "leftover");
    }
    const local = join(deps.venueDir, "node.db");
    if (evidence === "damaged") await writeFile(local, "unreadable");
    else if (evidence === "orphan log") await writeFile(local + "-wal", "unfinished");
    else if (evidence !== "missing") {
      await withNodeTransaction(suite.node, async (tx) => {
        const ids = { nodeId: NODE, operationId: "handover" };
        await beginHandoverOperationTx(tx, {
          ...ids,
          role: "source",
          scenario: "controlled",
          sourceNodeId: NODE,
          destinationNodeId: successor,
          binding: {},
          fingerprint: "f",
          state: "prepared",
          waitingReason: null,
        });
        if (evidence.startsWith("open") || evidence === "operations damage") return;
        await recordHandoverRestrictionTx(tx, {
          ...ids,
          kind: "handed-over",
          successorNodeId: successor,
          membershipTerm: 2,
        });
        await appendHandoverEventTx(tx, {
          ...ids,
          kind: "filing_relinquished",
          detail: {},
          envelope: "signed",
        });
      });
      await suite.node.archiveTo(local);
    }
    if (evidence === "event failure") {
      const file = new DatabaseSync(local);
      const page = file
        .prepare("SELECT rootpage FROM sqlite_schema WHERE name = 'node_handover_events'")
        .get()!;
      const size = file.prepare("PRAGMA page_size").get()!;
      file.close();
      const bytes = await readFile(local);
      bytes[(Number(page.rootpage) - 1) * Number(size.page_size)] = 0xff;
      await writeFile(local, bytes);
    }
    if (evidence.endsWith("damage") || evidence === "event alone") {
      using file = new DatabaseSync(local);
      if (evidence === "event alone")
        file.exec("DELETE FROM node_handover_restriction; DELETE FROM node_handover_operations");
      else
        file.exec(
          evidence === "restriction damage"
            ? "DROP TABLE node_handover_restriction"
            : "DROP TABLE node_handover_operations",
        );
    }
    const source =
      evidence.startsWith("open ") || evidence === "wrong id"
        ? successor
        : evidence === "empty id"
          ? ""
          : NODE;
    if (evidence === "scratch failure") await writeFile(join(deps.stateDir, "scratch"), "blocked");
    if (evidence === "write failure")
      await mkdir(join(deps.stateDir, "handover", "relinquished-" + NODE + ".tmp"), {
        recursive: true,
      });
    const hold = await lockVenueDatabase(deps.venueDir);
    try {
      if (expected === "mark" || expected === "ask") {
        await expect(moveSetupFiles(deps, source, false)).rejects.toMatchObject({
          code: "restore.successor_unconfirmed",
        });
        if (evidence === "orphan log")
          expect(await readFile(local + "-wal", "utf8")).toBe("unfinished");
        else if (evidence !== "missing") expect(await readdir(deps.venueDir)).toContain("node.db");
      }
      const moving = moveSetupFiles(deps, source, true);
      if (expected === "refuse") {
        await expect(moving).rejects.toMatchObject({
          code: evidence === "write failure" ? "ERR_FS_EISDIR" : "setup.not_ready",
        });
        expect(await readdir(deps.venueDir)).toContain("node.db");
        if (evidence === "open")
          expect(await readFile(venue)).toEqual(await readFile(validated.databasePath));
      } else {
        await moving;
        expect(await readdir(deps.venueDir)).not.toContain("node.db-wal");
        expect(await readdir(deps.venueDir)).not.toContain("node.db");
        if (expected === "mark")
          await expect(requireSuccessorGone(deps, NODE, false)).rejects.toMatchObject({
            code: "restore.successor_unconfirmed",
          });
      }
      expect(await hasRelinquishmentMark(deps.stateDir, NODE)).toBe(expected === "mark");
    } finally {
      hold.release();
    }
  },
);

it("a restore after an interrupted plain reset keeps its new key on startup", async () => {
  const { deps, validated } = await fixture(regime(async () => ({ report: "restored" })));
  await mkdir(deps.venueDir);
  await writeFile(join(deps.venueDir, "venue.db.incoming"), "partial");
  await writeFile(join(deps.stateDir, "secrets.env"), "old key");
  await mkdir(join(deps.stateDir, "module-records"));
  await symlink(deps.venueDir, join(deps.stateDir, "handover"));
  await writeReplacedResetMarker(deps.stateDir, { phase: "wiping", setAside: false });
  const tunnelDir = join(deps.stateDir, "control");
  await mkdir(tunnelDir);
  const reset = { ...deps, tunnelDir, backupsDir: null };
  await expect(finishReplacedReset(reset)).rejects.toMatchObject({
    code: "setup.environment_move_unfinished",
  });
  expect(await readdir(tunnelDir)).toEqual([]);
  expect(await readFile(join(deps.stateDir, "secrets.env"), "utf8")).toBe("old key");
  await rm(join(deps.stateDir, "handover"));
  validated.secretEntries.push({ name: "secrets/secrets.env", bytes: Buffer.from("new key") });
  await writeValidated(validated, deps);
  expect(await finishReplacedReset(reset)).toBe(false);
  expect(await resumeEnvironmentRecovery(deps)).toBeNull();
  expect(await readFile(join(deps.stateDir, "secrets.env"), "utf8")).toBe("new key");
});
