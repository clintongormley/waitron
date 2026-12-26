import { once } from "node:events";
import { Agent, createServer, request as httpsRequest } from "node:https";
import type { IncomingMessage } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getRequestListener } from "@hono/node-server";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { mintMtlsMaterial } from "@waitron/server-kit/testing/mtls.js";
import { AppError } from "@waitron/shared";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { backupArchiveKey } from "./backup-keys.js";
import { receiveRestoreArchive } from "./drive-backup-files.js";
import { attachRequestReceiveLimits } from "./request-receive-limits.js";
import { RESTORE_STAGING_DIR } from "./restore-staging-dirs.js";
import { emptyScratch } from "./scratch.js";
import { mountSetup } from "./setup-api.js";
import type { SetupDeps } from "./setup-api-deps.js";
import {
  createUploadedBackupStore,
  type UploadedBackup,
  type UploadedBackupLimits,
} from "./setup-uploaded-backup.js";
import { placeOnDrive } from "./testing/drive-file.js";
import { masterKeyArchiveBytes } from "./testing/master-key-archive.js";
import { HELD_MASTER_KEY, HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";

const PATH = "/setup-api/recovery/upload";
const FILE = { "content-type": "application/octet-stream" };
const NAME = backupArchiveKey(new Date("2026-06-01T10:00:00Z"), {
  nodeId: "d0000000-0000-4000-8000-000000000001",
});
const material = mintMtlsMaterial();
const archive = (tail = "body") => Buffer.concat([Buffer.from("WBK1\x02"), Buffer.from(tail)]);

async function fixture(limits: UploadedBackupLimits = {}, more: Partial<SetupDeps> = {}) {
  const stateDir = await mkdtemp(join(tmpdir(), "setup-upload-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const staging = join(stateDir, RESTORE_STAGING_DIR);
  const store = createUploadedBackupStore(staging, limits);
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "preproduction",
      uploadedBackup: store,
      receiveArchive: receiveRestoreArchive(staging, undefined, store),
      ...more,
    },
    () => {},
  );
  const server = createServer(
    { key: material.serverKeyPem, cert: material.serverCertPem },
    getRequestListener(app.fetch),
  );
  attachRequestReceiveLimits(server);
  const bound = await retainHttpListener("127.0.0.1", server);
  onTestFinished(async () => {
    server.closeAllConnections();
    await bound.close();
  });
  const agent = new Agent({ ca: material.caPem, keepAlive: true });
  onTestFinished(() => agent.destroy());

  function open(path: string, method = "POST", headers: Record<string, string> = FILE) {
    const client = httpsRequest({
      host: bound.host,
      port: bound.port,
      agent,
      path,
      method,
      headers,
    });
    onTestFinished(() => void client.destroy());
    const answer = (async () => {
      const [response] = (await once(client, "response")) as [IncomingMessage];
      const chunks: Buffer[] = [];
      for await (const chunk of response) chunks.push(chunk as Buffer);
      return {
        status: response.statusCode,
        cache: response.headers["cache-control"],
        body: JSON.parse(Buffer.concat(chunks).toString()) as unknown,
      };
    })();
    answer.catch(() => {});
    client.on("error", () => {});
    return { client, answer };
  }
  const send = async (bytes: Uint8Array, name = NAME) => {
    const { client, answer } = open(`${PATH}?name=${encodeURIComponent(name)}`);
    client.end(bytes);
    return answer;
  };
  const current = async () => {
    const { client, answer } = open(PATH, "GET", {});
    client.end();
    return answer;
  };
  /** An upload whose first bytes the box has written, and which has not ended. */
  const begin = async () => {
    const before = await held();
    const running = open(`${PATH}?name=${NAME}`);
    running.client.write(archive());
    await vi.waitFor(async () => {
      const [arriving] = (await held()).filter((dir) => !before.includes(dir));
      expect(await readdir(join(staging, arriving!))).toHaveLength(1);
    });
    return running;
  };
  const held = () => readdir(staging).catch(() => [] as string[]);
  return { stateDir, store, open, send, current, begin, held };
}
const code = (error: string) => ({ error: { code: error, params: {} } });

it("keeps the file that arrived last and tells a reloaded page about it", async () => {
  const f = await fixture();
  expect(await f.current()).toEqual({ status: 200, cache: "no-store", body: null });
  const first = await f.send(archive());
  expect(first).toEqual({
    status: 200,
    cache: "no-store",
    body: {
      id: expect.any(String),
      name: NAME,
      size: 9,
      takenAt: "2026-06-01T10:00:00.000Z",
    },
  });
  expect((await f.current()).body).toEqual(first.body);

  const renamed = await f.send(archive("newer"), "‮mi  copia\n(1).enc");
  expect(renamed.body).toEqual({ id: expect.any(String), name: "mi copia (1).enc", size: 10 });
  expect((renamed.body as UploadedBackup).id).not.toBe((first.body as UploadedBackup).id);
  expect((await f.current()).body).toEqual(renamed.body);
  expect(await f.held()).toHaveLength(1);

  const long = (await f.send(archive(), "a".repeat(300))).body as UploadedBackup;
  expect(long.name).toBe("a".repeat(255));
});

it("a reader keeps the file it took when a newer one replaces it", async () => {
  const f = await fixture();
  const first = (await f.send(archive("first"))).body as UploadedBackup;
  const taken = await f.store.take(first.id);
  expect(taken.byteLength).toBe(10);
  const second = (await f.send(archive("second"))).body as UploadedBackup;
  expect(await readFile(taken.artifactPath)).toEqual(archive("first"));
  await expect(f.store.take(first.id)).rejects.toMatchObject({ code: "restore.copy_changed" });

  const moved = await f.store.take(second.id);
  await rm(moved.artifactPath);
  await moved.dispose();
  const again = await f.store.take(second.id);
  expect(await readFile(again.artifactPath)).toEqual(archive("second"));
  await again.dispose();
  await again.dispose();
  await taken.dispose();
  expect(await f.held()).toHaveLength(1);
});

it("a file replaced while a reader is taking it is refused, leaving nothing behind", async () => {
  const f = await fixture();
  const { id } = (await f.send(archive())).body as UploadedBackup;
  // The folder goes under the reader, as a replacement removes it.
  await rm(join(f.stateDir, RESTORE_STAGING_DIR), { recursive: true });
  await expect(f.store.take(id)).rejects.toMatchObject({ code: "restore.copy_changed" });
  expect(await f.held()).toEqual([]);
});

it("the start's clean-up of the scratch folder takes the uploaded file", async () => {
  const f = await fixture();
  const { id } = (await f.send(archive())).body as UploadedBackup;
  await emptyScratch(f.stateDir, () => {});
  expect(await f.held()).toEqual([]);
  const restarted = createUploadedBackupStore(join(f.stateDir, RESTORE_STAGING_DIR));
  await expect(restarted.take(id)).rejects.toMatchObject({ code: "restore.copy_changed" });
});

// Each body is sent without ending the request, so an answer proves the box did not wait for more.
it.each([
  ["a declared length over the limit", { maxBytes: 99 }, 100, "", 413, "restore.upload_too_large"],
  ["more bytes than the limit", { maxBytes: 8 }, null, archive(), 413, "restore.upload_too_large"],
  ["a configuration export", {}, 100, "WBK1\x01", 422, "restore.upload_not_backup"],
  ["another kind of file", {}, 100, "%PDF-", 422, "restore.upload_not_backup"],
  ["no room for its length", { reserveBytes: 2 ** 60 }, 9, "", 507, "restore.upload_no_space"],
  [
    "no room as it comes",
    { reserveBytes: 2 ** 60 },
    null,
    archive(),
    507,
    "restore.upload_no_space",
  ],
] as const)("refuses %s, keeping nothing", async (_label, limits, length, bytes, status, error) => {
  const f = await fixture(limits);
  for (let attempt = 0; attempt < 2; attempt++) {
    const { client, answer } = f.open(PATH, "POST", {
      ...FILE,
      ...(length === null ? {} : { "content-length": String(length) }),
    });
    client.flushHeaders();
    if (bytes.length > 0) client.write(bytes);
    expect(await answer).toEqual({ status, cache: "no-store", body: code(error) });
    // The rest of a refused file never holds the connection.
    if (!client.socket!.destroyed) await once(client.socket!, "close");
    expect(await f.held()).toEqual([]);
  }
});

it.each(["", "WBK1"])("a file that ends at %j is not a backup", async (bytes) => {
  const f = await fixture();
  expect(await f.send(Buffer.from(bytes))).toMatchObject({
    status: 422,
    body: code("restore.upload_not_backup"),
  });
  expect(await f.held()).toEqual([]);
});

it("reads the kind of file from its first bytes however they are split", async () => {
  const f = await fixture();
  const { client, answer } = f.open(PATH);
  for (const byte of archive()) {
    client.write(Buffer.from([byte]));
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  client.end();
  expect(await answer).toMatchObject({ status: 200, body: { size: 9 } });
});

it("refuses a second upload beside a running one, and takes one once that is cancelled", async () => {
  const f = await fixture();
  const kept = await f.send(archive("kept"));
  const running = await f.begin();
  const second = f.open(PATH);
  second.client.flushHeaders();
  expect(await second.answer).toMatchObject({
    status: 409,
    body: code("restore.upload_in_progress"),
  });
  running.client.destroy();
  await vi.waitFor(async () => expect(await f.held()).toHaveLength(1));
  expect((await f.current()).body).toEqual(kept.body);
  await vi.waitFor(async () => expect((await f.send(archive())).status).toBe(200));
  expect(await f.held()).toHaveLength(1);
});

it("is refused while a new restaurant is being set up, before the file and after it", async () => {
  let refusing = true;
  const f = await fixture(
    {},
    {
      firstSetup: {
        coordinator: createFirstSetupCoordinator(),
        assertOtherAllowed: async () => {
          if (refusing) throw new AppError("setup.attempt_conflict", {});
        },
      },
    },
  );
  const refused = { status: 409, body: code("setup.attempt_conflict") };
  const early = f.open(PATH);
  early.client.flushHeaders();
  expect(await early.answer).toMatchObject(refused);

  refusing = false;
  const kept = await f.send(archive("kept"));
  const running = await f.begin();
  refusing = true;
  running.client.end();
  expect(await running.answer).toMatchObject(refused);
  expect(await f.held()).toHaveLength(1);
  expect((await f.current()).body).toEqual(kept.body);
});

const REVIEW_KEYS = { masterKey: HELD_MASTER_KEY_TEXT };
it.each([
  ["review", "/setup-api/restore/preview", REVIEW_KEYS, 200],
  [
    "the check page",
    "/setup-api/recovery/stage",
    { request: { eventId: "event", source: { kind: "archive", ...REVIEW_KEYS } } },
    200,
  ],
  ["restore", "/setup-api/restore", { ...REVIEW_KEYS, selectedSourceId: "reviewed" }, 202],
] as const)(
  "%s keeps reading the uploaded file it was asked for, and the replaced file is refused after",
  async (_label, path, fields, status) => {
    const sealed = (byte: number) =>
      masterKeyArchiveBytes(Uint8Array.from([byte]), HELD_MASTER_KEY);
    const [first, second] = [sealed(1), sealed(2)];
    const read: Buffer[] = [];
    // Each reader opens the file only once a newer upload has replaced it.
    const work = async (source: object) => {
      expect((await f.send(second)).status).toBe(200);
      read.push(await readFile((source as { artifactPath: string }).artifactPath));
    };
    const f = await fixture(
      {},
      {
        firstSetup: {
          coordinator: createFirstSetupCoordinator(),
          assertOtherAllowed: async () => {},
        },
        previewRestore: async (source) => (await work(source), { sourceId: "first" }) as never,
        stageRecovery: async (_event, source) => (await work(source), { stagedId: "staged" }),
        stageRestore: work,
        requestRestart: () => {},
        recoveryOperationPath: "/run/recovery-operation.json",
      },
    );
    const { id } = (await f.send(first)).body as UploadedBackup;
    const ask = async () => {
      const { client, answer } = f.open(path, "POST", { "content-type": "application/json" });
      client.end(JSON.stringify({ file: { uploaded: id }, ...fields }));
      return answer;
    };
    expect((await ask()).status).toBe(status);
    expect(read).toEqual([Buffer.from(first)]);
    expect(await f.held()).toHaveLength(1);
    // An accepted restore holds setup until the restart, so nothing more is asked of it.
    if (status === 200)
      expect(await ask()).toMatchObject({ status: 409, body: code("restore.copy_changed") });
  },
);

it("a restore of a replaced uploaded file is refused, staging nothing", async () => {
  const stageRestore = vi.fn();
  const f = await fixture(
    {},
    {
      stageRestore,
      requestRestart: () => {},
      recoveryOperationPath: "/run/recovery-operation.json",
    },
  );
  const { id } = (await f.send(archive())).body as UploadedBackup;
  await f.send(archive("newer"));
  const { client, answer } = f.open("/setup-api/restore", "POST", {
    "content-type": "application/json",
  });
  client.end(
    JSON.stringify({ file: { uploaded: id }, ...REVIEW_KEYS, selectedSourceId: "reviewed" }),
  );
  expect(await answer).toMatchObject({ status: 409, body: code("restore.copy_changed") });
  expect(stageRestore).not.toHaveBeenCalled();
});

it("runs beside setup's queue, and a review of a stick's file is answered meanwhile", async () => {
  const drives = await mkdtemp(join(tmpdir(), "setup-upload-drives-"));
  onTestFinished(() => rm(drives, { recursive: true, force: true }));
  const file = await placeOnDrive(
    drives,
    masterKeyArchiveBytes(Uint8Array.from([1]), HELD_MASTER_KEY),
  );
  const coordinator = createFirstSetupCoordinator();
  const f = await fixture(
    {},
    {
      firstSetup: { coordinator, assertOtherAllowed: async () => {} },
      receiveArchive: receiveRestoreArchive(join(drives, "scratch"), drives),
      previewRestore: async () => ({ sourceId: "stick" }) as never,
    },
  );
  const running = await f.begin();
  const review = f.open("/setup-api/restore/preview", "POST", {
    "content-type": "application/json",
  });
  review.client.end(JSON.stringify({ file, masterKey: HELD_MASTER_KEY_TEXT }));
  expect(await review.answer).toMatchObject({ status: 200, body: { sourceId: "stick" } });

  let release!: () => void;
  const queue = coordinator.run(() => new Promise<void>((resolve) => (release = resolve)));
  running.client.end();
  try {
    expect((await running.answer).status).toBe(200);
  } finally {
    release();
    await queue;
  }
});

it.each([
  ["another site's page", "POST", { ...FILE, origin: "https://attacker.test" }, 403],
  ["another site's read", "GET", { "sec-fetch-site": "cross-site" }, 403],
  ["a body that is not a plain file", "POST", { "content-type": "text/plain" }, 400],
] as const)("refuses %s", async (_label, method, headers, status) => {
  const f = await fixture();
  const { client, answer } = f.open(PATH, method, headers);
  client.end(method === "POST" ? archive() : undefined);
  expect((await answer).status).toBe(status);
  expect(await f.held()).toEqual([]);
});

it("refuses plain HTTP, and answers not ready on a box with no store", async () => {
  const f = await fixture();
  const app = new Hono();
  mountSetup(app, { environment: "preproduction", uploadedBackup: f.store }, () => {});
  for (const init of [{ method: "POST", headers: FILE, body: archive() }, {}]) {
    const plain = await app.request(PATH, init);
    expect(plain.status).toBe(403);
    expect(await plain.json()).toEqual(code("setup.owner_required"));
  }
  const without = await fixture({}, { uploadedBackup: undefined });
  expect(await without.current()).toMatchObject({ status: 503, body: code("setup.not_ready") });
  expect((await without.send(archive())).status).toBe(503);
});
