import { makeMasterKey } from "@waitron/credentials";
import { AppError, encodeMasterKeyCode } from "@waitron/shared";
import { useSetupArchiveUpload } from "./testing/setup-archive-upload.js";
import { Hono } from "hono";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { mountSetup } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import { createSetupOperationStore } from "./setup-operation.js";
import type { CloudRecoveryView } from "./cloud-recovery.js";
import { recoveryArchiveSourceId } from "./recovery-source.js";
import { stageRestoreRequest } from "./restore-request.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { masterKeyArchiveBytes } from "./testing/master-key-archive.js";

const receiveArchive = useSetupArchiveUpload();
const MASTER_KEY = makeMasterKey();
const MASTER_KEY_TEXT = encodeMasterKeyCode(MASTER_KEY);
// Backup key 2, so a route that took backup key 1 would not open it.
const ARCHIVE = masterKeyArchiveBytes(Uint8Array.from([1, 2, 3]), MASTER_KEY, 2);
const OPENING_KEY = heldBackupKey(MASTER_KEY, 2).key;
const pointId = "9f41b8b8-b14e-472a-8eb4-f9259b80f0d1";
const operation = {
  binding: {
    module: "test-regime",
    action: "restore",
    eventId: "paper-event-42",
    sourceId: "selected-copy-digest",
    targetNodeId: "d0000000-0000-4000-8000-000000000001",
  },
  input: { outsideAllocation: "opaque-signed-envelope" },
};
const bucketSource = {
  bucket: {
    bucket: "saved-copies",
    region: "test-region",
    prefix: "restaurant/box",
    accessKeyId: "storage-user",
    secretAccessKey: "bucket-password",
  },
  masterKey: MASTER_KEY_TEXT,
  selectedSourceId: "stream:reviewed-copy",
};
const credentials = { recoveryOperation: operation, nodeRecoverySecret: "node-paper-key" };

function setup(
  operations?: SetupDeps["operations"],
  recoveryOperationPath: string | null = "/run/recovery-operation.json",
) {
  const stageRestore = vi.fn(async () => {});
  const stageBucketRestore = vi.fn(async () => {});
  const requestRestart = vi.fn();
  const log = vi.fn();
  const app = new Hono();
  const view: CloudRecoveryView = {
    requestId: "cloud-request",
    code: "12345678",
    openCloudUrl: "https://cloud.example.test/recover",
    expiresAt: "2026-10-14T19:00:00.000Z",
    state: "approved",
  };
  const cloudRecovery: NonNullable<SetupDeps["cloudRecovery"]> = {
    start: async () => view,
    status: async () => view,
    points: async () => view,
    select: async () => view,
    startAgain: async () => view,
    markRestored: async () => {},
    reportRestored: async () => {},
    binding: async () => ({ requestId: "cloud-request", pointId }),
    restore: async (stage) => {
      await stage({
        kind: "archive-file",
        artifactPath: "/fixture/cloud-archive",
        recoveryKey: "archive-cloud-key",
        environment: "preproduction",
      });
    },
  };
  mountSetup(
    app,
    {
      environment: "preproduction",
      receiveArchive,
      stageRestore,
      stageBucketRestore,
      requestRestart,
      cloudRecovery,
      operations,
      recoveryOperationPath: recoveryOperationPath ?? undefined,
    },
    log,
  );
  return { app, stageRestore, stageBucketRestore, requestRestart, log };
}

function uploadRequest(supplied: Record<string, unknown> = credentials) {
  const body = new FormData();
  body.set("artifact", new Blob([Uint8Array.from(ARCHIVE)]), "copy.waitron");
  body.set("masterKey", MASTER_KEY_TEXT);
  body.set("environment", "preproduction");
  body.set("oldBoxGone", "1");
  for (const [key, value] of Object.entries(supplied))
    body.set(key, key === "recoveryOperation" ? JSON.stringify(value) : String(value));
  return { path: "/setup-api/restore", init: { method: "POST", body } };
}

async function request(kind: string, supplied: Record<string, unknown> = credentials) {
  if (kind === "archive") {
    return {
      path: "/setup-api/restore",
      init: {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          file: await receiveArchive.onDrive(ARCHIVE),
          masterKey: MASTER_KEY_TEXT,
          environment: "preproduction",
          oldBoxGone: "1",
          ...supplied,
        }),
      },
    };
  }
  return {
    path: kind === "bucket" ? "/setup-api/restore-bucket" : "/setup-api/cloud-recovery/restore",
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(kind === "bucket"
          ? { ...bucketSource, environment: "preproduction", venueConfirmed: "89890001K" }
          : { pointId, masterKey: MASTER_KEY_TEXT }),
        oldBoxGone: true,
        ...supplied,
      }),
    },
  };
}

it.each(["archive", "bucket", "cloud"])(
  "forwards %s recovery input and a separate key without returning or logging either key",
  async (kind) => {
    const { app, stageRestore, stageBucketRestore, log } = setup();
    const req = await request(kind);
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ restoreStaged: true, restarting: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    if (kind === "bucket") {
      expect(stageBucketRestore).toHaveBeenCalledWith(
        {
          ...bucketSource,
          environment: "preproduction",
          oldBoxGone: true,
          venueConfirmed: "89890001K",
          ...credentials,
        },
        expect.any(AbortSignal),
      );
    } else {
      expect(stageRestore).toHaveBeenCalledWith(
        {
          ...(kind === "archive"
            ? {
                kind: "archive-file",
                artifactPath: expect.stringMatching(/\/drive-[^/]+\/archive$/),
                signal: expect.any(AbortSignal),
              }
            : { kind: "archive-file", artifactPath: "/fixture/cloud-archive" }),
          recoveryKey: kind === "archive" ? OPENING_KEY : "archive-cloud-key",
          masterKey: MASTER_KEY_TEXT,
          environment: "preproduction",
          ...credentials,
        },
        { oldBoxGone: true },
      );
    }
    expect(JSON.stringify(log.mock.calls)).not.toContain("node-paper-key");
    expect(JSON.stringify(log.mock.calls)).not.toContain(MASTER_KEY_TEXT);
    expect(JSON.stringify(log.mock.calls)).not.toContain(OPENING_KEY);
  },
);

it.each(["archive", "cloud"])(
  "the master key for %s restore also authorises it when no other key is sent",
  async (kind) => {
    const { app, stageRestore, log } = setup();
    const req = await request(kind, { recoveryOperation: operation });
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(202);
    expect(stageRestore).toHaveBeenCalledWith(
      expect.objectContaining({
        recoveryKey: kind === "archive" ? OPENING_KEY : "archive-cloud-key",
        recoveryOperation: operation,
        nodeRecoverySecret: MASTER_KEY_TEXT,
      }),
      { oldBoxGone: true },
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(MASTER_KEY_TEXT);
  },
);

it("Restore backup stages backup key N, never the master key", async () => {
  const stateDir = await mkdtemp(join(tmpdir(), "setup-restore-staged-key-"));
  try {
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        receiveArchive,
        stageRestore: (request) => stageRestoreRequest(stateDir, request),
        requestRestart: vi.fn(),
      },
      () => {},
    );
    const bound = {
      ...operation,
      binding: { ...operation.binding, sourceId: recoveryArchiveSourceId(ARCHIVE) },
    };
    const req = await request("archive", { recoveryOperation: bound });
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(202);
    const flow = join(stateDir, "flows/restore");
    expect(await readFile(join(flow, "key"), "utf8")).toBe(OPENING_KEY);
    expect(JSON.parse(await readFile(join(flow, "record.json"), "utf8")).request).toHaveProperty(
      "nodeRecoveryKey",
      true,
    );
    const names = await readdir(flow, { recursive: true });
    expect(names).toContain("node-key");
    for (const name of names) {
      const path = join(flow, name);
      if (!(await stat(path)).isFile()) continue;
      expect(await readFile(path, "utf8"), name).not.toContain(MASTER_KEY_TEXT);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

it("a missing master key marks the field masterKey, and a backup key alone is not one", async () => {
  const { app, stageRestore } = setup();
  for (const backupKey of [undefined, OPENING_KEY]) {
    const req = uploadRequest();
    const form = req.init.body as FormData;
    form.delete("masterKey");
    if (backupKey !== undefined) form.set("recoveryKey", backupKey);
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "masterKey" } },
    });
  }
  expect(stageRestore).not.toHaveBeenCalled();
});

it.each([
  ["blank", " \t "],
  ["4,097-byte", "A".repeat(4097)],
])("refuses a %s master key as masterKey, with or without a separate key", async (_, typed) => {
  const { app, stageRestore } = setup();
  for (const supplied of [{ recoveryOperation: operation }, credentials]) {
    const req = await request("archive", { ...supplied, masterKey: typed });
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "masterKey" } },
    });
  }
  expect(stageRestore).not.toHaveBeenCalled();
});

it.each([
  ["archive", null],
  ["bucket", null],
  ["cloud", null],
  ["archive", ""],
  ["bucket", ""],
  ["cloud", ""],
])(
  "refuses a %s restore without recovery details when the box's operation file is %j, staging nothing",
  async (kind, recoveryOperationPath) => {
    const { app, stageRestore, stageBucketRestore, requestRestart } = setup(
      undefined,
      recoveryOperationPath,
    );
    const req = await request(kind, {});
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "recoveryOperation" } },
    });
    expect(stageRestore).not.toHaveBeenCalled();
    expect(stageBucketRestore).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requestRestart).not.toHaveBeenCalled();
    const withDetails = await request(kind);
    expect((await app.request(withDetails.path, withDetails.init)).status).toBe(202);
  },
);

it.each(["archive", "bucket", "cloud"])(
  "stages a %s restore without recovery details when the box has an operation file",
  async (kind) => {
    const { app, stageRestore, stageBucketRestore } = setup();
    const req = await request(kind, {});
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(202);
    expect((kind === "bucket" ? stageBucketRestore : stageRestore).mock.calls).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
  },
);

it.each(["archive", "bucket", "cloud"])(
  "a completed %s request cannot replay with changed recovery scope or a different node key",
  async (kind) => {
    const dir = await mkdtemp(join(tmpdir(), "w41s6-request-binding-"));
    try {
      const operations = createSetupOperationStore(dir);
      const original = setup(operations);
      const first = await request(kind);
      expect((await original.app.request(first.path, first.init)).status).toBe(202);
      const restarted = setup(operations);
      for (const changed of [
        { ...credentials, nodeRecoverySecret: "other-node-key" },
        {
          ...credentials,
          recoveryOperation: { ...operation, input: { outsideAllocation: "changed" } },
        },
        {
          ...credentials,
          recoveryOperation: {
            ...operation,
            binding: { ...operation.binding, eventId: "other-event" },
          },
        },
      ]) {
        const next = await request(kind, changed);
        const response = await restarted.app.request(next.path, next.init);
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          error: { code: "setup.operation_conflict", params: {} },
        });
      }
      expect(restarted.stageRestore).not.toHaveBeenCalled();
      expect(restarted.stageBucketRestore).not.toHaveBeenCalled();
      const replay = await request(kind);
      expect((await restarted.app.request(replay.path, replay.init)).status).toBe(202);
      const persisted = await readFile(join(dir, "flows/setup/operation.json"), "utf8");
      expect(persisted).not.toContain("node-paper-key");
      expect(persisted).not.toContain(MASTER_KEY_TEXT);
      expect(persisted).not.toContain(OPENING_KEY);
      expect(persisted).not.toContain("outsideAllocation");
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

it("refuses malformed multipart data with a field refusal and keeps the next request usable", async () => {
  const { app, stageRestore } = setup();
  const response = await app.request("/setup-api/restore", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=missing" },
    body: "invalid-multipart",
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field: "artifact" } },
  });
  expect(stageRestore).not.toHaveBeenCalled();
  const valid = await request("archive");
  expect((await app.request(valid.path, valid.init)).status).toBe(202);
});

it.each([
  ["file", { file: "not-a-file" }],
  ["recoveryOperation", { recoveryOperation: "{broken-json" }],
  ["recoveryOperation", { recoveryOperation: "x".repeat(131073) }],
  ["recoveryOperation", { recoveryOperation: 7 }],
  ["nodeRecoverySecret", { nodeRecoverySecret: 7 }],
  ["oldBoxGone", { oldBoxGone: "yes" }],
  ["recoveryContext", { recoveryContext: "{broken-json" }],
  [
    "recoveryContext",
    {
      recoveryContext: `{"selectedSourceId":"selected-copy-digest","oldBoxGone":false,"soleRecovery":false${" ".repeat(2048)}}`,
    },
  ],
] as const)(
  "refuses an invalid %s without staging or logging the credential",
  async (field, changed) => {
    const { app, stageRestore, log } = setup();
    const req = await request("archive", changed);
    const response = await app.request(req.path, req.init);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field } },
    });
    expect(stageRestore).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("node-paper-key");
  },
);

it("refuses a form carrying recoveryOperation twice without staging or logging the credential", async () => {
  const { app, stageRestore, log } = setup();
  const req = uploadRequest();
  req.init.body.append("recoveryOperation", JSON.stringify(operation));
  const response = await app.request(req.path, req.init);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field: "recoveryOperation" } },
  });
  expect(stageRestore).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain("node-paper-key");
});

it.each(["archive", "bucket", "cloud"])(
  "refuses malformed or unpaired %s recovery credentials and releases the request gate",
  async (kind) => {
    const { app, stageRestore, stageBucketRestore } = setup();
    const bad = [
      { recoveryOperation: null, nodeRecoverySecret: "node-paper-key" },
      // File and Cloud restore can use the copy’s master key for both steps.
      ...(kind === "bucket" ? [{ recoveryOperation: operation }] : []),
      { nodeRecoverySecret: "node-paper-key" },
      { recoveryOperation: operation, nodeRecoverySecret: " " },
      ...(kind === "archive" ? [] : [{ recoveryOperation: operation, nodeRecoverySecret: null }]),
      { recoveryOperation: operation, nodeRecoverySecret: "x".repeat(4097) },
      {
        recoveryOperation: { ...operation, binding: { ...operation.binding, action: "promote" } },
        nodeRecoverySecret: "node-paper-key",
      },
      {
        recoveryOperation: { ...operation, input: { oversized: "é".repeat(70000) } },
        nodeRecoverySecret: "node-paper-key",
      },
    ];
    for (const supplied of bad) {
      const req = await request(kind, supplied);
      const response = await app.request(req.path, req.init);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "setup.request_invalid" } });
      expect(stageRestore).not.toHaveBeenCalled();
      expect(stageBucketRestore).not.toHaveBeenCalled();
    }
    const req = await request(kind);
    expect((await app.request(req.path, req.init)).status).toBe(202);
  },
);

async function contextRequest(kind: string, context: unknown) {
  const req = await request(kind);
  req.init.body = JSON.stringify({
    ...JSON.parse(String(req.init.body)),
    recoveryContext: context,
  });
  return req;
}

it.each(["archive", "bucket", "cloud"])(
  "%s recovery validates context before staging and permits a corrected request",
  async (kind) => {
    const { app, stageRestore, stageBucketRestore } = setup();
    for (const context of [
      null,
      [],
      {},
      { selectedSourceId: "selected-copy-digest", oldBoxGone: true, soleRecovery: "true" },
      { selectedSourceId: "selected-copy-digest", oldBoxGone: null, soleRecovery: true },
      { selectedSourceId: "x".repeat(257), oldBoxGone: true, soleRecovery: true },
    ]) {
      const req = await contextRequest(kind, context);
      const response = await app.request(req.path, req.init);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field: "recoveryContext" } },
      });
    }
    expect(stageRestore).not.toHaveBeenCalled();
    expect(stageBucketRestore).not.toHaveBeenCalled();
    const corrected = await contextRequest(kind, {
      selectedSourceId: "selected-copy-digest",
      oldBoxGone: false,
      soleRecovery: false,
    });
    expect((await app.request(corrected.path, corrected.init)).status).toBe(202);
    expect((kind === "bucket" ? stageBucketRestore : stageRestore).mock.calls).toHaveLength(1);
  },
);

it.each(["archive", "bucket", "cloud"])(
  "a completed %s request rejects changed isolation declarations on replay",
  async (kind) => {
    const directory = await mkdtemp(join(tmpdir(), "hour-recovery-http-binding-"));
    try {
      const operations = createSetupOperationStore(directory);
      const context = {
        selectedSourceId: "selected-copy-digest",
        oldBoxGone: true,
        soleRecovery: true,
      };
      const first = setup(operations);
      const original = await contextRequest(kind, context);
      expect((await first.app.request(original.path, original.init)).status).toBe(202);
      const next = setup(operations);
      for (const altered of [
        { ...context, oldBoxGone: false },
        { ...context, soleRecovery: false },
        { ...context, selectedSourceId: "different-point" },
      ]) {
        const req = await contextRequest(kind, altered);
        const response = await next.app.request(req.path, req.init);
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          error: { code: "setup.operation_conflict", params: {} },
        });
      }
      expect(next.stageRestore).not.toHaveBeenCalled();
      expect(next.stageBucketRestore).not.toHaveBeenCalled();
      const replay = await contextRequest(kind, context);
      expect((await next.app.request(replay.path, replay.init)).status).toBe(202);
      expect(await readFile(join(directory, "flows/setup/operation.json"), "utf8")).not.toContain(
        "node-paper-key",
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
it.each(["masterKey", "environment"])(
  "refuses an invalid raw %s before receiving ciphertext",
  async (field) => {
    const app = new Hono();
    const receiveArchive = vi.fn(async () => {
      throw new Error("body was read");
    });
    mountSetup(
      app,
      {
        environment: "preproduction",
        stageRestore: async () => {},
        requestRestart: () => {},
        receiveArchive,
      },
      () => {},
    );
    const response = await app.request("/setup-api/restore", {
      method: "POST",
      body: new Uint8Array(),
      headers: {
        "content-type": "application/octet-stream",
        "x-waitron-master-key": field === "masterKey" ? "" : MASTER_KEY_TEXT,
        "x-waitron-restore-environment": field === "environment" ? "dev" : "preproduction",
      },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field } },
    });
    expect(receiveArchive).not.toHaveBeenCalled();
  },
);

/** A drive file the request names but no drive holds: a route that looked for it would answer
 * something other than the field refusal. */
async function absentDriveFile() {
  const placed = await receiveArchive.onDrive(ARCHIVE);
  await rm(join(await receiveArchive.drivesRoot(), placed.drive, placed.path));
  return placed;
}

it("refuses a master key over 4,096 bytes before looking for the drive file", async () => {
  const { app, stageRestore } = setup();
  const response = await app.request("/setup-api/restore", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      file: await absentDriveFile(),
      masterKey: "A".repeat(4097),
      environment: "preproduction",
    }),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field: "masterKey" } },
  });
  expect(stageRestore).not.toHaveBeenCalled();
});

it("refuses a drive restore before looking for its file when the box has no operation file", async () => {
  const { app, stageRestore } = setup(undefined, null);
  const file = await absentDriveFile();
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await app.request("/setup-api/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file, masterKey: MASTER_KEY_TEXT, environment: "preproduction" }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "recoveryOperation" } },
    });
  }
  expect(stageRestore).not.toHaveBeenCalled();
});

it.each([false, true])(
  "removes the copied drive file after restore refusal=%s",
  async (refused) => {
    const app = new Hono();
    let path: string | undefined;
    const stageRestore: NonNullable<SetupDeps["stageRestore"]> = async (request) => {
      expect(request.kind).toBe("archive-file");
      if (request.kind === "archive-file") path = request.artifactPath;
      if (refused) throw new AppError("recovery.passphrase_invalid", {});
    };
    mountSetup(
      app,
      {
        environment: "preproduction",
        receiveArchive,
        stageRestore,
        requestRestart: () => {},
        recoveryOperationPath: "/run/recovery-operation.json",
      },
      () => {},
    );
    const file = await receiveArchive.onDrive(ARCHIVE);
    const response = await app.request("/setup-api/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file, masterKey: MASTER_KEY_TEXT, environment: "preproduction" }),
    });
    expect(response.status).toBe(refused ? 422 : 202);
    expect(path).toMatch(/\/drive-[^/]+\/archive$/);
    await expect(stat(path!)).rejects.toMatchObject({ code: "ENOENT" });
    await stat(join(await receiveArchive.drivesRoot(), file.drive, file.path));
  },
);
