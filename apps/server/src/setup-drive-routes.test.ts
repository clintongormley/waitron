import { stageRestoreRequest } from "./restore-request.js";
import { attachmentPath } from "./restore-flow.js";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import { Readable } from "node:stream";
import { downloadStorageBackup } from "./restore-storage.js";

import { AppError } from "@waitron/shared";
import * as stream from "@waitron/stream";
import { createMemoryObjectStore } from "@waitron/stream/testing/memory-store.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";
import { backupArchiveKey } from "./backup-keys.js";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdir, mkdtemp, rm, readFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { Hono } from "hono";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { createHostPlaces } from "./box-host-api.js";
import type { BoxHostRequests } from "./box-host-client.js";
import type { RecoveryBackupPreview } from "./recovery-backup-preview.js";
import { receiveRestoreArchive } from "./drive-backup-files.js";
import { mountSetup } from "./setup-api.js";
import { placeOnDrive } from "./testing/drive-file.js";
import { masterKeyArchiveBytes } from "./testing/master-key-archive.js";
import { HELD_MASTER_KEY, HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";

const sockets: TLSSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
});
function tls() {
  const socket = new TLSSocket(new Socket());
  sockets.push(socket);
  return { incoming: { socket } };
}

const PATH = "/setup-api/recovery/drives";
const LIST = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
const DRIVES = [{ drive: "sda1", fileSystem: "exfat", readable: true }] as const;

async function fixture(
  storageList: BoxHostRequests["storageList"] = async () => ({ available: true, drives: DRIVES }),
) {
  const root = await mkdtemp(join(tmpdir(), "setup-drive-list-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const file = await placeOnDrive(root, Uint8Array.from([1, 2, 3]));
  const host = { storageList: vi.fn(storageList), storageRelease: vi.fn() };
  const places = createHostPlaces();
  const app = new Hono();
  mountSetup(
    app,
    { environment: "preproduction", drives: { requests: host, places, root } },
    () => {},
  );
  return { app, host, places, file, root };
}

it("the drive list needs the owner's transport and asks the host as the server", async () => {
  const { app, host, file } = await fixture();
  const plain = await app.request(PATH, LIST);
  expect(plain.status).toBe(403);
  expect(await plain.json()).toEqual({ error: { code: "setup.connection_insecure", params: {} } });
  const foreign = await app.request(
    PATH,
    { ...LIST, headers: { ...LIST.headers, origin: "https://attacker.test" } },
    tls(),
  );
  expect(foreign.status).toBe(403);
  expect(await foreign.json()).toEqual({ error: { code: "setup.owner_required", params: {} } });
  expect(host.storageList).not.toHaveBeenCalled();

  const listed = await app.request(PATH, LIST, tls());
  expect(listed.status).toBe(200);
  expect(listed.headers.get("cache-control")).toBe("no-store");
  expect(await listed.json()).toEqual({
    drives: DRIVES,
    files: [
      {
        drive: "sda1",
        path: file.path,
        size: 3,
        takenAt: "2026-06-01T10:00:00.000Z",
      },
    ],
  });
  expect(host.storageList).toHaveBeenCalledExactlyOnceWith({ source: "server" });
});

it.each([
  ["a body that is not JSON", { "content-type": "text/plain" }, "{}"],
  ["a JSON text sequence", { "content-type": "application/json-seq" }, "{}"],
  ["JSON lines", { "content-type": "application/jsonl" }, "{}"],
  ["a body with a key", { "content-type": "application/json" }, '{"drive":"sda1"}'],
  ["a body over its limit", { "content-type": "application/json" }, `"${"x".repeat(5000)}"`],
])("the drive list refuses %s before asking the host", async (_label, headers, body) => {
  const { app, host } = await fixture();
  const response = await app.request(PATH, { method: "POST", headers, body }, tls());
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field: "body" } },
  });
  expect(host.storageList).not.toHaveBeenCalled();
});

it("the drive list answers box_host.busy while both host places are taken, and the host is never asked", async () => {
  const { app, host, places } = await fixture();
  places.taken = 2;
  const response = await app.request(PATH, LIST, tls());
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: { code: "box_host.busy", params: {} } });
  expect(host.storageList).not.toHaveBeenCalled();
});

it("with no host it answers box_host.unavailable", async () => {
  const { app } = await fixture(async () => ({
    available: false,
    reason: "missing",
    detail: "ENOENT",
  }));
  const response = await app.request(PATH, LIST, tls());
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "box_host.unavailable", params: { reason: "missing", detail: "ENOENT" } },
  });
});

it("the host's own busy answers box_host.busy", async () => {
  const { app } = await fixture(async () => ({
    available: false,
    reason: "refused",
    refusal: "busy",
  }));
  const response = await app.request(PATH, LIST, tls());
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: { code: "box_host.busy", params: {} } });
});

it("a broken host call answers box_host.failed", async () => {
  const { app } = await fixture(async () => ({ available: false, reason: "timeout" }));
  const response = await app.request(PATH, LIST, tls());
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({
    error: { code: "box_host.failed", params: { reason: "timeout" } },
  });
});

it("is unavailable when the box has no host requests", async () => {
  const app = new Hono();
  mountSetup(app, { environment: "preproduction" }, () => {});
  const response = await app.request(PATH, LIST, tls());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
});

it("the drive and storage lists answer while setup's one-at-a-time queue is held", async () => {
  const { root, host, places } = await fixture();
  const coordinator = createFirstSetupCoordinator();
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "preproduction",
      drives: { requests: host, places, root },
      firstSetup: { coordinator, assertOtherAllowed: async () => {} },
    },
    () => {},
  );
  let release!: () => void;
  const held = coordinator.run(() => new Promise<void>((resolve) => (release = resolve)));
  try {
    storageFixture();
    const answers = await Promise.race([
      Promise.all([
        app.request(PATH, LIST, tls()),
        app.request(storagePath, { ...LIST, body: JSON.stringify({ bucket }) }, tls()),
      ]).then((responses) => responses.map((response) => response.status)),
      new Promise((resolve) => setTimeout(() => resolve("waited"), 2000)),
    ]);
    expect(answers).toEqual([200, 200]);
    expect(host.storageList).toHaveBeenCalledOnce();
  } finally {
    release();
    await held;
  }
});

const SECRET = "secret-0123456789";
const PREVIEW: RecoveryBackupPreview = {
  sourceId: "source",
  createdAt: "2026-06-01T10:00:00.000Z",
  environment: "preproduction",
  nodeId: "d0000000-0000-4000-8000-000000000001",
  nodeRecoveryKeyName: null,
  taxpayer: { legalName: "Old venue", taxId: "89890001K" },
  venueName: "Old venue",
};
const LIVE_LOCATION = {
  writtenAt: "2026-06-01T10:03:00.000Z",
  bucket: {
    region: "eu-west-1",
    bucket: "venue-copy",
    prefix: "",
    accessKeyId: "AKIA",
    secretAccessKey: SECRET,
  },
};

async function previewed(
  preview: RecoveryBackupPreview,
  url: string,
  headers: Record<string, string>,
  connection?: ReturnType<typeof tls>,
) {
  const dir = await mkdtemp(join(tmpdir(), "setup-preview-location-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "drives");
  await mkdir(join(dir, "scratch"));
  const file = await placeOnDrive(
    root,
    masterKeyArchiveBytes(Uint8Array.from([1, 2, 3]), HELD_MASTER_KEY),
  );
  const log = vi.fn();
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "preproduction",
      receiveArchive: receiveRestoreArchive(join(dir, "scratch"), root),
      previewRestore: async () => preview,
    },
    log,
  );
  const response = await app.request(
    `${url}/setup-api/restore/preview`,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ file, masterKey: HELD_MASTER_KEY_TEXT }),
    },
    connection,
  );
  expect(response.status).toBe(200);
  expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);
  return response.text();
}

it("a newer location's storage keys reach the page over the owner's connection", async () => {
  const live = { ...PREVIEW, liveLocation: LIVE_LOCATION };
  const body = await previewed(live, "https://box.test", { origin: "https://box.test" }, tls());
  expect(JSON.parse(body)).toEqual(live);
  expect(body.split(SECRET)).toHaveLength(2);
});

it.each([
  ["plain http", "http://box.test", { origin: "http://box.test" }, false],
  ["another origin", "https://box.test", { origin: "https://attacker.test" }, true],
  ["another site", "https://box.test", { "sec-fetch-site": "cross-site" }, true],
])("over %s the page learns of a newer location without its settings", async (...given) => {
  const [, url, headers, encrypted] = given;
  const live = { ...PREVIEW, liveLocation: LIVE_LOCATION };
  const body = await previewed(live, url, headers, encrypted ? tls() : undefined);
  expect(JSON.parse(body)).toEqual({
    ...PREVIEW,
    liveLocation: { writtenAt: LIVE_LOCATION.writtenAt },
  });
  expect(body).not.toContain(SECRET);
  expect(body).not.toContain("secretAccessKey");
});

it("with no newer location the answer holds no storage key", async () => {
  const body = await previewed(PREVIEW, "https://box.test", { origin: "https://box.test" }, tls());
  expect(JSON.parse(body)).toEqual(PREVIEW);
  expect(body).not.toContain("secretAccessKey");
});

const storagePath = "/setup-api/recovery/storage";
const bucket = { ...LIVE_LOCATION.bucket, prefix: "venue" };
const takenAt = "2026-09-24T11:00:00.000Z";
const key = backupArchiveKey(new Date(takenAt), { nodeId: BACKUP_NODE_ID });

function storageFixture() {
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const open = vi.spyOn(stream, "createS3FolderStore").mockReturnValue({
    ...createMemoryObjectStore(),
    listFolders: async () => [],
  });
  const close = vi.fn();
  const files = {
    list: async () =>
      [key, "nested/" + key].map((name) => ({
        key: name,
        size: 301,
        lastModified: new Date(0),
      })),
    close,
    putFile: vi.fn(),
    putBytes: vi.fn(),
    getFile: vi.fn(),
    readStream: vi.fn(),
    deleteMany: vi.fn(),
  };
  vi.spyOn(stream, "createS3FileStore").mockReturnValue(files);
  return { open, files };
}

it("lists storage backups over the owner's transport before asking for a master key", async () => {
  const { app } = await fixture();
  const { open, files } = storageFixture();
  const request = { ...LIST, body: JSON.stringify({ bucket }) };
  expect((await app.request(storagePath, request)).status).toBe(403);
  expect((await app.request(storagePath, LIST, tls())).status).toBe(400);
  expect(open).not.toHaveBeenCalled();
  const answer = await app.request(storagePath, request, tls());
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(await answer.json()).toEqual({
    backups: [{ kind: "file", prefix: "venue", nodeId: BACKUP_NODE_ID, takenAt, key, size: 301 }],
    incomplete: false,
  });
  expect(open).toHaveBeenCalledWith(bucket);
  expect(files.close).toHaveBeenCalledOnce();
});

it("uses the saved secret only for the stopped box's own backup location", async () => {
  const app = new Hono();
  mountSetup(
    app,
    { environment: "preproduction", liveRestoreOnly: true, savedBucket: async () => bucket },
    vi.fn(),
  );
  const { open } = storageFixture();
  const list = (fields: Partial<typeof bucket> & { endpoint?: string }) =>
    app.request(
      storagePath,
      { ...LIST, body: JSON.stringify({ bucket: { ...bucket, secretAccessKey: "", ...fields } }) },
      tls(),
    );
  expect((await list({})).status).toBe(200);
  expect(open).toHaveBeenCalledWith(bucket);
  expect((await list({ endpoint: "https://other.example" })).status).toBe(400);
  expect((await list({ accessKeyId: "other" })).status).toBe(400);
  expect((await list({ bucket: "other", secretAccessKey: "replacement" })).status).toBe(200);
  expect(open).toHaveBeenLastCalledWith({
    ...bucket,
    bucket: "other",
    secretAccessKey: "replacement",
  });
});

it("omits scheduled files a stopped box cannot restore", async () => {
  const app = new Hono();
  mountSetup(app, { environment: "preproduction", liveRestoreOnly: true }, vi.fn());
  storageFixture();
  const answer = await app.request(
    storagePath,
    { ...LIST, body: JSON.stringify({ bucket }) },
    tls(),
  );
  expect(await answer.json()).toEqual({ backups: [], incomplete: false });
});

it("reports a refused file listing like a refused live backup request", async () => {
  const { app } = await fixture();
  const { files } = storageFixture();
  const params = { operation: "list", key: "waitron-", status: 403, name: "AccessDenied" } as const;
  vi.spyOn(files, "list").mockRejectedValue(
    new AppError("backup.destination_request_failed", params),
  );
  const answer = await app.request(
    storagePath,
    { ...LIST, body: JSON.stringify({ bucket }) },
    tls(),
  );
  expect(answer.status).toBe(502);
  expect(await answer.json()).toEqual({ error: { code: "backup.stream_request_failed", params } });
  expect(files.close).toHaveBeenCalledOnce();
});

async function downloadFixture() {
  const { files, open } = storageFixture();
  const dir = await mkdtemp(join(tmpdir(), "restore-storage-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const controller = new AbortController();
  const progress = vi.fn();
  const download = (prefix = "venue", name = key) =>
    downloadStorageBackup(bucket, { prefix, key: name }, dir, controller.signal, progress);
  return { open, files, dir, controller, progress, download };
}

it("downloads a root file without discovering children", async () => {
  const { open, files, download } = await downloadFixture();
  files.readStream.mockResolvedValue(Readable.from([Buffer.alloc(301)]));
  const file = await download();
  await file.dispose();
  expect(open).not.toHaveBeenCalled();
});

it("checks one selected child among 24 without reading siblings or live copies", async () => {
  const { open, files, download } = await downloadFixture();
  const store = createMemoryObjectStore();
  const read = vi.spyOn(stream, "readPointer");
  const listFolders = vi.fn(async () => Array.from({ length: 24 }, (_, i) => String(i)));
  open.mockReturnValue({ ...store, listFolders });
  const list = vi.spyOn(files, "list");
  files.readStream.mockResolvedValue(Readable.from([Buffer.alloc(301)]));
  const file = await download("venue/17");
  await file.dispose();
  expect(listFolders).toHaveBeenCalledOnce();
  expect(list).toHaveBeenCalledOnce();
  expect(read).not.toHaveBeenCalled();
  expect(vi.mocked(stream.createS3FileStore).mock.calls.map(([b]) => b.prefix)).toEqual([
    "venue/17",
    "venue/17",
  ]);
});

it("rejects unlisted files and folders before downloading", async () => {
  const { files, open, download } = await downloadFixture();
  for (const [prefix, name] of [
    ["venue", "nested/" + key],
    ["venue/other", key],
    ["venue", backupArchiveKey(new Date(0), { nodeId: BACKUP_NODE_ID })],
  ] as const) {
    await expect(download(prefix, name)).rejects.toMatchObject({ code: "restore.copy_changed" });
  }
  for (const folders of [
    ["waitron-probe", "other"],
    Array.from({ length: 25 }, (_, i) => String(i)),
    ["0", ...Array<string>(48).fill("waitron-probe")],
  ]) {
    open.mockReturnValue({ ...createMemoryObjectStore(), listFolders: async () => folders });
    for (const prefix of ["venue/" + folders[0], "venue/other/deeper"])
      await expect(download(prefix)).rejects.toMatchObject({ code: "restore.copy_changed" });
  }
  vi.spyOn(files, "list").mockResolvedValue([{ key, size: 0, lastModified: new Date() }]);
  await expect(download()).rejects.toMatchObject({ code: "restore.copy_changed" });
  expect(files.readStream).not.toHaveBeenCalled();
});

it("streams a listed backup into disposable staging with byte counts", async () => {
  const { open, files, dir, progress, download } = await downloadFixture();
  open.mockReturnValue({ ...createMemoryObjectStore(), listFolders: async () => ["scheduled"] });
  vi.mocked(stream.createS3FileStore).mockImplementation(({ prefix }) =>
    prefix === "venue/scheduled"
      ? files
      : { ...files, readStream: async () => Readable.from([Buffer.alloc(301)]) },
  );
  const bytes = Buffer.alloc(301, 42);
  files.readStream.mockResolvedValue(Readable.from([bytes.subarray(0, 100), bytes.subarray(100)]));
  const file = await download("venue/scheduled");
  expect(await readFile(file.artifactPath)).toEqual(bytes);
  expect(progress.mock.calls).toEqual([
    [100, 301],
    [301, 301],
  ]);
  await file.dispose();
  expect(await readdir(dir)).toEqual([]);
});

it("drops a partial backup on disconnect or short read", async () => {
  const { files, dir, controller, progress, download } = await downloadFixture();
  files.readStream.mockImplementation(async () => Readable.from([Buffer.alloc(100)]));
  await expect(download()).rejects.toMatchObject({ code: "restore.copy_changed" });
  progress.mockImplementation(() => controller.abort());
  await expect(download()).rejects.toThrow();
  expect(controller.signal.aborted).toBe(true);
  expect(await readdir(dir)).toEqual([]);
});

it("refuses a larger replacement as a changed copy and removes it", async () => {
  const { files, dir, download } = await downloadFixture();
  files.readStream.mockResolvedValue(Readable.from([Buffer.alloc(302)]));
  await expect(download()).rejects.toMatchObject({ code: "restore.copy_changed" });
  expect(await readdir(dir)).toEqual([]);
});

it("reserves startup space before opening the file", async () => {
  const { files, download } = await downloadFixture();
  vi.spyOn(files, "list").mockResolvedValue([
    { key, size: Number.MAX_SAFE_INTEGER, lastModified: new Date() },
  ]);
  await expect(download()).rejects.toMatchObject({ code: "restore.archive_resource_limit" });
  expect(files.readStream).not.toHaveBeenCalled();
});

async function storageRoute() {
  const { dir, files } = await downloadFixture();
  const coordinator = createFirstSetupCoordinator();
  const recovery = createSetupRecoveryPreparation({
    stateDir: dir,
    venueDir: dir,
    stagingDir: dir,
    modules: [],
    migrationsRoot: null,
    coordinator,
    bucket: { litestreamBin: "/unused", now: () => new Date(), log: () => {} },
  });
  const app = new Hono();
  const reads: Buffer[] = [];
  const inodes: number[] = [];
  mountSetup(
    app,
    {
      environment: "preproduction",
      firstSetup: { coordinator, assertOtherAllowed: async () => {} },
      storageRecovery: recovery,
      receiveArchive: receiveRestoreArchive(dir, undefined, undefined, recovery),
      previewRestore: async (source) => {
        if (source.kind === "archive-file") reads.push(await readFile(source.artifactPath));
        if (source.kind === "archive-file") inodes.push((await stat(source.artifactPath)).ino);
        return PREVIEW;
      },
      stageRestore: async (source) => {
        if (source.kind === "archive-file") reads.push(await readFile(source.artifactPath));
        await stageRestoreRequest(dir, source, async () => ({
          environment: "preproduction" as const,
          adminVerifiers: [],
          masterKeyName: null,
        }));
      },
      clearStagedRecovery: recovery.clearStaged,
      requestRestart: () => {},
      recoveryOperationPath: "/run/recovery-operation.json",
    },
    () => {},
  );
  const download = (name = key) =>
    app.request(
      storagePath + "/download",
      { ...LIST, body: JSON.stringify({ bucket, prefix: "venue", key: name }) },
      tls(),
    );
  return { app, download, reads, files, dir, inodes };
}

it("streams progress to the owner and restores the reviewed bytes without another download", async () => {
  const { app, download, reads, files, dir, inodes } = await storageRoute();
  const bytes = Buffer.from(masterKeyArchiveBytes(Uint8Array.from([42]), HELD_MASTER_KEY));
  vi.spyOn(files, "list").mockResolvedValue([
    { key, size: bytes.length, lastModified: new Date() },
  ]);
  files.readStream.mockResolvedValue(Readable.from([bytes]));
  const plain = await app.request(storagePath + "/download", LIST);
  expect(plain.status).toBe(403);
  const response = await download();
  expect(response.status).toBe(200);
  const lines = (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(lines).toEqual([
    { bytes: bytes.length, total: bytes.length },
    { downloaded: expect.any(String) },
  ]);
  const body = { file: lines[1], masterKey: HELD_MASTER_KEY_TEXT };
  const preview = await app.request(
    "/setup-api/restore/preview",
    { ...LIST, body: JSON.stringify(body) },
    tls(),
  );
  expect(await preview.json()).toEqual(PREVIEW);
  const restore = await app.request(
    "/setup-api/restore",
    { ...LIST, body: JSON.stringify({ ...body, selectedSourceId: "source" }) },
    tls(),
  );
  expect(restore.status).toBe(202);
  expect(reads).toEqual([bytes, bytes]);
  expect(files.readStream).toHaveBeenCalledOnce();
  const saved = attachmentPath(dir, "artifact");
  expect(await readFile(saved)).toEqual(bytes);
  expect(inodes).toEqual([(await stat(saved)).ino]);
  await expect(stat(join(dir, "staged-recovery"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("releases Setup when the progress reader disconnects", async () => {
  const { download, files } = await storageRoute();
  const source = new Readable({ read() {} });
  files.readStream.mockResolvedValue(source);
  const answer = await download();
  expect(answer.status).toBe(200);
  const reader = answer.body!.getReader();
  source.push(Buffer.alloc(10));
  expect((await reader.read()).done).toBe(false);
  expect((await download()).status).toBe(409);
  await reader.cancel();
  expect(source.destroyed).toBe(true);
  expect(await (await download("missing")).json()).toEqual({
    error: { code: "restore.copy_changed", params: {} },
  });
});
