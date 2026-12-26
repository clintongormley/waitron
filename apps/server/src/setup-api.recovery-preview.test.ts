import { createUploadedBackupStore } from "./setup-uploaded-backup.js";
import { uploadTo, useSetupArchiveUpload } from "./testing/setup-archive-upload.js";
import { Hono } from "hono";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { makeMasterKey, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { AppError, encodeMasterKeyCode } from "@waitron/shared";
import { decryptArtifactUnderBackupKey } from "./artifact-cipher.js";
import { backupArchiveKey } from "./backup-keys.js";
import { receiveRestoreArchive } from "./drive-backup-files.js";
import { mountSetup } from "./setup-api.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import type { RecoveryBackupPreview } from "./recovery-backup-preview.js";
import { heldBackupKey, heldBackupKeyName } from "./testing/backup-key.js";
import { masterKeyArchiveBytes } from "./testing/master-key-archive.js";
import { placeOnDrive } from "./testing/drive-file.js";

const receiveArchive = useSetupArchiveUpload();
const preview: RecoveryBackupPreview = {
  sourceId: "selected-copy-id",
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "preproduction",
  nodeId: "d0000000-0000-4000-8000-000000000001",
  nodeRecoveryKeyName: "Amber Hill",
  taxpayer: { legalName: "Selected venue", taxId: "89890001K" },
  venueName: "Selected venue",
};
const MASTER_KEY = makeMasterKey();
const MASTER_KEY_TEXT = encodeMasterKeyCode(MASTER_KEY);
const PLAINTEXT = Uint8Array.from([1, 2]);
// Backup key 2, so a route that took backup key 1 would not open it.
const ARCHIVE = masterKeyArchiveBytes(PLAINTEXT, MASTER_KEY, 2);
const OPENING_KEY = heldBackupKey(MASTER_KEY, 2).key;
async function request(fields: Record<string, unknown> = {}) {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      file: await receiveArchive.onDrive(ARCHIVE),
      masterKey: MASTER_KEY_TEXT,
      ...fields,
    }),
  };
}
it.each([
  ["onDrive", /\/drives\/sda1\/backups\/waitron-[^/]+\.backup\.enc$/, /\/drive-[^/]+\/archive$/],
  ["uploaded", /\/uploaded-[^/]+\/archive$/, /\/uploaded-[^/]+\/archive$/],
] as const)(
  "preview, stage and restore ask the same checks of an %s file, for the copy's own environment",
  async (source, inPlace, moved) => {
    const app = new Hono();
    const read = vi.fn(async () => preview);
    const stageRecovery = vi.fn(async () => ({ stagedId: "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11" }));
    const stageRestore = vi.fn<NonNullable<SetupDeps["stageRestore"]>>(async () => {});
    mountSetup(
      app,
      {
        environment: "production",
        receiveArchive,
        previewRestore: read,
        stageRecovery,
        stageRestore,
        requestRestart: () => {},
        recoveryOperationPath: "/run/recovery-operation.json",
        firstSetup: {
          coordinator: createFirstSetupCoordinator(),
          assertOtherAllowed: async () => {},
        },
      },
      () => {},
    );
    const file = await receiveArchive[source](ARCHIVE);
    const post = (path: string, body: object, init?: object) =>
      app.request(
        path,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ file, ...body }),
        },
        init,
      );
    const socket = new TLSSocket(new Socket());
    onTestFinished(() => void socket.destroy());
    const answers = [
      (await post("/setup-api/restore/preview", { masterKey: MASTER_KEY_TEXT })).status,
      (
        await post(
          "/setup-api/recovery/stage",
          {
            request: {
              eventId: "interactive-restore",
              source: { kind: "archive", masterKey: MASTER_KEY_TEXT },
            },
          },
          { incoming: { socket } },
        )
      ).status,
      (
        await post("/setup-api/restore", {
          masterKey: MASTER_KEY_TEXT,
          selectedSourceId: preview.sourceId,
        })
      ).status,
    ];
    expect(answers).toEqual([200, 200, 202]);
    const asked = {
      kind: "archive-file",
      recoveryKey: OPENING_KEY,
      masterKey: MASTER_KEY_TEXT,
      environment: "copy",
    };
    const readInPlace = { ...asked, artifactPath: expect.stringMatching(inPlace) };
    expect(read).toHaveBeenCalledWith(readInPlace);
    expect(stageRecovery).toHaveBeenCalledWith("interactive-restore", readInPlace);
    expect(stageRestore).toHaveBeenCalledWith(
      expect.objectContaining({
        ...asked,
        artifactPath: expect.stringMatching(moved),
        selectedSourceId: preview.sourceId,
      }),
      expect.any(Object),
    );
  },
);
it("returns selected-copy metadata without staging or restarting and keeps it out of caches", async () => {
  const app = new Hono();
  const stage = vi.fn();
  const restart = vi.fn();
  const log = vi.fn();
  const read = vi.fn(async () => preview);
  mountSetup(
    app,
    {
      environment: "preproduction",
      receiveArchive,
      previewRestore: read,
      stageRestore: stage,
      requestRestart: restart,
    },
    log,
  );
  const response = await app.request("/setup-api/restore/preview", await request());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(preview);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(read).toHaveBeenCalledWith({
    kind: "archive-file",
    artifactPath: expect.stringMatching(/\/drives\/sda1\/backups\/waitron-[^/]+\.backup\.enc$/),
    recoveryKey: OPENING_KEY,
    masterKey: MASTER_KEY_TEXT,
    environment: "copy",
  });
  expect(stage).not.toHaveBeenCalled();
  expect(restart).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain(MASTER_KEY_TEXT);
  expect(JSON.stringify(log.mock.calls)).not.toContain(OPENING_KEY);
});
it("preview takes a drive file where it lies", async () => {
  const dir = await mkdtemp(join(tmpdir(), "setup-preview-drive-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "drives");
  const staging = join(dir, "scratch");
  const file = await placeOnDrive(root, ARCHIVE);
  await mkdir(staging);
  const app = new Hono();
  const read = vi.fn(async () => preview);
  mountSetup(
    app,
    {
      environment: "preproduction",
      receiveArchive: receiveRestoreArchive(staging, root),
      previewRestore: read,
    },
    () => {},
  );
  const response = await app.request("/setup-api/restore/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file, masterKey: MASTER_KEY_TEXT }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(preview);
  expect(read).toHaveBeenCalledWith({
    kind: "archive-file",
    artifactPath: join(root, file.drive, file.path),
    recoveryKey: OPENING_KEY,
    masterKey: MASTER_KEY_TEXT,
    environment: "copy",
  });
  expect(await readdir(staging)).toEqual([]);
});
it("preview answers restore.drive_file_unreadable for a stick pulled during its read, and only for the drive's file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "setup-preview-pulled-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "drives");
  const staging = join(dir, "scratch");
  await mkdir(staging);
  const uploads = createUploadedBackupStore(staging);
  const answers = [];
  for (const [pulled, file] of [
    [true, await placeOnDrive(root, ARCHIVE)],
    [false, await placeOnDrive(root, ARCHIVE)],
    [true, await uploadTo(uploads, ARCHIVE)],
  ] as const) {
    await placeOnDrive(root, ARCHIVE);
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        receiveArchive: receiveRestoreArchive(staging, root, uploads),
        previewRestore: async (source) => {
          if (source.kind !== "archive-file") throw new Error("expected a file");
          if (pulled) await rm(source.artifactPath);
          return readFile(pulled ? source.artifactPath : join(staging, "missing")).then(
            () => preview,
          );
        },
      },
      () => {},
    );
    const response = await app.request("/setup-api/restore/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file, masterKey: MASTER_KEY_TEXT }),
    });
    answers.push([response.status, await response.json()]);
  }
  expect(answers).toEqual([
    [409, { error: { code: "restore.drive_file_unreadable", params: {} } }],
    [500, { error: { code: "server.internal" } }],
    [500, { error: { code: "server.internal" } }],
  ]);
});
it("Review backup opens a backup file with the master key", async () => {
  const app = new Hono();
  const opened: Buffer[] = [];
  const read = vi.fn(async (source: { recoveryKey: string }) => {
    opened.push(
      decryptArtifactUnderBackupKey(ARCHIVE, Buffer.from(source.recoveryKey, "base64url")),
    );
    return preview;
  });
  mountSetup(app, { environment: "preproduction", receiveArchive, previewRestore: read }, () => {});
  const response = await app.request("/setup-api/restore/preview", await request());
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(preview);
  expect(opened).toEqual([Buffer.from(PLAINTEXT)]);
});
it("a wrong master key at Review is refused naming the backup's key", async () => {
  const app = new Hono();
  const read = vi.fn(async () => preview);
  mountSetup(app, { environment: "preproduction", receiveArchive, previewRestore: read }, () => {});
  const response = await app.request(
    "/setup-api/restore/preview",
    await request({ masterKey: encodeMasterKeyCode(makeMasterKey()) }),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: {
      code: "promotion.break_glass_invalid",
      params: {
        masterKeyId: masterKeyId(sealingPublicKey(MASTER_KEY)).toString("hex"),
        keyNumber: 2,
        keyName: heldBackupKeyName(MASTER_KEY),
      },
    },
  });
  expect(read).not.toHaveBeenCalled();
  expect((await app.request("/setup-api/restore/preview", await request())).status).toBe(200);
});
it("refuses a master key over 4,096 bytes as masterKey before opening any copy", async () => {
  const app = new Hono();
  const read = vi.fn(async () => preview);
  mountSetup(app, { environment: "preproduction", receiveArchive, previewRestore: read }, () => {});
  const response = await app.request(
    "/setup-api/restore/preview",
    await request({ masterKey: "A".repeat(4097) }),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field: "masterKey" } },
  });
  expect(read).not.toHaveBeenCalled();
});
it.each<[string, (file: object) => Record<string, unknown>, string]>([
  ["no file", () => ({ masterKey: MASTER_KEY_TEXT }), "file"],
  [
    "a file outside the drive",
    (file) => ({
      file: { ...file, path: `../sdb1/${(file as { path: string }).path}` },
      masterKey: MASTER_KEY_TEXT,
    }),
    "file",
  ],
  [
    "an uploaded file whose id is not text",
    () => ({ file: { uploaded: 1 }, masterKey: MASTER_KEY_TEXT }),
    "file",
  ],
  [
    "both a drive file and an uploaded one",
    (file) => ({ file: { ...file, uploaded: "id" }, masterKey: MASTER_KEY_TEXT }),
    "file",
  ],
  ["no master key", (file) => ({ file }), "masterKey"],
  [
    "a backup key in place of the master key",
    (file) => ({ file, recoveryKey: OPENING_KEY }),
    "body",
  ],
  [
    "an environment, as an older page sent",
    (file) => ({ file, masterKey: MASTER_KEY_TEXT, environment: "preproduction" }),
    "body",
  ],
  [
    "a key the route does not take",
    (file) => ({ file, masterKey: MASTER_KEY_TEXT, extra: "x" }),
    "body",
  ],
])("refuses a drive preview with %s before opening any copy", async (_label, body, field) => {
  const dir = await mkdtemp(join(tmpdir(), "setup-preview-drive-refused-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "drives");
  const staging = join(dir, "scratch");
  const file = await placeOnDrive(root, ARCHIVE);
  await mkdir(staging);
  const app = new Hono();
  const read = vi.fn(async () => preview);
  mountSetup(
    app,
    {
      environment: "preproduction",
      receiveArchive: receiveRestoreArchive(staging, root, createUploadedBackupStore(staging)),
      previewRestore: read,
    },
    () => {},
  );
  const response = await app.request("/setup-api/restore/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body(file)),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "setup.request_invalid", params: { field } },
  });
  expect(read).not.toHaveBeenCalled();
  expect(await readdir(staging)).toEqual([]);
});
it.each([
  ["a blank master key", { masterKey: "  " }, "masterKey"],
  ["a master key that is not text", { masterKey: 7 }, "masterKey"],
  ["a master key over 4,096 bytes", { masterKey: "x".repeat(4097) }, "masterKey"],
  [
    "an environment, as an older page sent",
    { masterKey: MASTER_KEY_TEXT, environment: "preproduction" },
    "body",
  ],
])("refuses a drive preview with %s before looking for its file", async (_label, fields, field) => {
  const dir = await mkdtemp(join(tmpdir(), "setup-preview-drive-gone-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "drives");
  const staging = join(dir, "scratch");
  await mkdir(join(root, "sda1"), { recursive: true });
  await mkdir(staging);
  const app = new Hono();
  const read = vi.fn(async () => preview);
  mountSetup(
    app,
    {
      environment: "preproduction",
      receiveArchive: receiveRestoreArchive(staging, root),
      previewRestore: read,
    },
    () => {},
  );
  const name = backupArchiveKey(new Date("2026-06-01T10:00:00Z"), { nodeId: preview.nodeId });
  const response = await app.request("/setup-api/restore/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file: { drive: "sda1", path: name }, ...fields }),
  });
  expect([response.status, await response.json()]).toEqual([
    400,
    { error: { code: "setup.request_invalid", params: { field } } },
  ]);
  expect(read).not.toHaveBeenCalled();
});
it.each([
  ["recovery.passphrase_invalid", 422],
  ["restore.environment_mismatch", 409],
  ["restore.schema_too_new", 409],
] as const)("preserves %s and releases the gate after a refusal", async (code, status) => {
  const app = new Hono();
  const read = vi.fn().mockRejectedValueOnce(new AppError(code, {})).mockResolvedValue(preview);
  mountSetup(app, { environment: "preproduction", receiveArchive, previewRestore: read }, () => {});
  const response = await app.request("/setup-api/restore/preview", await request());
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code, params: {} } });
  expect((await app.request("/setup-api/restore/preview", await request())).status).toBe(200);
});
it("reports unavailable preview without opening a backup", async () => {
  const app = new Hono();
  mountSetup(app, { environment: "preproduction" }, () => {});
  const response = await app.request("/setup-api/restore/preview", await request());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
});
it("previews the received file and disposes it after validation", async () => {
  const app = new Hono();
  const dispose = vi.fn(async () => {});
  const dir = await mkdtemp(join(tmpdir(), "setup-preview-received-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "artifact"), ARCHIVE);
  const received = {
    artifactPath: join(dir, "artifact"),
    byteLength: 2,
    fields: new Map([["masterKey", MASTER_KEY_TEXT]]),
    dispose,
  };
  const read = vi.fn(async () => preview);
  mountSetup(
    app,
    {
      environment: "preproduction",
      previewRestore: read,
      receiveArchive: async () => received,
    },
    () => {},
  );
  const response = await app.request("/setup-api/restore/preview", await request());
  expect(response.status).toBe(200);
  expect(read).toHaveBeenCalledWith({
    kind: "archive-file",
    artifactPath: received.artifactPath,
    recoveryKey: OPENING_KEY,
    masterKey: MASTER_KEY_TEXT,
    environment: "copy",
  });
  expect(dispose).toHaveBeenCalledOnce();
});
it("reports a missing archive receiver as unavailable", async () => {
  const app = new Hono();
  const read = vi.fn(async () => preview);
  mountSetup(app, { environment: "preproduction", previewRestore: read }, () => {});
  const response = await app.request("/setup-api/restore/preview", await request());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: { code: "setup.not_ready", params: {} } });
  expect(read).not.toHaveBeenCalled();
});
