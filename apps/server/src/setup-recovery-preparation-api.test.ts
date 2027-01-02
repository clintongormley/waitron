import { useSetupArchiveUpload } from "./testing/setup-archive-upload.js";
import { Socket } from "node:net";
import { Hono } from "hono";
import { TLSSocket } from "node:tls";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeMasterKey, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { AppError, encodeMasterKeyCode } from "@waitron/shared";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import { prepareStreamRestore } from "./restore-stream.js";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { mountSetup } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import type { PrepareRecovery } from "./setup-recovery-preparation-api.js";
import { decryptArtifactUnderBackupKey, encryptArtifact } from "./artifact-cipher.js";
import { heldBackupKey, heldBackupKeyName } from "./testing/backup-key.js";
import { masterKeyArchiveBytes } from "./testing/master-key-archive.js";
import { placeOnDrive } from "./testing/drive-file.js";
import { receiveRestoreArchive } from "./drive-backup-files.js";

vi.mock("./restore-stream.js", { spy: true });

const receiveArchive = useSetupArchiveUpload();
const sockets: TLSSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
});
const preparation = {
  binding: {
    module: "test-regime",
    action: "restore",
    eventId: "interactive-restore",
    sourceId: "selected-copy",
    targetNodeId: "d0000000-0000-4000-8000-000000000001",
  },
  context: { selectedSourceId: "selected-copy", oldBoxGone: true, soleRecovery: true },
  nodeRecoverySecret: "matching named key",
  proposal: { action: "clock-challenge" },
};
const bucket = {
  kind: "bucket" as const,
  bucket: {
    bucket: "saved-copies",
    region: "test-region",
    prefix: "restaurant/box",
    accessKeyId: "storage-user",
    secretAccessKey: "bucket-password",
  },
  masterKey: "private opening key",
};
const FILE_MASTER_KEY = makeMasterKey();
const FILE_MASTER_KEY_TEXT = encodeMasterKeyCode(FILE_MASTER_KEY);
const FILE_PLAINTEXT = Uint8Array.from([7, 2, 9]);
// Backup key 2, so a route that took backup key 1 would not open it.
const FILE = masterKeyArchiveBytes(FILE_PLAINTEXT, FILE_MASTER_KEY, 2);
const OPENING_KEY = heldBackupKey(FILE_MASTER_KEY, 2).key;
const wrongMasterKey = {
  code: "promotion.break_glass_invalid",
  params: {
    masterKeyId: masterKeyId(sealingPublicKey(FILE_MASTER_KEY)).toString("hex"),
    keyNumber: 2,
    keyName: heldBackupKeyName(FILE_MASTER_KEY),
  },
};
function fixture(extra: Partial<SetupDeps> = {}) {
  const app = new Hono();
  const log = vi.fn();
  const coordinator = createFirstSetupCoordinator();
  const execute = vi.fn<PrepareRecovery>(async (_source, _input, hold) =>
    coordinator.held(hold!, async () => ({ id: "module-clock-challenge", expiresInMs: 5000 })),
  );
  mountSetup(
    app,
    {
      environment: "preproduction",
      receiveArchive,
      firstSetup: { coordinator, assertOtherAllowed: async () => {} },
      prepareRecovery: execute,
      recoveryOperationPath: "/run/recovery-operation.json",
      ...extra,
    } as SetupDeps,
    log,
  );
  return { app, execute, log };
}
function tls() {
  const socket = new TLSSocket(new Socket());
  sockets.push(socket);
  return { incoming: { socket } };
}
function request(source: unknown = bucket, input: unknown = preparation, headers = {}) {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ source, preparation: input }),
  };
}
const path = "/setup-api/recovery/preparation";
const checkPath = "/setup-api/recovery/source-check";
const stagedId = "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11";
const stagedCheck = { source: { kind: "staged", stagedId } };
function checkRequest(body: unknown = stagedCheck, headers = {}) {
  return {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}
it("prepares a bucket recovery within the existing setup hold without reflecting secrets", async () => {
  const { app, execute, log } = fixture();
  const response = await app.request(path, request(), tls());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: "module-clock-challenge", expiresInMs: 5000 });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(execute).toHaveBeenCalledWith(
    { ...bucket, environment: "copy" },
    preparation,
    expect.any(Object),
    { onBox: true },
    expect.any(AbortSignal),
  );
  expect(JSON.stringify(log.mock.calls)).not.toContain(preparation.nodeRecoverySecret);
  for (const secret of [bucket.masterKey, bucket.bucket.secretAccessKey])
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
});
it("tells the preparation whether the request came from the box itself", async () => {
  const from = (address: string) => {
    const socket = new TLSSocket(new Socket());
    sockets.push(socket);
    Object.defineProperty(socket, "remoteAddress", { value: address });
    return { incoming: { socket } };
  };
  const { app, execute } = fixture();
  expect((await app.request(path, request(), from("127.0.0.1"))).status).toBe(200);
  expect((await app.request(path, request(), from("192.0.2.7"))).status).toBe(200);
  expect(execute.mock.calls.map((call) => call[3])).toEqual([{ onBox: true }, { onBox: false }]);
  const other = fixture({ requestFromBox: () => false });
  expect((await other.app.request(path, request(), from("127.0.0.1"))).status).toBe(200);
  expect(other.execute.mock.calls.map((call) => call[3])).toEqual([{ onBox: false }]);
});
const snapshotId = "d0000000-0000-4000-8000-000000000002";
it.each([snapshotId, "b".repeat(64)])("forwards Cloud point %s", async (pointId) => {
  const { app, execute } = fixture();
  const source = {
    kind: "cloud",
    pointId,
    masterKey: FILE_MASTER_KEY_TEXT,
  };
  const response = await app.request(path, request(source), tls());
  expect(response.status).toBe(200);
  expect(execute).toHaveBeenCalledWith(
    source,
    preparation,
    expect.any(Object),
    { onBox: true },
    expect.any(AbortSignal),
  );
});
it.each(["plain", "forwarded", "origin", "site"])(
  "refuses %s transport before consuming recovery secrets",
  async (fault) => {
    const checkRecoverySource = vi.fn(async () => {});
    const { app, execute } = fixture({ checkRecoverySource });
    const headers =
      fault === "forwarded"
        ? { "x-forwarded-proto": "https" }
        : fault === "origin"
          ? { origin: "https://attacker.test" }
          : fault === "site"
            ? { "sec-fetch-site": "cross-site" }
            : {};
    for (const [route, init] of [
      [path, request(bucket, preparation, headers)],
      [checkPath, checkRequest(stagedCheck, headers)],
    ] as const) {
      const response = await app.request(
        route,
        init,
        fault === "plain" || fault === "forwarded" ? undefined : tls(),
      );
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: {
          code:
            fault === "plain" || fault === "forwarded"
              ? "setup.connection_insecure"
              : "setup.owner_required",
          params: {},
        },
      });
    }
    expect(execute).not.toHaveBeenCalled();
    expect(checkRecoverySource).not.toHaveBeenCalled();
  },
);
it.each([
  [{ ...preparation, nodeRecoverySecret: "" }, "nodeRecoverySecret"],
  [{ ...preparation, nodeRecoverySecret: "x".repeat(4097) }, "nodeRecoverySecret"],
  [{ ...preparation, context: { ...preparation.context, soleRecovery: null } }, "recoveryContext"],
  [{ ...preparation, binding: { ...preparation.binding, action: "promote" } }, "recoveryOperation"],
  [{ ...preparation, authority: "untrusted" }, "body"],
])("refuses malformed preparation without dispatch (%j)", async (input, field) => {
  const { app, execute } = fixture();
  const response = await app.request(path, request(bucket, input), tls());
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field } },
  });
  expect(execute).not.toHaveBeenCalled();
});
it("keeps the endpoint unavailable when the owned recovery host is absent", async () => {
  const app = new Hono();
  mountSetup(app, { environment: "preproduction" }, () => {});
  const response = await app.request(path, request(), tls());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
});

function stageFixture() {
  const stageRecovery = vi.fn(async () => ({ stagedId }));
  const discardStagedRecovery = vi.fn(async () => {});
  return {
    ...fixture({ stageRecovery, discardStagedRecovery }),
    stageRecovery,
    discardStagedRecovery,
  };
}
async function stageRequest(request: unknown, artifact: Uint8Array | null = Uint8Array.from(FILE)) {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...(artifact === null ? {} : { file: await receiveArchive.onDrive(artifact) }),
      request,
    }),
  };
}
const archiveSource = { kind: "archive", masterKey: FILE_MASTER_KEY_TEXT };
it("stages a checked archive once for its restore event and answers only its id", async () => {
  const { app, stageRecovery, log } = stageFixture();
  const response = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest({ eventId: "interactive-restore", source: archiveSource }),
    tls(),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ stagedId });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(stageRecovery).toHaveBeenCalledWith("interactive-restore", {
    kind: "archive-file",
    artifactPath: expect.stringMatching(/\/drives\/sda1\/backups\/waitron-[^/]+\.backup\.enc$/),
    recoveryKey: OPENING_KEY,
    masterKey: FILE_MASTER_KEY_TEXT,
    environment: "copy",
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain(FILE_MASTER_KEY_TEXT);
  expect(JSON.stringify(log.mock.calls)).not.toContain(OPENING_KEY);
});
it("stage takes a drive file where it lies", async () => {
  const dir = await mkdtemp(join(tmpdir(), "setup-stage-drive-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "drives");
  const staging = join(dir, "scratch");
  const file = await placeOnDrive(root, FILE, { drive: "sdb1" });
  await mkdir(staging);
  const stageRecovery = vi.fn(async () => ({ stagedId }));
  const { app } = fixture({
    stageRecovery,
    receiveArchive: receiveRestoreArchive(staging, root),
  });
  const response = await app.request(
    "/setup-api/recovery/stage",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file,
        request: { eventId: "interactive-restore", source: archiveSource },
      }),
    },
    tls(),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ stagedId });
  expect(stageRecovery).toHaveBeenCalledWith("interactive-restore", {
    kind: "archive-file",
    artifactPath: join(root, file.drive, file.path),
    recoveryKey: OPENING_KEY,
    masterKey: FILE_MASTER_KEY_TEXT,
    environment: "copy",
  });
  expect(await readdir(staging)).toEqual([]);
});
it("stage answers restore.drive_file_unreadable for a stick pulled during its read", async () => {
  const dir = await mkdtemp(join(tmpdir(), "setup-stage-pulled-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "drives");
  const staging = join(dir, "scratch");
  const file = await placeOnDrive(root, FILE, { drive: "sdb1" });
  await mkdir(staging);
  const { app } = fixture({
    stageRecovery: async (_eventId, source) => {
      if (source.kind !== "archive-file") throw new Error("expected a received file");
      await rm(source.artifactPath);
      await readFile(source.artifactPath);
      return { stagedId };
    },
    receiveArchive: receiveRestoreArchive(staging, root),
  });
  const response = await app.request(
    "/setup-api/recovery/stage",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file,
        request: { eventId: "interactive-restore", source: archiveSource },
      }),
    },
    tls(),
  );
  expect([response.status, await response.json()]).toEqual([
    409,
    { error: { code: "restore.drive_file_unreadable", params: {} } },
  ]);
});
it("staging a backup file for recovery takes the master key", async () => {
  const opened: Buffer[] = [];
  const keys: string[] = [];
  const { app } = fixture({
    stageRecovery: async (_eventId, source) => {
      if (source.kind !== "archive-file") throw new Error("expected a received file");
      keys.push(source.recoveryKey);
      opened.push(
        decryptArtifactUnderBackupKey(
          await readFile(source.artifactPath),
          Buffer.from(source.recoveryKey, "base64url"),
        ),
      );
      return { stagedId };
    },
  });
  const response = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest({ eventId: "interactive-restore", source: archiveSource }),
    tls(),
  );
  expect(response.status).toBe(200);
  expect(opened).toEqual([Buffer.from(FILE_PLAINTEXT)]);
  expect(keys).not.toContain(FILE_MASTER_KEY_TEXT);
});
it("a wrong master key at staging is refused naming the backup's key", async () => {
  const { app, stageRecovery, log } = stageFixture();
  const typed = encodeMasterKeyCode(makeMasterKey());
  const response = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest({
      eventId: "interactive-restore",
      source: { ...archiveSource, masterKey: typed },
    }),
    tls(),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: wrongMasterKey });
  expect(stageRecovery).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain(typed);
  const right = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest({ eventId: "interactive-restore", source: archiveSource }),
    tls(),
  );
  expect(right.status).toBe(200);
});
it.each([
  ["no file", { eventId: "e", source: archiveSource }, null, "file"],
  ["a bucket source", { eventId: "e", source: bucket }, new Uint8Array([1]), "body"],
  ["no event", { source: archiveSource }, new Uint8Array([1]), "body"],
  ["an empty event", { eventId: "", source: archiveSource }, new Uint8Array([1]), "eventId"],
  [
    "an old backup key in place of the master key",
    {
      eventId: "e",
      source: { kind: "archive", recoveryKey: OPENING_KEY },
    },
    Uint8Array.from(FILE),
    "body",
  ],
  [
    "an empty master key",
    { eventId: "e", source: { ...archiveSource, masterKey: "" } },
    Uint8Array.from(FILE),
    "masterKey",
  ],
  [
    "an environment, as an older page sent",
    { eventId: "e", source: { ...archiveSource, environment: "preproduction" } },
    Uint8Array.from(FILE),
    "body",
  ],
  [
    "a bucket copy in place of a backup file",
    {
      eventId: "e",
      source: { kind: "bucket", masterKey: FILE_MASTER_KEY_TEXT },
    },
    Uint8Array.from(FILE),
    "body",
  ],
])("refuses a stage with %s", async (_name, request, artifact, field) => {
  const { app, stageRecovery } = stageFixture();
  const response = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest(request, artifact),
    tls(),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field } },
  });
  expect(stageRecovery).not.toHaveBeenCalled();
});
it("refuses a version 1 file at stage as not a backup file, before staging", async () => {
  const { app, stageRecovery } = stageFixture();
  const versionOne = Uint8Array.from(encryptArtifact(Buffer.from("payload"), "a passphrase"));
  const response = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest({ eventId: "interactive-restore", source: archiveSource }, versionOne),
    tls(),
  );
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    error: { code: "backup.artifact_invalid", params: { reason: "bad_version" } },
  });
  expect(stageRecovery).not.toHaveBeenCalled();
});
it("refuses a stage over plain transport", async () => {
  const { app, stageRecovery } = stageFixture();
  const response = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest({ eventId: "e", source: archiveSource }),
  );
  expect(response.status).toBe(403);
  expect(stageRecovery).not.toHaveBeenCalled();
});
it("prepares from a staged copy named in a small JSON body", async () => {
  const { app, execute } = stageFixture();
  const source = { kind: "staged", stagedId };
  const response = await app.request(path, request(source), tls());
  expect(response.status).toBe(200);
  expect(execute).toHaveBeenCalledWith(
    source,
    preparation,
    expect.any(Object),
    { onBox: true },
    expect.any(AbortSignal),
  );
});
it.each(["../../state/secrets", "5C1D6C43-4F61-4C4A-9E0B-0A8F2F8D9A1", "", 7])(
  "refuses a malformed staged id (%j) before it reaches the preparation",
  async (id) => {
    const { app, execute } = stageFixture();
    const response = await app.request(path, request({ kind: "staged", stagedId: id }), tls());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "stagedId" } },
    });
    expect(execute).not.toHaveBeenCalled();
  },
);
it("refuses a staged source sent beside a backup file", async () => {
  const { app, execute } = stageFixture();
  const response = await app.request(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: await receiveArchive.onDrive(new Uint8Array([1])),
        source: { kind: "staged", stagedId },
        preparation,
      }),
    },
    tls(),
  );
  expect(response.status).toBe(400);
  expect(execute).not.toHaveBeenCalled();
});
it("discards a staged copy by its id", async () => {
  const { app, discardStagedRecovery } = stageFixture();
  const response = await app.request(
    "/setup-api/recovery/stage/discard",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stagedId }),
    },
    tls(),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ discarded: true });
  expect(discardStagedRecovery).toHaveBeenCalledWith(stagedId);
  const bad = await app.request(
    "/setup-api/recovery/stage/discard",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stagedId: "x" }),
    },
    tls(),
  );
  expect(bad.status).toBe(400);
  expect(discardStagedRecovery).toHaveBeenCalledTimes(1);
});
const RESTORE_MASTER_KEY = makeMasterKey();
const RESTORE_MASTER_KEY_TEXT = encodeMasterKeyCode(RESTORE_MASTER_KEY);
const RESTORE_FILE = masterKeyArchiveBytes(Uint8Array.from([7, 2, 9]), RESTORE_MASTER_KEY);
async function restoreRequest() {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      file: await receiveArchive.onDrive(RESTORE_FILE),
      masterKey: RESTORE_MASTER_KEY_TEXT,
      selectedSourceId: "reviewed",
    }),
  };
}
it("discards the staged copy once the restore is staged, and keeps it when the restore is refused", async () => {
  const clearStagedRecovery = vi.fn(async () => {});
  const stageRestore = vi.fn<NonNullable<SetupDeps["stageRestore"]>>(async () => {});
  const { app } = fixture({ clearStagedRecovery, stageRestore, requestRestart: () => {} });
  const restore = async () => app.request("/setup-api/restore", await restoreRequest());
  stageRestore.mockRejectedValueOnce(new Error("refused"));
  expect((await restore()).status).toBe(500);
  expect(clearStagedRecovery).not.toHaveBeenCalled();
  expect((await restore()).status).toBe(202);
  expect(clearStagedRecovery).toHaveBeenCalledTimes(1);
});
it("accepts a staged restore and restarts even when the staged copy cannot be deleted", async () => {
  const clearStagedRecovery = vi.fn(async () => {
    throw Object.assign(new Error("permission denied"), { code: "EACCES" });
  });
  const stageRestore = vi.fn<NonNullable<SetupDeps["stageRestore"]>>(async () => {});
  const requestRestart = vi.fn();
  const { app, log } = fixture({ clearStagedRecovery, stageRestore, requestRestart });
  const response = await app.request("/setup-api/restore", await restoreRequest());
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ restoreStaged: true, restarting: true });
  await vi.waitFor(() => expect(requestRestart).toHaveBeenCalledTimes(1));
  expect(stageRestore).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith("warn", "setup.staged_recovery_clear_failed", {});
});
it("keeps the stage route unavailable without the first-setup host", async () => {
  const stageRecovery = vi.fn(async () => ({ stagedId }));
  const app = new Hono();
  mountSetup(app, { environment: "preproduction", receiveArchive, stageRecovery }, () => {});
  const response = await app.request(
    "/setup-api/recovery/stage",
    await stageRequest({ eventId: "e", source: archiveSource }),
    tls(),
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
  expect(stageRecovery).not.toHaveBeenCalled();
});
it("holds the setup latch through a stage request and releases it after refusal", async () => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const stageRecovery = vi.fn(async () => {
    await waiting;
    throw new AppError("recovery.passphrase_invalid", {});
  });
  const { app } = fixture({ stageRecovery });
  const send = async () =>
    app.request(
      "/setup-api/recovery/stage",
      await stageRequest({ eventId: "interactive-restore", source: archiveSource }),
      tls(),
    );
  const first = send();
  await vi.waitFor(() => expect(stageRecovery).toHaveBeenCalledOnce());
  let secondStatus: number | undefined;
  const second = Promise.resolve(send()).then((response) => {
    secondStatus = response.status;
  });
  try {
    await expect.poll(() => secondStatus).toBe(409);
  } finally {
    release();
    await first;
    await second;
  }
  expect((await send()).status).toBe(422);
  expect(stageRecovery).toHaveBeenCalledTimes(2);
});
it("releases the setup latch even when removing the received file fails", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "stage-upload-"));
  onTestFinished(() => rm(scratch, { recursive: true, force: true }));
  const artifactPath = join(scratch, "upload");
  await writeFile(artifactPath, FILE);
  const upload = {
    artifactPath,
    byteLength: 1,
    fields: new Map([
      ["request", JSON.stringify({ eventId: "interactive-restore", source: archiveSource })],
    ]),
    dispose: async () => {
      throw new Error("cleanup failed");
    },
  };
  const { app } = fixture({
    stageRecovery: async () => ({ stagedId }),
    receiveArchive: async () => upload,
  });
  const send = async () =>
    app.request(
      "/setup-api/recovery/stage",
      await stageRequest({ eventId: "interactive-restore", source: archiveSource }),
      tls(),
    );
  expect((await send()).status).toBe(500);
  expect((await send()).status).toBe(500);
});
it("refuses a stage request while configuration staging is busy", async () => {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const stageConfiguration = vi.fn(async () => {
    await waiting;
    return { venue: {} as never, modules: [], stationsWithoutOutput: [], reconnectModules: [] };
  });
  const { app } = fixture({ stageConfiguration, stageRecovery: async () => ({ stagedId }) });
  const first = app.request("/setup-api/configuration", {
    method: "POST",
    headers: {
      "content-type": "application/octet-stream",
      "x-waitron-export-passphrase": "export-key",
    },
    body: new Uint8Array([1]),
  });
  await vi.waitFor(() => expect(stageConfiguration).toHaveBeenCalledOnce());
  let status: number | undefined;
  const second = Promise.resolve(
    app.request(
      "/setup-api/recovery/stage",
      await stageRequest({ eventId: "interactive-restore", source: archiveSource }),
      tls(),
    ),
  ).then((response) => {
    status = response.status;
  });
  try {
    await expect.poll(() => status).toBe(409);
  } finally {
    release();
    await first;
    await second;
  }
});

it("keeps the request cancellation through the bucket preparation service", async () => {
  const reason = new Error("request closed");
  const signal = AbortSignal.abort(reason);
  const download = vi.mocked(prepareStreamRestore).mockImplementation(async (deps) => {
    deps.signal?.throwIfAborted();
    throw new Error("download was not cancelled");
  });
  const service = createSetupRecoveryPreparation({
    stateDir: "/unused/state",
    venueDir: "/unused/venue",
    stagingDir: "/unused/staging",
    modules: [],
    migrationsRoot: null,
    coordinator: createFirstSetupCoordinator(),
    bucket: { litestreamBin: "/unused", now: () => new Date(), log: () => {} },
  });
  try {
    await expect(
      service({ ...bucket, environment: "copy" }, preparation, undefined, { onBox: true }, signal),
    ).rejects.toBe(reason);
  } finally {
    download.mockRestore();
  }
});

const invalidField = (field: string) => ({
  error: { code: "setup.request_invalid", params: { field } },
});
const cloud = {
  kind: "cloud",
  pointId: "d0000000-0000-4000-8000-000000000002",
  masterKey: FILE_MASTER_KEY_TEXT,
};
it.each([
  ["a preparation that is not an object", request(bucket, "restore please"), "body"],
  [
    "a bucket copy naming an environment, as an older page sent",
    request({ ...bucket, environment: "preproduction" }),
    "body",
  ],
  ["a Cloud point that is not an id", request({ ...cloud, pointId: "latest" }), "pointId"],
  [
    "a body that is not JSON",
    { method: "POST", headers: { "content-type": "text/plain" }, body: "restore" },
    "body",
  ],
  [
    "a form with no body at all",
    { method: "POST", headers: { "content-type": "multipart/form-data; boundary=empty" } },
    "body",
  ],
])("refuses a preparation with %s, before dispatch", async (_name, init, field) => {
  const { app, execute } = fixture();
  const response = await app.request(path, init, tls());
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual(invalidField(field));
  expect(execute).not.toHaveBeenCalled();
});
it("a backup file source at preparation is refused as body", async () => {
  const { app, execute } = fixture();
  const response = await app.request(path, request(archiveSource), tls());
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual(invalidField("body"));
  expect(execute).not.toHaveBeenCalled();
});
it("a form at preparation is refused as body before it is read", async () => {
  const { app, execute } = fixture();
  let pulls = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulls++;
        controller.enqueue(new TextEncoder().encode("--form--\r\n"));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  const response = await app.request(
    path,
    {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=form" },
      body,
      duplex: "half",
    } as RequestInit,
    tls(),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual(invalidField("body"));
  expect(pulls).toBe(0);
  expect(execute).not.toHaveBeenCalled();
});
it.each([
  [
    "not JSON",
    { method: "POST", headers: { "content-type": "text/plain" }, body: "stage" },
    "body",
  ],
])("refuses a stage whose body is %s, before staging", async (_name, init, field) => {
  const { app, stageRecovery } = stageFixture();
  const response = await app.request("/setup-api/recovery/stage", init, tls());
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual(invalidField(field));
  expect(stageRecovery).not.toHaveBeenCalled();
});
it("keeps discard unavailable without a staged-copy host, and refuses a body that is not JSON", async () => {
  const discard = (app: Hono, contentType: string) =>
    app.request(
      "/setup-api/recovery/stage/discard",
      {
        method: "POST",
        headers: { "content-type": contentType },
        body: JSON.stringify({ stagedId }),
      },
      tls(),
    );
  const missing = await discard(fixture().app, "application/json");
  expect([missing.status, await missing.json()]).toEqual([
    503,
    { error: { code: "setup.not_ready", params: {} } },
  ]);
  const { app, discardStagedRecovery } = stageFixture();
  const wrongType = await discard(app, "text/plain");
  expect([wrongType.status, await wrongType.json()]).toEqual([400, invalidField("body")]);
  expect(discardStagedRecovery).not.toHaveBeenCalled();
});
it("refuses a preparation, and a stage queued behind it, once a restore is staged and the box is restarting", async () => {
  let admit!: () => void;
  const admitted = new Promise<void>((resolve) => {
    admit = resolve;
  });
  const assertOtherAllowed = vi.fn().mockReturnValueOnce(admitted).mockResolvedValue(undefined);
  const stageRecovery = vi.fn(async () => ({ stagedId }));
  const requestRestart = vi.fn();
  const coordinator = createFirstSetupCoordinator();
  const { app, execute } = fixture({
    firstSetup: { coordinator, assertOtherAllowed },
    stageRecovery,
    stageRestore: async () => {},
    requestRestart,
  });
  const restore = app.request("/setup-api/restore", await restoreRequest());
  await vi.waitFor(() => expect(assertOtherAllowed).toHaveBeenCalledOnce());
  const stage = app.request(
    "/setup-api/recovery/stage",
    await stageRequest({ eventId: "interactive-restore", source: archiveSource }),
    tls(),
  );
  admit();
  expect((await restore).status).toBe(202);
  await vi.waitFor(() => expect(requestRestart).toHaveBeenCalledOnce());
  const staged = await stage;
  expect([staged.status, await staged.json()]).toEqual([
    409,
    { error: { code: "setup.already_provisioning", params: {} } },
  ]);
  const prepared = await app.request(path, request(), tls());
  expect([prepared.status, await prepared.json()]).toEqual([
    409,
    { error: { code: "setup.already_provisioning", params: {} } },
  ]);
  expect(stageRecovery).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
});

it("answers clear for a quiet source, keeping the request's cancellation", async () => {
  const checkRecoverySource = vi.fn(async () => {});
  const { app } = fixture({ checkRecoverySource });
  const response = await app.request(checkPath, checkRequest(), tls());
  expect([response.status, await response.json()]).toEqual([200, { status: "clear" }]);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(checkRecoverySource).toHaveBeenCalledWith(stagedCheck.source, expect.any(AbortSignal));
  const fromCloud = await app.request(checkPath, checkRequest({ source: cloud }), tls());
  expect([fromCloud.status, await fromCloud.json()]).toEqual([200, { status: "clear" }]);
  expect(checkRecoverySource).toHaveBeenLastCalledWith(cloud, expect.any(AbortSignal));
});
it("never logs a Cloud source's master key, even when the check refuses", async () => {
  const checkRecoverySource = vi.fn(async () => {
    throw new AppError("restore.stream_source_live", { lastChangeAt: "2026-10-16T13:38:00.000Z" });
  });
  const { app, log } = fixture({ checkRecoverySource });
  const response = await app.request(checkPath, checkRequest({ source: cloud }), tls());
  expect(response.status).toBe(409);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain(cloud.masterKey);
});
it("refuses a body with any other field, or that is not JSON", async () => {
  const checkRecoverySource = vi.fn(async () => {});
  const { app } = fixture({ checkRecoverySource });
  for (const body of [
    { ...stagedCheck, preparation },
    { source: { kind: "staged", stagedId, extra: true } },
    { source: bucket },
  ]) {
    const response = await app.request(checkPath, checkRequest(body), tls());
    expect([response.status, await response.json()]).toEqual([400, invalidField("body")]);
  }
  const notJson = await app.request(
    checkPath,
    checkRequest(stagedCheck, { "content-type": "text/plain" }),
    tls(),
  );
  expect([notJson.status, await notJson.json()]).toEqual([400, invalidField("body")]);
  expect(checkRecoverySource).not.toHaveBeenCalled();
});
it("refuses while another setup request runs", async () => {
  const checkRecoverySource = vi.fn(async () => {});
  const requestRestart = vi.fn();
  const { app } = fixture({
    checkRecoverySource,
    stageRecovery: vi.fn(async () => ({ stagedId })),
    stageRestore: async () => {},
    requestRestart,
  });
  expect((await app.request("/setup-api/restore", await restoreRequest())).status).toBe(202);
  await vi.waitFor(() => expect(requestRestart).toHaveBeenCalledOnce());
  const response = await app.request(checkPath, checkRequest(), tls());
  expect([response.status, await response.json()]).toEqual([
    409,
    { error: { code: "setup.already_provisioning", params: {} } },
  ]);
  expect(checkRecoverySource).not.toHaveBeenCalled();
});
it("refuses a Cloud source without its master key, as preparation does", async () => {
  const checkRecoverySource = vi.fn(async () => {});
  const { app, execute } = fixture({ checkRecoverySource });
  for (const source of [
    { ...cloud, masterKey: "" },
    { ...cloud, pointId: "latest" },
  ]) {
    const prepared = await app.request(path, request(source), tls());
    const checked = await app.request(checkPath, checkRequest({ source }), tls());
    const answer = [checked.status, await checked.json()];
    expect(answer[0]).toBe(400);
    expect(answer).toEqual([prepared.status, await prepared.json()]);
  }
  expect(checkRecoverySource).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
});
it("keeps the source check unavailable without its host", async () => {
  const { app } = fixture();
  const response = await app.request(checkPath, checkRequest(), tls());
  expect([response.status, await response.json()]).toEqual([
    503,
    { error: { code: "setup.not_ready", params: {} } },
  ]);
});

it("passes cancellation to Cloud for preparation and the source check", async () => {
  const signal = AbortSignal.abort(new Error("closed"));
  const service = createSetupRecoveryPreparation({
    stateDir: "/unused/state",
    venueDir: "/unused/venue",
    stagingDir: "/unused/staging",
    modules: [],
    migrationsRoot: null,
    coordinator: createFirstSetupCoordinator(),
    bucket: { litestreamBin: "/unused", now: () => new Date(), log: () => {} },
    cloudRecovery: {
      async preview(_use, _point, stop) {
        stop?.throwIfAborted();
        throw new Error("lost cancellation");
      },
    },
  });
  const source = { kind: "cloud" as const, pointId: "point", masterKey: FILE_MASTER_KEY_TEXT };
  await expect(service(source, preparation, undefined, { onBox: true }, signal)).rejects.toBe(
    signal.reason,
  );
  await expect(service.checkSource(source, signal)).rejects.toBe(signal.reason);
});
