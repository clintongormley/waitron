import { mintSelfSignedServerCert } from "../src/self-signed-cert.js";
import { advanceSeriesTo, seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { receiveRestoreArchive } from "../src/drive-backup-files.js";
import { placeOnDrive } from "../src/testing/drive-file.js";
import { seedModuleSettings } from "./module-settings.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { hashPassword } from "@waitron/identity";
import "undici";
import { sealingPublicKey } from "@waitron/credentials";
import "../src/node-identity.js";
import "../src/box-secrets.js";
import "../src/rebuild-first-start.js";
import "../src/boot.js";
import "../src/testing/free-ports.js";
import "node:net";
import "node:tls";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { copyFile, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, vi, type Mock } from "vitest";
import { invoiceSeries, stampDeployment, withTransaction, type Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { ALL_MODULES } from "@waitron/composition";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { withOperationAuthority, type OperationBinding } from "@waitron/module";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { createHourPreparation } from "@waitron/fiscal-verifactu/src/hour-preparation.js";
import { compareHourClocks } from "@waitron/fiscal-verifactu/src/hour-clock.js";
import { readHourHistory } from "@waitron/fiscal-verifactu/src/hour-history-reader.js";
import { activatePreparedModuleAllocation } from "@waitron/fiscal-verifactu/src/allocation-preparation.js";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import { seedVenueNodes, TAXPAYER_A } from "@waitron/fiscal-verifactu/test/fixtures.js";
import { decodeMasterKeyCode, seriesId } from "@waitron/shared";
import { mintMasterKey } from "../src/testing/master-key.js";
import "../src/recovery-module-operation.js";
import { validateArtifact } from "../src/restore.js";
import {
  createSelectedRecoveryPreparation,
  createInteractiveRecoveryPreparation,
} from "../src/recovery-preparation.js";
import "../src/operation-authentication.js";
import { buildManifest } from "../src/backup-manifest.js";
import { sealFixtureArtifact } from "./fixture-salt.js";
import { heldBackupKey } from "../src/testing/backup-key.js";
import {
  masterKeyArchiveBytes,
  packSealedArchive,
  stageArchiveFixture,
} from "../src/testing/master-key-archive.js";
import { previewRecoveryArchive, previewRecoveryStream } from "../src/recovery-backup-preview.js";
import { restoreFromStream } from "../src/restore-stream.js";
import { recoveryArchiveSourceId, recoveryStreamSourceId } from "../src/recovery-source.js";
import "../src/restore-command.js";
import {
  stageRestoreRequest,
  stageStreamRestore,
  type ArchiveRequest,
  type StreamRestoreRequest,
} from "../src/restore-request.js";
import type { RestoreTarget } from "../src/restore-gate.js";
import { Hono } from "hono";
import { mountSetup } from "../src/setup-api.js";
import { type SetupDeps } from "../src/setup-api-deps.js";
import { eq, sql } from "drizzle-orm";
import "node:child_process";
import "node:util";
import { createHash } from "node:crypto";
import { recordSale } from "@waitron/core";
import { assertValid, computeHuella } from "@waitron/verifactu";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { VerifactuBackend } from "@waitron/fiscal-verifactu/src/backend.js";
import { drain } from "@waitron/fiscal-verifactu/src/drain.js";
import { decodeRegistroRow, fromRegistroRow } from "@waitron/fiscal-verifactu/src/registro-row.js";
import { saleInput, steadyClock } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { createCloudRecoveryClient } from "../src/cloud-recovery.js";
import { generateNodeKeyPair } from "@waitron/membership";
import { signPointer, writePointer } from "@waitron/stream";
import { bucketRecovery, bucketRestoreArgs, bucketRestoreEnv } from "./bucket-restore-command.js";
import { createMemoryObjectStore } from "@waitron/stream/testing/memory-store.js";
import { sealNodeState, writeSealedStateRow } from "../src/sealed-state.js";
import { deriveStreamKey } from "../src/stream-key.js";
import { nodeDumpEntry } from "../src/testing/node-copy.js";
import {
  createFakeTimersHourClock,
  recoverySelectPastWaits,
  selectPastWaits,
  selectPastWaits as selectPastWaits_,
  type HourTestClock,
} from "../src/testing/hour-test-clock.js";
import { SERIES_BASES } from "@waitron/db/testing/series-bases.js";

const mocked = vi.hoisted(() => ({ internet: vi.fn() }));
export const external: { internet: Mock } = mocked;
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: mocked.internet,
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
export const suite = useVenueDb({ migrations: TEST_MIGRATIONS });
export const node = { nodeId: TAXPAYER_A.nodeId, streamId: "a0000000-0000-4000-8000-000000000002" };
export const binding: OperationBinding = {
  module: "fiscal-verifactu",
  action: "restore",
  eventId: "durable-recovery",
  sourceId: "exact-selected-backup",
  targetNodeId: node.nodeId,
};
export const bases = SERIES_BASES;
export const scope = { taxpayerNif: "89890001K", environment: "preproduction" as const };
export let root: string;
export let key: { secret: string; name: string };
/** Over the suite's fake timers; reset before each test. */
export let clock: HourTestClock;
/** Defaults to a browser on another device; a case about the box's own screen sets it. */
export const seams: { requestFromBox: () => boolean } = { requestFromBox: () => false };
const client = () => ({ onBox: seams.requestFromBox() });
/** The box's boot as this suite's restores read it; a restart after a switch-off changes `id`. */
export const boot = { id: "suite-boot" };
const readBoot = () => ({ id: boot.id, ms: performance.now() });
let value: unknown;
const bucketServers = new Set<Server>();
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "hour-recovery-host-"));
  await mkdir(join(root, "state"));
  await mkdir(join(root, "venue"));
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime(new Date("2026-10-16T11:40:00Z"));
  clock = createFakeTimersHourClock();
  seams.requestFromBox = () => false;
  boot.id = "suite-boot";
  external.internet.mockImplementation(async () => ({
    source: "internet",
    result: "unavailable",
    reason: "offline",
  }));
  await seedVenueNodes(suite.db);
  await stampDeployment(suite.db, "preproduction");
  key = await mintMasterKey(suite.db);
  value = null;
  const first = { ...binding, action: "setup", eventId: "original" };
  const setup = createHourPreparation({
    withState: async (_binding, run) =>
      run({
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
      scope,
      bases,
      contextKey: "first",
      history: [{ reference: "empty", complete: true, records: [] }],
      clock: compareHourClocks(
        [
          {
            source: "box",
            result: "usable",
            instantMs: clock.wall(),
            uncertaintyMs: 0,
            wallStartedMs: clock.wall(),
            wallFinishedMs: clock.wall(),
            monotonicStartedMs: clock.monotonic(),
            monotonicFinishedMs: clock.monotonic(),
          },
          {
            source: "browser",
            result: "usable",
            instantMs: clock.wall(),
            uncertaintyMs: 0,
            wallStartedMs: clock.wall(),
            wallFinishedMs: clock.wall(),
            monotonicStartedMs: clock.monotonic(),
            monotonicFinishedMs: clock.monotonic(),
          },
        ],
        Date.parse("2026-10-15T00:00:00Z"),
      ),
    }),
  });
  await withOperationAuthority(first, "administrator", async (authority) => {
    const selected = await selectPastWaits(clock, () =>
      setup.select({
        binding: first,
        authority,
        comparisonId: "comparison",
        confirmed: true,
      }),
    );
    if (selected.status !== "selected") throw new Error("initial selection");
    await setup.prepare({ binding: first, authority, input: selected.input }, (prepared) =>
      withTransaction(suite.db, (tx) => activatePreparedModuleAllocation(tx, node, prepared)),
    );
  });
  await advanceSeriesTo(suite.db, node.nodeId, 123);
  clock.set(Date.parse("2026-10-16T12:40:00Z"));
});
afterEach(async () => {
  vi.useRealTimers();
  external.internet.mockReset();
  for (const server of bucketServers) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  bucketServers.clear();
  if (root) await rm(root, { recursive: true, force: true });
});
export async function host() {
  const roots = { stateDir: join(root, "state"), venueDir: join(root, "venue") };
  const facts = {
    country: "ES",
    taxId: scope.taxpayerNif,
    environment: scope.environment,
    bases,
    contextKey: JSON.stringify([binding, key.name]),
    history: [await withTransaction(suite.db, (tx) => readHourHistory(tx, "preproduction"))],
    oldMachineAbsent: false,
    oldMachineRelinquished: false,
    oldMachineOffline: true,
    noParallelRecovery: true,
    priorActivation: "none" as "none" | "committed",
  };
  const selected = {
    sourceId: binding.sourceId,
    createdAt: "2026-10-16T11:40:00Z",
    environment: "preproduction" as const,
    nodeId: node.nodeId,
    nodeRecoveryKeyName: key.name,
    taxpayer: { legalName: "Selected business", taxId: scope.taxpayerNif },
    venueName: "Selected venue",
    fiscalSelection: {
      country: "ES",
      fiscalTerritory: "ES-common",
      timeZone: "Europe/Madrid",
      module: binding.module,
    },
  };
  const options = {
    ...roots,
    coordinator: createFirstSetupCoordinator(),
    modules: ALL_MODULES.filter((module) => module.name === binding.module),
    binding,
    node,
    secret: key.secret,
    database: () => suite.db,
    nodeDatabase: () => suite.node,
    selected,
    readRecoveryFacts: async () => facts,
    readBoot,
  };
  const service = createSelectedRecoveryPreparation(options);
  const configured = service.modules;
  const prepare = (proposal: unknown, secret = key.secret) =>
    (secret === key.secret
      ? service
      : createSelectedRecoveryPreparation({ ...options, secret })
    ).prepare(proposal, client());
  let comparisonId = "no-comparison";
  const compare = async () => {
    const challenge = (await prepare({ action: "clock-challenge" })) as { id: string };
    const compared = (await prepare({
      action: "compare-clocks",
      browser: { challengeId: challenge.id, instantMs: clock.wall() },
    })) as { id: string };
    comparisonId = compared.id;
    return compared;
  };
  /** One select naming the last comparison, with no wait. */
  const select = () => prepare({ action: "select", comparisonId, confirmed: true });
  /** Compares and selects, repeated past the restore's settle wait. */
  const selectPastWaits = () => recoverySelectPastWaits(clock, service, client());
  return {
    configured,
    facts,
    prepare,
    compare,
    select,
    selectPastWaits,
    roots,
    service,
    selected,
    options,
  };
}
/** A clock comparison through `service`, returning its id for the select that names it. */
export async function compareWith(
  service: { prepare(proposal: unknown, client: { onBox: boolean }): Promise<unknown> },
  onBox = true,
) {
  const challenge = (await service.prepare({ action: "clock-challenge" }, { onBox })) as {
    id: string;
  };
  return (
    (await service.prepare(
      { action: "compare-clocks", browser: { challengeId: challenge.id, instantMs: clock.wall() } },
      { onBox },
    )) as { id: string }
  ).id;
}
/** `sealing`: "master-key" makes the archive a backup file under the venue's master key, as a
 * person holds one; "password" seals it under the fixture's archive password. */
export async function archiveHost(
  kind: "archive" | "stream" = "archive",
  sealing: "password" | "master-key" = "password",
) {
  const f = await host();
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  await seedPersons(suite.db, {
    displayName: "Backup administrator",
    role: "admin",
    passwordHash: hashPassword("fixture-restore-password"),
  });
  const manifest = await buildManifest({
    db: suite.db,
    node: suite.node,
    modules: ALL_MODULES,
    environment: "preproduction",
    now: new Date(),
  });
  const database = join(root, "archive.db");
  await suite.db.archiveTo(database);
  const sourceEntries = [
    { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
    { name: "db.dump", bytes: await readFile(database) },
    await nodeDumpEntry(suite.node, root),
    {
      name: "secrets/trading.env",
      bytes: Buffer.from(`WAITRON_NODE_ID=${node.nodeId}\n`),
    },
    { name: "secrets/node-key.enc", bytes: Buffer.from("synthetic sealed node key") },
    { name: "secrets/cluster-id", bytes: Buffer.from("cluster") },
    {
      name: "secrets/credentials.key",
      bytes: Buffer.from(Buffer.alloc(32, 7).toString("base64")),
    },
  ];
  const masterKey = decodeMasterKeyCode(key.secret);
  const tls = mintSelfSignedServerCert({
    hostnames: ["localhost"],
    ipAddresses: ["127.0.0.1"],
    now: new Date("2026-10-16T11:40:00Z"),
  });
  const plaintext = packSealedArchive(
    [
      ...sourceEntries,
      {
        name: "secrets/secrets.env",
        bytes: Buffer.from(
          `WAITRON_CREDENTIALS_KEY=${Buffer.alloc(32, 7).toString("base64")}\nWAITRON_CREDENTIALS_KEY_VERSION=1\n`,
        ),
      },
      { name: "secrets/tls/ca.crt", bytes: Buffer.from(tls.caCertPem) },
      { name: "secrets/tls/ca.key", bytes: Buffer.from(tls.caKeyPem) },
      { name: "secrets/tls/server.pem", bytes: Buffer.from(tls.serverCertPem + tls.serverKeyPem) },
    ],
    masterKey,
  );
  const artifact =
    sealing === "master-key"
      ? masterKeyArchiveBytes(plaintext, masterKey)
      : sealFixtureArtifact(plaintext, "archive password");
  const restore = {
    ...f.roots,
    stagingDir: root,
    migrationsRoot: null,
    modules: ALL_MODULES,
    environment: "preproduction" as const,
    artifact,
    recoveryKey: sealing === "master-key" ? heldBackupKey(masterKey).key : "archive password",
    masterKey: key.secret,
    log: () => {},
    readBoot,
  };
  let selected = await previewRecoveryArchive(restore);
  const entries = sourceEntries.filter((entry) => entry.name !== "db.dump");
  if (kind === "stream")
    selected = {
      ...selected,
      sourceId: "stream:venue:original-generation",
      activationSourceId: await recoveryStreamSourceId(database, entries),
    };
  const { readRecoveryFacts: omitted, ...base } = f.options;
  void omitted;
  const isolation = {
    oldMachineAbsent: false,
    oldMachineOffline: true,
    noParallelRecovery: true,
  };
  const options = {
    ...base,
    modules: ALL_MODULES,
    selected,
    binding: { ...binding, sourceId: selected.activationSourceId ?? selected.sourceId },
    readIsolation: async () => isolation,
  };
  const service = createSelectedRecoveryPreparation(options);
  const outcome = (await recoverySelectPastWaits(clock, service, client())) as {
    input: unknown;
  };
  return { ...f, restore, options, isolation, service, outcome, database, entries, sealing };
}

/** Exercise the restart admission with the authority supplied by the test. */
export function stageHourFixture(
  stateDir: string,
  request: ArchiveRequest<RestoreTarget> | StreamRestoreRequest,
) {
  return request.kind === "stream"
    ? stageRestoreRequest(stateDir, request)
    : stageArchiveFixture(
        stateDir,
        { ...request, masterKey: key.secret },
        ALL_MODULES,
        null,
        false,
      );
}

export async function archiveCommand(f: Awaited<ReturnType<typeof archiveHost>>) {
  const artifactPath = join(root, "entry.backup.enc");
  const operationPath = join(root, "entry-operation.json");
  const migrationRoot = join(root, "migrations");
  await mkdir(migrationRoot);
  const sets = manifestSets();
  const folders = migrationOptionsFor(sets, null);
  for (const [index, set] of sets.entries())
    await symlink(folders[index]!.migrationsFolder, join(migrationRoot, set.name));
  await writeFile(artifactPath, f.restore.artifact);
  await writeFile(
    operationPath,
    JSON.stringify({ binding: f.options.binding, input: f.outcome.input }),
  );
  return {
    artifactPath,
    operationPath,
    argv: ["restore", artifactPath, "--confirm-old-box-gone", "--confirm-sole-recovery"],
    env: {
      WAITRON_ENV: "dev",
      WAITRON_STATE_DIR: f.roots.stateDir,
      WAITRON_VENUE_DIR: f.roots.venueDir,
      WAITRON_MIGRATIONS_DIR: migrationRoot,
      WAITRON_BACKUP_RECOVERY_KEY: "archive password",
      WAITRON_RECOVERY_OPERATION_FILE: operationPath,
      WAITRON_MASTER_KEY: key.secret,
    },
    readBoot,
  };
}

/** `given`: an archive host already built in this test, whose hour choice this one sits beside. */
export async function bucketCommand(given?: Awaited<ReturnType<typeof archiveHost>>) {
  const f = given ?? (await archiveHost("stream"));
  const command = await archiveCommand(f);
  const signer = generateNodeKeyPair();
  const generation = `gen-0-${node.nodeId}-20261016T124000Z`;
  const bucket = {
    endpoint: "",
    region: "eu-west-1",
    bucket: "synthetic-hour-recovery",
    prefix: "",
    accessKeyId: "synthetic-access",
    secretAccessKey: "synthetic-secret",
  };
  const recoveryKey = heldBackupKey(decodeMasterKeyCode(key.secret), 2).key;
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://local");
    if (url.searchParams.has("list-type")) {
      const objectKey = `${url.searchParams.get("prefix")}0000/0000000000000001-0000000000000001.ltx`;
      res.setHeader("content-type", "application/xml");
      res.end(
        `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>${objectKey}</Key></Contents></ListBucketResult>`,
      );
    } else if (
      req.headers.range === "bytes=0-0" &&
      req.headers["x-amz-server-side-encryption-customer-key"] ===
        deriveStreamKey(recoveryKey, node.streamId)
    ) {
      res.writeHead(206);
      res.end(Buffer.from([0]));
    } else {
      res.writeHead(403);
      res.end();
    }
  });
  bucketServers.add(server);
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  bucket.endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await writeSealedStateRow(
    suite.db,
    node.nodeId,
    sealNodeState(f.entries, sealingPublicKey(decodeMasterKeyCode(key.secret))),
    new Date(),
  );
  await suite.db.archiveTo(f.database);
  const store = createMemoryObjectStore({ now: () => new Date() });
  await writePointer(
    store,
    node.streamId,
    signPointer(
      {
        streamId: node.streamId,
        nodeId: node.nodeId,
        generation,
        term: 0,
        writtenAt: new Date().toISOString(),
        recovery: bucketRecovery(signer.publicKey, key.secret),
      },
      signer.privateKey,
    ),
    null,
  );
  const selected = await previewRecoveryStream({
    ...f.restore,
    bucket,
    masterKey: key.secret,
    oldBoxGone: true,
    now: () => new Date(),
    litestreamBin: "/unused",
    openStore: () => store,
    restoreGeneration: async ({ outPath }) => {
      await copyFile(f.database, outPath);
    },
  });
  const operationBinding = {
    ...f.options.binding,
    sourceId: selected.activationSourceId!,
    eventId: "bucket-entry",
  };
  clock.set(Date.parse("2026-10-16T13:40:00Z"));
  const service = createSelectedRecoveryPreparation({
    ...f.options,
    binding: operationBinding,
    selected,
  });
  const outcome = (await recoverySelectPastWaits(clock, service, client())) as {
    input: unknown;
  };
  await writeFile(
    command.operationPath,
    JSON.stringify({ binding: operationBinding, input: outcome.input }),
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
  const failures: unknown[] = [];
  return {
    f,
    command,
    bucket,
    recoveryKey,
    selected,
    failures,
    deps: {
      env: Object.assign(command.env, bucketRestoreEnv(bucket, key.secret)),
      argv: [
        ...bucketRestoreArgs(bucket),
        "--confirm-venue",
        scope.taxpayerNif,
        "--confirm-old-box-gone",
        "--confirm-sole-recovery",
      ],
      openStore: () => store,
      restoreStream: (args: Parameters<typeof restoreFromStream>[0]) =>
        restoreFromStream({
          ...args,
          restoreGeneration: async ({ outPath }) => {
            await copyFile(f.database, outPath);
          },
        }).catch((error) => {
          failures.push(error);
          throw error;
        }),
    },
  };
}

export function agreeInternet() {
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
}

export function restoreApp(deps: Partial<SetupDeps> = {}) {
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "preproduction",
      firstSetup: {
        coordinator: createFirstSetupCoordinator(),
        assertOtherAllowed: async () => {},
      },
      receiveArchive: (request, options) =>
        receiveRestoreArchive(join(root, "received"), hostDrives())(request, options),
      requestRestart() {},
      requestFromBox: () => seams.requestFromBox(),
      ...deps,
    },
    () => {},
  );
  return app;
}

/** The drives folder {@link restoreApp} reads; a test booting a server passes it as `drivesRoot`. */
export function hostDrives(): string {
  return join(root, "drives");
}

/** The page's request to stage `bytes`, a backup file on a USB drive in {@link hostDrives}, for
 * restore event `eventId`, opened with the master key. */
export async function stageRequest(bytes: Uint8Array, eventId: string): Promise<RequestInit> {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      file: await placeOnDrive(hostDrives(), bytes),
      request: {
        eventId,
        source: { kind: "archive", masterKey: key.secret },
      },
    }),
  };
}

/** Restore backup's request for `f`'s file on a USB drive {@link restoreApp} reads, which sends
 * the master key: `f` must be sealed under it. */
export async function archiveRequest(
  f: Awaited<ReturnType<typeof archiveHost>>,
  context: unknown,
): Promise<RequestInit> {
  if (f.sealing !== "master-key")
    throw new Error(
      'archiveRequest sends the master key: build its archive with archiveHost(kind, "master-key")',
    );
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      file: await placeOnDrive(hostDrives(), f.restore.artifact),
      masterKey: key.secret,
      selectedSourceId: recoveryArchiveSourceId(f.restore.artifact),
      oldBoxGone: "1",
      recoveryOperation: { binding: f.options.binding, input: f.outcome.input },
      recoveryContext: context,
    }),
  };
}

/**
 * Stages a bucket restore through `/setup-api/restore-bucket` and the real stream staging, reading
 * the bucket through stand-ins: an in-memory store, and a copy of the host's database in place of
 * Litestream. `given`: as `bucketCommand`'s.
 */
export async function stageBucketRoute(given?: Awaited<ReturnType<typeof archiveHost>>) {
  const { f, command, deps, bucket, selected } = await bucketCommand(given);
  const recoveryContext = {
    selectedSourceId: selected.sourceId,
    oldBoxGone: true,
    soleRecovery: true,
  };
  const app = restoreApp({
    stageBucketRestore: (input) =>
      stageStreamRestore({
        ...f.restore,
        ...input,
        litestreamBin: "/unused",
        now: () => new Date(),
        openStore: deps.openStore,
        restoreGeneration: async ({ outPath }) => {
          await copyFile(f.database, outPath);
        },
      }),
  });
  const response = await app.request("https://box.test/setup-api/restore-bucket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket,
      masterKey: key.secret,
      selectedSourceId: selected.sourceId,
      oldBoxGone: true,
      venueConfirmed: scope.taxpayerNif,
      recoveryOperation: JSON.parse(await readFile(command.operationPath, "utf8")),
      nodeRecoverySecret: key.secret,
      recoveryContext,
    }),
  });
  expect(response.status, await response.clone().text()).toBe(202);
  return { f, recoveryContext };
}

export async function recordedRecoveryRows(db: Database) {
  return {
    sales: (await db.execute(sql`select * from sales order by id`)).rows,
    lines: (await db.execute(sql`select * from sale_lines order by sale_id, line_no`)).rows,
    tenders: (await db.execute(sql`select * from tenders order by id`)).rows,
    settlements: (await db.execute(sql`select * from sale_settlements order by id`)).rows,
    records: (await db.execute(sql`select * from verifactu_records order by secuencia`)).rows,
    submissions: (await db.execute(sql`select * from verifactu_submissions order by registro_id`))
      .rows,
  };
}

export async function recoveryInvoices() {
  const clock = {
    ...steadyClock,
    now: () => ({ ...steadyClock.now(), instant: new Date(), offsetMinutes: 120 }),
  };
  const aeat = createFakeAeat({ serverNow: new Date() });
  const backend = new VerifactuBackend({
    db: suite.db,
    clock,
    deploymentEnvironment: "preproduction",
    environment: "preproduction",
  });
  const [standard] = await suite.db
    .select(seriesWithNextNumber)
    .from(invoiceSeries)
    .where(eq(invoiceSeries.code, "A-0CNNY"));
  const sell = () =>
    withTransaction(suite.db, (tx) =>
      recordSale(
        tx,
        backend,
        saleInput({
          nodeId: node.nodeId,
          seriesId: seriesId(standard!.id),
          clock,
          settlement: {
            kind: "immediate",
            tenders: [
              { method: "card", amount: "16.31", tipAmount: "1.90", settledAt: new Date() },
            ],
          },
        }),
      ),
    );
  await sell();
  expect(
    (
      await drain(
        {
          db: suite.db,
          resolveClient: async () => aeat.client(),
          environment: "preproduction",
          skipRetryMs: 300_000,
        },
        new Date(),
      )
    ).recordsAccepted,
  ).toBe(1);
  await sell();
  const rows = await recordedRecoveryRows(suite.db);
  expect(rows.records.map((row) => row.num_serie_factura)).toEqual(["A-0CNNY/123", "A-0CNNY/124"]);
  expect(rows.submissions.find((row) => row.registro_id === rows.records[0]?.id)).toMatchObject({
    estado: "aceptado",
    intentos: 1,
    csv: expect.any(String),
  });
  expect(rows.submissions.find((row) => row.registro_id === rows.records[1]?.id)).toMatchObject({
    estado: "pendiente",
    intentos: 0,
    csv: null,
  });
  for (const row of rows.records) {
    const record = fromRegistroRow(decodeRegistroRow(row));
    assertValid(record);
    expect(computeHuella(record)).toBe(row.huella);
  }
  return rows;
}

export async function managedHttp(f: Awaited<ReturnType<typeof archiveHost>>) {
  const pointId = "047bacd4-df70-4881-a835-c6dd75ae7ecf";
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
  const expiresAt = new Date(Date.now() + 900_000).toISOString();
  const options = {
    stateDir: f.roots.stateDir,
    origin: "https://cloud.example.test",
    environment: "preproduction" as const,
    fetch: async (url: string | URL | Request, init?: RequestInit) => {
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
          location: { endpoint: "https://store.example.test", bucket: "copy", region: "local" },
          credentials: {
            accessKeyId: "unused",
            secretAccessKey: "unused",
            sessionToken: "unused",
          },
          recoveryKey: "archive password",
          expiresAt,
          operationExpiresAt: expiresAt,
        });
      if (action === "restored") return Response.json({ status: "restored" });
      throw new Error(`unexpected recovery action ${action}`);
    },
    download: async (_grant: unknown, path: string) => writeFile(path, f.restore.artifact),
  };
  const client = () => createCloudRecoveryClient(options);
  await client().start();
  await client().status();
  const app = restoreApp({
    cloudRecovery: client(),
    stageRestore: (request) => stageArchiveFixture(f.roots.stateDir, request),
  });
  const context = {
    selectedSourceId: f.options.selected.sourceId,
    oldBoxGone: true,
    soleRecovery: true,
  };
  const response = await app.request("https://box.test/setup-api/cloud-recovery/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pointId,
      masterKey: key.secret,
      oldBoxGone: true,
      recoveryOperation: { binding: f.options.binding, input: f.outcome.input },
      nodeRecoverySecret: key.secret,
      recoveryContext: context,
    }),
  });
  expect(response.status).toBe(202);
  return { client, pointId, context };
}

export async function interactiveHost() {
  const f = await archiveHost();
  clock.set(Date.parse("2026-10-16T13:40:00Z"));
  const coordinator = createFirstSetupCoordinator();
  const options = {
    ...f.roots,
    coordinator,
    modules: ALL_MODULES,
    migrationsRoot: null,
    readBoot,
  };
  const session = createInteractiveRecoveryPreparation(options);
  const request = {
    binding: { ...f.options.binding, eventId: "interactive-browser" },
    context: {
      selectedSourceId: f.options.selected.sourceId,
      oldBoxGone: true,
      soleRecovery: true,
    },
    nodeRecoverySecret: key.secret,
    proposal: { action: "clock-challenge" },
  };
  const invoke = async (
    proposal: unknown,
    override: Partial<typeof request> = {},
    current = session,
  ) => {
    const copy = await validateArtifact(f.restore);
    try {
      return await coordinator.run((hold) =>
        current.prepare(
          copy,
          f.options.selected.sourceId,
          { ...request, ...override, proposal },
          hold,
          client(),
        ),
      );
    } finally {
      await copy.discard();
    }
  };
  let comparisonId = "no-comparison";
  const compare = async (override: Partial<typeof request> = {}) => {
    const challenge = (await invoke({ action: "clock-challenge" }, override)) as { id: string };
    const compared = (await invoke(
      { action: "compare-clocks", browser: { challengeId: challenge.id, instantMs: clock.wall() } },
      override,
    )) as { id: string };
    comparisonId = compared.id;
    return compared;
  };
  /** One select naming the last comparison, with no wait. */
  const select = (override: Partial<typeof request> = {}, current = session) =>
    invoke({ action: "select", comparisonId, confirmed: true }, override, current);
  /** Compares and selects, repeated past the restore's settle wait. */
  const selectPastWaits = (override: Partial<typeof request> = {}) =>
    selectPastWaits_(clock, async () => {
      await compare(override);
      return select(override);
    });
  return { ...f, session, options, request, invoke, compare, select, selectPastWaits };
}
