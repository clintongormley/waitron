import * as migrations from "@waitron/migrations";
import {
  TEST_BUCKET,
  TEST_SEALING_KEY,
  TEST_MASTER_KEY,
  bucketRecovery,
} from "../test/bucket-restore-command.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { authorityKey, loadKeyRing, makeMasterKey } from "@waitron/credentials";
import { decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { hashPassword } from "@waitron/identity";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { stageStreamRestore } from "./restore-request.js";
import { recoveryStreamSourceId } from "./recovery-source.js";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import type { AddressInfo } from "node:net";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  openVenueDatabase,
  nodes,
  readCurrentMasterKey,
  saveVenueFields,
  taxpayer,
  stampDeployment,
  withTransaction,
} from "@waitron/db";
import { NODE_MIGRATIONS } from "@waitron/node-db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { fakeModule } from "@waitron/module/src/testing/fake-module.js";
import { decryptArtifact, encryptArtifact } from "./artifact-cipher.js";
import type { ArchiveEntry } from "./backup-archive.js";
import { formatEnvFile } from "./env-file.js";
import * as previewModule from "./recovery-backup-preview.js";
import { sealNodeState, writeSealedStateRow } from "./sealed-state.js";
import { generateNodeKeyPair } from "@waitron/membership";
import { signPointer, writePointer, type BucketConfig, type ObjectStore } from "@waitron/stream";
import { createMemoryObjectStore } from "@waitron/stream/testing/memory-store.js";
import { copyFile, writeFile } from "node:fs/promises";
import { mintMasterKey } from "./testing/master-key.js";
import { writeStreamSettings } from "./stream-host.js";
import { migrationsRootWith } from "./testing/migrations-ahead.js";
import { locationWrittenAt } from "./testing/stream-location.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { masterKeyArchiveBytes, packSealedArchive } from "./testing/master-key-archive.js";
import { previewRecoveryArchive } from "./recovery-backup-preview.js";
import { validateArtifact } from "./restore.js";
import type { StartedServer } from "./boot.js";
import { awaitListening, copyMigrationsRoot, httpsVia } from "./testing/boot-harness.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { placeOnDrive } from "./testing/drive-file.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS],
});
const NODE = "d0000000-0000-4000-8000-000000000001";
const LOCATION = "d0000000-0000-4000-8000-000000000002";
let scratch: string;
let artifact: Uint8Array;
let selectedEntries: ArchiveEntry[];
let oldName: string | null;
let oldMasterKey: string;
const occupied: Server[] = [];
async function occupiedPort(): Promise<number> {
  const server = createServer((_request, response) => {
    response.writeHead(503);
    response.end();
  });
  occupied.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}
const modules = [
  {
    ...fakeModule("core"),
    migrations: { name: "core", table: "__drizzle_migrations_db", from: "../db/drizzle" },
  },
];
beforeEach(async () => {
  await seedPersons(suite.db, {
    displayName: "Backup administrator",
    role: "admin",
    passwordHash: hashPassword("fixture-restore-password"),
  });
  await stampDeployment(suite.db, "preproduction");
  scratch = await mkdtemp(join(tmpdir(), "recovery-preview-"));
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Old venue" });
  await seedVenueSettings(suite.db, {
    name: "Old venue",
    invoiceLocales: ["es-ES"],
  });
  await seedBusinessDay(suite.db, {});
  await suite.db.insert(nodes).values({ id: NODE, name: "Old node" });
  const old = await mintMasterKey(suite.db);
  oldName = old.name;
  oldMasterKey = old.secret;

  const database = join(scratch, "selected.db");
  await rm(database, { force: true });
  await suite.db.archiveTo(database);
  selectedEntries = [
    {
      name: "manifest.json",
      bytes: Buffer.from(
        JSON.stringify({
          manifestVersion: 1,
          createdAt: "2026-10-01T08:00:00.000Z",
          environment: "preproduction",
          modules: { core: 0 },
        }),
      ),
    },
    await nodeDumpEntry(suite.node, scratch),
    {
      name: "secrets/trading.env",
      bytes: Buffer.from(`WAITRON_NODE_ID=${NODE}\n`),
    },
    { name: "secrets/node-key.enc", bytes: Buffer.from("sealed") },
    { name: "secrets/cluster-id", bytes: Buffer.from("cluster") },
    {
      name: "secrets/credentials.key",
      bytes: Buffer.from(Buffer.alloc(32, 7).toString("base64")),
    },
  ];
  artifact = encryptArtifact(
    packSealedArchive(
      [...selectedEntries, { name: "db.dump", bytes: await readFile(database) }],
      decodeMasterKeyCode(oldMasterKey),
    ),
    "archive-key-separate",
  );
});
afterEach(async () => {
  await Promise.all(
    occupied.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    ),
  );
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

function args(key = "archive-key-separate") {
  return {
    artifact,
    recoveryKey: key,
    masterKey: oldMasterKey,
    environment: "preproduction" as const,
    stateDir: scratch,
    stagingDir: scratch,
    migrationsRoot: null,
    modules,
  };
}

it("the backup preview names the copy's master key, not the live venue's newer one", async () => {
  const newer = await mintMasterKey(suite.db);
  expect((await readCurrentMasterKey(suite.db))?.name).toBe(newer.name);
  expect(newer.name).not.toBe(oldName);
  expect(await previewRecoveryArchive(args())).toEqual({
    sourceId: createHash("sha256").update(artifact).digest("hex"),
    createdAt: "2026-10-01T08:00:00.000Z",
    environment: "preproduction",
    nodeId: NODE,
    nodeRecoveryKeyName: oldName,
    taxpayer: { legalName: "Old venue", taxId: "89890001K" },
    venueName: "Old venue",
  });
  expect(await readdir(scratch)).toEqual(["selected.db"]);
});

it("a validated archive's staged folder holds its node copy beside its venue copy", async () => {
  const copy = await validateArtifact(args());
  try {
    expect(await readFile(join(dirname(copy.databasePath), "node.db"))).toEqual(
      Buffer.from(copy.nodeDump),
    );
  } finally {
    await copy.discard();
  }
});

it("a staged folder with no node.db is refused as incomplete, and no node.db is created", async () => {
  const copy = await validateArtifact(args());
  try {
    const folder = dirname(copy.databasePath);
    await rm(join(folder, "node.db"));
    await expect(
      previewModule.readRecoveryCopyPreview(copy, "source", { modules, migrationsRoot: null }),
    ).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "node.dump" },
    });
    expect(await readdir(folder)).not.toContain("node.db");
  } finally {
    await copy.discard();
  }
});

it.each(["damaged", "unmigrated"])("preview refuses a %s node file", async (kind) => {
  const copy = await validateArtifact(args());
  try {
    await writeFile(
      join(dirname(copy.databasePath), "node.db"),
      kind === "damaged" ? "invalid database" : "",
    );
    await expect(
      previewModule.readRecoveryCopyPreview(copy, "source", { modules, migrationsRoot: null }),
    ).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "node.dump" },
    });
  } finally {
    await copy.discard();
  }
});

it.each(["before migration", "on reopen"])("preview never recreates node.db %s", async (phase) => {
  const copy = await validateArtifact(args());
  const folder = dirname(copy.databasePath);
  const migrate = migrations.applyMigrations;
  const spy = vi.spyOn(migrations, "applyMigrations").mockImplementationOnce(async (...params) => {
    if (phase === "on reopen") await migrate(...params);
    await rm(join(folder, "node.db"));
    if (phase === "before migration") await migrate(...params);
  });
  try {
    await expect(
      previewModule.readRecoveryCopyPreview(copy, "source", { modules, migrationsRoot: null }),
    ).rejects.toMatchObject({
      code: "restore.archive_incomplete",
      params: { missing: "node.dump" },
    });
    expect(await readdir(folder)).not.toContain("node.db");
  } finally {
    spy.mockRestore();
    await copy.discard();
  }
});

it("refuses a wrong archive encryption key without treating it as the node credential", async () => {
  await expect(previewRecoveryArchive(args("wrong-node-key"))).rejects.toMatchObject({
    code: "recovery.passphrase_invalid",
  });
});

it("the real setup listener previews the selected copy without restarting or publishing its identity", async () => {
  await mintMasterKey(suite.db);
  const stateDir = join(scratch, "replacement");
  await copyMigrationsRoot(join(scratch, "migrations"));
  const configuredPort = await occupiedPort();
  let server: StartedServer | undefined;
  let closeClient: (() => Promise<void>) | undefined;
  try {
    server = await startServer({
      WAITRON_STATE_DIR: stateDir,
      WAITRON_VENUE_DIR: join(scratch, "empty-venue"),
      WAITRON_MIGRATIONS_DIR: join(scratch, "migrations"),
      WAITRON_LOG_DIR: join(scratch, "logs"),
      WAITRON_HTTP_PORT: String(configuredPort),
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_ENV: "dev",
      WAITRON_DEV_DRIVES_DIR: join(scratch, "drives"),
    });
    const port = httpPort();
    expect(port).not.toBe(configuredPort);
    await awaitListening(port);
    const client = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
    closeClient = client.close;
    // The copy's backup file as a person holds it: made under its own master key.
    const file = masterKeyArchiveBytes(
      decryptArtifact(artifact, "archive-key-separate"),
      decodeMasterKeyCode(oldMasterKey),
    );
    const response = await fetch(`https://127.0.0.1:${port}/setup-api/restore/preview`, {
      ...client.via,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: await placeOnDrive(join(scratch, "drives"), file),
        masterKey: oldMasterKey,
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      nodeId: NODE,
      nodeRecoveryKeyName: oldName,
      taxpayer: { legalName: "Old venue", taxId: "89890001K" },
    });
    const stateFiles = await readdir(stateDir);
    await expect(readFile(join(stateDir, "flows/restore/record.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(stateFiles).not.toContain("trading.env");
    const status = await fetch(`https://127.0.0.1:${port}/setup-api/status`, client.via);
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ provisioned: false, environment: "preproduction" });
    const written = await readFile(join(scratch, "logs/waitron.log"), "utf8");
    expect(written).not.toContain(oldMasterKey);
    expect(written).not.toContain(heldBackupKey(decodeMasterKeyCode(oldMasterKey)).key);
    expect((await fetch(`http://127.0.0.1:${configuredPort}`)).status).toBe(503);
  } finally {
    await closeClient?.();
    await server?.close();
  }
});

it("reviews the downloaded bucket key before explicitly staging its selected bytes and credential", async () => {
  const signer = generateNodeKeyPair();
  const store = createMemoryObjectStore();
  const generation = `gen-0-${NODE}-20261001T080000Z`;
  await writePointer(
    store,
    LOCATION,
    signPointer(
      {
        streamId: LOCATION,
        term: 0,
        nodeId: NODE,
        generation,
        writtenAt: "2026-10-01T08:00:00.000Z",
        recovery: bucketRecovery(signer.publicKey),
      },
      signer.privateKey,
    ),
    null,
  );
  await writeSealedStateRow(
    suite.db,
    NODE,
    sealNodeState(selectedEntries, TEST_SEALING_KEY),
    new Date("2026-10-01T08:00:00.000Z"),
  );
  const database = join(scratch, "bucket-copy.db");
  await suite.db.archiveTo(database);
  const liveName = (await mintMasterKey(suite.db)).name;
  const stateDir = join(scratch, "bucket-preview");
  const selection = {
    bucket: TEST_BUCKET,
    masterKey: TEST_MASTER_KEY,
    stateDir,
    stagingDir: stateDir,
    migrationsRoot: null,
    modules,
    environment: "preproduction",
    litestreamBin: "/unused",
    oldBoxGone: true,
    now: () => new Date("2026-10-14T12:00:00Z"),
    log: () => {},
    openStore: () => store,
    restoreGeneration: async ({ outPath }: { outPath: string }) => {
      await copyFile(database, outPath);
    },
  } as const;
  const result = await previewModule.previewRecoveryStream(selection);
  const preparedDirectory = join(scratch, "prepared-baseline");
  await mkdir(preparedDirectory);
  const preparedDatabase = join(preparedDirectory, "venue.db");
  await copyFile(database, preparedDatabase);
  const beforeOpen = await readFile(preparedDatabase);
  const preparedStore = await openVenueDatabase(preparedDirectory);
  await preparedStore.close();
  const afterOpen = await readFile(preparedDatabase);
  expect([...beforeOpen.subarray(18, 20)]).toEqual([1, 1]);
  expect([...afterOpen.subarray(18, 20)]).toEqual([2, 2]);
  expect(result).toHaveProperty(
    "activationSourceId",
    await recoveryStreamSourceId(preparedDatabase, selectedEntries),
  );
  expect(result).toMatchObject({
    sourceId: expect.stringMatching(/^stream:[a-f0-9]{64}$/),
    createdAt: "2026-10-01T08:00:00.000Z",
    nodeId: NODE,
    nodeRecoveryKeyName: oldName,
    taxpayer: { legalName: "Old venue", taxId: "89890001K" },
  });
  expect((await readCurrentMasterKey(suite.db))?.name).toBe(liveName);
  expect(await readdir(stateDir)).toEqual(["scratch"]);
  expect(await readdir(join(stateDir, "scratch"))).toEqual([]);
  const recoveryOperation = {
    binding: {
      module: "fiscal-verifactu",
      action: "restore",
      eventId: "bucket-event",
      targetNodeId: NODE,
      sourceId: await recoveryStreamSourceId(preparedDatabase, selectedEntries),
    },
    input: { allocation: "opaque", approval: "opaque" },
  };
  const typed = encodeMasterKeyCode(makeMasterKey());
  const credential = { recoveryOperation, nodeRecoverySecret: typed };
  await stageStreamRestore({
    ...selection,
    ...credential,
    selectedSourceId: result.sourceId,
    venueConfirmed: "89890001K",
  });
  expect(await readFile(join(stateDir, "flows/restore/node-key"), "utf8")).toBe(
    authorityKey(decodeMasterKeyCode(typed)).toString("hex"),
  );
  expect(
    JSON.parse(await readFile(join(stateDir, "flows/restore/record.json"), "utf8")).request,
  ).toMatchObject({
    recoveryOperation,
    nodeRecoveryKey: true,
    masterKeyName: oldName,
  });
});

it("a bucket review says when the location was last written, not when its settings were saved", async () => {
  const signer = generateNodeKeyPair();
  const lastWrite = new Date("2026-10-02T08:00:00.000Z");
  const now = new Date("2026-10-14T12:00:00Z");
  const store = await locationWrittenAt(
    signPointer(
      {
        streamId: LOCATION,
        term: 0,
        nodeId: NODE,
        generation: `gen-0-${NODE}-20261001T080000Z`,
        writtenAt: "2026-10-01T08:00:00.000Z",
        recovery: bucketRecovery(signer.publicKey),
      },
      signer.privateKey,
    ),
    lastWrite,
    () => now,
  );
  await writeSealedStateRow(
    suite.db,
    NODE,
    sealNodeState(selectedEntries, TEST_SEALING_KEY),
    new Date("2026-10-01T08:00:00.000Z"),
  );
  const database = join(scratch, "bucket-copy.db");
  await suite.db.archiveTo(database);
  const stateDir = join(scratch, "bucket-last-write");
  const result = await previewModule.previewRecoveryStream({
    bucket: TEST_BUCKET,
    masterKey: TEST_MASTER_KEY,
    stateDir,
    stagingDir: stateDir,
    migrationsRoot: null,
    modules,
    environment: "preproduction",
    litestreamBin: "/unused",
    oldBoxGone: false,
    now: () => now,
    log: () => {},
    openStore: () => store,
    restoreGeneration: async ({ outPath }: { outPath: string }) => {
      await copyFile(database, outPath);
    },
  });
  expect(result.locationWrittenAt).toBe(lastWrite.toISOString());
  expect(result.createdAt).toBe("2026-10-01T08:00:00.000Z");
});

it("the real setup listener reaches both private download previews without staging a restore", async () => {
  const configuredPort = await occupiedPort();
  const stateDir = join(scratch, "remote-replacement");
  await copyMigrationsRoot(join(scratch, "remote-migrations"));
  let server: StartedServer | undefined;
  let closeClient: (() => Promise<void>) | undefined;
  try {
    server = await startServer({
      WAITRON_STATE_DIR: stateDir,
      WAITRON_MIGRATIONS_DIR: join(scratch, "remote-migrations"),
      WAITRON_VENUE_DIR: join(scratch, "remote-empty"),
      WAITRON_LOG_DIR: join(scratch, "remote-logs"),
      WAITRON_HTTP_PORT: String(configuredPort),
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_ENV: "dev",
      WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
    });
    const port = httpPort();
    expect(port).not.toBe(configuredPort);
    await awaitListening(port);
    const client = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
    closeClient = client.close;
    const bucket = await fetch(`https://127.0.0.1:${port}/setup-api/restore-bucket/preview`, {
      ...client.via,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        bucket: { ...TEST_BUCKET, endpoint: "synthetic-invalid-private-address" },
        masterKey: TEST_MASTER_KEY,
      }),
    });
    expect(bucket.status).toBe(400);
    expect((await bucket.json()).error.code).toBe("setup.request_invalid");
    const cloud = await fetch(`https://127.0.0.1:${port}/setup-api/cloud-recovery/preview`, {
      ...client.via,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        pointId: "047bacd4-df70-4881-a835-c6dd75ae7ecf",
        masterKey: TEST_MASTER_KEY,
      }),
    });
    expect(cloud.status).toBe(500);
    expect((await cloud.json()).error.code).toBe("server.internal");
    await expect(readFile(join(stateDir, "flows/restore/record.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await readFile(join(scratch, "remote-logs/waitron.log"), "utf8")).not.toContain(
      "synthetic-invalid-private-address",
    );
    expect((await fetch(`http://127.0.0.1:${configuredPort}`)).status).toBe(503);
  } finally {
    await closeClient?.();
    await server?.close();
  }
});

const VAULT = {
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
};
const FILE_BUCKET = {
  region: "eu-west-1",
  bucket: "venue-copy",
  prefix: "venue",
  accessKeyId: "AKIA",
  secretAccessKey: "secret-0123456789",
};

/** The backup file of a venue whose settings name `bucket`; `alter` changes the copy it holds. */
async function fileNamingLocation(
  bucket: BucketConfig = FILE_BUCKET,
  alter?: string,
): Promise<Uint8Array> {
  await withTransaction(suite.db, async (tx) => {
    await saveVenueFields(tx, { streamId: LOCATION }, null);
    await writeStreamSettings(tx, loadKeyRing(VAULT), bucket, null);
  });
  const database = join(scratch, "with-location.db");
  await suite.db.archiveTo(database);
  if (alter !== undefined) {
    const copy = new DatabaseSync(database);
    try {
      copy.exec(alter);
    } finally {
      copy.close();
    }
  }
  return packSealedArchive(
    [
      ...selectedEntries,
      { name: "secrets/secrets.env", bytes: Buffer.from(formatEnvFile(VAULT)) },
      { name: "db.dump", bytes: await readFile(database) },
    ],
    decodeMasterKeyCode(oldMasterKey),
  );
}

/** A storage server that refuses every request, and what it was asked. */
async function refusingLocation() {
  const asked: string[] = [];
  const location = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    response.writeHead(403);
    response.end();
  });
  occupied.push(location);
  location.listen(0, "127.0.0.1");
  await once(location, "listening");
  return { endpoint: `http://127.0.0.1:${(location.address() as AddressInfo).port}`, asked };
}

const locationLastWritten = (lastWrite: string) =>
  locationWrittenAt(
    signPointer(
      {
        streamId: LOCATION,
        term: 0,
        nodeId: NODE,
        generation: `gen-0-${NODE}-20261001T080000Z`,
        writtenAt: "2026-10-01T08:00:00.000Z",
      },
      generateNodeKeyPair().privateKey,
    ),
    new Date(lastWrite),
  );

async function previewWithLocation(
  store: ObjectStore,
  options: { file?: Uint8Array; migrationsRoot?: string; timeoutMs?: number } = {},
) {
  const { file = await fileNamingLocation(), migrationsRoot = null, timeoutMs } = options;
  return previewRecoveryArchive({
    ...args(),
    migrationsRoot,
    artifact: encryptArtifact(file, "archive-key-separate"),
    liveLocation: { openStore: () => store, timeoutMs },
  });
}

// The file says it was made at 08:00:00.
it.each([
  ["07:00:00.000", false],
  ["08:02:00.000", false],
  ["08:02:01.000", true],
  ["08:03:04.000", true],
])("a location last written at %s: newer than the file, %s", async (time, newer) => {
  const writtenAt = `2026-10-01T${time}Z`;
  const store = await locationLastWritten(writtenAt);
  const preview = await previewWithLocation(store);
  expect(store.calls.at(-1)?.operation).toBe("list");
  expect(preview.liveLocation).toEqual(newer ? { writtenAt, bucket: FILE_BUCKET } : undefined);
  expect(Object.hasOwn(preview, "liveLocation")).toBe(newer);
});

it("a preview that does not ask for the location never opens it", async () => {
  const { endpoint, asked } = await refusingLocation();
  const file = await fileNamingLocation({ ...FILE_BUCKET, endpoint });
  const request = { ...args(), artifact: encryptArtifact(file, "archive-key-separate") };
  const preview = await previewRecoveryArchive(request);
  expect(preview.venueName).toBe("Old venue");
  expect(preview).not.toHaveProperty("liveLocation");
  expect(asked).toEqual([]);
  await previewRecoveryArchive({ ...request, liveLocation: {} });
  expect(asked).toHaveLength(1);
});

it("a location that fails or never answers leaves the preview without it", async () => {
  const failing = await locationLastWritten("2026-10-01T09:00:00.000Z");
  failing.failNext({ operation: "get", error: new Error("denied") });
  const file = await fileNamingLocation();
  const asked = vi.fn();
  const silent: ObjectStore = {
    ...failing,
    get: () => {
      asked();
      return new Promise(() => {});
    },
  };
  for (const store of [failing, silent]) {
    const preview = await previewWithLocation(store, { file, timeoutMs: 1_000 });
    expect(preview.venueName).toBe("Old venue");
    expect(preview).not.toHaveProperty("liveLocation");
  }
  expect(failing.calls.at(-1)?.operation).toBe("get");
  expect(asked).toHaveBeenCalledOnce();
}, 20_000);

it("reads the location's settings from the copy once it has been upgraded", async () => {
  const writtenAt = "2026-10-01T09:00:00.000Z";
  const file = await fileNamingLocation(
    FILE_BUCKET,
    "ALTER TABLE venue_credentials RENAME TO earlier_credentials",
  );
  const preview = await previewWithLocation(await locationLastWritten(writtenAt), {
    file,
    migrationsRoot: migrationsRootWith(join(scratch, "ahead"), {
      core: [
        {
          tag: "9999_one_step_ahead",
          sql: "ALTER TABLE `earlier_credentials` RENAME TO `venue_credentials`;",
        },
      ],
    }),
  });
  expect(preview.liveLocation).toEqual({ writtenAt, bucket: FILE_BUCKET });
});

it("the setup listener's file preview asks the file's own location, whose refusal changes nothing", async () => {
  const { endpoint, asked } = await refusingLocation();
  const file = await fileNamingLocation({ ...FILE_BUCKET, endpoint });
  await copyMigrationsRoot(join(scratch, "migrations"));
  const stateDir = join(scratch, "location-replacement");
  const server = await startServer({
    WAITRON_STATE_DIR: stateDir,
    WAITRON_VENUE_DIR: join(scratch, "location-venue"),
    WAITRON_MIGRATIONS_DIR: join(scratch, "migrations"),
    WAITRON_LOG_DIR: join(scratch, "location-logs"),
    WAITRON_HTTP_PORT: String(await occupiedPort()),
    WAITRON_HTTP_LANDING_PORT: "0",
    WAITRON_ENV: "dev",
    WAITRON_DEV_DRIVES_DIR: join(scratch, "drives"),
  });
  let closeClient: (() => Promise<void>) | undefined;
  try {
    await awaitListening(httpPort());
    const client = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
    closeClient = client.close;
    const post = (path: string, type: string, body: string | Uint8Array<ArrayBuffer>) =>
      fetch(`https://127.0.0.1:${httpPort()}/setup-api/${path}`, {
        ...client.via,
        method: "POST",
        headers: { "content-type": type },
        body,
      });
    const sealed = masterKeyArchiveBytes(file, decodeMasterKeyCode(oldMasterKey));
    const sent = await post(
      "recovery/upload?name=renamed.enc",
      "application/octet-stream",
      Uint8Array.from(sealed),
    );
    const { id } = (await sent.json()) as { id: string };
    for (const chosen of [await placeOnDrive(join(scratch, "drives"), sealed), { uploaded: id }]) {
      asked.length = 0;
      const response = await post(
        "restore/preview",
        "application/json",
        JSON.stringify({ file: chosen, masterKey: oldMasterKey }),
      );
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(JSON.parse(body)).toMatchObject({ venueName: "Old venue" });
      expect(body).not.toContain("liveLocation");
      expect(body).not.toContain(FILE_BUCKET.secretAccessKey);
      expect(asked).toEqual([expect.stringMatching(/^GET \/venue-copy\/venue\//)]);
    }
    expect(await readFile(join(scratch, "location-logs/waitron.log"), "utf8")).not.toContain(
      FILE_BUCKET.secretAccessKey,
    );
  } finally {
    await closeClient?.();
    await server.close();
  }
});
