import { readVenue } from "@waitron/db";
import { hashPassword } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  invoiceSeries,
  nodes,
  openVenueDatabase,
  stampDeployment,
} from "@waitron/db";
import { NODE_MIGRATIONS } from "@waitron/node-db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readOperationAuthority,
  type ModuleOperationInput,
  type WaitronModule,
} from "@waitron/module";
import { fakeModule } from "@waitron/module/src/testing/fake-module.js";
import { bucketRestoreArgs, bucketRestoreEnv } from "../test/bucket-restore-command.js";
import { AppError, decodeMasterKeyCode } from "@waitron/shared";
import { recoveryArchiveSourceId, recoveryStreamSourceId } from "./recovery-source.js";
import { authorityKey } from "@waitron/credentials";
import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { encryptArtifact } from "./artifact-cipher.js";
import { packSealedArchive, stageArchiveFixture } from "./testing/master-key-archive.js";
import { runEntry } from "./node-entry.js";
import { FRESH } from "./recovery-state.js";
import { runRestore } from "./restore-command.js";
import {
  restoreFromArtifactFile,
  type RestoreFileDeps,
  type RestoreOperationRunner,
} from "./restore.js";
import { writeStreamRestore } from "./restore-stream.js";
import {
  runStagedRestore,
  stageRestoreRequest,
  validateArchiveForStaging,
} from "./restore-request.js";
import * as operations from "./recovery-module-operation.js";
const modules = vi.hoisted(() => [] as WaitronModule[]);
vi.mock("./modules.js", () => ({ ALL_MODULES: modules, MODULES_SETTINGS: {} }));
const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS],
});
const NODE = "d0000000-0000-4000-8000-000000000001";
const request = {
  binding: {
    module: "test-regime",
    action: "restore",
    eventId: "restore-42",
    sourceId: "archive-42",
    targetNodeId: NODE,
  },
  input: { signed: "opaque" },
};
const pending = operations as typeof operations & {
  createRecoveryRestoreRunner(
    modules: readonly WaitronModule[],
    operation: typeof request,
    secret: unknown,
  ): RestoreOperationRunner;
};
const kit = {
  version: 2 as const,
  streamId: "c0000000-0000-4000-8000-000000000002",
  bucket: {
    endpoint: "https://s3.example.net",
    region: "eu-west-1",
    bucket: "venue-copy",
    prefix: "waitron/",
    accessKeyId: "AKIAEXAMPLE",
    secretAccessKey: "synthetic-secret-0123456789",
  },
  recoveryKey: "separate backup key",
  pointerSignerPublicKey: "MCowBQYDK2VwAyEA0000000000000000000000000000000000000000000=",
};
let nodeCopy: Awaited<ReturnType<typeof nodeDumpEntry>>;
let root: string;
let stateDir: string;
let databasePath: string;
let operationPath: string;
let nodeKey: string;
let collected: boolean;
let hookEntered: boolean;
let held: ModuleOperationInput | undefined;
let archivePath: string;
const secretEntries = [
  {
    name: "secrets/trading.env",
    bytes: Buffer.from(`WAITRON_NODE_ID=${NODE}\n`),
  },
];
const manifest = {
  manifestVersion: 1 as const,
  createdAt: "2026-10-13T09:00:00.000Z",
  environment: "preproduction" as const,
  modules: {},
};
beforeEach(async () => {
  await stampDeployment(suite.db, "preproduction");
  await seedVenueSettings(suite.db, {
    name: "Original",
    invoiceLocales: ["es"],
  });
  await seedBusinessDay(suite.db, {});
  await suite.db.insert(nodes).values({ id: NODE, name: "Restored" });
  await suite.db.insert(invoiceSeries).values([
    { nodeId: NODE, code: "A", purpose: "standard" },
    { nodeId: NODE, code: "FF", purpose: "full" },
  ]);
  await seedPersons(suite.db, {
    displayName: "Backup administrator",
    role: "admin",
    passwordHash: hashPassword("fixture-restore-password"),
  });
  nodeKey = (await mintMasterKey(suite.db)).secret;
  root = await mkdtemp(join(tmpdir(), "restore-public-input-"));
  stateDir = join(root, "state");
  await mkdir(stateDir);
  databasePath = join(root, "backup.db");
  await suite.db.archiveTo(databasePath);
  nodeCopy = await nodeDumpEntry(suite.node, root);
  operationPath = join(root, "operation.json");
  await writeFile(operationPath, JSON.stringify(request));
  archivePath = join(root, "artifact");
  await writeFile(archivePath, await artifactFor(manifest.environment));
  collected = false;
  hookEntered = false;
  held = undefined;
  modules.splice(0, modules.length, {
    ...fakeModule("test-regime", {
      operations: {
        prepare: async (operation, run) => {
          collected = true;
          expect(operation.input).toEqual({ signed: "opaque" });
          return run({ ...operation, input: "current-evidence" });
        },
      },
    }),
    migrations: { name: "core", table: "__drizzle_migrations_db", from: "../db/drizzle" },
    backup: {
      restore: async (tx, _node, operation) => {
        hookEntered = true;
        held = operation;
        expect(operation?.input).toBe("current-evidence");
        expect(readOperationAuthority(operation!.authority, request.binding)).toEqual({
          operatorId: { kind: "recovery-key", nodeId: NODE, eventId: "restore-42" },
        });
        await seedVenueSettings(tx, { name: "Restored with current evidence" });
        return { report: "restored" };
      },
    },
  });
});
afterEach(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true });
});
async function artifactFor(environment: "preproduction" | "production") {
  return encryptArtifact(
    packSealedArchive(
      [
        {
          name: "manifest.json",
          bytes: Buffer.from(JSON.stringify({ ...manifest, environment })),
        },
        { name: "db.dump", bytes: await readFile(databasePath) },
        nodeCopy,
        ...secretEntries,
        {
          name: "secrets/secrets.env",
          bytes: Buffer.from(
            `WAITRON_CREDENTIALS_KEY=${Buffer.alloc(32, 7).toString("base64")}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`,
          ),
        },
      ],
      decodeMasterKeyCode(nodeKey),
    ),
    kit.recoveryKey,
  );
}
function target() {
  return {
    stateDir,
    venueDir: join(root, "venue"),
    stagingDir: root,
    migrationsRoot: null,
    modules,
    environment: "preproduction" as const,
    log: () => {},
    migrate: async () => {},
  };
}
async function archiveCandidate() {
  return {
    artifact: await readFile(archivePath),
    recoveryKey: kit.recoveryKey,
    masterKey: nodeKey,
    environment: "preproduction" as const,
  };
}
async function restored() {
  const opened = await openVenueDatabase(join(root, "venue"));
  try {
    expect((await readVenue(opened.venue)).name).toBe("Restored with current evidence");
  } finally {
    await opened.close();
  }
  expect(readOperationAuthority(held!.authority, request.binding)).toBeUndefined();
  expect(await readFile(join(stateDir, "trading.env"), "utf8")).toContain(NODE);
}
it("constructs a detached restore runner and authenticates only against the placed database", async () => {
  expect(pending.createRecoveryRestoreRunner).toBeTypeOf("function");
  const submitted = structuredClone(request);
  const runner = pending.createRecoveryRestoreRunner(modules, submitted, nodeKey);
  submitted.binding.eventId = "changed";
  submitted.input.signed = "changed";
  await mintMasterKey(suite.db);
  await restoreFromArtifactFile({
    ...target(),
    artifactPath: archivePath,
    recoveryKey: kit.recoveryKey,
    masterKey: nodeKey,
    withModuleOperations: runner,
  });
  await restored();
});
it.each(["archive", "bucket"])(
  "builds the authenticated runner from %s command environment input",
  async (kind) => {
    const lines: string[] = [];
    const result = await runRestore({
      argv: kind === "archive" ? ["restore", archivePath] : bucketRestoreArgs(kit.bucket),
      env: {
        ...(kind === "bucket" ? bucketRestoreEnv(kit.bucket, nodeKey) : {}),
        WAITRON_STATE_DIR: stateDir,
        WAITRON_VENUE_DIR: join(root, "venue"),
        WAITRON_BACKUP_RECOVERY_KEY: kit.recoveryKey,
        WAITRON_RECOVERY_OPERATION_FILE: operationPath,
        WAITRON_MASTER_KEY: nodeKey,
      },
      out: (line) => {
        lines.push(line);
      },
      restore: (args) =>
        restoreFromArtifactFile({
          ...args,
          ...target(),
          withModuleOperations: args.withModuleOperations,
        }),
      restoreStream: (args) =>
        writeStreamRestore({
          ...args,
          ...target(),
          databasePath,
          entries: [
            { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
            nodeCopy,
            ...secretEntries,
          ],
        }),
    });
    expect(result).toBe(0);
    await restored();
    expect(lines.join("\n")).not.toContain(nodeKey);
    expect(lines.join("\n")).not.toContain(kit.recoveryKey);
  },
);
it.each(["archive", "bucket"])(
  "refuses a wrong master key through the %s command before outside collection or secrets publication",
  async (kind) => {
    const lines: string[] = [];
    const result = await runRestore({
      argv: kind === "archive" ? ["restore", archivePath] : bucketRestoreArgs(kit.bucket),
      env: {
        ...(kind === "bucket" ? bucketRestoreEnv(kit.bucket, WRONG_MASTER_KEY) : {}),
        WAITRON_STATE_DIR: stateDir,
        WAITRON_BACKUP_RECOVERY_KEY: kit.recoveryKey,
        WAITRON_RECOVERY_OPERATION_FILE: operationPath,
        WAITRON_MASTER_KEY: WRONG_MASTER_KEY,
      },
      out: (line) => {
        lines.push(line);
      },
      restore: (args) =>
        restoreFromArtifactFile({
          ...args,
          ...target(),
          withModuleOperations: args.withModuleOperations,
        }),
      restoreStream: (args) =>
        writeStreamRestore({
          ...args,
          ...target(),
          databasePath,
          entries: [
            { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
            nodeCopy,
            ...secretEntries,
          ],
        }),
    });
    expect(result).toBe(1);
    expect(collected).toBe(false);
    expect(hookEntered).toBe(false);
    expect(lines.join("\n")).toContain("promotion.break_glass_invalid");
    await expect(readFile(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
  },
);
it.each(["archive", "stream"] as const)(
  "carries public operation input through a staged %s restart without storing the node key",
  async (kind) => {
    const submitted = structuredClone(request);
    if (kind === "stream")
      await stageRestoreRequest(stateDir, {
        kind: "stream",
        databasePath,
        entries: [
          { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
          nodeCopy,
          ...secretEntries,
        ],
        environment: "preproduction",
        recoveryOperation: submitted,
      });
    else
      await stageArchiveFixture(
        stateDir,
        { ...(await archiveCandidate()), recoveryOperation: submitted },
        modules,
      );
    submitted.binding.eventId = "changed";
    submitted.input.signed = "changed";
    const marker = JSON.parse(await readFile(join(stateDir, "flows/restore/record.json"), "utf8"));
    expect(marker.request.recoveryOperation).toEqual(request);
    expect(JSON.stringify(marker)).not.toContain(nodeKey);
    expect(
      await runStagedRestore(
        { ...target(), recoverySecret: nodeKey } as Parameters<typeof runStagedRestore>[0] & {
          recoverySecret: unknown;
        },
        (args) =>
          restoreFromArtifactFile({
            ...args,
            ...target(),
            withModuleOperations: args.withModuleOperations,
          }),
        (args) =>
          writeStreamRestore({
            ...args,
            ...target(),
            withModuleOperations: args.withModuleOperations,
          }),
      ),
    ).toBe(true);
    await restored();
    expect(
      JSON.parse(await readFile(join(stateDir, "flows/restore/record.json"), "utf8")),
    ).toHaveProperty("phase", "first-start");
  },
);

it.each(["marker", "file"])(
  "reconstructs the staged runner from %s input and the entry process key before starting the server",
  async (source) => {
    await stageArchiveFixture(
      stateDir,
      {
        ...(await archiveCandidate()),
        ...(source === "marker" ? { recoveryOperation: request } : {}),
      },
      modules,
    );
    let started = false;
    const entry = runEntry({
      args: [],
      baseEnv: {
        WAITRON_MASTER_KEY: nodeKey,
        ...(source === "file" ? { WAITRON_RECOVERY_OPERATION_FILE: operationPath } : {}),
      },
      stateDir,
      venueDir: join(root, "venue"),
      log: () => {},
      logDir: join(root, "logs"),
      readRecoveryState: async () => FRESH,
      writeRecoveryState: async () => {},
      withRecoveryLock: (_state, run) => run(),
      runStagedRestore: (deps) =>
        runStagedRestore(deps, (args) =>
          restoreFromArtifactFile({
            ...args,
            ...target(),
            withModuleOperations: args.withModuleOperations,
          }),
        ),
      runStagedReset: async () => false,
      assertNotAhead: async () => {},
      assertReplacementPresent: async () => {},
      lockVenue: async () => ({ release: () => {} }),
      loadBoxEnv: async (env) => env,
      startServer: async () => {
        started = true;
        return { close: async () => {} };
      },
      installShutdownHandlers: () => {},
      scheduleStayedUp: () => {},
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      serveRecovery: async () => {
        throw new Error("unexpected recovery page");
      },
    });
    await expect(entry).resolves.toBeUndefined();
    expect(started).toBe(true);
    await restored();
    expect(await readFile(join(root, "logs", "waitron.log"), "utf8")).not.toContain(nodeKey);
  },
);

it.each(["promote"])(
  "refuses a %s operation before constructing a cold-restore runner",
  (action) => {
    expect(() =>
      pending.createRecoveryRestoreRunner(
        modules,
        { ...request, binding: { ...request.binding, action } },
        nodeKey,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: "module.operation_invalid",
        params: { module: "test-regime" },
      }),
    );
  },
);
it("refuses an unselected restore module before constructing a runner", () => {
  expect(() => pending.createRecoveryRestoreRunner([], request, nodeKey)).toThrowError(
    expect.objectContaining({
      code: "module.operation_invalid",
      params: { module: "test-regime" },
    }),
  );
});
it("refuses a malformed operation before constructing a runner", () => {
  expect(() =>
    pending.createRecoveryRestoreRunner(modules, { ...request, input: undefined }, nodeKey),
  ).toThrowError(
    expect.objectContaining({
      code: "server.config_invalid",
      params: { variable: "WAITRON_RECOVERY_OPERATION_FILE", reason: "invalid_operation" },
    }),
  );
});
it.each(["invalid", "wrong-action"])(
  "preserves the previous staged request when new operation input is %s",
  async (kind) => {
    await stageArchiveFixture(stateDir, await archiveCandidate(), modules);
    const previous = await readFile(join(stateDir, "flows/restore/record.json"));
    const recoveryOperation =
      kind === "invalid"
        ? { ...request, input: undefined }
        : { ...request, binding: { ...request.binding, action: "promote" } };
    await expect(
      stageRestoreRequest(stateDir, {
        artifact: Buffer.from("new"),
        recoveryKey: "replacement",
        environment: "preproduction",
        recoveryOperation,
      }),
    ).rejects.toMatchObject({
      code: "server.config_invalid",
      params: { variable: "WAITRON_RECOVERY_OPERATION_FILE", reason: "invalid_operation" },
    });
    expect(await readFile(join(stateDir, "flows/restore/record.json"))).toEqual(previous);
    expect(await readFile(join(stateDir, "flows/restore/artifact"))).toEqual(
      await readFile(archivePath),
    );
  },
);

it.each(["preproduction", "production"] as const)(
  "a copy's-own request saves the copy's environment, for a %s file copy",
  async (environment) => {
    await stageArchiveFixture(
      stateDir,
      {
        ...(await archiveCandidate()),
        artifact: await artifactFor(environment),
        environment: "copy",
      },
      modules,
    );
    expect(
      JSON.parse(await readFile(join(stateDir, "flows/restore/record.json"), "utf8")).request,
    ).toHaveProperty("environment", environment);
  },
);

it("placement takes a named environment, never the copy's own (checked by typecheck)", () => {
  const place = (deps: RestoreFileDeps) =>
    // @ts-expect-error placement's gate compares the copy with a named environment
    restoreFromArtifactFile({ ...deps, environment: "copy" });
  expect(place).toBeTypeOf("function");
});

it("staging the copy's own environment needs a validation step (checked by typecheck)", async () => {
  const stage = async () =>
    // @ts-expect-error only validation reads the copy's environment
    stageRestoreRequest(stateDir, { ...(await archiveCandidate()), environment: "copy" });
  expect(stage).toBeTypeOf("function");
});

it.each(["archive", "stream"] as const)(
  "authenticates a browser-staged %s node key against the selected copy after a live-key change",
  async (kind) => {
    request.binding.sourceId =
      kind === "stream"
        ? await recoveryStreamSourceId(databasePath, [
            { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
            nodeCopy,
            ...secretEntries,
          ])
        : recoveryArchiveSourceId(await readFile(archivePath));
    const credential = { recoveryOperation: request, nodeRecoverySecret: nodeKey };
    if (kind === "stream")
      await stageRestoreRequest(stateDir, {
        kind: "stream",
        databasePath,
        entries: [
          { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
          nodeCopy,
          ...secretEntries,
        ],
        environment: "preproduction",
        ...credential,
      });
    else
      await stageArchiveFixture(
        stateDir,
        { ...(await archiveCandidate()), ...credential },
        modules,
      );
    const replacementKey = (await mintMasterKey(suite.db)).secret;
    const log = vi.fn();
    await expect(
      runStagedRestore(
        { ...target(), log, recoverySecret: replacementKey },
        (args) =>
          restoreFromArtifactFile({
            ...args,
            ...target(),
            log,
            withModuleOperations: args.withModuleOperations,
          }),
        (args) =>
          writeStreamRestore({
            ...args,
            ...target(),
            log,
            withModuleOperations: args.withModuleOperations,
          }),
      ),
    ).resolves.toBe(true);
    await restored();
    expect(collected).toBe(true);
    expect(hookEntered).toBe(true);
    await expect(readFile(join(stateDir, "flows/restore/node-key"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(nodeKey);
    expect(JSON.stringify(log.mock.calls)).not.toContain(kit.recoveryKey);
  },
);

it.each(["wrong", "outside-refusal"])(
  "refuses a browser-staged key on %s without publishing a trading identity",
  async (mode) => {
    request.binding.sourceId = recoveryArchiveSourceId(await readFile(archivePath));
    await stageRestoreRequest(
      stateDir,
      {
        ...(await archiveCandidate()),
        recoveryOperation: request,
        nodeRecoverySecret: mode === "wrong" ? WRONG_MASTER_KEY : nodeKey,
      },
      (candidate, authority) =>
        validateArchiveForStaging(
          candidate,
          { ...target(), oldBoxGone: true, now: () => new Date() },
          // Leave the wrong node key for the restart to check.
          mode === "wrong" ? undefined : authority,
        ),
    );
    const stagedRequest = await readFile(join(stateDir, "flows/restore/record.json"));
    if (mode === "outside-refusal")
      modules[0] = {
        ...modules[0]!,
        operations: {
          prepare: async () => {
            collected = true;
            throw new AppError("module.operation_invalid", { module: "test-regime" });
          },
        },
      };
    await expect(
      runStagedRestore({ ...target(), recoverySecret: nodeKey }, (args) =>
        restoreFromArtifactFile({
          ...args,
          ...target(),
          withModuleOperations: args.withModuleOperations,
        }),
      ),
    ).rejects.toMatchObject({
      code: mode === "wrong" ? "promotion.break_glass_invalid" : "module.operation_invalid",
    });
    expect(collected).toBe(mode === "outside-refusal");
    expect(hookEntered).toBe(false);
    await expect(readFile(join(stateDir, "trading.env"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(stateDir, "flows/restore/node-key"), "utf8")).toBe(
      authorityKey(decodeMasterKeyCode(mode === "wrong" ? WRONG_MASTER_KEY : nodeKey)).toString(
        "hex",
      ),
    );
    expect(await readFile(join(stateDir, "flows/restore/record.json"))).toEqual(stagedRequest);
  },
);

afterEach(() => {
  request.binding.sourceId = "archive-42";
});
